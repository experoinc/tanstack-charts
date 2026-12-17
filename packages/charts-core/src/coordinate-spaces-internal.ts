// DOM APIs erase units. Restore them only where values enter or leave a surface.
declare const space: unique symbol
type Pixel<T extends string> = number & { readonly [space]: T }
export type ClientPx = Pixel<'client'>
export type ScenePx = Pixel<'scene'>
export type CanvasPx = Pixel<'canvas'>
export type SvgPx = Pixel<'svg'>

export type PixelPoint<T extends number> = { readonly x: T; readonly y: T }
export type BackingStore = { width: CanvasPx; height: CanvasPx }
export type ScenePoint = PixelPoint<ScenePx>
export type SvgTranslation = { readonly e: SvgPx; readonly f: SvgPx }
