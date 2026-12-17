import { createMark } from './mark'
import type {
  ColumnarAreaYOptions,
  ColumnarDotOptions,
  ColumnarLineYOptions,
  ColumnarDatum,
  NumericColumn,
  NumericChunk,
  NumericColumnRange,
} from './columnar'
import type { ChartPoint, SceneNode, MarkRenderContext } from './types'

export function isNumericChunkValid(chunk: NumericChunk, localIndex: number) {
  if (chunk.nullCount === 0 || !chunk.nullBitmap) return true
  const bit = chunk.bitmapOffset + localIndex
  return (chunk.nullBitmap[bit >>> 3]! & (1 << (bit & 7))) !== 0
}

function read(chunk: NumericChunk, i: number) {
  return isNumericChunkValid(chunk, i)
    ? chunk.values[chunk.valueOffset + i]!
    : NaN
}

function extent(
  column: NumericColumn,
  baseline?: NumericColumn | number,
): readonly number[] {
  if (column.extent && baseline === undefined) return column.extent
  let min = Infinity,
    max = -Infinity
  function add(value: number) {
    if (Number.isFinite(value)) {
      if (value < min) min = value
      if (value > max) max = value
    }
  }
  function scan(source: NumericColumn) {
    if (source.extent) {
      add(source.extent[0])
      add(source.extent[1])
    } else
      source.visit((chunk) => {
        for (let i = 0; i < chunk.length; i++) add(read(chunk, i))
      })
  }
  scan(column)
  if (typeof baseline === 'number') add(baseline)
  else if (baseline) scan(baseline)
  return min <= max ? [min, max] : []
}

// Search only finite observations. A gap can move the search boundary,
// but only an observed qualifying value can replace the answer.
export function sortedBound(
  column: NumericColumn,
  { target, upper }: { target: number; upper: boolean },
) {
  let lo = 0,
    hi = column.length,
    best = hi
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    let found = false
    column.visit(
      (chunk) => {
        for (let i = 0; i < chunk.length; i++) {
          const value = read(chunk, i)
          if (!Number.isFinite(value)) continue
          found = true
          if (
            value === target
              ? !upper
              : column.sorted === 'desc'
                ? value < target
                : value > target
          ) {
            best = chunk.start + i
            hi = mid
          } else lo = chunk.start + i + 1
          return false
        }
      },
      { start: mid, end: hi },
    )
    if (!found) hi = mid
  }
  return best
}

export function sortedWindow(
  column: NumericColumn,
  [min, max]: readonly [number, number],
) {
  const desc = column.sorted === 'desc'
  const first = sortedBound(column, { target: desc ? max : min, upper: false })
  const after = sortedBound(column, { target: desc ? min : max, upper: true })
  let start = first
  // Grow backwards geometrically so a long gap needs few chunk lookups.
  for (let end = first, width = 1; end > 0 && start === first; width *= 2) {
    const from = Math.max(0, end - width)
    column.visit(
      (chunk) => {
        for (let i = chunk.length - 1; i >= 0; i--) {
          if (Number.isFinite(read(chunk, i))) {
            start = chunk.start + i
            break
          }
        }
      },
      { start: from, end },
    )
    end = from
  }
  return { start, end: Math.min(column.length, after + 1) }
}

function windowFor(
  column: NumericColumn | undefined,
  {
    scales,
    chart,
    name,
  }: Pick<MarkRenderContext, 'scales' | 'chart'> & { name: string },
) {
  const scale = scales[name]!
  if (!column?.sorted || !scale.viewport || !scale.invert) return
  const left = chart.x - scale.viewport.translate
  const a = Number(scale.invert(left)),
    b = Number(scale.invert(left + chart.width))
  if (Number.isFinite(a) && Number.isFinite(b))
    return sortedWindow(column, [Math.min(a, b), Math.max(a, b)])
}

function cursor(column: NumericColumn, range?: NumericColumnRange) {
  const chunks: NumericChunk[] = []
  column.visit((chunk) => {
    if (chunk.length) chunks.push(chunk)
  }, range)
  let pos = 0
  return (index: number) => {
    let chunk = chunks[pos]!
    if (index >= chunk.start + chunk.length) chunk = chunks[++pos]!
    return read(chunk, index - chunk.start)
  }
}

type Options<X extends string, Y extends string> =
  | ({ kind: 'line' } & ColumnarLineYOptions<X, Y>)
  | ({ kind: 'area' } & ColumnarAreaYOptions<X, Y>)
  | ({ kind: 'dot' } & ColumnarDotOptions<X, Y>)

export function columnarMark<X extends string, Y extends string>(
  options: Options<X, Y>,
) {
  const { x, y, kind, xScale = 'x', yScale = 'y', interactive = true } = options
  const extra =
    options.kind === 'area'
      ? (options.y0 ?? 0)
      : options.kind === 'dot'
        ? (options.r ?? 3.5)
        : undefined
  if (x && x.length !== y.length)
    throw new RangeError('x and y columns must have equal lengths')
  if (typeof extra === 'object' && extra.length !== y.length)
    throw new RangeError(
      `${kind === 'area' ? 'y0' : 'r'} and y columns must have equal lengths`,
    )
  return createMark<ColumnarDatum, number, number, X, Y>(
    ({ markIndex }) => {
      const id =
        options.id ?? `${kind === 'area' ? 'area-y' : kind}-${markIndex}`
      return {
        id,
        channels: {
          x: {
            scale: xScale,
            values: x ? extent(x) : y.length ? [0, y.length - 1] : [],
          },
          y: {
            scale: yScale,
            values: extent(y, kind === 'area' ? extra : undefined),
            includeZero: kind === 'area' && extra === 0,
          },
        },
        render: ({ scales, chart, color }) => {
          const range = windowFor(x, { scales, chart, name: xScale })
          const getX = x ? cursor(x, range) : undefined
          const getY = cursor(y, range)
          const getExtra =
            typeof extra === 'object' ? cursor(extra, range) : undefined
          const constant = typeof extra === 'number' ? extra : 0
          const paint =
            (options.kind === 'line' ? options.stroke : options.fill) ??
            color(null)
          const children: SceneNode[] = []
          let top: [number, number][] = []
          let bottom: [number, number][] = []
          let points: ChartPoint<ColumnarDatum>[] = []
          function flush() {
            if (!top.length || options.kind === 'dot') return
            const key = `${id}:segment:${children.length}`
            const interaction = interactive
              ? { points, affinity: 'x' as const }
              : undefined
            if (options.kind === 'line') {
              children.push({
                kind: 'polyline',
                key,
                points: top,
                path: options.curve?.line(top),
                interaction,
                style: {
                  fill: 'none',
                  stroke: paint,
                  strokeWidth: options.strokeWidth ?? 2.25,
                  strokeOpacity: options.strokeOpacity,
                  strokeDasharray: options.strokeDasharray,
                  lineCap: options.lineCap ?? 'round',
                  lineJoin: options.lineJoin ?? 'round',
                },
              })
            } else {
              const path = options.curve?.area(top, bottom)
              children.push({
                kind: 'area',
                key,
                points: top.concat(bottom.reverse()),
                path,
                interaction,
                style: {
                  fill: paint,
                  fillOpacity: options.fillOpacity ?? 0.2,
                  stroke: options.stroke,
                  strokeWidth: options.strokeWidth,
                },
              })
              bottom = []
            }
            top = []
            if (interactive) points = []
          }
          const sx = scales[xScale]!,
            sy = scales[yScale]!
          const end = range?.end ?? y.length
          for (let index = range?.start ?? 0; index < end; index++) {
            const xv = getX ? getX(index) : index
            const yv = getY(index)
            const z = getExtra ? getExtra(index) : constant
            if (
              !Number.isFinite(xv) ||
              !Number.isFinite(yv) ||
              !Number.isFinite(z) ||
              (kind === 'dot' && z < 0)
            ) {
              flush()
              continue
            }
            const px = sx.map(xv),
              py = sy.map(yv),
              base = kind === 'area' ? sy.map(z) : 0
            if (
              !Number.isFinite(px) ||
              !Number.isFinite(py) ||
              !Number.isFinite(base)
            ) {
              flush()
              continue
            }
            let point: ChartPoint<ColumnarDatum> | undefined
            if (interactive) {
              point = {
                key: `${id}:${index}`,
                markId: id,
                group: null,
                groupLabel: id,
                datum:
                  kind === 'area'
                    ? { index, x: xv, y: yv, y0: z }
                    : { index, x: xv, y: yv },
                datumIndex: index,
                xValue: xv,
                yValue: yv,
                x: px,
                y: py,
                color: paint,
              }
              if (kind === 'area') {
                point.y1Value = z
                point.y2Value = yv
                point.yInterval = 'difference'
              }
            }
            if (options.kind === 'dot') {
              children.push({
                kind: 'dot',
                key: point?.key ?? `${id}:${index}`,
                x: px,
                y: py,
                radius: z,
                interaction: point ? { point } : undefined,
                style: {
                  fill: paint,
                  fillOpacity: options.fillOpacity,
                  stroke: options.stroke,
                  strokeWidth: options.strokeWidth,
                },
              })
            } else {
              top.push([px, py])
              if (kind === 'area') bottom.push([px, base])
              if (point) points.push(point)
            }
          }
          flush()
          return {
            nodes: [
              {
                kind: 'group',
                key: id,
                className: `ts-chart__${kind}`,
                ariaHidden: true,
                children,
              },
            ],
          }
        },
      }
    },
    undefined,
    options.renderer,
  )
}
