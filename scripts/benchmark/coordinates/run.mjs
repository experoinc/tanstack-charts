import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { chromium, webkit } from 'playwright'
import { layouts, matrix, renderers, scenes } from './cases.mjs'
import {
  checkFocus,
  checkLabels,
  checkPaint,
  near,
  screenshot,
} from './check.mjs'

const { values: options } = parseArgs({
  args: process.argv.slice(process.argv[2] === '--' ? 3 : 2),
  options: {
    webkit: { type: 'boolean' },
    case: { type: 'string' },
  },
})
if (
  options.case !== undefined &&
  !matrix.some(({ cases }) => cases.includes(options.case))
) {
  throw Error('Unknown coordinate case ' + options.case)
}
const engine = options.webkit ? webkit : chromium
const bundle = await build({
  entryPoints: [import.meta.dirname + '/fixture.mjs'],
  bundle: true,
  write: false,
  globalName: 'charts',
})
const read = (page) => page.evaluate(() => window.fixture.read())
const hitAt = (page, position) =>
  page.evaluate(([x, y]) => window.fixture.hit(x, y), position)
const resize = (page) => page.evaluate(() => window.fixture.resize())

async function checkGroup(page, expected, step) {
  const { focus, reported, tooltip } = await read(page)
  assert.deepEqual(
    { focus, reported, tooltip },
    { focus: 'C', reported: expected, tooltip: expected },
    step,
  )
}

async function controlled(page) {
  await page.evaluate(() => window.fixture.control(264, 164))
  await checkGroup(page, 'C,A', 'controlled focus')
  await page.evaluate(() => {
    window.scrollTo(0, 90)
    window.fixture.redraw()
  })
  await checkGroup(page, 'C,A', 'controlled focus after page scroll')
}

async function responsive(page) {
  // Shrink the container so B moves into A's original client position.
  await page.mouse.move(184, 104)
  const before = await read(page)
  assert.equal(before.focus, 'A')
  await page.evaluate(() => {
    const plot = document.querySelector('#plot')
    plot.style.width = '240px'
    plot.style.height = '160px'
  })
  await page.waitForFunction(() => window.fixture.size() === 240, null, {
    timeout: 3000,
  })
  const after = await read(page)
  assert.deepEqual(after.events, before.events)
  assert.equal(after.focus, 'B')
}

async function fractional(page, height) {
  const y = height / 2
  const image = await screenshot(page)
  for (const [id, x, left] of [
    ['L', 10, 0],
    ['R', 990, 500],
  ]) {
    const ink = image.bounds('blue', left, left + 500)
    near(ink.center, [x, y], 0.75)
    assert.ok(Math.abs(ink.width - 6) <= 1, 'expected a 6px dot')
    await page.mouse.move(x, Math.round(y))
    assert.equal((await read(page)).focus, id)
    await page.mouse.move(500, Math.round(y))
    assert.equal((await read(page)).focus, null)
  }
}

async function gesture(page, { id, dpr }, client) {
  const wheel = id === 'wheel'
  checkPaint(await screenshot(page), client, [['blue', wheel ? 100 : 80, 80]])
  await page.mouse.move(...client([80, 60]))
  if (wheel) {
    // Chromium divides injected wheel deltas by the device pixel ratio.
    await page.mouse.wheel(0, -240 * (engine === chromium ? dpr : 1))
  } else {
    await page.mouse.down()
    await page.mouse.move(...client([120, 60]), { steps: 4 })
    await page.mouse.up()
  }
  await page.waitForFunction(
    () => window.fixture.read().changes.some((v) => v.type === 'commit'),
    null,
    { timeout: 3000 },
  )
  const state = await read(page)
  if (wheel) assert.deepEqual(state.wheel, [...client([80, 60]), -240, 0, true])
  assert.ok(state.changes.some((v) => v.type === 'preview'))
  const change = state.changes.findLast((v) => v.type === 'commit')
  assert.equal(change.source, wheel ? 'wheel' : 'pointer')
  assert.equal(change.action, wheel ? 'zoom' : 'pan')
  near(change.domain, [2, 8])
  await page.mouse.move(1, 1)
  await page.evaluate(
    (domain) => window.fixture.acceptGesture(domain),
    change.domain,
  )
}

async function transition(page, renderer, client) {
  // Flush any queued CSS repaint before starting the transition.
  await page.clock.runFor(32)
  checkPaint(await screenshot(page), client, [['blue', 40, 80]])
  await page.evaluate(() => window.fixture.moveMark())
  await page.clock.runFor(160)
  if (renderer === 'Canvas') {
    // The two bitmaps crossfade. Picking follows the destination scene.
    return {
      hit: [200, 80, 'A'],
      paint: [
        ['fadedBlue', 40, 80],
        ['white', 120, 80],
        ['fadedBlue', 200, 80],
      ],
    }
  }
  // A mixed layer can begin a frame later. Check the midpoint against
  // the linear 320ms tween before pointing at the actual painted center.
  const { center } = (await screenshot(page)).bounds('blue')
  const left = client([0, 80])[0]
  const x = ((center[0] - left) * 240) / (client([240, 80])[0] - left)
  assert.ok(Math.abs(x - 120) <= 8.6, 'transition midpoint at ' + x)
  return {
    hit: [x, 80, 'A'],
    paint: [
      ['blue', x, 80],
      ['white', 40, 80],
      ['white', 200, 80],
    ],
  }
}

async function run(page, config) {
  const { id, renderer, layout, height } = config
  const { client } = layouts[layout]
  await page.mouse.move(1, 1)
  const layers = await page.evaluate(
    (options) => window.charts.mount(options),
    config,
  )
  assert.deepEqual(layers, {
    svg: renderer !== 'Canvas',
    canvas: renderer !== 'SVG',
  })
  if (id === 'controlledScroll') return controlled(page)
  if (id === 'resizeContainer') return responsive(page)
  if (id === 'fractional') return fractional(page, height)
  if (id === 'wheel' || id === 'drag') await gesture(page, config, client)
  if (id === 'tween') {
    const midpoint = await transition(page, renderer, client)
    await checkScene(page, config, midpoint)
    if (renderer !== 'Canvas')
      assert.equal((await read(page)).motion, 'running')
    await page.clock.runFor(208)
    await checkScene(page, config, {
      hit: [200, 80, 'A'],
      paint: [
        ['blue', 200, 80],
        ['white', 120, 80],
        ['white', 40, 80],
      ],
    })
    if (renderer !== 'Canvas')
      assert.equal((await read(page)).motion, 'finished')
    return
  }
  await checkScene(page, config, scenes[id])
}

async function checkScene(page, { id, layout }, test) {
  const { box, client } = layouts[layout]
  const move = (point) => page.mouse.move(...client(point).map(Math.round))
  const [x, y, target] = test.hit
  const pointer = client([x, y])

  const image = await screenshot(page)
  checkPaint(image, client, test.paint)
  checkLabels(id, image, client)
  for (const [px, py, expected] of test.probes ?? []) {
    const other = await hitAt(page, client([px, py]))
    assert.equal(other?.id ?? null, expected, 'probe at ' + [px, py])
  }
  const grouped = id === 'groupHover' || id === 'sharedCursor'
  if (grouped) {
    await page.locator('#plot > .ts-chart').focus()
    await move([120, 70])
    await checkGroup(page, 'C,A', 'above the middle dot')
    await move([120, 84])
    await checkGroup(page, 'C,B', 'inside the middle dot')
  }
  await move([x, y])
  if (id === 'resizeScene') {
    const initial = await read(page)
    assert.equal(initial.focus, 'A')
    checkFocus(await screenshot(page), client, id, test)
    await resize(page)
    assert.deepEqual((await read(page)).events, initial.events)
  }

  const hit = await hitAt(page, pointer)
  const scene = id === 'resizeScene' ? [40, 20] : [x, y]
  assert.equal(
    hit?.id ?? null,
    target,
    `client [${pointer}], scene [${scene}], expected ${target}, got ${hit?.id ?? 'no hit'}`,
  )
  near(hit.scene, scene)
  if (test.values) assert.deepEqual(hit.values, test.values)
  if (test.members) assert.deepEqual(hit.members, test.members)

  const state = await read(page)
  near(state.box, box)
  const [cx, cy, trusted] = state.events.at(-1)
  assert.ok(trusted, 'expected browser input')
  near([cx, cy], pointer.map(Math.round), 1)
  assert.equal(state.focus, test.free ? null : target, 'focus callback')
  if (test.free) near([state.value.x, state.value.y], [4, 5])
  const after = await screenshot(page)
  checkFocus(after, client, id, test)
  if (id === 'resizeScene') checkPaint(after, client, test.paint)
  if (grouped) {
    await checkGroup(page, 'C,B', 'below the middle dot')
    await page.evaluate(() => window.fixture.refresh())
    await checkGroup(page, 'C,B', 'after an update')
    await page.keyboard.press('Enter')
    await page.mouse.move(1, 1)
    await checkGroup(page, 'C,B', 'after pinning')
    await resize(page)
    await checkGroup(page, 'C,B', 'after resizing')
  }
}

const browser = await engine.launch()
const failures = []
let total = 0
try {
  for (const {
    cases,
    layout = 'scaled',
    dpr = 1,
    input = 'fields',
    height,
  } of matrix) {
    if (options.case && !cases.includes(options.case)) continue
    const page = await browser.newPage({
      viewport: {
        width: cases.includes('fractional') ? 1040 : 540,
        height: 530,
      },
      deviceScaleFactor: dpr,
    })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      if (cases.includes('tween')) {
        await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
        await page.clock.pauseAt(new Date('2026-01-01T00:00:16Z'))
      }
      await page.setContent(
        '<style>body{margin:0;width:1300px;height:1200px}#plot .ts-chart{width:100%;height:100%;display:block}</style><div id="plot"></div>',
      )
      await page.addScriptTag({ content: bundle.outputFiles[0].text })
      for (const id of cases) {
        if (options.case && id !== options.case) continue
        for (const renderer of renderers) {
          const config = { id, renderer, layout, input, dpr, height }
          const key = [id, renderer, layout, input, dpr + 'x'].join(' ')
          total++
          try {
            await run(page, config)
          } catch (error) {
            errors.push(error.message)
          } finally {
            await page.evaluate(() => window.fixture?.close())
          }
          if (errors.length)
            failures.push(key + ' — ' + errors.splice(0).join(', '))
        }
      }
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
if (failures.length)
  throw Error(
    failures.length +
      ' of ' +
      total +
      ' coordinate cases failed\n' +
      failures.join('\n'),
  )
console.log('Passed ' + total + ' coordinate cases in ' + engine.name())
