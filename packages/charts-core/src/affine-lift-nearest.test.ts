import { scaleLinear } from 'd3-scale'
import { expect, it } from 'vitest'
import { affineLift } from './coordinates'
import { lineY } from './line'
import { findContainingScenePoint } from './nearest'
import { createChartScene, defineChart, findNearestPoint } from './scene'
import type { ChartScene, SceneNode } from './types'
import { viewportContentGroup } from './affine-lift-test-utils'

const zoomed = createChartScene(
  defineChart({
    marks: [
      lineY(
        [
          { x: 10, y: 50 },
          { x: 12, y: 50 },
        ],
        { id: 'short', x: 'x', y: 'y', strokeWidth: 4 },
      ),
    ],
    scales: {
      x: {
        scale: scaleLinear().domain([0, 1000]),
        viewport: { domain: [10, 15], lift: affineLift() },
      },
      y: { scale: scaleLinear().domain([0, 100]) },
    },
    guides: false,
  }),
  { width: 500, height: 200 },
)

it('measures line ends in scene pixels', () => {
  expect(viewportContentGroup(zoomed, 'short')?.scaleX).toBeCloseTo(200, 6)
  const end = zoomed.points[1]!
  expect(findContainingScenePoint(zoomed, end.x + 10, end.y)).toBeNull()
  expect(findNearestPoint(zoomed, end.x + 10, end.y, 4)).toBeNull()
  expect(
    findContainingScenePoint(zoomed, end.x + 1.5, end.y)?.point?.datum,
  ).toEqual(end.datum)
})

const pt = (key: string, id: string, x: number) => ({
  key,
  markId: id,
  group: null,
  groupLabel: id,
  datum: { id },
  datumIndex: 0,
  xValue: 1,
  yValue: 1,
  x,
  y: 50,
  color: '#2563eb',
})

const [dotPt, rectPt, zeroPt] = [
  pt('d', 'dot', 100),
  pt('r', 'rect', 260),
  pt('z', 'zero', 40),
]

const customScene: ChartScene = {
  ...zoomed,
  points: [dotPt, rectPt, zeroPt],
  nodes: [
    {
      kind: 'group',
      key: 'scaled',
      scaleX: 10,
      scaleY: 1,
      children: [
        {
          kind: 'dot',
          key: 'd',
          x: 10,
          y: 50,
          radius: 2,
          interaction: { point: dotPt },
        },
        {
          kind: 'rect',
          key: 'r',
          x: 24,
          y: 40,
          width: 4,
          height: 20,
          interaction: { point: rectPt },
        },
      ],
    },
    {
      kind: 'group',
      key: 'zero',
      scaleX: 0,
      scaleY: 1,
      children: [
        {
          kind: 'rect',
          key: 'z',
          x: 10,
          y: 10,
          width: 20,
          height: 20,
          interaction: { point: zeroPt },
        },
      ],
    },
  ],
}

it('preserves transformed distances on axis', () => {
  expect(findNearestPoint(customScene, 130, 50, 5)).toBeNull()
  expect(findNearestPoint(customScene, 124, 50, 5)?.datum).toEqual({
    id: 'dot',
  })
  expect(findNearestPoint(customScene, 290, 50, 5)).toBeNull()
  expect(findNearestPoint(customScene, 284, 50, 5)?.datum).toEqual({
    id: 'rect',
  })
})

it('excludes anchors attached to a collapsed subtree', () => {
  expect(findNearestPoint(customScene, 40, 50, 1)).toBeNull()
})

it.each(['dot', 'radius', 'cornerRadii'])(
  'chooses the closer off-axis %s over a competing anchor',
  (kind) => {
    const competitor = { ...zeroPt, x: 110, y: 54.5 }
    const rect = {
      kind: 'rect' as const,
      key: 'r',
      x: 6,
      y: 46,
      width: 6,
      height: 6,
      interaction: { point: dotPt },
    }
    const shape: SceneNode =
      kind === 'dot'
        ? {
            kind: 'dot',
            key: 'd',
            x: 10,
            y: 50,
            radius: 2,
            interaction: { point: dotPt },
          }
        : kind === 'radius'
          ? { ...rect, radius: 2 }
          : { ...rect, cornerRadii: [0, 0, 2, 0] }
    const scene: ChartScene = {
      ...zoomed,
      points: [dotPt, competitor],
      nodes: [{ kind: 'group', key: 'g', scaleX: 10, children: [shape] }],
    }
    expect(findNearestPoint(scene, 110, 53, 1.26)).toBeNull()
    expect(findNearestPoint(scene, 110, 53, 1.27)).toBe(dotPt)
    expect(findNearestPoint(scene, 110, 53, 5)).toBe(dotPt)
  },
)
