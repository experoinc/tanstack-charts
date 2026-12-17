import type {
  ClientPx,
  ScenePx,
  PixelPoint,
} from './coordinate-spaces-internal'
import {
  resolveChartTooltipPlacement,
  type TooltipBounds,
} from './tooltip-placement'
import type { ChartTooltipPlacement } from './types'

export {
  resolveChartTooltipPlacement,
  type TooltipBounds,
  type TooltipSize,
} from './tooltip-placement'

export function placeTooltip<T extends ClientPx | ScenePx>(
  tooltip: HTMLElement,
  anchorX: T,
  anchorY: NoInfer<T>,
  boundary: TooltipBounds<NoInfer<T>>,
  placement:
    | 'auto'
    | ChartTooltipPlacement
    | readonly ChartTooltipPlacement[]
    | undefined,
  offset: number | undefined,
) {
  const width = tooltip.offsetWidth
  const height = tooltip.offsetHeight
  const resolved = resolveChartTooltipPlacement(
    { x: anchorX, y: anchorY },
    { width, height },
    boundary,
    placement,
    offset,
  )
  tooltip.style.left = `${resolved.left}px`
  tooltip.style.top = `${resolved.top}px`
  tooltip.dataset.placement = resolved.placement
}

export function sceneToClient(
  element: Element,
  width: number,
  height: number,
  position: PixelPoint<ScenePx>,
): PixelPoint<ClientPx> | null {
  if ('getScreenCTM' in element && typeof element.getScreenCTM === 'function') {
    const matrix = (element as SVGSVGElement).getScreenCTM()
    if (matrix) {
      const determinant = matrix.a * matrix.d - matrix.b * matrix.c
      if (!Number.isFinite(determinant) || determinant === 0) return null
      const x = (matrix.a * position.x +
        matrix.c * position.y +
        matrix.e) as ClientPx
      const y = (matrix.b * position.x +
        matrix.d * position.y +
        matrix.f) as ClientPx
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null
      return { x, y }
    }
  }
  const bounds = element.getBoundingClientRect()
  if (!bounds.width || !bounds.height || !width || !height) return null
  return {
    x: (bounds.left + (position.x / width) * bounds.width) as ClientPx,
    y: (bounds.top + (position.y / height) * bounds.height) as ClientPx,
  }
}

export function viewportBounds(document: Document): TooltipBounds<ClientPx> {
  const view = document.defaultView
  const visualViewport = view?.visualViewport
  const left = visualViewport?.offsetLeft ?? 0
  const top = visualViewport?.offsetTop ?? 0
  const width =
    visualViewport?.width ||
    document.documentElement.clientWidth ||
    view?.innerWidth ||
    0
  const height =
    visualViewport?.height ||
    document.documentElement.clientHeight ||
    view?.innerHeight ||
    0
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
  } as TooltipBounds<ClientPx>
}

export function pointInBounds(
  point: PixelPoint<ClientPx>,
  bounds: TooltipBounds<ClientPx>,
) {
  return (
    point.x >= bounds.left &&
    point.x <= bounds.right &&
    point.y >= bounds.top &&
    point.y <= bounds.bottom
  )
}
