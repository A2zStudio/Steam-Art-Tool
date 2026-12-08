import { DecoratedTextField } from './decorated-text-field'
import { useEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { loadAsset, type Asset } from './media'
import { saveFile, type Output, type VideoEncoder } from './export'
import { useGenerationTask } from './generation-task'
import { artLetters, musicDefaults, musicLimit, paintMusic, playerText, renderMusic, type LetterStyle, type MusicConfig } from './music'

const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`

function release(asset?: Asset) { if (asset) { asset.image?.close(); URL.revokeObjectURL(asset.url) } }

export function MusicPage({ busy, active, work }: { busy: boolean; active: boolean; work: (value: 'import' | 'export' | 'save' | undefined) => void }) {
  const [asset, setAsset] = useState<Asset>(), current = useRef<Asset | undefined>(undefined)
  const [config, setConfig] = useState(musicDefaults), [encoder, setEncoder] = useState<VideoEncoder>(isTauri() ? 'gifski' : 'original')
  const [title, setTitle] = useState('作品名'), [creator, setCreator] = useState('xxx'), [style, setStyle] = useState<LetterStyle>('plain'), [creatorStyle, setCreatorStyle] = useState<LetterStyle>('plain')
  const [elapsed, setElapsed] = useState('0:25'), [duration, setDuration] = useState('3:56'), [compact, setCompact] = useState(true)
  const [editedDescription, setEditedDescription] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState(''), [progress, setProgress] = useState(0), [playing, setPlaying] = useState(true)
  const [generated, setGenerated] = useState<{ key: string; output: Output }>(), [url, setUrl] = useState('')
  const input = useRef<HTMLInputElement>(null), preview = useRef<HTMLCanvasElement>(null), generation = useGenerationTask()
  const key = JSON.stringify([asset?.id, config, encoder]), output = generated?.key === key ? generated.output : undefined
  const styledTitle = artLetters(title, style)
  let description = '', timeError = ''
  try { description = playerText(artLetters(creator, creatorStyle), elapsed, duration, compact) }
  catch (error) { timeError = error instanceof Error ? error.message : String(error) }
  const displayedDescription = editedDescription ?? (description || timeError)
  useEffect(() => () => release(current.current), [])
  useEffect(() => {
    if (!output) { setUrl(''); return }
    const next = URL.createObjectURL(output.blob); setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [output])
  useEffect(() => {
    const ctx = preview.current?.getContext('2d')
    if (!ctx || !asset || !active || busy) return
    let frame = 0, start = performance.now()
    function draw(now: number) {
      paintMusic(ctx!, asset!, config, playing ? ((now - start) / (config.seconds * 1000)) % 1 : 0)
      if (playing) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [asset, config, active, busy, playing])
  function update(value: Partial<MusicConfig>) { setConfig(previous => ({ ...previous, ...value })) }
  async function importFile(file?: File) {
    if (!file || busy) return
    work('import'); setNotice('')
    let next: Asset | undefined
    try {
      next = await loadAsset(file, file.name)
      if (!next.image) throw new Error('音乐封面请选择 JPG、PNG 或静态 WebP 图片。')
      release(current.current); current.current = next; setAsset(next); next = undefined
      setGenerated(undefined); setConfig(previous => ({ ...previous, zoom: 1, panX: 0, panY: 0 }))
    } catch (error) { release(next); setNotice(String(error)) }
    finally { work(undefined) }
  }
  async function generate() {
    if (!asset || busy) return
    work('export'); setNotice(''); setProgress(0)
    try {
      const result = await generation.run((signal, report) => renderMusic(asset, config, encoder, signal, report), setProgress)
      setGenerated({ key, output: result })
      setNotice(result.blob.size < musicLimit ? '封面已生成，低于 2 MB。' : '当前结果仍超过 2 MB，未允许导出。请选择较小尺寸、较低帧率或关闭高光后重试。')
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)) }
    finally { work(undefined) }
  }
  async function save() {
    if (!output || output.blob.size >= musicLimit || busy) return
    work('save')
    try { if (await saveFile(output.blob, 'Music_Cover.gif')) setNotice('已保存 Music_Cover.gif。') }
    catch (error) { setNotice(String(error)) }
    finally { work(undefined) }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice('已复制。') }
    catch { setNotice('复制失败，请选择下方文字手动复制。') }
  }
  return <section className="music-page" aria-label="音乐展柜" onDragOver={event => { event.preventDefault(); event.stopPropagation() }} onDrop={event => {
    event.preventDefault(); event.stopPropagation(); void importFile(event.dataTransfer.files[0])
  }}>
    <div className="panel-title"><h1>音乐展柜</h1><span>指南封面 · 旋转唱片</span></div>
    <input ref={input} type="file" hidden accept=".jpg,.jpeg,.png,.webp" onChange={event => { void importFile(event.target.files?.[0]); event.target.value = '' }} />
    <div className="music-layout">
      <aside className="controls"><h2>专辑封面</h2><button className="primary" disabled={busy} onClick={() => input.current?.click()}>导入封面</button>
        {asset ? <p>{asset.name}<br />{asset.width} × {asset.height} · {mb(asset.bytes)}</p> : <p>拖入 JPG、PNG 或 WebP 图片。</p>}
        <fieldset disabled={busy}><legend>画面与动画</legend>
          <label>输出尺寸<select aria-label="音乐封面尺寸" value={config.size} onChange={e => update({ size: +e.target.value })}>{[320, 256, 195].map(n => <option key={n} value={n}>{n} × {n}</option>)}</select></label>
          <label>每圈秒数<input aria-label="音乐旋转周期" type="number" min="2" max="20" step=".5" value={config.seconds} onChange={e => update({ seconds: +e.target.value })} /></label>
          <label>帧率<input aria-label="音乐帧率" type="number" min="5" max="45" value={config.fps} onChange={e => update({ fps: +e.target.value })} /></label>
          <label>封面缩放<input type="range" min="1" max="4" step=".05" value={config.zoom} onChange={e => update({ zoom: +e.target.value })} /></label>
          <label>左右取景<input type="range" min="-1" max="1" step=".02" value={config.panX} onChange={e => update({ panX: +e.target.value })} /></label>
          <label>上下取景<input type="range" min="-1" max="1" step=".02" value={config.panY} onChange={e => update({ panY: +e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={config.reverse} onChange={e => update({ reverse: e.target.checked })} />逆时针旋转</label>
        </fieldset>
        <fieldset disabled={busy}><legend>唱片效果</legend>{([
          ['vinyl', '黑胶盘面'], ['needle', '固定唱针'], ['hole', '中心孔'], ['shine', '高光'], ['transparent', '透明背景'],
        ] as const).map(([field, label]) => <label className="check" key={field}><input type="checkbox" checked={config[field]} onChange={e => update({ [field]: e.target.checked })} />{label}</label>)}
          {config.vinyl && <label>封面占唱片直径 · {Math.round(config.coverRatio * 100)}%<input aria-label="黑胶封面占比" type="range" min=".25" max=".85" step=".01" value={config.coverRatio} onChange={e => update({ coverRatio: +e.target.value })} /></label>}
          {!config.transparent && <label>背景颜色<input type="color" value={config.background} onChange={e => update({ background: e.target.value })} /></label>}
          <button className="secondary" onClick={() => setConfig(musicDefaults())}>恢复默认</button>
        </fieldset>
      </aside>
      <div className="music-center"><div className="music-card"><h2>封面预览</h2><div className="music-cover checker"><canvas ref={preview} width={config.size} height={config.size} aria-label="音乐旋转封面预览" /></div>
        <button className="secondary" disabled={!asset || busy} onClick={() => setPlaying(value => !value)}>{playing ? '暂停预览' : '播放预览'}</button>
        <h2 className="artwork-preview-title">展示文字</h2><div className="music-player"><strong>{styledTitle}</strong><pre>{displayedDescription}</pre></div>
        <small>按钮与进度为装饰，不播放音频；实际换行以 Steam 页面为准。</small>
      </div>
      <div className="music-card"><h2>标题与艺术字</h2><fieldset disabled={busy}>
        <DecoratedTextField label="作品名" ariaLabel="音乐作品名" field="title" value={title} style={style} disabled={busy} change={setTitle} changeStyle={setStyle} />
        <DecoratedTextField label="歌手／创作者" ariaLabel="音乐创作者" field="creator" value={creator} style={creatorStyle} disabled={busy} change={setCreator} changeStyle={setCreatorStyle} />
        {editedDescription !== undefined && <small>手动描述保持原样；恢复自动生成后，创作者样式会同步到描述。</small>}
        <div className="music-times"><label>当前时间<input aria-label="音乐当前时间" value={elapsed} onChange={e => setElapsed(e.target.value)} placeholder="0:25" /></label>
          <label>总时长<input aria-label="音乐总时长" value={duration} onChange={e => setDuration(e.target.value)} placeholder="3:56" /></label></div>
        <label className="check"><input type="checkbox" checked={compact} onChange={e => setCompact(e.target.checked)} />紧凑播放器</label>
      </fieldset><label>指南标题<input readOnly aria-label="生成的指南标题" value={styledTitle} /></label>
        <button className="secondary" disabled={!styledTitle.trim()} onClick={() => void copy(styledTitle)}>复制标题</button>
        <label>指南描述{editedDescription !== undefined && ' · 手动编辑'}<textarea aria-label="生成的指南描述" rows={5} value={displayedDescription} onChange={e => setEditedDescription(e.target.value)} /></label>
        <button className="secondary" disabled={!displayedDescription.trim() || (editedDescription === undefined && !!timeError)} onClick={() => void copy(displayedDescription)}>复制描述</button>
        {editedDescription !== undefined && <button className="secondary" disabled={!!timeError} onClick={() => setEditedDescription(undefined)}>恢复自动生成</button>}
      </div></div>
      <aside className="results"><h2>封面导出</h2><fieldset disabled={busy}><label>GIF 编码器<select aria-label="音乐GIF编码器" value={encoder} onChange={e => setEncoder(e.target.value as VideoEncoder)}><option value="gifski" disabled={!isTauri()}>gifski（高质量）</option><option value="original">原有编码器</option></select></label></fieldset>
        <p>{config.size} × {config.size} px · 每圈 {config.seconds} 秒</p><small>上限 2 MB，安全目标 1.9 MB。超限时尝试压缩，保留分辨率与帧率。</small>
        <button className="primary" disabled={busy || !asset} onClick={() => void generate()}>生成旋转 GIF</button>
        {generation.active && <><p>{generation.canceling ? '正在清理任务…' : progress >= 70 ? '正在压缩并检查 2 MB 限制…' : '正在绘制和编码封面…'}</p><progress value={progress} max="100" /><button className="secondary" disabled={generation.canceling} onClick={() => generation.cancel()}>{generation.canceling ? '正在取消…' : '取消任务'}</button></>}
        {output && <div className="file-result"><strong>Music_Cover.gif</strong><span>{output.width} × {output.height} · {mb(output.blob.size)}</span><small className={output.blob.size < musicLimit ? 'good' : 'warning'}>{output.blob.size < musicLimit ? '低于 2 MB' : '超过 2 MB，需调整'}</small>
          {url && <img className="music-export-preview" src={url} alt="实际导出 GIF" />}<button className="primary" disabled={busy || output.blob.size >= musicLimit} onClick={() => void save()}>保存封面 GIF</button></div>}
        {notice && <p role="status" className="warning">{notice}</p>}
        <details className="upload-guide"><summary>Steam 展示步骤</summary><ol><li>在 Steam 社区创建指南，填写标题和描述。</li><li>将 GIF 上传为指南封面，完成必要内容后发布。</li><li>在个人资料编辑中添加“最喜爱的指南”展柜，选择该指南。</li></ol>
          <a href="https://steamcommunity.com/guides" target="_blank" rel="noreferrer" onClick={event => { if (isTauri()) { event.preventDefault(); void openUrl('https://steamcommunity.com/guides').catch(error => setNotice(String(error))) } }}>Steam 指南入口 ↗</a>
        </details>
      </aside>
    </div>
  </section>
}
