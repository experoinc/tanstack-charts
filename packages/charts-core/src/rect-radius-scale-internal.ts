export function radiusScale(
  width: number,
  height: number,
  tl: number,
  tr: number,
  br: number,
  bl: number,
) {
  const availableWidth = finiteSize(width)
  const availableHeight = finiteSize(height)
  return Math.min(
    1,
    edgeScale(availableWidth, tl + tr),
    edgeScale(availableWidth, bl + br),
    edgeScale(availableHeight, tl + bl),
    edgeScale(availableHeight, tr + br),
  )
}

export function validRadius(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function finiteSize(value: number): number {
  return Number.isFinite(value) ? Math.abs(value) : 0
}

function edgeScale(available: number, requested: number): number {
  return requested === 0 ? 1 : available / requested
}
