import type { MaybeRefOrGetter } from 'vue'
import type { SubraceData } from '~/data/character-builder'
import type { Effect } from '~~/server/db/schema/effects'
import type { Ruleset } from '~~/shared/rules/ruleset'

/**
 * Picker de sous-race PILOTÉ PAR LE CATALOGUE pour les espèces « base + lignée » (D17) : expose les
 * lignées sous la MÊME forme que le blob `RaceData` (plus leur `lineageId`), si bien que `StepRace`
 * fonctionne sans réécriture. `base` est RÉACTIF ; `lineageSubraces` reste `[]` tant que la
 * structure chargée ne correspond pas à la base courante (évite un flash pendant le refetch).
 * Une espèce SANS lignée est acceptée (`lineageSubraces` vide) : seuls ses effets servent alors.
 */

interface CatalogLineage {
  id: number
  name: string
  description: string | null
  abilityBonuses: Partial<Record<string, number>>
  speed: number
  darkvision: number | null
  traits: string[]
  effects: Effect[]
}
interface CatalogSpeciesRich {
  id: number
  name: string
  speed: number
  size: string
  effects: Effect[]
  lineages: CatalogLineage[]
}

/** `base`: the name of a public species, or the id of a private one, which may share its name. */
export function useSpeciesLineages(base: MaybeRefOrGetter<string | number | null>, ruleset: MaybeRefOrGetter<Ruleset>) {
  const { extended, extendedQuery } = useExtendedContent()
  const { hasPrivateContent } = useContentAccess()
  const speciesQuery = useCatalogQuery(ruleset)
  const { data: species, status: speciesStatus } = useFetch<{ id: number, name: string, packId?: number }[]>(useCatalogUrl('species'), {
    ...useSharedRequest(),
    query: speciesQuery,
    default: () => [],
  })
  const baseSpeciesId = computed(() => {
    const value = toValue(base)
    if (typeof value === 'number') return value
    const n = value?.trim().toLowerCase()
    if (!n) return null
    return species.value?.find(s => s.packId == null && s.name.trim().toLowerCase() === n)?.id ?? null
  })

  // Charge la structure riche dès que l'id de base est connu (immediate:false → pas d'appel à id=0).
  // ⚠️ `watch: false` FIGE la clé à la création : les instances nées sur la même URL partagent une entrée
  // dont le handler est celui de la première. Tous les appelants doivent dériver `base` du même état.
  const { data: rich, refresh } = useFetch<CatalogSpeciesRich | null>(
    useCatalogUrl(() => `species/${baseSpeciesId.value ?? 0}`),
    { query: extendedQuery, default: () => null, immediate: false, watch: false },
  )
  // Refetch quand la base OU le drapeau étendu change (les lignées gatées apparaissent/disparaissent).
  watch([baseSpeciesId, extended, hasPrivateContent], ([id]) => {
    if (id) refresh()
  }, { immediate: true })

  const lineageSubraces = computed<SubraceData[]>(() => {
    // Ne rend les lignées que si la structure chargée correspond à la base courante (anti-flash).
    if (!rich.value || rich.value.id !== baseSpeciesId.value) return []
    return rich.value.lineages.map(l => ({
      id: String(l.id),
      name: l.name,
      dbName: null,
      abilityBonuses: l.abilityBonuses,
      speed: l.speed,
      darkvision: l.darkvision ?? undefined,
      description: l.description ?? '',
      traits: l.traits,
      lineageId: l.id,
    }))
  })

  // Effets de l'espèce et de la lignée choisie : ce que la fiche créée en dérivera.
  function effectsFor(lineageId: number | null): Effect[] {
    if (!rich.value || rich.value.id !== baseSpeciesId.value) return []
    const lineage = rich.value.lineages.find(l => l.id === lineageId)
    return [...rich.value.effects, ...(lineage?.effects ?? [])]
  }
  // Tant que c'est faux, `effectsFor` rend `[]` par défaut de chargement, pas parce que l'espèce n'a rien.
  const effectsLoaded = computed(() => {
    if (!toValue(base)) return true
    if (baseSpeciesId.value == null) return speciesStatus.value === 'success'
    return rich.value?.id === baseSpeciesId.value
  })

  return { baseSpeciesId, lineageSubraces, effectsFor, effectsLoaded }
}
