import { affineCurvePrecision } from './d3-precision-internal'
import {
  area as createAreaPath,
  line as createLinePath,
  type CurveFactory,
} from 'd3-shape'
import type { ChartCurve } from './types'

export interface D3CurveOptions {
  /**
   * Certifies that the supplied curve is equivariant under diagonal 2D affine
   * transforms (`curveLinear`, `curveStep`, `curveBasis`, `curveMonotoneX/Y`,
   * `curveNatural`, `curveCardinal`, `curveBumpX/Y`), enabling SVG matrix lifting.
   */
  affine?: boolean
}

export function d3Curve(
  curve: CurveFactory,
  options?: D3CurveOptions,
): ChartCurve {
  const linePath = createLinePath<readonly [number, number]>()
    .x((point) => point[0])
    .y((point) => point[1])
    .curve(curve)
  const areaPath = createAreaPath<
    readonly [x: number, y1: number, y2: number]
  >()
    .x((point) => point[0])
    .y0((point) => point[1])
    .y1((point) => point[2])
    .curve(curve)
  return {
    line: (points) => linePath(points) ?? '',
    area: (top, bottom) =>
      areaPath(
        top.map(
          (point, index) =>
            [point[0], bottom[index]?.[1] ?? point[1], point[1]] as const,
        ),
      ) ?? '',
    ...affineCurvePrecision(options?.affine, linePath, areaPath),
  }
}
