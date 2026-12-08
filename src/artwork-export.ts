import { zipSync } from 'fflate'
import { loadAsset, type Asset } from './media'
import { render, type Output, type Settings } from './export'
import { renderNativeGifRegion } from './native-gif'
import { artworkRegion, artworkTemplate, paintArtwork } from './artwork'
import { renderExactGif } from './gif-exact'
import { type Crop } from './templates'

export async function renderArtwork(asset: Asset, crop: Crop, black: number, tiled: boolean, native: boolean, settings: Settings, progress: (value: number) => void): Promise<Output[]> {
  if (!asset.gif || !native) {
    const result = await render(asset, artworkTemplate, crop, { ...settings, blackWidth: black, blackStart: 100,
      paint: (ctx, source) => paintArtwork(ctx, source, asset, crop, black, tiled) }, progress)
    if (!asset.video || settings.encoder !== 'gifski') return result
    const encoded = await loadAsset(result[0].blob, 'artwork_gifski.gif')
    try {
      const outputs: Output[] = []
      for (const slice of artworkTemplate.slices) {
        const file = await renderNativeGifRegion(encoded, { x: slice.x, y: 0, width: slice.width, height: crop.height }, () => {}, settings.signal)
        outputs.push({ ...file, name: `${slice.name}_gifski.gif` })
      }
      return outputs
    } finally { URL.revokeObjectURL(encoded.url) }
  }
  const region = artworkRegion(asset, crop, tiled)
  if (Math.abs(region.width - 615) > 0.001 || Math.abs(region.height - crop.height) > 0.001) {
    throw new Error('原生画质必须按源像素 1:1 裁切。请恢复 100% 缩放并将页面宽度设为源图宽度，或选择压缩导出。')
  }
  const x = Math.round(region.x), y = Math.round(region.y)
  if (!black && !tiled) {
    const outputs: Output[] = []
    for (const [index, slice] of artworkTemplate.slices.entries()) {
      const file = await renderNativeGifRegion(asset, { x: x + slice.x, y, width: slice.width, height: crop.height }, v => progress((index * 100 + v) / 2), settings.signal)
      outputs.push({ ...file, name: `${slice.name}_native.gif` })
    }
    return outputs
  }
  // Reuse the decoded original frames and existing GIF encoder, mapping exact
  // colors rather than quantizing them. Both outputs use the same frame loop.
  return renderExactGif(asset, artworkTemplate, crop.height, (ctx, source) => {
    const snapped = { ...crop, x: x + 307.5, y: y + crop.height / 2 }
    paintArtwork(ctx, source, asset, snapped, black, tiled)
  }, progress, settings.signal)
}
export async function artworkZip(files: Output[]) {
  const entries: Record<string, Uint8Array> = {}
  for (const file of files) entries[file.name] = new Uint8Array(await file.blob.arrayBuffer())
  return new Blob([zipSync(entries)], { type: 'application/zip' })
}
