// Preserve numeric input compatibility while rejecting coordinates from a known different space.
declare const space: unique symbol
type Pixel<Space extends string> = number & { readonly [space]?: Space }
export type ClientPx = Pixel<'client'>
export type ScenePx = Pixel<'scene'>
export type ScalePx = Pixel<'scale'>
export type ClientPosition = { x: ClientPx; y: ClientPx }
export type ScenePosition = { x: ScenePx; y: ScenePx }
