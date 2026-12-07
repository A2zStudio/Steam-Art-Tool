import type { Asset } from './media'
import type { Template } from './templates'
export type WorkshopPreset = 'steamzone' | 'dyp' | 'traditional' | 'custom'
export type WorkshopConfig = { preset: WorkshopPreset; width: number; height: number; gap: number; fit: 'contain' | 'cover'; zoom: number; panX: number; panY: number }
export const workshopDefaults: Record<WorkshopPreset, { width: number; height: number; gap: number }> = {
  steamzone: { width: 630, height: 354, gap: 4 },
  dyp: { width: 800, height: 450, gap: 2 },
  traditional: { width: 750, height: 450, gap: 0 },
  custom: { width: 800, height: 450, gap: 2 },
}
export function workshopPlan(config: WorkshopConfig): Template & { height: number; gap: number; margin: number; black: number } {
  const { width, height, gap, preset } = config
  if (![width, height, gap].every(Number.isInteger) || width < 5 || width > 4096 || height < 1 || height > 2000 || width * height > 8_000_000 || gap < 0 || gap > 150) throw new Error('画布宽度 5–4096，高度 1–2000，最多 800 万像素；间距 0–150 px。')
  const slice = (x: number, width: number, i: number) => ({ x, width, name: `Workshop_${String(i + 1).padStart(2, '0')}` })
  if (preset === 'steamzone') {
    if (width !== 630 || height !== 354 || gap !== 4) throw new Error('SteamZone 使用固定 630×354 和片内 4 px 黑边。')
    return { title: 'Workshop Showcase', width, height, gap: 0, margin: 0, black: 4, slices: Array.from({ length: 5 }, (_, i) => slice(i * 126, 126, i)) }
  }
  if (preset === 'dyp') {
    if (width !== 800 || height !== 450 || gap !== 2) throw new Error('Design Your Profile 使用固定 800×450、158 px 切片。')
    return { title: 'Workshop Showcase', width, height, gap: 2, margin: 2, black: 0, slices: Array.from({ length: 5 }, (_, i) => slice(2 + i * 160, 158, i)) }
  }
  if (preset === 'traditional') {
    if (width !== 750 || gap !== 0) throw new Error('传统模板使用 750 px 宽度，无源间距。')
    return { title: 'Workshop Showcase', width, height, gap: 0, margin: 0, black: 0, slices: Array.from({ length: 5 }, (_, i) => slice(i * 150, 150, i)) }
  }
  const available = width - 4 * gap
  if (available < 5) throw new Error('画布太窄：扣除四个间距后，每张切片至少需要 1 px。')
  return { title: 'Workshop Showcase', width, height, gap, margin: 0, black: 0, slices: Array.from({ length: 5 }, (_, i) => slice(Math.floor(i * available / 5) + i * gap, Math.floor((i + 1) * available / 5) - Math.floor(i * available / 5), i)) }
}
export function workshopTransform(asset: Asset, config: WorkshopConfig) {
  const scale = (config.fit === 'contain' ? Math.min : Math.max)(config.width / asset.width, config.height / asset.height) * config.zoom
  return { scale, x: Math.round((config.width - asset.width * scale) / 2 + config.panX), y: Math.round((config.height - asset.height * scale) / 2 + config.panY) }
}
export function paintWorkshop(ctx: CanvasRenderingContext2D, source: CanvasImageSource, asset: Asset, config: WorkshopConfig) {
  const plan = workshopPlan(config), transform = workshopTransform(asset, config)
  ctx.clearRect(0, 0, plan.width, plan.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, transform.x, transform.y, asset.width * transform.scale, asset.height * transform.scale)
  if (plan.black) {
    ctx.fillStyle = '#000000'
    for (const slice of plan.slices) ctx.fillRect(slice.x + slice.width - plan.black, 0, plan.black, plan.height)
  }
}
