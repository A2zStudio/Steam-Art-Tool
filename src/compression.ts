import { invoke, isTauri } from '@tauri-apps/api/core'
import { loadAsset, type Asset } from './media'
import type { Output } from './export'
export type CompressionParams = { optimization: number; lossy: number; colors: number | null; dither: string; colorMethod: string; careful: boolean }
export const compressionDefaults = (): CompressionParams => ({ optimization: 3, lossy: 0, colors: null, dither: 'none', colorMethod: 'diversity', careful: false })
export type CompressionOptions = { assessmentId?: string; assessmentTrial?: number; mode: 'smart' | 'advanced'; group: 'independent' | 'uniform' | 'workshop'; targetBytes: number; params: CompressionParams }
export type CompressionStatus = { phase: string; round: number; total: number; file: number; message: string }
export type CompressionCandidate = { indices: number[]; params: CompressionParams; maxBytes: number; qualityError: number; qualified: boolean; sizes: number[] }
export type CompressionFile = { index: number; name: string; before: number; after: number; params: CompressionParams | null; qualified: boolean; steamOk: boolean; meta: { width: number; height: number; delays: number[]; repeat: number }; qualityError: number }
export type CompressionReport = { files: CompressionFile[]; rounds: number; candidates: CompressionCandidate[]; notice: string; targetBytes: number; group: string }
export type Compressed = { report: CompressionReport; assets: Asset[]; outputs: Output[] }
export const compressionParamsText = (params: CompressionParams | null) => {
  if (!params) return '原文件'
  const values = [`O${params.optimization}`, `Lossy ${params.lossy}`, params.colors === null ? '保留原色' : `${params.colors} 色`]
  if (params.colors !== null) values.push(({ diversity: '原色优先', 'blend-diversity': '混合原色', 'median-cut': '中位切分' } as Record<string, string>)[params.colorMethod])
  if (params.dither !== 'none') values.push(({ ordered: '有序抖动', 'floyd-steinberg': 'Floyd–Steinberg', atkinson: 'Atkinson' } as Record<string, string>)[params.dither])
  if (params.careful) values.push('兼容性优先')
  return values.join(' · ')
}

export function gifTimingKey(asset: Asset) {
  const loop = asset.gif?.frames.find(frame => 'application' in frame && frame.application.id === 'NETSCAPE2.0')
  const blocks = loop && 'application' in loop ? loop.application.blocks : undefined
  return JSON.stringify([asset.width, asset.height, asset.gif?.frames.filter(frame => 'image' in frame).map(frame => frame.gce?.delay ?? 0), blocks ? Array.from(blocks) : null])
}
export function releaseCompressionAsset(asset: Asset) { URL.revokeObjectURL(asset.url); asset.image?.close() }
export class CompressionTask {
  id?: string
  canceled = false
  async cancel() { this.canceled = true; if (this.id) await invoke('gifsicle_cancel', { id: this.id }).catch(() => {}) }
  check() { if (this.canceled) throw new Error('压缩已取消。') }
  async run(assets: Asset[], options: CompressionOptions, status: (value: CompressionStatus) => void): Promise<Compressed> {
    if (!isTauri()) throw new Error('请在 Windows 桌面版中使用 Gifsicle。')
    let timer: ReturnType<typeof setInterval> | undefined
    let polling = false
    const decoded: Asset[] = []
    try {
      this.id = await invoke<string>('gifsicle_begin', { inputs: assets.map(asset => ({ name: asset.name, size: asset.bytes, frames: asset.frames })) })
      for (const [index, asset] of assets.entries()) {
        const bytes = asset.gifBytes!
        for (let offset = 0; offset < bytes.length; offset += 64 * 1024) {
          this.check()
          await invoke('gifsicle_upload', bytes.slice(offset, offset + 64 * 1024).buffer, { headers: { 'x-compress-id': this.id, 'x-compress-index': String(index), 'x-compress-offset': String(offset) } })
        }
        status({ phase: 'upload', round: 0, total: 0, file: index + 1, message: `正在准备 ${index + 1}/${assets.length}` })
      }
      this.check()
      polling = true
      timer = setInterval(() => { void invoke<CompressionStatus>('gifsicle_status', { id: this.id }).then(value => { if (polling) status(value) }).catch(() => {}) }, 350)
      const report = await invoke<CompressionReport>('gifsicle_run', { id: this.id, options })
      polling = false; clearInterval(timer); timer = undefined
      const used = new Set<string>(), outputs: Output[] = []
      for (const file of report.files) {
        this.check()
        const bytes = await invoke<ArrayBuffer>('gifsicle_result', { id: this.id, index: file.index })
        const blob = new Blob([bytes], { type: 'image/gif' })
        const stem = file.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 120) || 'GIF'
        let name = `${stem}_compressed.gif`, n = 2
        while (used.has(name.toLowerCase())) name = `${stem}_compressed_${n++}.gif`
        used.add(name.toLowerCase())
        const output = await loadAsset(blob, name)
        if (gifTimingKey(output) !== gifTimingKey(assets[file.index])) { releaseCompressionAsset(output); throw new Error('输出时间轴校验失败，未导出。') }
        decoded.push(output)
        outputs.push({ name, blob, width: file.meta.width, height: file.meta.height, format: 'GIF', original: file.before })
      }
      this.check()
      return { report, assets: decoded, outputs }
    } catch (error) { decoded.forEach(releaseCompressionAsset); throw error }
    finally { polling = false; if (timer) clearInterval(timer); if (this.id) await invoke('gifsicle_close', { id: this.id }).catch(() => {}) }
  }
}
