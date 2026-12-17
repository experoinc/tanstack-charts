import { scaleLinear } from 'd3-scale'
import { expect, it, vi } from 'vitest'
import { affineLift } from './coordinates'
import { lineY } from './line'
import { createSvgChartRenderer } from './svg-surface'
import { motion } from './motion'
import { resolveRollingPathPlan } from './motion-path'
import { createChartScene, defineChart } from './scene'
import { viewportTranslationChanged } from './scene-point-map'
import { viewportContentGroup } from './affine-lift-test-utils'

const rows = Array.from({ length: 12 }, (_, i) => ({
  id: i,
  x: i,
  y: 20 + i * 5,
}))

const buildNamed = (domain: readonly [number, number], points = false) =>
  createChartScene(
    defineChart({
      marks: [lineY(rows, { id: 's1', points, x: 'x', y: 'y', xScale: 'x2' })],
      scales: {
        x: null,
        x2: {
          channel: 'x',
          scale: scaleLinear().domain([0, 11]),
          viewport: { domain, lift: affineLift() },
        },
        y: { scale: scaleLinear().domain([0, 100]) },
      },
      guides: false,
    }),
    { width: 400, height: 200 },
  )

it('detects named viewport changes', () => {
  const sceneA = buildNamed([0, 11])
  const sceneB = buildNamed([2, 7.5])
  expect(viewportTranslationChanged(sceneA, sceneA)).toBe(false)
  expect(viewportTranslationChanged(sceneA, sceneB)).toBe(true)
})

it('rejects even small rolling path scales', () => {
  const sceneB = buildNamed([2, 7.5])

  const snapshot = {
    kind: 'polyline' as const,
    points: sceneB.points,
    geometry: sceneB.points.map((p) => [p.x, p.y] as const),
    chart: sceneB.chart,
    yScale: sceneB.scales.y!,
    viewportTranslate: { x: 0, y: 0 },
    viewportScale: { x: 1.0019, y: 1 },
    clipped: true,
    customPath: false,
  }
  expect(
    resolveRollingPathPlan(snapshot, snapshot, {
      update: 'rolling',
      x: 'shift',
    }),
  ).toEqual({
    kind: 'fallback',
    fallback: 'snap',
    reason: 'transient-viewport',
  })
})

it('enters from translated zero on the named y2 scale', () => {
  const yScaled = createChartScene(
    defineChart({
      marks: [lineY(rows, { id: 'yz', yScale: 'y2', x: 'x', y: 'y' })],
      scales: {
        x: { scale: scaleLinear().domain([0, 11]) },
        y: null,
        y2: {
          channel: 'y',
          scale: scaleLinear().domain([-50, 50]),
          viewport: { domain: [-25, 25], translate: 7, lift: affineLift() },
        },
      },
      guides: false,
    }),
    { width: 400, height: 200 },
  )
  const yGroup = viewportContentGroup(yScaled, 'yz')!
  const container = document.createElement('div')
  const motionSurface = motion({ initial: 'always' }).mount(container, () => {})
  motionSurface.render(yScaled, { ariaLabel: 'Motion scaled Y' })
  const match = (
    container.querySelector('g.ts-chart__line')!.getAttribute('transform') ?? ''
  ).match(/matrix\(1 0 0 0 0 (-?\d*\.?\d+)\)/)
  expect(match).not.toBeNull()
  expect(
    Number(match![1]) * (yGroup.scaleY ?? 1) + (yGroup.translateY ?? 0),
  ).toBeCloseTo(yScaled.scales.y2!.viewport!.map(0), 6)
  motionSurface.destroy()
})

it('snaps when markers change the path frame under a fixed viewport', () => {
  const container = document.createElement('div')
  const surface = motion({ initial: false }).mount(container, () => {})
  const lifted = buildNamed([2, 7.5])
  const marked = buildNamed([2, 7.5], true)
  surface.render(lifted, { ariaLabel: 'lifted' })
  const request = vi.spyOn(window, 'requestAnimationFrame')
  surface.render(marked, { ariaLabel: 'active' })
  expect(request).not.toHaveBeenCalled()
  expect(
    container.querySelector('g.ts-chart__line path')?.getAttribute('d'),
  ).toMatch(/^M-145\.45,/)
  surface.destroy()
})

it.each(['default', 'motion'])(
  'retains subpixel vertices when %s starts under a 400x matrix',
  (renderer) => {
    const build = (x: number) =>
      createChartScene(
        defineChart({
          marks: [
            lineY(
              [
                { x, y: 1 },
                { x: 1.8, y: 2 },
              ],
              { id: 'zoom', x: 'x', y: 'y' },
            ),
          ],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 400]),
              viewport: { domain: [1, 2], lift: affineLift() },
            },
            y: { scale: scaleLinear().domain([0, 3]) },
          },
          guides: false,
        }),
        { width: 400, height: 200 },
      )
    const container = document.createElement('div')
    const surface = (
      renderer === 'default'
        ? createSvgChartRenderer()
        : motion({ initial: false })
    ).mount(container, () => {})
    surface.render(build(1.2345), { ariaLabel: 'from' })
    const request = vi.spyOn(window, 'requestAnimationFrame')
    surface.render(build(1.3456), {
      ariaLabel: 'to',
      animation: { duration: 300 },
    })
    expect(request).toHaveBeenCalled()
    const x = Number(
      container
        .querySelector('g.ts-chart__line path')
        ?.getAttribute('d')
        ?.match(/^M([^,]+)/)?.[1],
    )
    expect(Math.abs(x - 1.2345) * 400).toBeLessThan(0.0625)
    surface.destroy()
  },
)
