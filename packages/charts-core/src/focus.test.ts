import { describe, expect, it } from 'vitest'
import { focusNearestX, focusNearestY, focusGroupX, focusGroupY } from './focus'
import { focusDisabled } from './focus-disabled'
import type { ChartPoint } from './types'

const points: ChartPoint[] = [
  point('a', 10, 20, 'A', 1),
  point('b', 10, 80, 'B', 1),
  point('c', 60, 20, 'C', 2),
  point('d', 60, 80, 'D', 2),
]

describe('axis focus strategies', () => {
  it('selects one nearest point while prioritizing x distance', () => {
    const focused = focusNearestX.resolve(points, {
      x: 12,
      y: 70,
      maxDistance: 100,
    })

    expect(focused.map((candidate) => candidate.key)).toEqual(['b'])
    expect(focusNearestX.group(points, { point: focused[0]! })).toEqual(focused)
    expect(focusNearestX.navigation(points)).toEqual(points)
  })

  it('selects one nearest point while prioritizing y distance', () => {
    const focused = focusNearestY.resolve(points, {
      x: 55,
      y: 23,
      maxDistance: 100,
    })

    expect(focused.map((candidate) => candidate.key)).toEqual(['c'])
    expect(focusNearestY.group(points, { point: focused[0]! })).toEqual(focused)
  })

  it('retains grouped x and y focus as separate modes', () => {
    expect(
      focusGroupX
        .resolve(points, { x: 12, y: 70, maxDistance: 100 })
        .map((candidate) => candidate.key),
    ).toEqual(['b', 'a'])
    expect(
      focusGroupY
        .resolve(points, { x: 55, y: 23, maxDistance: 100 })
        .map((candidate) => candidate.key),
    ).toEqual(['c', 'a'])
  })

  it('keeps the first column when two columns are equally far away', () => {
    const left = point('left', 40, 20, 'A', 1)
    const right = point('right', 60, 80, 'B', 2)
    expect(
      focusNearestX.resolve([left, right], { x: 50, y: 80, maxDistance: 48 }),
    ).toEqual([left])
  })

  describe.each([
    { axis: 'x', nearest: focusNearestX, grouped: focusGroupX },
    { axis: 'y', nearest: focusNearestY, grouped: focusGroupY },
  ])('focus along $axis', ({ axis, nearest, grouped }) => {
    function position(primary: number, secondary: number) {
      return axis === 'x'
        ? { x: primary, y: secondary }
        : { x: secondary, y: primary }
    }

    it('chooses the closest member of each series in either input order', () => {
      function member(
        key: string,
        group: ChartPoint['group'],
        primary: number,
        secondary: number,
      ) {
        const { x, y } = position(primary, secondary)
        return point(key, x, y, group, x)
      }
      const a = member('A', 0, 120, 40)
      const b = member('B', 0, 120, 120)
      const c = member('C', '0', 120, 80)
      // D is closer in two dimensions, but belongs to a different row or column.
      const d = member('D', 'other', 130, 108)
      const pointer = { ...position(122, 108), maxDistance: 48 }
      for (const data of [
        [a, b, c, d],
        [d, c, b, a],
      ]) {
        expect(nearest.resolve(data, pointer)).toEqual([b])
        expect(grouped.resolve(data, pointer)).toEqual([b, c])
        expect(
          grouped.resolve(data, { ...pointer, ...position(122, 90) }),
        ).toEqual([c, b])
      }
    })

    it('includes the exact distance limit, even when it is zero', () => {
      const a = point('A', 120, 120, 'A', 120)
      for (const strategy of [nearest, grouped]) {
        expect(
          strategy.resolve([a], { ...position(120, 80), maxDistance: 0 }),
        ).toEqual([a])
        expect(
          strategy.resolve([a], { ...position(125, 80), maxDistance: 5 }),
        ).toEqual([a])
        expect(
          strategy.resolve([a], { ...position(126, 80), maxDistance: 5 }),
        ).toEqual([])
      }
    })
  })

  it('keeps the focused point as the sole representative of its group', () => {
    const groupedPoints = [
      point('a-first', 10, 20, 'A', 1),
      point('a-focused', 10, 40, 'A', 1),
      point('b', 10, 60, 'B', 1),
    ]

    expect(
      focusGroupX
        .resolve(groupedPoints, { x: 10, y: 40, maxDistance: 10 })
        .map((candidate) => candidate.key),
    ).toEqual(['a-focused', 'b'])
    expect(
      focusGroupX
        .group(groupedPoints, { point: groupedPoints[1]! })
        .map((candidate) => candidate.key),
    ).toEqual(['a-focused', 'b'])
  })

  it('groups axis focus by mapped pixels across named scales', () => {
    const mappedPoints = [
      point('primary', 10, 20, 'A', 1),
      point('different-pixel', 30, 40, 'B', 1),
      point('same-pixel', 10, 60, 'C', 99),
    ]

    expect(
      focusGroupX
        .group(mappedPoints, { point: mappedPoints[0]! })
        .map((candidate) => candidate.key),
    ).toEqual(['primary', 'same-pixel'])
    expect(
      focusGroupX.navigation(mappedPoints).map((candidate) => candidate.key),
    ).toEqual(['primary', 'different-pixel'])
  })

  it('orders grouped y rows by screen y, with x choosing the representative', () => {
    const rows = [
      point('lower-left', 10, 80, 'A', 1),
      point('upper-far', 90, 20, 'B', 3),
      point('upper-near', 60, 20, 'C', 2),
    ]
    const original = [...rows]
    expect(
      focusGroupY.navigation(rows).map((candidate) => candidate.key),
    ).toEqual(['upper-near', 'lower-left'])
    expect(rows).toEqual(original)
    expect(
      focusNearestY.navigation(rows).map((candidate) => candidate.key),
    ).toEqual(['lower-left', 'upper-near', 'upper-far'])
    expect(focusGroupY.navigation([])).toEqual([])
  })

  it('can disable native datum focus without a case-local strategy', () => {
    expect(
      focusDisabled.resolve(points, { x: 10, y: 20, maxDistance: 100 }),
    ).toEqual([])
    expect(focusDisabled.group(points, { point: points[0]! })).toEqual([])
    expect(focusDisabled.navigation(points)).toEqual([])
  })
})

function point(
  key: string,
  x: number,
  y: number,
  group: ChartPoint['group'],
  xValue: number,
): ChartPoint {
  return {
    color: 'currentColor',
    datum: null,
    datumIndex: 0,
    group,
    groupLabel: String(group),
    key,
    markId: 'test',
    x,
    xValue,
    y,
    yValue: y,
  }
}
