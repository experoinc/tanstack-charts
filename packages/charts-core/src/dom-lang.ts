export function syncChartLang(root: Element, locale: string | undefined) {
  if (locale) root.setAttribute('lang', locale)
  else root.removeAttribute('lang')
}
