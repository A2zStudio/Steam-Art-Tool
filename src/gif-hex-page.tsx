import { useRef, useState } from 'react'
import { saveFile } from './export'
import { hexOutputName, hexZip, patchGifTrailer, type HexFile } from './gif-hex'
const size = (bytes: number) => `${(bytes / 1_000_000).toFixed(2)} MB`
const labels = { processing: '处理中', success: '成功', skipped: '跳过', failed: '失败' }
export function GifHexPage({ busy, work }: { busy: boolean; work: (value: 'import' | 'save' | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<HexFile[]>([])
  const [notice, setNotice] = useState('')
  const importing = useRef(false)
  const successes = files.filter(file => file.status === 'success')
  async function importFiles(selected: File[]) {
    if (!selected.length || busy || importing.current) return
    importing.current = true; work('import'); setNotice('')
    const rows: HexFile[] = selected.map(file => ({ id: crypto.randomUUID(), name: file.name, status: 'processing', detail: '正在读取二进制数据…' }))
    const used = new Set(successes.map(file => file.outputName!.toLowerCase()))
    let total = successes.reduce((sum, file) => sum + (file.bytes?.length || 0), 0)
    setFiles(previous => [...previous, ...rows])
    try {
      for (const [index, file] of selected.entries()) {
        let result: HexFile
        try {
          if (file.size > 100 * 1024 * 1024) throw new Error('文件超过 104.86 MB，请分开处理。')
          if (total + file.size > 256 * 1024 * 1024) throw new Error('本批成功文件总量将超过 268.44 MB，请先导出并清空列表。')
          const source = new Uint8Array(await file.arrayBuffer())
          const bytes = patchGifTrailer(source)
          if (bytes) {
            total += bytes.length
            result = { ...rows[index], status: 'success', bytes, outputName: hexOutputName(file.name, used), detail: `末尾 0x3B → 0x21 · ${size(bytes.length)} · 仅修改 1 字节` }
          } else result = { ...rows[index], status: 'skipped', detail: `末尾为 0x${source[source.length - 1].toString(16).toUpperCase().padStart(2, '0')}，不是 0x3B；原文件未修改。` }
        } catch (error) { result = { ...rows[index], status: 'failed', detail: error instanceof Error ? error.message : String(error) } }
        setFiles(previous => previous.map(row => row.id === result.id ? result : row))
        await new Promise<void>(resolve => setTimeout(resolve, 0))
      }
    } finally { importing.current = false; work(undefined) }
  }
  async function save(file?: HexFile) {
    if (busy || !successes.length) return
    work('save'); setNotice('')
    try {
      const saved = file ? await saveFile(new Blob([file.bytes!]), file.outputName!) : await saveFile(hexZip(files), 'Steam_GIF_Compatibility.zip')
      if (saved) setNotice(file ? `已保存 ${file.outputName}` : `已导出 ${successes.length} 个 GIF。`)
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)) }
    finally { work(undefined) }
  }
  return <section className="hex-page" aria-label="GIF HEX 修复工具" onDragOver={event => { event.preventDefault(); event.stopPropagation() }} onDrop={event => {
    event.preventDefault(); event.stopPropagation(); void importFiles(Array.from(event.dataTransfer.files))
  }}>
    <h1>GIF HEX 修复</h1>
    <div className="hex-drop"><h2>拖入一个或多个 GIF</h2><p>只修改末尾字节，原文件保留。</p>
      <input ref={input} type="file" accept=".gif,image/gif" multiple hidden aria-label="GIF HEX 文件选择" onChange={event => { const selected = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; void importFiles(selected) }} />
      <button className="primary" disabled={busy} onClick={() => input.current?.click()}>选择 GIF（支持多选）</button>

    </div>
    <div className="hex-actions"><button className="primary" disabled={busy || !successes.length} onClick={() => void save()}>ZIP 导出成功文件（{successes.length}）</button><button className="secondary" disabled={busy || !files.length} onClick={() => { setFiles([]); setNotice('') }}>清空列表</button></div>
    {notice && <p role="status">{notice}</p>}
    {!!files.length && <div className="hex-list" role="table" aria-label="GIF HEX 处理结果">{files.map(file => <div role="row" key={file.id} className="hex-row">
      <div role="cell"><b>{file.name}</b>{file.outputName && <small>输出：{file.outputName}</small>}<small>{file.detail}</small></div>
      <span role="cell" className={file.status === 'success' ? 'good' : file.status === 'processing' ? '' : 'warning'}>{labels[file.status]}</span>
      <div role="cell">{file.status === 'success' && <button className="secondary" disabled={busy} onClick={() => void save(file)}>保存单个 GIF</button>}</div>
    </div>)}</div>}

  </section>
}
