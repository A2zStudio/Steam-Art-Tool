import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { isTauri } from '@tauri-apps/api/core'
import { canvas, loadAsset, type Asset } from './media'
import { renderGifski, type Output, type VideoEncoder } from './export'
import { CompressionTask, compressionDefaults, releaseCompressionAsset } from './compression'
import { checkCanceled } from './generation-task'

export const musicLimit = 2_000_000
export const musicTarget = 1_900_000
export type MusicConfig = {
  size: number; seconds: number; fps: number; coverRatio: number; reverse: boolean; vinyl: boolean; needle: boolean;
  hole: boolean; shine: boolean; transparent: boolean; background: string; zoom: number; panX: number; panY: number;
}
export const musicDefaults = (): MusicConfig => ({ size: 320, seconds: 4, fps: 12, coverRatio: .55, reverse: false,
  vinyl: false, needle: false, hole: true, shine: false, transparent: true, background: '#1b2838', zoom: 1, panX: 0, panY: 0 })
export function validateMusic(config: MusicConfig) {
  if (![195, 256, 320].includes(config.size) || !Number.isFinite(config.seconds) || config.seconds < 2 || config.seconds > 20
    || !Number.isFinite(config.fps) || config.fps < 5 || config.fps > 45 || !Number.isFinite(config.zoom) || config.zoom < 1 || config.zoom > 4
    || !Number.isFinite(config.panX) || !Number.isFinite(config.panY) || Math.abs(config.panX) > 1 || Math.abs(config.panY) > 1
    || !Number.isFinite(config.coverRatio) || config.coverRatio < .25 || config.coverRatio > .85
    || !/^#[0-9a-f]{6}$/i.test(config.background)) throw new Error('请检查尺寸、旋转周期（2–20 秒）和帧率（5–45 fps）。')
}
export function musicSchedule(config: MusicConfig) {
  validateMusic(config)
  const duration = Math.round(config.seconds * 100)
  const count = Math.round(config.seconds * config.fps)
  return { duration, count, tick: (index: number) => Math.round(index * duration / count) }
}

export function paintMusic(ctx: CanvasRenderingContext2D, asset: Asset, config: MusicConfig, phase: number) {
  const s = config.size, center = s / 2, radius = s * .45
  ctx.clearRect(0, 0, s, s)
  if (!config.transparent) { ctx.fillStyle = config.background; ctx.fillRect(0, 0, s, s) }
  ctx.save(); ctx.translate(center, center)
  ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.clip()
  ctx.fillStyle = '#111'; ctx.fillRect(-center, -center, s, s)
  if (config.vinyl) {
    for (let r = radius * config.coverRatio; r < radius; r += Math.max(2, s / 100)) {
      ctx.strokeStyle = Math.round(r) % 2 ? '#252525' : '#333'; ctx.lineWidth = .65
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke()
    }
  }
  ctx.save(); ctx.rotate(phase * Math.PI * 2 * (config.reverse ? -1 : 1))
  const artRadius = config.vinyl ? radius * config.coverRatio : radius
  ctx.beginPath(); ctx.arc(0, 0, artRadius, 0, Math.PI * 2); ctx.clip()
  const scale = artRadius * 2 / Math.min(asset.width, asset.height) * config.zoom
  const width = asset.width * scale, height = asset.height * scale
  ctx.drawImage(asset.image!, -width / 2 + config.panX * Math.max(0, (width - artRadius * 2) / 2),
    -height / 2 + config.panY * Math.max(0, (height - artRadius * 2) / 2), width, height)
  ctx.restore()
  if (config.shine) {
    const glow = ctx.createLinearGradient(-radius, -radius, radius, radius)
    glow.addColorStop(0, 'rgba(255,255,255,0)'); glow.addColorStop(.36, 'rgba(255,255,255,.16)')
    glow.addColorStop(.5, 'rgba(255,255,255,0)'); glow.addColorStop(.8, 'rgba(255,255,255,.13)'); glow.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = glow; ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
  }
  if (config.hole) {
    ctx.beginPath(); ctx.arc(0, 0, Math.max(2, s * .014), 0, Math.PI * 2)
    ctx.fillStyle = config.transparent ? '#141820' : config.background; ctx.fill()
    ctx.strokeStyle = '#777'; ctx.lineWidth = 1; ctx.stroke()
  }
  ctx.restore()
  // Fixed curved silver arm: circular bearing, smooth bend and a white cartridge.
  if (config.needle) {
    ctx.save(); ctx.translate(s * .86, s * .12); ctx.scale(-1, 1)
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.fillStyle = '#27322f'; ctx.beginPath(); ctx.arc(0, 0, s * .053, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.moveTo(0, 0)
    ctx.bezierCurveTo(s * .065, s * .06, s * .15, s * .17, s * .23, s * .235)
    ctx.bezierCurveTo(s * .285, s * .28, s * .32, s * .32, s * .365, s * .33)
    ctx.lineTo(s * .535, s * .355)
    ctx.strokeStyle = '#8c9796'; ctx.lineWidth = s * .018; ctx.stroke()
    ctx.strokeStyle = '#fafdfb'; ctx.lineWidth = s * .011; ctx.stroke()
    ctx.fillStyle = '#9da7a3'; ctx.beginPath(); ctx.arc(0, 0, s * .034, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, s * .025, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#d4dcd8'; ctx.beginPath(); ctx.arc(0, 0, s * .009, 0, Math.PI * 2); ctx.fill()
    ctx.translate(s * .535, s * .355); ctx.rotate(Math.atan2(.025, .17))
    ctx.fillStyle = '#d9e1dd'; ctx.fillRect(0, -s * .008, s * .04, s * .016)
    ctx.fillStyle = '#b7c1bc'; ctx.fillRect(s * .016, -s * .014, s * .009, s * .028)
    ctx.fillStyle = '#f9fcfa'; ctx.beginPath(); ctx.roundRect(s * .032, -s * .026, s * .085, s * .052, s * .008); ctx.fill()
    ctx.strokeStyle = '#d4ddd8'; ctx.lineWidth = Math.max(.6, s * .002)
    for (const y of [-.009, .009]) { ctx.beginPath(); ctx.moveTo(s * .041, s * y); ctx.lineTo(s * .107, s * y); ctx.stroke() }
    ctx.fillStyle = '#9da9a2'; ctx.beginPath(); ctx.moveTo(s * .063, s * .026); ctx.lineTo(s * .074, s * .026); ctx.lineTo(s * .067, s * .038); ctx.fill()
    ctx.restore()
  }
}

export { artLetters, type LetterStyle } from './text-decorations'
export function parseMusicTime(text: string) {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(text.trim())
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined
}
export function playerText(creator: string, elapsed: string, duration: string, compact: boolean) {
  const total = parseMusicTime(duration), played = parseMusicTime(elapsed)
  if (total === undefined || played === undefined || total <= 0 || played > total) throw new Error('时间请填写为 分:秒，当前时间不能超过总时长。')
  const length = compact ? 23 : 43, position = Math.round(played / total * length)
  const bar = '─'.repeat(position) + '⚪' + '─'.repeat(length - position)
  const controls = `◄◄　▐▐　►►　 ${elapsed.trim()} / ${duration.trim()}`
  return `创建者 — ${creator.trim() || 'xxx'}\n${compact ? `${bar}\n${controls}\n──○─ 🔊　 ᴴᴰ　⚙　♬` : `${bar}\n${controls}　 ──○─🔊　 ᴴᴰ ⚙ ❐⥂ ♬`}`
}

export async function renderMusic(asset: Asset, config: MusicConfig, encoder: VideoEncoder, signal: AbortSignal,
  progress: (value: number) => void): Promise<Output> {
  const schedule = musicSchedule(config), size = config.size
  checkCanceled(signal)
  let output: Output
  if (encoder === 'gifski') {
    output = (await renderGifski(asset, { title: '音乐展柜', width: size, slices: [{ x: 0, width: size, name: 'Music_Cover' }] },
      { x: 0, y: 0, zoom: 1, height: size, pageWidth: size }, { format: 'png', fps: config.fps, colors: 256, start: 0, end: config.seconds, signal,
        animation: { duration: config.seconds, paint: (ctx, index, count) => paintMusic(ctx, asset, config, index / count) } }, value => progress(value * .7)))[0]
  } else {
    const surface = canvas(size, size), ctx = surface.getContext('2d', { willReadFrequently: true })!, gif = GIFEncoder()
    paintMusic(ctx, asset, config, 0)
    const colors = quantize(ctx.getImageData(0, 0, size, size).data, 255, { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true, clearAlphaThreshold: 127 })
    const palette = [[0, 0, 0, 0], ...colors.filter(color => color[3] !== 0)]
    for (let index = 0; index < schedule.count; index++) {
      checkCanceled(signal); paintMusic(ctx, asset, config, index / schedule.count)
      gif.writeFrame(applyPalette(ctx.getImageData(0, 0, size, size).data, palette, 'rgba4444'), size, size,
        { palette, delay: (schedule.tick(index + 1) - schedule.tick(index)) * 10, repeat: 0, transparent: true, transparentIndex: 0, dispose: 2 })
      progress((index + 1) / schedule.count * 70)
      await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
    gif.finish(); output = { name: 'Music_Cover.gif', blob: new Blob([gif.bytes()], { type: 'image/gif' }), width: size, height: size, original: asset.bytes, format: 'GIF' }
  }
  checkCanceled(signal)
  // Reuse Gifsicle's measured search; never lower resolution or frame rate here.
  if (isTauri()) {
    const decoded = await loadAsset(output.blob, 'Music_Cover.gif'), task = new CompressionTask()
    const cancel = () => { void task.cancel() }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    try {
      const result = await task.run([decoded], { mode: output.blob.size < musicTarget ? 'advanced' : 'smart', group: 'independent', targetBytes: musicTarget, params: compressionDefaults() },
        status => progress(70 + (status.total ? Math.min(29, status.round / status.total * 29) : 0)))
      try { output = { ...result.outputs[0], name: 'Music_Cover.gif' } }
      finally { result.assets.forEach(releaseCompressionAsset) }
    } finally { signal.removeEventListener('abort', cancel); releaseCompressionAsset(decoded) }
  }
  checkCanceled(signal); progress(100)
  return { ...output, name: 'Music_Cover.gif' }
}
