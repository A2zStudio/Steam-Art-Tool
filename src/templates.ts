// Steam.Design's Featured crop starts 465 CSS pixels left of the page centre
// and 256 pixels below the background's top. See the pinned reference in docs.
export const featuredTemplate = {
  title: 'Featured Artwork',
  width: 630,
  leftFromCenter: -465,
  top: 256,
  maxHeight: 2000,
  defaultPageWidth: 1920,
  minPageWidth: 976,
  maxPageWidth: 7680,
  videoMinWidth: 1920,
  slices: [{ name: 'featured_artwork', x: 0, width: 630 }],
} as const

export type Template = { readonly title: string; readonly width: number; readonly slices: readonly { readonly name: string; readonly x: number; readonly width: number }[] }
export type Crop = {
  // Centre of the selection in original source pixels.
  x: number
  y: number
  zoom: number
  height: number
  pageWidth: number
}
export type Dimensions = { width: number; height: number; format: string }
export type Rectangle = { x: number; y: number; width: number; height: number }
export const sizeTarget = Math.floor(4.8 * 1024 * 1024)

export function backgroundLayout(asset: Dimensions, pageWidth: number) {
  // Steam full-screen static backgrounds use background-size:100%.
  // Its animated backgrounds keep a minimum displayed width of 1920px.
  const video = asset.format === 'MP4' || asset.format === 'WebM'
  const width = video ? Math.max(pageWidth, featuredTemplate.videoMinWidth) : pageWidth
  return { scale: width / asset.width, left: (pageWidth - width) / 2 }
}

export function cropRectangle(asset: Dimensions, crop: Crop): Rectangle {
  const scale = backgroundLayout(asset, crop.pageWidth).scale * crop.zoom
  return {
    x: crop.x - featuredTemplate.width / scale / 2,
    y: crop.y - crop.height / scale / 2,
    width: featuredTemplate.width / scale,
    height: crop.height / scale,
  }
}

export function constrainCrop(asset: Dimensions, crop: Crop): Crop {
  const zoom = Math.max(1, Math.min(4, crop.zoom))
  const size = cropRectangle(asset, { ...crop, zoom })
  return {
    ...crop,
    zoom,
    x: Math.max(size.width / 2, Math.min(asset.width - size.width / 2, crop.x)),
    y: Math.max(size.height / 2, Math.min(asset.height - size.height / 2, crop.y)),
  }
}

export function automaticCrop(asset: Dimensions, pageWidth: number = featuredTemplate.defaultPageWidth): Crop {
  const layout = backgroundLayout(asset, pageWidth)
  const availableHeight = Math.floor(asset.height * layout.scale - featuredTemplate.top)
  if (availableHeight < 1) throw new Error('背景全屏显示后的高度不足，无法覆盖精选展柜区域。请选择更高的背景图片。')
  const height = Math.min(featuredTemplate.maxHeight, availableHeight)
  const left = pageWidth / 2 + featuredTemplate.leftFromCenter
  return constrainCrop(asset, {
    x: (left - layout.left + featuredTemplate.width / 2) / layout.scale,
    y: (featuredTemplate.top + height / 2) / layout.scale,
    zoom: 1, height, pageWidth,
  })
}
