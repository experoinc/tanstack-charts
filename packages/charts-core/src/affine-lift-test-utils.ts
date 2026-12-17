import { expect } from 'vitest'
import type { ChartScene, SceneGroup } from './types'

export function viewportContentGroup(
  scene: ChartScene,
  markId: string,
): SceneGroup | undefined {
  const stack = [...scene.nodes]
  while (stack.length) {
    const node = stack.pop()!
    if (node.kind !== 'group') continue
    if (node.key === `viewport-content:${markId}`) return node
    stack.push(...node.children)
  }
  return undefined
}

export function extractPathD(
  svg: string,
  groupClass = 'ts-chart__line',
): string {
  return (
    svg.match(
      new RegExp(`<g[^>]*${groupClass}[^>]*>[\\s\\S]*?<path[^>]* d="([^"]+)"`),
    )?.[1] ?? ''
  )
}

export function parseSvgMatrix(svg: string) {
  const m = svg.match(
    /ts-chart__viewport-content"[^>]*transform="matrix\(([^ ]+) 0 0 ([^ ]+) ([^ ]+) ([^ )]+)\)"/,
  )
  expect(m).not.toBeNull()
  return [Number(m![1]), Number(m![2]), Number(m![3]), Number(m![4])] as const
}
