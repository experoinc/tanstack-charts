import {
  number,
  escapeText,
  escapeAttribute,
  renderSurfaceAriaAttributes,
  renderAttribute,
} from './markup-internal'
import type {
  ChartScene,
  RenderChartSvgOptions,
  SceneGroup,
  SceneNode,
  ScenePolygon,
  SceneStyle,
} from './types'
import {
  svgRenderChildren,
  type SvgRenderChildren,
} from './svg-render-context-internal'
import { rectCornerRadiiPath } from './renderer-rect'

export interface ChartSvgRenderHooks {
  renderDefinitions?: (scene: ChartScene, idPrefix: string) => string
  renderGroup?: (
    node: SceneGroup,
    idPrefix: string,
  ) => { attributes: string; content: string } | undefined
  resolvePaint?: (value: string, idPrefix: string) => string
}

export function renderChartSvgWithHooks(
  scene: ChartScene,
  options: RenderChartSvgOptions,
  hooks?: ChartSvgRenderHooks,
): string {
  const idPrefix = options.idPrefix ?? ''
  const className = `ts-chart${options.className ? ' ' + options.className : ''}`
  const description = options.ariaDescription
    ? `<desc>${escapeText(options.ariaDescription)}</desc>`
    : ''
  const definitions = hooks?.renderDefinitions?.(scene, idPrefix) ?? ''
  const direction =
    scene.direction === 'ltr' || scene.direction === 'rtl'
      ? ` direction="${scene.direction}"`
      : ''
  const background =
    scene.theme.background === 'transparent'
      ? ''
      : renderNode(
          {
            kind: 'rect',
            key: 'background',
            x: 0,
            y: 0,
            width: scene.width,
            height: scene.height,
            style: { fill: scene.theme.background },
          },
          hooks,
          idPrefix,
        )

  return `<svg class="${escapeAttribute(className)}" width="100%" height="100%" viewBox="0 0 ${number(scene.width)} ${number(scene.height)}"${renderSurfaceAriaAttributes(options, scene.locale, false)} tabindex="${number(options.tabIndex ?? 0)}"${direction} style="display:block;overflow:visible">${description}${definitions}${background}${renderSceneNodes(scene.nodes, idPrefix, hooks, svgRenderChildren(options))}</svg>`
}

export function renderSceneNodes(
  nodes: readonly SceneNode[],
  idPrefix = '',
  hooks?: ChartSvgRenderHooks,
  children?: SvgRenderChildren,
): string {
  let markup = ''
  for (const node of nodes)
    markup += renderNode(node, hooks, idPrefix, children)
  return markup
}

export function renderFocusGuideLayer(
  nodes: readonly SceneNode[],
  placement: 'under' | 'over',
  idPrefix = '',
  hooks?: ChartSvgRenderHooks,
): string {
  const visibility = nodes.length ? 'visible' : 'hidden'
  return `<g data-ts-key="focus-guide-layer:${placement}" class="ts-chart__focus-guide-layer ts-chart__focus-guide-layer--${placement}" data-ts-focus-layer="${placement}" data-ts-focus-guide-layer="${placement}" aria-hidden="true" visibility="${visibility}">${renderSceneNodes(nodes, idPrefix, hooks ?? focusGuideRenderHooks)}</g>`
}

const focusGuideRenderHooks: ChartSvgRenderHooks = {
  renderGroup: renderSvgClip,
}

function renderNode(
  node: SceneNode,
  hooks: ChartSvgRenderHooks | undefined,
  idPrefix: string,
  children?: SvgRenderChildren,
): string {
  const common =
    renderAttribute('data-ts-key', node.key) +
    renderAttribute('class', node.className || undefined) +
    (node.ariaHidden ? ' aria-hidden="true"' : '') +
    renderStyle(node.style, hooks, idPrefix)

  switch (node.kind) {
    case 'group': {
      const transform =
        node.translateX === undefined && node.translateY === undefined
          ? ''
          : ` transform="translate(${number(node.translateX ?? 0)} ${number(node.translateY ?? 0)})"`
      const extension = hooks?.renderGroup?.(node, idPrefix)
      const focus = node.focus
        ? ` data-ts-focus-layer="${node.focus.placement}"${node.focus.retarget ? ' data-ts-focus-retarget="true"' : ''} visibility="hidden"`
        : ''
      return `<g${common}${transform}${focus}${extension?.attributes ?? ''}>${extension?.content ?? ''}${renderSceneNodes(children?.(node) ?? node.children, idPrefix, hooks, children)}</g>`
    }
    case 'rule':
      return `<line${common} x1="${number(node.x1)}" y1="${number(node.y1)}" x2="${number(node.x2)}" y2="${number(node.y2)}"/>`
    case 'polyline':
    case 'area': {
      const polygons = node.kind === 'area' ? node.polygons : undefined
      const path =
        polygons === undefined
          ? (node.path ?? pointsPath(node.points, node.kind === 'area'))
          : polygonsPath(polygons)
      const fillRule = polygons === undefined ? '' : ' fill-rule="evenodd"'
      return `<path${common} d="${escapeAttribute(path)}"${fillRule} vector-effect="non-scaling-stroke"/>`
    }
    case 'dot':
      return `<circle${common} cx="${number(node.x)}" cy="${number(node.y)}" r="${number(node.radius)}"/>`
    case 'rect':
      return node.cornerRadii === undefined
        ? `<rect${common} x="${number(node.x)}" y="${number(node.y)}" width="${number(node.width)}" height="${number(node.height)}"${renderAttribute('rx', node.radius)}/>`
        : `<path${common} d="${rectCornerRadiiPath(node.x, node.y, node.width, node.height, node.cornerRadii)}"/>`
    case 'label': {
      const transform =
        node.rotate === undefined
          ? ''
          : ` transform="rotate(${number(node.rotate)} ${number(node.x)} ${number(node.y)})"`
      return `<text${common} x="${number(node.x)}" y="${number(node.y)}"${renderAttribute('text-anchor', node.anchor)}${renderAttribute('dominant-baseline', node.baseline)}${transform}${renderAttribute('font-size', node.fontSize)}${renderAttribute('font-weight', node.fontWeight)} font-family="inherit">${escapeText(node.text)}</text>`
    }
  }
}

function polygonsPath(polygons: readonly ScenePolygon[]) {
  return polygons
    .flat()
    .map((ring) => (ring.length ? pointsPath(ring, true) : ''))
    .join('')
}

function pointsPath(
  points: readonly (readonly [number, number])[],
  close: boolean,
) {
  return (
    (points.length ? 'M' : '') +
    points.map(([x, y]) => `${number(x)},${number(y)}`).join('L') +
    (close ? 'Z' : '')
  )
}

export function renderSvgClip(node: SceneGroup, idPrefix: string) {
  if (!node.clip) return undefined
  const prefix = idPrefix.replaceAll(/[^a-zA-Z0-9_-]/g, '')
  const id = `${prefix ? `${prefix}-` : ''}ts-chart-clip-${stableId(node.key)}`
  return {
    attributes: ` clip-path="url(#${id})"`,
    content: `<defs data-ts-key="${escapeAttribute(`${node.key}:clip-defs`)}"><clipPath id="${id}"><rect x="${number(node.clip.x)}" y="${number(node.clip.y)}" width="${number(node.clip.width)}" height="${number(node.clip.height)}"/></clipPath></defs>`,
  }
}

function stableId(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(36)
}

function renderStyle(
  style: SceneStyle | undefined,
  hooks: ChartSvgRenderHooks | undefined,
  idPrefix: string,
): string {
  if (!style) return ''
  return (
    renderAttribute('fill', paint(style.fill, hooks, idPrefix)) +
    renderAttribute('fill-opacity', style.fillOpacity) +
    renderAttribute('stroke', paint(style.stroke, hooks, idPrefix)) +
    renderAttribute('stroke-opacity', style.strokeOpacity) +
    renderAttribute('stroke-width', style.strokeWidth) +
    renderAttribute('opacity', style.opacity) +
    renderAttribute('stroke-linecap', style.lineCap) +
    renderAttribute('stroke-linejoin', style.lineJoin) +
    renderAttribute('stroke-dasharray', style.strokeDasharray)
  )
}

function paint(
  value: string | undefined,
  hooks: ChartSvgRenderHooks | undefined,
  idPrefix: string,
) {
  return value && hooks?.resolvePaint
    ? hooks.resolvePaint(value, idPrefix)
    : value
}
