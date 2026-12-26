import {
  barY,
  crosshair,
  defineChart,
  dodgeY,
  dot,
  facet,
  frame,
  group,
  lineY,
  link,
  mountChart,
  ruleX,
  text,
} from '@tanstack/charts'
import { mountCanvasChart, canvasChartRenderer } from '@tanstack/charts/canvas'
import { createChartCursor, cursorHost } from '@tanstack/charts/cursor'
import { controlledSignal } from '@tanstack/charts/interaction/signal'
import { zoomX } from '@tanstack/charts/interaction/zoom'
import { motion } from '@tanstack/charts/motion'
import { polar, radialDot } from '@tanstack/charts/polar'
import { mountChartRenderer } from '@tanstack/charts/renderer'
import { tooltip } from '@tanstack/charts/tooltip'
import { scaleLinear, scaleBand, scaleUtc } from 'd3-scale'

const blue = '#185bbf'
const green = '#029452'
const red = '#e51b42'
const linear = (start, end) => ({ scale: scaleLinear().domain([start, end]) })
const line = { stroke: green, strokeWidth: 2, strokeOpacity: 1 }
const transition = {
  duration: 320,
  easing: 'linear',
  respectReducedMotion: false,
}

function tickScale(id) {
  return {
    ...linear(-10, 150),
    grid: false,
    axis: {
      line: false,
      ticks: {
        values: [10, 25, 40, 55, 70, 85, 100, 115, 130],
        size: 8,
        line: { ...line, strokeWidth: 3 },
        format: (v) => (id === 'formatTicks' ? String(v) : 'Item ' + v),
      },
      tickLabels: {
        fontSize: 10,
        rotate: id === 'rotateTicks' ? -90 : 0,
        thin: id === 'formatTicks' ? false : { keep: [70], minGap: 3 },
      },
    },
  }
}

function dualScales() {
  const axis = (value, stroke) => ({
    ticks: {
      values: [value],
      size: 8,
      line: { stroke, strokeWidth: 3, strokeOpacity: 1 },
    },
    tickLabels: false,
  })
  return {
    x: { ...linear(0, 100), axis: false, grid: false },
    y: { ...linear(0, 100), axis: axis(25, blue), grid: false },
    rate: {
      ...linear(0, 1),
      channel: 'y',
      side: 'right',
      axis: axis(0.75, green),
      grid: false,
    },
  }
}

function viewport(dx, dy) {
  const axis = (translate) => ({
    ...linear(0, 10),
    viewport: { domain: [2, 8], translate },
  })
  return { x: axis(dx), y: axis(dy) }
}

function panels(nested, layer) {
  const data = (nested ? ['A', 'B', 'C', 'D'] : ['A', 'B']).map((id, i) => ({
    id,
    series: nested ? Math.floor(i / 2) : i,
    part: i % 2,
    x: 1,
    y: 1,
  }))
  const options = { gap: 16, label: false, axes: 'cell' }
  const child = (rows) => ({
    guides: false,
    margin: 0,
    scales: { x: linear(0, 2), y: linear(0, 2) },
    // Repeated keys must resolve in the pointer's cell.
    marks: [dot(rows, { x: 'x', y: 'y', key: () => 1, fill: blue, r: 6 })],
  })
  const column = (rows) => ({
    guides: false,
    margin: 0,
    scales: { x: null, y: null },
    marks: [facet(rows, { ...options, columns: 1, by: 'part', chart: child })],
  })
  return facet(data, {
    ...layer,
    ...options,
    by: 'series',
    columns: 2,
    chart: nested ? column : child,
  })
}

function moving(x) {
  return dot([{ id: 'A', x, y: 80 }], {
    id: 'moving',
    x: 'x',
    y: 'y',
    key: 'id',
    r: 8,
    fill: blue,
  })
}

function spec({ id, renderer, input, width, height }, controller, changes) {
  const layer = renderer === 'Mixed' ? { renderer: canvasChartRenderer } : {}
  const fields = { x: 'x', y: 'y', key: 'id' }
  const tuples = input === 'tuples'
  // Tuples use [id, x, y, series, label]. Keep the same IDs across encodings.
  const encode = (rows) =>
    tuples
      ? rows.map(({ id, x, y, series, label }) => [id, x, y, series, label])
      : rows
  const xy = tuples
    ? { key: (d) => d[0], x: (d) => d[1], y: (d) => d[2] }
    : fields
  const identity = tuples ? xy.key : (d) => d.id
  const dots = (rows, options) =>
    dot(encode(rows), { ...layer, ...xy, r: 5, fill: blue, ...options })
  const a = { id: 'A', x: 120, y: 40, series: 'S' }
  const b = { id: 'B', x: 120, y: 120, series: 'S' }
  const center = { id: 'A', x: 80, y: 80 }

  switch (id) {
    case 'nearestX':
      return { marks: [dots([a, b])], focus: 'nearest-x', maxFocusDistance: 48 }
    case 'nearestY':
      return {
        marks: [dots([center, { id: 'B', x: 160, y: 80 }])],
        focus: 'nearest-y',
        maxFocusDistance: 48,
      }
    case 'resizeScene':
    case 'resizeContainer':
      return {
        marks: [
          dots([
            { id: 'A', x: 80, y: 40 },
            { id: 'B', x: 160, y: 80 },
          ]),
        ],
        focus: 'nearest-x',
        maxFocusDistance: 48,
      }
    case 'fractional':
      return {
        marks: [
          dots(
            [
              { id: 'L', x: 10, y: height / 2 },
              { id: 'R', x: width - 10, y: height / 2 },
            ],
            { r: 3 },
          ),
        ],
      }
    case 'overlap':
      return {
        marks: [
          dot([center], { ...fields, r: 9, fill: blue }),
          dots([{ id: 'B', x: 86, y: 80 }], { r: 9, fill: green }),
        ],
      }
    case 'distanceLimit':
      return { marks: [dots([center], { r: 8 })], maxFocusDistance: 8 }
    case 'dodgeY':
      return {
        scales: { x: linear(0, 240), y: null },
        marks: [
          dot(
            ['A', 'B', 'C'].map((id) => ({ id, x: 120 })),
            {
              ...layer,
              x: 'x',
              key: 'id',
              r: 6,
              fill: blue,
              layout: dodgeY({ anchor: 'top', padding: 4 }),
            },
          ),
        ],
      }
    case 'lineGap': {
      const data = ['L', 'A', 'lineGap', 'B', 'R'].map((id, i) => ({
        id,
        x: 40 * (i + 1),
        y: id === 'lineGap' ? null : 80,
      }))
      return {
        marks: [
          lineY(data, {
            ...layer,
            ...fields,
            points: true,
            stroke: blue,
            strokeWidth: 4,
          }),
        ],
        maxFocusDistance: 2,
      }
    }
    case 'polar':
      return {
        scales: { x: null, y: null },
        marks: [
          polar({
            ...layer,
            scales: {
              angle: { ...linear(0, 360), wrap: false },
              radius: linear(0, 1),
            },
            marks: [
              radialDot(
                [
                  { id: 'A', x: 0, y: 0.75 },
                  { id: 'B', x: 90, y: 0.75 },
                ],
                { angle: 'x', radius: 'y', key: 'id', r: 6, fill: blue },
              ),
            ],
          }),
        ],
      }
    case 'grid':
    case 'reversedAxis':
      return {
        guides: true,
        margin: 20,
        scales: {
          x: {
            ...(id === 'reversedAxis' ? linear(100, 0) : linear(0, 100)),
            axis: {
              ticks: { values: [25, 75], size: 8, line },
              tickLabels: false,
            },
            grid: line,
          },
          y: { ...linear(60, 0), axis: false, grid: false },
        },
        marks: [dots([{ id: 'A', x: 25, y: 30 }])],
      }
    case 'thinTicks':
    case 'rotateTicks':
    case 'formatTicks':
      return {
        guides: true,
        margin: { top: 20, left: 40, right: 40, bottom: 60 },
        scales: {
          x: tickScale(id),
          y: { ...linear(80, 0), axis: false, grid: false },
        },
        marks: [dots([{ id: 'A', x: 70, y: 40 }])],
      }
    case 'dualAxes':
      return {
        guides: true,
        margin: 20,
        scales: dualScales(),
        marks: [
          dots([{ id: 'A', x: 25, y: 25 }]),
          dots([{ id: 'B', x: 75, y: 0.75 }], { yScale: 'rate', fill: green }),
        ],
      }
    case 'utc':
      return {
        scales: {
          x: { scale: scaleUtc().domain([new Date(0), new Date(86400000)]) },
          y: linear(160, 0),
        },
        marks: [
          dots([
            { id: 'A', x: new Date(21600000), y: 80 },
            { id: 'B', x: new Date(64800000), y: 80 },
          ]),
        ],
      }
    case 'groupedBars':
    case 'stackedBars':
    case 'divergingBars': {
      const values = { groupedBars: 100, stackedBars: 60, divergingBars: -60 }
      const data = encode([
        { id: 'A', x: 'Jan', y: 40 },
        { id: 'B', x: 'Jan', y: values[id] },
      ])
      return {
        focus: 'group-x',
        maxFocusDistance: 48,
        scales: {
          x: { scale: scaleBand().domain(['Jan', 'Feb']).padding(0) },
          y: id === 'divergingBars' ? linear(-80, 80) : linear(0, 160),
        },
        marks: [
          barY(data, {
            ...layer,
            ...xy,
            z: xy.key,
            fill: (d) => (identity(d) === 'A' ? blue : green),
            inset: 0,
            ...(id === 'groupedBars' ? { layout: group({ padding: 0 }) } : {}),
          }),
        ],
      }
    }
    case 'groupHover':
    case 'controlledScroll':
    case 'sharedCursor':
      return {
        focus: 'group-x',
        maxFocusDistance: 48,
        pointer: id !== 'controlledScroll',
        cursor:
          id === 'sharedCursor'
            ? { use: cursorHost, mode: 'focus', controller, pin: true }
            : undefined,
        tooltip: {
          sticky: true,
          use: tooltip,
          offset: 36,
          sort: 'focus',
          formatGroup: (ps) => ps.map((p) => identity(p.datum)).join(','),
        },
        marks: [
          dots([a, b, { id: 'C', x: 120, y: 80, series: 'T' }], {
            z: tuples ? (d) => d[3] : 'series',
          }),
        ],
      }
    case 'facet':
    case 'nestedFacets':
      return { marks: [panels(id === 'nestedFacets', layer)] }
    case 'rule':
      return { marks: [dots([center]), ruleX([80], line)] }
    case 'link':
      return {
        marks: [
          link([{ id: 'L', x1: 60, x2: 180, y1: 80, y2: 80 }], {
            ...layer,
            x1: 'x1',
            x2: 'x2',
            y1: 'y1',
            y2: 'y2',
            key: 'id',
            stroke: green,
            strokeWidth: 3,
          }),
        ],
        maxFocusDistance: 2,
      }
    case 'text':
    case 'labels':
    case 'rotateText': {
      const labels = {
        text: { data: [{ ...center, id: 'T', label: 'M' }], dx: 20, dy: -12 },
        labels: {
          data: ['A', 'B'].map((id) => ({ id, x: 120, y: 80, label: 'MM' })),
          dx: (d) => (identity(d) === 'A' ? -32 : 32),
        },
        rotateText: {
          data: [{ id: 'T', x: 120, y: 80, label: 'MMMMMMMMMMMM' }],
          rotate: 90,
          text: (d) => d.label.slice(0, 4) + '…',
        },
      }
      const { data, ...options } = labels[id]
      return {
        marks: [
          text(encode(data), {
            ...layer,
            ...xy,
            text: tuples ? (d) => d[4] : 'label',
            fontSize: 12,
            fill: blue,
            ...options,
          }),
        ],
        maxFocusDistance: 2,
      }
    }
    case 'clip':
      return {
        margin: 20,
        clip: true,
        scales: { x: linear(0, 200), y: linear(120, 0) },
        marks: [dots([{ id: 'A', x: 4, y: 60 }], { r: 10 })],
      }
    case 'croppedWithClip':
    case 'croppedWithoutClip':
      return {
        margin: 20,
        clip: id === 'croppedWithClip',
        scales: {
          x: { ...linear(-20, 220), viewport: { domain: [0, 200] } },
          y: linear(120, 0),
        },
        marks: [
          dots([
            { id: 'A', x: -8, y: 60 },
            { id: 'B', x: 80, y: 60 },
          ]),
        ],
      }
    case 'panAfterZoom':
    case 'zoom':
    case 'translatedCursor':
      return {
        scales: id === 'translatedCursor' ? viewport(24, -16) : viewport(0, 0),
        marks: [
          dots([{ id: 'A', x: 4, y: 5 }]),
          crosshair({ ...line, stroke: red }),
        ],
        cursor: { use: cursorHost, mode: 'free', controller },
      }
    case 'wheel':
    case 'drag': {
      const [start, end] = id === 'wheel' ? [0, 12] : [3, 9]
      return {
        scales: { x: linear(start, end), y: linear(160, 0) },
        marks: [dots([{ id: 'A', x: 5, y: 80 }])],
        controls: [
          zoomX({
            extent: [0, 12],
            wheelActivation: 'always',
            window: controlledSignal({ start, end }, (value, { reason }) =>
              changes.push({
                type: reason.type,
                source: reason.source,
                action: reason.action,
                domain: [value.start, value.end],
              }),
            ),
          }),
        ],
      }
    }
    case 'tween':
      return {
        marks:
          renderer === 'Mixed'
            ? [dots([{ id: 'W', x: 120, y: 128 }], { fill: green }), moving(40)]
            : [moving(40)],
        maxFocusDistance: 6,
        svgAnimation: renderer === 'Canvas' ? transition : false,
      }
    default:
      throw Error('Unknown scene ' + id)
  }
}

export function mount({ id, layout, renderer, input, height = 160 }) {
  const plot = document.querySelector('#plot')
  window.scrollTo(0, 0)
  const width = id === 'fractional' ? 1000 : 240
  plot.style.cssText =
    id === 'fractional'
      ? 'width:1000px;height:' + height + 'px'
      : 'position:absolute;left:24px;top:24px;width:480px;height:320px;transform-origin:0 0'
  if (layout === 'rotated')
    plot.style.transform = 'translateX(320px) rotate(90deg)'

  const controller = createChartCursor()
  const changes = []
  const options = {
    guides: false,
    margin: 0,
    focus: 'nearest',
    maxFocusDistance: 0,
    scales: { x: linear(0, width), y: linear(height, 0) },
    focusRing: { radius: 10, stroke: red, strokeWidth: 2, fill: 'none' },
    ...spec({ id, renderer, input, width, height }, controller, changes),
  }
  // The SVG frame forces both layers to participate in mixed charts.
  if (renderer === 'Mixed') options.marks.unshift(frame())
  const identity = (p) => (input === 'tuples' ? p.datum[0] : p.datum.id)
  const state = { focus: null, events: [], changes }
  plot.onpointermove = (e) =>
    state.events.push([e.clientX, e.clientY, e.isTrusted])
  plot.onwheel = (e) => {
    state.wheel = [e.clientX, e.clientY, e.deltaY, e.deltaMode, e.isTrusted]
  }
  const animated = id === 'tween' && renderer !== 'Canvas'
  const config = {
    definition: defineChart(options),
    ariaLabel: 'Coordinate tests',
    onFocusChange: (p) => {
      state.focus = p ? identity(p) : null
    },
    onFocusGroupChange: (ps) => {
      state.reported = ps.map(identity).join(',')
    },
    ...(id === 'resizeContainer' ? {} : { width, height }),
  }
  if (animated)
    config.renderer = motion({
      initial: false,
      respectReducedMotion: false,
      transition: { type: 'tween', duration: 320, easing: 'linear' },
    })
  const create = animated
    ? mountChartRenderer
    : renderer === 'Canvas'
      ? mountCanvasChart
      : mountChart
  const host = create(plot, config)
  const update = (patch) =>
    host.update({
      ...config,
      definition: defineChart({ ...options, ...patch }),
    })

  // Change the CSS box after mount without changing the scene.
  if (layout === 'scroll') {
    Object.assign(plot.style, {
      left: '80px',
      top: '100px',
      width: '288px',
      height: '192px',
      transform: 'translate(30px,30px) scale(1.25)',
    })
    window.scrollTo(62, 76)
  }
  if (layout === 'letterboxed') plot.style.height = '240px'
  if (id === 'panAfterZoom') update({ scales: viewport(-24, 16) })

  window.fixture = {
    size: () => host.getScene().width,
    refresh: () => host.update(config),
    resize: () => host.update({ ...config, width: 120, height: 80 }),
    control: (x, y) =>
      host.interaction.setControlledFocus(
        host.interaction.resolvePointer(x, y),
      ),
    redraw: () => update({}),
    moveMark: () =>
      update({ marks: [...options.marks.slice(0, -1), moving(200)] }),
    acceptGesture: ([start, end]) =>
      update({
        controls: [],
        scales: { ...options.scales, x: linear(start, end) },
      }),
    hit(x, y) {
      const hit = host.interaction.resolvePointer(x, y)
      if (!hit) return null
      const { point, points, position } = hit
      return {
        id: identity(point),
        members: points.map(identity),
        values: [point.xValue, point.yValue].map((v) =>
          v instanceof Date ? v.getTime() : v,
        ),
        scene: [position.x, position.y],
      }
    },
    read() {
      const box = plot.querySelector('.ts-chart').getBoundingClientRect()
      return {
        ...state,
        box: [box.x, box.y, box.width, box.height],
        motion: plot.querySelector('[data-ts-motion-state]')?.dataset
          .tsMotionState,
        value: controller.getState()?.value,
        tooltip: plot.querySelector('.ts-chart-tooltip')?.textContent,
      }
    },
    close() {
      plot.onpointermove = null
      plot.onwheel = null
      host.destroy()
    },
  }
  return {
    svg: !!plot.querySelector('svg.ts-chart'),
    canvas: !!plot.querySelector('canvas'),
  }
}
