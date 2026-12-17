import type {
  TransformGroupSpec,
  TransformLineage,
  TransformOrder,
  TransformValue,
} from './transform'
import {
  assertLineageName,
  isFiniteNumber,
  materializeGroups,
  toArray,
  transformValues,
} from './transform-internal'

export type RankTies = 'competition' | 'dense' | 'ordinal'

export interface RankOptions<TDatum> {
  value: TransformValue<TDatum, number | null | undefined>
  by?: TransformGroupSpec<TDatum>
  order?: TransformOrder
  ties?: RankTies
  as?: string
}

export type RankDatum<TDatum, TAs extends string> = Omit<
  TDatum,
  TAs | keyof TransformLineage<TDatum>
> &
  TransformLineage<TDatum> & { readonly [TKey in TAs]: number }

export function rank<
  TDatum extends object,
  const TBy extends TransformGroupSpec<TDatum> | undefined = undefined,
  const TAs extends string = 'rank',
>(
  source: Iterable<TDatum>,
  options: RankOptions<TDatum> & { by?: TBy; as?: TAs },
): RankDatum<TDatum, TAs>[] {
  const data = toArray(source)
  const values = transformValues(data, options.value)
  const outputName = options.as ?? 'rank'
  assertLineageName(outputName, 'rank')
  const ranks: number[] = []
  for (const { indexes } of materializeGroups(data, options.by)) {
    const direction = options.order === 'ascending' ? 1 : -1
    const sorted = indexes
      .filter((index) => isFiniteNumber(values[index]))
      .sort((left, right) => (values[left]! - values[right]!) * direction)
    let dense = 0
    let competition = 0
    let previous: number | undefined
    sorted.forEach((index, position) => {
      const value = values[index]!
      if (value !== previous) {
        dense++
        competition = position + 1
        previous = value
      }
      ranks[index] =
        options.ties === 'ordinal'
          ? position + 1
          : options.ties === 'dense'
            ? dense
            : competition
    })
  }
  return data.flatMap((datum, index) => {
    const value = ranks[index]
    return value === undefined
      ? []
      : [
          {
            ...datum,
            [outputName]: value,
            source: [datum],
            sourceIndexes: [index],
          } as RankDatum<TDatum, TAs>,
        ]
  })
}
