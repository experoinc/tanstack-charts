import type { ChartScene, FormattedString, LocaleTag, SceneNode } from './types'

export type { FormattedString, LocaleTag } from './types'

type Locales = LocaleTag | readonly [LocaleTag, ...LocaleTag[]]

/** Marks text from a formatter or message catalog for display. */
export const formattedString = (value: string) => value as FormattedString

/** Validates and canonicalizes a BCP-47 locale tag via `Intl.getCanonicalLocales`. */
export function localeTag(value: string): LocaleTag {
  const [canonical] = Intl.getCanonicalLocales(value)
  if (!canonical) {
    throw new RangeError(`Expected a valid BCP-47 locale tag, got "${value}"`)
  }
  return canonical as LocaleTag
}

/** Creates a reused `Intl.NumberFormat` formatter for explicit `LocaleTag`s returning `FormattedString`. */
export function createNumberFormatter(
  locale: Locales,
  options?: Intl.NumberFormatOptions,
): (value: number) => FormattedString {
  const fmt = new Intl.NumberFormat(locale, options)
  return (value) => formattedString(fmt.format(value))
}

/** Creates a reused `Intl.DateTimeFormat` formatter for explicit `LocaleTag`s returning `FormattedString`. */
export function createDateFormatter(
  locale: Locales,
  options?: Intl.DateTimeFormatOptions,
): (value: Date) => FormattedString {
  const fmt = new Intl.DateTimeFormat(locale, options)
  return (value) => formattedString(fmt.format(value))
}

/** Creates a reused `Intl.Collator` comparator for explicit `LocaleTag`s compatible with `TransformOrderOptions.collator`. */
export const createCollator = (
  locale: Locales,
  options?: Intl.CollatorOptions,
): ((left: string, right: string) => number) =>
  new Intl.Collator(locale, options).compare

/** Collects every painted `SceneLabel.text` (including retargeted focus candidates) in a compiled scene for pseudo-localization CI audits. */
export function collectChartLabels(
  scene: Pick<ChartScene, 'nodes'>,
): readonly string[] {
  const labels: string[] = []
  const visit = (nodes: readonly SceneNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'label') labels.push(node.text)
      else if (node.kind === 'group') {
        visit(node.children)
        if (node.focus?.candidates) visit(node.focus.candidates)
      }
    }
  }
  visit(scene.nodes)
  return labels
}
