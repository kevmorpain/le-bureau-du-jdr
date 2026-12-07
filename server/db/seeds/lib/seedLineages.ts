import { and, eq, isNull } from 'drizzle-orm'
import * as schema from '../../schema'
import type { CreatureSize } from '../../schema/character_species'
import type { Effect } from '../../schema/effects'
import type { FeatureMeta } from '../../schema/features'
import type { Db } from '~~/server/utils/db'
import { effectIdFor } from '~~/server/utils/effectRows'
import { getCreatureTypes } from '../data/creatureTypes'
import { ensureFeatureChoice, type FeatureChoice } from './featureChoice'

// Moteur générique du modèle « espèce = base + lignées » (D17) : ajouter une espèce = 1 fichier de
// données + 1 ligne de registre, sans toucher au moteur. Idempotent (re-run sûr) et additif.

export interface SpeciesTraitData {
  name: string
  description: string
  effects?: Effect[]
  choice?: FeatureChoice
  meta?: FeatureMeta
}

export interface LineageData {
  name: string
  description: string
  traits: SpeciesTraitData[]
}

export interface LineageSpeciesData {
  name: string
  ruleset: '5' | '5.5'
  size: CreatureSize
  speed: number
  baseTraits: SpeciesTraitData[]
  lineageChoice: { name: string, description: string }
  lineages: LineageData[]
}

async function linkEffects(db: Db, featureId: number, effects: Effect[]) {
  for (const effect of effects) {
    const effectId = await effectIdFor(db, effect)
    await db.insert(schema.featureEffects).values({ featureId, effectId }).onConflictDoNothing()
  }
}

export interface LineageSeedReport {
  speciesInserted: number
  lineagesInserted: number
  featuresInserted: number
}

export async function seedLineages(db: Db, data: LineageSpeciesData): Promise<LineageSeedReport> {
  let speciesInserted = 0
  let lineagesInserted = 0
  let featuresInserted = 0

  const { name, ruleset, size, speed, baseTraits, lineageChoice, lineages } = data

  const existingBase = await db
    .select()
    .from(schema.characterSpecies)
    .where(and(eq(schema.characterSpecies.name, name), eq(schema.characterSpecies.ruleset, ruleset), isNull(schema.characterSpecies.packId)))
    .limit(1)
    .get()
  const base = existingBase ?? await db.insert(schema.characterSpecies).values({ name, ruleset, size, speed, creatureTypes: getCreatureTypes({ name, ruleset }) }).returning().get()
  if (!existingBase) speciesInserted++

  for (const trait of baseTraits) {
    const { effects, choice, ...traitData } = trait
    const exists = await db
      .select({ id: schema.features.id })
      .from(schema.features)
      .innerJoin(schema.speciesFeatures, eq(schema.speciesFeatures.featureId, schema.features.id))
      .where(and(eq(schema.speciesFeatures.speciesId, base.id), eq(schema.features.name, traitData.name)))
      .limit(1)
      .get()
    let featureId = exists?.id
    if (featureId == null) {
      const feature = await db.insert(schema.features).values({ ...traitData, featureType: 'species_trait', ruleset }).returning().get()
      featuresInserted++
      await linkEffects(db, feature.id, effects ?? [])
      await db.insert(schema.speciesFeatures).values({ speciesId: base.id, featureId: feature.id }).onConflictDoNothing()
      featureId = feature.id
    }
    if (choice) await ensureFeatureChoice(db, featureId, choice)
  }

  const existingChoice = await db
    .select({ id: schema.features.id })
    .from(schema.features)
    .innerJoin(schema.speciesFeatures, eq(schema.speciesFeatures.featureId, schema.features.id))
    .where(and(eq(schema.speciesFeatures.speciesId, base.id), eq(schema.features.name, lineageChoice.name)))
    .limit(1)
    .get()
  let choiceFeatureId: number
  if (existingChoice) {
    choiceFeatureId = existingChoice.id
  } else {
    const cf = await db.insert(schema.features).values({ name: lineageChoice.name, description: lineageChoice.description, featureType: 'species_trait', ruleset, levelRequired: 1 }).returning().get()
    featuresInserted++
    await db.insert(schema.speciesFeatures).values({ speciesId: base.id, featureId: cf.id }).onConflictDoNothing()
    choiceFeatureId = cf.id
  }
  const existingProg = await db.select({ id: schema.progression.id }).from(schema.progression).where(eq(schema.progression.featureId, choiceFeatureId)).limit(1).get()
  if (!existingProg) {
    await db.insert(schema.progression).values({ featureId: choiceFeatureId, kind: 'lineage', count: { op: 'fixed', value: 1 }, optionSource: { type: 'lineages' }, replaceable: false })
  }

  for (const lineage of lineages) {
    const existingLineage = await db
      .select()
      .from(schema.speciesLineages)
      .where(and(eq(schema.speciesLineages.speciesId, base.id), eq(schema.speciesLineages.name, lineage.name), isNull(schema.speciesLineages.packId)))
      .limit(1)
      .get()
    const lineageRow = existingLineage ?? await db.insert(schema.speciesLineages).values({ speciesId: base.id, name: lineage.name, description: lineage.description }).returning().get()
    if (!existingLineage) lineagesInserted++

    for (const trait of lineage.traits) {
      const { effects, choice, ...traitData } = trait
      const exists = await db
        .select({ id: schema.features.id })
        .from(schema.features)
        .where(and(eq(schema.features.lineageId, lineageRow.id), eq(schema.features.name, traitData.name)))
        .limit(1)
        .get()
      let featureId = exists?.id
      if (featureId == null) {
        const feature = await db.insert(schema.features).values({ ...traitData, featureType: 'lineage_feature', ruleset, lineageId: lineageRow.id, levelRequired: 1 }).returning().get()
        featuresInserted++
        await linkEffects(db, feature.id, effects ?? [])
        featureId = feature.id
      }
      if (choice) await ensureFeatureChoice(db, featureId, choice)
    }
  }

  return { speciesInserted, lineagesInserted, featuresInserted }
}
