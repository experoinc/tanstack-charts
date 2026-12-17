import { estimateSceneText, logicalTextAnchorOffset } from './guide-layout'
import type {
  ChartTextMeasurer,
  ChartTextMeasureOptions,
  ChartTextMetrics,
  ChartTextTypography,
} from './types'

interface FontStyle {
  family: string
  style: string
  stretch: CanvasFontStretch
  weight: string
  direction: CanvasDirection
  letterSpacing: number
  locale: string | undefined
}

export interface DomTextMeasurer {
  measureText: ChartTextMeasurer
  typography: (locale?: string) => ChartTextTypography
  refresh: () => boolean
  invalidate: () => void
}

export function createDomTextMeasurer(container: HTMLElement): DomTextMeasurer {
  const view = container.ownerDocument.defaultView
  const CanvasContext = view?.CanvasRenderingContext2D
  const context = CanvasContext
    ? container.ownerDocument.createElement('canvas').getContext('2d')
    : null
  let style = readFontStyle()
  let signature = fontSignature(style)
  const cache = new Map<string, ChartTextMetrics>()

  return {
    measureText(text, options) {
      if (!context) return estimateSceneText(text, options)
      const key = `${signature}\u0000${options.fontSize}\u0000${options.fontWeight ?? ''}\u0000${options.fontFamily}\u0000${options.fontStyle}\u0000${options.fontStretch}\u0000${options.letterSpacing}\u0000${options.direction}\u0000${options.locale ?? ''}\u0000${options.fontScale}\u0000${options.anchor}\u0000${options.baseline}\u0000${text}`
      const cached = cache.get(key)
      if (cached) return cached

      configureContext(context, style.weight, options)
      const measured = context.measureText(text)
      const metrics = paintedBounds(measured, options)
      cache.set(key, metrics)
      return metrics
    },
    typography(locale) {
      return {
        fontFamily: style.family,
        fontStyle: style.style,
        fontStretch: style.stretch,
        letterSpacing: style.letterSpacing,
        direction: style.direction,
        locale: locale?.trim() || style.locale,
      }
    },
    refresh() {
      const nextStyle = readFontStyle()
      const nextSignature = fontSignature(nextStyle)
      if (nextSignature === signature) return false
      style = nextStyle
      signature = nextSignature
      cache.clear()
      return true
    },
    invalidate() {
      cache.clear()
    },
  }

  function readFontStyle(): FontStyle {
    const computed = view?.getComputedStyle(container)
    return {
      family: computed?.fontFamily || 'sans-serif',
      style: computed?.fontStyle || 'normal',
      stretch: normalizeFontStretch(computed?.fontStretch),
      weight: computed?.fontWeight || '400',
      direction:
        computed?.direction === 'rtl'
          ? 'rtl'
          : computed?.direction === 'ltr'
            ? 'ltr'
            : 'inherit',
      letterSpacing: finiteCssPixels(computed?.letterSpacing),
      locale: inheritedLocale(container),
    }
  }
}

function inheritedLocale(container: HTMLElement) {
  const lang = container.closest?.('[lang]')?.getAttribute('lang')?.trim()
  if (!lang) return undefined
  try {
    return Intl.getCanonicalLocales(lang)[0]
  } catch {
    return undefined
  }
}

function configureContext(
  context: CanvasRenderingContext2D,
  defaultWeight: string,
  options: ChartTextMeasureOptions,
): void {
  const fontScale = positiveFinite(options.fontScale, 1)
  const fontSize = options.fontSize * fontScale
  const weight = options.fontWeight ?? defaultWeight
  context.font = [
    options.fontStyle,
    weight,
    `${fontSize}px`,
    options.fontFamily,
  ].join(' ')
  if ('fontStretch' in context) {
    context.fontStretch = normalizeFontStretch(options.fontStretch)
  }
  context.textAlign = options.anchor === 'middle' ? 'center' : options.anchor
  context.textBaseline =
    options.baseline === 'auto' ? 'alphabetic' : options.baseline
  context.direction = options.direction
  if ('letterSpacing' in context) {
    context.letterSpacing = `${options.letterSpacing * fontScale}px`
  }
}

function paintedBounds(
  measured: TextMetrics,
  options: ChartTextMeasureOptions,
): ChartTextMetrics {
  const fontSize = options.fontSize * positiveFinite(options.fontScale, 1)
  const left = measured.actualBoundingBoxLeft
  const right = measured.actualBoundingBoxRight
  const ascent = measured.actualBoundingBoxAscent
  const descent = measured.actualBoundingBoxDescent
  if (
    [left, right, ascent, descent].every((value) => Number.isFinite(value)) &&
    (left + right > 0 || measured.width === 0) &&
    (ascent + descent > 0 || measured.width === 0)
  ) {
    return {
      x: -left,
      y: -ascent,
      width: left + right,
      height: ascent + descent,
    }
  }

  const width = Number.isFinite(measured.width)
    ? Math.max(0, measured.width)
    : 0
  const x = logicalTextAnchorOffset(width, options.anchor, options.direction)
  const y =
    options.baseline === 'middle'
      ? -fontSize / 2
      : options.baseline === 'hanging'
        ? 0
        : -fontSize * 0.8
  return { x, y, width, height: fontSize }
}

function fontSignature(style: FontStyle): string {
  return Object.values(style).join('\u0000')
}

const stretches: readonly CanvasFontStretch[] = [
  'ultra-condensed',
  'extra-condensed',
  'condensed',
  'semi-condensed',
  'normal',
  'semi-expanded',
  'expanded',
  'extra-expanded',
  'ultra-expanded',
]

function normalizeFontStretch(value: string | undefined): CanvasFontStretch {
  const named = stretches.find((stretch) => stretch === value)
  if (named) return named
  const percentage = Number.parseFloat(value ?? '')
  if (!Number.isFinite(percentage)) return 'normal'
  const index = [50, 62.5, 75, 87.5, 112.5, 125, 150, 200].findIndex(
    (limit, i) => (i < 4 ? percentage <= limit : percentage < limit),
  )
  return stretches[index] ?? 'ultra-expanded'
}

function finiteCssPixels(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? '')
  return Number.isFinite(parsed) ? parsed : 0
}

function positiveFinite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : fallback
}
