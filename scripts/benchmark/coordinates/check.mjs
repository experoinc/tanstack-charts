import assert from 'node:assert/strict'
import { PNG } from 'pngjs'

export function near(actual, expected, tolerance = 0.03) {
  assert.ok(
    actual?.length === expected.length &&
      expected.every((v, i) => Math.abs(actual[i] - v) <= tolerance),
    'expected [' + expected + '], got [' + actual + ']',
  )
}

const colors = {
  blue: [24, 91, 191, 60],
  fadedBlue: [140, 173, 223, 32],
  green: [2, 148, 82, 70],
  red: [229, 27, 66, 75],
  white: [255, 255, 255, 23],
}

export async function screenshot(page) {
  const { width, height, data } = PNG.sync.read(
    await page.screenshot({ scale: 'css' }),
  )
  function matches(x, y, color) {
    const i = (y * width + x) * 4
    if (color === 'gray')
      return (
        data[i] < 198 &&
        Math.abs(data[i] - data[i + 2]) < 16 &&
        Math.abs(data[i] - data[i + 1]) < 16
      )
    const [r, g, b, tolerance] = colors[color]
    return (
      Math.abs(data[i] - r) < tolerance &&
      Math.abs(data[i + 1] - g) < tolerance &&
      Math.abs(data[i + 2] - b) < tolerance
    )
  }
  // A transformed stroke can straddle adjacent CSS pixels.
  function at([x, y], color, radius = 1) {
    for (let j = Math.floor(y) - radius; j <= Math.floor(y) + radius; j++)
      for (let i = Math.floor(x) - radius; i <= Math.floor(x) + radius; i++)
        if (matches(i, j, color)) return true
    return false
  }
  function bounds(color, left = 0, right = width) {
    let x0 = width,
      y0 = height,
      x1 = -1,
      y1 = -1,
      count = 0
    for (let y = 0; y < height; y++)
      for (let x = left; x < right; x++) {
        if (!matches(x, y, color)) continue
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
        count++
      }
    assert.ok(count, 'missing ' + color + ' ink')
    return {
      center: [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2],
      width: x1 - x0 + 1,
      height: y1 - y0 + 1,
      count,
    }
  }
  return { at, bounds }
}

export function checkPaint(image, client, samples) {
  for (const [color, x, y] of samples) {
    const point = client([x, y])
    if (color === 'glyph') {
      let ink = 0
      for (let dy = -11; dy <= 11; dy++)
        for (let dx = -11; dx <= 11; dx++)
          if (image.at([point[0] + dx, point[1] + dy], 'blue', 0)) ink++
      assert.ok(ink >= 10, 'missing glyph at ' + point)
    } else
      assert.ok(
        image.at(point, color, color === 'white' ? 0 : 1),
        'expected ' + color + ' at ' + point,
      )
  }
}

export function checkLabels(id, image, client) {
  if (id === 'rotateText') {
    const { width, height } = image.bounds('blue')
    const pixel = client([1, 0])[0] - client([0, 0])[0]
    assert.ok(
      height / pixel >= 34 && height / pixel <= 72 && width / pixel <= 18,
      'shortened vertical label',
    )
    return
  }
  if (!['thinTicks', 'rotateTicks', 'formatTicks'].includes(id)) return
  const vertical = id === 'rotateTicks'
  const ink = (x, y) => image.at(client([x, y]), 'gray')
  const columns = []
  for (let x = 24; x < 216; x++) {
    for (let y = vertical ? 117 : 111; y < (vertical ? 150 : 126); y++) {
      if (ink(x, y)) {
        columns.push(x)
        break
      }
    }
  }
  const occupied = (x) => columns.some((i) => Math.abs(i - x) <= 6)
  if (id === 'thinTicks') {
    const clusters = columns.filter((x, i) => i === 0 || x - columns[i - 1] > 7)
    assert.ok(
      occupied(120) && clusters.length >= 2 && clusters.length < 9,
      'expected fewer labels including the center tick',
    )
  } else {
    for (let x = 60; x <= 180; x += 15)
      assert.ok(occupied(x), 'missing tick label at ' + x)
    if (vertical)
      assert.ok(
        columns.some((x) => ink(x, 131)),
        'expected vertical tick labels',
      )
  }
}

export function checkFocus(image, client, id, { hit, ring = hit, free }) {
  if (free || id === 'clip') {
    // The clip edge cuts off the left arc. Crosshairs extend in all four directions.
    const offsets = free
      ? [
          [0, -26],
          [0, 26],
          [26, 0],
          [-26, 0],
        ]
      : [
          [0, -10],
          [0, 10],
          [10, 0],
        ]
    for (const [dx, dy] of offsets) {
      const pt = client([ring[0] + dx, ring[1] + dy])
      assert.ok(image.at(pt, 'red', 2), 'missing focus ink at ' + pt)
    }
    return
  }
  const { center, count } = image.bounds('red')
  assert.ok(count >= 30, 'incomplete focus ring')
  near(center, client(ring), 2)
}
