import { scaleLinear } from 'd3-scale'
import { describe, expect, it } from 'vitest'
import {
  arrowNumericColumn,
  columnarAreaY,
  columnarDot,
  columnarLineY,
  isNumericChunkValid,
  numericBuffer,
} from './columnar'
import { sortedBound, sortedWindow } from './columnar-internal'
import { areaY } from './area'
import { dot } from './dot'
import { lineY } from './line'
import { createChartScene, defineChart } from './scene'
import { renderChartSvg } from './svg'
import type { NumericChunk, NumericColumnSortOrder } from './columnar'

function sliced(rows: (number | null)[], offset = 3) {
  const buffer = new Float64Array(rows.length + offset)
  const nullBitmap = new Uint8Array(Math.ceil(buffer.length / 8))
  rows.forEach((value, i) => {
    const bit = offset + i
    buffer[bit] = value ?? 999
    if (value !== null)
      nullBitmap[bit >>> 3] = nullBitmap[bit >>> 3]! | (1 << (bit & 7))
  })
  return {
    values: buffer.subarray(offset),
    length: rows.length,
    offset,
    nullBitmap,
    nullCount: -1,
  }
}
function arrow(groups: (number | null)[][], sorted?: NumericColumnSortOrder) {
  return arrowNumericColumn(
    {
      length: groups.reduce((n, g) => n + g.length, 0),
      data: groups.map((g) => sliced(g)),
    },
    { sorted },
  )
}
describe('numeric columns', () => {
  it('visits clipped ranges without copying', () => {
    for (const values of [
      new Float64Array([0, 1, 2, 3]).subarray(1),
      new Float32Array([1, 2, 3]),
      new Int32Array([1, 2, 3]),
      [1, 2, 3],
    ]) {
      const column = numericBuffer(values)
      const chunks: NumericChunk[] = []
      const collect = (chunk: NumericChunk) => {
        chunks.push(chunk)
      }
      column.visit(collect, { start: 1, end: 20 })
      column.visit(collect, { start: 3 })
      column.visit(collect, { start: 2, end: 1 })
      expect(chunks).toHaveLength(1)
      expect(chunks[0]?.values).toBe(values)
      expect(chunks[0]).toMatchObject({
        start: 1,
        valueOffset: 1,
        length: 2,
        bitmapOffset: 0,
        nullCount: 0,
      })
      expect(() => column.visit(collect, { start: -1 })).toThrow(RangeError)
      expect(() => column.visit(collect, { end: 1.2 })).toThrow(RangeError)
    }
  })
  it.each([1, 3, 7, 13])(
    'separates sliced values from bit offset %i',
    (offset) => {
      const chunk = sliced([1, null, 3], offset)
      for (const nullCount of [-1, 1, undefined, 0]) {
        const column = arrowNumericColumn({
          length: 3,
          data: [{ ...chunk, nullCount }],
        })
        const seen: NumericChunk[] = []
        column.visit(
          (c) => {
            seen.push(c)
          },
          { start: 1 },
        )
        const c = seen[0]!
        expect(c.values).toBe(chunk.values)
        expect(c.values[c.valueOffset + 1]).toBe(3)
        expect(c.bitmapOffset).toBe(offset + 1)
        expect(isNumericChunkValid(c, 0)).toBe(nullCount === 0)
        expect(isNumericChunkValid(c, 1)).toBe(true)
      }
    },
  )
  it('skips empty chunks, clips both ends and stops early', () => {
    const column = arrow([[], [1, 2], [], [3, 4], [5]])
    const seen: number[] = []
    column.visit(
      (c) => {
        seen.push(c.start, c.length)
        return false
      },
      { start: 1 },
    )
    column.visit(
      (c) => {
        seen.push(c.start, c.length)
      },
      { start: 1, end: 3 },
    )
    expect(seen).toEqual([1, 1, 1, 1, 2, 1])
  })
  it('validates metadata before traversal', () => {
    const chunk = sliced([1, 2], 7)
    const short = { ...chunk, nullBitmap: new Uint8Array(1) }
    for (const data of [
      short,
      { ...chunk, offset: -1 },
      { ...chunk, length: -1 },
      { ...chunk, values: [1] },
    ]) {
      expect(() => arrowNumericColumn({ length: 2, data: [data] })).toThrow(
        RangeError,
      )
    }
    for (const length of [-1, 3])
      expect(() => arrowNumericColumn({ length, data: [chunk] })).toThrow(
        RangeError,
      )
    for (const extent of [
      [1, 0],
      [NaN, 1],
      [0, Infinity],
    ] as const)
      expect(() => numericBuffer([], { extent })).toThrow(RangeError)
    arrowNumericColumn({ length: 2, data: [short], nullCount: 0 }).visit(
      (c) => {
        expect(c.nullBitmap).toBeUndefined()
      },
    )
  })
})

it('matches a linear search across 10,000 sparse sorted vectors', () => {
  let seed = 329
  function random(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
  function check(
    rows: (number | null)[],
    sorted: NumericColumnSortOrder,
    min: number,
    max: number,
  ) {
    const groups: (number | null)[][] = []
    for (let i = 0; i < rows.length;) {
      const size = 1 + random(8)
      groups.push(rows.slice(i, i + size))
      i += size
    }
    const col = arrow(groups, sorted)
    const valid = rows.flatMap((v, i) =>
      v !== null && Number.isFinite(v) ? [{ v, i }] : [],
    )
    const asc = sorted === 'asc'
    const first =
      valid.find(({ v }) => (asc ? v >= min : v <= max))?.i ?? rows.length
    const after =
      valid.find(({ v }) => (asc ? v > max : v < min))?.i ?? rows.length
    const previous = valid.filter(({ i }) => i < first).at(-1)?.i ?? first
    const window = sortedWindow(col, [min, max])
    expect([
      sortedBound(col, { target: asc ? min : max, upper: false }),
      sortedBound(col, { target: asc ? max : min, upper: true }),
      window.start,
      window.end,
    ]).toEqual([first, after, previous, Math.min(rows.length, after + 1)])
  }
  check([10, NaN, 30], 'asc', 30, 30)
  check([10, NaN, 30], 'asc', 10, 10)
  check([null, null], 'asc', 0, 1)
  check([null, 3, 3, null, 1, null], 'desc', 3, 3)
  for (let trial = 0; trial < 10000; trial++) {
    let value = -5
    const rows = Array.from({ length: random(60) }, () => {
      switch (random(8)) {
        case 0:
          return null
        case 1:
          return NaN
        case 2:
          return Infinity
        default:
          return (value += random(2))
      }
    })
    const min = random(25) - 8
    const desc = random(2) === 1
    check(
      desc ? rows.reverse() : rows,
      desc ? 'desc' : 'asc',
      min,
      min + random(8),
    )
  }
})

const size = { width: 480, height: 260 }
const scales = { x: { scale: scaleLinear }, y: { scale: scaleLinear } }
const svgOptions = { ariaLabel: 'Series' }
function drawing(scene: Parameters<typeof renderChartSvg>[0]) {
  return renderChartSvg(scene, svgOptions)
    .split('<g data-ts-key="axes"')[0]!
    .replace(/ data-ts-key="[^"]*"/g, '')
}
describe('columnar scenes', () => {
  it('matches row geometry across independent gaps and chunk boundaries', () => {
    const x = arrow([[0], [1, 2, 3], [4, 5]])
    const y = arrow([
      [1, 2, null],
      [4, 5, 6],
    ])
    const y0 = arrow([[0, 1], [2, 1, null], [2]])
    const rows = [1, 2, null, 4, 5, 6].map((y, x) => ({
      x,
      y,
      base: [0, 1, 2, 1, null, 2][x],
    }))
    const columns = [
      columnarLineY({ x, y }),
      columnarAreaY({ x, y, y0 }),
      columnarDot({ x, y }),
      columnarLineY({ y }),
      columnarAreaY({ y }),
      columnarAreaY({ y, y0: -2 }),
    ]
    const ordinary = [
      lineY(rows, { x: 'x', y: 'y' }),
      areaY(rows, { x: 'x', y1: 'base', y2: 'y' }),
      dot(rows, { x: 'x', y: 'y' }),
      lineY(rows, { y: 'y' }),
      areaY(rows, { y: 'y' }),
      areaY(rows, { y1: -2, y2: 'y' }),
    ]
    columns.forEach((mark, i) => {
      const actual = createChartScene(
        defineChart({ scales, marks: [mark] }),
        size,
      )
      const expected = createChartScene(
        defineChart({ scales, marks: [ordinary[i]!] }),
        size,
      )
      expect(actual.points.map((p) => [p.datumIndex, p.x, p.y])).toEqual(
        expected.points.map((p) => [p.datumIndex, p.x, p.y]),
      )
      expect(drawing(actual)).toEqual(drawing(expected))
    })
  })
  it('preserves drawing while omitting interaction', () => {
    const y = numericBuffer([2, 3, 4])
    for (const make of [columnarLineY, columnarAreaY, columnarDot]) {
      const draw = (interactive: boolean) =>
        createChartScene(
          defineChart({ scales, marks: [make({ y, interactive })] }),
          size,
        )
      const active = draw(true),
        passive = draw(false)
      expect(active.points[1]?.datum).toMatchObject({ index: 1, x: 1, y: 3 })
      expect(passive.points).toEqual([])
      expect(drawing(passive)).toEqual(drawing(active))
    }
  })
  it('rejects mismatched lengths and ignores invalid radii or coordinates', () => {
    const y = numericBuffer([2, 3, 4, 5, 6, Infinity])
    const short = numericBuffer([])
    expect(() => columnarLineY({ x: short, y })).toThrow(RangeError)
    expect(() => columnarAreaY({ y, y0: short })).toThrow(RangeError)
    expect(() => columnarDot({ y, r: short })).toThrow(RangeError)
    const scene = createChartScene(
      defineChart({
        scales,
        marks: [
          columnarDot({
            y,
            r: arrow([
              [1, null],
              [-2, Infinity, 3, 4],
            ]),
          }),
        ],
      }),
      size,
    )
    expect(scene.points.map((p) => p.datumIndex)).toEqual([0, 4])
  })
  it('keeps domain channels bounded and trusts supplied extents', () => {
    const x = {
      ...numericBuffer([0, 1, 2, 3], { extent: [0, 3] }),
      visit() {
        throw new Error('unexpected domain scan')
      },
    }
    const y = arrow([
      [null, 4],
      [NaN, 8],
    ])
    const initialized = columnarAreaY({
      x,
      y,
      y0: numericBuffer([-2, 1, 3, 4]),
    }).initialize({ markIndex: 0 })
    expect(initialized.channels.x?.values).toEqual([0, 3])
    expect(initialized.channels.y?.values).toEqual([-2, 8])
    expect(
      columnarAreaY({ y }).initialize({ markIndex: 0 }).channels.y?.includeZero,
    ).toBe(true)
  })
  it('maps translated viewport neighbors at the same positions as row marks', () => {
    const values = Array.from({ length: 21 }, (_, i) => i)
    const x = numericBuffer(values, { sorted: 'asc', extent: [0, 20] })
    const view = {
      ...scales,
      x: {
        scale: scaleLinear,
        viewport: { domain: [8, 12] as const, translate: 150 },
      },
    }
    const ordinary = [
      lineY(values),
      areaY(values),
      dot(values, { x: (d) => d, y: (d) => d }),
    ]
    const columns = [
      columnarLineY({ x, y: x }),
      columnarAreaY({ x, y: x }),
      columnarDot({ x, y: x }),
    ]
    columns.forEach((mark, i) => {
      const actual = createChartScene(
        defineChart({ scales: view, marks: [mark] }),
        size,
      )
      const expected = createChartScene(
        defineChart({ scales: view, marks: [ordinary[i]!] }),
        size,
      )
      expect(actual.points.map((p) => [p.datumIndex, p.x, p.y])).toEqual(
        expected.points.slice(6, 12).map((p) => [p.datumIndex, p.x, p.y]),
      )
      expect(renderChartSvg(actual, svgOptions)).toContain('clip-path')
    })
  })
})
