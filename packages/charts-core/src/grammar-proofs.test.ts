import { scaleLinear, scaleBand, scaleUtc, scaleLog } from 'd3-scale'
import { expectTypeOf, it, expect } from 'vitest'
import { barY, barX } from './bar'
import { areaY } from './area'
import { areaX } from './area-x'
import { dot } from './dot'
import { defineChart } from './scene'
import { compositeMark } from './mark-composite'
import { decorative } from './mark-decorative'
import { zoomX } from './interaction-zoom'
import { brushX } from './interaction-brush'
import { handleX } from './interaction-handle'
import { controlledSignal } from './interaction-signal'
import { composeViews, shareX, shareY, layer, fill } from './view'
import type {
  ClientPx,
  ScenePx,
  CanvasPx,
  SvgPx,
} from './coordinate-spaces-internal'
import type {
  ChartControl,
  ChartMark,
  ChartValue,
  StaticChartDefinition,
  WidenChartValue,
} from './types'
import type { sceneToClient } from './tooltip-position'
import type { svgClientToScene } from './svg-coordinates'

const linear = { scale: scaleLinear }
const log = { scale: scaleLog }
const scales = { x: linear, y: linear }
const data = [2, 3]
it('requires explicit baselines on logarithmic axes', () => {
  const vertical = { x: linear, y: log }
  const horizontal = { x: log, y: linear }
  defineChart({
    marks: [barY(data, { y1: 1 }), areaY(data, { y1: 1 })],
    scales: vertical,
  })
  defineChart({
    marks: [barX(data, { x1: 1 }), areaX(data, { x1: 1 })],
    scales: horizontal,
  })
  const named = {
    x: linear,
    y: null,
    y2: { channel: 'y', scale: scaleLog },
  } as const
  defineChart({ marks: [barY(data, { yScale: 'y2', y1: 1 })], scales: named })
  if (false as boolean) {
    // @ts-expect-error implicit y baseline
    defineChart({ marks: [barY(data)], scales: vertical })
    // @ts-expect-error implicit y baseline with configured scale
    defineChart({
      marks: [areaY(data, {})],
      scales: { x: linear, y: { scale: scaleLog() } },
    })
    // @ts-expect-error implicit x baseline
    defineChart({ marks: [barX(data, {})], scales: horizontal })
    // @ts-expect-error implicit x baseline
    defineChart({ marks: [areaX(data)], scales: horizontal })
    const child = barY(data, { yScale: 'y2' })
    // @ts-expect-error nested implicit baseline belongs to y2
    defineChart({ marks: [decorative(compositeMark([child]))], scales: named })
  }
})

type USD = number & { readonly currency: 'USD' }
const rows = [{ amount: 2 as USD, category: 'A', date: new Date() }]
const numeric = dot(rows, { x: 'amount', y: 'amount' })
const categorical = dot(rows, { x: 'category', y: 'category' })
it('checks position and color factories at their scale entries', () => {
  const band = { scale: scaleBand }
  defineChart({ marks: [categorical], scales: { x: band, y: band } })
  const named = dot(rows, {
    x: 'date',
    xScale: 'x2',
    y: 'category',
    yScale: 'y2',
  })
  const x2 = { channel: 'x', scale: scaleUtc } as const
  const y2 = { channel: 'y', scale: scaleBand } as const
  defineChart({ marks: [named], scales: { x: null, y: null, x2, y2 } })
  if (false as boolean) {
    // @ts-expect-error band factory defaults to strings
    defineChart({ marks: [numeric], scales: { x: band, y: linear } })
    // @ts-expect-error UTC requires dates
    defineChart({
      marks: [numeric],
      scales: { x: linear, y: { scale: scaleUtc } },
    })
    // @ts-expect-error linear requires numbers
    defineChart({ marks: [categorical], scales: { x: linear, y: band } })
    // @ts-expect-error log requires numbers
    defineChart({ marks: [categorical], scales: { x: band, y: log } })
    // @ts-expect-error x2 receives dates
    defineChart({
      marks: [named],
      scales: {
        x: null,
        y: null,
        x2: { channel: 'x', scale: scaleLinear },
        y2,
      },
    })
    // @ts-expect-error y2 receives strings
    defineChart({
      marks: [named],
      scales: {
        x: null,
        y: null,
        x2,
        y2: { channel: 'y', scale: scaleLinear },
      },
    })
    // @ts-expect-error color factories must produce scales
    defineChart({ marks: [numeric], scales, color: { scale: () => 42 } })
  }
})

it('checks control primitives and accepts ordinary numbers for branded amounts', () => {
  const plain = zoomX<number>({
    window: controlledSignal({ start: 1, end: 2 }, () => {}),
    extent: [1, 2],
  })
  const chart = defineChart({ marks: [numeric], scales, controls: [plain] })
  // Custom marks can retain the brand even after channel inference.
  const withBrandedAxis = (mark: ChartMark<USD, USD, number>) =>
    defineChart({ marks: [mark], scales, controls: [plain] })
  // Erased or union chart definitions keep ChartValue without collapsing to never or widening `any` past ChartValue.
  const withErasedDefinition = (
    definition: StaticChartDefinition<any, ChartValue, ChartValue>,
    controls?: readonly ChartControl[],
  ) => defineChart(definition, { controls })
  expectTypeOf(withBrandedAxis).toBeFunction()
  expectTypeOf(withErasedDefinition).toBeFunction()
  expectTypeOf<WidenChartValue<any>>().toEqualTypeOf<ChartValue>()
  expectTypeOf<WidenChartValue<NoInfer<any>>>().toEqualTypeOf<ChartValue>()
  expectTypeOf<
    WidenChartValue<NoInfer<ChartValue>>
  >().toEqualTypeOf<ChartValue>()
  expectTypeOf<WidenChartValue<NoInfer<USD>>>().toEqualTypeOf<number>()
  expectTypeOf<WidenChartValue<NoInfer<USD | Date>>>().toEqualTypeOf<
    number | Date
  >()
  expectTypeOf<WidenChartValue<NoInfer<unknown>>>().toEqualTypeOf<never>()
  expectTypeOf<WidenChartValue<NoInfer<never>>>().toEqualTypeOf<never>()
  expect(chart.controls?.[0]).toBe(plain)
  const date = new Date()
  const window = controlledSignal({ start: date, end: date }, () => {})
  const zoom = zoomX<Date>({ window, extent: [date, date] })
  const brush = brushX<Date>({ range: window, keyboard: false })
  const handle = handleX<string>({
    value: controlledSignal('A', () => {}),
    values: ['A'],
    cross: { edge: 'top' },
  })
  if (false as boolean) {
    // @ts-expect-error Date zoom on numeric x
    defineChart({ marks: [numeric], scales, controls: [zoom] })
    // @ts-expect-error separate options must also match the x axis
    defineChart({ marks: [numeric], scales }, { controls: [zoom] })
    // @ts-expect-error Date brush on numeric x
    defineChart({ marks: [numeric], scales, controls: [plain, brush] })
    // @ts-expect-error string handle on numeric x
    defineChart({ marks: [numeric], scales, controls: [handle] })
  }
})

it('only shares axes with matching primitives', () => {
  const a = defineChart({ marks: [numeric], scales })
  const b = defineChart({
    marks: [dot(rows, { x: 'date', y: 'category' })],
    scales: { x: { scale: scaleUtc }, y: { scale: scaleBand } },
  })
  const layout = layer(fill('a'), fill('b'))
  composeViews({
    views: { a, b: a },
    layout,
    links: [shareX('a', 'b'), shareY('a', 'b')],
  })
  if (false as boolean) {
    // @ts-expect-error dates and numbers cannot share x
    composeViews({ views: { a, b }, layout, links: [shareX('a', 'b')] })
    // @ts-expect-error strings and numbers cannot share y
    composeViews({ views: { a, b }, layout, links: [shareY('a', 'b')] })
    // @ts-expect-error cannot place a view twice
    layer(fill('a'), fill('a'))
  }
})

it('keeps DOM, SVG, scene and backing-store coordinates separate', () => {
  expectTypeOf<ClientPx>().not.toExtend<ScenePx | SvgPx | CanvasPx>()
  expectTypeOf<ScenePx>().not.toExtend<SvgPx | CanvasPx>()
  expectTypeOf<SvgPx>().not.toExtend<CanvasPx>()
  expectTypeOf<
    Parameters<typeof svgClientToScene>[2]
  >().toEqualTypeOf<ClientPx>()
  expectTypeOf<
    NonNullable<ReturnType<typeof svgClientToScene>>
  >().toEqualTypeOf<Parameters<typeof sceneToClient>[3]>()
  expectTypeOf<
    NonNullable<ReturnType<typeof sceneToClient>>['x']
  >().toEqualTypeOf<ClientPx>()
})
