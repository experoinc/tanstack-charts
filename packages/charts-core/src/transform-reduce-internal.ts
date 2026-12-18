import type { TransformGroupSpec, TransformOrderOptions } from './transform'
import {
  materializeGroups,
  orderedIndexes,
  transformValues,
} from './transform-internal'
import type {
  TransformOutputRow,
  TransformOutputSpec,
  TransformOutputValue,
  TransformOutputs,
} from './transform-reduce'

export type ContextualTransformOutputs<TDatum, TOutputs> = {
  [TKey in keyof TOutputs]: TransformOutputSpec<
    TDatum,
    TransformOutputValue<TOutputs[TKey]>
  >
}

type Values = readonly (number | null | undefined)[]
type PreparedTransformOutputs<TDatum> = readonly [
  string,
  TransformOutputSpec<TDatum>['reduce'],
  Values,
][]

export function prepareOutputs<TDatum>(
  data: readonly TDatum[],
  outputs: TransformOutputs<TDatum>,
): PreparedTransformOutputs<TDatum> {
  return Object.entries(outputs).map(([name, { reduce, value }]) => [
    name,
    reduce,
    value === undefined ? [] : transformValues(data, value),
  ])
}

export function assertTransformOutputNames(
  outputs: Readonly<Record<string, unknown>>,
  reserved: readonly string[],
  transform: string,
): void {
  const collision = Object.keys(outputs).find((name) => reserved.includes(name))
  if (collision) {
    throw new TypeError(`${transform}: output name "${collision}" is reserved`)
  }
}

export function isFiniteNumber(value: unknown): value is number {
  return Number.isFinite(value)
}

type Accumulator = [value: number, count: number, next: number]

export function reducePreparedOutputs<TDatum, TOutputs>(
  data: readonly TDatum[],
  indexes: readonly number[],
  group: Readonly<Record<string, unknown>>,
  outputs: PreparedTransformOutputs<TDatum>,
  states: Accumulator[] = [],
  end = indexes.length,
): TransformOutputRow<TOutputs> {
  return Object.fromEntries(
    outputs.map(([name, reduce, column], k) => {
      if (typeof reduce === 'function') {
        const selected = indexes.slice(0, end)
        return [
          name,
          reduce({
            values: selected.map((i) => column[i]).filter(isFiniteNumber),
            data: selected.map((i) => data[i]!),
            indexes: selected,
            group,
          }),
        ]
      }
      if (reduce === 'count') return [name, end]
      let [result, count, i] = states[k] ?? [0, 0, 0]
      for (; i < end; i++) {
        const value = column[indexes[i]!]
        if (!isFiniteNumber(value)) continue
        if (reduce === 'sum' || reduce === 'mean') result += value
        else result = count ? Math[reduce](result, value) : value
        count++
      }
      states[k] = [result, count, end]
      if (!count && reduce !== 'sum') result = NaN
      return [name, reduce === 'mean' ? result / count : result]
    }),
  ) as TransformOutputRow<TOutputs>
}

export function orderedTransform<TDatum extends object, TResult>(
  data: readonly TDatum[],
  options: TransformOrderOptions<TDatum> & {
    by?: TransformGroupSpec<TDatum>
    outputs: TransformOutputs<TDatum>
  },
  transform: 'cumulative' | 'rollingWindow',
  collect: (
    order: number[],
    row: (indexes: number[], end?: number) => Record<string, unknown>,
  ) => TResult[],
) {
  assertTransformOutputNames(
    options.outputs,
    ['source', 'sourceIndexes'],
    transform,
  )
  const outputs = prepareOutputs(data, options.outputs)
  return materializeGroups(data, options.by).flatMap(({ group, indexes }) => {
    const order = orderedIndexes(data, indexes, options.orderBy, options.order)
    const running: Accumulator[] | undefined =
      transform === 'cumulative' ? [] : undefined
    return collect(order, (indices, end) =>
      reducePreparedOutputs(data, indices, group, outputs, running, end),
    )
  })
}
