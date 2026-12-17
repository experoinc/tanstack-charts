import { columnarMark } from './columnar-internal'
import type { ChartMarkRenderer, ChartCurve, SceneStyle } from './types'
export { isNumericChunkValid } from './columnar-internal'

export type NumericTypedArray =
  | Float64Array
  | Float32Array
  | Int32Array
  | Uint32Array
  | Int16Array
  | Uint16Array
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
export type NumericColumnSortOrder = 'asc' | 'desc'
export interface NumericColumnRange {
  readonly start?: number
  readonly end?: number
}
export interface NumericColumnOptions {
  /** Order of finite, valid entries. */
  readonly sorted?: NumericColumnSortOrder
  readonly extent?: readonly [number, number]
}
export interface NumericChunk {
  readonly values: NumericTypedArray | readonly number[]
  /** First visited element in values. */
  readonly valueOffset: number
  readonly length: number
  /** First visited index in the full column. */
  readonly start: number
  readonly nullBitmap?: Uint8Array | null
  /** First visited validity bit, least significant bit first. */
  readonly bitmapOffset: number
  /** Backing chunk count. Only zero guarantees validity. */
  readonly nullCount?: number
}
export type NumericChunkVisitor = (chunk: NumericChunk) => void | boolean
export interface NumericColumn extends NumericColumnOptions {
  readonly length: number
  /** Visit contiguous slices synchronously in logical order. Return false to stop. */
  visit(visitor: NumericChunkVisitor, range?: NumericColumnRange): void
}
export interface ArrowNumericChunkLike extends Pick<
  NumericChunk,
  'values' | 'length' | 'nullBitmap' | 'nullCount'
> {
  /** Arrow JS slices values already. This offset applies only to validity bits. */
  readonly offset: number
}
export interface ArrowNumericVectorLike {
  readonly length: number
  readonly data: readonly ArrowNumericChunkLike[]
  readonly nullCount?: number
}
export interface ColumnarDatum {
  readonly index: number
  readonly x: number
  readonly y: number
  readonly y0?: number
}

function index(n: number) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(
      'Expected a non-negative integer column index or length',
    )
  return n
}
function hints(options?: NumericColumnOptions) {
  const { extent, sorted } = options ?? {}
  if (
    extent &&
    (!Number.isFinite(extent[0]) ||
      !Number.isFinite(extent[1]) ||
      extent[0] > extent[1])
  )
    throw new RangeError('Expected a finite, ordered extent')
  return { extent, sorted }
}

export function numericBuffer(
  values: NumericChunk['values'],
  options?: NumericColumnOptions,
): NumericColumn {
  const length = values.length
  return {
    length,
    ...hints(options),
    visit(visitor, range) {
      const start = index(range?.start ?? 0)
      const end = Math.min(length, index(range?.end ?? length))
      if (start < end)
        visitor({
          values,
          start,
          length: end - start,
          valueOffset: start,
          bitmapOffset: 0,
          nullCount: 0,
        })
    },
  }
}

export function arrowNumericColumn(
  vector: ArrowNumericVectorLike,
  options?: NumericColumnOptions,
): NumericColumn {
  const { data, length } = vector
  index(length)
  const starts = new Float64Array(data.length)
  const allValid = vector.nullCount === 0
  let total = 0
  data.forEach((chunk, i) => {
    starts[i] = total
    total += index(chunk.length)
    index(chunk.offset)
    if (chunk.values.length < chunk.length)
      throw new RangeError('Arrow values shorter than chunk length')
    if (
      !allValid &&
      chunk.nullCount !== 0 &&
      chunk.nullBitmap &&
      chunk.nullBitmap.byteLength * 8 < chunk.offset + chunk.length
    )
      throw new RangeError('Arrow validity bitmap too short')
  })
  if (total !== length)
    throw new RangeError('Arrow chunk lengths must sum to vector length')
  return {
    length,
    ...hints(options),
    visit(visitor, range) {
      const start = index(range?.start ?? 0)
      const end = Math.min(length, index(range?.end ?? length))
      if (start >= end) return
      let lo = 0,
        hi = data.length
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2)
        if (starts[mid]! <= start) lo = mid + 1
        else hi = mid
      }
      for (let i = lo - 1; i < data.length && starts[i]! < end; i++) {
        const chunk = data[i]!
        const base = starts[i]!
        const local = Math.max(0, start - base)
        const size = Math.min(chunk.length, end - base) - local
        if (size <= 0) continue
        const nullCount = allValid ? 0 : chunk.nullCount
        if (
          visitor({
            values: chunk.values,
            start: base + local,
            length: size,
            valueOffset: local,
            bitmapOffset: chunk.offset + local,
            nullCount,
            nullBitmap:
              nullCount === 0 ? undefined : (chunk.nullBitmap ?? undefined),
          }) === false
        )
          break
      }
    },
  }
}

interface BaseOptions<X extends string, Y extends string> {
  id?: string
  x?: NumericColumn
  y: NumericColumn
  interactive?: boolean
  xScale?: X
  yScale?: Y
  renderer?: ChartMarkRenderer
  stroke?: string
  strokeWidth?: number
}
interface Filled {
  fill?: string
  fillOpacity?: number
}
export interface ColumnarLineYOptions<
  X extends string = 'x',
  Y extends string = 'y',
> extends BaseOptions<X, Y> {
  strokeOpacity?: number
  strokeDasharray?: string
  lineCap?: SceneStyle['lineCap']
  lineJoin?: SceneStyle['lineJoin']
  curve?: ChartCurve
}
export interface ColumnarAreaYOptions<
  X extends string = 'x',
  Y extends string = 'y',
>
  extends BaseOptions<X, Y>, Filled {
  y0?: number | NumericColumn
  curve?: ChartCurve
}
export interface ColumnarDotOptions<
  X extends string = 'x',
  Y extends string = 'y',
>
  extends BaseOptions<X, Y>, Filled {
  r?: number | NumericColumn
}
export function columnarLineY<X extends string = 'x', Y extends string = 'y'>(
  options: ColumnarLineYOptions<X, Y>,
) {
  return columnarMark({ kind: 'line', ...options })
}
export function columnarAreaY<X extends string = 'x', Y extends string = 'y'>(
  options: ColumnarAreaYOptions<X, Y>,
) {
  return columnarMark({ kind: 'area', ...options })
}
export function columnarDot<X extends string = 'x', Y extends string = 'y'>(
  options: ColumnarDotOptions<X, Y>,
) {
  return columnarMark({ kind: 'dot', ...options })
}
