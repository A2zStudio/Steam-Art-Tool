import { useAssessment } from './assessment'
import { useEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { gifFrames, loadAsset, type Asset } from './media'
import { saveFile, type Output } from './export'
import { artworkZip } from './artwork-export'
import { CompressionTask, compressionDefaults, compressionParamsText, gifTimingKey, releaseCompressionAsset, type Compressed, type CompressionOptions, type CompressionParams, type CompressionStatus } from './compression'
const size = (value: number) => `${(value / 1_000_000).toFixed(2)} MB`
function Preview({ inputs, result, busy, replay }: { inputs: Asset[]; result?: Compressed; busy: boolean; replay: number }) {
  const original = useRef<(HTMLCanvasElement | null)[]>([]), compressed = useRef<(HTMLCanvasElement | null)[]>([])
  useEffect(() => {
    if (!inputs.length || busy) return
    const sources = inputs.map((asset, index) => ({ asset, index, output: false })).concat(result?.assets.map((asset, index) => ({ asset, index, output: true })) || [])
    const playing = sources.map(source => { const iterator = gifFrames(source.asset); return { ...source, iterator, frame: iterator.next(), start: performance.now(), duration: source.asset.gif!.frames.reduce((sum, frame) => sum + ('image' in frame ? (frame.gce?.delay || 10) * 10 : 0), 0) } })
    const start = performance.now();playing.forEach(item => { item.start = start })
    let animation = 0
    function paint(now: number) {
      for (const item of playing) {
        if (now - item.start >= item.duration) { item.start = start + Math.floor((now - start) / item.duration) * item.duration; item.iterator = gifFrames(item.asset); item.frame = item.iterator.next() }
        while (!item.frame.done && item.frame.value.end <= now - item.start) item.frame = item.iterator.next()
        const context = (item.output ? compressed : original).current[item.index]?.getContext('2d')
        if (context && !item.frame.done) { context.clearRect(0, 0, item.asset.width, item.asset.height); context.drawImage(item.frame.value.composite, 0, 0) }
      }
      animation = requestAnimationFrame(paint)
    }
    animation = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(animation)
  }, [inputs, result, busy, replay])
  return <section className="compression-previews"><h2>原始 GIF</h2><div className="compression-strip" style={{ gridTemplateColumns: `repeat(${Math.min(inputs.length, 5)}, minmax(0, 1fr))` }}>{inputs.map((asset, index) => <div key={asset.id}><canvas ref={value => { original.current[index] = value }} width={asset.width} height={asset.height} aria-label={`压缩前预览 ${index + 1}`} /><small>{index + 1} · {asset.name}</small></div>)}</div>
    {result && <><h2>压缩结果</h2><div className="compression-strip" style={{ gridTemplateColumns: `repeat(${Math.min(inputs.length, 5)}, minmax(0, 1fr))` }}>{result.assets.map((asset, index) => <div key={asset.id}><canvas ref={value => { compressed.current[index] = value }} width={asset.width} height={asset.height} aria-label={`压缩后预览 ${index + 1}`} /><small>{index + 1} · {size(asset.bytes)}</small></div>)}</div></>}
  </section>
}
export function CompressionPage({ busy, work, active }: { busy: boolean; work: (value: 'import' | 'export' | 'save' | undefined) => void; active: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [assets, setAssets] = useState<Asset[]>([]), [result, setResult] = useState<Compressed>()
  const [mode, setMode] = useState<'smart' | 'advanced'>('smart'), [group, setGroup] = useState<CompressionOptions['group']>('independent')
  const [params, setParams] = useState<CompressionParams>(compressionDefaults), [target, setTarget] = useState('4.8')
  const [notice, setNotice] = useState(''), [status, setStatus] = useState<CompressionStatus>(), [replay, setReplay] = useState(0)
  const task = useRef<CompressionTask | undefined>(undefined), lock = useRef(false)
  useEffect(() => () => assets.forEach(releaseCompressionAsset), [assets])
  useEffect(() => () => result?.assets.forEach(releaseCompressionAsset), [result])
  async function importFiles(files: File[]) {
    if (busy || lock.current || !files.length) return
    lock.current = true; work('import'); setNotice('')
    const loaded: Asset[] = []
    try {
      if (files.length > 20 || files.reduce((sum, file) => sum + file.size, 0) > 256 * 1024 * 1024) throw new Error('每批最多 20 个 GIF，总计不超过 256 MiB。')
      for (const file of files) {
        const asset = await loadAsset(file, file.name)
        if (!asset.gif || asset.width * asset.height > 8_000_000 || asset.frames > 5000) { releaseCompressionAsset(asset); throw new Error(`${file.name}：请选择 800 万像素、5000 帧以内的 GIF。`) }
        loaded.push(asset)
      }
      setAssets(loaded); setResult(undefined); setStatus(undefined); setGroup(loaded.length === 5 ? 'workshop' : 'independent')
    } catch (error) { loaded.forEach(releaseCompressionAsset); setNotice(error instanceof Error ? error.message : String(error)) }
    finally { lock.current = false; work(undefined) }
  }
  async function compress() {
    if (busy || !assets.length) return
    const bytes = Math.floor(Number(target) * 1024 * 1024)
    if (!Number.isFinite(bytes) || bytes < 1024 || bytes > 5 * 1024 * 1024) { setNotice('目标大小须为 0.001–5 MiB。'); return }
    if (group === 'workshop' && (assets.length !== 5 || assets.some(asset => gifTimingKey(asset) !== gifTimingKey(assets[0])))) { setNotice('五图模式需要五张尺寸、逐帧延时和循环次数完全一致的 GIF。'); return }
    work('export'); setNotice(''); setStatus({ phase: 'prepare', round: 0, total: 0, file: 0, message: '正在准备…' })
    const running = new CompressionTask(); task.current = running
    try {
      const next = await running.run(assets, { mode, group, params, targetBytes: bytes }, setStatus)
      setResult(next); setNotice(next.report.notice); setStatus(undefined); setReplay(value => value + 1)
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); setStatus(undefined) }
    finally { task.current = undefined; work(undefined) }
  }
  async function save(output?: Output) {
    if (!result || busy) return
    work('save')
    try { await saveFile(output?.blob || await artworkZip(result.outputs), output?.name || 'GIF_Compressed.zip') }
    catch (error) { setNotice(String(error)) }
    finally { work(undefined) }
  }
  const assessment=useAssessment(assets,group,target,busy,work,setResult,value=>{setParams(value);setMode('advanced')})
  const update = (value: Partial<CompressionParams>) => setParams(previous => ({ ...previous, ...value }))
  if (!active) return null
  return <section className="compression-page" aria-label="GIF 压缩工具" onDragOver={event => { event.preventDefault(); event.stopPropagation() }} onDrop={event => { event.preventDefault(); event.stopPropagation(); void importFiles(Array.from(event.dataTransfer.files)) }}>
    <div className="compression-heading"><h1>GIF 压缩</h1><button className="secondary" disabled={busy} onClick={() => input.current?.click()}>导入 GIF（可多选）</button></div>
    <input ref={input} type="file" accept=".gif,image/gif" multiple hidden aria-label="压缩 GIF 文件选择" onChange={event => { const files = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; void importFiles(files) }} />
    <div className="compression-layout"><aside className="controls"><fieldset disabled={busy}><legend>压缩模式</legend><div className="theme-options"><button className={mode === 'smart' ? 'primary' : 'secondary'} onClick={() => setMode('smart')}>智能压缩</button><button className={mode === 'advanced' ? 'primary' : 'secondary'} onClick={() => setMode('advanced')}>高级压缩</button></div>
      <label>目标大小（每张 MiB）<input aria-label="GIF 压缩目标" type="number" min="0.001" max="5" step="0.1" value={target} onChange={event => setTarget(event.target.value)} /></label>
      <label>批量方式<select aria-label="GIF 批量压缩方式" value={group} onChange={event => setGroup(event.target.value as typeof group)}><option value="independent">独立参数</option><option value="uniform">统一参数</option><option value="workshop">创意工坊五图（统一参数）</option></select></label>
      {mode === 'smart' && <small>保留尺寸和时间轴；五图以最大文件为准。</small>}
      {mode === 'advanced' && <><label>结构优化<select aria-label="Gifsicle 优化等级" value={params.optimization} onChange={event => update({ optimization: +event.target.value })}>{[0,1,2,3].map(value => <option key={value} value={value}>O{value}{value === 3 ? '（最高）' : ''}</option>)}</select></label>
        <label>Lossy · {params.lossy}<input aria-label="Gifsicle Lossy" type="number" min="0" max="200" value={params.lossy} onChange={event => update({ lossy: Math.max(0, Math.min(200, Math.round(+event.target.value || 0))) })} /></label>
        <label className="check"><input type="checkbox" aria-label="调整调色板颜色" checked={params.colors !== null} onChange={event => update({ colors: event.target.checked ? 256 : null })} />调整颜色数量</label>
        {params.colors !== null && <label>颜色数<input aria-label="Gifsicle 颜色数量" type="number" min="2" max="256" value={params.colors} onChange={event => update({ colors: Math.max(2, Math.min(256, Math.round(+event.target.value || 256))) })} /></label>}
        <label>调色板策略<select aria-label="Gifsicle 调色板策略" value={params.colorMethod} onChange={event => update({ colorMethod: event.target.value })}><option value="diversity">原色优先</option><option value="blend-diversity">混合原色</option><option value="median-cut">中位切分</option></select></label>
        <label>抖动<select aria-label="Gifsicle 抖动" value={params.dither} onChange={event => update({ dither: event.target.value })}><option value="none">关闭</option><option value="ordered">有序抖动</option><option value="floyd-steinberg">Floyd–Steinberg</option><option value="atkinson">Atkinson</option></select></label>
        <label className="check"><input type="checkbox" checked={params.careful} onChange={event => update({ careful: event.target.checked })} />兼容性优先</label><small>{compressionParamsText(params)}</small>
        <button className="secondary" onClick={() => setParams(compressionDefaults())}>恢复默认参数</button>
      </>}
    </fieldset><button className="primary" disabled={busy || !assets.length || !isTauri()} onClick={() => void compress()}>开始压缩</button>
      {status && <><p role="status">{status.message}{status.round > 0 && ` · ${status.round}/${status.total} 轮上限`}</p><button className="secondary" onClick={() => void task.current?.cancel()}>取消压缩</button></>}
      {notice && <p className="warning" role="alert">{notice}</p>}
    </aside><div className="compression-main">{assets.length>0&&assessment}{assets.length ? <Preview inputs={assets} result={result} busy={busy || !active} replay={replay} /> : <div className="hex-drop">拖入 GIF，或点击「导入 GIF」</div>}
      {assets.length > 0 && <button className="secondary" disabled={busy} onClick={() => setReplay(value => value + 1)}>同步重播预览</button>}
      {result && <><div className="compression-summary"><b>{result.report.files.every(file => file.qualified) ? '全部达到目标' : '未全部达到目标'}</b><span>目标 {(result.report.targetBytes / 1024 / 1024).toFixed(2)} MiB · {result.report.rounds} 轮</span><button className="primary" disabled={busy} onClick={() => void save()}>ZIP 导出全部</button></div>
        <div className="compression-files">{result.report.files.map((file, index) => <div className="file-result" key={index}><strong>{file.name}</strong><span>{file.meta.width} × {file.meta.height} · {file.meta.delays.length} 帧 · {(file.meta.delays.reduce((a,b) => a+b,0) / 100).toFixed(2)} 秒</span><span>{size(file.before)} → {size(file.after)}</span><span>{file.after <= file.before ? `减少 ${((1-file.after/file.before)*100).toFixed(1)}%` : `增加 ${((file.after/file.before-1)*100).toFixed(1)}%`}</span><small>{compressionParamsText(file.params)}</small><span className={file.steamOk ? 'good' : 'warning'}>{file.steamOk ? '低于 Steam 5 MiB' : '超过 Steam 5 MiB'} · {file.qualified ? '达到目标' : '未达目标'}</span><button className="secondary" disabled={busy} onClick={() => void save(result.outputs[index])}>保存第 {index+1} 张</button></div>)}</div>
        <details className="compression-history"><summary>搜索记录 · {result.report.candidates.filter(candidate => candidate.qualified).length} 个合格候选</summary>{result.report.candidates.map((candidate,index) => <div key={index}><small>文件 {candidate.indices.map(index => index+1).join('、')} · {compressionParamsText(candidate.params)} · 最大 {size(candidate.maxBytes)} · {candidate.qualified ? '达标' : '未达标'}</small></div>)}</details>
      </>}
    </div></div>
  </section>
}
