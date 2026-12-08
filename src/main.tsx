import { MusicPage } from './music-page'
import { useGenerationTask } from './generation-task'
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { drawCrop, gifFrames, isAnimated, loadAsset, type Asset } from './media'
import { render, saveFile, type Output, type Settings, type VideoEncoder } from './export'
import { nativeGifRectangle, renderNativeGif } from './native-gif'
import { automaticCrop, backgroundLayout, constrainCrop, cropRectangle, featuredTemplate, sizeTarget, type Crop } from './templates'
import { ArtworkEditor } from './artwork-editor'
import { WorkshopEditor } from './workshop-editor'
import { CompressionPage } from './compression-page'
import { PluginPage } from './plugin-page'
import { SettingsPage } from './settings-page'
import { applyTheme, loadSettings, syncWindowCloseAction } from './settings'
import { displaySteamLinks, downloadError, type SteamLink, type SteamResult } from './steam-links'
import { automaticArtwork } from './artwork'
import './style.css'

applyTheme(loadSettings().theme)

const uploadUrl = 'https://steamcommunity.com/sharedfiles/edititem/767/3/'
const longArtworkGuide = 'https://steamcommunity.com/sharedfiles/filedetails/?id=748624905'
const size = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)
type DownloadState = { status: string; error?: string; url?: string }


function releaseAsset(asset: Asset) {
  asset.image?.close()
  if (asset.video) {
    asset.video.pause()
    asset.video.removeAttribute('src')
    asset.video.load()
  }
  URL.revokeObjectURL(asset.url)
}

function exportSettings(asset: Asset, encoder: VideoEncoder = 'gifski', fps = 15): Settings {
  return { format: 'png', fps, colors: 256, start: 0, end: Math.min(asset.duration, 20), encoder }
}

function Preview({ asset, crop, locked, busy, change }: {
  asset: Asset; crop: Crop; locked: boolean; busy: boolean; change: (value: Crop) => void
}) {
  const background = useRef<HTMLCanvasElement>(null)
  const result = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; crop: Crop } | undefined>(undefined)
  const ratio = Math.min(1, 1200 / asset.width, 900 / asset.height)
  const width = Math.max(1, Math.round(asset.width * ratio))
  const height = Math.max(1, Math.round(asset.height * ratio))
  const native = asset.format === 'GIF'
  const selection = native ? nativeGifRectangle(asset, crop) : cropRectangle(asset, crop)
  const outputWidth = native ? selection.width : featuredTemplate.width
  const outputHeight = native ? selection.height : crop.height

  useEffect(() => {
    const context = background.current?.getContext('2d')
    const output = result.current?.getContext('2d')
    if (!context || !output || busy) return
    let frames = asset.gif ? gifFrames(asset) : undefined
    let frame = frames?.next()
    let start = performance.now()
    let animation = 0
    const previewDuration = asset.gif ? asset.gif.frames.reduce((sum, frame) =>
      sum + ('image' in frame ? (frame.gce?.delay || 10) * 10 : 0), 0) : asset.duration * 1000
    if (asset.video) {
      asset.video.loop = true
      void asset.video.play().catch(() => { /* The loaded first frame remains available. */ })
    }
    function paint(now: number) {
      let source: CanvasImageSource | undefined = asset.image || asset.video
      if (frames) {
        let elapsed = now - start
        if (elapsed >= previewDuration) {
          start = now
          elapsed = 0
          frames = gifFrames(asset)
          frame = frames.next()
        }
        while (frame && !frame.done && frame.value.end <= elapsed) frame = frames.next()
        if (frame && !frame.done) source = frame.value.composite
      }
      if (source && context && output) {
        context.clearRect(0, 0, width, height)
        context.drawImage(source, 0, 0, width, height)
        if (native) {
          output.clearRect(0, 0, outputWidth, outputHeight)
          output.drawImage(source, selection.x, selection.y, selection.width, selection.height,
            0, 0, outputWidth, outputHeight)
        } else drawCrop(output, source, asset, featuredTemplate, crop)
        const region = selection
        const x = region.x * width / asset.width
        const y = region.y * height / asset.height
        const w = region.width * width / asset.width
        const h = region.height * height / asset.height
        context.save()
        context.beginPath()
        context.rect(0, 0, width, height)
        context.rect(x, y, w, h)
        context.fillStyle = 'rgba(4,10,18,0.6)'
        context.fill('evenodd')
        context.strokeStyle = '#92d6ff'
        context.lineWidth = 2
        context.strokeRect(x, y, w, h)
        context.restore()
      }
      if (isAnimated(asset)) animation = requestAnimationFrame(paint)
    }
    animation = requestAnimationFrame(paint)
    return () => {
      cancelAnimationFrame(animation)
      asset.video?.pause()
    }
  }, [asset, crop, busy, width, height])

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current || locked || busy) return
    const rect = event.currentTarget.getBoundingClientRect()
    change(constrainCrop(asset, {
      ...drag.current.crop,
      x: drag.current.crop.x + (event.clientX - drag.current.x) * asset.width / rect.width,
      y: drag.current.crop.y + (event.clientY - drag.current.y) * asset.height / rect.height,
    }))
  }
  return <section className="preview">
    <h2>背景与裁切区域</h2>
    <div className="background-stage">
      <canvas aria-label="原始背景与精选裁切框" width={width} height={height} ref={background}
        className={locked ? '' : 'movable'}
        onPointerDown={event => {
          if (locked || busy) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, crop }
        }}
        onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined }} />
    </div>
    <div className="panel-title"><h2>最终成图预览</h2><span>{outputWidth} × {outputHeight} px</span></div>
    <div className="result-stage">
      <canvas aria-label="Featured Artwork 成图预览" ref={result} width={outputWidth} height={outputHeight} />
    </div>
  </section>
}

function App() {
  const generation = useGenerationTask()
  const input = useRef<HTMLInputElement>(null)
  const [asset, setAsset] = useState<Asset>()
  const [link, setLink] = useState('')
  const [showcase, setShowcase] = useState<'featured' | 'artwork' | 'workshop' | 'settings' | 'compression' | 'plugin' | 'music'>('featured')
  const [searchResult, setSearchResult] = useState<SteamResult>()
  const [downloadStates, setDownloadStates] = useState<Record<string, DownloadState>>({})
  const [materialType, setMaterialType] = useState<'static' | 'animated'>('static')
  const [locked, setLocked] = useState(true)
  const [manual, setManual] = useState<Crop>()
  const [pageWidth, setPageWidth] = useState<number>(featuredTemplate.defaultPageWidth)
  const [widthDraft, setWidthDraft] = useState(String(featuredTemplate.defaultPageWidth))
  const [working, setWorking] = useState<'import' | 'export' | 'save'>()
  const [preparing, setPreparing] = useState(false)
  const [notice, setNotice] = useState('')
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState(0)
  const [encoder, setEncoder] = useState<VideoEncoder>('gifski')
  const [fps, setFps] = useState(15)
  const [generated, setGenerated] = useState<{ asset: Asset; crop: Crop; file: Output; encoder?: VideoEncoder; fps?: number }>()
  const automatic = useMemo(() => {
    if (!asset || showcase !== 'featured') return undefined
    try { return automaticCrop(asset, pageWidth) } catch { return undefined }
  }, [asset, pageWidth, showcase])
  const artworkAvailable = useMemo(() => {
    if (!asset) return false
    try { automaticArtwork(asset, 1920, asset.tiled); return true } catch { return false }
  }, [asset])
  const crop = showcase === 'featured' ? (locked ? automatic : manual || automatic) : undefined
  const output = generated && generated.asset === asset && generated.crop === crop &&
    (!asset?.video || (generated.encoder === encoder && generated.fps === fps)) ? generated.file : undefined
  const shownLinks = useMemo(() => displaySteamLinks(searchResult?.assets || []), [searchResult])
  const busy = working !== undefined
  const nativeGif = asset?.format === 'GIF'
  const highQualityVideo = !!asset?.video && encoder === 'gifski'
  const nativeRegion = nativeGif && asset && crop ? nativeGifRectangle(asset, crop) : undefined

  useEffect(() => {
    void syncWindowCloseAction().catch(error => setNotice(`关闭窗口设置同步失败：${errorMessage(error)}`))
  }, [])
  useEffect(() => () => { if (asset) releaseAsset(asset) }, [asset])
  useEffect(() => {
    if (!asset || !crop || isAnimated(asset)) { setPreparing(false); return }
    let cancelled = false
    setPreparing(true)
    const timer = window.setTimeout(() => {
      void render(asset, featuredTemplate, crop, exportSettings(asset), () => {}).then(files => {
        if (!cancelled) setGenerated({ asset, crop, file: files[0] })
      }).catch(error => {
        if (!cancelled) setNotice(errorMessage(error))
      }).finally(() => {
        if (!cancelled) setPreparing(false)
      })
    }, 180)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [asset, crop])

  function acceptAsset(item: Asset) {
    try { if (showcase === 'featured') automaticCrop(item, pageWidth) }
    catch (error) { releaseAsset(item); throw error }
    setAsset(item)
    setLocked(true)
    setManual(undefined)
    setGenerated(undefined)
    setEncoder('gifski')
  }

  async function localFile(file?: File) {
    if (!file || busy) return
    setWorking('import')
    setNotice('')
    setStatus('正在读取背景…')
    try {
      acceptAsset(await loadAsset(file, file.name))
      setStatus(showcase === 'workshop' ? '已导入完整素材，可设置五张切片画布。' : '已导入背景素材。')
    } catch (error) { setStatus(''); setNotice(errorMessage(error)) }
    finally { setWorking(undefined) }
  }

  async function downloadMatched(result: SteamResult, targets: SteamLink[]) {
    if (!targets.length) {
      setNotice(`该背景不包含${materialType === 'static' ? '静态' : '动态'}素材。下方保留了该物品实际存在的全部素材地址。`)
      setStatus('API 查询成功，素材类型不匹配。')
      return
    }
    const failures: string[] = []
    for (const target of targets) {
      setDownloadStates(previous => ({ ...previous, [target.kind]: { status: '正在下载…' } }))
      setStatus(`查询成功，正在下载 ${target.kind === 'image' ? '图片' : target.kind.toUpperCase()}…原始地址已保留。`)
      let downloaded = false
      try {
        const file = await invoke<{ handle: string; kind: string; url: string }>('download_steam', { url: target.url, kind: target.kind, rewardId: result.rewardId })
        downloaded = true
        setDownloadStates(previous => ({ ...previous, [target.kind]: { status: '下载成功，正在读取素材…', url: file.url } }))
        const data = await invoke<ArrayBuffer>('take_steam_file', { handle: file.handle })
        const loaded = await loadAsset(new Blob([data]), `${result.name}.${file.kind}`)
        loaded.tiled = result.tiled
        loaded.detail = `Steam.Style · AppID ${result.appid} · Reward ID ${result.rewardId}`
        try { acceptAsset(loaded) } catch (error) { throw new Error(`素材已下载，但无法导入：${errorMessage(error)}`) }
        setDownloadStates(previous => ({ ...previous, [target.kind]: { status: '下载成功，已导入', url: file.url } }))
        setStatus(`已导入 ${result.name}。全部原始素材链接保留在下方。`)
        setNotice(failures.join('\n'))
        return
      } catch (error) {
        const message = downloadError(error)
        failures.push(`${target.kind.toUpperCase()} 下载或导入失败：${message}`)
        setDownloadStates(previous => ({ ...previous, [target.kind]: { ...previous[target.kind], status: downloaded ? '下载成功，导入失败' : '下载失败', error: message } }))
      }
    }
    setStatus('API 查询成功，自动下载或导入失败。可直接重试，或打开链接自行下载后导入本地素材。')
    setNotice(failures.join('\n'))
  }

  async function retryDownload(target?: SteamLink) {
    if (busy || !searchResult) return
    setWorking('import'); setNotice('')
    try { await downloadMatched(searchResult, target ? [target] : displaySteamLinks(searchResult.assets).filter(file => materialType === 'static' ? file.kind === 'image' : file.kind !== 'image')) }
    finally { setWorking(undefined) }
  }

  async function steamImport(event: FormEvent) {
    event.preventDefault()
    if (!link.trim() || busy) return
    setWorking('import'); setNotice(''); setStatus('正在通过 Steam.Style 查询背景物品…')
    let result: SteamResult
    try {
      result = await invoke<SteamResult>('resolve_steam', { link })
    } catch (error) {
      setStatus('API 查询失败，未获得新的素材地址。之前的搜索结果（如有）仍保留。')
      setNotice(`Steam.Style 查询失败：${errorMessage(error)}`)
      setWorking(undefined)
      return
    }
    // Persist metadata before any download; network errors never discard it.
    setSearchResult(result)
    setDownloadStates(Object.fromEntries(displaySteamLinks(result.assets).map(file => [file.kind, { status: '未尝试' }])))
    try { await downloadMatched(result, displaySteamLinks(result.assets).filter(file => materialType === 'static' ? file.kind === 'image' : file.kind !== 'image')) }
    finally { setWorking(undefined) }
  }

  function changeCrop(value: Crop) {
    if (!asset || busy) return
    setManual(constrainCrop(asset, value))
    setStatus('')
  }

  function pan(x: number, y: number) {
    if (!asset || !crop) return
    const scale = backgroundLayout(asset, crop.pageWidth).scale * crop.zoom
    changeCrop({ ...crop, x: crop.x + x / scale, y: crop.y + y / scale })
  }

  async function generateAnimation() {
    if (!asset || !crop || busy) return
    setWorking('export')
    setProgress(0)
    setNotice('')
    try {
      const file = await generation.run(async (signal, report) => asset.format === 'GIF'
        ? await renderNativeGif(asset, crop, report, signal)
        : (await render(asset, featuredTemplate, crop, { ...exportSettings(asset, encoder, fps), signal }, report))[0], setProgress)
      setGenerated({ asset, crop, file, encoder, fps })
      setStatus(asset.format === 'GIF' ? '已生成原生画质 GIF，保留原始帧数、逐帧延时和颜色。'
        : highQualityVideo ? '已使用 gifski 高质量编码生成 GIF。' : '已生成精选艺术作品动图。')
    } catch (error) { setNotice(errorMessage(error)) }
    finally { setWorking(undefined) }
  }

  async function save() {
    if (!output || busy) return
    setWorking('save')
    setNotice('')
    try {
      if (await saveFile(output.blob, output.name)) setStatus(`已保存 ${output.name}`)
    } catch (error) { setNotice(errorMessage(error)) }
    finally { setWorking(undefined) }
  }

  function applyPageWidth(event: FormEvent) {
    event.preventDefault()
    const width = Number(widthDraft)
    if (!Number.isInteger(width) || width < featuredTemplate.minPageWidth || width > featuredTemplate.maxPageWidth) {
      setNotice('请输入 976–7680 px 范围内的 Steam 页面内容宽度。')
      return
    }
    try {
      if (asset) automaticCrop(asset, width)
      setPageWidth(width)
      setLocked(true)
      setManual(undefined)
      setNotice('')
    } catch (error) { setNotice(errorMessage(error)) }
  }

  function openExternal(event: MouseEvent<HTMLAnchorElement>, url: string) {
    if (!isTauri()) return
    event.preventDefault()
    void openUrl(url).catch(error => setNotice(errorMessage(error)))
  }

  return <main onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault()
    if (showcase !== 'settings' && showcase !== 'compression' && showcase !== 'plugin' && showcase !== 'music') void localFile(event.dataTransfer.files[0])
  }}>
    <input type="file" hidden ref={input} accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.webm"
      onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        void localFile(file)
      }} />
    <header><div className="brand">Steam Art Tool</div><span>{({ featured: '精选艺术作品', artwork: '艺术作品展柜', workshop: '创意工坊展柜', settings: '设置', compression: 'GIF 压缩', plugin: '获取插件', music: '音乐展柜' })[showcase]}</span><button className={showcase === 'settings' ? 'primary' : 'secondary'} disabled={busy} aria-pressed={showcase === 'settings'} onClick={() => setShowcase('settings')}>设置</button><button className={showcase === 'plugin' ? 'primary' : 'secondary'} disabled={busy} aria-pressed={showcase === 'plugin'} onClick={() => setShowcase('plugin')}>获取插件</button></header>
    <nav className="showcase-tabs" aria-label="展柜模式"><button disabled={busy} className={showcase === 'featured' ? 'primary' : 'secondary'} aria-pressed={showcase === 'featured'} onClick={() => setShowcase('featured')}>精选艺术作品</button><button disabled={busy} className={showcase === 'artwork' ? 'primary' : 'secondary'} aria-pressed={showcase === 'artwork'} onClick={() => setShowcase('artwork')}>艺术作品展柜</button><button disabled={busy} className={showcase === 'workshop' ? 'primary' : 'secondary'} aria-pressed={showcase === 'workshop'} onClick={() => setShowcase('workshop')}>创意工坊展柜</button><button disabled={busy} className={showcase === 'compression' ? 'primary' : 'secondary'} aria-pressed={showcase === 'compression'} onClick={() => setShowcase('compression')}>GIF 压缩</button><button disabled={busy} className={showcase === 'music' ? 'primary' : 'secondary'} aria-pressed={showcase === 'music'} onClick={() => setShowcase('music')}>音乐展柜</button></nav>
    <div hidden={showcase !== 'music'}><MusicPage busy={busy} active={showcase === 'music'} work={setWorking} /></div>
    <div hidden={showcase !== 'compression'}><CompressionPage busy={busy} work={setWorking} active={showcase === 'compression'} /></div>
    <div hidden={showcase !== 'plugin'}><PluginPage busy={busy} work={setWorking} /></div>
    <div hidden={showcase !== 'settings'}><SettingsPage busy={busy} work={setWorking} /></div>
    <div hidden={showcase === 'settings' || showcase === 'compression' || showcase === 'plugin' || showcase === 'music'}>
    <div className={asset ? 'import-bar' : 'welcome'}>
      {!asset && <h1>{showcase === 'workshop' ? '创意工坊展柜' : '导入背景'}</h1>}
      <form onSubmit={steamImport}>
        <input aria-label="Steam 背景链接" placeholder="粘贴点数商店、Steam 市场或 CDN 图片链接" value={link} onChange={event => setLink(event.target.value)} />
        <div className="material-types" role="group" aria-label="背景素材类型">
          <button type="button" aria-pressed={materialType === 'static'} disabled={busy}
            className={materialType === 'static' ? 'primary' : 'secondary'} onClick={() => setMaterialType('static')}>静态背景</button>
          <button type="button" aria-pressed={materialType === 'animated'} disabled={busy}
            className={materialType === 'animated' ? 'primary' : 'secondary'} onClick={() => setMaterialType('animated')}>动态背景</button>
        </div>
        <button className="primary" disabled={!link.trim() || busy || !isTauri()}>导入背景</button>
      </form>
      <button className="secondary" disabled={busy} onClick={() => input.current?.click()}>导入本地背景</button>

    </div>
    {searchResult && <section className="search-result" aria-label="Steam 原始素材搜索结果">
      <h2>{searchResult.name}</h2><small>AppID {searchResult.appid} · Reward ID {searchResult.rewardId}</small>
      {!searchResult.assets.length && <p>该物品没有可用的原始素材地址。</p>}
      {shownLinks.map(file => {
        const state = downloadStates[file.kind]
        const url = state?.url || file.url
        return <div key={file.kind}>
        <div className="source-link"><input aria-label={`${file.kind.toUpperCase()} 原始素材链接`} readOnly value={url} onFocus={event => event.currentTarget.select()} />
          <button className="secondary" onClick={() => { void navigator.clipboard.writeText(url).then(() => setStatus('已复制原始素材链接。')).catch(() => setNotice('复制失败，请选中地址后手动复制。')) }}>复制链接</button>
          <a href={url} target="_blank" rel="noreferrer" onClick={event => openExternal(event, url)}>浏览器打开 ↗</a>
          <button className="secondary" disabled={busy} onClick={() => void retryDownload({ ...file, url })}>下载 / 重试</button></div>
        <small>{file.kind === 'image' ? `静态图链接 · ${url.split('.').pop()?.split('?')[0].toUpperCase()}` : `${file.kind.toUpperCase()} 链接`} · {state?.status || '未尝试'}</small>
        {state?.error && <small className="warning">{state.error}</small>}
      </div>})}
      <button className="secondary" disabled={busy} onClick={() => void retryDownload()}>下载所选{materialType === 'static' ? '静态' : '动态'}素材（无需重新查询）</button>
    </section>}
    {(notice || status || working === 'export') && <div className="feedback" aria-live="polite">
      {status && <span>{status}</span>}{notice && <div className="warning download-error"><div className="error-text">{notice}</div>

      </div>}
      {working === 'export' && showcase === 'featured' && <><progress max="100" value={progress} /><button className="secondary" disabled={generation.canceling} onClick={() => generation.cancel()}>{generation.canceling ? '正在取消…' : '取消任务'}</button></>}
    </div>}
    {asset && crop && showcase === 'featured' && <div className="editor">
      <aside className="controls">
        <h2>背景</h2>
        <div className="meta"><b>{asset.name}</b><span>{asset.format} · {asset.width} × {asset.height}</span>
          <span>{size(asset.bytes)}{asset.duration ? ` · ${asset.duration.toFixed(2)} 秒` : ''}</span>
          {asset.detail && <span>{asset.detail}</span>}
        </div>
        <fieldset disabled={busy}>
          <legend>裁切微调</legend>
          <label className="check"><input type="checkbox" checked={!locked} onChange={event => {
            setLocked(!event.target.checked)
            setManual(event.target.checked ? automatic : undefined)
            setStatus('')
          }} /> 解锁编辑</label>
          {!locked && <>

            {!nativeGif && <label>缩放 · {Math.round(crop.zoom * 100)}%<input aria-label="裁切缩放" type="range" min="1" max="4" step=".01"
              value={crop.zoom} onChange={event => changeCrop({ ...crop, zoom: +event.target.value })} /></label>
            }
            {nativeGif && <small>原生模式仅支持平移。</small>}
            <div className="pan-controls">
              <button onClick={() => pan(-10, 0)}>向左</button><button onClick={() => pan(10, 0)}>向右</button>
              <button onClick={() => pan(0, -10)}>向上</button><button onClick={() => pan(0, 10)}>向下</button>
            </div>
          </>}
          <button className="secondary" onClick={() => { setLocked(true); setManual(undefined); setStatus('') }}>恢复自动裁切</button>
        </fieldset>
        <details>
          <summary>页面对齐设置</summary>
          <form className="alignment" onSubmit={applyPageWidth}>
            <label>Steam 页面内容宽度（px）<input aria-label="Steam 页面内容宽度" type="number" min="976" max="7680"
              value={widthDraft} disabled={busy} onChange={event => setWidthDraft(event.target.value)} /></label>
            <button className="secondary" disabled={busy}>应用页面宽度</button>
          </form>
          <small>浏览器缩放保持 100%。</small>
        </details>
      </aside>
      <Preview asset={asset} crop={crop} locked={locked} busy={busy} change={changeCrop} />
      <aside className="results">
        <h2>精选艺术作品</h2>
        <div className="export-meta"><b>{nativeRegion?.width ?? 630} × {nativeRegion?.height ?? crop.height} px</b><span>{isAnimated(asset) ? 'GIF 动图 · 单张' : 'PNG 图片 · 单张'}</span></div>
        {nativeGif && <fieldset><legend>GIF 导出方式</legend>
          <label className="check"><input type="radio" name="gif-export" checked readOnly /> 原生画质导出</label>
          <p>保留原始帧与颜色，不限文件大小。</p>
          <small>按源像素裁切，宽度可能不是 630 px。</small>

        </fieldset>}
        {asset.video && <fieldset disabled={busy}><legend>视频转 GIF</legend>
          <label>编码方式<select aria-label="视频 GIF 编码方式" value={encoder}
            onChange={event => { setEncoder(event.target.value as VideoEncoder); setStatus('') }}>
            <option value="original">原有编码器</option>
            <option value="gifski" disabled={!isTauri()}>gifski（高质量编码，默认）</option>
          </select></label>
          <label>帧率（fps）<input aria-label="视频 GIF 帧率" type="number" min="1" max="50" step="1" value={fps}
            onChange={event => { setFps(Math.max(1, Math.min(50, Math.round(Number(event.target.value) || 15)))); setStatus('') }} /></label>
          {highQualityVideo ? <p>高质量编码，不限 5 MB。</p>
            : <p>自动优化文件体积。</p>}
        </fieldset>}
        {isAnimated(asset) && <><button className="primary" disabled={busy} onClick={() => void generateAnimation()}>{nativeGif ? '生成原生画质 GIF' : '生成精选动图'}</button>
          {!nativeGif && asset.duration > 20 && <p>视频取前 20 秒。</p>}</>}
        {output ? <div className="file-result">
          <strong>{output.name}</strong><span>{size(output.blob.size)}</span>
          <span className={nativeGif || highQualityVideo || output.blob.size < sizeTarget ? 'good' : 'warning'}>
            {nativeGif ? '原生画质 · 不限制文件大小' : highQualityVideo ? 'gifski 高质量 · 未限制至 5 MB'
              : output.blob.size < sizeTarget ? `尺寸符合，体积低于 ${size(sizeTarget)}` : `尺寸符合，体积超过 ${size(sizeTarget)}`}
          </span>
          <button className="primary" disabled={busy} onClick={() => void save()}>{nativeGif ? '保存原生画质 GIF' : '保存精选图片'}</button>
        </div> : <p>{preparing ? '正在生成裁切图片…' : '请先生成图片。'}</p>}
        <details className="upload-guide"><summary>上传提示</summary>
          <p>上传后，在个人资料的「精选艺术作品」中选中作品，背景设为全屏。</p>
          <a href={uploadUrl} target="_blank" rel="noreferrer" onClick={event => openExternal(event, uploadUrl)}>Steam 上传页面 ↗</a><br />
          <a href={longArtworkGuide} target="_blank" rel="noreferrer" onClick={event => openExternal(event, longArtworkGuide)}>社区非官方长图指南 ↗</a>
        </details>
      </aside>
    </div>}
    {asset && showcase === 'workshop' && <WorkshopEditor key={asset.id} asset={asset} busy={busy} work={setWorking} />}
    {asset && showcase === 'featured' && !crop && <div className="feedback warning">该素材不适合当前精选背景裁切，请切换 Workshop 或导入更高的背景。</div>}
    {asset && showcase === 'artwork' && !artworkAvailable && <div className="feedback warning">素材高度不足，无法覆盖艺术作品展柜。请切换 Workshop 或导入背景素材。</div>}
    {asset && showcase === 'artwork' && artworkAvailable && <ArtworkEditor key={asset.id} asset={asset} busy={busy} work={setWorking} />}
    </div>
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
