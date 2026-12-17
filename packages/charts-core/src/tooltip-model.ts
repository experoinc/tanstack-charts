import { formatDefaultNumber } from './format-internal'
import type {
  ChartFocusState,
  ChartPoint,
  ChartScene,
  ChartTooltipChannelItem,
  ChartTooltipContent,
  ChartTooltipContentContext,
  ChartTooltipItem,
  ChartTooltipOptions,
  ChartTooltipPosition,
  ChartValue,
} from './types'

export { resolveChartTooltipPlacement } from './tooltip-placement'
export type { TooltipBounds, TooltipSize } from './tooltip-placement'

/** Orders focused points for host tooltip presentation. */
export function orderChartTooltipPoints<
  TDatum,
  TXValue extends ChartValue,
  TYValue extends ChartValue,
>(
  points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
  scene: ChartScene<TDatum, TXValue, TYValue>,
  sort: ChartTooltipOptions<TDatum, TXValue, TYValue>['sort'],
) {
  if (sort === 'focus') return [...points]
  if (typeof sort === 'function') return [...points].sort(sort)
  if (sort !== 'color-domain') {
    const axis = sharedTooltipAxis(points)
    return [...points].sort((left, right) =>
      axis === 'y'
        ? left.x - right.x || left.y - right.y
        : left.y - right.y || left.x - right.x,
    )
  }
  return [...points].sort(
    (left, right) =>
      colorOrder(scene, left.group) - colorOrder(scene, right.group),
  )
}

/** Resolves authored formatting and the built-in structured tooltip model. */
export function createChartTooltipContent<
  TDatum,
  TXValue extends ChartValue,
  TYValue extends ChartValue,
>(
  points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
  scene: ChartScene<TDatum, TXValue, TYValue>,
  pinned = false,
  options?: ChartTooltipOptions<TDatum, TXValue, TYValue>,
  primaryPoint?: ChartPoint<TDatum, TXValue, TYValue>,
): ChartTooltipContent | string {
  const point = points[0]
  if (!point) return { rows: [] }
  const context = {
    ...createTooltipContentContext(scene, pinned, options),
    primaryPoint,
  }
  const content = options?.content?.(points, context)
  if (content !== undefined) return content
  const formatted =
    options?.formatGroup?.(points, context) ??
    options?.format?.(primaryPoint ?? point, context)
  if (formatted !== undefined) return formatted
  return defaultTooltipContent(points, scene, options, context)
}

/** Resolves a scene-space anchor identically for every tooltip host. */
export function resolveChartTooltipAnchor<
  TDatum,
  TXValue extends ChartValue,
  TYValue extends ChartValue,
>(
  point: ChartPoint<TDatum, TXValue, TYValue>,
  points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
  scene: ChartScene<TDatum, TXValue, TYValue>,
  pointer: ChartTooltipPosition | null,
  options?: ChartTooltipOptions<TDatum, TXValue, TYValue>,
  focus: ChartFocusState<TDatum, TXValue, TYValue> = {
    primary: point,
    group: points,
    source: 'programmatic',
    pinned: false,
  },
): ChartTooltipPosition {
  const fallback = { x: point.x, y: point.y }
  const anchor = options?.anchor ?? 'point'
  if (anchor === 'point') return fallback
  if (anchor === 'pointer') return pointer ?? fallback
  if (anchor === 'group-center' || typeof anchor === 'object') {
    return {
      x: resolveTooltipCoordinate(
        'x',
        anchor === 'group-center' ? anchor : anchor.x,
        point,
        points,
        scene,
        pointer,
      ),
      y: resolveTooltipCoordinate(
        'y',
        anchor === 'group-center' ? anchor : anchor.y,
        point,
        points,
        scene,
        pointer,
      ),
    }
  }
  const resolved = anchor(points, {
    focus,
    pointer,
    plot: scene.chart,
    surface: { width: scene.width, height: scene.height },
    scales: scene.scales,
  })
  return resolved && Number.isFinite(resolved.x) && Number.isFinite(resolved.y)
    ? resolved
    : fallback
}

export function formatChartTooltipValue(
  value: ChartValue,
  options?: { readonly locale?: string; readonly invalidDateText?: string },
) {
  return value instanceof Date
    ? Number.isNaN(+value)
      ? (options?.invalidDateText ?? 'Invalid Date')
      : value.toISOString().replace('T00:00:00.000Z', '')
    : typeof value === 'number'
      ? formatDefaultNumber(value, options?.locale)
      : String(value)
}

function formatTooltipKeyValue(
  label: string,
  value: string,
  format?: ChartTooltipOptions['formatKeyValue'],
) {
  return format ? format({ label, value }) : `${label}: ${value}`
}

export function formatChartTooltipAccessibilityLabel(
  content: ChartTooltipContent | string,
  formatKeyValue?: ChartTooltipOptions['formatKeyValue'],
): string {
  return typeof content === 'string'
    ? content
    : [
        content.title,
        ...content.rows.map((row) =>
          formatTooltipKeyValue(row.label, row.value, formatKeyValue),
        ),
      ]
        .filter(Boolean)
        .join('\n')
}

function createTooltipContentContext(
  scene: ChartScene,
  pinned: boolean,
  options?: ChartTooltipOptions<any, any, any>,
): ChartTooltipContentContext {
  const x = findTooltipChannelItem(options?.items, 'x')
  const y = findTooltipChannelItem(options?.items, 'y')
  const formatOptions = {
    locale: scene.locale,
    invalidDateText: options?.invalidDateText,
  }
  const format = (value: ChartValue) =>
    formatChartTooltipValue(value, formatOptions)
  return {
    pinned,
    xLabel: x?.label ?? findSceneLabel(scene, 'x-label') ?? 'x',
    yLabel: y?.label ?? findSceneLabel(scene, 'y-label') ?? 'y',
    formatX: format,
    formatY: format,
  }
}

function sharedTooltipAxis(points: readonly ChartPoint[]) {
  const first = points[0]
  if (!first) return
  if (
    points.every((point) => sameChartTooltipValue(point.xValue, first.xValue))
  )
    return 'x'
  if (
    points.every((point) => sameChartTooltipValue(point.yValue, first.yValue))
  )
    return 'y'
}

function defaultTooltipContent(
  points: readonly ChartPoint[],
  scene: ChartScene,
  options: ChartTooltipOptions<any, any, any> | undefined,
  context: ChartTooltipContentContext,
): ChartTooltipContent {
  const point = points[0]
  if (!point) return { rows: [] }
  const x = findTooltipChannelItem(options?.items, 'x')
  const y = findTooltipChannelItem(options?.items, 'y')
  const group = findTooltipChannelItem(options?.items, 'group')
  if (points.length > 1) {
    const axis = sharedTooltipAxis(points)
    const axisItem = axis === 'x' ? x : y
    let title: string | undefined
    if (axis) {
      const label = axisItem?.label ?? findSceneLabel(scene, `${axis}-label`)
      const value = formatPointAxis(point, axis, axisItem, context, options)
      title = label
        ? formatTooltipKeyValue(label, value, options?.formatKeyValue)
        : value
    }
    return {
      ...(axis ? { title } : {}),
      rows: points.map((candidate) => {
        const value = (channel: 'x' | 'y') =>
          formatPointAxis(
            candidate,
            channel,
            channel === 'x' ? x : y,
            context,
            options,
          )
        const pair = () => {
          const x = value('x')
          const y = value('y')
          return options?.formatPair
            ? options.formatPair({ x, y })
            : `${x} · ${y}`
        }
        return {
          label: formatTooltipGroup(candidate, group, context),
          value: axis ? value(axis === 'x' ? 'y' : 'x') : pair(),
          color: candidate.color,
          active: candidate === context.primaryPoint,
        }
      }),
    }
  }

  const items = options?.items ?? ['x', 'y']
  const showGroup = point.group != null && !items.some(isTooltipGroupItem)
  return {
    title: showGroup ? formatTooltipGroup(point, group, context) : undefined,
    color: showGroup ? point.color : undefined,
    rows: tooltipItemRows(point, items, context, options),
  }
}

function tooltipItemRows(
  point: ChartPoint,
  items: readonly ChartTooltipItem<any, any, any>[],
  context: ChartTooltipContentContext,
  options?: ChartTooltipOptions<any, any, any>,
) {
  const defaultGroupLabel = options?.groupLabel ?? 'Group'
  return items.flatMap((item) => {
    if (typeof item === 'string') item = { channel: item }
    if ('channel' in item) {
      const text = item.text?.(point, context)
      if (item.text && text == null) return []
      if (item.channel === 'group') {
        return [
          {
            label: item.label ?? defaultGroupLabel,
            value: text ?? point.groupLabel,
            color: point.color,
          },
        ]
      }
      return [
        {
          label:
            item.label ??
            (item.channel === 'x' ? context.xLabel : context.yLabel),
          value:
            text ??
            formatPointAxis(point, item.channel, undefined, context, options),
        },
      ]
    }
    if ('field' in item) {
      const value = (point.datum as Record<string, ChartValue | null>)[
        item.field
      ]
      if (value == null) return []
      const text = item.text?.(point, context)
      if (item.text && text == null) return []
      return [
        {
          label: item.label ?? item.field,
          value: text ?? context.formatY(value),
        },
      ]
    }
    const value = item.text(point, context)
    return value == null ? [] : [{ label: item.label ?? item.id, value }]
  })
}

function findTooltipChannelItem(
  items: readonly ChartTooltipItem<any, any, any>[] | undefined,
  channel: 'x' | 'y' | 'group',
): ChartTooltipChannelItem<any, any, any> | undefined {
  const item = items?.find(
    (candidate) => tooltipItemChannel(candidate) === channel,
  )
  return typeof item === 'object' && 'channel' in item
    ? (item as ChartTooltipChannelItem<any, any, any>)
    : undefined
}

function tooltipItemChannel(item: ChartTooltipItem<any, any, any>) {
  return typeof item === 'string'
    ? item
    : 'channel' in item
      ? item.channel
      : undefined
}

function isTooltipGroupItem(item: ChartTooltipItem<any, any, any>) {
  return tooltipItemChannel(item) === 'group'
}

function formatTooltipGroup(
  point: ChartPoint,
  item: ChartTooltipChannelItem<any, any, any> | undefined,
  context: ChartTooltipContentContext,
) {
  return item?.text?.(point, context) ?? point.groupLabel
}

function formatPointAxis(
  point: ChartPoint,
  axis: 'x' | 'y',
  item: ChartTooltipChannelItem<any, any, any> | undefined,
  context: ChartTooltipContentContext,
  options?: ChartTooltipOptions<any, any, any>,
) {
  const itemText = item?.text?.(point, context)
  if (itemText != null) return itemText
  const format = axis === 'x' ? context.formatX : context.formatY
  const start = point[`${axis}1Value`]
  const end = point[`${axis}2Value`]
  const interval = point[`${axis}Interval`]
  if (
    interval === 'difference' &&
    typeof start === 'number' &&
    typeof end === 'number'
  ) {
    return format(end - start)
  }
  if (
    interval === 'range' &&
    start !== undefined &&
    end !== undefined &&
    !sameChartTooltipValue(start, end)
  ) {
    const startText = format(start)
    const endText = format(end)
    return options?.formatRange
      ? options.formatRange({ start: startText, end: endText })
      : `${startText}–${endText}`
  }
  return format(point[`${axis}Value`])
}

function findSceneLabel(scene: ChartScene, key: string) {
  const axes = scene.nodes.find(
    (node) => node.kind === 'group' && node.key === 'axes',
  )
  if (axes?.kind !== 'group') return undefined
  const label = axes.children.find((node) => node.key === key)
  return label?.kind === 'label' ? label.text : undefined
}

function resolveTooltipCoordinate(
  axis: 'x' | 'y',
  source: string,
  point: ChartPoint,
  points: readonly ChartPoint[],
  scene: ChartScene,
  pointer: ChartTooltipPosition | null,
) {
  const fallback = point[axis]
  if (source === 'point') return fallback
  if (source === 'pointer') return pointer?.[axis] ?? fallback
  if (source === 'value') {
    const value = point[`${axis}Value`]
    const scale = scene.scales[axis]
    const position = (scale?.viewport?.map ?? scale?.map)?.(value)
    return position !== undefined && Number.isFinite(position)
      ? position
      : fallback
  }
  if (source === 'group-center') {
    let minimum = point[axis]
    let maximum = minimum
    for (const candidate of points) {
      const position = candidate[axis]
      minimum = Math.min(minimum, position)
      maximum = Math.max(maximum, position)
    }
    return (minimum + maximum) / 2
  }
  const plot = scene.chart
  if (axis === 'x') {
    if (source === 'plot-left') return plot.x
    if (source === 'plot-center') return plot.x + plot.width / 2
    if (source === 'plot-right') return plot.x + plot.width
  } else {
    if (source === 'plot-top') return plot.y
    if (source === 'plot-center') return plot.y + plot.height / 2
    if (source === 'plot-bottom') return plot.y + plot.height
  }
  return fallback
}

function colorOrder(scene: ChartScene, group: ChartPoint['group']) {
  const index = group == null ? -1 : scene.colors.domain.indexOf(group)
  return index < 0 ? Number.MAX_SAFE_INTEGER : index
}

function sameChartTooltipValue(left: ChartValue, right: ChartValue) {
  return left instanceof Date && right instanceof Date
    ? left.getTime() === right.getTime()
    : Object.is(left, right)
}
