import type { ChartValue } from './types'

export function formatDefaultDate(value: Date, locale?: string): string {
  return value.toLocaleDateString(locale || undefined)
}

export function formatDefaultDateTime(value: Date, locale?: string): string {
  return value.toLocaleString(locale || undefined)
}

export function formatDefaultNumber(value: number, locale?: string): string {
  return value.toLocaleString(locale || undefined)
}

export function formatDefaultChartValue(
  value: ChartValue,
  locale?: string,
): string {
  return value instanceof Date
    ? formatDefaultDate(value, locale)
    : String(value)
}
