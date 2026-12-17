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
    return ordered.map(
      (index, position) =>
        row(index, 0, position + 1) as CumulativeDatum<TDatum, TOutputs>,
    )
  })
}
