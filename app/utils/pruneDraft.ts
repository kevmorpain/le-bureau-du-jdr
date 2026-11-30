import type { BuilderState } from '~/composables/useCharacterBuilder'
import type { Catalog } from '~~/shared/rules/resolve'
import { getPickedItemId } from '~~/shared/rules/startingEquipment'
import { getPrivateCardDbId } from './contentCards'

export interface AvailableContent {
  classes: readonly { id: number, subclasses: readonly { id: number }[] }[]
  species: readonly { id: number }[]
  backgrounds: readonly { id: number }[]
  feats: readonly { id: number }[]
  spells: readonly { id: number }[]
  items: readonly { id: number }[]
  progressions: Catalog['progressions']
}

/** Removes from a draft what its account can no longer use, and keeps the texts. Returns whether something was removed. */
export function pruneDraft(draft: BuilderState, content: AvailableContent): boolean {
  const before = JSON.stringify(draft)
  const toIds = (rows: readonly { id: number }[]) => new Set(rows.map(row => row.id))
  const classIds = toIds(content.classes)
  const subclassIds = toIds(content.classes.flatMap(cls => cls.subclasses))
  const speciesIds = toIds(content.species)
  const backgroundIds = toIds(content.backgrounds)
  const featIds = toIds(content.feats)
  const spellIds = toIds(content.spells)
  const itemIds = toIds(content.items)
  const progressions = new Map(content.progressions.map(progression => [progression.progressionId, progression]))
  const lineageIds = new Set(content.progressions.flatMap(({ options = [] }) => options.flatMap(option => option.lineageId ?? [])))

  const isCardGone = (cardId: string | null, ids: ReadonlySet<number>) => {
    const dbId = getPrivateCardDbId(cardId)
    return dbId !== null && !ids.has(dbId)
  }
  const filterRecord = <T>(record: Record<number, T>, keep: (id: number, value: T) => T | null): Record<number, T> =>
    Object.fromEntries(Object.entries(record).flatMap(([key, value]) => {
      const kept = keep(Number(key), value)
      return kept === null ? [] : [[key, kept]]
    }))
  const keepSpells = (ids: number[]) => ids.filter(id => spellIds.has(id))

  if (isCardGone(draft.raceId, speciesIds)) Object.assign(draft, { raceId: null, subraceId: null })
  // A lineage of the catalog is known by its id, a public subrace without one by a slug.
  if (/^\d+$/.test(draft.subraceId ?? '') && !lineageIds.has(Number(draft.subraceId))) draft.subraceId = null
  if (isCardGone(draft.classId, classIds)) {
    Object.assign(draft, { classId: null, subclass: null, subclassId: null, skills: [], expertiseSkills: [], hpMode: 'average', hpRolled: null, hpManual: null })
  }
  if (draft.subclassId !== null && !subclassIds.has(draft.subclassId)) Object.assign(draft, { subclass: null, subclassId: null })
  if (isCardGone(draft.backgroundId, backgroundIds)) draft.backgroundId = null

  if (draft.bonusFeatureId !== null && !featIds.has(draft.bonusFeatureId)) draft.bonusFeatureId = null
  draft.asiFeats = filterRecord(draft.asiFeats, (_level, featureId) => (featIds.has(featureId) ? featureId : null))
  draft.featChoices = filterRecord(draft.featChoices, (featureId, choices) => {
    if (!featIds.has(featureId)) return null
    const { spellId, ...others } = choices
    return spellId !== undefined && !spellIds.has(spellId) ? others : choices
  })

  draft.choicePicks = filterRecord(draft.choicePicks, (id, picks) =>
    progressions.has(id) ? picks.filter(pick => typeof pick === 'string' || spellIds.has(pick)) : null)
  draft.featurePicks = filterRecord(draft.featurePicks, (id, picks) => {
    const options = new Set(progressions.get(id)?.options?.map(option => option.featureId))
    return progressions.has(id) ? picks.filter(pick => options.has(pick)) : null
  })
  draft.abilityScorePicks = filterRecord(draft.abilityScorePicks, (id, bonuses) => (progressions.has(id) ? bonuses : null))

  draft.selectedCantrips = keepSpells(draft.selectedCantrips)
  draft.selectedSpells = keepSpells(draft.selectedSpells)
  draft.preparedSpells = keepSpells(draft.preparedSpells)
  draft.selectedPactBoonCantripIds = keepSpells(draft.selectedPactBoonCantripIds)
  draft.bookOfAncientSecretsSpellIds = keepSpells(draft.bookOfAncientSecretsSpellIds)
  draft.arcaneMysteriumSpellIds = filterRecord(draft.arcaneMysteriumSpellIds, (_level, id) => (spellIds.has(id) ? id : null))

  draft.equipmentSelection = {
    ...draft.equipmentSelection,
    picks: Object.fromEntries(Object.entries(draft.equipmentSelection.picks).filter(([, pick]) => {
      const itemId = getPickedItemId(pick)
      return itemId === null || itemIds.has(itemId)
    })),
  }
  return JSON.stringify(draft) !== before
}
