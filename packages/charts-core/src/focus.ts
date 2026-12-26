import { mappedFocusCoordinate } from './focus-coordinate-internal'
import type {
  ChartFocusGroupContext,
  ChartFocusResolveContext,
  ChartPoint,
  ChartValue,
} from './types'

export const focusGroupX = axisFocus('x', true)
export const focusGroupY = axisFocus('y', true)
export const focusNearestX = axisFocus('x', false)
export const focusNearestY = axisFocus('y', false)

function axisFocus(
  axis: 'x' | 'y',
  grouped: boolean,
): UniversalChartFocusStrategy {
  const coordinate = (point: ChartPoint) => mappedFocusCoordinate(point, axis)
  const secondary = axis === 'x' ? 'y' : 'x'

  return {
    resolve<TDatum, TXValue extends ChartValue, TYValue extends ChartValue>(
      points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
      context: ChartFocusResolveContext,
    ) {
      type Point = (typeof points)[number]
      const target = context[axis]
      let nearest: Point | undefined
      let distance = context.maxDistance
      for (const point of points) {
        const nextDistance = Math.abs(coordinate(point) - target)
        if (
          nextDistance < distance ||
          (!nearest && nextDistance === distance)
        ) {
          nearest = point
          distance = nextDistance
        }
      }
      if (!nearest) return []
      const closer = closestTo<Point>(secondary, context[secondary])
      // Break ties within each series before comparing series representatives.
      const candidates = groupPoints(points, nearest, coordinate, closer)
      const primary = candidates.reduce(closer)
      return grouped
        ? [primary, ...candidates.filter((point) => point !== primary)]
        : [primary]
    },
    group<TDatum, TXValue extends ChartValue, TYValue extends ChartValue>(
      points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
      context: ChartFocusGroupContext<TDatum, TXValue, TYValue> & {
        pointer?: { x: number; y: number }
        previous?: readonly ChartPoint<TDatum, TXValue, TYValue>[]
      },
    ) {
      const { point, pointer, previous } = context
      if (!grouped) return [point]
      // A painted hit or explicit choice fixes the primary. Other series can
      // still have several candidates at the same coordinate.
      type Point = typeof point
      const choose = pointer
        ? closestTo<Point>(secondary, pointer[secondary])
        : previous &&
          ((first: Point, next: Point) =>
            previous.some(
              (p) =>
                p.group === next.group &&
                p.key === next.key &&
                p.markId === next.markId,
            )
              ? next
              : first)
      return groupPoints(points, point, coordinate, choose, point)
    },
    navigation<TDatum, TXValue extends ChartValue, TYValue extends ChartValue>(
      points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
    ) {
      const sorted = [...points].sort(
        grouped && axis === 'y'
          ? (left, right) => left.y - right.y || left.x - right.x
          : (left, right) => left.x - right.x || left.y - right.y,
      )
      if (!grouped) return sorted
      const unique = new Map<number, (typeof points)[number]>()
      for (const point of sorted) {
        const key = coordinate(point)
        if (!unique.has(key)) unique.set(key, point)
      }
      return [...unique.values()]
    },
  }
}

interface UniversalChartFocusStrategy {
  resolve: <TDatum, TXValue extends ChartValue, TYValue extends ChartValue>(
    points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
    context: ChartFocusResolveContext,
  ) => readonly ChartPoint<TDatum, TXValue, TYValue>[]
  group: <TDatum, TXValue extends ChartValue, TYValue extends ChartValue>(
    points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
    context: ChartFocusGroupContext<TDatum, TXValue, TYValue>,
  ) => readonly ChartPoint<TDatum, TXValue, TYValue>[]
  navigation: <TDatum, TXValue extends ChartValue, TYValue extends ChartValue>(
    points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
  ) => readonly ChartPoint<TDatum, TXValue, TYValue>[]
}

function closestTo<Point extends ChartPoint>(
  axis: 'x' | 'y',
  position: number,
) {
  return (current: Point, candidate: Point) =>
    Math.abs(candidate[axis] - position) < Math.abs(current[axis] - position)
      ? candidate
      : current
}

function groupPoints<Point extends ChartPoint>(
  points: readonly Point[],
  point: Point,
  coordinate: (point: Point) => number,
  choose?: (current: Point, candidate: Point) => Point,
  fixed?: Point,
) {
  const key = coordinate(point)
  const unique = new Map([[point.group, point]])
  for (const candidate of points) {
    if (coordinate(candidate) !== key) continue
    const group = candidate.group
    const current = unique.get(group)
    if (!current) unique.set(group, candidate)
    else if (choose && current !== fixed)
      unique.set(group, choose(current, candidate))
  }
  const [first = point, ...rest] = unique.values()
  return [first, ...rest.sort((left, right) => left.y - right.y)]
}
