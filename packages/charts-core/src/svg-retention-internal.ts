import { retainedElements } from './svg-render-context-internal'
import type { ChartScene, SceneNode, SceneGroup } from './types'

// The coordinate capability is also imported by hosts without lib.dom.
interface PaintedNode<T> {
  cloneNode(deep: boolean): T
  isEqualNode(other: T): boolean
}
interface PaintedElement<T> {
  readonly childNodes: ArrayLike<T>
  getAttribute(name: string): string | null
  querySelectorAll(selector: string): Iterable<PaintedElement<T>>
}
type Serialize = (nodes: readonly SceneNode[]) => string
type Geometry = string | Float64Array
interface PaintedGroup<T> {
  attributes: string
  paths: Geometry[]
  children: T[]
}
export interface PaintedViewport<T> {
  readonly prefix: string
  readonly ids: readonly string[]
  groups: Map<string, PaintedGroup<T>>
}

// Serialize only the small presentation attributes. Straight paths have no d
// until SVG serialization, so compare their vertices against private copies.
function snapshot<T>(
  renderSceneNodes: Serialize,
  group: SceneGroup,
  prior?: PaintedGroup<T>,
) {
  const paths: Geometry[] = []
  let eligible = true
  function strip(node: SceneNode): SceneNode {
    if (node.kind === 'group' && !node.focus && !node.clip && !node.states)
      return { ...node, children: node.children.map(strip) }
    if (node.kind === 'polyline' || (node.kind === 'area' && !node.polygons)) {
      const old = prior?.paths[paths.length]
      if (node.path !== undefined) paths.push(node.path)
      else {
        const points = node.points
        let values =
          old instanceof Float64Array && old.length === points.length * 2
            ? old
            : undefined
        if (values)
          for (let i = 0; i < points.length; i++) {
            const p = points[i]!
            if (values[2 * i] !== p[0] || values[2 * i + 1] !== p[1]) {
              values = undefined
              break
            }
          }
        if (!values) {
          values = new Float64Array(points.length * 2)
          for (let i = 0; i < points.length; i++) values.set(points[i]!, 2 * i)
        }
        paths.push(values)
      }
      return { ...node, path: '' }
    }
    eligible = false
    return node
  }
  const nodes = group.children.map(strip)
  if (!eligible || !paths.length) return
  const attributes = renderSceneNodes(nodes)
  return prior &&
    prior.attributes === attributes &&
    prior.paths.length === paths.length &&
    paths.every((p, i) => p === prior.paths[i])
    ? prior
    : { attributes, paths, children: [] as T[] }
}

export function planViewportPaint<T extends PaintedNode<T>>(
  scene: ChartScene,
  prefix: string,
  root: PaintedElement<T> | null,
  serialize: Serialize,
  previous?: PaintedViewport<T>,
) {
  const ids = scene.gradients.map((g) => g.id)
  const prior =
    previous?.prefix === prefix &&
    ids.length === previous.ids.length &&
    ids.every((id, i) => id === previous.ids[i])
      ? previous.groups
      : undefined
  const groups = new Map<string, PaintedGroup<T>>()
  const retain = new Set<SceneGroup>()
  const elements = new Set<PaintedElement<T>>()
  function live(svg: PaintedElement<T> | null) {
    const found = new Map<string, PaintedElement<T> | null>()
    for (const el of svg?.querySelectorAll('g.ts-chart__viewport-content') ??
      []) {
      const key = el.getAttribute('data-ts-key')
      if (key) found.set(key, found.has(key) ? null : el)
    }
    return found
  }
  const before = prior && live(root)
  for (const [key, group] of viewportGroups(scene)) {
    if (group.scaleX === undefined && group.scaleY === undefined) continue
    const old = prior?.get(key)
    const next = snapshot<T>(serialize, group, old)
    if (!next) continue
    groups.set(key, next)
    const el = before?.get(key)
    if (
      el &&
      next === old &&
      el.childNodes.length === old.children.length &&
      old.children.every((child, i) => child.isEqualNode(el.childNodes[i]!))
    ) {
      retain.add(group)
      elements.add(el)
    }
  }
  if (!groups.size) return
  return {
    paint(draw: (retain?: ReadonlySet<SceneGroup>) => () => void) {
      for (const el of elements) retainedElements.add(el)
      try {
        const cancel = draw(retain)
        // A replaced ancestor can prevent reconciliation reaching a retained group.
        for (const el of elements) if (retainedElements.has(el)) return draw()
        return cancel
      } finally {
        for (const el of elements) retainedElements.delete(el)
      }
    },
    commit(svg: PaintedElement<T>) {
      const after = live(svg)
      for (const [key, group] of groups) {
        const el = after.get(key)
        if (!el) groups.delete(key)
        else if (!group.children.length || !before || el !== before.get(key))
          group.children = Array.from(el.childNodes, (n) => n.cloneNode(true))
      }
      return { prefix, ids, groups }
    },
  }
}

export function viewportChanged(previous: ChartScene, next: ChartScene) {
  const before = viewportGroups(previous)
  const after = viewportGroups(next)
  if (before.size !== after.size) return true
  for (const [key, group] of before) {
    const other = after.get(key)
    if (
      !other ||
      group.scaleX !== other.scaleX ||
      group.scaleY !== other.scaleY ||
      group.translateX !== other.translateX ||
      group.translateY !== other.translateY
    )
      return true
  }
  return false
}

// Eligibility can change even when both scenes have identical scale domains.
function viewportGroups(scene: ChartScene) {
  const groups = new Map<string, SceneGroup>()
  function visit(nodes: readonly SceneNode[]) {
    for (const node of nodes)
      if (node.kind === 'group') {
        if (node.viewportContent) groups.set(node.key, node)
        else if (!node.focus) visit(node.children)
      }
  }
  visit(scene.nodes)
  return groups
}
