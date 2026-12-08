import { checkCanceled } from './generation-task'
import { decompressFrame } from 'gifuct-js'
import { GIFEncoder } from 'gifenc'
import { isGifFrame, type Asset } from './media'
import { cropRectangle, type Crop, type Rectangle } from './templates'
import type { Output } from './export'

// Snap to source pixel boundaries; native export never resamples the source.
export function nativeGifRectangle(asset: Asset, crop: Crop) {
  const region = cropRectangle(asset, { ...crop, zoom: 1 })
  const x = Math.max(0, Math.min(asset.width - 1, Math.round(region.x)))
  const y = Math.max(0, Math.min(asset.height - 1, Math.round(region.y)))
  return { x, y, width: Math.max(1, Math.min(asset.width - x, Math.round(region.width))),
    height: Math.max(1, Math.min(asset.height - y, Math.round(region.height))) }
}

export async function renderNativeGif(asset: Asset, crop: Crop, progress: (value: number) => void, signal?: AbortSignal): Promise<Output> {
  return renderNativeGifRegion(asset, nativeGifRectangle(asset, crop), progress, signal)
}

export async function renderNativeGifRegion(asset: Asset, region: Rectangle, progress: (value: number) => void, signal?: AbortSignal): Promise<Output> {
  if (!asset.gif || !asset.gifBytes) throw new Error('请先导入 GIF。')
  const original = asset.gifBytes
  const frames = asset.gif.frames.filter(isGifFrame)
  const word = (bytes: Uint8Array, offset: number, value: number) => {
    bytes[offset] = value & 255; bytes[offset + 1] = value >> 8
  }
  let position = 13 + ((original[10] & 128) ? 3 * (1 << ((original[10] & 7) + 1)) : 0)
  const header = original.slice(0, position)
  header[4] = 0x39; header[5] = 0x61 // GIF89a, including synthesized no-op GCEs
  word(header, 6, region.width); word(header, 8, region.height)
  const chunks: Uint8Array<ArrayBuffer>[] = [header]
  let control: Uint8Array<ArrayBuffer> | undefined
  let index = 0
  function subBlocks() {
    while (position < original.length) {
      const length = original[position++]
      if (!length) return
      position += length
      if (position > original.length) break
    }
    throw new Error('GIF 数据块不完整。')
  }
  while (position < original.length) {
    checkCanceled(signal)
    const start = position
    const block = original[position++]
    if (block === 0x3b) break
    if (block === 0x21) {
      const label = original[position++]
      subBlocks()
      const extension = original.slice(start, position)
      // Plain-text rendering cannot be cropped as indexed image pixels.
      if (label === 0x01) throw new Error('此 GIF 包含文本绘制块，暂不支持无损裁切。')
      chunks.push(extension)
      if (label === 0xf9) control = extension
      continue
    }
    if (block !== 0x2c || !frames[index]) throw new Error('GIF 图像数据无效。')
    const flags = original[position + 8]
    position += 9 + ((flags & 128) ? 3 * (1 << ((flags & 7) + 1)) : 0)
    position++ // LZW minimum code size
    subBlocks()
    const frame = frames[index++]
    const decoded = decompressFrame(frame, asset.gif.gct, false)
    const dims = decoded.dims
    const left = Math.max(region.x, dims.left)
    const top = Math.max(region.y, dims.top)
    const right = Math.min(region.x + region.width, dims.left + dims.width)
    const bottom = Math.min(region.y + region.height, dims.top + dims.height)
    const visible = right > left && bottom > top
    const initialBackground = !visible && index === 1 && asset.gif.gct?.length > 0 && !(control && (control[3] & 1))
    const width = visible ? right - left : initialBackground ? region.width : 1
    const height = visible ? bottom - top : initialBackground ? region.height : 1
    const pixels = new Uint8Array(width * height)
    if (visible) {
      for (let row = 0; row < height; row++) {
        const offset = (top - dims.top + row) * dims.width + left - dims.left
        pixels.set(decoded.pixels.slice(offset, offset + width), row * width)
      }
    } else {
      // An off-crop frame still contributes its original delay and frame count.
      // Emit a transparent no-op patch, preserving the existing cropped canvas.
      if (!control) {
        control = new Uint8Array([0x21, 0xf9, 4, 0, 0, 0, 0, 0])
        chunks.push(control)
      }
      if (initialBackground) {
        pixels.fill(asset.gif.lsd.backgroundColorIndex)
        control[3] = (control[3] & 0xe2) | 4 // opaque initial background, keep
      } else {
        if (!(control[3] & 1)) control[6] = 0
        pixels.fill(control[6])
        control[3] = (control[3] & 0xe2) | 5 // disposal=keep, transparency enabled
      }
    }
    const encoder = GIFEncoder({ auto: false })
    encoder.writeFrame(pixels, width, height, {
      palette: !initialBackground && (flags & 128) ? decoded.colorTable : undefined,
    })
    // Retain the original GCE verbatim (including zero delay), global/local
    // palettes, transparency, disposal and extension blocks. Only LZW-encode
    // cropped palette indices: no RGBA conversion, quantization or sampling.
    const image = encoder.bytes().slice(8) // discard encoder-generated GCE
    word(image, 1, visible ? left - region.x : 0)
    word(image, 3, visible ? top - region.y : 0)
    chunks.push(image)
    control = undefined
    progress(Math.round(index * 100 / frames.length))
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  if (index !== frames.length) throw new Error('GIF 帧读取不完整。')
  chunks.push(new Uint8Array([0x3b]))
  const stem = asset.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || 'artwork'
  return { name: `${stem}_featured_native.gif`, blob: new Blob(chunks, { type: 'image/gif' }),
    width: region.width, height: region.height, original: asset.bytes, format: 'GIF' }
}
