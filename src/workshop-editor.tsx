import { useGenerationTask } from './generation-task'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { canvas, gifFrames, isAnimated, type Asset } from './media'
import { saveFile, type Output, type Settings, type VideoEncoder } from './export'
import { artworkZip } from './artwork-export'
import { renderWorkshop, workshopLimit } from './workshop-export'
import { paintWorkshop, workshopDefaults, workshopPlan, type WorkshopConfig, type WorkshopPreset } from './workshop'
const size = (value: number) => `${(value / 1_000_000).toFixed(2)} MB`
const guide = 'https://designyourprofile.com/guides/workshop-showcase-without-owning-a-game'
const initial = (): WorkshopConfig => ({ preset: 'dyp', ...workshopDefaults.dyp, fit: 'contain', zoom: 1, panX: 0, panY: 0 })
function WorkshopPreview({ asset, config, busy, locked, change }: { asset: Asset; config: WorkshopConfig; busy: boolean; locked: boolean; change: (value: WorkshopConfig) => void }) {
  const full = useRef<HTMLCanvasElement>(null), combined = useRef<HTMLCanvasElement>(null)
  const parts = useRef<(HTMLCanvasElement | null)[]>([])
  const drag = useRef<{ x: number; y: number; config: WorkshopConfig } | undefined>(undefined)
  const plan = useMemo(() => workshopPlan(config), [config])
  useEffect(() => {
    if (busy) return
    const work = canvas(plan.width, plan.height), ctx = work.getContext('2d')!
    let iterator = asset.gif ? gifFrames(asset) : undefined, frame = iterator?.next()
    let start = performance.now(), animation = 0
    const duration = asset.gif ? asset.gif.frames.reduce((n, f) => n + ('image' in f ? (f.gce?.delay || 10) * 10 : 0), 0) : 0
    if (asset.video) { asset.video.loop = true; void asset.video.play().catch(() => {}) }
    function paint(now: number) {
      let source: CanvasImageSource | undefined = asset.image || asset.video
      if (iterator) {
        if (now - start >= duration) { start = now; iterator = gifFrames(asset); frame = iterator.next() }
        while (frame && !frame.done && frame.value.end <= now - start) frame = iterator.next()
        if (frame && !frame.done) source = frame.value.composite
      }
      if (source) {
        paintWorkshop(ctx, source, asset, config)
        const background = full.current?.getContext('2d'), row = combined.current?.getContext('2d')
        if (background) {
          background.clearRect(0, 0, plan.width, plan.height); background.drawImage(work, 0, 0)
          background.strokeStyle = '#8ad1ff'; background.lineWidth = Math.max(1, plan.width / 700)
          for (const slice of plan.slices) background.strokeRect(slice.x + .5, .5, slice.width - 1, plan.height - 1)
        }
        if (row) {
          row.clearRect(0, 0, plan.width - plan.margin, plan.height)
          row.fillStyle = '#111923'; row.fillRect(0, 0, plan.width - plan.margin, plan.height)
        }
        for (const [i, slice] of plan.slices.entries()) {
          const part = parts.current[i]?.getContext('2d')
          part?.clearRect(0, 0, slice.width, plan.height)
          part?.drawImage(work, slice.x, 0, slice.width, plan.height, 0, 0, slice.width, plan.height)
          row?.drawImage(work, slice.x, 0, slice.width, plan.height, slice.x - plan.margin, 0, slice.width, plan.height)
        }
      }
      if (isAnimated(asset)) animation = requestAnimationFrame(paint)
    }
    animation = requestAnimationFrame(paint)
    return () => { cancelAnimationFrame(animation); asset.video?.pause() }
  }, [asset, config, plan, busy])
  return <section className="preview workshop-preview">
    <div className="panel-title"><h2>完整画布与切片区域</h2><span>{plan.width} × {plan.height} px</span></div>
    <div className="result-stage"><canvas ref={full} width={plan.width} height={plan.height} aria-label="Workshop 完整画布" className={locked ? '' : 'movable'}
      onPointerDown={event => { if (locked || busy) return; event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, config } }}
      onPointerMove={event => { if (!drag.current || locked || busy) return; const rect = event.currentTarget.getBoundingClientRect(); change({ ...drag.current.config,
        panX: drag.current.config.panX + (event.clientX - drag.current.x) * plan.width / rect.width,
        panY: drag.current.config.panY + (event.clientY - drag.current.y) * plan.height / rect.height }) }}
      onLostPointerCapture={() => { drag.current = undefined }} /></div>
    <h2 className="artwork-preview-title">五张独立切片 · 1 → 5</h2>
    <div className="workshop-pieces">{plan.slices.map((slice, i) => <div key={slice.name}><canvas ref={value => { parts.current[i] = value }} width={slice.width} height={plan.height} aria-label={`Workshop 切片 ${i + 1}`} /><small>{i + 1} · {slice.width} × {plan.height}</small></div>)}</div>
    <h2 className="artwork-preview-title">展柜横向组合预览</h2>
    <div className="result-stage"><canvas ref={combined} width={plan.width - plan.margin} height={plan.height} aria-label="Workshop 组合效果" /></div>

  </section>
}
export function WorkshopEditor({ asset, busy, work }: { asset: Asset; busy: boolean; work: (value: 'import' | 'export' | 'save' | undefined) => void }) {
  const generation = useGenerationTask()
  const longClipDialog = useRef<HTMLDialogElement>(null)
  const [config, setConfig] = useState<WorkshopConfig>(initial)
  const [savedPresets, setSavedPresets] = useState<Record<WorkshopPreset, WorkshopConfig>>(() => Object.fromEntries(Object.entries(workshopDefaults).map(([preset, value]) => [preset, { ...initial(), ...value, preset }])) as Record<WorkshopPreset, WorkshopConfig>)
  const [locked, setLocked] = useState(true), [encoder, setEncoder] = useState<VideoEncoder>('gifski')
  const [mode, setMode] = useState<'native' | 'quality' | 'compress'>(asset.gif ? 'native' : 'quality')
  const [fps, setFps] = useState(15), [start, setStart] = useState(0), [end, setEnd] = useState(Math.min(20, asset.duration))
  const [format, setFormat] = useState<'png' | 'jpeg'>('png')
  const [notice, setNotice] = useState(''), [progress, setProgress] = useState(0), [preparing, setPreparing] = useState(false)
  const [generated, setGenerated] = useState<{ key: string; files: Output[] }>()
  const plan = useMemo(() => workshopPlan(config), [config])
  const key = JSON.stringify([config, mode, encoder, fps, start, end, format])
  const files = generated?.key === key ? generated.files : []
  const animated = isAnimated(asset), native = !!asset.gif && mode === 'native'
  const settings: Settings = { format, fps, colors: 256, start, end, encoder }
  function update(value: WorkshopConfig) {
    try { workshopPlan(value); setConfig(value); setSavedPresets(previous => ({ ...previous, [value.preset]: value })); setNotice('') }
    catch (error) { setNotice(String(error instanceof Error ? error.message : error)) }
  }
  useEffect(() => {
    if (animated || busy) return
    let cancelled = false
    setPreparing(true)
    const timer = setTimeout(() => {
      void renderWorkshop(asset, config, 'quality', { format, fps: 15, colors: 256, start: 0, end: 0 }, () => {}).then(result => {
        if (!cancelled) setGenerated({ key, files: result })
      }).catch(error => { if (!cancelled) setNotice(String(error)) }).finally(() => { if (!cancelled) setPreparing(false) })
    }, 180)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [asset, config, key, format, animated, busy])
  async function generate(confirmed = false) {
    if (busy) return
    if (asset.video && (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > asset.duration + .001 || end <= start)) {
      setNotice('请选择视频时长范围内有效的起点与终点。'); return
    }
    if (asset.video && end - start > 60 && !confirmed) {
      longClipDialog.current?.showModal(); return
    }
    work('export'); setNotice(''); setProgress(0)
    try {
      const result = await generation.run((signal, report) => renderWorkshop(asset, config, mode, { ...settings, signal }, report), setProgress)
      setGenerated({ key, files: result })
      setNotice(!native && result.some(file => file.blob.size >= workshopLimit) ? '部分文件仍超过 5 MiB，已保留较高画质。可缩短片段或主动调整帧率、画布后重试；不会强行降质。' : '五张文件已生成。')
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)) }
    finally { work(undefined) }
  }
  async function save(file?: Output) {
    if (busy || !files.length) return
    work('save')
    try { if (file) await saveFile(file.blob, file.name); else await saveFile(await artworkZip(files), 'Workshop_Showcase.zip') }
    catch (error) { setNotice(String(error)) }
    finally { work(undefined) }
  }
  return <div className="editor workshop-editor">
    <dialog ref={longClipDialog} aria-labelledby="workshop-long-clip-title">
      <h2 id="workshop-long-clip-title">生成较长片段？</h2>
      <p>当前片段 {(end - start).toFixed(1)} 秒，超过 60 秒。生成五张 GIF 可能耗时较长，占用更多内存，文件也可能超过 5 MiB。</p>
      <button autoFocus className="secondary" onClick={() => longClipDialog.current?.close()}>返回调整</button>
      <button className="primary" onClick={() => { longClipDialog.current?.close(); void generate(true) }}>继续生成</button>
    </dialog>
    <aside className="controls"><h2>创意工坊展柜</h2><div className="meta"><b>{asset.name}</b><span>{asset.width} × {asset.height} · {asset.format}</span><span>{size(asset.bytes)}</span>{animated && <span>{asset.duration.toFixed(2)} 秒{asset.gif && ` · ${asset.frames} 帧`}</span>}</div>
      <fieldset disabled={busy}><legend>画布模板（社区）</legend>
        <label>模板<select aria-label="Workshop 画布模板" value={config.preset} onChange={event => { update(savedPresets[event.target.value as WorkshopPreset]); setLocked(true) }}>
          <option value="steamzone">SteamZone · 630 × 354</option><option value="dyp">Design Your Profile · 800 × 450</option><option value="traditional">传统 · 750 × 自定义高度</option><option value="custom">自定义画布</option>
        </select></label>
        <label>画布宽度（px）<input aria-label="Workshop 画布宽度" type="number" min="5" max="4096" disabled={config.preset !== 'custom'} value={config.width} onChange={event => update({ ...config, width: +event.target.value })} /></label>
        <label>画布高度（px）<input aria-label="Workshop 画布高度" type="number" min="1" max="2000" disabled={config.preset === 'steamzone' || config.preset === 'dyp'} value={config.height} onChange={event => update({ ...config, height: +event.target.value })} /></label>
        <label>{config.preset === 'steamzone' ? '片内黑边（px）' : '切片间距（px）'}<input aria-label="Workshop 切片间距" type="number" min="0" max="150" disabled={config.preset !== 'custom'} value={config.gap} onChange={event => update({ ...config, gap: +event.target.value })} /></label>

        <label>画面适配<select aria-label="Workshop 画面适配" value={config.fit} onChange={event => update({ ...config, fit: event.target.value as 'contain' | 'cover' })}><option value="contain">完整画面（留透明边）</option><option value="cover">填满画布（居中裁切）</option></select></label>
        {asset.gif && <button className="secondary" onClick={() => { update({ ...config, preset: 'custom', width: asset.width, height: asset.height, gap: 0, fit: 'contain', zoom: 1, panX: 0, panY: 0 }); setLocked(true) }}>使用原生尺寸画布</button>}
      </fieldset>
      <fieldset disabled={busy}><legend>画布微调</legend><label className="check"><input type="checkbox" checked={!locked} onChange={event => setLocked(!event.target.checked)} />解锁编辑</label>
        {!locked && <><label>缩放 · {Math.round(config.zoom * 100)}%<input aria-label="Workshop 缩放" type="range" min=".25" max="4" step=".01" value={config.zoom} onChange={event => update({ ...config, zoom: +event.target.value })} /></label>
          <div className="pan-controls">{[[-10, 0, '向左'], [10, 0, '向右'], [0, -10, '向上'], [0, 10, '向下']].map(([x, y, text]) => <button key={text} onClick={() => update({ ...config, panX: config.panX + Number(x), panY: config.panY + Number(y) })}>{text}</button>)}</div></>}
        <button className="secondary" onClick={() => { update({ ...config, zoom: 1, panX: 0, panY: 0 }); setLocked(true) }}>恢复自动布局</button>
      </fieldset>
    </aside>
    <WorkshopPreview asset={asset} config={config} busy={busy} locked={locked} change={update} />
    <aside className="results"><h2>五张图片导出</h2>{animated && <small>GIF 已自动完成 HEX 兼容处理。</small>}
      <fieldset disabled={busy}><legend>{animated ? '动画设置' : '导出设置'}</legend>
        {!animated && <label>格式<select value={format} onChange={event => setFormat(event.target.value as 'png' | 'jpeg')}><option value="png">PNG（保留透明）</option><option value="jpeg">JPG（白色底）</option></select></label>}
        {animated && <><label>导出方式<select aria-label="Workshop 导出方式" value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
          {asset.gif && <option value="native">原生画质导出（不限制大小）</option>}<option value="quality">高质量导出（不限制大小）</option><option value="compress">智能压缩（每张以 5 MiB 为目标）</option></select></label>
          {native ? <p>原始帧与颜色，1:1 裁切，不限大小。</p> : <label>GIF 编码器<select aria-label="Workshop GIF 编码器" value={encoder} onChange={event => setEncoder(event.target.value as VideoEncoder)}><option value="gifski" disabled={!isTauri()}>gifski（高质量，默认）</option><option value="original">原有编码器</option></select></label>}
          {asset.video && <><label>起点（秒）<input aria-label="Workshop 视频起点" type="number" min="0" max={asset.duration} step=".1" value={start} onChange={event => setStart(+event.target.value)} /></label>
            <label>终点（秒）<input aria-label="Workshop 视频终点" type="number" min="0" max={asset.duration} step=".1" value={end} onChange={event => setEnd(+event.target.value)} /></label>
            <label>帧率（fps）<input aria-label="Workshop 视频帧率" type="number" min="1" max="50" value={fps} onChange={event => setFps(Math.max(1, Math.min(50, +event.target.value || 15)))} /></label><small>可自定义片段时长，超过 60 秒需确认。</small></>}
          {asset.gif && !native && <small>高质量编码会重新量化颜色。</small>}
          {mode === 'compress' && <p>超限后保留画质，可手动调整。</p>}
        </>}
      </fieldset>
      {animated && <button className="primary" disabled={busy} onClick={() => void generate()}>{native ? '生成五张原生 GIF' : '生成五张 GIF'}</button>}
      {generation.active && <button className="secondary" disabled={generation.canceling} onClick={() => generation.cancel()}>{generation.canceling ? '正在取消…' : '取消任务'}</button>}{busy && <progress value={progress} max="100" />}{notice && <p role="status" className="warning">{notice}</p>}
      {!animated && preparing && <p>正在更新五张图片…</p>}
      {files.map((file, i) => <div className="file-result" key={file.name}><strong>{file.name}</strong><span>{file.width} × {file.height} px · {size(file.blob.size)}</span><small className={native || file.blob.size < workshopLimit ? 'good' : 'warning'}>{native ? '原生画质 · 不限制大小' : file.blob.size < workshopLimit ? '低于 5 MiB（5.24 MB）' : '超过 5 MiB，需进一步调整'}</small><button className="secondary" disabled={busy} onClick={() => void save(file)}>保存第 {i + 1} 张</button></div>)}
      <button className="primary" disabled={busy || files.length !== 5} onClick={() => void save()}>ZIP 打包五张图片</button>
      <details className="upload-guide"><summary>上传提示</summary><p>按 01–05 顺序上传，在创意工坊展柜中从左到右排列。</p>
        <a href={guide} target="_blank" rel="noreferrer" onClick={event => { if (isTauri()) { event.preventDefault(); void openUrl(guide).catch(error => setNotice(String(error))) } }}>社区非官方上传指南 ↗</a>
      </details>
    </aside>
  </div>
}
