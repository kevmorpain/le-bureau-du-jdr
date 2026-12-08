import type { BackgroundData, ClassData, RaceData } from '~/data/character-builder'
import type { BackgroundPrerequisite } from '~~/shared/rules/creatureTypes'
import type { Effect } from '~~/server/db/schema/effects'
import { sumAbilityIncreases } from '~~/shared/rules/abilityScores'
import { creatureSizeLabel } from '~~/shared/rules/creatureSize'
import { languageLabel } from '~~/shared/rules/languages'
import type { EquipmentGroup } from '~~/shared/rules/startingEquipment'
import type { ContentText, PrivateCatalogDetails, PrivateClassFeature } from '~~/shared/utils/privateCatalog'
import type { BackgroundSuggestions } from '~~/server/db/schema/backgrounds'

/** Row and pack of a private card. Public cards have neither: their row is found by name among the public ones. */
interface PrivateCard {
  dbId?: number
  packId?: number
}

export type ClassCard = ClassData & PrivateCard & { privateFeatures?: PrivateClassFeature[] }
export type RaceCard = RaceData & PrivateCard
export type BackgroundCard = BackgroundData & PrivateCard & {
  prerequisite?: BackgroundPrerequisite | null
  fixedLanguages?: string[]
  feats?: ContentText[]
}

const PRIVATE_CARD_RE = /^private-(\d+)$/
const NEUTRAL_COLOR = '#a1a1aa'

export const getPrivateCardId = (dbId: number): string => `private-${dbId}`

export const getPrivateCardDbId = (cardId: string | null | undefined): number | null => {
  const dbId = PRIVATE_CARD_RE.exec(cardId ?? '')?.[1]
  return dbId === undefined ? null : Number(dbId)
}

interface ClassRow {
  id: number
  name: string
  packId?: number | null
  startingEquipment?: EquipmentGroup[] | null
}

export function createClassCard(
  { id, name, packId, startingEquipment }: ClassRow,
  details: PrivateCatalogDetails['classes'][number] | undefined,
  labels: { role: string, subclass: string },
): ClassCard {
  const features = details?.features ?? []
  const milestones = new Map<number, string[]>()
  for (const { level, name: feature, subclassId } of features) {
    if (level > 1 && subclassId === null) milestones.set(level, [...milestones.get(level) ?? [], feature])
  }
  return {
    id: getPrivateCardId(id),
    dbId: id,
    packId: packId ?? undefined,
    name,
    dbName: name,
    emoji: '✨',
    color: NEUTRAL_COLOR,
    role: labels.role,
    description: details?.description ?? '',
    subclassLabel: labels.subclass,
    features: features
      .filter(({ level, subclassId }) => level === 1 && subclassId === null)
      .map(feature => ({ name: feature.name, description: feature.description ?? '' })),
    equipment: startingEquipment ?? [],
    levelMilestones: Object.fromEntries([...milestones].map(([level, names]) => [level, names.join(' · ')])),
    privateFeatures: features,
  }
}

/** Names of what the class gives at this level, with its subclass. */
export function getNewFeatureNames(card: ClassCard | null | undefined, level: number, subclassId?: number | null): string[] {
  if (!card) return []
  if (card.privateFeatures) {
    return card.privateFeatures
      .filter(feature => feature.level === level && (feature.subclassId === null || feature.subclassId === subclassId))
      .map(feature => feature.name)
  }
  return (card.levelMilestones[level] ?? '').split(/[,+]/).map(name => name.trim()).filter(Boolean)
}

/** Colour of its badges: only the public classes have theirs in the theme. */
export const getClassBadgeColor = ({ id }: Pick<ClassCard, 'id'>): string => getPrivateCardDbId(id) === null ? id : 'neutral'

const getTextValues = (effects: readonly Effect[], type: 'language_proficiency' | 'tool_proficiency'): string[] =>
  effects.flatMap(effect => (effect.type === type ? [effect.value] : []))

export function createRaceCard(
  { id, name, packId }: { id: number, name: string, packId?: number | null },
  details: PrivateCatalogDetails['species'][number],
): RaceCard {
  const darkvision = details.effects.flatMap(effect => (effect.type === 'darkvision' ? [effect.value.range] : []))
  return {
    id: getPrivateCardId(id),
    dbId: id,
    packId: packId ?? undefined,
    name,
    emoji: '✨',
    dbName: null,
    description: details.description ?? '',
    abilityBonuses: sumAbilityIncreases(details.effects),
    speed: details.speed,
    size: creatureSizeLabel(details.size) ?? details.size,
    ...(darkvision.length ? { darkvision: Math.max(...darkvision) } : {}),
    traits: details.traits.map(trait => trait.name),
    languages: getTextValues(details.effects, 'language_proficiency').map(languageLabel),
  }
}

interface BackgroundRow {
  id: number
  name: string
  packId?: number | null
  description?: string
  featureName?: string
  featureDescription?: string
  prerequisite?: BackgroundPrerequisite | null
  startingEquipment?: EquipmentGroup[] | null
  suggestions?: BackgroundSuggestions | null
}

/** Its proficiencies come from its effects, as on the sheet. */
export function createBackgroundCard(
  row: BackgroundRow,
  details: PrivateCatalogDetails['backgrounds'][number] | undefined,
): BackgroundCard {
  const effects = details?.effects ?? []
  return {
    id: getPrivateCardId(row.id),
    dbId: row.id,
    packId: row.packId ?? undefined,
    dbName: null,
    name: row.name,
    description: row.description ?? '',
    skillProficiencies: effects.flatMap(effect => (effect.type === 'skill_proficiency' ? [effect.value.skill] : [])),
    toolProficiencies: getTextValues(effects, 'tool_proficiency'),
    fixedLanguages: getTextValues(effects, 'language_proficiency'),
    languages: 0,
    equipment: row.startingEquipment ?? [],
    featureName: row.featureName ?? '',
    featureDescription: row.featureDescription ?? '',
    suggestions: row.suggestions ?? { personality: [], ideals: [], bonds: [], flaws: [] },
    prerequisite: row.prerequisite,
    feats: details?.feats ?? [],
  }
}
