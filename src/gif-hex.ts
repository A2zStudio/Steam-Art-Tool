import { zipSync } from 'fflate'

// Community compatibility edit only: do not decode, encode or touch GIF frames.
export function patchGifTrailer(source: Uint8Array): Uint8Array | undefined {
  const signature = String.fromCharCode(...source.subarray(0, 6))
  if (source.length < 14 || (signature !== 'GIF87a' && signature !== 'GIF89a')) throw new Error('不是有效的 GIF 文件头，未处理。')
  if (source[source.length - 1] !== 0x3b) return undefined
  const result = source.slice()
  result[result.length - 1] = 0x21
  return result
}
export type HexFile = { id: string; name: string; outputName?: string; status: 'processing' | 'success' | 'skipped' | 'failed'; detail: string; bytes?: Uint8Array<ArrayBuffer> }
export function hexOutputName(name: string, used: Set<string>) {
  const stem = name.replace(/\.[^.]*$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 160) || 'GIF'
  let candidate = `${stem}_steam.gif`, suffix = 2
  while (used.has(candidate.toLowerCase())) candidate = `${stem}_steam_${suffix++}.gif`
  used.add(candidate.toLowerCase())
  return candidate
}
export function hexZip(files: HexFile[]) {
  const entries: Record<string, Uint8Array> = Object.create(null)
  for (const file of files) if (file.status === 'success' && file.bytes && file.outputName) entries[file.outputName] = file.bytes
  if (!Object.keys(entries).length) throw new Error('没有成功处理的 GIF 可供导出。')
  // Store GIF bytes unchanged inside ZIP; no GIF compression or re-encoding.
  return new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' })
}
