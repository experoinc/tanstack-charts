import type { ChartBounds, SceneGroup } from './types'

import type {
  SceneAffineTransform,
  ScenePx as logical,
} from './scene-affine-types-internal'
export type * from './scene-affine-types-internal'

export const identitySceneTransform: SceneAffineTransform = {
  sx: 1,
  sy: 1,
  tx: 0 as logical,
  ty: 0 as logical,
}

// Mirrored groups can have negative scale factors. Only viewport lifts require positive zoom.
export function composeGroupTransform(
  parent: SceneAffineTransform,
  group: Readonly<
    Pick<SceneGroup, 'scaleX' | 'scaleY' | 'translateX' | 'translateY'>
  >,
): SceneAffineTransform {
  return {
    sx: parent.sx * (group.scaleX ?? 1),
    sy: parent.sy * (group.scaleY ?? 1),
    tx: (parent.tx + (group.translateX ?? 0) * parent.sx) as logical,
    ty: (parent.ty + (group.translateY ?? 0) * parent.sy) as logical,
  }
}

export function transformBounds(
  bounds: Readonly<ChartBounds>,
  transform: SceneAffineTransform,
): Readonly<ChartBounds & { x: logical; y: logical }> {
  const x1 = bounds.x * transform.sx + transform.tx
  const x2 = (bounds.x + bounds.width) * transform.sx + transform.tx
  const y1 = bounds.y * transform.sy + transform.ty
  const y2 = (bounds.y + bounds.height) * transform.sy + transform.ty
  return {
    x: Math.min(x1, x2) as logical,
    y: Math.min(y1, y2) as logical,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}
