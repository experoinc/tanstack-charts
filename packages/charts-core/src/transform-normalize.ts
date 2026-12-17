import type {
  TransformGroupSpec,
  TransformLineage,
  TransformValue,
} from './transform'
import {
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
  if (outputName === 'source' || outputName === 'sourceIndexes') {
    throw new TypeError(`normalize: output name "${outputName}" is reserved`)
  }
  const output: NormalizeDatum<TDatum, TAs>[] = []
  for (const { group, indexes } of materializeGroups(data, options.by)) {
    const validIndexes = indexes.filter((index) =>
      isFiniteNumber(rawValues[index]),
    )
    const values = validIndexes.map((index) => rawValues[index] as number)
    const basis = options.basis ?? 'sum'
    let minimum = 0
    let denominator: number
    if (typeof basis === 'function') {
      const groupData = validIndexes.map((index) => data[index] as TDatum)
      denominator = basis({
        values,
        data: groupData,
        indexes: validIndexes,
        group,
      })
    } else if (basis === 'extent') {
      minimum = Infinity
      let maximum = -Infinity
      for (const value of values) {
        minimum = Math.min(minimum, value)
        maximum = Math.max(maximum, value)
      }
      denominator = maximum - minimum
    } else if (basis === 'max') {
      denominator = values.reduce(
        (max, value) => Math.max(max, Math.abs(value)),
        0,
      )
    } else if (basis === 'sum') {
      denominator = values.reduce((sum, value) => sum + value, 0)
    } else {
      denominator = values.at(basis === 'first' ? 0 : -1) ?? 0
    }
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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
