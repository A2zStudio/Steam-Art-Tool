import { useGenerationTask } from './generation-task'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { automaticArtwork, fitArtwork, constrainArtwork, artworkRegion, paintArtwork } from './artwork'
import { artworkZip, renderArtwork } from './artwork-export'
import { canvas, gifFrames, isAnimated, type Asset } from './media'
import { saveFile, type Output, type VideoEncoder } from './export'
import { type Crop, sizeTarget } from './templates'
import { isTauri } from '@tauri-apps/api/core'
const bytes = (value: number) => `${(value / 1_000_000).toFixed(2)} MB`

export function ArtworkEditor({ asset, busy, work }: { asset: Asset; busy: boolean; work: (state: 'export' | 'save' | undefined) => void }) {
  const generation = useGenerationTask()
  const [pageWidth, setPageWidth] = useState(1920)
  const [pageDraft, setPageDraft] = useState('1920')
  const [tiled, setTiled] = useState(asset.tiled)
  const [locked, setLocked] = useState(true)
  const [manual, setManual] = useState<Crop>()
  const [blackEnabled, setBlackEnabled] = useState(false)
  const [blackWidth, setBlackWidth] = useState(9)
  const [native, setNative] = useState(true)
  const [encoder, setEncoder] = useState<VideoEncoder>('gifski')
  const [fps, setFps] = useState(15)
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState(0)
  const [generated, setGenerated] = useState<{ key: string; files: Output[] }>()
  const black = blackEnabled ? blackWidth : 0
  const automatic = useMemo(() => automaticArtwork(asset, pageWidth, tiled), [asset, pageWidth, tiled])
  const rawCrop = locked ? automatic : manual || automatic
  const crop = useMemo(() => {
    const rect = artworkRegion(asset, rawCrop, tiled)
    return asset.gif && native && Math.abs(rect.width - 615) < .001
      ? { ...rawCrop, x: Math.round(rect.x) + 307.5, y: Math.round(rect.y) + rawCrop.height / 2 } : rawCrop
  }, [asset, rawCrop, tiled, native])
  const region = artworkRegion(asset, crop, tiled)
  const key = JSON.stringify([asset.id, crop, black, tiled, native, encoder, fps])
  const files = generated?.key === key ? generated.files : undefined
  const sourcePreview = useRef<HTMLCanvasElement>(null), mainPreview = useRef<HTMLCanvasElement>(null), sidePreview = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; crop: Crop } | undefined>(undefined)
  const displayWidth = tiled ? pageWidth : asset.width, displayHeight = tiled ? 256 + crop.height : asset.height
  const ratio = Math.min(1, 1000 / displayWidth, 700 / displayHeight)
  const width = Math.round(displayWidth * ratio), height = Math.round(displayHeight * ratio)
  const settings = { format: 'png' as const, fps, colors: 256, start: 0, end: Math.min(asset.duration, 20), encoder }
  useEffect(() => {
    const background = sourcePreview.current!.getContext('2d')!, main = mainPreview.current!.getContext('2d')!, side = sidePreview.current!.getContext('2d')!
    const full = canvas(615, crop.height), output = full.getContext('2d')!
    let iterator = asset.gif ? gifFrames(asset) : undefined, frame = iterator?.next()
    const duration = asset.gif ? asset.gif.frames.reduce((sum, f) => sum + ('image' in f ? (f.gce?.delay || 10) * 10 : 0), 0) : 0
    let start = performance.now(), animation = 0
    if (asset.video && !busy) { asset.video.loop = true; void asset.video.play().catch(() => {}) }
    function paint(now: number) {
      let source: CanvasImageSource | undefined = asset.image || asset.video
      if (iterator) {
        if (now - start >= duration) { start = now; iterator = gifFrames(asset); frame = iterator.next() }
        while (frame && !frame.done && frame.value.end <= now - start) frame = iterator.next()
        if (frame && !frame.done) source = frame.value.composite
      }
      if (source && !busy) {
        background.clearRect(0, 0, width, height)
        if (tiled) {
          const tile = canvas(asset.width, asset.height); tile.getContext('2d')!.drawImage(source, 0, 0)
          const pattern = background.createPattern(tile, 'repeat')!; pattern.setTransform(new DOMMatrix().scale(ratio))
          background.fillStyle = pattern; background.fillRect(0, 0, width, height)
        } else background.drawImage(source, 0, 0, width, height)
        background.fillStyle = 'rgba(0,0,0,.45)'; background.fillRect(0, 0, width, height)
        for (const [offset, partWidth] of (black ? [[0, 100], [100 + black, 406 - black], [515, 100]] : [[0, 506], [515, 100]])) {
          background.strokeStyle = '#8ad1ff'; background.lineWidth = 2
          background.strokeRect((region.x + offset * region.width / 615) * ratio, region.y * ratio, partWidth * region.width / 615 * ratio, region.height * ratio)
        }
        paintArtwork(output, source, asset, crop, black, tiled)
        main.clearRect(0, 0, 506, crop.height); main.drawImage(full, 0, 0, 506, crop.height, 0, 0, 506, crop.height)
        side.clearRect(0, 0, 100, crop.height); side.drawImage(full, 515, 0, 100, crop.height, 0, 0, 100, crop.height)
      }
      if (isAnimated(asset) && !busy) animation = requestAnimationFrame(paint)
    }
    animation = requestAnimationFrame(paint)
    return () => { cancelAnimationFrame(animation); asset.video?.pause() }
  }, [asset, crop, black, tiled, busy, width, height])
  useEffect(() => {
    if (isAnimated(asset)) return
    let cancelled = false
    const timer = setTimeout(() => {
      void renderArtwork(asset, crop, black, tiled, native, settings, () => {}).then(result => {
        if (!cancelled) setGenerated({ key, files: result })
      }).catch(error => { if (!cancelled) setNotice(String(error)) })
    }, 180)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [key])
  function change(value: Crop) { setManual(constrainArtwork(asset, value, tiled)); setNotice('') }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current || locked || busy) return
    const box = event.currentTarget.getBoundingClientRect()
    change({ ...drag.current.crop, x: drag.current.crop.x + (event.clientX - drag.current.x) * displayWidth / box.width,
      y: drag.current.crop.y + (event.clientY - drag.current.y) * displayHeight / box.height })
  }
  async function generate() {
    if (busy) return
    work('export'); setNotice(''); setProgress(0)
    try { setGenerated({ key, files: await generation.run((signal, report) => renderArtwork(asset, crop, black, tiled, native, { ...settings, signal }, report), setProgress) }) }
    catch (error) { setNotice(String(error)) } finally { work(undefined) }
  }
  async function save(file?: Output) {
    if (!files) return
    work('save'); setNotice('')
    try { if (file) await saveFile(file.blob, file.name); else await saveFile(await artworkZip(files), 'Artwork_Showcase.zip') }
    catch (error) { setNotice(String(error)) } finally { work(undefined) }
  }
  return <div className="editor artwork-editor">
    <aside className="controls"><h2>艺术作品展柜</h2><div className="meta"><b>{asset.name}</b><span>{asset.width} × {asset.height} · {asset.format}</span><span>{bytes(asset.bytes)}</span></div>
      <fieldset disabled={busy}><legend>裁切模式</legend>
        <label><input type="radio" checked={!blackEnabled} onChange={() => setBlackEnabled(false)} />标准模式</label>
        <label><input type="radio" checked={blackEnabled} onChange={() => setBlackEnabled(true)} />三段式黑边模式</label>
        {blackEnabled && <label>分隔黑缝宽度：{blackWidth} px<input aria-label="分隔黑缝宽度" type="range" min="0" max="150" value={blackWidth} onChange={e => setBlackWidth(+e.target.value)} /></label>}
        <label className="check"><input type="checkbox" checked={tiled} onChange={e => { setTiled(e.target.checked); setLocked(true); setManual(undefined) }} />平铺背景</label>
        <label className="check"><input type="checkbox" checked={!locked} onChange={e => { setLocked(!e.target.checked); setManual(automatic) }} />解锁编辑</label>
        {!locked && <><label>缩放 {Math.round(crop.zoom * 100)}%<input aria-label="艺术展柜缩放" type="range" min=".05" max="4" step=".01" value={crop.zoom} onChange={e => change({ ...crop, zoom: +e.target.value })} /></label>
          <div className="pan-controls">{[[-10, 0, '向左'], [10, 0, '向右'], [0, -10, '向上'], [0, 10, '向下']].map(([x, y, label]) => <button key={label} onClick={() => change({ ...crop, x: crop.x + Number(x) * region.width / 615, y: crop.y + Number(y) * region.width / 615 })}>{label}</button>)}</div></>}
        <button className="secondary" onClick={() => { setTiled(false); setLocked(false); setManual(fitArtwork(asset,pageWidth)); setNotice(asset.gif ? '缩放 GIF 请使用压缩导出；原生画质仍保持 1:1。' : '') }}>一键适配整图</button>
        <button className="secondary" onClick={() => { setLocked(true); setManual(undefined) }}>恢复自动裁切</button>
      </fieldset>
      <details><summary>页面对齐设置</summary><form className="alignment" onSubmit={e => { e.preventDefault(); const value = Number(pageDraft); if (!Number.isInteger(value) || value < 976 || value > 7680) { setNotice('请输入 976–7680 px 页面宽度。'); return } try { automaticArtwork(asset, value, tiled); setPageWidth(value); setLocked(true); setManual(undefined); setNotice('') } catch (error) { setNotice(String(error)) } }}>
        <label>Steam 页面宽度<input type="number" disabled={busy} value={pageDraft} onChange={e => setPageDraft(e.target.value)} /></label><button disabled={busy}>应用页面宽度</button></form></details>
    </aside>
    <section className="preview"><h2>背景与双图裁切区域</h2><div className="background-stage"><canvas ref={sourcePreview} width={width} height={height} aria-label="艺术展柜背景裁切框" className={locked ? '' : 'movable'} onPointerDown={e => { if (locked || busy) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, crop } }} onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined }} /></div>
      <h2 className="artwork-preview-title">最终成图 · 间隔 9 px 不输出</h2><div className="artwork-pair"><canvas ref={mainPreview} width={506} height={crop.height} aria-label="艺术展柜大图预览" /><div className="artwork-gap" /><canvas ref={sidePreview} width={100} height={crop.height} aria-label="艺术展柜小图预览" /></div>

    </section>
    <aside className="results"><h2>导出两张图片</h2><div className="export-meta"><span>大图 506 × {crop.height} px</span><span>小图 100 × {crop.height} px</span></div>
      {asset.gif && <fieldset disabled={busy}><legend>GIF 导出</legend><label><input type="radio" checked={native} onChange={() => setNative(true)} />原生画质导出</label><label><input type="radio" checked={!native} onChange={() => setNative(false)} />现有压缩导出</label><small>原始帧与颜色，1:1 裁切，不限大小。</small></fieldset>}
      {asset.video && <fieldset disabled={busy}><legend>视频 GIF 编码器</legend><select value={encoder} onChange={e => setEncoder(e.target.value as VideoEncoder)}><option value="original">原有编码器</option><option value="gifski" disabled={!isTauri()}>gifski（高质量编码，默认）</option></select></fieldset>}
      {isAnimated(asset) && <><label>帧率（压缩／视频）<input type="number" min="1" max="50" disabled={busy || (!!asset.gif && native)} value={fps} onChange={e => setFps(Math.max(1, Math.min(50, +e.target.value || 15)))} /></label><button className="primary" disabled={busy} onClick={() => void generate()}>生成双图</button>{generation.active && <button className="secondary" disabled={generation.canceling} onClick={() => generation.cancel()}>{generation.canceling ? '正在取消…' : '取消任务'}</button>}{busy && <progress value={progress} max="100" />}</>}
      {notice && <p className="warning" role="alert">{notice}</p>}
      {files?.map(file => <div className="file-result" key={file.name}><strong>{file.name}</strong><span>{file.width} × {file.height} · {bytes(file.blob.size)}</span><span className={asset.gif && native || (!!asset.video && encoder === 'gifski') || file.blob.size < sizeTarget ? 'good' : 'warning'}>{asset.gif && native ? '原生画质 · 不限体积' : asset.video && encoder === 'gifski' ? 'gifski 高质量 · 不限 5 MB' : file.blob.size < sizeTarget ? '体积符合目标' : '超过上传体积目标'}</span><button disabled={busy} onClick={() => void save(file)}>保存{file.width === 506 ? '大图' : '小图'}</button></div>)}
      {files && <button className="primary" disabled={busy} onClick={() => void save()}>ZIP 打包两张图片</button>}
      <details className="upload-guide"><summary>上传提示</summary><p>分别上传两张作品，展柜主位选大图，右侧选小图。背景设为全屏。</p></details>
    </aside>
  </div>
}
