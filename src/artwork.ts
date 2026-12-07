import { backgroundLayout, type Crop, type Dimensions, type Rectangle, type Template } from './templates'
import { canvas, type Asset } from './media'
export const artworkTemplate: Template = { title: 'Artwork Showcase', width: 615, slices: [
  { name: '01_artwork_main', x: 0, width: 506 }, { name: '02_artwork_side', x: 515, width: 100 },
] }
export function artworkRegion(asset: Dimensions, crop: Crop, tiled = false): Rectangle {
  const scale = (tiled ? 1 : backgroundLayout(asset, crop.pageWidth).scale) * crop.zoom
  return { x: crop.x - 307.5 / scale, y: crop.y - crop.height / scale / 2, width: 615 / scale, height: crop.height / scale }
}
export function constrainArtwork(asset: Dimensions, crop: Crop, tiled = false): Crop {
  const zoom = Math.max(.05, Math.min(4, crop.zoom)); const region = artworkRegion(asset, { ...crop, zoom }, tiled)
  const clamp = (center: number, half: number, length: number) => Math.max(Math.min(half, length-half), Math.min(Math.max(half, length-half), center))
  return { ...crop, zoom, x: tiled ? crop.x : clamp(crop.x, region.width/2, asset.width),
    y: tiled ? crop.y : clamp(crop.y, region.height/2, asset.height) }
}
export function automaticArtwork(asset: Dimensions, pageWidth = 1920, tiled = false): Crop {
  const layout = tiled ? { scale: 1, left: 0 } : backgroundLayout(asset, pageWidth)
  const height = tiled ? 950 : Math.min(2000, Math.floor(asset.height * layout.scale - 256))
  if (height < 1) throw new Error('背景高度不足，无法覆盖艺术展柜。')
  return constrainArtwork(asset, { x: (Math.floor(pageWidth / 2) - 465 - layout.left + 307.5) / layout.scale,
    y: (256 + height / 2) / layout.scale, zoom: 1, height, pageWidth }, tiled)
}
export function paintArtwork(ctx: CanvasRenderingContext2D, source: CanvasImageSource, asset: Asset, crop: Crop, black: number, tiled = false) {
  const region = artworkRegion(asset, crop, tiled)
  ctx.clearRect(0, 0, 615, crop.height)
  if (tiled) {
    const tile = canvas(asset.width, asset.height); tile.getContext('2d')!.drawImage(source, 0, 0)
    const pattern = ctx.createPattern(tile, 'repeat')!
    const scale = crop.zoom
    pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, -region.x * scale, -region.y * scale]))
    ctx.fillStyle = pattern; ctx.fillRect(0, 0, 615, crop.height)
  } else ctx.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, 615, crop.height)
  if (black) { ctx.fillStyle = '#000'; ctx.fillRect(100, 0, black, crop.height) }
}

export function fitArtwork(asset: Dimensions, pageWidth = 1920): Crop {
  const base = backgroundLayout(asset, pageWidth).scale
  const scale = Math.min(615/asset.width, 2000/asset.height)
  return { x:asset.width/2, y:asset.height/2, zoom:Math.max(.05,scale/base), height:Math.max(1,Math.min(2000,Math.round(asset.height*scale))),pageWidth }
}
