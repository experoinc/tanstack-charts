import { scaleBand } from 'd3-scale'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  canvasChartRenderer,
  createCanvasChartRenderer,
  mountCanvasChart,
} from './canvas'
import { crosshair } from './crosshair'
import { mountChart } from './dom'
import { focusGuideX } from './focus-guide'
import { resolveFocusPresentation } from './focus-presentation'
import {
  collectChartLabels,
  createCollator,
  createDateFormatter,
  createNumberFormatter,
  formattedString,
  localeTag,
  type FormattedString,
  type LocaleTag,
} from './format'
import {
  formatDefaultDate,
  formatDefaultDateTime,
  formatDefaultNumber,
} from './format-internal'
import { brushX } from './interaction-brush'
import { handleX } from './interaction-handle'
import { controlledSignal } from './interaction-signal'
import { zoomX } from './interaction-zoom'
import { interactiveColorLegend } from './interactive-legend'
import { lineY } from './line'
import { pie } from './polar-pie'
import { mountChartRenderer } from './renderer'
import { createChartScene, defineChart } from './scene'
import { renderChartSvg } from './svg'
import { createSvgChartRenderer } from './svg-surface'
import { tooltip } from './tooltip'
import {
  createChartTooltipContent,
  formatChartTooltipAccessibilityLabel,
} from './tooltip-model'
import { cumulative } from './transform-cumulative'
import { rollingWindow } from './transform-rolling-window'
import { waterfall } from './transform-waterfall'

const pseudo = (value: string): FormattedString => formattedString(`«${value}»`)

const fakeCanvasContext = () =>
  new Proxy({ measureText: () => ({ width: 0 }) } as Record<string, unknown>, {
    get: (target, key: string) => (key in target ? target[key] : () => {}),
  }) as unknown as CanvasRenderingContext2D

describe('Localization and accessibility', () => {
  it('emits custom or omitted ariaRoleDescription and lang on SVG, live Canvas, and layered Canvas roots', () => {
    const de = localeTag('de-de')
    expect(de).toBe('de-DE')
    expect(() => localeTag('not_a_valid_locale')).toThrow(RangeError)

    const points = [
      { x: 0, y: 10 },
      { x: 1, y: 20 },
    ]
    const definition = defineChart({
      marks: [lineY(points, { x: 'x', y: 'y' })],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
      guides: false,
    })
    const scene = createChartScene(
      definition,
      { width: 320, height: 180 },
      { typography: { direction: 'rtl', locale: de } },
    )
    expect(scene.locale).toBe('de-DE')
    expect(() =>
      createChartScene(
        definition,
        { width: 320, height: 180 },
        { typography: { locale: 'not_a_locale' } },
      ),
    ).toThrow(RangeError)

    const options = {
      ariaLabel: pseudo('Umsatz'),
      ariaDescription: pseudo('Monatliche Werte'),
      ariaRoleDescription: pseudo('Liniendiagramm'),
    }
    const svg = renderChartSvg(scene, options)
    expect(svg).toContain('aria-roledescription="«Liniendiagramm»"')
    expect(svg).toContain('lang="de-DE"')
    expect(svg).toContain('direction="rtl"')
    expect(svg).toContain('<desc>«Monatliche Werte»</desc>')
    expect(
      renderChartSvg(scene, { ariaLabel: 'Umsatz', ariaRoleDescription: '  ' }),
    ).not.toContain('aria-roledescription')

    const canvasRenderer = createCanvasChartRenderer()
    const canvasMarkup = canvasRenderer.prerender(scene, options)
    expect(canvasMarkup).toContain('aria-roledescription="«Liniendiagramm»"')
    expect(canvasMarkup).toContain('lang="de-DE"')
    expect(
      canvasRenderer.prerender(scene, {
        ariaLabel: 'Umsatz',
        ariaRoleDescription: '',
      }),
    ).not.toContain('aria-roledescription')

    // Live SVG inherits ancestor [lang], allows explicit locale, and removes empty aria-roledescription.
    const wrapper = document.createElement('div')
    wrapper.setAttribute('lang', 'fr-FR')
    const svgContainer = document.createElement('div')
    wrapper.append(svgContainer)
    const svgHost = mountChart(svgContainer, {
      definition,
      width: 320,
      height: 180,
      ...options,
    })
    const svgEl = svgContainer.querySelector('svg')!
    expect(svgEl.getAttribute('lang')).toBe('fr-FR')
    expect(svgEl.getAttribute('aria-roledescription')).toBe('«Liniendiagramm»')
    expect(svgHost.getScene().locale).toBe('fr-FR')
    svgHost.update({
      definition,
      width: 320,
      height: 180,
      locale: de,
      ariaLabel: pseudo('Umsatz'),
      ariaRoleDescription: formattedString(''),
    })
    expect(svgContainer.querySelector('svg')!.getAttribute('lang')).toBe(
      'de-DE',
    )
    expect(
      svgContainer.querySelector('svg')!.hasAttribute('aria-roledescription'),
    ).toBe(false)
    svgHost.destroy()

    // Live Canvas and layered Canvas sync lang and aria-roledescription (including empty removal).
    const spy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fakeCanvasContext())
    try {
      const canvasContainer = document.createElement('div')
      const canvasHost = mountCanvasChart(canvasContainer, {
        definition,
        width: 320,
        height: 180,
        locale: de,
        ...options,
      })
      const canvasRoot = canvasContainer.querySelector('.ts-chart-canvas')!
      expect(canvasRoot.getAttribute('lang')).toBe('de-DE')
      expect(canvasRoot.getAttribute('aria-roledescription')).toBe(
        '«Liniendiagramm»',
      )
      canvasHost.update({
        definition,
        width: 320,
        height: 180,
        ariaLabel: 'Umsatz',
        ariaRoleDescription: '',
      })
      expect(canvasRoot.hasAttribute('lang')).toBe(false)
      expect(canvasRoot.hasAttribute('aria-roledescription')).toBe(false)
      canvasHost.destroy()

      const layeredDefinition = defineChart({
        marks: [
          lineY(points, { x: 'x', y: 'y', renderer: canvasChartRenderer }),
        ],
        scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
        guides: false,
      })
      const layeredContainer = document.createElement('div')
      const layeredHost = mountChart(layeredContainer, {
        definition: layeredDefinition,
        width: 320,
        height: 180,
        locale: de,
        ...options,
      })
      const layeredRoot = layeredContainer.querySelector('.ts-chart-layers')!
      expect(layeredRoot.getAttribute('lang')).toBe('de-DE')
      expect(layeredRoot.getAttribute('aria-roledescription')).toBe(
        '«Liniendiagramm»',
      )
      layeredHost.update({
        definition: layeredDefinition,
        width: 320,
        height: 180,
        ariaLabel: 'Umsatz',
        ariaRoleDescription: ' ',
      })
      expect(layeredRoot.hasAttribute('lang')).toBe(false)
      expect(layeredRoot.hasAttribute('aria-roledescription')).toBe(false)
      layeredHost.destroy()
    } finally {
      spy.mockRestore()
    }
  })

  it('refreshes language on owned overlays with custom measurement and ignores invalid inherited tags', () => {
    const wrapper = document.createElement('div')
    wrapper.lang = 'en'
    const container = document.createElement('div')
    wrapper.append(container)
    const definition = defineChart({
      marks: [
        lineY(
          [
            { x: 0, y: 1000, series: 'A' },
            { x: 1, y: 2000, series: 'A' },
          ],
          { x: 'x', y: 'y', color: 'series' },
        ),
      ],
      scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
      color: {
        domain: ['A'],
        range: ['red'],
        legend: interactiveColorLegend({
          visible: controlledSignal<readonly string[]>(['A'], () => {}),
        }),
      },
      controls: [
        zoomX({
          window: controlledSignal({ start: 0, end: 1 }, () => {}),
          extent: [0, 1],
        }),
        brushX({
          range: controlledSignal({ start: 0, end: 1 }, () => {}),
          values: [0, 1],
        }),
        handleX<number>({
          value: controlledSignal(0, () => {}),
          values: [0, 1],
          cross: { edge: 'bottom' },
        }),
      ],
      tooltip,
    })
    const options = {
      definition,
      width: 480,
      height: 320,
      ariaLabel: 'Revenue',
      measureText: () => ({ x: 0, y: 0, width: 20, height: 10 }),
    }
    const host = mountChart(container, { ...options, locale: 'fr-FR' })
    const check = (locale?: string) => {
      const scene = host.getScene()
      expect(scene.locale).toBe(locale)
      host.interaction.setControlledFocus(scene.points[0]!)
      expect(container.hasAttribute('lang')).toBe(false)
      for (const selector of [
        '[data-chart-zoom]',
        '[data-chart-brush]',
        '[data-chart-handle-root]',
        '.ts-chart__interactive-legend',
        '.ts-chart-tooltip',
      ]) {
        expect(
          container.querySelector(selector)?.getAttribute('lang'),
          selector,
        ).toBe(locale ?? null)
      }
    }
    try {
      check('fr-FR')
      host.update(options)
      check('en')
      wrapper.lang = 'fr'
      host.update({ ...options, locale: '   ' })
      check('fr')
      wrapper.lang = 'de-DE'
      host.update(options)
      check('de-DE')
      wrapper.lang = 'not_a_locale'
      host.update(options)
      check()
    } finally {
      host.destroy()
    }
  })

  it('supports dynamic localized ariaDescription updates on zoomX', () => {
    const formatNum = createNumberFormatter(localeTag('de-DE'))
    const createDef = (window: { start: number; end: number }) =>
      defineChart({
        marks: [
          lineY(
            [
              { x: 0, y: 10 },
              { x: 100, y: 50 },
            ],
            { x: 'x', y: 'y' },
          ),
        ],
        scales: { x: { scale: scaleLinear }, y: { scale: scaleLinear } },
        controls: [
          zoomX({
            window: controlledSignal(window, () => {}),
            extent: [0, 100],
            ariaLabel: pseudo('Zoombereich'),
            ariaDescription: ({ startText, endText }) =>
              pseudo(`Bereich ${startText} bis ${endText}`),
            format: formatNum,
          }),
        ],
        guides: false,
      })

    const container = document.createElement('div')
    const baseOpts = {
      width: 400,
      height: 200,
      ariaLabel: pseudo('Verlauf'),
      ariaRoleDescription: pseudo('Diagramm'),
    }
    const host = mountChart(container, {
      ...baseOpts,
      definition: createDef({ start: 10, end: 40 }),
    })
    const zoomTarget = container.querySelector('[data-chart-zoom-surface]')!
    expect(zoomTarget.getAttribute('aria-label')).toBe('«Zoombereich»')
    expect(zoomTarget.getAttribute('aria-description')).toBe(
      '«Bereich 10 bis 40»',
    )
    host.update({ ...baseOpts, definition: createDef({ start: 25, end: 75 }) })
    expect(zoomTarget.getAttribute('aria-description')).toBe(
      '«Bereich 25 bis 75»',
    )
    host.destroy()
  })

  it('applies locale & formatKeyValue across tooltip model, built-in DOM tooltip, and custom tooltip bodies', () => {
    const fr = localeTag('fr-FR')
    const formatKeyValue = ({
      label,
      value,
    }: {
      readonly label: string
      readonly value: string
    }) => pseudo(`${label} = ${value}`)
    const tooltipOptions = {
      use: tooltip,
      groupLabel: pseudo('Série'),
      invalidDateText: pseudo('Date invalide'),
      formatRange: ({
        start,
        end,
      }: {
        readonly start: string
        readonly end: string
      }) => pseudo(`${start} au ${end}`),
      formatKeyValue,
      formatPair: ({ x, y }: { readonly x: string; readonly y: string }) =>
        pseudo(`${x} / ${y}`),
    }
    const definition = defineChart({
      marks: [
        lineY(
          [
            { x: 1, y: 1234.5, g: 'A' },
            { x: 1, y: 2345.5, g: 'B' },
          ],
          { x: 'x', y: 'y', z: 'g' },
        ),
      ],
      scales: {
        x: { scale: scaleLinear, axis: { label: pseudo('Mois') } },
        y: { scale: scaleLinear },
      },
      tooltip: tooltipOptions,
    })
    const scene = createChartScene(
      definition,
      { width: 400, height: 220 },
      { typography: { locale: fr } },
    )
    const content = createChartTooltipContent(
      scene.points,
      scene,
      false,
      tooltipOptions,
      scene.points[0],
    )
    expect(typeof content).toBe('object')
    if (typeof content !== 'string') {
      expect(content.title).toBe('««Mois» = 1»')
      expect(content.rows[0]!.value).toContain(',')
      expect(
        formatChartTooltipAccessibilityLabel(content, formatKeyValue),
      ).toContain('«A = ')
    }

    const builtInContainer = document.createElement('div')
    const builtInHost = mountChart(builtInContainer, {
      definition,
      width: 400,
      height: 220,
      locale: fr,
      ariaLabel: 'Ventes',
    })
    builtInHost.interaction.setControlledFocus(
      builtInHost.getScene().points[0]!,
    )
    expect(
      builtInContainer
        .querySelector('.ts-chart-tooltip')!
        .getAttribute('aria-label'),
    ).toContain('««Mois» = 1»')
    builtInHost.destroy()

    const customContainer = document.createElement('div')
    const customHost = mountChartRenderer(customContainer, {
      renderer: createSvgChartRenderer<
        { x: number; y: number; g: string },
        number,
        number
      >(),
      definition,
      width: 400,
      height: 220,
      locale: fr,
      ariaLabel: 'Ventes',
      onTooltipBodyChange: (target) => {
        if (target) target.element.textContent = 'Custom'
      },
    })
    customHost.interaction.setControlledFocus(customHost.getScene().points[0]!)
    expect(
      customContainer
        .querySelector('.ts-chart-tooltip')!
        .getAttribute('aria-label'),
    ).toContain('««Mois» = 1»')
    customHost.destroy()

    const rangePoint = {
      ...scene.points[0]!,
      yInterval: 'range' as const,
      y1Value: 1000,
      y2Value: 2000,
    }
    const rangeContent = createChartTooltipContent(
      [rangePoint],
      scene,
      false,
      { ...tooltipOptions, items: ['group', 'y'] },
      rangePoint,
    )
    if (typeof rangeContent !== 'string') {
      expect(rangeContent.rows[0]!.label).toBe('«Série»')
      expect(rangeContent.rows[1]!.value).toMatch(/^«.+ au .+»$/)
    }
  })

  it('preserves 4-digit years, avoids cache poisoning on invalid locales, and threads locale into crosshair', () => {
    const sample = new Date(2025, 0, 15, 13, 45, 30)
    expect(formatDefaultDateTime(sample, 'en-US')).toContain('2025')

    const baselineDate = formatDefaultDate(sample, 'en-US')
    const baselineDateTime = formatDefaultDateTime(sample, 'en-US')
    const baselineNumber = formatDefaultNumber(1234.5, 'en-US')

    expect(() => formatDefaultDate(sample, 'not_a_valid_locale')).toThrow(
      RangeError,
    )
    expect(() => formatDefaultDateTime(sample, 'not_a_valid_locale')).toThrow(
      RangeError,
    )
    expect(() => formatDefaultNumber(1234.5, 'not_a_valid_locale')).toThrow(
      RangeError,
    )

    expect(formatDefaultDate(sample, 'en-US')).toBe(baselineDate)
    expect(formatDefaultDateTime(sample, 'en-US')).toBe(baselineDateTime)
    expect(formatDefaultNumber(1234.5, 'en-US')).toBe(baselineNumber)
    expect(formatDefaultNumber(1234.5, '')).toBe(formatDefaultNumber(1234.5))
    expect(formatDefaultDate(sample, '')).toBe(formatDefaultDate(sample))
    expect(formatDefaultDateTime(sample, '')).toBe(
      formatDefaultDateTime(sample),
    )

    // Keep the focused date off the ticks so the crosshair must format it independently.
    const tick = new Date(2025, 0, 14)
    const dateScene = createChartScene(
      defineChart({
        marks: [
          lineY([{ x: sample, y: 10 }], { x: 'x', y: 'y' }),
          crosshair({ x: { label: true }, y: false }),
        ],
        scales: {
          x: {
            scale: scaleBand<Date>().domain([tick, sample]),
            axis: { ticks: { values: [tick] } },
          },
          y: { scale: scaleLinear },
        },
      }),
      { width: 320, height: 180 },
      { typography: { locale: ' de-DE ' } },
    )
    expect(dateScene.locale).toBe('de-DE')
    expect(collectChartLabels(dateScene)).toContain(
      formatDefaultDate(tick, 'de-DE'),
    )
    const presentation = resolveFocusPresentation(dateScene, {
      primary: dateScene.points[0]!,
      group: dateScene.points,
      source: 'programmatic',
      pinned: false,
    })
    expect(collectChartLabels({ nodes: presentation.over })).toContain(
      formatDefaultDate(sample, 'de-DE'),
    )
  })

  it('preserves relational comparison of mixed values unless collation is requested', () => {
    const rows = [10, '2'].map((key) => ({ key, amount: 1 }))
    const order = (collator?: (left: string, right: string) => number) =>
      cumulative(rows, {
        orderBy: 'key',
        collator,
        outputs: { total: { value: 'amount', reduce: 'sum' } },
      }).map((row) => row.key)
    expect(order()).toEqual(['2', 10])
    expect(order(createCollator(localeTag('en')))).toEqual([10, '2'])
  })

  it('orders strings with collators and keeps strict weak ordering on mixed types & NaN comparators', () => {
    const deCollator = createCollator(localeTag('de-DE'), { numeric: true })
    const rows = [
      { label: 'Bananen', amount: 2 },
      { label: 'Äpfel', amount: 1 },
      { label: 'Phase 10', amount: 4 },
      { label: 'Phase 2', amount: 3 },
    ]
    const expected = ['Äpfel', 'Bananen', 'Phase 2', 'Phase 10']

    expect(
      cumulative(rows, {
        orderBy: 'label',
        collator: deCollator,
        outputs: { total: { value: 'amount', reduce: 'sum' } },
      }).map((r) => r.label),
    ).toEqual(expected)
    expect(
      rollingWindow(rows, {
        size: 2,
        orderBy: 'label',
        collator: deCollator,
        outputs: { total: { value: 'amount', reduce: 'sum' } },
      }).map((r) => r.label),
    ).toEqual(expected)
    expect(
      waterfall(rows, {
        value: 'amount',
        orderBy: 'label',
        collator: deCollator,
      })
        .filter((r) => r.kind !== 'total')
        .map((r) => r.label),
    ).toEqual(expected)
    expect(
      [
        ...pie(rows, {
          value: 'amount',
          orderBy: 'label',
          collator: deCollator,
        }),
      ]
        .sort((a, b) => a.index - b.index)
        .map((r) => r.label),
    ).toEqual(expected)

    const mixed: { key: number | string | Date; amount: number }[] = [
      { key: '10', amount: 1 },
      { key: 2, amount: 2 },
      { key: '2', amount: 3 },
      { key: Number.NaN, amount: 4 },
      { key: 1, amount: 5 },
    ]
    const ordered = cumulative(mixed, {
      orderBy: 'key',
      collator: deCollator,
      outputs: { total: { value: 'amount', reduce: 'sum' } },
    }).map((r) => r.key)
    expect(ordered.slice(0, 4)).toEqual([1, 2, '2', '10'])
    expect(Number.isNaN(ordered[4])).toBe(true)

    expect(
      cumulative(
        [
          { label: 'b', amount: 1 },
          { label: 'a', amount: 2 },
        ],
        {
          orderBy: 'label',
          collator: () => Number.NaN,
          outputs: { total: { value: 'amount', reduce: 'sum' } },
        },
      ).map((r) => r.label),
    ).toEqual(['b', 'a'])
  })

  it('collects retargeted focusGuideX labels in collectChartLabels', () => {
    const data = [
      { x: 1, y: 10 },
      { x: 2, y: 20 },
    ]
    const scene = createChartScene(
      defineChart({
        marks: [
          lineY(data, { x: 'x', y: 'y' }),
          focusGuideX(data, {
            x: 'x',
            y: 'y',
            xLabel: { format: (value) => pseudo(`fg:${value}`) },
          }),
        ],
        scales: {
          x: { scale: scaleLinear, axis: false },
          y: { scale: scaleLinear, axis: false },
        },
      }),
      { width: 320, height: 180 },
    )
    expect(collectChartLabels(scene)).toEqual(
      expect.arrayContaining(['«fg:1»', '«fg:2»']),
    )
  })

  it('formats with explicit locale tags and preserves the output brand', () => {
    const en = localeTag('en-us')
    expect(en).toBe('en-US')
    expectTypeOf(en).toEqualTypeOf<LocaleTag>()
    expect(() => localeTag('not_a_locale')).toThrow(RangeError)
    const number = createNumberFormatter(en)
    expectTypeOf(number(1234)).toEqualTypeOf<FormattedString>()
    expect(number(1234)).toBe('1,234')
    const date = createDateFormatter([en], { year: 'numeric', timeZone: 'UTC' })
    expect(date(new Date('2025-01-15'))).toBe('2025')
    expectTypeOf<Parameters<typeof createCollator>[0]>().toEqualTypeOf<
      LocaleTag | readonly [LocaleTag, ...LocaleTag[]]
    >()
  })
})
