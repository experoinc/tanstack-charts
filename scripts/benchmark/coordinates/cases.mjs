// Scene coordinates are independent of the renderer. A hit is [x, y, datum ID].
// By default the focus ring is centered on the pointer.
const blue = (x, y) => ['blue', x, y]
const green = (x, y) => ['green', x, y]
const white = (x, y) => ['white', x, y]
const glyph = (x, y) => ['glyph', x, y]

const grid = [green(70, 112), green(170, 112), green(70, 144), green(170, 144)]
const ticks = {
  hit: [120, 60, 'A'],
  paint: [blue(120, 60), green(60, 104), green(120, 104), green(180, 104)],
  probes: [[60, 104, null]],
}
const cropped = {
  hit: [100, 80, 'B'],
  paint: [blue(100, 80), white(12, 80)],
  probes: [[12, 80, null]],
}
const members = {
  hit: [120, 90, 'C'],
  ring: [120, 80],
  members: ['C', 'B'],
  paint: [blue(120, 40), blue(120, 80), blue(120, 120)],
}

export const scenes = {
  // Mark geometry, containment and ties
  nearestX: {
    hit: [120, 108, 'B'],
    ring: [120, 120],
    paint: [blue(120, 40), blue(120, 120), white(120, 108)],
  },
  nearestY: {
    hit: [148, 80, 'B'],
    ring: [160, 80],
    paint: [blue(80, 80), blue(160, 80), white(148, 80)],
  },
  overlap: {
    hit: [80, 80, 'B'],
    ring: [86, 80],
    paint: [blue(74, 80), green(80, 80), green(86, 80)],
    probes: [[74, 80, 'A']],
  },
  distanceLimit: {
    hit: [96, 80, 'A'],
    ring: [80, 80],
    paint: [blue(80, 80), white(96, 80)],
    probes: [[98, 80, null]],
  },
  dodgeY: {
    hit: [120, 26, 'B'],
    values: [120, 'top'],
    paint: [blue(120, 10), blue(120, 26), blue(120, 42), white(120, 18)],
    probes: [[120, 42, 'C']],
  },
  lineGap: {
    hit: [160, 80, 'B'],
    paint: [blue(60, 80), blue(180, 80), white(120, 80)],
    probes: [[120, 80, null]],
  },
  polar: {
    hit: [180, 80, 'B'],
    values: [90, 0.75],
    paint: [blue(120, 20), blue(180, 80), white(120, 80)],
    probes: [
      [120, 20, 'A'],
      [120, 80, null],
    ],
  },

  // Axes, tick layout and scale projection
  grid: {
    hit: [70, 80, 'A'],
    paint: [...grid, blue(70, 80)],
    probes: [[170, 112, null]],
  },
  reversedAxis: {
    hit: [170, 80, 'A'],
    paint: [...grid, blue(170, 80)],
    probes: [[70, 112, null]],
  },
  thinTicks: ticks,
  rotateTicks: ticks,
  formatTicks: ticks,
  dualAxes: {
    hit: [170, 50, 'B'],
    values: [75, 0.75],
    paint: [green(170, 50), blue(70, 110), green(224, 50), blue(16, 110)],
    probes: [[70, 110, 'A']],
  },
  utc: {
    hit: [60, 80, 'A'],
    values: [21600000, 80],
    paint: [blue(60, 80), blue(180, 80)],
    probes: [[180, 80, 'B']],
  },

  // Groups and repeated keys across facets
  groupedBars: {
    hit: [90, 100, 'B'],
    ring: [90, 60],
    members: ['B', 'A'],
    paint: [blue(30, 130), white(30, 90), green(90, 62), white(90, 55)],
    probes: [[30, 130, 'A']],
  },
  stackedBars: {
    hit: [60, 85, 'B'],
    ring: [60, 60],
    members: ['B', 'A'],
    paint: [blue(60, 130), green(60, 110), green(60, 62), white(60, 56)],
    probes: [[60, 130, 'A']],
  },
  divergingBars: {
    hit: [60, 106, 'B'],
    ring: [60, 140],
    members: ['B', 'A'],
    paint: [blue(60, 60), green(60, 106), white(60, 146)],
    probes: [[60, 60, 'A']],
  },
  groupHover: members,
  sharedCursor: members,
  facet: {
    hit: [184, 80, 'B'],
    paint: [blue(56, 80), blue(184, 80), white(120, 80)],
    probes: [
      [56, 80, 'A'],
      [120, 80, null],
    ],
  },
  nestedFacets: {
    hit: [184, 124, 'D'],
    paint: [
      blue(56, 36),
      blue(56, 124),
      blue(184, 36),
      blue(184, 124),
      white(120, 80),
    ],
    probes: [
      [56, 124, 'B'],
      [120, 80, null],
    ],
  },

  // Annotations and text
  rule: {
    hit: [80, 80, 'A'],
    paint: [green(80, 30), green(80, 80), blue(76, 80)],
    probes: [[80, 30, null]],
  },
  link: {
    hit: [120, 80, 'L'],
    values: [180, 80],
    paint: [green(65, 80), green(120, 80), green(175, 80), white(120, 65)],
  },
  text: {
    hit: [100, 68, 'T'],
    values: [80, 80],
    paint: [glyph(100, 68), white(80, 80)],
    probes: [[80, 80, null]],
  },
  labels: {
    hit: [152, 80, 'B'],
    values: [120, 80],
    paint: [glyph(88, 80), glyph(152, 80), white(120, 80)],
    probes: [
      [88, 80, 'A'],
      [120, 80, null],
    ],
  },
  rotateText: {
    hit: [120, 80, 'T'],
    values: [120, 80],
    paint: [glyph(120, 80), white(148, 80)],
  },

  // Viewports and interaction
  clip: {
    hit: [24, 80, 'A'],
    paint: [blue(22, 80), blue(30, 80), white(16, 80)],
    probes: [[52, 80, null]],
  },
  croppedWithClip: cropped,
  croppedWithoutClip: cropped,
  translatedCursor: {
    hit: [104, 64, 'A'],
    free: true,
    paint: [blue(104, 64), white(80, 80)],
  },
  zoom: {
    hit: [80, 80, 'A'],
    free: true,
    paint: [blue(80, 80), white(96, 80)],
  },
  panAfterZoom: {
    hit: [56, 96, 'A'],
    free: true,
    paint: [blue(56, 96), white(80, 80)],
  },
  wheel: {
    hit: [120, 80, 'A'],
    values: [5, 80],
    paint: [blue(120, 80), white(100, 80)],
  },
  drag: {
    hit: [120, 80, 'A'],
    values: [5, 80],
    paint: [blue(120, 80), white(80, 80)],
  },
  resizeScene: { hit: [80, 40, 'A'], paint: [blue(80, 40), blue(160, 80)] },
}

export const renderers = ['SVG', 'Canvas', 'Mixed']

// Run every scene once per renderer. Repeat only the examples that exercise
// a different coordinate mapping, channel accessor or raster size.
const transforms = [
  'nearestX',
  'overlap',
  'grid',
  'translatedCursor',
  'resizeScene',
  'wheel',
  'drag',
]
export const matrix = [
  { cases: [...Object.keys(scenes), 'resizeContainer', 'controlledScroll'] },
  { layout: 'scroll', cases: transforms },
  {
    layout: 'letterboxed',
    cases: [...transforms, 'clip', 'groupedBars', 'nestedFacets', 'labels'],
  },
  {
    layout: 'rotated',
    cases: [...transforms, 'text', 'rotateTicks', 'dualAxes', 'polar'],
  },
  {
    input: 'tuples',
    cases: ['nearestX', 'groupedBars', 'groupHover', 'text', 'utc'],
  },
  { dpr: 2, cases: ['overlap', 'clip', 'wheel', 'thinTicks', 'resizeScene'] },

  // Round a fractional CSS height at 1× and an integral CSS height at 1.5×.
  { height: 30.1, dpr: 1, cases: ['fractional'] },
  { height: 75, dpr: 1.5, cases: ['fractional'] },

  // Animation uses its own page with a paused Playwright clock.
  { cases: ['tween'] },
  { layout: 'letterboxed', cases: ['tween'] },
]

// Expected screen geometry comes from the CSS in the fixture. Letterboxing
// a 240 × 160 scene in 480 × 240 leaves a 60px inset on both sides.
export const layouts = {
  scaled: {
    box: [24, 24, 480, 320],
    client: ([x, y]) => [24 + 2 * x, 24 + 2 * y],
  },
  scroll: {
    box: [48, 54, 360, 240],
    client: ([x, y]) => [48 + 1.5 * x, 54 + 1.5 * y],
  },
  letterboxed: {
    box: [24, 24, 480, 240],
    client: ([x, y]) => [84 + 1.5 * x, 24 + 1.5 * y],
  },
  rotated: {
    box: [24, 24, 320, 480],
    client: ([x, y]) => [344 - 2 * y, 24 + 2 * x],
  },
}
