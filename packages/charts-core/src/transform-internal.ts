import type {
  TransformGroupRow,
  TransformGroupSpec,
  TransformKey,
  TransformOrder,
  TransformValue,
} from './transform'
import type { ChartValue } from './types'

export function toArray<TDatum>(source: Iterable<TDatum>): readonly TDatum[] {
  return Array.isArray(source) ? source : Array.from(source)
}

export function transformValues<TDatum, TValue>(
  data: readonly TDatum[],
  value: TransformValue<TDatum, TValue>,
): TValue[] {
  if (typeof value === 'function') {
    return data.map((datum, index) => value(datum, { index, data }))
  }
  return data.map((datum) =>
    datum != null && typeof datum === 'object'
      ? (datum as Record<string, TValue>)[value]
      : undefined,
  ) as TValue[]
}

export function transformKey(value: TransformKey | undefined): string {
  if (Array.isArray(value)) {
    return JSON.stringify(value.map(transformKey))
  }
  if (value instanceof Date) return `date:${value.getTime()}`
  return `${typeof value}:${value}`
}

export function groupedIndexes<TKey extends TransformKey>(
  keys: readonly TKey[],
): { key: TKey; indexes: number[] }[] {
  const groups = new Map<string, { key: TKey; indexes: number[] }>()
  keys.forEach((key, index) => {
    const identity = transformKey(key)
    const group = groups.get(identity)
    if (group) group.indexes.push(index)
    else groups.set(identity, { key, indexes: [index] })
  })
  return [...groups.values()]
}

export function materializeGroups<
  TDatum,
  const TBy extends TransformGroupSpec<TDatum> | undefined,
>(
  data: readonly TDatum[],
  by: TBy,
): {
  group: TransformGroupRow<TDatum, TBy>
  indexes: number[]
}[] {
  if (by === undefined) {
    return [
      {
        group: {} as TransformGroupRow<TDatum, TBy>,
        indexes: data.map((_, index) => index),
      },
    ]
  }
  const entries =
    typeof by === 'string'
      ? [[by, by as TransformValue<TDatum, TransformKey>] as const]
      : (Object.entries(by) as [string, TransformValue<TDatum, TransformKey>][])
  const values = entries.map(
    ([name, value]) => [name, transformValues(data, value)] as const,
  )
  const groups = new Map<
    string,
    { group: Record<string, TransformKey>; indexes: number[] }
  >()
  data.forEach((_, index) => {
    const group = Object.fromEntries(
      values.map(([name, fieldValues]) => [name, fieldValues[index]]),
    ) as Record<string, TransformKey>
    const identity = transformKey(Object.values(group))
    const existing = groups.get(identity)
    if (existing) existing.indexes.push(index)
    else groups.set(identity, { group, indexes: [index] })
  })
  return [...groups.values()] as {
    group: TransformGroupRow<TDatum, TBy>
    indexes: number[]
  }[]
}

export function orderedIndexes<TDatum>(
  data: readonly TDatum[],
  indexes: readonly number[],
  orderBy: TransformValue<TDatum, ChartValue> | undefined,
  order?: TransformOrder,
): number[] {
  if (orderBy === undefined) return [...indexes]
  const values = transformValues(data, orderBy)
  const direction = order === 'descending' ? -1 : 1
  return [...indexes].sort((left, right) => {
    // Relational comparison converts Dates to timestamps. Stable sort keeps ties in input order.
    const a = values[left]!
    const b = values[right]!
    return a < b ? -direction : a > b ? direction : 0
  })
}

export function isFiniteNumber(value: unknown): value is number {
  return Number.isFinite(value)
}

export function isChartValue(value: unknown): value is ChartValue {
  return (
    typeof value === 'string' ||
    isFiniteNumber(value) ||
    (value instanceof Date && Number.isFinite(value.getTime()))
  )
}

export function assertLineageName(name: string, transform: string) {
  if (name === 'source' || name === 'sourceIndexes')
    throw new TypeError(`${transform}: output name "${name}" is reserved`)
}
