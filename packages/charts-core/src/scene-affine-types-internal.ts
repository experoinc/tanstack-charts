declare const baseScenePxBrand: unique symbol
declare const scenePxBrand: unique symbol
declare const positiveScaleBrand: unique symbol

export type BaseScenePx = number & { readonly [baseScenePxBrand]: true }
export type ScenePx = number & { readonly [scenePxBrand]: true }
export type PositiveScale = number & { readonly [positiveScaleBrand]: true }

// Only viewport lifts guarantee positive scales. Arbitrary groups can reflect an axis.
export interface SceneAffineTransform<Scale extends number = number> {
  readonly sx: Scale
  readonly sy: Scale
  readonly tx: ScenePx
  readonly ty: ScenePx
}
