import { scaleLinear, scaleLog } from 'd3-scale'
import { curveMonotoneX } from 'd3-shape'
import { expect, it } from 'vitest'
import { affineLift, type ChartViewportAffineLift } from './coordinates'
import { d3Curve } from './d3-shape'
import { lineY } from './line'
import { areaY } from './area'
import {
  createChartScene,
  defineChart,
  viewportInteractionPoints,
} from './scene'
import { renderChartSvg } from './svg'
import { createSvgChartRenderer } from './svg-surface'
import type { ViewportAffineKernel } from './affine-lift-internal'
import type {
  BaseScenePx,
  ScenePx,
  PositiveScale,
} from './scene-transform-internal'
import type { ChartAxisViewportOptions, ConfiguredScaleLike } from './types'
import {
  extractPathD,
  parseSvgMatrix,
  viewportContentGroup,
} from './affine-lift-test-utils'

type ExpectBase<T extends BaseScenePx> = T
type ExpectScene<T extends ScenePx> = T
type BaseCoordinate = ExpectBase<ReturnType<ViewportAffineKernel['mapBase']>>
type PresentedCoordinate = ExpectScene<ViewportAffineKernel['translate']>
// @ts-expect-error Present base coordinates before using them in the scene.
type Untransformed = ExpectScene<BaseCoordinate>
// @ts-expect-error Invert the transform before testing local geometry.
type Uninverted = ExpectBase<PresentedCoordinate>
// @ts-expect-error A scale factor is dimensionless.
type ScaleAsCoordinate = ExpectScene<PositiveScale>

const rows = Array.from({ length: 13 }, (_, i) => ({
  x: i * 100 + 1 / 3,
  y: 10 + (i % 5) * 17.3,
}))

const make = (
  curved: boolean,
  domain: readonly [number, number],
  lift?: ChartViewportAffineLift,
) =>
  createChartScene(
    defineChart({
      marks: [
        lineY(rows, {
          id: 'hi',
          x: 'x',
          y: 'y',
          ...(curved
            ? { curve: d3Curve(curveMonotoneX, { affine: true }) }
            : {}),
        }),
      ],
      scales: {
        x: {
          scale: scaleLinear().domain([0, 1200]),
          viewport: { domain, lift },
        },
        y: { scale: scaleLinear().domain([0, 100]) },
      },
      margin: { top: 20, right: 30, bottom: 20, left: 40 },
      guides: false,
    }),
    { width: 670, height: 300 },
  )

it('keeps straight vertices within budget at 400x', () => {
  const s1 = renderChartSvg(make(false, [0, 1200], affineLift()), {
    ariaLabel: 's1',
  })
  const s400 = renderChartSvg(make(false, [400, 403], affineLift()), {
    ariaLabel: 's400',
  })
  const sRef = make(false, [400, 403])
  expect(extractPathD(s400)).toBe(extractPathD(s1))
  const [sx, sy, tx, ty] = parseSvgMatrix(s400)
  expect(sx).toBeCloseTo(400, 6)
  const verts = [
    ...extractPathD(s400).matchAll(
      /[ML](-?\d*\.?\d+(?:e[-+]?\d+)?),(-?\d*\.?\d+(?:e[-+]?\d+)?)/gi,
    ),
  ].map((m) => [Number(m[1]), Number(m[2])] as const)
  expect(verts).toHaveLength(rows.length)
  verts.forEach(([bx, by], i) => {
    expect(Math.abs(sx * bx + tx - sRef.points[i]!.x)).toBeLessThan(0.0625)
    expect(Math.abs(sy * by + ty - sRef.points[i]!.y)).toBeLessThan(0.0625)
  })
})

it('preserves D3 path precision at 400x', () => {
  const c1 = renderChartSvg(make(true, [0, 1200], affineLift()), {
    ariaLabel: 'c1',
  })
  const c400 = renderChartSvg(make(true, [400, 403], affineLift()), {
    ariaLabel: 'c400',
  })
  const cRef = make(true, [400, 403])
  expect(extractPathD(c400)).toBe(extractPathD(c1))
  const [csx, , ctx] = parseSvgMatrix(c400)
  const start = extractPathD(c400).match(/^M(-?\d*\.?\d+),(-?\d*\.?\d+)/)!
  expect(
    Math.abs(csx * Number(start[1]) + ctx - cRef.points[0]!.x),
  ).toBeLessThan(0.0625)
})

it('retains fractional zoom-out factors', () => {
  const zoomedOut = createChartScene(
    defineChart({
      marks: [lineY(rows, { id: 'out', x: 'x', y: 'y' })],
      scales: {
        x: {
          scale: scaleLinear().domain([0, 100]),
          viewport: { domain: [-10_000, 10_100], lift: affineLift() },
        },
        y: { scale: scaleLinear().domain([0, 100]) },
      },
      guides: false,
    }),
    { width: 640, height: 300 },
  )
  const [outSx] = parseSvgMatrix(
    renderChartSvg(zoomedOut, { ariaLabel: 'out' }),
  )
  expect(outSx).toBeGreaterThan(0.004)
  expect(outSx).toBeLessThan(0.006)
})

it('reuses the live path across viewport changes', () => {
  const container = document.createElement('div')
  const surface = createSvgChartRenderer().mount(container, () => {})
  surface.render(make(false, [0, 1200], affineLift()), { ariaLabel: 'live' })
  const pathBefore = container.querySelector('g.ts-chart__line path')!
  const dBefore = pathBefore.getAttribute('d')
  surface.render(make(false, [300, 900], affineLift()), { ariaLabel: 'live' })
  expect(container.querySelector('g.ts-chart__line path')).toBe(pathBefore)
  expect(pathBefore.getAttribute('d')).toBe(dBefore)
  expect(
    container
      .querySelector('g.ts-chart__viewport-content')!
      .getAttribute('transform'),
  ).toMatch(/^matrix\(2 0 0 1 /)
  surface.destroy()
})

const checkScene = (
  id: string,
  rows: { x: number; y: number }[],
  xScale: ConfiguredScaleLike<number>,
  domain: readonly [number, number],
  width = 640,
) =>
  createChartScene(
    defineChart({
      marks: [lineY(rows, { id, x: 'x', y: 'y' })],
      scales: {
        x: { scale: xScale, viewport: { domain, lift: affineLift() } },
        y: { scale: scaleLinear().domain([0, 50]) },
      },
      guides: false,
    }),
    { width, height: 300 },
  )

it('rejects excessive zoom', () => {
  const extreme = checkScene(
    'extreme',
    [
      { x: 0, y: 10 },
      { x: 500_000, y: 20 },
      { x: 1_000_000, y: 30 },
    ],
    scaleLinear().domain([0, 1_000_000]),
    [500_000, 500_010],
  )
  expect(viewportContentGroup(extreme, 'extreme')?.scaleX).toBeUndefined()
  expect(extreme.points[1]!.x).toBeCloseTo(extreme.chart.x, 6)
})

it('rejects outliers beyond the base limit', () => {
  expect(
    viewportContentGroup(
      checkScene(
        'outlier',
        [
          { x: 0, y: 10 },
          { x: 5, y: 20 },
          { x: 1_000_000, y: 30 },
        ],
        scaleLinear().domain([0, 10]),
        [0, 5],
      ),
      'outlier',
    )?.scaleX,
  ).toBeUndefined()
})

it('handles large log domains', () => {
  expect(
    viewportContentGroup(
      checkScene(
        'log',
        [
          { x: 1e200, y: 10 },
          { x: 1e225, y: 25 },
          { x: 1e250, y: 40 },
        ],
        scaleLog().domain([1e200, 1e250]),
        [1e210, 1e235],
      ),
      'log',
    )?.scaleX,
  ).toBeCloseTo(2, 6)
})

it('rejects a warp at a materialized value', () => {
  const makeWarped = (
    dom: readonly [number, number],
  ): ConfiguredScaleLike<number> => {
    let d: [number, number] = [...dom]
    let r: [number, number] = [0, 1]
    const fn = ((v: number) => {
      const u = (v - d[0]) / (d[1] - d[0])
      return (
        r[0] +
        (d[1] - d[0] < 100 ? u + 0.2 * Math.sin(2 * Math.PI * u) : u) *
          (r[1] - r[0])
      )
    }) as ConfiguredScaleLike<number>
    fn.domain = ((next?: Iterable<number>) =>
      next
        ? ((d = [...next] as [number, number]), fn)
        : [...d]) as typeof fn.domain
    fn.range = ((next?: Iterable<number>) =>
      next
        ? ((r = [...next] as [number, number]), fn)
        : [...r]) as typeof fn.range
    fn.invert = ((px: number) =>
      d[0] + ((px - r[0]) / (r[1] - r[0])) * (d[1] - d[0])) as typeof fn.invert
    fn.ticks = (() => [...d]) as typeof fn.ticks
    fn.copy = () => makeWarped(d).range(r)
    return fn
  }
  expect(
    viewportContentGroup(
      checkScene(
        'warped',
        [
          { x: 0, y: 10 },
          { x: 37, y: 20 },
          { x: 100, y: 30 },
        ],
        makeWarped([0, 100]),
        [25, 75],
      ),
      'warped',
    )?.scaleX,
  ).toBeUndefined()
})

it('rejects malformed tokens', () => {
  const rows = [
    { x: 0, y: 10 },
    { x: 10, y: 20 },
  ]
  if (false as boolean) {
    const badLiteral: ChartAxisViewportOptions<number> = {
      domain: [0, 5],
      // @ts-expect-error raw object literal cannot forge branded ChartViewportAffineLift
      lift: { mode: 'matrix' },
    }
    const badNull: ChartAxisViewportOptions<number> = {
      domain: [0, 5],
      // @ts-expect-error null is not a valid viewport lift option
      lift: null,
    }
    void badLiteral
    void badNull
  }
  for (const badLift of [{ mode: 'matrix' }, null, 'matrix', 42]) {
    expect(() =>
      createChartScene(
        defineChart({
          marks: [lineY(rows, { x: 'x', y: 'y' })],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 10]),
              viewport: { domain: [0, 5], lift: badLift as never },
            },
            y: { scale: scaleLinear().domain([0, 20]) },
          },
          guides: false,
        }),
        { width: 400, height: 200 },
      ),
    ).toThrow(/affineLift\(\)/)
  }
})

it('rejects rangeRound when a materialized coordinate changes by a pixel', () => {
  const scene = checkScene(
    'rounded',
    [
      { x: 0.1, y: 1 },
      { x: 1, y: 2 },
    ],
    scaleLinear().domain([0, 100]).rangeRound([0, 400]),
    [0, 50],
    400,
  )
  expect(viewportContentGroup(scene, 'rounded')?.scaleX).toBeUndefined()
  expect(scene.points[0]?.x).toBe(1)
})

it('checks generated area baselines even when every top vertex agrees', () => {
  const scene = createChartScene(
    defineChart({
      marks: [
        areaY(
          [
            { x: 1, y: 10 },
            { x: 2, y: 20 },
          ],
          { id: 'area', x: 'x', y: 'y', y1: 0.1 },
        ),
      ],
      scales: {
        x: { scale: scaleLinear().domain([0, 3]) },
        y: {
          scale: scaleLinear().domain([0, 100]).rangeRound([400, 0]),
          viewport: { domain: [0, 50], lift: affineLift() },
        },
      },
      guides: false,
    }),
    { width: 400, height: 400 },
  )
  expect(viewportContentGroup(scene, 'area')?.scaleY).toBeUndefined()
})

it('bounds float32 cancellation after serializing the matrix and vertex', () => {
  const scene = checkScene(
    'cancel',
    [
      { x: 498.0956880520273, y: 1 },
      { x: 498.2, y: 2 },
    ],
    scaleLinear().domain([0, 500]),
    [497.8535944306503, 498.33778167340427],
    500,
  )
  const svg = renderChartSvg(scene, { ariaLabel: 'precision' })
  const vertex = Number(extractPathD(svg).match(/^M([^,]+)/)?.[1])
  const [sx, , tx] = viewportContentGroup(scene, 'cancel')?.scaleX
    ? parseSvgMatrix(svg)
    : ([1, 1, 0] as const)
  const product = Math.fround(sx) * Math.fround(vertex)
  expect(scene.points[0]?.x).toBeCloseTo(250, 7)
  for (const term of [product, Math.fround(product)]) {
    expect(
      Math.abs(Math.fround(term + Math.fround(tx)) - 250),
    ).toBeLessThanOrEqual(0.0625)
  }
})

it.each([false, true])(
  'retains exact viewport endpoints with reverse=%s',
  (reverse) => {
    for (const translate of [0, 5, -5]) {
      const scene = createChartScene(
        defineChart({
          marks: [
            lineY(
              [
                { x: 1, y: 1 },
                { x: 2, y: 2 },
              ],
              { id: 'edge', x: 'x', y: 'y' },
            ),
          ],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 3]),
              reverse,
              viewport: { domain: [1, 2], translate, lift: affineLift() },
            },
            y: {
              scale: scaleLinear().domain([0, 3]),
              reverse,
              viewport: {
                domain: [1, 2],
                translate: -translate,
                lift: affineLift(),
              },
            },
          },
          guides: false,
        }),
        { width: 400, height: 400 },
      )
      expect(viewportContentGroup(scene, 'edge')?.scaleX).toBeCloseTo(3)
      const xs = (reverse ? [400, 0] : [0, 400]).map((x) => x + translate)
      expect(scene.points.map((p) => p.x)).toEqual(xs)
      expect(scene.points.map((p) => p.y)).toEqual(xs.map((x) => 400 - x))
      expect(viewportInteractionPoints(scene).map((p) => p.x)).toEqual(
        xs.filter((x) => x >= 0 && x <= 400),
      )
    }
  },
)
