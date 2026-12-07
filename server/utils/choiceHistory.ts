import { asc, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Effect } from '~~/server/db/schema/effects'
import type { FeatureType } from '~~/server/db/schema/features'
import type { Db } from '~~/server/utils/db'
import { choiceProficiencyEffect } from '~~/server/utils/choicePicks'
import type { AbilityKey } from '~~/shared/rules/abilities'
import type { ChoiceKind } from '~~/shared/rules/choices'

export interface ChoiceHistoryEntry {
  id: number
  kind: ChoiceKind
  classLevel: number | null
  carrier: {
    id: number
    name: string
    featureType: FeatureType
    classId: number | null
    subclassId: number | null
    lineageId: number | null
    levelRequired: number | null
  }
  value: string | null
  abilityId: AbilityKey | null
  payload: Partial<Record<AbilityKey, number>> | null
  optionName: string | null
  spellName: string | null
  subclassName: string | null
  lineageName: string | null
  effect: Effect | null
}

// Every pick of the character, with the feature that carries its choice point: the sheet lists them level by level
// and tells where a chosen proficiency comes from.
export async function loadChoiceHistory(db: Db, characterSheetId: number): Promise<ChoiceHistoryEntry[]> {
  const rows = await db
    .select({
      id: schema.characterChoices.id,
      kind: schema.progression.kind,
      classLevel: schema.characterChoices.classLevel,
      carrierId: schema.features.id,
      carrierName: schema.features.name,
      carrierType: schema.features.featureType,
      carrierClassId: schema.features.classId,
      carrierSubclassId: schema.features.subclassId,
      carrierLineageId: schema.features.lineageId,
      carrierLevel: schema.features.levelRequired,
      value: schema.characterChoices.selectedValue,
      abilityId: schema.characterChoices.selectedAbilityId,
      payload: schema.characterChoices.payload,
      optionId: schema.characterChoices.selectedFeatureId,
      spellName: schema.spells.name,
      subclassName: schema.subclasses.name,
      lineageName: schema.speciesLineages.name,
    })
    .from(schema.characterChoices)
    .innerJoin(schema.progression, eq(schema.progression.id, schema.characterChoices.progressionId))
    .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
    .leftJoin(schema.spells, eq(schema.spells.id, schema.characterChoices.selectedSpellId))
    .leftJoin(schema.subclasses, eq(schema.subclasses.id, schema.characterChoices.selectedSubclassId))
    .leftJoin(schema.speciesLineages, eq(schema.speciesLineages.id, schema.characterChoices.selectedLineageId))
    .where(eq(schema.characterChoices.characterSheetId, characterSheetId))
    .orderBy(asc(schema.characterChoices.id))

  const options = rows.some(row => row.optionId != null)
    ? await db
        .select({ id: schema.features.id, name: schema.features.name })
        .from(schema.features)
        .where(inArray(schema.features.id, db
          .select({ id: schema.characterChoices.selectedFeatureId })
          .from(schema.characterChoices)
          .where(eq(schema.characterChoices.characterSheetId, characterSheetId))))
    : []
  const optionNames = new Map(options.map(option => [option.id, option.name]))

  return rows.map(row => ({
    id: row.id,
    kind: row.kind as ChoiceKind,
    classLevel: row.classLevel,
    carrier: {
      id: row.carrierId,
      name: row.carrierName,
      featureType: row.carrierType,
      classId: row.carrierClassId,
      subclassId: row.carrierSubclassId,
      lineageId: row.carrierLineageId,
      levelRequired: row.carrierLevel,
    },
    value: row.value,
    abilityId: row.abilityId as AbilityKey | null,
    payload: row.payload ?? null,
    optionName: row.optionId != null ? optionNames.get(row.optionId) ?? null : null,
    spellName: row.spellName,
    subclassName: row.subclassName,
    lineageName: row.lineageName,
    effect: choiceProficiencyEffect(row.kind, row.value),
  }))
}
