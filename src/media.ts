import { decompressFrame, parseGIF, type ParsedGif, type Frame } from 'gifuct-js'
import { cropRectangle, type Crop, type Template } from './templates'

export type Format = 'JPEG' | 'PNG' | 'WebP' | 'GIF' | 'MP4' | 'WebM'
export type Asset = {
  id: string; name: string; format: Format; width: number; height: number;
  bytes: number; url: string; duration: number; frames: number; tiled: boolean;
  image?: ImageBitmap; gif?: ParsedGif; gifBytes?: Uint8Array<ArrayBuffer>; video?: HTMLVideoElement; detail?: string
}

export const isVideo = (format: Format) => format === 'MP4' || format === 'WebM'
export const isAnimated = (asset: Asset) => asset.format === 'GIF' || isVideo(asset.format)

export function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element
}

function detect(bytes: Uint8Array): [Format, string] {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ['JPEG', 'image/jpeg']
  if (bytes[0] === 137 && ascii(1, 4) === 'PNG') return ['PNG', 'image/png']
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return ['WebP', 'image/webp']
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return ['GIF', 'image/gif']
  if (ascii(4, 8) === 'ftyp') return ['MP4', 'video/mp4']
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 &&
      ascii(0, bytes.length).includes('webm')) return ['WebM', 'video/webm']
  throw new Error('不支持的格式或文件已损坏。')
}

export function mediaEvent(video: HTMLVideoElement, type: string, action: () => void) {
  return new Promise<void>((resolve, reject) => {
    const clean = () => {
      clearTimeout(timeout)
      video.removeEventListener(type, done)
      video.removeEventListener('error', fail)
    }
    const done = () => { clean(); resolve() }
    const fail = () => { clean(); reject(new Error('无法读取视频帧。当前 Windows 环境可能不支持此编码。')) }
    const timeout = window.setTimeout(fail, 8000)
    video.addEventListener(type, done, { once: true })
    video.addEventListener('error', fail, { once: true })
    try { action() } catch { fail() }
  })
}

export async function loadAsset(blob: Blob, name: string, tiled = false): Promise<Asset> {
  if (blob.size > 100 * 1024 * 1024) throw new Error('素材超过 104.86 MB，请先缩短视频或缩小文件。')
  const [format, mime] = detect(new Uint8Array(await blob.slice(0, 256).arrayBuffer()))
  const url = URL.createObjectURL(blob.slice(0, blob.size, mime))
  const asset: Asset = { id: crypto.randomUUID(), name, bytes: blob.size, format, url, width: 0, height: 0, duration: 0, frames: 0, tiled }
  try {
    if (isVideo(format)) {
      const video = document.createElement('video')
      video.muted = true
      video.preload = 'auto'
      await mediaEvent(video, 'loadeddata', () => { video.src = url })
      if (!Number.isFinite(video.duration) || !video.videoWidth || video.duration <= 0) throw new Error('视频没有有效的时长或图像。')
      return { ...asset, video, width: video.videoWidth, height: video.videoHeight, duration: video.duration }
    }
    if (format === 'GIF') {
      const gifBytes = new Uint8Array(await blob.arrayBuffer())
      const gif = parseGIF(gifBytes.buffer)
      const { width, height } = gif.lsd
      const frames = gif.frames.filter(isGifFrame)
      if (!frames.length || !width || !height || width * height > 16_000_000 ||
          frames.some(frame => frame.image.descriptor.width * frame.image.descriptor.height > 16_000_000)) {
        throw new Error('GIF 没有可用的帧，或分辨率过大。')
      }
      return { ...asset, gif, gifBytes, width, height, frames: frames.length,
        duration: frames.reduce((sum, frame) => sum + (frame.gce?.delay ?? 0) * 10, 0) / 1000 }
    }
    const image = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    if (image.width * image.height > 40_000_000) {
      image.close()
      throw new Error('图片超过 4000 万像素，请先缩小素材。')
    }
    return { ...asset, image, width: image.width, height: image.height }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

export const isGifFrame = (frame: ParsedGif['frames'][number]): frame is Frame => 'image' in frame
// Preview fallback only. Native export copies original GCE delay bytes verbatim.
const frameDelay = (frame: Frame) => (frame.gce?.delay || 10) * 10

export function* gifFrames(asset: Asset) {
  const gif = asset.gif!
  const composite = canvas(asset.width, asset.height)
  const ctx = composite.getContext('2d', { willReadFrequently: true })!
  const patch = canvas(1, 1)
  const patchCtx = patch.getContext('2d')!
  const frames = gif.frames.filter(isGifFrame)
  const transparent = frames.some(frame => frame.gce?.extras.transparentColorGiven)
  const background = !transparent ? gif.gct?.[gif.lsd.backgroundColorIndex] : undefined
  const clear = (x: number, y: number, width: number, height: number) => {
    if (background) {
      ctx.fillStyle = `rgb(${background.join(',')})`
      ctx.fillRect(x, y, width, height)
    } else ctx.clearRect(x, y, width, height)
  }
  clear(0, 0, asset.width, asset.height)
  let end = 0
  for (const frame of frames) {
    const { dims, patch: rgba, disposalType } = decompressFrame(frame, gif.gct, true)
    const { left, top, width, height } = dims
    const previous = disposalType === 3 ? ctx.getImageData(0, 0, asset.width, asset.height) : undefined
    patch.width = width
    patch.height = height
    patchCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba!), width, height), 0, 0)
    ctx.drawImage(patch, left, top)
    end += frameDelay(frame)
    yield { composite, end }
    if (previous) ctx.putImageData(previous, 0, 0)
    if (disposalType === 2) clear(left, top, width, height)
  }
}

export async function seek(video: HTMLVideoElement, seconds: number) {
  const time = Math.max(0, Math.min(video.duration - 0.001, seconds))
  if (video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - time) < 0.001) return
  await mediaEvent(video, 'seeked', () => { video.currentTime = time })
}

export function drawCrop(ctx: CanvasRenderingContext2D, source: CanvasImageSource, asset: Asset, template: Template, crop: Crop) {
  ctx.clearRect(0, 0, template.width, crop.height)
  ctx.imageSmoothingQuality = 'high'
  const region = cropRectangle(asset, crop)
  ctx.drawImage(source, region.x, region.y, region.width, region.height,
    0, 0, template.width, crop.height)
}
