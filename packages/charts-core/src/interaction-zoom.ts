import { syncChartLang } from './dom-lang'
import { select } from 'd3-selection'
import { zoom as createD3Zoom, zoomIdentity } from 'd3-zoom'
import { formatDefaultChartValue } from './format-internal'
import { createInteractionAxis } from './interaction-axis-internal'
import type { InteractionAxis } from './interaction-axis-internal'
import {
  cloneInteractionRange,
  normalizeInteractionRange,
  sameInteractionRange,
} from './interaction-range-internal'
import type { ControlledSignal } from './interaction-signal'
import type {
  ChartControl,
  ChartBounds,
  ChartHostControl,
  ChartScene,
} from './types'
import type {
  ChartHostControlExtension,
  ChartHostControlInstance,
} from './dom-types'
import type { D3ZoomEvent, ZoomTransform } from 'd3-zoom'

export type ZoomXValue = number | Date

export interface ZoomXWindow<TValue extends ZoomXValue> {
  readonly start: TValue
  readonly end: TValue
}

export type ZoomXSource = 'wheel' | 'pointer' | 'touch' | 'keyboard'
export type ZoomXAction = 'zoom' | 'pan' | 'reset'
export type ZoomXWheelActivation = 'focus' | 'modifier' | 'always'

export type ZoomXChange<TValue extends ZoomXValue> =
  | ZoomXChangeEvent<
      TValue,
      'preview',
      'wheel' | 'pointer' | 'touch',
      'zoom' | 'pan'
    >
  | ZoomXChangeEvent<TValue, 'commit', ZoomXSource, ZoomXAction>
  | ZoomXChangeEvent<TValue, 'cancel', ZoomXSource, 'zoom' | 'pan'>

interface ZoomXChangeEvent<
  TValue extends ZoomXValue,
  TType extends 'preview' | 'commit' | 'cancel',
  TSource extends ZoomXSource,
  TAction extends ZoomXAction,
> {
  readonly type: TType
  readonly value: ZoomXWindow<TValue>
  readonly origin: ZoomXWindow<TValue>
  readonly source: TSource
  readonly action: TAction
}

export interface ZoomXDescriptionContext<
  TValue extends ZoomXValue = ZoomXValue,
> {
  readonly window: ZoomXWindow<TValue>
  readonly startText: string
  readonly endText: string
  readonly wheelActivation: ZoomXWheelActivation
  readonly keyboard: boolean
}

export interface ZoomXOptions<TValue extends ZoomXValue> {
  id?: string
  window: ControlledSignal<ZoomXWindow<TValue>, ZoomXChange<TValue>>
  /** Full semantic x-domain available to pan and zoom. */
  extent: readonly [TValue, TValue]
  /** Minimum and maximum zoom factors relative to `extent`. */
  scaleExtent?: readonly [number, number]
  /** When wheel input may zoom or pan. Defaults to `focus`. */
  wheelActivation?: ZoomXWheelActivation
  keyboard?: boolean
  ariaLabel?: string
  ariaDescription?:
    string | ((context: ZoomXDescriptionContext<TValue>) => string)
  format?: (value: TValue) => string
  onActiveChange?: (active: boolean) => void
}

interface ZoomXControl<TValue extends ZoomXValue> extends ChartHostControl {
  readonly kind: 'zoom-x'
  readonly id: string
  readonly bounds: ChartBounds
  readonly width: number
  readonly height: number
  readonly axis: InteractionAxis<TValue>
  readonly window: ZoomXWindow<TValue>
  readonly extent: ZoomXWindow<TValue>
  readonly scaleExtent: readonly [number, number]
  readonly wheelActivation: ZoomXWheelActivation
  readonly keyboard: boolean
  readonly ariaLabel: string
  readonly ariaDescription?:
    string | ((context: ZoomXDescriptionContext<TValue>) => string)
  readonly format: (value: TValue) => string
  readonly change: (
    value: ZoomXWindow<TValue>,
    reason: ZoomXChange<TValue>,
  ) => void
  readonly activeChange?: (active: boolean) => void
}

const defaultId = 'zoom-x'
const defaultAriaLabel = 'Zoomable horizontal chart region'
const defaultWheelActivation: ZoomXWheelActivation = 'focus'

/**
 * Controls a continuous x-domain with configurable wheel activation, pan,
 * touch, and keyboard input. The application owns the accepted semantic
 * window.
 */
export function zoomX<TValue extends ZoomXValue>(
  options: ZoomXOptions<TValue>,
): ChartControl<TValue, any> {
  const id = options.id?.trim() || defaultId
  if (options.id !== undefined && !options.id.trim()) {
    throw new TypeError('zoomX id cannot be empty')
  }
  const scaleExtent = resolveScaleExtent(options.scaleExtent)
  const wheelActivation = resolveWheelActivation(options.wheelActivation)

  return {
    id,
    resolve(context) {
      assertWindowKinds(options.window.value, options.extent)
      const axis = createInteractionAxis<TValue>({
        axis: 'x',
        scale: context.scales.x,
        extent: [context.chart.x, context.chart.x + context.chart.width],
        sample: options.window.value.start,
      })
      const extent = normalizeInteractionRange(axis, {
        start: options.extent[0],
        end: options.extent[1],
      }) as ZoomXWindow<TValue>
      if (axis.layoutKey(extent.start) === axis.layoutKey(extent.end)) {
        throw new TypeError('zoomX extent must contain two distinct values')
      }
      const input = normalizeInteractionRange(
        axis,
        options.window.value,
      ) as ZoomXWindow<TValue>
      const window = constrainWindow(axis, input, extent, scaleExtent)
      const control: ZoomXControl<TValue> = {
        kind: 'zoom-x',
        key: id,
        id,
        extension: zoomXControlExtension,
        bounds: context.chart,
        width: context.width,
        height: context.height,
        axis,
        window,
        extent,
        scaleExtent,
        wheelActivation,
        keyboard: options.keyboard !== false,
        ariaLabel: options.ariaLabel ?? defaultAriaLabel,
        ariaDescription: options.ariaDescription,
        format:
          options.format ??
          ((value: TValue) => formatDefaultChartValue(value, context.locale)),
        change(value, reason) {
          options.window.onChange(cloneWindow(value), {
            reason: cloneChange(reason),
          })
        },
        activeChange: options.onActiveChange,
      }
      return { controls: [control] }
    },
  }
}

const zoomXControlExtension: ChartHostControlExtension = {
  id: 'zoom-x',
  create: createZoomXControl,
}

function createZoomXControl({
  container,
  surface,
}: Parameters<
  ChartHostControlExtension['create']
>[0]): ChartHostControlInstance {
  const namespace = 'http://www.w3.org/2000/svg'
  const root = container.ownerDocument.createElementNS(namespace, 'svg')
  const hitTarget = container.ownerDocument.createElementNS(namespace, 'rect')
  root.append(hitTarget)
  Object.assign(root.style, {
    position: 'absolute',
    inset: '0',
    zIndex: '1',
    width: '100%',
    height: '100%',
    overflow: 'visible',
    pointerEvents: 'none',
  })
  const setTarget = (name: string, value: string) =>
    hitTarget.setAttribute(name, value)
  setTarget('fill', 'transparent')
  setTarget('pointer-events', 'all')
  setTarget('vector-effect', 'non-scaling-stroke')
  hitTarget.style.outline = 'none'

  const selection = select<SVGRectElement, unknown>(hitTarget)
  const behavior = createD3Zoom<SVGRectElement, unknown>()
    .touchable(true)
    .clickDistance(3)
    .filter(filterD3Input)
    .on('start.chart-zoom-x', handleD3Start)
    .on('zoom.chart-zoom-x', handleD3Zoom)
    .on('end.chart-zoom-x', handleD3End)

  let control: ZoomXControl<ZoomXValue> | undefined
  let scene: ChartScene | undefined
  let active = false
  let syncing = false
  let destroying = false
  let lastAction: 'none' | ZoomXAction = 'none'
  let wheelCaptured = false
  let wheelTimer: ReturnType<typeof setTimeout> | undefined
  let wheelOrigin: ZoomXWindow<ZoomXValue> | undefined
  let wheelValue: ZoomXWindow<ZoomXValue> | undefined
  let wheelAction: 'zoom' | 'pan' | undefined
  let gestureControl: ZoomXControl<ZoomXValue> | undefined
  let gestureOrigin: ZoomXWindow<ZoomXValue> | undefined
  let gestureValue: ZoomXWindow<ZoomXValue> | undefined
  let gestureAction: 'zoom' | 'pan' = 'pan'
  let gestureSource: 'pointer' | 'touch' = 'pointer'
  let gestureActive = false
  let gestureChanged = false
  let gestureCancelled = false
  let cancelEmitted = false
  let gestureResyncWindow: ZoomXWindow<ZoomXValue> | undefined
  let activeView: (Window & typeof globalThis) | undefined

  hitTarget.addEventListener('pointerdown', handlePointerDown)
  hitTarget.addEventListener('pointercancel', handlePointerCancel, true)
  hitTarget.addEventListener('focus', handleFocus)
  hitTarget.addEventListener('blur', handleBlur)
  hitTarget.addEventListener('wheel', observeWheel, { capture: true })
  hitTarget.addEventListener('wheel', handleWheel, { passive: false })
  hitTarget.addEventListener('keydown', handleKeyDown)

  return {
    update(nextControl, nextScene) {
      const next = asZoomXControl(nextControl)
      const interacting = gestureActive && !gestureCancelled
      const diverged = (value: ZoomXWindow<ZoomXValue>) =>
        !sameInteractionRange(next.axis, next.window, value)
      const gestureDiverged =
        interacting &&
        ((gestureControl &&
          (next.width !== gestureControl.width ||
            next.height !== gestureControl.height)) ||
          (gestureChanged
            ? !gestureValue || diverged(gestureValue)
            : control && diverged(control.window)))
      const abortPointerGesture = gestureDiverged && gestureSource === 'pointer'
      const preserveGestureFrame =
        interacting && !gestureDiverged && gestureControl
      const wheelDiverged = wheelValue && diverged(wheelValue)
      control = next
      scene = nextScene
      syncChartLang(root, nextScene.locale)
      if (gestureDiverged) abortGesture(next.window)
      else if (gestureResyncWindow) {
        gestureResyncWindow = cloneWindow(next.window)
      }
      if (wheelDiverged) clearWheel()
      root.dataset.chartZoom = next.id
      root.setAttribute('viewBox', `0 0 ${next.width} ${next.height}`)
      root.setAttribute('width', '100%')
      root.setAttribute('height', '100%')
      hitTarget.dataset.chartZoomSurface = next.id
      for (const key of ['x', 'y', 'width', 'height'] as const)
        setTarget(key, String(next.bounds[key]))
      setTarget('aria-label', next.ariaLabel)
      setTarget('aria-description', zoomDescription(next))
      if (next.keyboard) {
        setTarget('role', 'application')
        setTarget('tabindex', '0')
        setTarget('aria-keyshortcuts', 'ArrowLeft ArrowRight + - Home Escape')
      } else {
        hitTarget.removeAttribute('role')
        setTarget('tabindex', '-1')
        hitTarget.removeAttribute('aria-keyshortcuts')
      }
      if (!root.isConnected || root.parentElement !== container) {
        container.append(root)
      }

      configureBehavior(preserveGestureFrame || next)
      if (!preserveGestureFrame) syncTransform(next.window)
      if (abortPointerGesture) endMouseGesture()
      updatePresentation()
    },
    contains(target) {
      return Boolean(target && root.contains(target as Node))
    },
    destroy() {
      destroying = true
      clearWheel()
      if (gestureActive && gestureSource === 'pointer') endMouseGesture()
      hitTarget.removeEventListener('pointerdown', handlePointerDown)
      hitTarget.removeEventListener('pointercancel', handlePointerCancel, true)
      hitTarget.removeEventListener('focus', handleFocus)
      hitTarget.removeEventListener('blur', handleBlur)
      hitTarget.removeEventListener('wheel', observeWheel, true)
      hitTarget.removeEventListener('wheel', handleWheel)
      hitTarget.removeEventListener('keydown', handleKeyDown)
      selection.on('.zoom', null)
      if (active) {
        active = false
        control?.activeChange?.(false)
      }
      root.remove()
      control = undefined
      scene = undefined
      gestureActive = false
      activeView = undefined
    },
  }

  function filterD3Input(event: Event) {
    if (!active || event.type === 'wheel' || event.type === 'dblclick') {
      return false
    }
    return !('button' in event) || Number(event.button) === 0
  }

  function handlePointerDown() {
    hitTarget.focus()
  }

  function handlePointerCancel() {
    if (gestureActive) cancelGesture(gestureSource)
  }

  function handleFocus() {
    setActive(true)
  }

  function handleBlur() {
    if (gestureActive) cancelGesture(gestureSource)
    else if (wheelTimer) finishWheel('cancel', 'wheel')
    setActive(false)
  }

  function setActive(next: boolean) {
    if (active === next) return
    active = next
    updatePresentation()
    control?.activeChange?.(next)
  }

  function observeWheel() {
    wheelCaptured = false
    updatePresentation()
  }

  function handleWheel(event: WheelEvent) {
    if (!control || !scene) return
    if (!wheelInputEnabled(control.wheelActivation, event, active)) return
    const vertical = Math.abs(event.deltaY) >= Math.abs(event.deltaX)
    const rawDelta = vertical ? event.deltaY : event.deltaX
    if (!rawDelta) return
    const anchor = surface.clientToScene?.(scene, event.clientX, event.clientY)
    if (!anchor || !containsPoint(control.bounds, anchor.x, anchor.y)) return

    event.preventDefault()
    wheelCaptured = true
    const action = vertical ? 'zoom' : 'pan'
    if (wheelAction && wheelAction !== action) commitWheel()
    if (!wheelOrigin || !wheelValue) {
      wheelOrigin = cloneWindow(control.window)
      wheelValue = cloneWindow(control.window)
      wheelAction = action
    }
    const delta =
      rawDelta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1)
    const next = vertical
      ? zoomWindow(control, wheelValue, anchor.x, 2 ** (delta / 240))
      : panWindow(control, wheelValue, (delta / 880) * control.bounds.width)
    lastAction = action
    updatePresentation()
    if (!sameInteractionRange(control.axis, next, wheelValue)) {
      wheelValue = cloneWindow(next)
      emit({
        type: 'preview',
        value: next,
        origin: wheelOrigin,
        source: 'wheel',
        action,
      })
    }
    if (!wheelOrigin || !wheelValue || !wheelAction) return
    if (wheelTimer) clearTimeout(wheelTimer)
    wheelTimer = setTimeout(commitWheel, 150)
  }

  function commitWheel() {
    finishWheel('commit', 'wheel')
  }
  function finishWheel(type: 'commit' | 'cancel', source: ZoomXSource) {
    const origin = wheelOrigin
    const value = type === 'commit' ? wheelValue : origin
    const action = wheelAction
    clearWheel()
    if (origin && value && action) emit({ type, value, origin, source, action })
  }

  function clearWheel() {
    if (wheelTimer) clearTimeout(wheelTimer)
    wheelTimer = undefined
    wheelOrigin = undefined
    wheelValue = undefined
    wheelAction = undefined
  }

  function handleD3Start(event: D3ZoomEvent<SVGRectElement, unknown>) {
    if (syncing || destroying || !control || !event.sourceEvent) return
    gestureActive = true
    gestureChanged = false
    gestureCancelled = false
    cancelEmitted = false
    gestureResyncWindow = undefined
    gestureControl = control
    gestureOrigin = cloneWindow(control.window)
    gestureValue = cloneWindow(control.window)
    gestureSource = isTouchEvent(event.sourceEvent) ? 'touch' : 'pointer'
    gestureAction = touchCount(event.sourceEvent) > 1 ? 'zoom' : 'pan'
    activeView = eventView(event.sourceEvent)
  }

  function handleD3Zoom(event: D3ZoomEvent<SVGRectElement, unknown>) {
    if (
      syncing ||
      destroying ||
      gestureCancelled ||
      !gestureActive ||
      !control ||
      !gestureOrigin
    ) {
      return
    }
    if (touchCount(event.sourceEvent) > 1) gestureAction = 'zoom'
    const frame = gestureControl ?? control
    const next = windowFromTransform(frame, event.transform)
    if (gestureValue && sameInteractionRange(frame.axis, next, gestureValue))
      return
    gestureValue = cloneWindow(next)
    gestureChanged = true
    lastAction = gestureAction
    updatePresentation()
    emit({
      type: 'preview',
      value: next,
      origin: gestureOrigin,
      source: gestureSource,
      action: gestureAction,
    })
  }

  function handleD3End(event: D3ZoomEvent<SVGRectElement, unknown>) {
    if (syncing || destroying || !gestureActive || !control) return
    if (event.sourceEvent?.type === 'touchcancel') {
      gestureCancelled = true
    }
    if (gestureCancelled) {
      if (!cancelEmitted) emitGestureCancel(gestureSource)
      const resyncWindow = gestureResyncWindow ?? gestureOrigin
      configureBehavior(control)
      if (resyncWindow) syncTransform(resyncWindow)
      resetGesture()
      return
    }
    const origin = gestureOrigin
    const value = gestureValue
    const source = gestureSource
    const action = gestureAction
    const changed = gestureChanged
    configureBehavior(control)
    syncTransform(control.window)
    resetGesture()
    if (changed && origin && value)
      emit({ type: 'commit', value, origin, source, action })
  }

  function cancelGesture(source: ZoomXSource) {
    if (!gestureActive || !gestureOrigin || gestureCancelled) return
    gestureCancelled = true
    gestureResyncWindow = undefined
    syncTransform(gestureOrigin)
    emitGestureCancel(source)
    if (gestureSource === 'pointer') endMouseGesture()
  }

  function abortGesture(window: ZoomXWindow<ZoomXValue>) {
    gestureCancelled = true
    cancelEmitted = true
    gestureValue = undefined
    gestureResyncWindow = cloneWindow(window)
  }

  function emitGestureCancel(source: ZoomXSource) {
    if (!gestureOrigin || cancelEmitted) return
    cancelEmitted = true
    const origin = gestureOrigin
    emit({
      type: 'cancel',
      value: origin,
      origin,
      source,
      action: gestureAction,
    })
  }

  function endMouseGesture() {
    if (!activeView) return
    const end = select(activeView).on('mouseup.zoom') as
      ((this: Window, event: MouseEvent) => void) | undefined
    if (!end) return
    const event = new activeView.MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(event, 'view', { value: activeView })
    end.call(activeView, event)
  }

  function resetGesture() {
    gestureControl = undefined
    gestureOrigin = undefined
    gestureValue = undefined
    gestureAction = 'pan'
    gestureSource = 'pointer'
    gestureActive = false
    gestureChanged = false
    gestureCancelled = false
    cancelEmitted = false
    gestureResyncWindow = undefined
    activeView = undefined
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (!gestureActive && !wheelTimer) return
      event.preventDefault()
      event.stopPropagation()
      if (gestureActive) cancelGesture('keyboard')
      else finishWheel('cancel', 'keyboard')
      return
    }
    if (!control?.keyboard) return
    let next: ZoomXWindow<ZoomXValue> | undefined
    let action: ZoomXAction | undefined
    const { key } = event
    if (key === '+' || key === '=' || key === '-') {
      next = zoomWindow(
        control,
        control.window,
        control.bounds.x + control.bounds.width / 2,
        key === '-' ? 2 : 0.5,
      )
      action = 'zoom'
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      next = panWindow(
        control,
        control.window,
        control.bounds.width * (key === 'ArrowLeft' ? -0.125 : 0.125),
      )
      action = 'pan'
    } else if (event.key === 'Home') {
      next = cloneWindow(control.extent)
      action = 'reset'
    }
    if (!next || !action) return
    event.preventDefault()
    event.stopPropagation()
    lastAction = action
    updatePresentation()
    if (sameInteractionRange(control.axis, next, control.window)) return
    const origin = cloneWindow(control.window)
    emit({
      type: 'commit',
      value: next,
      origin,
      source: 'keyboard',
      action,
    })
  }

  function syncTransform(window: ZoomXWindow<ZoomXValue>) {
    if (!control) return
    syncing = true
    selection.call(behavior.transform, transformForWindow(control, window))
    syncing = false
  }

  function configureBehavior(frame: ZoomXControl<ZoomXValue>) {
    const { x, y, width, height } = frame.bounds
    const extent: [[number, number], [number, number]] = [
      [x, y],
      [x + width, y + height],
    ]
    behavior
      .extent(extent)
      .translateExtent(extent)
      .scaleExtent([...frame.scaleExtent])
    selection.call(behavior)
    selection.on('dblclick.zoom', null)
  }

  function emit(reason: ZoomXChange<ZoomXValue>) {
    control?.change(reason.value, reason)
  }

  function updatePresentation() {
    hitTarget.dataset.zoomActive = String(active)
    hitTarget.dataset.zoomWheelCaptured = String(wheelCaptured)
    hitTarget.dataset.zoomLastAction = lastAction
    hitTarget.style.touchAction = active ? 'none' : 'pan-y'
    setTarget('stroke', active ? 'currentColor' : 'transparent')
    setTarget('stroke-width', '3')
    setTarget('stroke-dasharray', '6 4')
  }
}

function asZoomXControl(control: ChartHostControl): ZoomXControl<ZoomXValue> {
  if (!('kind' in control) || control.kind !== 'zoom-x') {
    throw new TypeError('Expected a horizontal zoom control')
  }
  return control as ZoomXControl<ZoomXValue>
}

function windowFromTransform<TValue extends ZoomXValue>(
  control: ZoomXControl<TValue>,
  nextTransform: ZoomTransform,
) {
  const currentTransform = transformForWindow(control, control.window)
  const left = control.bounds.x
  const right = left + control.bounds.width
  return constrainPositions(
    control.axis,
    control.extent,
    control.scaleExtent,
    currentTransform.applyX(nextTransform.invertX(left)),
    currentTransform.applyX(nextTransform.invertX(right)),
  )
}

function transformForWindow<TValue extends ZoomXValue>(
  control: ZoomXControl<TValue>,
  window: ZoomXWindow<TValue>,
) {
  const left = control.bounds.x
  const right = left + control.bounds.width
  const extentStart = control.axis.position(control.extent.start)
  const extentEnd = control.axis.position(control.extent.end)
  const baseStart = extentEnd > extentStart ? left : right
  const fullScale = Math.abs(extentEnd - extentStart) / control.bounds.width
  const fullTranslate = extentStart - fullScale * baseStart
  const current = zoomIdentity.translate(fullTranslate, 0).scale(fullScale)
  const windowStart = current.invertX(control.axis.position(window.start))
  const windowEnd = current.invertX(control.axis.position(window.end))
  const outputStart = windowEnd > windowStart ? left : right
  const outputEnd = windowEnd > windowStart ? right : left
  const scale = (outputEnd - outputStart) / (windowEnd - windowStart)
  const translate = outputStart - scale * windowStart
  return zoomIdentity.translate(translate, 0).scale(scale)
}

function zoomWindow<TValue extends ZoomXValue>(
  control: ZoomXControl<TValue>,
  window: ZoomXWindow<TValue>,
  anchor: number,
  factor: number,
) {
  const start = control.axis.position(window.start)
  const end = control.axis.position(window.end)
  return constrainPositions(
    control.axis,
    control.extent,
    control.scaleExtent,
    anchor + (start - anchor) * factor,
    anchor + (end - anchor) * factor,
  )
}

function panWindow<TValue extends ZoomXValue>(
  control: ZoomXControl<TValue>,
  window: ZoomXWindow<TValue>,
  delta: number,
) {
  return constrainPositions(
    control.axis,
    control.extent,
    control.scaleExtent,
    control.axis.position(window.start) + delta,
    control.axis.position(window.end) + delta,
  )
}

function constrainWindow<TValue extends ZoomXValue>(
  axis: InteractionAxis<TValue>,
  window: ZoomXWindow<TValue>,
  extent: ZoomXWindow<TValue>,
  scaleExtent: readonly [number, number],
) {
  const constrained = constrainPositions(
    axis,
    extent,
    scaleExtent,
    axis.position(window.start),
    axis.position(window.end),
  )
  return sameMappedWindow(axis, constrained, window)
    ? cloneWindow(window)
    : constrained
}

function constrainPositions<TValue extends ZoomXValue>(
  axis: InteractionAxis<TValue>,
  extent: ZoomXWindow<TValue>,
  scaleExtent: readonly [number, number],
  first: number,
  second: number,
): ZoomXWindow<TValue> {
  const extentStart = axis.position(extent.start)
  const extentEnd = axis.position(extent.end)
  const direction = Math.sign(extentEnd - extentStart)
  const fullSpan = Math.abs(extentEnd - extentStart)
  if (!direction || !Number.isFinite(fullSpan)) {
    throw new TypeError('zoomX extent must map to a finite non-zero span')
  }
  let start = direction * (first - extentStart)
  let end = direction * (second - extentStart)
  if (start > end) [start, end] = [end, start]
  const minimumSpan = fullSpan / scaleExtent[1]
  const maximumSpan = fullSpan / scaleExtent[0]
  let span = Math.max(minimumSpan, Math.min(maximumSpan, end - start))
  if (!Number.isFinite(span) || span <= 0) {
    throw new TypeError('zoomX window must map to a finite non-zero span')
  }
  const center = (start + end) / 2
  start = center - span / 2
  end = center + span / 2
  if (start < 0) {
    end -= start
    start = 0
  }
  if (end > fullSpan) {
    start -= end - fullSpan
    end = fullSpan
  }
  start = Math.max(0, start)
  end = Math.min(fullSpan, end)
  span = end - start
  if (span <= 0) {
    throw new TypeError('zoomX window must overlap its extent')
  }
  return normalizeInteractionRange(axis, {
    start: axis.invert(extentStart + direction * start),
    end: axis.invert(extentStart + direction * end),
  }) as ZoomXWindow<TValue>
}

function resolveScaleExtent(
  input: readonly [number, number] | undefined,
): readonly [number, number] {
  const minimum = input?.[0] ?? 1
  const maximum = input?.[1] ?? Number.POSITIVE_INFINITY
  if (minimum !== 1) {
    throw new TypeError('zoomX scaleExtent must start at 1')
  }
  if (typeof maximum !== 'number' || !(maximum >= minimum)) {
    throw new TypeError(
      'zoomX scaleExtent maximum must be at least 1 or Infinity',
    )
  }
  return [minimum, maximum]
}

function assertWindowKinds<TValue extends ZoomXValue>(
  window: ZoomXWindow<TValue>,
  extent: readonly [TValue, TValue],
) {
  const temporal = window.start instanceof Date
  for (const value of [window.start, window.end, ...extent]) {
    if (
      temporal
        ? !(value instanceof Date && Number.isFinite(value.getTime()))
        : !Number.isFinite(value)
    ) {
      throw new TypeError(
        'zoomX window and extent must use one finite numeric or temporal value type',
      )
    }
  }
}

function sameMappedWindow<TValue extends ZoomXValue>(
  axis: InteractionAxis<TValue>,
  left: ZoomXWindow<TValue>,
  right: ZoomXWindow<TValue>,
) {
  return (
    Math.abs(axis.position(left.start) - axis.position(right.start)) < 1e-6 &&
    Math.abs(axis.position(left.end) - axis.position(right.end)) < 1e-6
  )
}

function cloneWindow<TValue extends ZoomXValue>(
  window: ZoomXWindow<TValue>,
): ZoomXWindow<TValue> {
  return cloneInteractionRange(window) as ZoomXWindow<TValue>
}

function cloneChange<TValue extends ZoomXValue>(
  change: ZoomXChange<TValue>,
): ZoomXChange<TValue> {
  return {
    ...change,
    value: cloneWindow(change.value),
    origin: cloneWindow(change.origin),
  }
}

function zoomDescription(control: ZoomXControl<ZoomXValue>) {
  const { ariaDescription, wheelActivation, keyboard } = control
  if (typeof ariaDescription === 'string') return ariaDescription
  const startText = control.format(control.window.start)
  const endText = control.format(control.window.end)
  if (ariaDescription)
    return ariaDescription({
      window: cloneWindow(control.window),
      startText,
      endText,
      wheelActivation,
      keyboard,
    })

  const wheelPrefix =
    wheelActivation === 'modifier'
      ? 'Hold Control or Command while using'
      : wheelActivation === 'always'
        ? 'Use'
        : 'Focus before using'
  const pointerInstructions = `${startText} to ${endText}. ${wheelPrefix} a vertical wheel to zoom or a horizontal wheel to pan. Drag to pan.`
  return keyboard
    ? `${pointerInstructions} Use plus, minus, arrow keys, or Home.`
    : pointerInstructions
}

function resolveWheelActivation(
  activation: ZoomXWheelActivation | undefined,
): ZoomXWheelActivation {
  if (activation === undefined) return defaultWheelActivation
  if (
    activation !== 'focus' &&
    activation !== 'modifier' &&
    activation !== 'always'
  ) {
    throw new TypeError(
      'zoomX wheelActivation must be "focus", "modifier", or "always"',
    )
  }
  return activation
}

function wheelInputEnabled(
  activation: ZoomXWheelActivation,
  event: WheelEvent,
  active: boolean,
) {
  if (activation === 'always') return true
  if (activation === 'modifier') return event.ctrlKey || event.metaKey
  return active
}

function isTouchEvent(event: unknown): event is { touches: unknown } {
  return !!event && typeof event === 'object' && 'touches' in event
}

function touchCount(event: unknown) {
  if (!isTouchEvent(event)) return 0
  const touches = event.touches
  return touches && typeof touches === 'object' && 'length' in touches
    ? Number(touches.length)
    : 0
}

function eventView(source: unknown): (Window & typeof globalThis) | undefined {
  if (!source || typeof source !== 'object' || !('view' in source)) return
  const view = source.view
  return view && typeof view === 'object' && 'document' in view
    ? (view as Window & typeof globalThis)
    : undefined
}

function containsPoint(bounds: ChartBounds, x: number, y: number) {
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  )
}
