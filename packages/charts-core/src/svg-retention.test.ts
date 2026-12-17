import { scaleLinear } from 'd3-scale'
import { expect, it, vi } from 'vitest'
import { areaY } from './area'
import { lineY } from './line'
import { affineLift } from './coordinates'
import { createChartScene, defineChart } from './scene'
import { createSvgChartRenderer } from './svg-surface'
import { renderChartSvg } from './svg'
import { viewportContentGroup } from './affine-lift-test-utils'

const rows = [
  { x: 0, y: 10 },
  { x: 50, y: 60 },
  { x: 100, y: 20 },
]
function build(start: number) {
  return createChartScene(
    defineChart({
      marks: [lineY(rows, { id: 'series', x: 'x', y: 'y', stroke: 'red' })],
      scales: {
        x: {
          scale: scaleLinear().domain([0, 100]),
          viewport: { domain: [start, start + 50], lift: affineLift() },
        },
        y: { scale: scaleLinear().domain([0, 100]) },
      },
      guides: false,
    }),
    { width: 500, height: 240 },
  )
}
it('retains identical path children and repairs modified DOM, paint and geometry', () => {
  const c = document.createElement('div')
  const surface = createSvgChartRenderer().mount(c, () => {})
  const opts = { ariaLabel: 'line' }
  surface.render(build(0), opts)
  const path = c.querySelector('g.ts-chart__viewport-content path')!
  const d = path.getAttribute('d')
  const read = vi.spyOn(path, 'getAttribute')
  surface.render(build(10), opts)
  expect(read).not.toHaveBeenCalled()
  read.mockRestore()
  path.setAttribute('d', 'M0,0')
  path.setAttribute('stroke', 'black')
  surface.render(build(20), opts)
  expect(path.getAttribute('d')).toBe(d)
  expect(path.getAttribute('stroke')).toBe('red')
  const scene = build(30)
  surface.render(scene, opts)
  const group = viewportContentGroup(scene, 'series')!.children[0]!
  if (group.kind !== 'group') throw new Error('Missing line group')
  const node = group.children[0]!
  if (node.kind !== 'polyline') throw new Error('Missing polyline')
  node.style!.stroke = 'orange'
  surface.render(scene, opts)
  expect(path.getAttribute('stroke')).toBe('orange')
  node.points = [
    [1, 2],
    [3, 4],
  ]
  surface.render(scene, opts)
  expect(path.getAttribute('d')).toBe('M1,2L3,4')
  path.remove()
  surface.render(build(40), opts)
  expect(
    c.querySelector('g.ts-chart__viewport-content path')?.getAttribute('d'),
  ).toBe(d)
  surface.destroy()
})
it('updates paint references when idPrefix or gradient membership changes', () => {
  const lift = affineLift()
  const gradArea = areaY(rows, {
    id: 'grad',
    x: 'x',
    y: 'y',
    fill: 'url(#g)',
  })
  const makeGrad = (domain: readonly [number, number], withGrad: boolean) =>
    createChartScene(
      defineChart({
        marks: [gradArea],
        gradients: withGrad
          ? [
              {
                id: 'g',
                stops: [
                  { offset: 0, color: '#2563eb' },
                  { offset: 1, color: '#93c5fd' },
                ],
              },
            ]
          : [],
        scales: {
          x: {
            scale: scaleLinear().domain([0, 100]),
            viewport: { domain, lift },
          },
          y: { scale: scaleLinear().domain([0, 100]) },
        },
        guides: false,
      }),
      { width: 500, height: 240 },
    )

  const container = document.createElement('div')
  const surface = createSvgChartRenderer().mount(container, () => {})
  const options = { ariaLabel: 'Grad', idPrefix: 'a' }
  const scene = makeGrad([10, 80], true)
  const gradients = [...scene.gradients]
  scene.gradients = gradients
  const fill = () =>
    container
      .querySelector('g.ts-chart__viewport-content path')
      ?.getAttribute('fill')
  surface.render(scene, options)
  expect(fill()).toBe('url(#a-g)')
  options.idPrefix = 'b'
  surface.render(scene, options)
  expect(fill()).toBe('url(#b-g)')
  gradients.pop()
  surface.render(scene, options)
  expect(fill()).toBe('url(#g)')
  surface.destroy()
})
it('reconciles interrupted SVG animation before retaining paths', () => {
  const animLift = affineLift()
  const animLine = lineY(rows, { id: 'anim', x: 'x', y: 'y' })
  const makeAnim = (domain: readonly [number, number], yMax: number) =>
    createChartScene(
      defineChart({
        marks: [animLine],
        scales: {
          x: {
            scale: scaleLinear().domain([0, 100]),
            viewport: { domain, lift: animLift },
          },
          y: { scale: scaleLinear().domain([0, yMax]) },
        },
        guides: false,
      }),
      { width: 500, height: 240 },
    )
  const rafs = new Map<number, FrameRequestCallback>()
  let rafId = 1
  const rafSpy = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb) => {
      const id = rafId++
      rafs.set(id, cb)
      return id
    })
  const cafSpy = vi
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation((id) => {
      if (id != null) rafs.delete(id)
    })
  try {
    const c = document.createElement('div')
    const s = createSvgChartRenderer().mount(c, () => {})
    const target = makeAnim([0, 100], 200)
    const targetD = renderChartSvg(target, { ariaLabel: 'T' }).match(
      /<path[^>]* d="([^"]+)"/,
    )![1]
    s.render(makeAnim([0, 100], 100), { ariaLabel: 'A' })
    s.render(target, {
      ariaLabel: 'A',
      animation: { duration: 200, easing: 'linear' },
    })
    const t0 = [...rafs.values()][0]!
    rafs.clear()
    t0(0)
    const t1 = [...rafs.values()][0]!
    rafs.clear()
    t1(100)
    expect(
      c.querySelector('g.ts-chart__viewport-content path')!.getAttribute('d'),
    ).not.toBe(targetD)
    s.render(makeAnim([20, 80], 200), { ariaLabel: 'A' })
    expect(
      c.querySelector('g.ts-chart__viewport-content path')!.getAttribute('d'),
    ).toBe(targetD)
    s.destroy()
  } finally {
    rafSpy.mockRestore()
    cafSpy.mockRestore()
  }
})
