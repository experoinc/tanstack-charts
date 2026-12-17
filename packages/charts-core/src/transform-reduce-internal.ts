import type { TransformGroupSpec, TransformOrderOptions } from './transform'
import {
  assertLineageName,
  isFiniteNumber,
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
  for (const collision of Object.keys(outputs))
    if (reserved.includes(collision)) {
      throw new TypeError(
        `${transform}: output name "${collision}" is reserved`,
      )
    }
}

export function reducePreparedOutputs<TDatum, TOutputs>(
  data: readonly TDatum[],
  indexes: readonly number[],
  group: Readonly<Record<string, unknown>>,
  outputs: PreparedTransformOutputs<TDatum>,
): TransformOutputRow<TOutputs> {
  return Object.fromEntries(
    outputs.map(([name, reduce, column]) => {
      const context = reductionContext(data, indexes, group, column)
      const { values } = context
      if (typeof reduce === 'function') return [name, reduce(context)]
      if (reduce === 'count') return [name, context.data.length]
      if (reduce === 'min' || reduce === 'max')
        return [name, values.length ? Math[reduce](...values) : NaN]
      const sum = values.reduce((a, b) => a + b, 0)
      return [name, reduce === 'mean' ? sum / values.length : sum]
    }),
  ) as TransformOutputRow<TOutputs>
}

function reductionContext<TDatum>(
  data: readonly TDatum[],
  indexes: readonly number[],
  group: Readonly<Record<string, unknown>>,
  column: Values,
) {
  return {
    values: indexes.map((i) => column[i]).filter(isFiniteNumber),
    data: indexes.filter((i) => i in data).map((i) => data[i]!),
    indexes,
    group,
  }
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
    row: (index: number, start: number, end: number) => TDatum,
  ) => TResult[],
) {
  for (const name of Object.keys(options.outputs))
    assertLineageName(name, transform)
  const outputs = prepareOutputs(data, options.outputs)
  const snapshot = [...data]
  return materializeGroups(data, options.by).flatMap(({ group, indexes }) => {
    const order = orderedIndexes(data, indexes, options.orderBy, options.order)
    // Both bounds advance monotonically within each group.
    const reducers = outputs.map(([name, reduce, column]) => {
      const valueAt = (position: number) => column[order[position]!]
      if (typeof reduce === 'function')
        return (start: number, end: number) => [
          name,
          reduce(
            reductionContext(snapshot, order.slice(start, end), group, column),
          ),
        ]
      if (reduce === 'count')
        return (start: number, end: number) => [name, end - start]
      let right = 0
      if (reduce === 'min' || reduce === 'max') {
        const best = Math[reduce]
        const queue: number[] = []
        let head = 0
        return (start: number, end: number) => {
          while (right < end) {
            const value = valueAt(right)
            if (isFiniteNumber(value)) {
              while (
                queue.length > head &&
                Object.is(best(value, valueAt(queue.at(-1)!)!), value)
              )
                queue.pop()
              queue.push(right)
            }
            right++
          }
          while (queue[head]! < start) head++
          return [name, valueAt(queue[head]!) ?? NaN]
        }
      }
      // Reordering floating-point additions can change even a finite result.
      // Bound every intermediate integer sum, including the departing prefix.
      const limit = Number.MAX_SAFE_INTEGER / order.length
      const incremental =
        transform === 'cumulative' ||
        order.every((index) => {
          const value = column[index]
          return (
            !isFiniteNumber(value) ||
            (Number.isInteger(value) && Math.abs(value) <= limit)
          )
        })
      let left = 0
      let sum = 0
      let count = 0
      return (start: number, end: number) => {
        if (!incremental) {
          sum = count = 0
          left = right = start
        }
        while (left < start) {
          const value = valueAt(left++)
          if (isFiniteNumber(value)) {
            sum -= value
            count--
          }
        }
        while (right < end) {
          const value = valueAt(right++)
          if (isFiniteNumber(value)) {
            sum += value
            count++
          }
        }
        return [name, reduce === 'mean' ? sum / count : sum]
      }
    })
    return collect(order, (index, start, end) => {
      let indexes: number[] | undefined
      let source: TDatum[] | undefined
      return {
        ...snapshot[index]!,
        get source() {
          return (source ??= order.slice(start, end).map((i) => snapshot[i]!))
        },
        get sourceIndexes() {
          return (indexes ??= order.slice(start, end))
        },
        ...Object.fromEntries(reducers.map((reduce) => reduce(start, end))),
      }
    })
  })
}
