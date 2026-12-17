import type { ChartHostOptions } from './dom-types'
import type {
  ChartRuntime,
  ChartScene,
  ChartValue,
  StaticChartDefinition,
} from './types'

export interface ChartAdapterLayoutOptions {
  width?: number
  height?: number
  initialWidth?: number
  aspectRatio?: number
}

export interface ChartAdapterLayout {
  aspectRatio?: number
  initialWidth: number
  initialHeight: number
}

export interface ChartAdapter<
  TOptions,
  TDatum = unknown,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
> {
  prerender: () => string
  mount: (container: HTMLElement) => void
  update: (options: TOptions) => void
  getScene: () => ChartScene<TDatum, TXValue, TYValue> | undefined
  destroy: () => void
}

export function resolveChartAdapterLayout(
  options: ChartAdapterLayoutOptions,
): ChartAdapterLayout {
  const initialWidth = options.width ?? options.initialWidth ?? 640
  const aspectRatio =
    typeof options.aspectRatio === 'number' &&
    Number.isFinite(options.aspectRatio) &&
    options.aspectRatio > 0
      ? options.aspectRatio
      : undefined

  return {
    aspectRatio,
    initialWidth,
    initialHeight:
      options.height ??
      (aspectRatio === undefined ? 320 : initialWidth / aspectRatio),
  }
}

export function resolveChartHostTabIndex(
  definition: Pick<StaticChartDefinition, 'cursor' | 'focus' | 'keyboard'>,
  tabIndex = 0,
): number {
  return definition.keyboard === false ||
    definition.focus === false ||
    definition.cursor?.mode === 'free'
    ? -1
    : tabIndex
}

export function prerenderScene<D, X extends ChartValue, Y extends ChartValue>(
  runtime: ChartRuntime<D, X, Y>,
  options: ChartHostOptions<D, X, Y>,
) {
  const layout = resolveChartAdapterLayout(options)
  const locale = options.locale?.trim()
  return runtime.render(
    options.definition,
    {
      width: layout.initialWidth,
      height: layout.initialHeight,
    },
    {
      measureText: options.measureText,
      ...(locale ? { typography: { locale } } : {}),
    },
  )
}

export function chartSurfaceOptions<
  D,
  X extends ChartValue,
  Y extends ChartValue,
>(options: ChartHostOptions<D, X, Y>) {
  return {
    ariaLabel: options.ariaLabel,
    ariaDescription: options.ariaDescription,
    ariaRoleDescription: options.ariaRoleDescription,
    className: options.className,
    tabIndex: resolveChartHostTabIndex(options.definition, options.tabIndex),
    idPrefix: options.idPrefix,
  }
}
