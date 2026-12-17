import type {
  TransformGroupSpec,
  TransformLineage,
  TransformValue,
} from './transform'
import {
  assertLineageName,
  isFiniteNumber,
  materializeGroups,
  toArray,
  transformValues,
} from './transform-internal'

export type NormalizeBasis = 'sum' | 'max' | 'extent' | 'first' | 'last'

export interface NormalizeContext<TDatum> {
  values: readonly number[]
  data: readonly TDatum[]
  indexes: readonly number[]
  group: Readonly<Record<string, unknown>>
}

export interface NormalizeOptions<
  TDatum,
  TValue extends TransformValue<TDatum, number | null | undefined> =
    TransformValue<TDatum, number | null | undefined>,
  TBy extends TransformGroupSpec<TDatum> | undefined =
    TransformGroupSpec<TDatum> | undefined,
  TAs extends string = string,
> {
  value: TValue
  by?: TBy
  as?: TAs
  basis?: NormalizeBasis | ((context: NormalizeContext<TDatum>) => number)
}

export type NormalizeDatum<TDatum, TAs extends string> = Omit<
  TDatum,
  TAs | keyof TransformLineage<TDatum>
> &
  TransformLineage<TDatum> & { readonly [TKey in TAs]: number }

export function normalize<
  TDatum extends object,
  const TValue extends TransformValue<TDatum, number | null | undefined>,
  const TBy extends TransformGroupSpec<TDatum> | undefined = undefined,
  const TAs extends string = 'normalized',
>(
  source: Iterable<TDatum>,
  options: NormalizeOptions<TDatum, TValue, TBy, TAs>,
): NormalizeDatum<TDatum, TAs>[] {
  const data = toArray(source)
  const rawValues = transformValues(data, options.value)
  const outputName = options.as ?? 'normalized'
  assertLineageName(outputName, 'normalize')
  const output: NormalizeDatum<TDatum, TAs>[] = []
  for (const { group, indexes } of materializeGroups(data, options.by)) {
    const validIndexes = indexes.filter((index) =>
      isFiniteNumber(rawValues[index]),
    )
    const values = validIndexes.map((index) => rawValues[index] as number)

    const basis = options.basis ?? 'sum'
    const minimum =
      basis === 'extent' && values.length ? Math.min(...values) : 0
    const denominator =
      typeof basis === 'function'
        ? basis({
            values,
            data: validIndexes.map((index) => data[index]!),
            indexes: validIndexes,
            group,
          })
        : basis === 'extent'
          ? Math.max(...values) - minimum
          : basis === 'sum'
            ? values.reduce((sum, value) => sum + value, 0)
            : basis === 'max'
              ? Math.max(...values.map(Math.abs))
              : (values.at(basis === 'first' ? 0 : -1) ?? 0)
    for (const index of validIndexes) {
      const rawValue = rawValues[index] as number
      const normalized =
        denominator === 0 ? 0 : (rawValue - minimum) / denominator
      output.push({
        ...(data[index] as TDatum),
        [outputName]: normalized,
        source: [data[index] as TDatum],
        sourceIndexes: [index],
      } as NormalizeDatum<TDatum, TAs>)
    }
  }
  return output
}
