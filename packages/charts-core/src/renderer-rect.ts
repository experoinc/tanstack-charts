import { validRadius, radiusScale } from './rect-radius-scale-internal'
import type { RectCornerRadii } from './types'

/** Resolve radii in top-left, top-right, bottom-right, bottom-left order. */
export function resolveRectCornerRadii(
  cornerRadii: RectCornerRadii | undefined,
  width: number,
  height: number,
): RectCornerRadii {
  const [a, b, c, d] = cornerRadii ?? [0, 0, 0, 0]
  const tl = validRadius(a),
    tr = validRadius(b),
    br = validRadius(c),
    bl = validRadius(d)
  const scale = radiusScale(width, height, tl, tr, br, bl)
  return [tl * scale, tr * scale, br * scale, bl * scale]
}

/** Serialize a stable SVG path for a rectangle with physical corner radii. */
export function rectCornerRadiiPath(
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadii: RectCornerRadii,
): string {
  const [topLeft, topRight, bottomRight, bottomLeft] = resolveRectCornerRadii(
    cornerRadii,
    Math.abs(width),
    Math.abs(height),
  )
  const left = Math.min(x, x + width)
  const top = Math.min(y, y + height)
  const right = left + Math.abs(width)
  const bottom = top + Math.abs(height)

  return [
    `M${pathNumber(left + topLeft)},${pathNumber(top)}`,
    `H${pathNumber(right - topRight)}`,
    `A${pathNumber(topRight)},${pathNumber(topRight)} 0 0 1 ${pathNumber(right)},${pathNumber(top + topRight)}`,
    `V${pathNumber(bottom - bottomRight)}`,
    `A${pathNumber(bottomRight)},${pathNumber(bottomRight)} 0 0 1 ${pathNumber(right - bottomRight)},${pathNumber(bottom)}`,
    `H${pathNumber(left + bottomLeft)}`,
    `A${pathNumber(bottomLeft)},${pathNumber(bottomLeft)} 0 0 1 ${pathNumber(left)},${pathNumber(bottom - bottomLeft)}`,
    `V${pathNumber(top + topLeft)}`,
    `A${pathNumber(topLeft)},${pathNumber(topLeft)} 0 0 1 ${pathNumber(left + topLeft)},${pathNumber(top)}`,
    'Z',
  ].join('')
}

function pathNumber(value: number): string {
  return String(Math.round(value * 100) / 100)
}
