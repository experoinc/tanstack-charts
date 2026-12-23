import { svgClientToScene } from './svg-coordinates'
import { escapeAttribute } from './markup-internal'
import { mountChartRenderer } from './renderer'
import { createChartRuntime } from './runtime'
import { resolveFocusScene } from './focus-layer'
import { resolveFocusPresentation } from './focus-presentation'
import { resolveMarkStateScene } from './mark-state'
import { resolveMarkStateTransition } from './mark-state-transition'
import type {
  ChartInteractionController,
  ChartLayerRenderer,
  ChartRenderer,
  ChartRendererHost,
  ChartRendererHostOptions,
  ChartSurface,
  ChartSurfaceRenderOptions,
  UniversalChartLayerRenderer,
} from './dom-types'
import type {
  ChartAnimationOptions,
  ChartBounds,
  ChartMarkStateTransition,
  ChartPoint,
  ChartRadialGradient,
  ChartRuntime,
  ChartScene,
  ChartValue,
  RectCornerRadii,
  RenderChartOptions,
  SceneNode,
  SceneFocusGuide,
  ScenePolygon,
  SceneStyle,
} from './types'
import { resolveRectCornerRadii } from './renderer-rect'

export interface CanvasChartRendererOptions {
  pixelRatio?: number
}

export interface CanvasChartSurface<
  TDatum = unknown,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
> extends ChartSurface<TDatum, TXValue, TYValue> {
  readonly element: HTMLDivElement
  /** Background plus ordinary scene, excluding transient focus presentation. */
  readonly canvas: HTMLCanvasElement
  /** Live background layer beneath focus underlays. */
  readonly backgroundCanvas: HTMLCanvasElement
  readonly focusUnderCanvas: HTMLCanvasElement
  /** Live ordinary-scene layer above focus underlays. */
  readonly sceneCanvas: HTMLCanvasElement
  readonly focusCanvas: HTMLCanvasElement
}

export interface CanvasChartRenderer<
  TDatum = unknown,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
> extends ChartLayerRenderer<TDatum, TXValue, TYValue> {
  mount: (
    container: HTMLElement,
    requestRender: (force?: boolean) => void,
  ) => CanvasChartSurface<TDatum, TXValue, TYValue>
}

interface UniversalCanvasChartRenderer extends UniversalChartLayerRenderer {
  prerender: <
    TDatum = unknown,
    TXValue extends ChartValue = ChartValue,
    TYValue extends ChartValue = ChartValue,
  >(
    scene: ChartScene<TDatum, TXValue, TYValue>,
    options: RenderChartOptions,
  ) => string
  mount: <
    TDatum = unknown,
    TXValue extends ChartValue = ChartValue,
    TYValue extends ChartValue = ChartValue,
  >(
    container: HTMLElement,
    requestRender: (force?: boolean) => void,
  ) => CanvasChartSurface<TDatum, TXValue, TYValue>
}

type DistributiveOmit<TValue, TKey extends PropertyKey> = TValue extends unknown
  ? Omit<TValue, TKey>
  : never

export type CanvasChartHostOptions<
  TDatum = unknown,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
> = DistributiveOmit<
  ChartRendererHostOptions<TDatum, TXValue, TYValue>,
  'renderer'
>

export interface CanvasChartHost<
  TDatum = unknown,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
> {
  readonly interaction: ChartInteractionController<TDatum, TXValue, TYValue>
  update: (options: CanvasChartHostOptions<TDatum, TXValue, TYValue>) => void
  getScene: () => ChartScene<TDatum, TXValue, TYValue>
  destroy: () => void
}

interface PaintState {
  fill: string | null
  fillOpacity: number
  stroke: string | null
  strokeOpacity: number
  strokeWidth: number
  opacity: number
  lineCap: CanvasLineCap
  lineJoin: CanvasLineJoin
  strokeDasharray: string
}

interface FontState {
  family: string
  size: number
  style: string
  weight: string
  stretch: CanvasFontStretch
  direction: CanvasDirection
  letterSpacing: string
}

interface ScenePainter {
  context: CanvasRenderingContext2D
  resolver: CanvasPaintResolver
  scene: ChartScene
  Path: typeof Path2D | undefined
  font: FontState
}

interface RadialFillPaint {
  gradient: ChartRadialGradient
  bounds: ChartBounds
}

interface FillTarget {
  path?: Path2D
  fillRule?: CanvasFillRule
}

interface ResolvedGradientStop {
  offset: number
  color: string
}

const defaultPaint: PaintState = {
  fill: 'black',
  fillOpacity: 1,
  stroke: null,
  strokeOpacity: 1,
  strokeWidth: 1,
  opacity: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  strokeDasharray: '',
}

export function createCanvasChartRenderer<
  TDatum = unknown,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
>(
  rendererOptions: CanvasChartRendererOptions = {},
): CanvasChartRenderer<TDatum, TXValue, TYValue> {
  return createUniversalCanvasChartRenderer(rendererOptions)
}

function createUniversalCanvasChartRenderer(
  rendererOptions: CanvasChartRendererOptions = {},
): UniversalCanvasChartRenderer {
  const compositions = new WeakMap<
    ChartRenderer<any, any, any>,
    ChartRenderer<any, any, any>
  >()
  const renderer: UniversalCanvasChartRenderer = {
    kind: 'chart-layer-renderer',
    id: 'canvas',
    compose(defaultRenderer) {
      let composition = compositions.get(defaultRenderer)
      if (!composition) {
        composition = createLayeredChartRenderer(defaultRenderer)
        compositions.set(defaultRenderer, composition)
      }
      return composition
    },
    prerender(scene, options) {
      return renderCanvasShell(scene, options)
    },
    mount<
      TDatum = unknown,
      TXValue extends ChartValue = ChartValue,
      TYValue extends ChartValue = ChartValue,
    >(container: HTMLElement, requestRender: (force?: boolean) => void) {
      const document = container.ownerDocument
      const view = document.defaultView
      const root = findOrCreateRoot(container, 'ts-chart-canvas')
      root.style.containerType = 'size'
      let frame: SVGSVGElement | undefined
      const canvases = canvasLayers.map((name) =>
        findOrCreateCanvas(root, 'ts-chart-canvas__' + name),
      )
      const [
        backgroundCanvas,
        focusUnderCanvas,
        sceneCanvas,
        focusCanvas,
        canvas,
      ] = canvases
      canvas.style.display = 'none'
      root.append(...canvases)
      const resolver = new CanvasPaintResolver(root)
      const mutationObserver = observeTheme(container, requestRender)
      const media = [
        '(prefers-color-scheme: dark)',
        '(forced-colors: active)',
      ].map((query) => view?.matchMedia?.(query))
      const handleEnvironmentChange = () => requestRender(true)
      for (const query of media)
        query?.addEventListener?.('change', handleEnvironmentChange)
      view?.addEventListener('resize', handleEnvironmentChange)

      let scene: ChartScene<TDatum, TXValue, TYValue> | undefined
      let pixelRatio = 1
      let cancelAnimation = () => {}
      let backgroundAnimationActive = false
      let stateTransition: ChartMarkStateTransition | undefined
      let markStatePainted = false
      let destroyed = false

      const startCoordinatedAnimation = (
        nextScene: ChartScene<TDatum, TXValue, TYValue>,
        animation: ChartAnimationOptions,
        captureBase: boolean,
      ) => {
        backgroundAnimationActive = true
        const cancel = animateSceneUpdate(
          backgroundCanvas,
          sceneCanvas,
          captureBase ? canvas : undefined,
          nextScene,
          animation,
          resolver,
          root,
          () => {
            backgroundAnimationActive = false
          },
        )
        cancelAnimation = () => {
          backgroundAnimationActive = false
          cancel()
        }
      }

      const surface: CanvasChartSurface<TDatum, TXValue, TYValue> = {
        renderer,
        element: root,
        canvas,
        backgroundCanvas,
        focusUnderCanvas,
        sceneCanvas,
        focusCanvas,
        render(nextScene, options) {
          if (destroyed) return
          cancelAnimation()
          backgroundAnimationActive = false
          cancelAnimation = () => {}
          configureRoot(root, nextScene, options, 'ts-chart-canvas')
          root.style.setProperty(
            '--ts-chart-ratio',
            String(nextScene.width / nextScene.height),
          )
          if (frame) setFrameSize(frame, nextScene)
          resolver.refresh()
          const nextPixelRatio = resolvePixelRatio(
            rendererOptions.pixelRatio,
            view,
          )
          const canAnimate =
            options.animation !== undefined &&
            scene !== undefined &&
            scene.width === nextScene.width &&
            scene.height === nextScene.height &&
            pixelRatio === nextPixelRatio
          pixelRatio = nextPixelRatio
          const width = Math.max(1, Math.ceil(nextScene.width * pixelRatio))
          const height = Math.max(1, Math.ceil(nextScene.height * pixelRatio))
          for (const layer of canvases) {
            if (layer.width !== width) layer.width = width
            if (layer.height !== height) layer.height = height
          }
          root.dataset.tsChartPixelRatio = String(pixelRatio)
          clearCanvas(focusUnderCanvas, nextScene)
          clearCanvas(focusCanvas, nextScene)

          if (canAnimate) {
            startCoordinatedAnimation(nextScene, options.animation!, true)
          } else {
            paintBackgroundCanvas(backgroundCanvas, nextScene, resolver)
            paintCanvas(sceneCanvas, nextScene, resolver, root)
            composeBaseCanvas(canvas, backgroundCanvas, sceneCanvas, nextScene)
          }
          scene = nextScene
          stateTransition = undefined
          markStatePainted = false
        },
        clientToScene(currentScene, clientX, clientY) {
          if (!frame && view?.SVGSVGElement?.prototype.getScreenCTM) {
            frame = createCoordinateFrame(root, currentScene)
          }
          return svgClientToScene(frame ?? root, currentScene, clientX, clientY)
        },
        supportsStateFocus: true,
        paintFocus(focus, pointer, cursor, options) {
          if (!scene || destroyed) return
          const state = resolveMarkStateScene(
            scene,
            focus,
            pointer,
            options?.stateFocus,
          )
          const resolved = resolveFocusScene(state.scene, focus)
          const previousTransition = stateTransition
          if (state.scene !== scene || markStatePainted || previousTransition) {
            const interruptedBackground = backgroundAnimationActive
            cancelAnimation()
            backgroundAnimationActive = false
            const transition = resolveMarkStateTransition(
              state.transition ?? previousTransition,
              root,
            )
            if (transition) {
              if (interruptedBackground) {
                startCoordinatedAnimation(state.scene, transition, false)
              } else {
                cancelAnimation = animateScene(
                  sceneCanvas,
                  state.scene,
                  transition,
                  resolver,
                  root,
                )
              }
            } else {
              if (interruptedBackground) {
                paintBackgroundCanvas(backgroundCanvas, state.scene, resolver)
              }
              paintCanvas(sceneCanvas, state.scene, resolver, root)
              cancelAnimation = () => {}
            }
          }
          markStatePainted = state.scene !== scene
          stateTransition =
            state.scene !== scene
              ? (state.transition ?? previousTransition)
              : undefined
          const presentation = resolveFocusPresentation(
            resolved.scene,
            focus,
            pointer,
            cursor,
          )
          paintCanvas(
            focusUnderCanvas,
            resolved.scene,
            resolver,
            root,
            presentation.under,
          )
          paintCanvas(
            focusCanvas,
            resolved.scene,
            resolver,
            root,
            presentation.over,
          )
          return resolved.scene
        },
        destroy() {
          if (destroyed) return
          destroyed = true
          cancelAnimation()
          mutationObserver?.disconnect()
          for (const query of media)
            query?.removeEventListener?.('change', handleEnvironmentChange)
          view?.removeEventListener('resize', handleEnvironmentChange)
          frame?.remove()
          resolver.destroy()
        },
      }

      return surface
    },
  }

  return renderer
}

interface ChartRenderLayer {
  renderer: ChartRenderer<any, any, any>
  nodes: readonly SceneNode[]
  focusGuides?: readonly SceneFocusGuide[]
}

interface MountedLayer {
  renderer: ChartRenderer<any, any, any>
  container: HTMLDivElement
  surface: ChartSurface<any, any, any>
}

export function createLayeredChartRenderer(
  defaultRenderer: ChartRenderer<any, any, any>,
): ChartRenderer<any, any, any> {
  const renderer: ChartRenderer<any, any, any> = {
    id: `layers:${defaultRenderer.id}`,
    capabilities: defaultRenderer.capabilities,
    prerender(scene, options) {
      const layers = chartRenderLayers(scene, defaultRenderer)
      return renderRoot(
        scene,
        options,
        'ts-chart-layers',
        layers
          .map(
            (layer, index) =>
              `<div class="ts-chart-layer" data-ts-chart-layer="${index}" aria-hidden="true" style="${layerStyle}">${layer.renderer.prerender(layerScene(scene, layer, index), layerOptions(options, index))}</div>`,
          )
          .join(''),
      )
    },
    mount(container, requestRender) {
      const root = findOrCreateRoot(container, 'ts-chart-layers')
      const presentationListeners = new Set<
        (points: readonly ChartPoint<any, any, any>[]) => void
      >()
      let mounted: MountedLayer[] = []
      let renderedLayers: ChartRenderLayer[] = []
      let unsubscribePresentation: (() => void) | undefined
      let scene: ChartScene | undefined
      let destroyed = false

      const defaultSurface = () => {
        for (let index = mounted.length - 1; index >= 0; index -= 1) {
          const layer = mounted[index]
          if (layer?.renderer === defaultRenderer) return layer.surface
        }
        return undefined
      }

      const subscribeToPresentation = () => {
        unsubscribePresentation?.()
        unsubscribePresentation =
          defaultSurface()?.subscribePresentationPoints?.((points) => {
            for (const listener of presentationListeners) listener(points)
          })
      }

      const surface: ChartSurface<any, any, any> = {
        renderer,
        element: root,
        get layers() {
          return mounted.map((layer) => layer.surface)
        },
        get defaultElement() {
          return defaultSurface()?.defaultElement ?? defaultSurface()?.element
        },
        render(nextScene, options) {
          if (destroyed) return
          configureRoot(root, nextScene, options, 'ts-chart-layers')
          const nextLayers = chartRenderLayers(nextScene, defaultRenderer)
          const reusedLayers = sameLayerRenderers(mounted, nextLayers)
          if (!reusedLayers) {
            const adoptPrerenderedLayers = mounted.length === 0
            unsubscribePresentation?.()
            unsubscribePresentation = undefined
            for (const layer of mounted) layer.surface.destroy()
            mounted = mountLayers(
              root,
              nextLayers,
              requestRender,
              adoptPrerenderedLayers,
            )
            subscribeToPresentation()
          }
          for (let index = 0; index < mounted.length; index += 1) {
            const layer = nextLayers[index]!
            mounted[index]!.surface.render(
              layerScene(nextScene, layer, index),
              layerOptions(options, index, reusedLayers),
            )
          }
          renderedLayers = nextLayers
          scene = nextScene
        },
        clientToScene(currentScene, clientX, clientY) {
          const layer = defaultSurface()
          return root.ownerDocument.defaultView?.SVGSVGElement?.prototype
            .getScreenCTM && layer?.clientToScene
            ? layer.clientToScene(currentScene, clientX, clientY)
            : svgClientToScene(root, currentScene, clientX, clientY)
        },
        getPresentationPoints() {
          return defaultSurface()?.getPresentationPoints?.()
        },
        subscribePresentationPoints(listener) {
          presentationListeners.add(listener)
          return () => presentationListeners.delete(listener)
        },
        get supportsStateFocus() {
          return mounted.every((layer) => layer.surface.supportsStateFocus)
            ? true
            : undefined
        },
        paintFocus(focus, pointer, cursor, options) {
          if (!scene || destroyed) return
          const presentedNodes: SceneNode[] = []
          let hasPresentedScene = false
          for (let index = 0; index < mounted.length; index += 1) {
            const result = mounted[index]!.surface.paintFocus(
              focus,
              pointer,
              cursor,
              options,
            )
            hasPresentedScene ||= result !== undefined
            presentedNodes.push(
              ...(result?.nodes ?? renderedLayers[index]?.nodes ?? []),
            )
          }
          return hasPresentedScene
            ? { ...scene, nodes: presentedNodes }
            : undefined
        },
        destroy() {
          if (destroyed) return
          destroyed = true
          unsubscribePresentation?.()
          unsubscribePresentation = undefined
          presentationListeners.clear()
          for (const layer of mounted) layer.surface.destroy()
          mounted = []
        },
      }

      return surface
    },
  }
  return renderer
}

function chartRenderLayers(
  scene: ChartScene,
  defaultRenderer: ChartRenderer<any, any, any>,
): ChartRenderLayer[] {
  const layers = [...splitRenderLayers(scene.nodes, defaultRenderer).layers]
  const defaultGuides: SceneFocusGuide[] = []
  const customUnder: SceneFocusGuide[] = []
  const customOver: SceneFocusGuide[] = []
  for (const guide of scene.focusGuides ?? []) {
    if (
      guide.renderer === undefined ||
      guide.renderer === (defaultRenderer as unknown)
    ) {
      defaultGuides.push(guide)
    } else {
      ;(guide.placement === 'under' ? customUnder : customOver).push(guide)
    }
  }

  if (customUnder.length > 0 || layers[0]?.renderer !== defaultRenderer) {
    layers.unshift({ renderer: defaultRenderer, nodes: [] })
  }
  if (customUnder.length > 0) {
    layers.splice(1, 0, ...focusGuideLayers(customUnder))
  }
  if (customOver.length > 0) {
    layers.push(...focusGuideLayers(customOver))
  }
  if (layers.at(-1)?.renderer !== defaultRenderer) {
    layers.push({ renderer: defaultRenderer, nodes: [] })
  }
  const top = layers.at(-1)!
  if (defaultGuides.length > 0) top.focusGuides = defaultGuides
  return layers
}

function focusGuideLayers(
  guides: readonly SceneFocusGuide[],
): ChartRenderLayer[] {
  const layers: ChartRenderLayer[] = []
  for (const guide of guides) {
    const renderer = requiredLayerRenderer(guide.renderer!)
    const previous = layers.at(-1)
    if (previous?.renderer === renderer) {
      previous.focusGuides = [...(previous.focusGuides ?? []), guide]
    } else {
      layers.push({ renderer, nodes: [], focusGuides: [guide] })
    }
  }
  return layers
}

function splitRenderLayers(
  nodes: readonly SceneNode[],
  defaultRenderer: ChartRenderer<any, any, any>,
): { layers: ChartRenderLayer[]; hasCustomRenderer: boolean } {
  type BuildingLayer = Omit<ChartRenderLayer, 'nodes'> & { nodes: SceneNode[] }
  const layers: BuildingLayer[] = []
  let hasCustomRenderer = false
  const append = (renderer: ChartRenderer<any, any, any>, node: SceneNode) => {
    const previous = layers.at(-1)
    if (previous?.renderer === renderer) {
      previous.nodes.push(node)
    } else {
      layers.push({ renderer, nodes: [node] })
    }
  }
  for (const node of nodes) {
    if (node.renderer) {
      const renderer = requiredLayerRenderer(node.renderer)
      hasCustomRenderer ||= renderer !== defaultRenderer
      append(renderer, { ...node, renderer: undefined })
      continue
    }
    if (node.kind !== 'group') {
      append(defaultRenderer, node)
      continue
    }
    const children = splitRenderLayers(node.children, defaultRenderer)
    if (!children.hasCustomRenderer) {
      append(defaultRenderer, node)
      continue
    }
    hasCustomRenderer = true
    for (const layer of children.layers) {
      append(layer.renderer, { ...node, children: layer.nodes })
    }
  }
  return { layers, hasCustomRenderer }
}

function requiredLayerRenderer(
  renderer: NonNullable<SceneNode['renderer']>,
): ChartRenderer<any, any, any> {
  const candidate = renderer as unknown as Partial<ChartRenderer>
  if (
    typeof candidate.prerender !== 'function' ||
    typeof candidate.mount !== 'function'
  ) {
    throw new TypeError(
      `Mark renderer "${renderer.id}" does not implement the DOM chart renderer contract`,
    )
  }
  return renderer as unknown as ChartRenderer<any, any, any>
}

function layerScene(
  scene: ChartScene,
  layer: ChartRenderLayer,
  index: number,
): ChartScene {
  return {
    ...scene,
    nodes: layer.nodes,
    focusGuides: layer.focusGuides,
    theme:
      index === 0
        ? scene.theme
        : { ...scene.theme, background: 'transparent' as const },
  }
}

function layerOptions(
  options: ChartSurfaceRenderOptions,
  index: number,
  animate = true,
): ChartSurfaceRenderOptions {
  return {
    ...options,
    className: undefined,
    tabIndex: -1,
    idPrefix: `${options.idPrefix ?? 'ts-chart'}-layer-${index}`,
    animation: animate ? options.animation : undefined,
  }
}

const rootStyle =
  'display:block;position:relative;width:100%;height:100%;overflow:visible'

function configureRoot(
  root: HTMLDivElement,
  scene: ChartScene,
  options: ChartSurfaceRenderOptions,
  kind: string,
) {
  setAttributeIfChanged(root, 'class', rootClass(kind, options))
  setAttributeIfChanged(root, 'role', 'img')
  setAttributeIfChanged(root, 'aria-roledescription', 'chart')
  setAttributeIfChanged(root, 'aria-label', options.ariaLabel)
  if (options.ariaDescription) {
    setAttributeIfChanged(root, 'aria-description', options.ariaDescription)
  } else if (root.hasAttribute('aria-description')) {
    root.removeAttribute('aria-description')
  }
  setAttributeIfChanged(root, 'tabindex', String(options.tabIndex ?? 0))
  setAttributeIfChanged(root, 'data-ts-chart-width', String(scene.width))
  setAttributeIfChanged(root, 'data-ts-chart-height', String(scene.height))
}

function setAttributeIfChanged(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value)
}

function sameLayerRenderers(
  mounted: readonly MountedLayer[],
  layers: readonly ChartRenderLayer[],
) {
  return (
    mounted.length === layers.length &&
    mounted.every((layer, index) => layer.renderer === layers[index]?.renderer)
  )
}

function mountLayers(
  root: HTMLDivElement,
  layers: readonly ChartRenderLayer[],
  requestRender: (force?: boolean) => void,
  adoptExisting: boolean,
): MountedLayer[] {
  const existing = [
    ...root.querySelectorAll<HTMLDivElement>(':scope > .ts-chart-layer'),
  ]
  const canAdopt = adoptExisting && existing.length === layers.length
  if (!canAdopt) root.replaceChildren()
  return layers.map((layer, index) => {
    const container = canAdopt
      ? existing[index]!
      : createLayerContainer(root, index)
    return {
      renderer: layer.renderer,
      container,
      surface: layer.renderer.mount(container, requestRender),
    }
  })
}

function createLayerContainer(root: HTMLDivElement, index: number) {
  const container = root.ownerDocument.createElement('div')
  container.className = 'ts-chart-layer'
  container.dataset.tsChartLayer = String(index)
  container.setAttribute('aria-hidden', 'true')
  container.style.cssText = layerStyle
  root.append(container)
  return container
}

export const canvasChartRenderer =
  /* @__PURE__ */ createUniversalCanvasChartRenderer()

export function mountCanvasChart<
  TDatum,
  TXValue extends ChartValue = ChartValue,
  TYValue extends ChartValue = ChartValue,
>(
  container: HTMLElement,
  initialOptions: CanvasChartHostOptions<TDatum, TXValue, TYValue>,
  runtime: ChartRuntime<TDatum, TXValue, TYValue> = createChartRuntime<
    TDatum,
    TXValue,
    TYValue
  >(),
): CanvasChartHost<TDatum, TXValue, TYValue> {
  const withRenderer = (
    options: CanvasChartHostOptions<TDatum, TXValue, TYValue>,
  ): ChartRendererHostOptions<TDatum, TXValue, TYValue> => {
    return { ...options, renderer: canvasChartRenderer }
  }
  const host: ChartRendererHost<TDatum, TXValue, TYValue> = mountChartRenderer(
    container,
    withRenderer(initialOptions),
    runtime,
  )

  return {
    interaction: host.interaction,
    update(options) {
      host.update(withRenderer(options))
    },
    getScene: host.getScene,
    destroy: host.destroy,
  }
}

function renderCanvasShell(
  scene: ChartScene,
  options: ChartSurfaceRenderOptions,
): string {
  const layers = canvasLayers
    .map(
      (name) =>
        `<canvas class="ts-chart-canvas__${name}" width="${integer(scene.width)}" height="${integer(scene.height)}" aria-hidden="true" style="${name === 'base' ? 'display:none' : canvasStyle}"></canvas>`,
    )
    .join('')
  return renderRoot(
    scene,
    options,
    'ts-chart-canvas',
    layers,
    ' data-ts-chart-pixel-ratio="1"',
  )
}

function rootClass(kind: string, options: ChartSurfaceRenderOptions) {
  return 'ts-chart ' + kind + (options.className ? ' ' + options.className : '')
}

function renderRoot(
  scene: ChartScene,
  options: ChartSurfaceRenderOptions,
  kind: string,
  children: string,
  attributes = '',
) {
  const description = options.ariaDescription
    ? ` aria-description="${escapeAttribute(options.ariaDescription)}"`
    : ''
  return `<div class="${escapeAttribute(rootClass(kind, options))}" role="img" aria-roledescription="chart" aria-label="${escapeAttribute(options.ariaLabel)}"${description} tabindex="${integer(options.tabIndex ?? 0)}" data-ts-chart-width="${integer(scene.width)}" data-ts-chart-height="${integer(scene.height)}"${attributes} style="${rootStyle}">${children}</div>`
}

const canvasLayers = ['background', 'focus-under', 'scene', 'focus', 'base']
const overlayStyle = 'position:absolute;inset:0;pointer-events:none'
const layerStyle = overlayStyle + ';width:100%;height:100%'
// Fit the scene, not the rounded bitmap. A single extra raster row can
// shift both ends of a short, wide chart by many CSS pixels.
const canvasStyle =
  overlayStyle +
  ';display:block;margin:auto;width:min(100%,100cqh * var(--ts-chart-ratio));aspect-ratio:var(--ts-chart-ratio)'

function findOrCreateRoot(
  container: HTMLElement,
  className: string,
): HTMLDivElement {
  const existing = container.querySelector<HTMLDivElement>(
    ':scope > .' + className,
  )
  if (existing) return existing
  const root = container.ownerDocument.createElement('div')
  root.style.cssText = rootStyle
  container.replaceChildren(root)
  return root
}

// A bounding rect loses rotation and reflection. An empty SVG gives Canvas
// the same browser-computed transform as a visible SVG layer.
function createCoordinateFrame(root: HTMLElement, scene: ChartScene) {
  const frame = root.ownerDocument.createElementNS(
    'http://www.w3.org/2000/svg',
    'svg',
  )
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = layerStyle + ';visibility:hidden'
  setFrameSize(frame, scene)
  root.append(frame)
  return frame
}

function setFrameSize(frame: SVGSVGElement, scene: ChartScene) {
  frame.setAttribute('viewBox', `0 0 ${scene.width} ${scene.height}`)
}

function findOrCreateCanvas(
  root: HTMLDivElement,
  className: string,
): HTMLCanvasElement {
  const canvas =
    root.querySelector<HTMLCanvasElement>(`.${className}`) ??
    root.ownerDocument.createElement('canvas')
  canvas.className = className
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = canvasStyle
  return canvas
}

function resolvePixelRatio(
  configured: number | undefined,
  view: Window | null,
): number {
  const value = configured ?? view?.devicePixelRatio ?? 1
  return Number.isFinite(value) && value > 0 ? value : 1
}

function clearCanvas(canvas: HTMLCanvasElement, scene: ChartScene) {
  const context = requiredContext(canvas)
  context.setTransform(
    canvas.width / scene.width,
    0,
    0,
    canvas.height / scene.height,
    0,
    0,
  )
  context.globalAlpha = 1
  context.setLineDash([])
  context.clearRect(0, 0, scene.width, scene.height)
  return context
}

function paintCanvas(
  canvas: HTMLCanvasElement,
  scene: ChartScene,
  resolver: CanvasPaintResolver,
  root: HTMLDivElement,
  nodes: readonly SceneNode[] = scene.nodes,
): void {
  const context = clearCanvas(canvas, scene)
  if (!nodes.length) return
  const Path = root.ownerDocument.defaultView?.Path2D
  const font = readFont(root)
  paintNodes({ context, resolver, scene, Path, font }, nodes, defaultPaint)
}

function paintBackgroundCanvas(
  canvas: HTMLCanvasElement,
  scene: ChartScene,
  resolver: CanvasPaintResolver,
): void {
  const context = clearCanvas(canvas, scene)
  paintSceneBackground(context, scene, resolver)
}

function composeBaseCanvas(
  canvas: HTMLCanvasElement,
  backgroundCanvas: HTMLCanvasElement,
  sceneCanvas: HTMLCanvasElement,
  scene: ChartScene,
): void {
  const context = clearCanvas(canvas, scene)
  context.drawImage(backgroundCanvas, 0, 0, scene.width, scene.height)
  context.drawImage(sceneCanvas, 0, 0, scene.width, scene.height)
}

function paintSceneBackground(
  context: CanvasRenderingContext2D,
  scene: ChartScene,
  resolver: CanvasPaintResolver,
): void {
  if (scene.theme.background === 'transparent') return
  const background = resolver.resolve(scene.theme.background)
  if (!background) return
  context.fillStyle = background
  context.fillRect(0, 0, scene.width, scene.height)
}

function animateScene(
  canvas: HTMLCanvasElement,
  scene: ChartScene,
  animation: ChartAnimationOptions,
  resolver: CanvasPaintResolver,
  root: HTMLDivElement,
): () => void {
  const document = canvas.ownerDocument
  const view = document.defaultView
  const duration = Math.max(0, animation.duration ?? 250)
  if (!view?.requestAnimationFrame || duration === 0) {
    paintCanvas(canvas, scene, resolver, root)
    return () => {}
  }

  const previous = copyCanvas(canvas)
  const target = sizedCanvas(document, canvas)
  paintCanvas(target, scene, resolver, root)
  return crossfadeCanvasLayers(
    view,
    [{ canvas, previous, target }],
    duration,
    animation,
  )
}

function animateSceneUpdate(
  backgroundCanvas: HTMLCanvasElement,
  sceneCanvas: HTMLCanvasElement,
  baseCanvas: HTMLCanvasElement | undefined,
  scene: ChartScene,
  animation: ChartAnimationOptions,
  resolver: CanvasPaintResolver,
  root: HTMLDivElement,
  onComplete?: () => void,
): () => void {
  const document = sceneCanvas.ownerDocument
  const view = document.defaultView
  const duration = Math.max(0, animation.duration ?? 250)
  if (!view?.requestAnimationFrame || duration === 0) {
    paintBackgroundCanvas(backgroundCanvas, scene, resolver)
    paintCanvas(sceneCanvas, scene, resolver, root)
    if (baseCanvas) {
      composeBaseCanvas(baseCanvas, backgroundCanvas, sceneCanvas, scene)
    }
    onComplete?.()
    return () => {}
  }

  const previousBackground = copyCanvas(backgroundCanvas)
  const targetBackground = sizedCanvas(document, backgroundCanvas)
  paintBackgroundCanvas(targetBackground, scene, resolver)
  const previousScene = copyCanvas(sceneCanvas)
  const targetScene = sizedCanvas(document, sceneCanvas)
  paintCanvas(targetScene, scene, resolver, root)
  if (baseCanvas) {
    composeBaseCanvas(baseCanvas, targetBackground, targetScene, scene)
  }

  return crossfadeCanvasLayers(
    view,
    [
      {
        canvas: backgroundCanvas,
        previous: previousBackground,
        target: targetBackground,
      },
      { canvas: sceneCanvas, previous: previousScene, target: targetScene },
    ],
    duration,
    animation,
    onComplete,
  )
}

interface CanvasCrossfadeLayer {
  canvas: HTMLCanvasElement
  previous: HTMLCanvasElement
  target: HTMLCanvasElement
}

function crossfadeCanvasLayers(
  view: Window,
  layers: readonly CanvasCrossfadeLayer[],
  duration: number,
  animation: ChartAnimationOptions,
  onComplete?: () => void,
): () => void {
  const ease = resolveEasing(animation.easing)
  let frame: number | undefined
  let canceled = false
  let start: number | undefined

  const paintFrame = (time: number) => {
    if (canceled) return
    start ??= time
    const progress = duration === 0 ? 1 : Math.min(1, (time - start) / duration)
    const eased = ease(progress)
    for (const { canvas, previous, target } of layers) {
      const context = requiredContext(canvas)
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.globalAlpha = 1 - eased
      context.drawImage(previous, 0, 0)
      context.globalAlpha = eased
      context.drawImage(target, 0, 0)
      context.globalAlpha = 1
    }
    if (progress < 1) {
      frame = view.requestAnimationFrame(paintFrame)
    } else {
      frame = undefined
      onComplete?.()
    }
  }

  frame = view.requestAnimationFrame(paintFrame)
  return () => {
    canceled = true
    if (frame !== undefined) view.cancelAnimationFrame(frame)
  }
}

function copyCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const copy = sizedCanvas(canvas.ownerDocument, canvas)
  requiredContext(copy).drawImage(canvas, 0, 0)
  return copy
}

function sizedCanvas(
  document: Document,
  source: HTMLCanvasElement,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  return canvas
}

function resolveEasing(
  easing: ChartAnimationOptions['easing'],
): (progress: number) => number {
  if (typeof easing === 'function') return easing
  switch (easing) {
    case 'ease-in':
      return (progress) => progress * progress
    case 'ease-out':
      return (progress) => 1 - (1 - progress) * (1 - progress)
    case 'ease':
    case 'ease-in-out':
      return (progress) =>
        progress < 0.5
          ? 2 * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 2) / 2
    default:
      return (progress) => progress
  }
}

function paintNodes(
  painter: ScenePainter,
  nodes: readonly SceneNode[],
  parent: PaintState,
): void {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]
    if (!node) continue
    if (node.kind === 'dot') {
      index = paintDotRun(painter, nodes, index, parent)
    } else {
      paintNode(painter, node, parent)
    }
  }
}

function paintNode(
  painter: ScenePainter,
  node: SceneNode,
  parent: PaintState,
): void {
  const state = resolveStyle(parent, node.style)
  const { context } = painter
  context.save()

  try {
    switch (node.kind) {
      case 'group': {
        if (node.focus) return
        context.translate(node.translateX ?? 0, node.translateY ?? 0)
        if (node.clip) {
          context.beginPath()
          context.rect(
            node.clip.x,
            node.clip.y,
            node.clip.width,
            node.clip.height,
          )
          context.clip()
        }
        paintNodes(painter, node.children, state)
        return
      }
      case 'rule':
        context.beginPath()
        context.moveTo(node.x1, node.y1)
        context.lineTo(node.x2, node.y2)
        strokeCurrentPath(painter, state, boundsForNode(node))
        return
      case 'polyline': {
        if (node.path) {
          const path = pathFromData(painter, node.path)
          paintPath(painter, path, state, boundsForNode(node))
        } else {
          beginPointPath(context, node.points, false)
          paintCurrentPath(painter, state, boundsForNode(node))
        }
        return
      }
      case 'area': {
        if (node.polygons !== undefined) {
          beginPolygonPath(context, node.polygons)
          paintCurrentPath(painter, state, boundsForNode(node), 'evenodd')
        } else if (node.path) {
          const path = pathFromData(painter, node.path)
          paintPath(painter, path, state, boundsForNode(node))
        } else {
          beginPointPath(context, node.points, true)
          paintCurrentPath(painter, state, boundsForNode(node))
        }
        return
      }
      case 'dot':
        context.beginPath()
        context.arc(node.x, node.y, node.radius, 0, Math.PI * 2)
        paintCurrentPath(painter, state, boundsForNode(node))
        return
      case 'rect':
        if (node.cornerRadii === undefined) {
          beginRoundedRect(
            context,
            node.x,
            node.y,
            node.width,
            node.height,
            node.radius ?? 0,
          )
        } else {
          beginCornerRadiiRect(
            context,
            node.x,
            node.y,
            node.width,
            node.height,
            node.cornerRadii,
          )
        }
        paintCurrentPath(painter, state, boundsForNode(node))
        return
      case 'label':
        paintLabel(painter, node, state)
    }
  } finally {
    context.restore()
  }
}

function paintDotRun(
  painter: ScenePainter,
  nodes: readonly SceneNode[],
  start: number,
  parent: PaintState,
): number {
  const first = nodes[start]
  if (!first || first.kind !== 'dot') return start
  const state = resolveStyle(parent, first.style)
  if (usesGradient(state)) {
    paintNode(painter, first, parent)
    return start
  }

  const { context } = painter
  context.save()
  try {
    context.beginPath()
    let index = start
    for (; index < nodes.length; index += 1) {
      const node = nodes[index]
      if (
        !node ||
        node.kind !== 'dot' ||
        !samePaintState(resolveStyle(parent, node.style), state)
      ) {
        break
      }
      context.moveTo(node.x + node.radius, node.y)
      context.arc(node.x, node.y, node.radius, 0, Math.PI * 2)
    }
    paintCurrentPath(painter, state, null)
    return index - 1
  } finally {
    context.restore()
  }
}

function usesGradient(state: PaintState): boolean {
  return Boolean(
    state.fill?.startsWith('url(#') || state.stroke?.startsWith('url(#'),
  )
}

function samePaintState(left: PaintState, right: PaintState): boolean {
  return (
    left.fill === right.fill &&
    left.fillOpacity === right.fillOpacity &&
    left.stroke === right.stroke &&
    left.strokeOpacity === right.strokeOpacity &&
    left.strokeWidth === right.strokeWidth &&
    left.opacity === right.opacity &&
    left.lineCap === right.lineCap &&
    left.lineJoin === right.lineJoin &&
    left.strokeDasharray === right.strokeDasharray
  )
}

function pathFromData(painter: ScenePainter, data: string): Path2D {
  if (!painter.Path) {
    throw new Error(
      'Canvas rendering of curved, polar, or geographic paths requires Path2D.',
    )
  }
  return new painter.Path(data)
}

function beginPointPath(
  context: CanvasRenderingContext2D,
  points: readonly (readonly [number, number])[],
  close: boolean,
): void {
  context.beginPath()
  points.forEach(([x, y], index) => {
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  if (close && points.length) context.closePath()
}

function beginPolygonPath(
  context: CanvasRenderingContext2D,
  polygons: readonly ScenePolygon[],
): void {
  context.beginPath()
  for (const polygon of polygons) {
    for (const ring of polygon) {
      ring.forEach(([x, y], index) => {
        if (index === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      })
      if (ring.length) context.closePath()
    }
  }
}

function beginRoundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const resolved = Math.max(0, Math.min(radius, width / 2, height / 2))
  context.beginPath()
  if (resolved === 0) {
    context.rect(x, y, width, height)
    return
  }
  context.moveTo(x + resolved, y)
  context.lineTo(x + width - resolved, y)
  context.arcTo(x + width, y, x + width, y + resolved, resolved)
  context.lineTo(x + width, y + height - resolved)
  context.arcTo(
    x + width,
    y + height,
    x + width - resolved,
    y + height,
    resolved,
  )
  context.lineTo(x + resolved, y + height)
  context.arcTo(x, y + height, x, y + height - resolved, resolved)
  context.lineTo(x, y + resolved)
  context.arcTo(x, y, x + resolved, y, resolved)
  context.closePath()
}

function beginCornerRadiiRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadii: RectCornerRadii,
): void {
  const left = Math.min(x, x + width)
  const top = Math.min(y, y + height)
  const resolvedWidth = Math.abs(width)
  const resolvedHeight = Math.abs(height)
  const right = left + resolvedWidth
  const bottom = top + resolvedHeight
  const [topLeft, topRight, bottomRight, bottomLeft] = resolveRectCornerRadii(
    cornerRadii,
    resolvedWidth,
    resolvedHeight,
  )

  context.beginPath()
  if (topLeft + topRight + bottomRight + bottomLeft === 0) {
    context.rect(left, top, resolvedWidth, resolvedHeight)
    return
  }
  context.moveTo(left + topLeft, top)
  context.lineTo(right - topRight, top)
  context.arcTo(right, top, right, top + topRight, topRight)
  context.lineTo(right, bottom - bottomRight)
  context.arcTo(right, bottom, right - bottomRight, bottom, bottomRight)
  context.lineTo(left + bottomLeft, bottom)
  context.arcTo(left, bottom, left, bottom - bottomLeft, bottomLeft)
  context.lineTo(left, top + topLeft)
  context.arcTo(left, top, left + topLeft, top, topLeft)
  context.closePath()
}

function paintPath(
  painter: ScenePainter,
  path: Path2D,
  state: PaintState,
  bounds: ChartBounds | null,
): void {
  fillPath(painter, state, bounds, path)
  strokePath(painter, state, bounds, path)
}

function paintCurrentPath(
  painter: ScenePainter,
  state: PaintState,
  bounds: ChartBounds | null,
  fillRule?: CanvasFillRule,
): void {
  fillCurrentPath(painter, state, bounds, fillRule)
  strokeCurrentPath(painter, state, bounds)
}

function fillPath(
  painter: ScenePainter,
  state: PaintState,
  bounds: ChartBounds | null,
  path: Path2D,
): void {
  const radial = resolveRadialFill(painter, state.fill, bounds)
  if (radial) {
    fillObjectBoundingBoxRadial(painter, state, radial, { path })
    return
  }
  const fill = resolvePaint(painter, state.fill, bounds)
  if (!fill) return
  painter.context.globalAlpha = state.opacity * state.fillOpacity
  painter.context.fillStyle = fill
  fillTarget(painter.context, { path })
}

function strokePath(
  painter: ScenePainter,
  state: PaintState,
  bounds: ChartBounds | null,
  path: Path2D,
): void {
  const stroke = resolveStrokePaint(painter, state, bounds)
  if (!stroke) return
  configureStroke(painter.context, state, stroke)
  painter.context.stroke(path)
}

function fillCurrentPath(
  painter: ScenePainter,
  state: PaintState,
  bounds: ChartBounds | null,
  fillRule?: CanvasFillRule,
): void {
  const radial = resolveRadialFill(painter, state.fill, bounds)
  if (radial) {
    fillObjectBoundingBoxRadial(painter, state, radial, { fillRule })
    return
  }
  const fill = resolvePaint(painter, state.fill, bounds)
  if (!fill) return
  painter.context.globalAlpha = state.opacity * state.fillOpacity
  painter.context.fillStyle = fill
  fillTarget(painter.context, { fillRule })
}

function strokeCurrentPath(
  painter: ScenePainter,
  state: PaintState,
  bounds: ChartBounds | null,
): void {
  const stroke = resolveStrokePaint(painter, state, bounds)
  if (!stroke) return
  configureStroke(painter.context, state, stroke)
  painter.context.stroke()
}

function configureStroke(
  context: CanvasRenderingContext2D,
  state: PaintState,
  stroke: string | CanvasGradient,
): void {
  context.globalAlpha = state.opacity * state.strokeOpacity
  context.strokeStyle = stroke
  context.lineWidth = state.strokeWidth
  context.lineCap = state.lineCap
  context.lineJoin = state.lineJoin
  context.setLineDash(parseDasharray(state.strokeDasharray))
}

function resolveStrokePaint(
  painter: ScenePainter,
  state: PaintState,
  bounds: ChartBounds | null,
) {
  if (!Number.isFinite(state.strokeWidth) || state.strokeWidth <= 0) return null
  rejectRadialStroke(painter, state.stroke)
  return resolvePaint(painter, state.stroke, bounds)
}

function paintLabel(
  painter: ScenePainter,
  node: Extract<SceneNode, { kind: 'label' }>,
  state: PaintState,
): void {
  const { context } = painter
  const fontSize = node.fontSize ?? painter.font.size
  const fontWeight = node.fontWeight ?? painter.font.weight
  context.translate(node.x, node.y)
  if (node.rotate !== undefined) {
    context.rotate((node.rotate * Math.PI) / 180)
  }
  context.font = [
    painter.font.style,
    fontWeight,
    `${fontSize}px`,
    painter.font.family,
  ].join(' ')
  if ('fontStretch' in context) context.fontStretch = painter.font.stretch
  if ('letterSpacing' in context) {
    context.letterSpacing = painter.font.letterSpacing
  }
  context.direction = painter.font.direction
  context.textAlign =
    node.anchor === 'middle' ? 'center' : (node.anchor ?? 'start')
  context.textBaseline =
    node.baseline === 'middle'
      ? 'middle'
      : node.baseline === 'hanging'
        ? 'hanging'
        : 'alphabetic'
  const fill = resolvePaint(painter, state.fill, null)
  if (fill) {
    context.globalAlpha = state.opacity * state.fillOpacity
    context.fillStyle = fill
    context.fillText(node.text, 0, 0)
  }
  const stroke = resolveStrokePaint(painter, state, null)
  if (stroke) {
    configureStroke(context, state, stroke)
    context.strokeText(node.text, 0, 0)
  }
}

function resolveStyle(parent: PaintState, style: SceneStyle | undefined) {
  if (!style) return parent
  return {
    fill: style.fill === undefined ? parent.fill : paintValue(style.fill),
    fillOpacity: style.fillOpacity ?? parent.fillOpacity,
    stroke:
      style.stroke === undefined ? parent.stroke : paintValue(style.stroke),
    strokeOpacity: style.strokeOpacity ?? parent.strokeOpacity,
    strokeWidth: style.strokeWidth ?? parent.strokeWidth,
    opacity: parent.opacity * (style.opacity ?? 1),
    lineCap: style.lineCap ?? parent.lineCap,
    lineJoin: resolveLineJoin(style.lineJoin) ?? parent.lineJoin,
    strokeDasharray: style.strokeDasharray ?? parent.strokeDasharray,
  } satisfies PaintState
}

function paintValue(value: string): string | null {
  return value === 'none' ? null : value
}

function resolveLineJoin(
  value: SceneStyle['lineJoin'],
): CanvasLineJoin | undefined {
  if (value === 'arcs') return 'round'
  if (value === 'miter-clip') return 'miter'
  return value
}

function resolvePaint(
  painter: ScenePainter,
  value: string | null,
  bounds: ChartBounds | null,
): string | CanvasGradient | null {
  if (!value) return null
  const match = /^url\(#([^)]+)\)$/.exec(value)
  if (!match) return painter.resolver.resolve(value)
  const gradient = painter.scene.gradients.find(
    (candidate) => candidate.id === match[1],
  )
  if (!gradient) return null
  if (gradient.type === 'radial') {
    if (!bounds) {
      throw new Error(
        `Canvas gradient "${gradient.id}" requires geometry with measurable bounds.`,
      )
    }
    throw new Error(
      `Canvas radial gradient "${gradient.id}" is supported for fills only.`,
    )
  }
  if (!bounds) {
    throw new Error(
      `Canvas gradient "${gradient.id}" requires geometry with measurable bounds.`,
    )
  }
  const x = clampUnit(gradient.x1 ?? 0)
  const y = clampUnit(gradient.y1 ?? 1)
  const dx = clampUnit(gradient.x2 ?? 0) - x
  const dy = clampUnit(gradient.y2 ?? 0) - y
  const x0 = bounds.x + x * bounds.width
  const y0 = bounds.y + y * bounds.height
  let deltaX = dx * bounds.width
  let deltaY = dy * bounds.height
  if (
    bounds.width &&
    bounds.height &&
    dx &&
    dy &&
    bounds.width !== bounds.height
  ) {
    // Transform the gradient normal, not just its endpoints. Nonuniform bounds
    // scaling changes the direction perpendicular to equal-color lines.
    const scale = Math.min(bounds.width, bounds.height)
    const nx = dx * (scale / bounds.width)
    const ny = dy * (scale / bounds.height)
    const normal = Math.hypot(nx, ny)
    const distance = Math.hypot(dx, dy)
    const length = (distance / normal) * distance
    deltaX = (nx / normal) * length * scale
    deltaY = (ny / normal) * length * scale
  }
  const canvasGradient = painter.context.createLinearGradient(
    x0,
    y0,
    x0 + deltaX,
    y0 + deltaY,
  )
  for (const stop of resolveGradientStops(painter, gradient.stops)) {
    canvasGradient.addColorStop(stop.offset, stop.color)
  }
  return canvasGradient
}

function resolveRadialFill(
  painter: ScenePainter,
  value: string | null,
  bounds: ChartBounds | null,
): RadialFillPaint | null {
  const gradient = referencedGradient(painter, value)
  if (!gradient || gradient.type !== 'radial') return null
  if (!bounds) {
    throw new Error(
      `Canvas gradient "${gradient.id}" requires geometry with measurable bounds.`,
    )
  }
  return { gradient, bounds }
}

function rejectRadialStroke(painter: ScenePainter, value: string | null): void {
  const gradient = referencedGradient(painter, value)
  if (gradient?.type !== 'radial') return
  throw new Error(
    `Canvas radial gradient "${gradient.id}" is supported for fills only.`,
  )
}

function referencedGradient(painter: ScenePainter, value: string | null) {
  if (!value) return null
  const match = /^url\(#([^)]+)\)$/.exec(value)
  if (!match) return null
  return (
    painter.scene.gradients.find((candidate) => candidate.id === match[1]) ??
    null
  )
}

function fillObjectBoundingBoxRadial(
  painter: ScenePainter,
  state: PaintState,
  paint: RadialFillPaint,
  target: FillTarget,
): void {
  const bounds = normalizePaintBounds(paint.bounds)
  if (!bounds || bounds.width === 0 || bounds.height === 0) return

  const { gradient } = paint
  const cx = clampUnit(gradient.cx ?? 0.5)
  const cy = clampUnit(gradient.cy ?? 0.5)
  const radius = clampUnit(gradient.r ?? 0.5)
  const fx = clampUnit(gradient.fx ?? cx)
  const fy = clampUnit(gradient.fy ?? cy)
  const stops = resolveGradientStops(painter, gradient.stops)
  if (!stops.length) return

  if (stops.length === 1 || (radius === 0 && fx === cx && fy === cy)) {
    painter.context.globalAlpha = state.opacity * state.fillOpacity
    painter.context.fillStyle = stops[stops.length - 1]!.color
    fillTarget(painter.context, target)
    return
  }
  if (radius === 0) return

  const { context } = painter
  context.save()
  try {
    clipTarget(context, target)
    context.transform(bounds.width, 0, 0, bounds.height, bounds.x, bounds.y)
    const canvasGradient = context.createRadialGradient(
      fx,
      fy,
      0,
      cx,
      cy,
      radius,
    )
    for (const stop of stops) {
      canvasGradient.addColorStop(stop.offset, stop.color)
    }
    context.globalAlpha = state.opacity * state.fillOpacity
    context.fillStyle = canvasGradient
    context.fillRect(0, 0, 1, 1)
  } finally {
    context.restore()
  }
}

function resolveGradientStops(
  painter: ScenePainter,
  stops: ChartScene['gradients'][number]['stops'],
): ResolvedGradientStop[] {
  const resolved: ResolvedGradientStop[] = []
  let minimumOffset = 0
  for (const stop of stops) {
    const offset = Math.max(minimumOffset, clampUnit(stop.offset))
    minimumOffset = offset
    const color = painter.resolver.resolve(stop.color)
    if (!color) continue
    resolved.push({
      offset,
      color:
        stop.opacity === undefined
          ? color
          : painter.resolver.withOpacity(color, stop.opacity),
    })
  }
  return resolved
}

function fillTarget(
  context: CanvasRenderingContext2D,
  target: FillTarget,
): void {
  if (target.path) {
    if (target.fillRule === undefined) context.fill(target.path)
    else context.fill(target.path, target.fillRule)
  } else if (target.fillRule === undefined) context.fill()
  else context.fill(target.fillRule)
}

function clipTarget(
  context: CanvasRenderingContext2D,
  target: FillTarget,
): void {
  if (target.path) {
    if (target.fillRule === undefined) context.clip(target.path)
    else context.clip(target.path, target.fillRule)
  } else if (target.fillRule === undefined) context.clip()
  else context.clip(target.fillRule)
}

function normalizePaintBounds(bounds: ChartBounds): ChartBounds | null {
  if (
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height)
  ) {
    return null
  }
  return {
    x: bounds.width < 0 ? bounds.x + bounds.width : bounds.x,
    y: bounds.height < 0 ? bounds.y + bounds.height : bounds.y,
    width: Math.abs(bounds.width),
    height: Math.abs(bounds.height),
  }
}

function clampUnit(value: number): number {
  if (Number.isNaN(value)) return 0
  return Math.max(0, Math.min(1, value))
}

function boundsForNode(node: Exclude<SceneNode, { kind: 'group' | 'label' }>) {
  switch (node.kind) {
    case 'rule':
      return boundsFromPoints([
        [node.x1, node.y1],
        [node.x2, node.y2],
      ])
    case 'polyline':
      return boundsFromPoints(node.points)
    case 'area':
      return node.polygons === undefined
        ? boundsFromPoints(node.points)
        : boundsFromPolygons(node.polygons)
    case 'dot':
      return {
        x: node.x - node.radius,
        y: node.y - node.radius,
        width: node.radius * 2,
        height: node.radius * 2,
      }
    case 'rect':
      return { x: node.x, y: node.y, width: node.width, height: node.height }
  }
}

function boundsFromPolygons(
  polygons: readonly ScenePolygon[],
): ChartBounds | null {
  return boundsFromPoints(polygons.flatMap((polygon) => polygon.flat()))
}

function boundsFromPoints(
  points: readonly (readonly [number, number])[],
): ChartBounds | null {
  if (!points.length) return null
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  }
}

function parseDasharray(value: string): number[] {
  if (!value || value === 'none') return []
  return value
    .split(/[,\s]+/)
    .map(Number)
    .filter((part) => Number.isFinite(part) && part >= 0)
}

function readFont(root: HTMLDivElement): FontState {
  const computed = root.ownerDocument.defaultView?.getComputedStyle(root)
  const size = Number.parseFloat(computed?.fontSize ?? '')
  return {
    family: computed?.fontFamily || 'sans-serif',
    size: Number.isFinite(size) && size > 0 ? size : 16,
    style: computed?.fontStyle || 'normal',
    weight: computed?.fontWeight || '400',
    stretch: normalizeFontStretch(computed?.fontStretch),
    direction:
      computed?.direction === 'rtl'
        ? 'rtl'
        : computed?.direction === 'ltr'
          ? 'ltr'
          : 'inherit',
    letterSpacing: computed?.letterSpacing || '0px',
  }
}

function normalizeFontStretch(value: string | undefined): CanvasFontStretch {
  if (
    value === 'ultra-condensed' ||
    value === 'extra-condensed' ||
    value === 'condensed' ||
    value === 'semi-condensed' ||
    value === 'normal' ||
    value === 'semi-expanded' ||
    value === 'expanded' ||
    value === 'extra-expanded' ||
    value === 'ultra-expanded'
  ) {
    return value
  }
  return 'normal'
}

class CanvasPaintResolver {
  readonly #root: HTMLDivElement
  readonly #probe: HTMLSpanElement
  readonly #cache = new Map<string, string>()

  constructor(root: HTMLDivElement) {
    this.#root = root
    this.#probe = root.ownerDocument.createElement('span')
    this.#probe.setAttribute('aria-hidden', 'true')
    Object.assign(this.#probe.style, {
      position: 'absolute',
      width: '0',
      height: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
      visibility: 'hidden',
    })
    root.append(this.#probe)
  }

  refresh(): void {
    this.#cache.clear()
  }

  resolve(value: string): string | null {
    if (value === 'none') return null
    const cached = this.#cache.get(value)
    if (cached) return cached
    this.#probe.style.color = ''
    this.#probe.style.color = value
    if (!this.#probe.style.color) {
      throw new TypeError(`Invalid Canvas paint: ${value}`)
    }
    const resolved =
      this.#root.ownerDocument.defaultView?.getComputedStyle(this.#probe)
        .color || value
    this.#cache.set(value, resolved)
    return resolved
  }

  withOpacity(color: string, opacity: number): string {
    const value = `color-mix(in srgb, ${color} ${Math.max(0, Math.min(1, opacity)) * 100}%, transparent)`
    return this.resolve(value) ?? 'transparent'
  }

  destroy(): void {
    this.#probe.remove()
    this.#cache.clear()
  }
}

function observeTheme(
  container: HTMLElement,
  requestRender: (force?: boolean) => void,
): MutationObserver | undefined {
  const Observer = container.ownerDocument.defaultView?.MutationObserver
  if (!Observer) return undefined
  const observer = new Observer(() => requestRender(true))
  let current: HTMLElement | null = container
  while (current) {
    observer.observe(current, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    })
    current = current.parentElement
  }
  return observer
}

function requiredContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('The Canvas renderer requires a Canvas 2D context.')
  }
  return context
}

function integer(value: number): string {
  return String(Math.max(0, Math.round(value)))
}
