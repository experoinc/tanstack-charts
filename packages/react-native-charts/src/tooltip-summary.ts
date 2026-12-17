import type {
  ChartPoint,
  ChartScene,
  ChartTooltipOptions,
  ChartValue,
} from '@tanstack/charts/types'
import {
  createChartTooltipContent,
  formatChartTooltipAccessibilityLabel,
  orderChartTooltipPoints,
} from '@tanstack/charts/tooltip/model'

export function resolveTooltipSummary<
  D,
  X extends ChartValue,
  Y extends ChartValue,
>(
  group: readonly ChartPoint<D, X, Y>[],
  scene: ChartScene<D, X, Y>,
  pinned: boolean,
  options?: ChartTooltipOptions<D, X, Y>,
) {
  const points = orderChartTooltipPoints(group, scene, options?.sort)
  const content = createChartTooltipContent(
    points,
    scene,
    pinned,
    options,
    group[0],
  )
  return {
    points,
    content,
    accessibilityLabel: formatChartTooltipAccessibilityLabel(
      content,
      options?.formatKeyValue,
    ),
  }
}
