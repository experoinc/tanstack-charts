import { affineStrategy } from './affine-key-internal'
import { createAxisKernel } from './affine-lift-internal'

/** Opaque capability for continuous scale viewports. */
export interface ChartViewportAffineLift {
  readonly [affineStrategy]: typeof createAxisKernel
}
const lift = /* @__PURE__ */ Object.freeze({
  [affineStrategy]: createAxisKernel,
})
/** Enable matrix transforms for eligible marks. */
export function affineLift(): ChartViewportAffineLift {
  return lift
}
