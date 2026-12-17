import { planViewportPaint, viewportChanged } from './svg-retention-internal'
import { affineStrategy } from './affine-key-internal'
import type {
  BaseScenePx,
  ScenePx,
  PositiveScale,
} from './scene-transform-internal'
import type {
  ChartPoint,
  ConfiguredScaleLike,
  MaterializedChannel,
  ResolvedScale,
  ResolvedScaleViewport,
} from './types'

const FLOAT32_MAX_SAFE_BASE_COORD = 65_536
const FLOAT32_MAX_SAFE_MAGNITUDE = 524_288

export interface ViewportAffineKernel {
  readonly changed: typeof viewportChanged
  readonly plan: typeof planViewportPaint
  readonly resolve: ResolveMarkViewportAffineFn
  readonly scale: PositiveScale
  readonly translate: ScenePx
  readonly safe: (value: unknown) => boolean
  readonly mapBase: (value: unknown) => BaseScenePx
}

interface AffineCandidateMark {
  readonly channels: Readonly<Record<string, MaterializedChannel>>
  readonly affineLift?: 'affine-xy'
  readonly focus?: unknown
  readonly states?: unknown
}

export interface ResolvedMarkViewportAffine {
  readonly transform: {
    scaleX: PositiveScale
    scaleY: PositiveScale
    translateX: ScenePx
    translateY: ScenePx
  }
  readonly present: (point: ChartPoint) => ChartPoint
  readonly scales: Readonly<Record<string, ResolvedScale>>
}

export type ResolveMarkViewportAffineFn = (
  mark: AffineCandidateMark,
  xScale: ResolvedScale | undefined,
  yScale: ResolvedScale | undefined,
  scales: Readonly<Record<string, ResolvedScale | undefined>>,
) => ResolvedMarkViewportAffine | undefined

function isAxisLiftSafe(
  mark: AffineCandidateMark,
  scale: ResolvedScale,
  kernel: ViewportAffineKernel | undefined,
) {
  if (!kernel) return false
  return Object.values(mark.channels).every(
    (channel) =>
      channel.scale !== scale.id || channel.values.every(kernel.safe),
  )
}

const resolveMarkViewportAffine: ResolveMarkViewportAffineFn = (
  mark,
  xScale,
  yScale,
  scales,
) => {
  if (mark.affineLift !== 'affine-xy' || mark.focus || mark.states) {
    return undefined
  }
  const xKernel = xScale?.viewport?.[affineStrategy]
  const yKernel = yScale?.viewport?.[affineStrategy]
  if (
    (!xKernel && !yKernel) ||
    (xScale && !isAxisLiftSafe(mark, xScale, xKernel)) ||
    (yScale && !isAxisLiftSafe(mark, yScale, yKernel))
  )
    return undefined

  const baseScales: Record<string, ResolvedScale> = {}
  for (const [id, scale] of Object.entries(scales)) {
    if (!scale) continue
    const kernel =
      scale === xScale ? xKernel : scale === yScale ? yKernel : undefined
    baseScales[id] = kernel ? { ...scale, map: kernel.mapBase } : scale
  }
  return {
    present: (point) => ({
      ...point,
      x: xScale?.viewport?.map(point.x2Value ?? point.xValue) ?? point.x,
      y: yScale?.viewport?.map(point.y2Value ?? point.yValue) ?? point.y,
    }),
    transform: {
      scaleX: xKernel ? xKernel.scale : (1 as PositiveScale),
      scaleY: yKernel ? yKernel.scale : (1 as PositiveScale),
      translateX: xKernel ? xKernel.translate : (0 as ScenePx),
      translateY: yKernel ? yKernel.translate : (0 as ScenePx),
    },
    scales: baseScales,
  }
}

export function createAxisKernel(
  viewport: ResolvedScaleViewport,
  baseScale: ConfiguredScaleLike<any>,
  range: readonly [number, number],
): ViewportAffineKernel | undefined {
  const { contentDomain, map } = viewport
  if (contentDomain.length !== 2) return
  const [c0, c1] = contentDomain
  const configuredBase = baseScale.range(range)
  const mapBase = (value: unknown) =>
    (configuredBase(value) ?? Number.NaN) as BaseScenePx
  const b0 = mapBase(c0)
  const b1 = mapBase(c1)
  const baseSpan = b1 - b0
  if (!Number.isFinite(b0) || !Number.isFinite(b1) || baseSpan === 0) return
  const v0 = map(c0)
  const v1 = map(c1)
  if (!Number.isFinite(v0) || !Number.isFinite(v1)) return
  const scaleFactor = (v1 - v0) / baseSpan
  const translateOffset = v0 - scaleFactor * b0
  if (
    !(scaleFactor > 0) ||
    !Number.isFinite(scaleFactor) ||
    Math.abs(translateOffset) > FLOAT32_MAX_SAFE_MAGNITUDE
  )
    return

  // SVG matrices and straight vertices use round-trip decimals. D3 rounds
  // vertices to six places. Check both fused and separately rounded products.
  const sx = Math.fround(scaleFactor)
  const tx = Math.fround(translateOffset)
  function withinBudget(base: BaseScenePx, active: ScenePx) {
    const product = sx * Math.fround(base)
    return (
      Math.abs(Math.fround(product + tx) - active) <= 0.0625 &&
      Math.abs(Math.fround(Math.fround(product) + tx) - active) <= 0.0625
    )
  }
  function safe(value: unknown) {
    const base = mapBase(value)
    const active = map(value) as ScenePx
    return (
      Math.abs(base) <= FLOAT32_MAX_SAFE_BASE_COORD &&
      Math.abs(scaleFactor * base) <= FLOAT32_MAX_SAFE_MAGNITUDE &&
      Math.abs(scaleFactor * base + translateOffset - active) <= 1e-4 &&
      withinBudget(base, active) &&
      withinBudget((Math.round(base * 1e6) / 1e6) as BaseScenePx, active)
    )
  }
  if (!safe(c0) || !safe(c1)) return

  return {
    scale: scaleFactor as PositiveScale,
    translate: translateOffset as ScenePx,
    mapBase,
    safe,
    changed: viewportChanged,
    plan: planViewportPaint,
    resolve: resolveMarkViewportAffine,
  }
}
