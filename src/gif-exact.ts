import { checkCanceled } from './generation-task'
import { GIFEncoder } from 'gifenc'
import { canvas, gifFrames, isGifFrame, type Asset } from './media'
import type { Output } from './export'
import type { Template } from './templates'
export async function renderExactGif(asset: Asset, template: Template, height: number,
  paint: (ctx: CanvasRenderingContext2D, source: CanvasImageSource) => void, progress: (value: number) => void, signal?: AbortSignal): Promise<Output[]> {
  if (!asset.gif) throw new Error('请先导入 GIF。')
  const surface = canvas(template.width, height), ctx = surface.getContext('2d', { willReadFrequently: true })!
  const frames = asset.gif.frames.filter(isGifFrame)
  const needsTransparency = !asset.gif.gct?.length || frames.some(frame => frame.gce?.extras.transparentColorGiven)
  const loop = asset.gif.frames.find(f => 'application' in f && f.application.id === 'NETSCAPE2.0')
  const blocks = loop && 'application' in loop ? loop.application.blocks : undefined
  const repeat = blocks && blocks.length >= 3 ? blocks[1] | blocks[2] << 8 : -1
  const encoders = template.slices.map(() => GIFEncoder())
  let frameIndex = 0
  for (const { composite } of gifFrames(asset)) {
    checkCanceled(signal)
    paint(ctx, composite)
    for (const [index, slice] of template.slices.entries()) {
      const rgba = ctx.getImageData(slice.x, 0, slice.width, height).data
      const palette: number[][] = needsTransparency ? [[0, 0, 0]] : []
      const lookup = new Map<number, number>(needsTransparency ? [[-1, 0]] : [])
      const pixels = new Uint8Array(slice.width * height)
      let transparent = needsTransparency ? 0 : -1
      for (let pixel = 0; pixel < pixels.length; pixel++) {
        const offset = pixel * 4, alpha = rgba[offset + 3]
        const key = alpha ? (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2] : -1
        let color = lookup.get(key)
        if (color === undefined) {
          color = palette.length
          if (color >= 256) throw new Error('画布合成后超过 GIF 单帧 256 色，无法无损编码。请调整模板或选择高质量编码。')
          lookup.set(key, color); palette.push([rgba[offset], rgba[offset + 1], rgba[offset + 2]])
          if (!alpha) transparent = color
        }
        pixels[pixel] = color
      }
      encoders[index].writeFrame(pixels, slice.width, height, { palette, repeat,
        delay: (frames[frameIndex].gce?.delay ?? 0) * 10, transparent: transparent >= 0, transparentIndex: Math.max(0, transparent), dispose: 2 })
    }
    progress(++frameIndex * 100 / frames.length)
    await new Promise<void>(resolve => setTimeout(resolve, 0))
  }
  return encoders.map((encoder, index) => { encoder.finish(); const slice = template.slices[index]
    return { name: `${slice.name}_native.gif`, blob: new Blob([encoder.bytes()], { type: 'image/gif' }), width: slice.width, height: height, original: asset.bytes, format: 'GIF' }
  })
}
