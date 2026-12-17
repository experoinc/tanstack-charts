import { resolveRectCornerRadii } from './renderer-rect'
import type { RectCornerRadii } from './types'

export { rectCornerRadiiPath, resolveRectCornerRadii } from './renderer-rect'

export function containsRectCornerRadii(
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadii: RectCornerRadii,
  pointX: number,
  pointY: number,
): boolean {
  return (
    squaredDistanceToRectCornerRadii(
      x,
      y,
      width,
      height,
      cornerRadii,
      pointX,
      pointY,
    ) === 0
  )
}

export function squaredDistanceToRectCornerRadii(
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadii: RectCornerRadii,
  pointX: number,
  pointY: number,
  sx = 1,
  sy = 1,
): number {
  const bounds = rectBounds(x, y, width, height)
  const left = bounds.x - pointX
  const top = bounds.y - pointY
  const right = -left - bounds.width
  const bottom = -top - bounds.height
  const [tl, tr, br, bl] = resolveRectCornerRadii(
    cornerRadii,
    bounds.width,
    bounds.height,
  )
  // In a corner quadrant the nearest point lies on that quarter ellipse.
  // Else the nearest point on the bounding box is on a straight edge.
  if (left > -tl && top > -tl)
    return scaledCircleOutsideDistanceSquared(left + tl, top + tl, tl, sx, sy)
  if (right > -tr && top > -tr)
    return scaledCircleOutsideDistanceSquared(right + tr, top + tr, tr, sx, sy)
  if (right > -br && bottom > -br)
    return scaledCircleOutsideDistanceSquared(
      right + br,
      bottom + br,
      br,
      sx,
      sy,
    )
  if (left > -bl && bottom > -bl)
    return scaledCircleOutsideDistanceSquared(
      left + bl,
      bottom + bl,
      bl,
      sx,
      sy,
    )
  return (
    (Math.max(0, left, right) * sx) ** 2 + (Math.max(0, top, bottom) * sy) ** 2
  )
}

export function scaledCircleOutsideDistanceSquared(
  dx: number,
  dy: number,
  radius: number,
  sx: number,
  sy: number,
) {
  const distance = Math.hypot(dx, dy)
  if (distance <= radius) return 0
  if (Math.abs(sx) === Math.abs(sy)) return ((distance - radius) * sx) ** 2
  const a = radius * Math.abs(sx)
  const b = radius * Math.abs(sy)
  const x = Math.abs(dx * sx)
  const y = Math.abs(dy * sy)
  if (!radius || !x || !y)
    return Math.max(0, x - a) ** 2 + Math.max(0, y - b) ** 2

  // The closest point has coordinates (a²x/(a²+t), b²y/(b²+t)).
  // Its normalized squared radius decreases monotonically to one.
  const aa = a * a,
    bb = b * b
  let lo = 0,
    hi = Math.hypot(a * x, b * y)
  for (let i = 0; i < 48; i++) {
    const t = (lo + hi) / 2
    if (((a * x) / (aa + t)) ** 2 + ((b * y) / (bb + t)) ** 2 > 1) lo = t
    else hi = t
  }
  return ((x * hi) / (aa + hi)) ** 2 + ((y * hi) / (bb + hi)) ** 2
}

function rectBounds(x: number, y: number, width: number, height: number) {
  const right = x + width
  const bottom = y + height
  return {
    x: Math.min(x, right),
    y: Math.min(y, bottom),
    width: Math.abs(width),
    height: Math.abs(height),
  }
}
