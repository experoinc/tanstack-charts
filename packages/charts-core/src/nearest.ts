import { boundsForNode } from './scene-bounds-internal'
import {
  composeGroupTransform,
  identitySceneTransform,
  transformBounds,
} from './scene-transform-internal'
import type {
  BaseScenePx as base,
  ScenePx as root,
  SceneAffineTransform,
} from './scene-transform-internal'
import type {
  ChartBounds,
  ChartFocusAffinity,
  ChartPoint,
  ChartScene,
  ChartValue,
  SceneInteraction,
  SceneNode,
  ScenePolygon,
} from './types'
import {
  scaledCircleOutsideDistanceSquared,
  squaredDistanceToRectCornerRadii,
} from './rect-radius-internal'

type GeometricSceneNode = Exclude<SceneNode, { kind: 'group' | 'label' }>
type InteractiveSceneNode = GeometricSceneNode & {
  interaction: SceneInteraction
}

interface SceneInteractionTarget {
  node: InteractiveSceneNode
  transform: SceneAffineTransform
  bounds: ChartBounds
  clip?: ChartBounds
}

interface SceneInteractionIndex {
  targets: readonly SceneInteractionTarget[]
  attachedPoints: ReadonlySet<ChartPoint>
}

const sceneInteractionCache = new WeakMap<object, SceneInteractionIndex>()

/** Legacy point-anchor lookup used by explicit point-only indexes. */
export function nearestPoint<
  TDatum,
  TXValue extends ChartValue,
  TYValue extends ChartValue,
>(
  points: readonly ChartPoint<TDatum, TXValue, TYValue>[],
  x: number,
  y: number,
  maxDistance: number,
): ChartPoint<TDatum, TXValue, TYValue> | null {
  let result: ChartPoint<TDatum, TXValue, TYValue> | undefined
  let resultDistance = Infinity
  for (let index = points.length; index--;) {
    const point = points[index]!
    const dx = point.x - x
    const dy = point.y - y
    const distance = dx * dx + dy * dy
    // Reverse traversal with <= preserves the historical first-point tie.
    if (distance <= resultDistance) {
      result = point
      resultDistance = distance
    }
  }
  return result && resultDistance <= Math.max(0, maxDistance) ** 2
    ? result
    : null
}

export function nearestScenePoint<
  TDatum,
  TXValue extends ChartValue,
  TYValue extends ChartValue,
>(
  scene: ChartScene<TDatum, TXValue, TYValue>,
  x: number,
  y: number,
  maxDistance: number,
  points: readonly ChartPoint<TDatum, TXValue, TYValue>[] = scene.points,
): ChartPoint<TDatum, TXValue, TYValue> | null {
  const index = interactionIndex(scene)
  const allowed =
    points === scene.points ? undefined : new Set<ChartPoint>(points)
  if (!index.targets.length && !index.attachedPoints.size) {
    return nearestPoint(points, x, y, maxDistance)
  }

  const contained = findContainingScenePoint(scene, x, y, points)
  if (contained) return contained.point

  let resultPoint: ChartPoint | undefined
  let resultInteraction: SceneInteraction | undefined
  let resultPrimaryDistance = Infinity
  let resultGeometryDistance = Infinity

  for (const target of index.targets) {
    const interaction = target.node.interaction
    if (!hasAllowedInteractionPoint(interaction, allowed)) continue
    const affinity = interaction.affinity ?? 'xy'
    if (affinity === 'geometry') continue
    const axis = affinity === 'x' ? 'x' : affinity === 'y' ? 'y' : undefined
    const primaryDistance = axis
      ? squaredAxisDistance(target.bounds, axis === 'x' ? x : y, axis)
      : distanceToTarget(target, x as root, y as root)
    if (primaryDistance > resultPrimaryDistance) continue
    const geometryDistance = axis
      ? distanceToTarget(target, x as root, y as root)
      : primaryDistance
    if (
      primaryDistance < resultPrimaryDistance ||
      (primaryDistance === resultPrimaryDistance &&
        geometryDistance < resultGeometryDistance)
    ) {
      resultInteraction = interaction
      resultPoint = undefined
      resultPrimaryDistance = primaryDistance
      resultGeometryDistance = geometryDistance
    }
  }

  // Plain semantic points remain a backwards-compatible anchor-only target.
  if (resultPrimaryDistance !== 0) {
    for (const point of points) {
      if (index.attachedPoints.has(point)) continue
      const dx = point.x - x
      const dy = point.y - y
      const distance = dx * dx + dy * dy
      if (distance < resultPrimaryDistance) {
        resultPoint = point
        resultInteraction = undefined
        resultPrimaryDistance = distance
        resultGeometryDistance = distance
      }
    }
  }

  if (resultPrimaryDistance > Math.max(0, maxDistance) ** 2) return null
  const result =
    resultPoint ??
    (resultInteraction
      ? bestInteractionPoint(resultInteraction, x, y, allowed)
      : undefined)
  return (result as ChartPoint<TDatum, TXValue, TYValue> | undefined) ?? null
}

/** Returns the topmost painted interaction target containing a scene point. */
export function findContainingScenePoint<
  TDatum,
  TXValue extends ChartValue,
  TYValue extends ChartValue,
>(
  scene: ChartScene<TDatum, TXValue, TYValue>,
  x: number,
  y: number,
  points: readonly ChartPoint<TDatum, TXValue, TYValue>[] = scene.points,
): Readonly<{
  point: ChartPoint<TDatum, TXValue, TYValue> | null
}> | null {
  const index = interactionIndex(scene)
  const allowed =
    points === scene.points ? undefined : new Set<ChartPoint>(points)
  // Painted containment is authoritative and follows actual reverse paint order.
  for (let targetIndex = index.targets.length; targetIndex--;) {
    const target = index.targets[targetIndex]!
    if (
      containsBounds(target.bounds, x, y) &&
      containsTarget(target, x as root, y as root)
    ) {
      const interaction = target.node.interaction
      const point = bestInteractionPoint(interaction, x, y, allowed)
      const hasSemanticPoint = interaction.point
        ? true
        : interaction.points.length > 0
      if (point || !allowed || !hasSemanticPoint) {
        return {
          point: point as ChartPoint<TDatum, TXValue, TYValue> | null,
        }
      }
    }
  }
  return null
}

function interactionIndex(scene: ChartScene): SceneInteractionIndex {
  const cached = sceneInteractionCache.get(scene)
  if (cached) return cached
  const targets: SceneInteractionTarget[] = []
  const attachedPoints = new Set<ChartPoint>()
  collectTargets(
    scene.nodes,
    identitySceneTransform,
    undefined,
    targets,
    attachedPoints,
  )
  const index = { targets, attachedPoints }
  sceneInteractionCache.set(scene, index)
  return index
}

function collectTargets(
  nodes: readonly SceneNode[],
  transform: SceneAffineTransform,
  clip: ChartBounds | null | undefined,
  targets: SceneInteractionTarget[],
  attachedPoints: Set<ChartPoint>,
): void {
  for (const node of nodes) {
    if (node.kind === 'group') {
      if (node.focus) continue
      const nextTransform = composeGroupTransform(transform, node)
      const { sx, sy } = nextTransform
      const groupClip = node.clip
        ? transformBounds(node.clip, nextTransform)
        : undefined
      const nextClip =
        clip === null ||
        !sx ||
        !sy ||
        !Number.isFinite(sx) ||
        !Number.isFinite(sy)
          ? null
          : intersectBounds(clip, groupClip)
      collectTargets(
        node.children,
        nextTransform,
        nextClip,
        targets,
        attachedPoints,
      )
      continue
    }
    if (node.kind === 'label' || !node.interaction) continue
    if (node.interaction.point) attachedPoints.add(node.interaction.point)
    else {
      for (const point of node.interaction.points) attachedPoints.add(point)
    }
    if (clip === null) continue
    const localBounds = boundsForNode(node)
    if (!localBounds) continue
    const transformed = transformBounds(localBounds, transform)
    const paintedBounds =
      node.kind === 'polyline' || node.kind === 'rule'
        ? expandBounds(transformed, strokeRadius(node))
        : transformed
    const visibleBounds = clip
      ? intersectBounds(paintedBounds, clip)
      : paintedBounds
    if (visibleBounds == null) continue
    targets.push({
      node: node as InteractiveSceneNode,
      transform,
      bounds: visibleBounds,
      clip,
    })
  }
}

function bestInteractionPoint(
  interaction: SceneInteraction,
  x: number,
  y: number,
  allowed?: ReadonlySet<ChartPoint>,
): ChartPoint | null {
  if (interaction.point) {
    return !allowed || allowed.has(interaction.point) ? interaction.point : null
  }
  const affinity = interaction.affinity ?? 'xy'
  let result: ChartPoint | undefined
  let primaryDistance = Infinity
  let secondaryDistance = Infinity
  for (const point of interaction.points) {
    if (allowed && !allowed.has(point)) continue
    const dx = point.x - x
    const dy = point.y - y
    const fullDistance = dx * dx + dy * dy
    const nextPrimary =
      affinity === 'x' ? dx * dx : affinity === 'y' ? dy * dy : fullDistance
    if (
      nextPrimary < primaryDistance ||
      (nextPrimary === primaryDistance && fullDistance < secondaryDistance)
    ) {
      result = point
      primaryDistance = nextPrimary
      secondaryDistance = fullDistance
    }
  }
  return result ?? null
}

function hasAllowedInteractionPoint(
  interaction: SceneInteraction,
  allowed: ReadonlySet<ChartPoint> | undefined,
) {
  if (!allowed) return true
  return interaction.point
    ? allowed.has(interaction.point)
    : interaction.points.some((point) => allowed.has(point))
}

// Map each query to the local coordinate system before checking containment.
function containsTarget(
  target: Readonly<SceneInteractionTarget>,
  x: root,
  y: root,
) {
  const { node, transform } = target
  const { sx, sy, tx, ty } = transform
  const localX = ((x - tx) / sx) as base
  const localY = ((y - ty) / sy) as base
  switch (node.kind) {
    case 'rect':
    case 'dot':
    case 'polyline':
    case 'rule':
      return distanceToTarget(target, x, y) === 0
    case 'area':
      return node.polygons === undefined
        ? containsPolygon(node.points, localX, localY)
        : containsPolygons(node.polygons, localX, localY)
  }
}

function distanceToTarget(
  target: Readonly<SceneInteractionTarget>,
  x: root,
  y: root,
) {
  const { node, transform } = target
  const { sx, sy, tx, ty } = transform
  const localX = ((x - tx) / sx) as base
  const localY = ((y - ty) / sy) as base
  let distance: number
  switch (node.kind) {
    case 'rect': {
      const r = node.radius ?? 0
      distance =
        node.cornerRadii || r
          ? squaredDistanceToRectCornerRadii(
              node.x,
              node.y,
              node.width,
              node.height,
              node.cornerRadii ?? [r, r, r, r],
              localX,
              localY,
              sx,
              sy,
            )
          : squaredDistanceToBounds(transformBounds(node, transform), x, y)
      break
    }
    case 'dot':
      distance = scaledCircleOutsideDistanceSquared(
        localX - node.x,
        localY - node.y,
        Math.max(0, node.radius),
        sx,
        sy,
      )
      break
    case 'area':
      distance =
        node.polygons === undefined
          ? squaredDistanceToPolyline(node.points, localX, localY, true, sx, sy)
          : squaredDistanceToPolygons(node.polygons, localX, localY, sx, sy)
      break
    case 'polyline':
    case 'rule': {
      const raw =
        node.kind === 'polyline'
          ? squaredDistanceToPolyline(
              node.points,
              localX,
              localY,
              false,
              sx,
              sy,
            )
          : squaredDistanceToSegment(
              node.x1,
              node.y1,
              node.x2,
              node.y2,
              localX,
              localY,
              sx,
              sy,
            )
      const amount = Math.max(0, Math.sqrt(raw) - strokeRadius(node))
      distance = amount * amount
      break
    }
  }
  return target.clip
    ? Math.max(distance, squaredDistanceToBounds(target.clip, x, y))
    : distance
}

function containsPolygon(
  points: readonly (readonly [number, number])[],
  x: number,
  y: number,
) {
  let inside = false
  for (
    let index = 0, previous = points.length - 1;
    index < points.length;
    previous = index++
  ) {
    const current = points[index]!
    const prior = points[previous]!
    if (
      current[1] > y !== prior[1] > y &&
      x <
        ((prior[0] - current[0]) * (y - current[1])) / (prior[1] - current[1]) +
          current[0]
    ) {
      inside = !inside
    }
  }
  return inside
}

function containsPolygons(
  polygons: readonly ScenePolygon[],
  x: number,
  y: number,
) {
  return polygons.some(([exterior, ...holes]) => {
    if (!exterior || !containsPolygon(exterior, x, y)) return false
    return !holes.some((hole) => containsPolygon(hole, x, y))
  })
}

function squaredDistanceToPolygons(
  polygons: readonly ScenePolygon[],
  x: number,
  y: number,
  sx: number,
  sy: number,
) {
  let distance = Infinity
  for (const polygon of polygons) {
    for (const ring of polygon) {
      distance = Math.min(
        distance,
        squaredDistanceToPolyline(ring, x, y, true, sx, sy),
      )
    }
  }
  return distance
}

function squaredDistanceToPolyline(
  points: readonly (readonly [number, number])[],
  x: number,
  y: number,
  closed: boolean,
  sx: number,
  sy: number,
) {
  if (!points.length) return Infinity
  if (points.length === 1) {
    const point = points[0]!
    return ((point[0] - x) * sx) ** 2 + ((point[1] - y) * sy) ** 2
  }
  let distance = Infinity
  const segmentCount = closed ? points.length : Math.max(0, points.length - 1)
  for (let index = 0; index < segmentCount; index += 1) {
    const start = points[index]!
    const end = points[(index + 1) % points.length]!
    distance = Math.min(
      distance,
      squaredDistanceToSegment(
        start[0],
        start[1],
        end[0],
        end[1],
        x,
        y,
        sx,
        sy,
      ),
    )
  }
  return distance
}

function squaredDistanceToSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x: number,
  y: number,
  sx = 1,
  sy = 1,
) {
  const dx = (x2 - x1) * sx
  const dy = (y2 - y1) * sy
  const vx = (x - x1) * sx
  const vy = (y - y1) * sy
  const length = dx * dx + dy * dy
  const amount = length
    ? Math.max(0, Math.min(1, (vx * dx + vy * dy) / length))
    : 0
  const rx = vx - amount * dx
  const ry = vy - amount * dy
  return rx * rx + ry * ry
}

function expandBounds(bounds: ChartBounds, amount: number): ChartBounds {
  return {
    x: bounds.x - amount,
    y: bounds.y - amount,
    width: bounds.width + amount * 2,
    height: bounds.height + amount * 2,
  }
}

function intersectBounds(
  left: ChartBounds | undefined,
  right: ChartBounds | undefined,
): ChartBounds | undefined | null {
  if (!left) return right
  if (!right) return left
  const x = Math.max(left.x, right.x)
  const y = Math.max(left.y, right.y)
  const rightEdge = Math.min(left.x + left.width, right.x + right.width)
  const bottomEdge = Math.min(left.y + left.height, right.y + right.height)
  return rightEdge < x || bottomEdge < y
    ? null
    : {
        x,
        y,
        width: rightEdge - x,
        height: bottomEdge - y,
      }
}

function containsBounds(bounds: ChartBounds, x: number, y: number) {
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  )
}

function squaredAxisDistance(
  bounds: ChartBounds,
  value: number,
  axis: 'x' | 'y',
) {
  const start = bounds[axis]
  const size = axis === 'x' ? bounds.width : bounds.height
  const distance =
    value < start
      ? start - value
      : value > start + size
        ? value - start - size
        : 0
  return distance * distance
}

function squaredDistanceToBounds(bounds: ChartBounds, x: number, y: number) {
  return (
    squaredAxisDistance(bounds, x, 'x') + squaredAxisDistance(bounds, y, 'y')
  )
}

function strokeRadius(node: GeometricSceneNode) {
  return Math.max(0, node.style?.strokeWidth ?? 1) / 2
}
