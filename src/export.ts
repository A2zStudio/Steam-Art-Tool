import { checkCanceled } from './generation-task'
import { loadSettings } from './settings'
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { unzlibSync, zlibSync } from 'fflate'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { canvas, drawCrop, gifFrames, isAnimated, isGifFrame, seek, type Asset } from './media'
import { sizeTarget, type Crop, type Template } from './templates'

export type VideoEncoder = 'original' | 'gifski'
export type Settings = { format: 'auto' | 'png' | 'jpeg'; fps: number; colors: number; start: number; end: number; encoder?: VideoEncoder; blackWidth?: number; blackStart?: number; blackRegions?: { x: number; width: number }[]; preserveFrames?: boolean; gentle?: boolean; targetBytes?: number; quality?: number; maxVideoSeconds?: number; signal?: AbortSignal; animation?: { duration: number; paint: (ctx: CanvasRenderingContext2D, index: number, count: number) => void }; paint?: (ctx: CanvasRenderingContext2D, source: CanvasImageSource) => void }
export type Output = { name: string; blob: Blob; width: number; height: number; original: number; format: string }
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const encodeImage = (image: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => image.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法编码图片。')), type, quality))

async function optimizePng(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const segments: Uint8Array[] = []
  let first = 0
  let end = 0
  let length = 0
  for (let position = 8; position + 12 <= bytes.length;) {
    const size = view.getUint32(position)
    const next = position + size + 12
    if (next > bytes.length) return blob
    if (view.getUint32(position + 4) === 0x49444154) {
      first ||= position
      if (end && end !== position) return blob
      end = next
      length += size
      segments.push(bytes.subarray(position + 8, next - 4))
    }
    position = next
  }
  if (!length) return blob
  const compressed = new Uint8Array(length)
  let offset = 0
  for (const segment of segments) {
    compressed.set(segment, offset)
    offset += segment.length
  }
  const optimized = zlibSync(unzlibSync(compressed), { level: 9 })
  if (optimized.length + 12 >= end - first) return blob
  const chunk = new Uint8Array(optimized.length + 12)
  const header = new DataView(chunk.buffer)
  header.setUint32(0, optimized.length)
  header.setUint32(4, 0x49444154)
  chunk.set(optimized, 8)
  let crc = -1
  for (const byte of chunk.subarray(4, chunk.length - 4)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  header.setUint32(chunk.length - 4, ~crc)
  return new Blob([bytes.subarray(0, first), chunk, bytes.subarray(end)], { type: 'image/png' })
}

// Shared video schedule and RGBA sampling for both encoders. The old encoder
// retains its existing size-target retries; gifski consumes one quality-first pass.
function videoSchedule(start: number, end: number, fps: number, maxSeconds = 20) {
  if ((!Number.isFinite(start) || !Number.isFinite(end)) || end <= start || start < 0 || end - start > maxSeconds + .001 || !Number.isFinite(fps) || fps < 1 || fps > 50) {
    throw new Error(Number.isFinite(maxSeconds) ? `请选择最长 ${maxSeconds} 秒的片段和 1–50 fps。` : '请选择有效的视频片段和 1–50 fps。')
  }
  const duration = Math.max(1, Math.round((end - start) * 100))
  if (duration < 2) throw new Error('视频片段至少需要 0.02 秒。')
  const count = Math.max(1, Math.min(Math.floor(duration / 2), Math.round(duration * fps / 100)))
  return { duration, count, tick: (index: number) => Math.round(index * duration / count) }
}

async function sampleVideoFrame(ctx: CanvasRenderingContext2D, asset: Asset, template: Template, crop: Crop, seconds: number, settings: Settings) {
  checkCanceled(settings.signal)
  await seek(asset.video!, seconds)
  checkCanceled(settings.signal)
  if (settings.paint) settings.paint(ctx, asset.video!)
  else drawCrop(ctx, asset.video!, asset, template, crop)
  return ctx.getImageData(0, 0, template.width, crop.height).data
}

export async function renderGifski(asset: Asset, template: Template, crop: Crop, settings: Settings, progress: (percent: number) => void): Promise<Output[]> {
  checkCanceled(settings.signal)
  if (!isTauri()) throw new Error('gifski 需要在 Windows 桌面版中使用。')
  const originalFrames = asset.gif?.frames.filter(isGifFrame)
  const delays = originalFrames?.map(frame => Math.max(2, frame.gce?.delay ?? 0))
  const ticks = delays?.reduce<number[]>((list, delay) => { list.push(list[list.length - 1] + delay); return list }, [0])
  const schedule = settings.animation ? videoSchedule(0, settings.animation.duration, settings.fps, Infinity)
    : ticks ? { count: delays!.length, duration: ticks[ticks.length - 1], tick: (i: number) => ticks[i] }
    : videoSchedule(settings.start, settings.end, settings.fps, settings.maxVideoSeconds)
  const loop = asset.gif?.frames.find(frame => 'application' in frame && frame.application.id === 'NETSCAPE2.0')
  const blocks = loop && 'application' in loop ? loop.application.blocks : undefined
  const repeat = asset.gif ? (blocks && blocks.length >= 3 ? blocks[1] | blocks[2] << 8 : -1) : 0
  const iterator = asset.gif ? gifFrames(asset) : undefined
  const surface = canvas(template.width, crop.height)
  const ctx = surface.getContext('2d', { willReadFrequently: true })!
  const id = await invoke<string>('gifski_begin', {
    width: template.width, height: crop.height, count: schedule.count, durationCs: schedule.duration, delays, repeat, quality: settings.quality ?? 100,
  })
  let finished = false
  const cancel = () => { void invoke('gifski_cancel', { id }).catch(() => {}) }
  settings.signal?.addEventListener('abort', cancel, { once: true })
  if (settings.signal?.aborted) cancel()
  try {
    checkCanceled(settings.signal)
    for (let index = 0; index < schedule.count; index++) {
      checkCanceled(settings.signal)
      let rgba: Uint8ClampedArray
      if (settings.animation) {
        settings.animation.paint(ctx, index, schedule.count)
        rgba = ctx.getImageData(0, 0, template.width, crop.height).data
      } else if (iterator) {
        const frame = iterator.next()
        if (frame.done) throw new Error('GIF 帧读取提前结束。')
        if (!settings.paint) throw new Error('GIF 编码需要画布绘制器。')
        settings.paint(ctx, frame.value.composite)
        rgba = ctx.getImageData(0, 0, template.width, crop.height).data
      } else rgba = await sampleVideoFrame(ctx, asset, template, crop, settings.start + schedule.tick(index) / 100, settings)
      // Keep each WebView2 POST body small; a full RGBA frame is several MB.
      const bytes = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength)
      for (let offset = 0; offset < bytes.length; offset += 64 * 1024) {
        checkCanceled(settings.signal)
        await invoke('gifski_frame', bytes.slice(offset, offset + 64 * 1024).buffer, {
          headers: { 'x-gifski-session': id, 'x-gifski-index': String(index), 'x-gifski-offset': String(offset) },
        })
      }
      progress(Math.round((index + 1) * 90 / schedule.count))
      await pause()
    }
    const bytes = await invoke<ArrayBuffer>('gifski_finish', { id, abort: false })
    finished = true
    checkCanceled(settings.signal)
    const stem = asset.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || 'artwork'
    progress(100)
    return [{ name: `${stem}_featured_artwork_gifski.gif`, blob: new Blob([bytes], { type: 'image/gif' }),
      width: template.width, height: crop.height, original: asset.bytes, format: 'GIF' }]
  } finally {
    settings.signal?.removeEventListener('abort', cancel)
    if (!finished) await invoke('gifski_finish', { id, abort: true }).catch(() => {})
  }
}

export async function render(asset: Asset, template: Template, crop: Crop, settings: Settings, progress: (percent: number) => void): Promise<Output[]> {
  checkCanceled(settings.signal)
  if (asset.video && settings.encoder === 'gifski') return renderGifski(asset, template, crop, settings, progress)
  const full = canvas(template.width, crop.height)
  const ctx = full.getContext('2d', { willReadFrequently: true })!
  const parts = template.slices.map(slice => {
    const element = canvas(slice.width, crop.height)
    return { ...slice, element, ctx: element.getContext('2d')! }
  })
  const stem = asset.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || 'artwork'
  function output(index: number, blob: Blob, format: string, extension: string): Output {
    return { name: `${stem}_${parts[index].name}.${extension}`, width: parts[index].width,
      height: crop.height, blob, original: asset.bytes, format }
  }
  if (!isAnimated(asset)) {
    if (settings.paint) settings.paint(ctx, asset.image!)
    else drawCrop(ctx, asset.image!, asset, template, crop)
    const rgba = ctx.getImageData(0, 0, full.width, full.height).data
    let alpha = false
    for (let i = 3; i < rgba.length && !alpha; i += 4) alpha = rgba[i] !== 255
    const png = settings.format === 'png' || (settings.format === 'auto' && (alpha || asset.format === 'PNG'))
    const result: Output[] = []
    for (const [index, part] of parts.entries()) {
      if (!png) {
        part.ctx.fillStyle = '#ffffff'
        part.ctx.fillRect(0, 0, part.width, crop.height)
      }
      part.ctx.drawImage(full, part.x, 0, part.width, crop.height, 0, 0, part.width, crop.height)
      let blob = await encodeImage(part.element, png ? 'image/png' : 'image/jpeg', 0.92)
      if (png) blob = await optimizePng(blob)
      else if (blob.size >= sizeTarget) blob = await encodeImage(part.element, 'image/jpeg', 0.78)
      result.push(output(index, blob, png ? 'PNG' : 'JPG', png ? 'png' : 'jpg'))
    }
    progress(100)
    return result
  }
  const start = asset.video ? settings.start : 0
  const end = asset.video ? settings.end : asset.duration
  if (!settings.preserveFrames && (end <= start || end - start > (settings.maxVideoSeconds ?? 20) + .001)) throw new Error('请选择最长 20 秒的片段。较长 GIF 请先缩短。')
  const loop = asset.gif?.frames.find(frame => 'application' in frame && frame.application.id === 'NETSCAPE2.0')
  const loopBytes = loop && 'application' in loop ? loop.application.blocks : undefined
  const repeat = asset.gif ? (loopBytes && loopBytes.length >= 3 ? loopBytes[1] | loopBytes[2] << 8 : -1) : 0
  const retries = (settings.gentle ? [
    { fps: settings.fps, colors: settings.colors },
    { fps: settings.fps, colors: Math.min(settings.colors, 224) },
    { fps: settings.fps, colors: Math.min(settings.colors, 192) },
  ] : [
    { fps: settings.fps, colors: settings.colors },
    { fps: settings.fps, colors: Math.min(settings.colors, 128) },
    { fps: Math.min(settings.fps, 10), colors: Math.min(settings.colors, 64) },
  ]).filter((item, index, list) => list.findIndex(other => other.fps === item.fps && other.colors === item.colors) === index)
  let result: Output[] = []
  for (const [attempt, { fps, colors }] of retries.entries()) {
    checkCanceled(settings.signal)
    const originalFrames = settings.preserveFrames ? asset.gif?.frames.filter(isGifFrame) : undefined
    const ticks = originalFrames?.reduce<number[]>((values, frame) => { values.push(values[values.length - 1] + (frame.gce?.delay ?? 0)); return values }, [0])
    const schedule = ticks ? { count: originalFrames!.length, tick: (i: number) => ticks[i] } : videoSchedule(start, end, fps, settings.maxVideoSeconds)
    const count = schedule.count
    const encoders = parts.map(() => GIFEncoder())
    const iterator = asset.gif ? gifFrames(asset) : undefined
    let gifFrame = iterator?.next()
    for (let index = 0; index < count; index++) {
      checkCanceled(settings.signal)
      const tick = schedule.tick(index)
      const nextTick = schedule.tick(index + 1)
      const seconds = start + tick / 100
      let rgba: Uint8ClampedArray
      if (asset.video) {
        rgba = await sampleVideoFrame(ctx, asset, template, crop, seconds, settings)
      } else {
        while (!originalFrames && gifFrame && !gifFrame.done && gifFrame.value.end <= seconds * 1000) gifFrame = iterator!.next()
        if (!gifFrame || gifFrame.done) throw new Error('GIF 帧读取提前结束。')
        if (settings.paint) settings.paint(ctx, gifFrame.value.composite)
        else drawCrop(ctx, gifFrame.value.composite, asset, template, crop)
        rgba = ctx.getImageData(0, 0, full.width, crop.height).data
      }
      const blackRegions = settings.blackRegions ?? (settings.blackWidth ? [{ x: settings.blackStart ?? 0, width: settings.blackWidth }] : [])
      const palette = quantize(rgba, colors - (blackRegions.length ? 2 : 1), { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true, clearAlphaThreshold: 127 })
      const transparent = palette.find(color => color[3] === 0)
      const indexedPalette = [transparent ?? [0, 0, 0, 0], ...palette.filter(color => color[3] !== 0)]
      const blackIndex = blackRegions.length ? indexedPalette.push([0, 0, 0, 255]) - 1 : -1
      const pixels = applyPalette(rgba, indexedPalette, 'rgba4444')
      if (blackIndex >= 0) for (const region of blackRegions) for (let row = 0; row < crop.height; row++) pixels.fill(blackIndex, row * full.width + region.x, row * full.width + region.x + region.width)
      for (const [partIndex, part] of parts.entries()) {
        const sliced = new Uint8Array(part.width * crop.height)
        for (let row = 0; row < crop.height; row++) {
          const offset = row * full.width + part.x
          sliced.set(pixels.subarray(offset, offset + part.width), row * part.width)
        }
        encoders[partIndex].writeFrame(sliced, part.width, crop.height, {
          palette: indexedPalette, repeat, delay: (nextTick - tick) * 10, transparent: true,
          transparentIndex: 0, dispose: 2,
        })
      }
      if (originalFrames) gifFrame = iterator!.next()
      progress(Math.round(100 * (attempt + (index + 1) / count) / retries.length))
      await pause()
    }
    result = encoders.map((encoder, index) => {
      encoder.finish()
      return output(index, new Blob([encoder.bytes()], { type: 'image/gif' }), 'GIF', 'gif')
    })
    if (result.every(file => file.blob.size < (settings.targetBytes ?? sizeTarget))) break
  }
  progress(100)
  return result
}

export async function saveFile(blob: Blob, name: string) {
  if (isTauri()) {
    return invoke<boolean>('save_output', await blob.arrayBuffer(), {
      headers: { 'x-artwork-file': encodeURIComponent(name), 'x-artwork-directory': encodeURIComponent(loadSettings().downloadDirectory) },
    })
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
