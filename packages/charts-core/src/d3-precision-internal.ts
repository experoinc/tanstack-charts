// Older d3-shape versions cannot guarantee precision under magnification.
export function affineCurvePrecision(
  enabled: boolean | undefined,
  ...paths: object[]
) {
  if (!enabled) return {}
  for (const path of paths) {
    if (!('digits' in path) || typeof path.digits !== 'function') return {}
    path.digits(6)
  }
  return { affineEquivariant: true as const }
}
