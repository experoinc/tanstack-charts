import { validRadius, radiusScale } from './rect-radius-scale-internal'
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
    rectDistance(x, y, width, height, cornerRadii, pointX, pointY, true) === 0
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
): number {
  return rectDistance(x, y, width, height, cornerRadii, pointX, pointY, false)
}

function rectDistance(
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadii: RectCornerRadii,
  pointX: number,
  pointY: number,
  containment: boolean,
): number {
  const left = Math.min(x, x + width),
    top = Math.min(y, y + height)
  const w = Math.abs(width),
    h = Math.abs(height)
  const right = left + w,
    bottom = top + h
  if (
    containment &&
    !(pointX >= left && pointX <= right && pointY >= top && pointY <= bottom)
  )
    return Infinity
  const tl = validRadius(cornerRadii[0]),
    tr = validRadius(cornerRadii[1]),
    br = validRadius(cornerRadii[2]),
    bl = validRadius(cornerRadii[3])
  const scale = radiusScale(w, h, tl, tr, br, bl)
  const topLeft = tl * scale,
    topRight = tr * scale,
    bottomLeft = bl * scale,
    bottomRight = br * scale
  // Outside a corner's tangent lines the nearest boundary is its quarter circle.
  if (pointX < left + topLeft && pointY < top + topLeft)
    return cornerDistance(
      pointX - (left + topLeft),
      pointY - (top + topLeft),
      topLeft,
      containment,
    )
  if (pointX > right - topRight && pointY < top + topRight)
    return cornerDistance(
      pointX - (right - topRight),
      pointY - (top + topRight),
      topRight,
      containment,
    )
  if (pointX > right - bottomRight && pointY > bottom - bottomRight)
    return cornerDistance(
      pointX - (right - bottomRight),
      pointY - (bottom - bottomRight),
      bottomRight,
      containment,
    )
  if (pointX < left + bottomLeft && pointY > bottom - bottomLeft)
    return cornerDistance(
      pointX - (left + bottomLeft),
      pointY - (bottom - bottomLeft),
      bottomLeft,
      containment,
    )
  return (
    Math.max(left - pointX, 0, pointX - right) ** 2 +
    Math.max(top - pointY, 0, pointY - bottom) ** 2
  )
}
function cornerDistance(
  dx: number,
  dy: number,
  radius: number,
  containment: boolean,
) {
  if (dx * dx + dy * dy <= radius * radius) return 0
  return containment ? Infinity : (Math.hypot(dx, dy) - radius) ** 2
}
