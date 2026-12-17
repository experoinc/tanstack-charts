import type { RenderChartOptions } from './types'

export function number(value: number): string {
  return String(Math.round(value * 100) / 100)
}

const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

const unsafeCharacter =
  /[&<>\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Cs}/gu

function escapeCharacter(character: string): string {
  return entities[character] ?? '\uFFFD'
}

export function escapeText(value: string): string {
  return value.replace(unsafeCharacter, escapeCharacter)
}

export function escapeAttribute(value: string): string {
  return value
    .replace(unsafeCharacter, escapeCharacter)
    .replace(/"/g, entities['"'])
}

type SurfaceAriaOptions = Pick<
  RenderChartOptions,
  'ariaLabel' | 'ariaDescription' | 'ariaRoleDescription'
>

interface SurfaceAttributeTarget {
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

export function renderAttribute(
  name: string,
  value: string | number | undefined,
): string {
  return value == null
    ? ''
    : ` ${name}="${typeof value === 'number' ? number(value) : escapeAttribute(value)}"`
}

export function renderSurfaceAriaAttributes(
  options: SurfaceAriaOptions,
  locale: string | undefined,
  includeDescriptionAttribute: boolean,
): string {
  return (
    ' role="img"' +
    renderAttribute(
      'aria-roledescription',
      (options.ariaRoleDescription ?? 'chart').trim() || undefined,
    ) +
    renderAttribute('aria-label', options.ariaLabel) +
    renderAttribute(
      'aria-description',
      (includeDescriptionAttribute && options.ariaDescription) || undefined,
    ) +
    renderAttribute('lang', locale || undefined)
  )
}

export function syncSurfaceAriaAttributes(
  root: SurfaceAttributeTarget,
  options: SurfaceAriaOptions,
  locale: string | undefined,
): void {
  const set = (name: string, value: string | undefined) => {
    if (value) {
      if (root.getAttribute(name) !== value) root.setAttribute(name, value)
    } else if (root.getAttribute(name) !== null) {
      root.removeAttribute(name)
    }
  }
  set('role', 'img')
  set('aria-roledescription', (options.ariaRoleDescription ?? 'chart').trim())
  set('aria-label', options.ariaLabel)
  set('aria-description', options.ariaDescription)
  set('lang', locale)
}
