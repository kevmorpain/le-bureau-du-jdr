const ARCANUM_SOURCES = ['arcanum_6', 'arcanum_7', 'arcanum_8', 'arcanum_9'] as const
type ArcanumSource = typeof ARCANUM_SOURCES[number]

const arcanumLevelOf = (source: string | null | undefined): number | null =>
  source && (ARCANUM_SOURCES as readonly string[]).includes(source) ? Number((source as ArcanumSource).split('_')[1]) : null

const LABELS: Record<string, string> = {
  pact_chain: 'Pacte · Chaîne',
  pact_tome: 'Pacte · Tome',
  invocation: 'Manifestation',
  book_of_ancient_secrets: 'Livre des Ombres',
  feat: 'Don',
  species: 'Espèce',
  background: 'Historique',
}

export const spellSourceLabel = (source: string | null | undefined): string => {
  const arcanum = arcanumLevelOf(source)
  if (arcanum) return `Arcanum (niv. ${arcanum}) — 1/repos long`
  return (source && LABELS[source]) || ''
}
