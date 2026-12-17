import type {
  ChartControl,
  ChartDefinition,
  ChartSpecXValue,
  ChartSpecYValue,
  ChartMark,
  ChartMarkScaleX,
  ChartMarkScaleY,
  ChartValue,
  InferableColorScaleLike,
  InferableScaleLike,
  StoredChartSpec,
  WidenChartValue as PrimitiveChartValue,
} from './types'

export type ZeroBaselineScaleMark<
  TBaseline,
  TScaleId extends string | undefined,
  TFallback extends 'x' | 'y',
> = [0 extends 1 & TBaseline ? undefined : TBaseline] extends [undefined]
  ? {
      readonly __zeroBaselineScale: 0 extends 1 & TScaleId
        ? TFallback
        : TScaleId extends string
          ? TScaleId
          : TFallback
    }
  : unknown

type AnyChartMarks = readonly ChartMark<any, any, any, any, any, any, any>[]

type LeafMark<M> = M extends { readonly __decorativeMark: infer Source }
  ? LeafMark<Source>
  : M extends {
        readonly __compositeMarks: infer Children extends AnyChartMarks
      }
    ? LeafMark<Children[number]>
    : M

type NamedValue<M, Id extends string> =
  M extends ChartMark<any, any, any, infer X, infer Y, infer XId, infer YId>
    ? | (string extends XId ? never : Id extends XId ? X : never)
      | (string extends YId ? never : Id extends YId ? Y : never)
    : never

// An unspecialized band factory defaults to strings. Explicit specializations
// such as scaleBand<number> already carry their intended domain.
type BandFactory<D extends ChartValue> = () => InferableScaleLike<D> & {
  bandwidth: () => number
}
type FactoryFor<V> = V extends ChartValue
  ? () => InferableScaleLike<PrimitiveChartValue<V>>
  : never

type ValidScaleFactoryReturn<F, V> = [V] extends [never]
  ? F extends () => InferableScaleLike<any>
    ? 'valid'
    : 'invalid'
  : ChartValue extends V
    ? F extends () => InferableScaleLike<any>
      ? 'valid'
      : 'invalid'
    : F extends BandFactory<number> & BandFactory<string>
      ? string extends V
        ? 'valid'
        : 'invalid'
      : F extends FactoryFor<V>
        ? 'valid'
        : 'invalid'

type LogarithmicScaleLike = {
  readonly base: () => number
}

type IsLogarithmicScaleInput<TScale> = TScale extends LogarithmicScaleLike
  ? true
  : TScale extends () => LogarithmicScaleLike
    ? true
    : false

type MarkZeroBaselineScale<M> = M extends {
  readonly __zeroBaselineScale: infer Id
}
  ? Id
  : never

type ValidScaleInput<TScale, TValue> = TScale extends {
  readonly copy: (...args: any[]) => any
}
  ? 'valid'
  : TScale extends {
        readonly id: string
        readonly resolve: (...args: any[]) => any
      }
    ? 'valid'
    : TScale extends (...args: any[]) => any
      ? ValidScaleFactoryReturn<TScale, TValue>
      : 'valid'

type ValidScaleEntry<
  TEntry,
  TValue,
  TZeroBaseline extends boolean = false,
> = TEntry extends { scale: infer TScale }
  ? TZeroBaseline extends true
    ? IsLogarithmicScaleInput<TScale> extends true
      ? 'baseline'
      : ValidScaleInput<TScale, TValue>
    : ValidScaleInput<TScale, TValue>
  : 'valid'

type ScaleChannelValue<
  TMarks extends AnyChartMarks,
  TId extends string,
> = TId extends 'x'
  ? ChartMarkScaleX<TMarks[number]>
  : TId extends 'y'
    ? ChartMarkScaleY<TMarks[number]>
    : NamedValue<LeafMark<TMarks[number]>, TId>

type ScaleRequiresZeroBaseline<
  TMarks extends AnyChartMarks,
  TId extends string,
> = TId extends MarkZeroBaselineScale<LeafMark<TMarks[number]>> ? true : false

type ScaleCheck<Id extends string, Result> = 'baseline' extends Result
  ? {
      readonly scale: {
        readonly [K in `Log scale ${Id} requires an explicit baseline`]: never
      }
    }
  : 'invalid' extends Result
    ? {
        readonly scale: {
          readonly [K in `Incompatible scale factory for ${Id}`]: never
        }
      }
    : unknown

type CheckedScales<TMarks extends AnyChartMarks, TScales> = {
  readonly [K in keyof TScales]: K extends string
    ? ScaleCheck<
        K,
        ValidScaleEntry<
          TScales[K],
          ScaleChannelValue<TMarks, K>,
          ScaleRequiresZeroBaseline<TMarks, K>
        >
      >
    : unknown
}

type ColorCheck<TSpec> = TSpec extends { color: { scale: infer S } }
  ? S extends { copy: Function } | (() => InferableColorScaleLike<any, any>)
    ? unknown
    : S extends Function
      ? {
          readonly color: {
            readonly scale: { readonly 'Expected a color scale factory': never }
          }
        }
      : unknown
  : unknown

type CompatibleAxis<C, V> = [C] extends [never]
  ? true
  : [V] extends [never]
    ? true
    : ChartValue extends C
      ? true
      : ChartValue extends V
        ? true
        : [PrimitiveChartValue<C>] extends [PrimitiveChartValue<V>]
          ? true
          : false

type ControlCheck<C, X, Y> =
  C extends ChartControl<infer CX, infer CY>
    ? CompatibleAxis<CX, X> extends true
      ? CompatibleAxis<CY, Y> extends true
        ? unknown
        : { readonly 'Incompatible y control': never }
      : { readonly 'Incompatible x control': never }
    : unknown

type CheckedControls<TOptions, X, Y> = TOptions extends {
  readonly controls: infer C extends readonly unknown[]
}
  ? { readonly controls: { readonly [K in keyof C]: ControlCheck<C[K], X, Y> } }
  : unknown

export type ChartGrammar<
  TMarks extends AnyChartMarks,
  TSpec extends StoredChartSpec,
> = {
  readonly scales: CheckedScales<TMarks, TSpec['scales']>
} & ColorCheck<TSpec> &
  CheckedControls<
    TSpec,
    ChartMarkScaleX<TMarks[number]>,
    ChartMarkScaleY<TMarks[number]>
  >

export type StaticSpec<
  S extends StoredChartSpec,
  M extends AnyChartMarks,
> = S & { marks: M } & ChartGrammar<NoInfer<M>, NoInfer<S>>

export type ControlInput<O, Source> = O &
  (Source extends AnyChartMarks
    ? CheckedControls<
        NoInfer<O>,
        ChartMarkScaleX<Source[number]>,
        ChartMarkScaleY<Source[number]>
      >
    : Source extends StoredChartSpec
      ? CheckedControls<
          NoInfer<O>,
          ChartSpecXValue<Source>,
          ChartSpecYValue<Source>
        >
      : Source extends ChartDefinition<any, infer X, infer Y>
        ? CheckedControls<NoInfer<O>, X, Y>
        : unknown)
