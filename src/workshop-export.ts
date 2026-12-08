import { patchGifTrailer } from './gif-hex'
import { render, renderGifski, type Output, type Settings } from './export'
import { loadAsset, type Asset } from './media'
import { renderNativeGifRegion } from './native-gif'
import { renderExactGif } from './gif-exact'
import { paintWorkshop, workshopPlan, workshopTransform, type WorkshopConfig } from './workshop'
export const workshopLimit = 5 * 1024 * 1024
export async function renderWorkshop(asset: Asset, config: WorkshopConfig, mode: 'native' | 'quality' | 'compress', settings: Settings, progress: (value: number) => void): Promise<Output[]> {
  const plan = workshopPlan(config)
  if (asset.video && (!Number.isFinite(settings.start) || !Number.isFinite(settings.end) || settings.start < 0 || settings.end > asset.duration + .001 || settings.end <= settings.start)) throw new Error('请选择视频时长范围内有效的起点与终点。')
  const paint = (ctx: CanvasRenderingContext2D, source: CanvasImageSource) => paintWorkshop(ctx, source, asset, config)
  const crop = { x: 0, y: 0, zoom: 1, height: plan.height, pageWidth: plan.width }
  // Apply compatibility only after every slice has finished encoding/cropping.
  // Single-file saves and ZIP both use these same finalized blobs.
  const rename = async (files: Output[]): Promise<Output[]> => Promise.all(files.map(async (file, i) => {
    let blob = file.blob
    if (file.format === 'GIF') {
      const source = new Uint8Array(await blob.arrayBuffer())
      const patched = patchGifTrailer(source)
      if (patched) blob = new Blob([patched], { type: 'image/gif' })
      else if (source.at(-1) !== 0x21) throw new Error('创意工坊 GIF 末尾异常，未导出。')
    }
    return { ...file, blob, name: `${plan.slices[i].name}.${file.format === 'GIF' ? 'gif' : file.format === 'JPG' ? 'jpg' : 'png'}` }
  }))
  if (asset.gif && mode === 'native') {
    const transform = workshopTransform(asset, config)
    if (Math.abs(transform.scale - 1) > 0.000001) throw new Error('原生画质不允许缩放。请点击「使用原生尺寸画布」，或选择高质量编码。')
    // Direct indexed crops preserve original palettes, frame delays and loop extensions.
    if (!plan.black && plan.slices.every(slice => slice.x - transform.x >= 0 && slice.x + slice.width - transform.x <= asset.width) && transform.y <= 0 && plan.height - transform.y <= asset.height) {
      const files: Output[] = []
      for (const [i, slice] of plan.slices.entries()) files.push(await renderNativeGifRegion(asset,
        { x: slice.x - transform.x, y: -transform.y, width: slice.width, height: plan.height }, value => progress((i * 100 + value) / 5), settings.signal))
      return rename(files)
    }
    return rename(await renderExactGif(asset, plan, plan.height, paint, progress, settings.signal))
  }
  const shared = { ...settings, maxVideoSeconds: Infinity, paint, blackRegions: plan.black ? plan.slices.map(slice => ({ x: slice.x + slice.width - plan.black, width: plan.black })) : undefined, preserveFrames: !!asset.gif, gentle: true, targetBytes: workshopLimit }
  if ((asset.gif || asset.video) && settings.encoder === 'gifski') {
    let outputs: Output[] = []
    for (const [attempt, quality] of (mode === 'compress' ? [100, 95, 90] : [100]).entries()) {
      // Encode the complete frame once; splitting the resulting GIF keeps even
      // merged identical frames and all timing decisions identical across five files.
      const files = await renderGifski(asset, plan, crop, { ...shared, quality }, value => progress((attempt * 100 + value) / (mode === 'compress' ? 3 : 1)))
      const encoded = await loadAsset(files[0].blob, 'Workshop.gif')
      try {
        outputs = []
        for (const slice of plan.slices) outputs.push(await renderNativeGifRegion(encoded, { x: slice.x, y: 0, width: slice.width, height: plan.height }, () => {}, settings.signal))
      } finally { URL.revokeObjectURL(encoded.url) }
      if (outputs.every(file => file.blob.size < workshopLimit)) break
    }
    progress(100)
    return rename(outputs)
  }
  // Quality mode is a single 256-color pass. Gentle compression never lowers fps.
  return rename(await render(asset, plan, crop, { ...shared, targetBytes: mode === 'compress' ? workshopLimit : Infinity }, progress))
}
