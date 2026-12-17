import { scaleLinear, scaleLog, scaleUtc } from 'd3-scale'
import { curveCatmullRom, curveMonotoneY } from 'd3-shape'
import { describe, expect, it } from 'vitest'
import { areaY } from './area'
import { areaX } from './area-x'
import { affineLift, type ChartViewportAffineLift } from './coordinates'
import { d3AreaXCurve } from './d3-area-x'
import { d3Curve } from './d3-shape'
import { dot } from './dot'
import { whenFocused } from './focus-mark'
import { lineX, lineY } from './line'
import { createMark } from './mark'
import { compositeMark } from './mark-composite'
import { decorative } from './mark-decorative'
import { findContainingScenePoint } from './nearest'
import { createChartScene, defineChart, findNearestPoint } from './scene'
import { renderChartSvg } from './svg'
import {
  extractPathD,
  parseSvgMatrix,
  viewportContentGroup,
} from './affine-lift-test-utils'

describe('SVG affine matrix viewport lifting', () => {
  it('keeps linear paths stable and excludes markers, dashes and uncertified curves', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      x: i,
      y: Math.sin(i / 5) * 20 + 50,
    }))
    const buildLinear = (
      domain: readonly [number, number],
      lift: 'translate' | ChartViewportAffineLift,
    ) =>
      createChartScene(
        defineChart({
          marks: [
            lineY(rows, { id: 'series', x: 'x', y: 'y' }),
            decorative(lineY(rows, { id: 'decor', x: 'x', y: 'y' })),
            lineY(rows, { id: 'dotted', x: 'x', y: 'y', points: true }),
            lineY(rows, {
              id: 'dashed',
              x: 'x',
              y: 'y',
              strokeDasharray: '4 2',
            }),
            lineY(rows, {
              id: 'uncertified',
              x: 'x',
              y: 'y',
              curve: d3Curve(curveCatmullRom),
            }),
            dot(rows.slice(0, 5), { id: 'dots', x: 'x', y: 'y' }),
          ],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 49]),
              viewport: { domain, lift },
            },
            y: { scale: scaleLinear().domain([0, 100]) },
          },
          guides: false,
        }),
        { width: 640, height: 300 },
      )

    const zoom1x = buildLinear([0, 49], affineLift())
    const zoom2x = buildLinear([10, 34.5], affineLift())
    const zoom4x = buildLinear([15, 27.25], affineLift())
    const unlifted2x = buildLinear([10, 34.5], 'translate')

    const svg1x = renderChartSvg(zoom1x, { ariaLabel: '1x' })
    const svg2x = renderChartSvg(zoom2x, { ariaLabel: '2x' })
    const svg4x = renderChartSvg(zoom4x, { ariaLabel: '4x' })
    expect(extractPathD(svg1x)).toBeTruthy()
    expect(extractPathD(svg2x)).toBe(extractPathD(svg1x))
    expect(extractPathD(svg4x)).toBe(extractPathD(svg1x))
    expect(parseSvgMatrix(svg2x)[0]).toBeCloseTo(2, 9)
    expect(parseSvgMatrix(svg4x)[0]).toBeCloseTo(4, 9)

    expect(viewportContentGroup(zoom2x, 'series')?.scaleX).toBeCloseTo(2, 9)
    expect(viewportContentGroup(zoom2x, 'decor')?.scaleX).toBeCloseTo(2, 9)
    for (const id of ['dotted', 'dashed', 'uncertified', 'dots']) {
      expect(viewportContentGroup(zoom2x, id)?.scaleX).toBeUndefined()
    }
    zoom2x.points.forEach((p, i) => {
      expect(p.x).toBeCloseTo(unlifted2x.points[i]!.x, 9)
      expect(p.y).toBeCloseTo(unlifted2x.points[i]!.y, 9)
    })
    const target = zoom2x.points[20]!
    expect(findNearestPoint(zoom2x, target.x, target.y, 12)?.datum).toEqual(
      findNearestPoint(unlifted2x, target.x, target.y, 12)?.datum,
    )
  })
  it('keeps log paths stable', () => {
    const logRows = [1, 10, 30, 100, 1000].map((x) => ({
      x,
      y: Math.log10(x) * 20 + 10,
    }))
    const makeLog = (
      domain: readonly [number, number],
      lift?: ChartViewportAffineLift,
    ) =>
      createChartScene(
        defineChart({
          marks: [lineY(logRows, { id: 'log', x: 'x', y: 'y' })],
          scales: {
            x: {
              scale: scaleLog().domain([1, 1000]),
              viewport: { domain, lift },
            },
            y: { scale: scaleLinear().domain([0, 100]) },
          },
          guides: false,
        }),
        { width: 640, height: 300 },
      )
    const log1x = makeLog([1, 1000], affineLift())
    const log3x = makeLog([10, 100], affineLift())
    const logRef = makeLog([10, 100])
    expect(extractPathD(renderChartSvg(log3x, { ariaLabel: 'L3' }))).toBe(
      extractPathD(renderChartSvg(log1x, { ariaLabel: 'L1' })),
    )
    expect(viewportContentGroup(log3x, 'log')?.scaleX).toBeCloseTo(3, 9)
    log3x.points.forEach((p, i) =>
      expect(p.x).toBeCloseTo(logRef.points[i]!.x, 9),
    )
  })
  it('presents UTC area points in the active viewport', () => {
    const t0 = Date.UTC(2025, 0, 1)
    const day = 86_400_000
    const timeRows = Array.from({ length: 20 }, (_, i) => ({
      date: new Date(t0 + i * day),
      y: 20 + i * 2,
    }))
    const timeZoom = createChartScene(
      defineChart({
        marks: [areaY(timeRows, { id: 'ta', x: 'date', y: 'y' })],
        scales: {
          x: {
            scale: scaleUtc().domain([new Date(t0), new Date(t0 + 19 * day)]),
            viewport: {
              domain: [new Date(t0 + 4 * day), new Date(t0 + 13.5 * day)],
              lift: affineLift(),
            },
          },
          y: { scale: scaleLinear().domain([0, 80]) },
        },
        guides: false,
      }),
      { width: 640, height: 300 },
    )
    expect(viewportContentGroup(timeZoom, 'ta')?.scaleX).toBeCloseTo(2, 9)
    const mid = timeZoom.points[8]!
    expect(
      findContainingScenePoint(timeZoom, mid.x, mid.y + 10)?.point?.datum,
    ).toBeDefined()
  })
  const rows = Array.from({ length: 10 }, (_, i) => ({
    x: i * 10,
    y: i * 5 + 10,
  }))
  it('lifts lineX and certified areaX curves on both axes', () => {
    const make2D = (lift?: ChartViewportAffineLift) =>
      createChartScene(
        defineChart({
          marks: [
            lineX(rows, { id: 'lx', x: 'x', y: 'y' }),
            areaX(rows, {
              id: 'ax',
              x: 'x',
              y: 'y',
              curve: d3AreaXCurve(curveMonotoneY, { affine: true }),
            }),
            areaX(rows, {
              id: 'ax-no',
              x: 'x',
              y: 'y',
              curve: d3AreaXCurve(curveCatmullRom),
            }),
          ],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 90]),
              viewport: { domain: [20, 65], lift },
            },
            y: {
              scale: scaleLinear().domain([0, 80]),
              viewport: { domain: [10, 30], lift },
            },
          },
          guides: false,
        }),
        { width: 600, height: 320 },
      )
    const lifted2D = make2D(affineLift())
    const ref2D = make2D()
    expect(viewportContentGroup(lifted2D, 'lx')?.scaleX).toBeCloseTo(2, 9)
    expect(viewportContentGroup(lifted2D, 'lx')?.scaleY).toBeCloseTo(4, 9)
    expect(viewportContentGroup(lifted2D, 'ax')?.scaleX).toBeCloseTo(2, 9)
    expect(viewportContentGroup(lifted2D, 'ax-no')?.scaleX).toBeUndefined()
    lifted2D.points.forEach((p, i) => {
      expect(p.x).toBeCloseTo(ref2D.points[i]!.x, 9)
      expect(p.y).toBeCloseTo(ref2D.points[i]!.y, 9)
    })
  })
  it('supports reversed ranges', () => {
    const makeRev = (lift?: ChartViewportAffineLift) =>
      createChartScene(
        defineChart({
          marks: [lineY(rows, { id: 'rev', x: 'x', y: 'y' })],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 90]),
              reverse: true,
              viewport: { domain: [20, 65], lift },
            },
            y: { scale: scaleLinear().domain([0, 80]) },
          },
          guides: false,
        }),
        { width: 600, height: 300 },
      )
    const rev = makeRev(affineLift())
    const revRef = makeRev()
    expect(viewportContentGroup(rev, 'rev')?.scaleX).toBeCloseTo(2, 9)
    rev.points.forEach((p, i) =>
      expect(p.x).toBeCloseTo(revRef.points[i]!.x, 9),
    )
  })
  it('checks composite eligibility and preserves layout capabilities', () => {
    const layoutMark = createMark<number, number, number>(() => ({
      id: 'layout',
      affineLift: 'affine-xy',
      channels: {
        x: { scale: 'x', values: [0, 90] },
        y: { scale: 'y', values: [0, 80] },
      },
      resolveLayout: () => ({
        render: ({ scales }) => ({
          nodes: [
            {
              kind: 'polyline',
              key: 'layout:l',
              points: [
                [scales.x!.map(0), scales.y!.map(0)],
                [scales.x!.map(90), scales.y!.map(80)],
              ],
            },
          ],
        }),
      }),
    }))
    const compScene = createChartScene(
      defineChart({
        marks: [
          compositeMark(
            [
              lineY(rows, { id: 'a', x: 'x', y: 'y' }),
              areaY(rows, { id: 'b', x: 'x', y: 'y' }),
            ],
            { id: 'ok' },
          ),
          compositeMark(
            [
              lineY(rows, { id: 'a', x: 'x', y: 'y' }),
              whenFocused(lineY(rows, { id: 'b', x: 'x', y: 'y' })),
            ],
            { id: 'focus' },
          ),
          compositeMark(
            [
              lineY(rows, { id: 'a', x: 'x', y: 'y' }),
              lineY(rows, {
                id: 'b',
                x: 'x',
                y: 'y',
                states: [
                  { when: { focus: 'unmatched' }, style: { opacity: 0.3 } },
                ],
              }),
            ],
            { id: 'states' },
          ),
          compositeMark(
            [
              lineY(rows, { id: 'a', x: 'x', y: 'y', yScale: 'y' }),
              lineY(rows, { id: 'b', x: 'x', y: 'y', yScale: 'y2' }),
            ],
            { id: 'dual' },
          ),
          layoutMark,
        ],
        scales: {
          x: { scale: scaleLinear().domain([0, 90]) },
          y: {
            scale: scaleLinear().domain([0, 80]),
            viewport: { domain: [10, 50], translate: 11, lift: affineLift() },
          },
          y2: { channel: 'y', scale: scaleLinear().domain([0, 80]) },
        },
        guides: false,
      }),
      { width: 500, height: 240 },
    )
    expect(viewportContentGroup(compScene, 'ok')?.scaleY).toBeCloseTo(2, 9)
    expect(viewportContentGroup(compScene, 'layout')?.scaleY).toBeCloseTo(2, 9)
    expect(viewportContentGroup(compScene, 'dual')?.translateY).toBeUndefined()
    for (const id of ['focus', 'states', 'dual']) {
      expect(viewportContentGroup(compScene, id)?.scaleY).toBeUndefined()
    }
  })
})
