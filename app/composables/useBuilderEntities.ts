import type { MaybeRefOrGetter } from 'vue'
import type { MulticlassPrerequisites } from '~~/shared/rules/multiclass'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { SpellcastingType } from '~~/shared/rules/spellcasting'
import { resolveClassSpellcasting, spellcastingInfoOf, type SpellcastingInfo } from '~~/shared/rules/classSpellcasting'
import type { SpellRules, SubclassSpellRules } from '~~/shared/rules/spellRules'
import { hitDieValueOf } from '~~/shared/rules/hitDice'
import type { ClassProficiencyGrants } from '~~/server/utils/classProficiencyDerivation'
import { resolveLines, type CatalogItem } from '~~/shared/rules/startingEquipment'

// Unique point de résolution « slug/name → dbId » : le reste du builder ne manipule que des ids.
// `spellRules` is optional: a response may still predate it, for instance during a deployment.
export type DbSubclass = {
  id: number
  name: string
  description?: string | null
  spellcastingAbility?: string | null
  spellRules?: SubclassSpellRules | null
}
export type DbClass = {
  id: number
  name: string
  hitDice: string
  spellcastingType: SpellcastingType
  spellcastingAbility: string | null
  spellRules?: SpellRules | null
  subclassLevel: number
  multiclassSkillCount: number
  multiclassPrerequisites: MulticlassPrerequisites
  proficiencies: ClassProficiencyGrants
  subclasses: DbSubclass[]
}

// Part of the URL, so that the browser and the service worker never reuse a response from before a field the app needs
// (2: `spellRules`). Increase it with the next one.
const CLASSES_RESPONSE_VERSION = 2

const NO_PROFICIENCIES: ClassProficiencyGrants = { start: [], savingThrows: [], multiclass: [] }
type DbSpecies = { id: number, name: string }
type DbBackground = { id: number, name: string }
type DbItem = CatalogItem

export function useBuilderEntities(ruleset: MaybeRefOrGetter<Ruleset>) {
  const query = useCatalogQuery(ruleset)
  const { data: classes } = useFetch<DbClass[]>('/api/catalog/classes', {
    query: computed(() => ({ ...query.value, v: CLASSES_RESPONSE_VERSION })),
    default: () => [],
  })
  const { data: species } = useFetch<DbSpecies[]>('/api/catalog/species', {
    query,
    default: () => [],
  })
  const { data: backgrounds } = useFetch<DbBackground[]>('/api/catalog/backgrounds', {
    query,
    default: () => [],
  })
  // `/api/items` n'a pas (encore) de filtre `source` côté serveur → pas de query extended ici.
  const { data: items } = useFetch<DbItem[]>('/api/items', {
    default: () => [],
  })

  // Résolution stricte (exacte, insensible à la casse) : `null` si absent, pour exposer tôt les divergences.

  const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

  function resolveClassId(dbName: string | null | undefined): number | null {
    if (!dbName) return null
    return classes.value?.find(c => norm(c.name) === norm(dbName))?.id ?? null
  }

  function resolveSubclassId(classDbName: string | null | undefined, subclassDbName: string | null | undefined): number | null {
    if (!classDbName || !subclassDbName) return null
    const cls = classes.value?.find(c => norm(c.name) === norm(classDbName))
    return cls?.subclasses.find(s => norm(s.name) === norm(subclassDbName))?.id ?? null
  }

  function resolveSpeciesId(dbName: string | null | undefined): number | null {
    if (!dbName) return null
    return species.value?.find(s => norm(s.name) === norm(dbName))?.id ?? null
  }

  function resolveBackgroundId(dbName: string | null | undefined): number | null {
    if (!dbName) return null
    return backgrounds.value?.find(b => norm(b.name) === norm(dbName))?.id ?? null
  }

  // ── Identité de sous-classe (catalogue) ─────────────────────────────────────

  function subclassCatalogFor(classDbId: number | null | undefined): { subclassLevel: number, subclasses: DbSubclass[] } | null {
    if (classDbId == null) return null
    const cls = classes.value?.find(c => c.id === classDbId)
    return cls ? { subclassLevel: cls.subclassLevel, subclasses: cls.subclasses } : null
  }

  function multiclassSkillCountFor(classDbId: number | null | undefined): number {
    if (classDbId == null) return 0
    return classes.value?.find(c => c.id === classDbId)?.multiclassSkillCount ?? 0
  }

  function multiclassPrerequisitesFor(classDbId: number | null | undefined): MulticlassPrerequisites {
    if (classDbId == null) return []
    return classes.value?.find(c => c.id === classDbId)?.multiclassPrerequisites ?? []
  }

  // Dé de vie et incantation : `null` tant que la classe n'est pas résolue dans le catalogue.
  function hitDieFor(classDbId: number | null | undefined): number | null {
    if (classDbId == null) return null
    return hitDieValueOf(classes.value?.find(c => c.id === classDbId)?.hitDice)
  }

  function getClass(classDbId: number | null | undefined): DbClass | null {
    return classes.value?.find(c => c.id === classDbId) ?? null
  }

  function castingFor(classDbId: number | null | undefined): SpellcastingInfo | null {
    const cls = getClass(classDbId)
    return cls ? spellcastingInfoOf(resolveClassSpellcasting(cls)) : null
  }

  function classProficienciesFor(classDbId: number | null | undefined): ClassProficiencyGrants {
    if (classDbId == null) return NO_PROFICIENCIES
    return classes.value?.find(c => c.id === classDbId)?.proficiencies ?? NO_PROFICIENCIES
  }

  function resolveItemIds(itemNames: string[]): { ids: number[], unresolved: string[] } {
    const { entries, unresolved } = resolveLines(itemNames.map(name => ({ name, quantity: 1 })), items.value ?? [])
    return { ids: entries.map(e => e.itemId), unresolved }
  }

  return {
    classes,
    species,
    backgrounds,
    items,
    resolveClassId,
    resolveSubclassId,
    resolveSpeciesId,
    resolveBackgroundId,
    resolveItemIds,
    subclassCatalogFor,
    multiclassSkillCountFor,
    multiclassPrerequisitesFor,
    classProficienciesFor,
    hitDieFor,
    getClass,
    castingFor,
  }
}
