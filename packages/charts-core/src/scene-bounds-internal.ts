import type { ChartBounds, SceneNode, ScenePolygon } from './types'
export function boundsForNode(
  node: Exclude<SceneNode, { kind: 'group' | 'label' }>,
): ChartBounds | null {
  switch (node.kind) {
    case 'rect':
      return normalizeRect(node)
    case 'dot': {
      const radius = Math.max(0, node.radius)
      return {
        x: node.x - radius,
        y: node.y - radius,
        width: radius * 2,
        height: radius * 2,
      }
    }
    case 'area':
      return node.polygons === undefined
        ? boundsFromPoints(node.points)
        : boundsFromPolygons(node.polygons)
    case 'polyline':
      return boundsFromPoints(node.points)
    case 'rule':
      return {
        x: Math.min(node.x1, node.x2),
        y: Math.min(node.y1, node.y2),
        width: Math.abs(node.x2 - node.x1),
        height: Math.abs(node.y2 - node.y1),
      }
  }
}

function boundsFromPoints(
  points: readonly (readonly [number, number])[],
): ChartBounds | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of points) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue
    minX = Math.min(minX, point[0])
    minY = Math.min(minY, point[1])
    maxX = Math.max(maxX, point[0])
    maxY = Math.max(maxY, point[1])
  }
  return Number.isFinite(minX)
    ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    : null
}

function boundsFromPolygons(
  polygons: readonly ScenePolygon[],
): ChartBounds | null {
  return boundsFromPoints(polygons.flatMap((polygon) => polygon.flat()))
}

export function normalizeRect(rect: ChartBounds): ChartBounds {
  return {
    x: Math.min(rect.x, rect.x + rect.width),
    y: Math.min(rect.y, rect.y + rect.height),
    width: Math.abs(rect.width),
    height: Math.abs(rect.height),
  }
}
