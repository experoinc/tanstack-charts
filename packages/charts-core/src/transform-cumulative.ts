import type {
  TransformGroupSpec,
  TransformLineage,
  TransformOrderOptions,
} from './transform'
import type { TransformOutputRow, TransformOutputs } from './transform-reduce'
import { toArray } from './transform-internal'
import { orderedTransform } from './transform-reduce-internal'

export interface CumulativeOptions<
  TDatum,
> extends TransformOrderOptions<TDatum> {
  by?: TransformGroupSpec<TDatum>
  outputs: TransformOutputs<TDatum>
}

export type CumulativeDatum<TDatum, TOutputs> = Omit<
  TDatum,
  keyof TOutputs | keyof TransformLineage<TDatum>
> &
  TransformLineage<TDatum> &
  TransformOutputRow<TOutputs>

export function cumulative<
  TDatum extends object,
  const TBy extends TransformGroupSpec<TDatum> | undefined = undefined,
  const TOutputs extends TransformOutputs<TDatum> = TransformOutputs<TDatum>,
>(
  source: Iterable<TDatum>,
  options: CumulativeOptions<TDatum> & {
    by?: TBy
    outputs: TOutputs
  },
): CumulativeDatum<TDatum, TOutputs>[] {
  const data = toArray(source)
  return orderedTransform(data, options, 'cumulative', (ordered, row) => {
    let prefix: Prefix<TDatum> | undefined
    return ordered.map((index, position) => {
      prefix = [data[index]!, index, prefix]
      return cumulativeRow(
        prefix,
        row(ordered, position + 1),
      ) as CumulativeDatum<TDatum, TOutputs>
    })
  })
}

type Prefix<T> = [datum: T, index: number, previous?: Prefix<T>]

// Keep only the prefix reachable from this row, never the group or input array.
function cumulativeRow<T>(prefix: Prefix<T>, outputs: Record<string, unknown>) {
  function history<K extends 0 | 1>(key: K) {
    const values = []
    for (let node: Prefix<T> | undefined = prefix; node; node = node[2])
      values.push(node[key])
    return values.reverse()
  }
  let source: T[] | undefined
  let indexes: number[] | undefined
  return {
    ...prefix[0],
    get source() {
      return (source ??= history(0))
    },
    get sourceIndexes() {
      return (indexes ??= history(1))
    },
    ...outputs,
  }
}
