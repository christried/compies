/** What a Party's number in the Award ceremony is called: „9 P.“, in a bracket the games it won, „3 Siege“ (#693). */
export function useCeremonyCount(): (count: number) => string {
  const { t } = useI18n()
  const { countsWins } = usePairingPlan()
  return count => (countsWins.value ? t('ceremony.wins', { n: count }, count) : t('ceremony.pts', { n: count }))
}
