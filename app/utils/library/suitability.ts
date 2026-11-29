import type { Suitability } from '~~/shared/game'
import type { Translate } from '../setup/settings-summary'

/**
 * The words for a „Passt zu“ filter (#1055): one Suitability's label („FFA“), or several joined with „oder“ („FFA oder 1v1“), as the
 * „Spiele“ step's preset in free-for-all with two Players holds them. The select's value and the step's line both read it.
 */
export function suitabilityLabel(suitabilities: readonly Suitability[], t: Translate): string {
  const labels = suitabilities.map(suitability => t(`library.suitability.${suitability}`))
  if (labels.length < 2) return labels[0] ?? ''
  return t('library.suitabilityOr', { list: labels.slice(0, -1).join(', '), last: labels.at(-1) })
}
