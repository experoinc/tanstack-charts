import { scaleLinear } from 'd3-scale'
import { curveMonotoneX } from 'd3-shape'
import { afterEach, expect, it, vi } from 'vitest'
import { areaY } from './area'
import { createCanvasChartRenderer } from './canvas'
import { affineLift } from './coordinates'
import { d3Curve } from './d3-shape'
import { lineY } from './line'
import { createChartScene, defineChart, findNearestPoint } from './scene'
import { renderChartSvg } from './svg'
import type { ChartScene } from './types'

const rows = [
  { x: 0, y: 10 },
  { x: 5, y: 40 },
  { x: 10, y: 20 },
]

const makeCtx = () => {
  const transforms: number[][] = []
  const translates: Array<[number, number]> = []
  const gradients: Array<[number, number, number, number]> = []
  const moves: Array<[number, number]> = []
  const noop = vi.fn()
  const ctx = {
    save: noop,
    restore: noop,
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    drawImage: noop,
    beginPath: noop,
    closePath: noop,
    rect: noop,
    clip: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    setLineDash: noop,
    moveTo: (x: number, y: number) => moves.push([x, y]),
    transform: (...a: number[]) => transforms.push(a),
    translate: (x: number, y: number) => translates.push([x, y]),
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      gradients.push([x0, y0, x1, y1])
      return { addColorStop: noop }
    },
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D
  return { ctx, transforms, translates, gradients, moves }
}

const curvedScene = createChartScene(
  defineChart({
    marks: [
      lineY(rows, { id: 'straight', x: 'x', y: 'y' }),
      lineY(rows, {
        id: 'curved',
        x: 'x',
        y: 'y',
        curve: d3Curve(curveMonotoneX, { affine: true }),
      }),
    ],
    scales: {
      x: {
        scale: scaleLinear().domain([0, 10]),
        viewport: { domain: [2, 7], lift: affineLift() },
      },
      y: { scale: scaleLinear().domain([0, 50]) },
    },
    guides: false,
  }),
  { width: 400, height: 200 },
)

afterEach(() => {
  vi.unstubAllGlobals()
})

function mount(Path: unknown = class {}) {
  const fake = makeCtx()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => fake.ctx,
  )
  vi.stubGlobal('DOMMatrix', undefined)
  vi.stubGlobal('Path2D', Path)
  const surface = createCanvasChartRenderer({ pixelRatio: 1 }).mount(
    document.createElement('div'),
    () => {},
  )
  return { fake, surface }
}

it('transforms curved strokes without DOMMatrix', () => {
  const addPathCalls: unknown[] = []
  const { fake, surface } = mount(
    class {
      constructor(public data?: string) {}
      addPath(_path: unknown, matrix?: unknown) {
        addPathCalls.push(matrix)
      }
    },
  )
  surface.render(curvedScene, { ariaLabel: 'Canvas affine' })
  expect(addPathCalls).toEqual([
    expect.objectContaining({ a: 2, b: 0, c: 0, d: 1 }),
  ])
  expect(fake.moves.length).toBeGreaterThan(0)
  expect(fake.transforms).toHaveLength(0)
  surface.destroy()
})

it('guards scaled curved strokes without addPath', () => {
  const { fake, surface } = mount()
  expect(() => surface.render(curvedScene, { ariaLabel: 'curve' })).toThrow(
    /Path2D.addPath/,
  )
  expect(fake.transforms).toHaveLength(0)
  surface.destroy()
})

it.each([undefined, 0])(
  'uses local gradient bounds for fill-only fallback width %s',
  (strokeWidth) => {
    const { fake, surface } = mount()
    surface.render(
      createChartScene(
        defineChart({
          gradients: [
            {
              id: 'g',
              x1: 0,
              y1: 0,
              x2: 1,
              y2: 0,
              stops: [
                { offset: 0, color: '#2563eb' },
                { offset: 1, color: '#60a5fa' },
              ],
            },
          ],
          marks: [
            areaY(rows, {
              id: 'ga',
              x: 'x',
              y: 'y',
              fill: 'url(#g)',
              stroke: strokeWidth === 0 ? 'red' : undefined,
              strokeWidth,
              curve: d3Curve(curveMonotoneX, { affine: true }),
            }),
          ],
          scales: {
            x: {
              scale: scaleLinear().domain([0, 10]),
              viewport: { domain: [2, 7], lift: affineLift() },
            },
            y: { scale: scaleLinear().domain([0, 50]) },
          },
          guides: false,
        }),
        { width: 400, height: 200 },
      ),
      { ariaLabel: 'Canvas gradient fallback' },
    )
    expect(fake.transforms).toHaveLength(1)
    expect(fake.transforms[0]![0]).toBeCloseTo(2, 6)
    expect(fake.gradients[0]![0]).toBeCloseTo(0, 6)
    expect(fake.gradients[0]![2]).toBeCloseTo(400, 6)
    surface.destroy()
  },
)

it('retains translations when nested scales cancel', () => {
  const { fake, surface } = mount()
  surface.render(
    {
      ...curvedScene,
      nodes: [
        {
          kind: 'group',
          key: 'outer',
          scaleX: 2,
          scaleY: 1,
          translateX: 50,
          children: [
            {
              kind: 'group',
              key: 'inner',
              scaleX: 0.5,
              scaleY: 1,
              translateX: 10,
              translateY: 4,
              children: [
                {
                  kind: 'rect',
                  key: 'r',
                  x: 0,
                  y: 0,
                  width: 10,
                  height: 10,
                  style: { fill: '#2563eb' },
                },
              ],
            },
          ],
        },
      ],
    },
    { ariaLabel: 'Canvas nested' },
  )
  expect(fake.translates).toContainEqual([70, 4])
  surface.destroy()
})

it('keeps a scaled rule stroke in scene pixels across SVG, Canvas and hit testing', () => {
  const point = curvedScene.points[0]!
  const scene: ChartScene = {
    ...curvedScene,
    points: [point],
    nodes: [
      {
        kind: 'group',
        key: 'scaled',
        scaleX: 10,
        children: [
          {
            kind: 'rule',
            key: 'rule',
            x1: 10,
            x2: 10,
            y1: 10,
            y2: 80,
            style: { stroke: 'black', strokeWidth: 4 },
            interaction: { point },
          },
        ],
      },
    ],
  }
  const options = { ariaLabel: 'rule' }
  expect(renderChartSvg(scene, options)).toContain(
    'vector-effect="non-scaling-stroke"',
  )
  const { fake, surface } = mount()
  surface.render(scene, options)
  expect(fake.moves).toContainEqual([100, 10])
  expect(fake.transforms).toHaveLength(0)
  expect(fake.ctx.lineWidth).toBe(4)
  expect(findNearestPoint(scene, 102, 40, 0)).toBe(point)
  expect(findNearestPoint(scene, 103, 40, 0)).toBeNull()
  surface.destroy()
})
