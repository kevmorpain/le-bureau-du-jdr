import { db, schema } from '~~/server/utils/db'
import { effectIdFor } from '~~/server/utils/effectRows'
import { eq, and, sql, inArray, isNull } from 'drizzle-orm'
import type { Effect } from '../../schema/effects'
import type { FeatureType, ActionType, RechargeType, FeatureMeta, FeaturePrerequisite } from '../../schema/features'
import type { FeatureTag } from '~~/shared/rules/featureTags'
import type { ChoiceKind, OptionSource } from '~~/shared/rules/choices'
import { fixed, type Formula } from '~~/shared/utils/formula'
import type { Ruleset } from '~~/shared/rules/ruleset'
import type { SubclassSpellRules } from '~~/shared/rules/spellRules'
import type { RollTableKey } from '~~/shared/rules/rollTables'
import { subclassChoiceFeature, SUBCLASS_CHOICE_FEATURE_NAMES } from '../data/subclassChoice'
import { fightingStyleOptionFeatures } from '../data/fightingStyles'
import { classSkillChoiceFeature } from '../data/classSkills'
import { CLASS_PROFICIENCIES, type ProficiencySet } from '~~/shared/rules/classProficiencies'
import { CLASS_PROFICIENCY_CARRIER_NAME, MULTICLASS_PROFICIENCY_CARRIER_NAME } from '../data/proficiencyCarriers'

function proficiencyEffects(set: ProficiencySet): Effect[] {
  return [
    ...set.armor.map((value): Effect => ({ type: 'proficiency', value })),
    ...set.weapon.map((value): Effect => ({ type: 'weapon_proficiency', value })),
    ...set.tools.map((value): Effect => ({ type: 'tool_proficiency', value })),
  ]
}

function toolChoiceProgression(set: ProficiencySet): ProgressionDef | null {
  if (!set.toolChoice) return null
  return { kind: 'tool', count: fixed(set.toolChoice.count), optionSource: { type: 'tools', from: set.toolChoice.from } }
}

function buildProficiencyCarrier(className: string, ruleset: Ruleset): FeatureDef | null {
  const prof = CLASS_PROFICIENCIES[ruleset][className]
  if (!prof) return null
  return {
    name: CLASS_PROFICIENCY_CARRIER_NAME,
    description: null,
    featureType: 'proficiency_grant',
    levelRequired: 1,
    effects: [
      ...prof.savingThrows.map((value): Effect => ({ type: 'saving_throw_proficiency', value: { ability: value } })),
      ...proficiencyEffects(prof),
    ],
    progression: toolChoiceProgression(prof),
  }
}

function buildMulticlassProficiencyCarrier(className: string, ruleset: Ruleset): FeatureDef | null {
  const multiclass = CLASS_PROFICIENCIES[ruleset][className]?.multiclass
  const effects = multiclass ? proficiencyEffects(multiclass) : []
  const progression = multiclass ? toolChoiceProgression(multiclass) : null
  if (!effects.length && !progression) return null
  return {
    name: MULTICLASS_PROFICIENCY_CARRIER_NAME,
    description: null,
    featureType: 'multiclass_proficiency_grant',
    levelRequired: 1,
    effects,
    progression,
  }
}

export type ProgressionDef = {
  kind: ChoiceKind
  count: Formula
  optionSource: OptionSource
  replaceable?: boolean
}

export type FeatureDef = {
  name: string
  description?: string | null
  featureType: FeatureType
  levelRequired?: number | null
  actionType?: ActionType | null
  rechargeType?: RechargeType | null
  maxUsesFormula?: Formula | null
  effects?: Effect[]
  meta?: FeatureMeta
  prerequisites?: FeaturePrerequisite | null
  tag?: FeatureTag | null
  progression?: ProgressionDef | null
  rollTable?: RollTableKey | null
}

export type SubclassDef = {
  name: string
  description?: string | null
  spellcastingAbility?: string | null
  spellRules?: SubclassSpellRules | null
  features: FeatureDef[]
}

export async function seedClass(
  className: string,
  baseFeatures: FeatureDef[],
  subclassDefs: SubclassDef[],
  ruleset: Ruleset = '5',
): Promise<{ featuresInserted: number, subclassesInserted: number }> {
  let featuresInserted = 0
  let subclassesInserted = 0

  // Résolution par (name, ruleset) : les features d'une classe 5.5 doivent s'attacher à SA ligne,
  // pas à l'homonyme 2014.
  const cls = await db.query.classes.findFirst({
    where: and(eq(schema.classes.name, className), eq(schema.classes.ruleset, ruleset), isNull(schema.classes.packId)),
  })
  if (!cls) {
    console.warn(`[seedClass] Classe "${className}" (${ruleset}) introuvable — skip`)
    return { featuresInserted, subclassesInserted }
  }

  const carrier = buildProficiencyCarrier(className, ruleset)
  const multiclassCarrier = buildMulticlassProficiencyCarrier(className, ruleset)

  // Feature « choix de sous-classe » injectée à la volée depuis la source unique (niveau =
  // `classes.subclass_level`) : pas de câblage dupliqué dans les 12 wrappers.
  const subclassChoice = subclassDefs.length > 0 && SUBCLASS_CHOICE_FEATURE_NAMES[ruleset][className]
    ? subclassChoiceFeature(className, ruleset)
    : null

  const fightingStyleOptions = fightingStyleOptionFeatures(className, ruleset)
  const classSkillChoice = classSkillChoiceFeature(className, ruleset)

  const allBaseFeatures = [
    ...baseFeatures,
    ...(carrier ? [carrier] : []),
    ...(multiclassCarrier ? [multiclassCarrier] : []),
    ...(subclassChoice ? [subclassChoice] : []),
    ...(classSkillChoice ? [classSkillChoice] : []),
    ...fightingStyleOptions,
  ]

  const rollTableIds = await _resolveRollTables(
    [...allBaseFeatures, ...subclassDefs.flatMap(s => s.features)],
    ruleset,
  )

  for (const featureDef of allBaseFeatures) {
    const { effects = [], meta, prerequisites, tag, progression: progressionDef, rollTable, ...data } = featureDef
    // Important : on inclut `levelRequired` dans la clef d'unicité, sinon
    // les features récurrentes au même nom (ex. « Amélioration de caractéristiques »
    // gagnée à 4/8/12/16/19) sont fusionnées en une seule ligne en base et seul
    // le niveau de la première définition est lié au personnage au level-up.
    const existing = await db.query.features.findFirst({
      where: and(
        eq(schema.features.classId, cls.id),
        isNull(schema.features.packId),
        eq(schema.features.name, data.name),
        data.levelRequired != null
          ? eq(schema.features.levelRequired, data.levelRequired)
          : sql`${schema.features.levelRequired} IS NULL`,
      ),
    })
    let feature
    if (existing) {
      feature = existing
      // Le seed est la source de vérité du contenu : un seed corrigé doit mettre à jour une base peuplée.
      await _resyncFeatureContent(existing, data)
      if (meta !== undefined && meta !== null && JSON.stringify(existing.meta) !== JSON.stringify(meta)) {
        await db.run(sql`UPDATE features SET meta = ${JSON.stringify(meta)} WHERE id = ${existing.id}`)
      }
      if (prerequisites !== undefined && JSON.stringify(existing.prerequisites) !== JSON.stringify(prerequisites)) {
        await db.run(sql`UPDATE features SET prerequisites = ${prerequisites ? JSON.stringify(prerequisites) : null} WHERE id = ${existing.id}`)
      }
    } else {
      feature = await db
        .insert(schema.features)
        .values({
          ...data,
          classId: cls.id,
          maxUsesFormula: data.maxUsesFormula ?? null,
          meta: meta ?? null,
          prerequisites: prerequisites ?? null,
        })
        .returning()
        .get()
      featuresInserted++
    }
    await _syncFeatureTag(feature.id, tag)
    await _syncRollTable(feature.id, rollTable, rollTableIds)
    await _syncProgression(feature.id, progressionDef)
    await _seedEffects(feature.id, effects)
  }

  for (const subclassDef of subclassDefs) {
    const existingSubclass = await db.query.subclasses.findFirst({
      where: and(eq(schema.subclasses.classId, cls.id), eq(schema.subclasses.name, subclassDef.name), isNull(schema.subclasses.packId)),
    })
    let subclass
    if (existingSubclass) {
      subclass = existingSubclass
      const seedDesc = subclassDef.description ?? null
      if (existingSubclass.description !== seedDesc) {
        await db.update(schema.subclasses).set({ description: seedDesc }).where(eq(schema.subclasses.id, existingSubclass.id))
      }
      const seedAbility = subclassDef.spellcastingAbility ?? null
      if (seedAbility !== null && existingSubclass.spellcastingAbility !== seedAbility) {
        await db.update(schema.subclasses).set({ spellcastingAbility: seedAbility }).where(eq(schema.subclasses.id, existingSubclass.id))
      }
      const seedSpellRules = subclassDef.spellRules ?? null
      if (JSON.stringify(existingSubclass.spellRules) !== JSON.stringify(seedSpellRules)) {
        await db.update(schema.subclasses).set({ spellRules: seedSpellRules }).where(eq(schema.subclasses.id, existingSubclass.id))
      }
    } else {
      subclass = await db
        .insert(schema.subclasses)
        .values({
          classId: cls.id,
          name: subclassDef.name,
          description: subclassDef.description ?? null,
          spellcastingAbility: subclassDef.spellcastingAbility ?? null,
          spellRules: subclassDef.spellRules ?? null,
        })
        .returning()
        .get()
      subclassesInserted++
    }

    for (const featureDef of subclassDef.features) {
      const { effects = [], meta, tag, progression: progressionDef, rollTable, ...data } = featureDef
      // Idem : scoper par niveau pour éviter la fusion des features homonymes.
      const existing = await db.query.features.findFirst({
        where: and(
          eq(schema.features.subclassId, subclass.id),
          isNull(schema.features.packId),
          eq(schema.features.name, data.name),
          data.levelRequired != null
            ? eq(schema.features.levelRequired, data.levelRequired)
            : sql`${schema.features.levelRequired} IS NULL`,
        ),
      })
      let feature
      if (existing) {
        feature = existing
        await _resyncFeatureContent(existing, data)
        if (meta !== undefined && meta !== null && JSON.stringify(existing.meta) !== JSON.stringify(meta)) {
          await db.run(sql`UPDATE features SET meta = ${JSON.stringify(meta)} WHERE id = ${existing.id}`)
        }
      } else {
        feature = await db
          .insert(schema.features)
          .values({
            ...data,
            subclassId: subclass.id,
            maxUsesFormula: data.maxUsesFormula ?? null,
            meta: meta ?? null,
          })
          .returning()
          .get()
        featuresInserted++
      }
      await _syncFeatureTag(feature.id, tag)
      await _syncRollTable(feature.id, rollTable, rollTableIds)
      await _syncProgression(feature.id, progressionDef)
      await _seedEffects(feature.id, effects)
    }
  }

  return { featuresInserted, subclassesInserted }
}

async function _syncFeatureTag(featureId: number, tag: FeatureTag | null | undefined) {
  if (tag === undefined) return
  await db.update(schema.features).set({ tag }).where(eq(schema.features.id, featureId))
}

// Résolues avant toute écriture : une table absente fait échouer le seed sans le laisser à moitié appliqué.
async function _resolveRollTables(featureDefs: FeatureDef[], ruleset: Ruleset): Promise<Map<RollTableKey, number>> {
  const keys = [...new Set(featureDefs.map(f => f.rollTable).filter((k): k is RollTableKey => k != null))]
  if (!keys.length) return new Map()
  const rows = await db
    .select({ id: schema.rollTables.id, key: schema.rollTables.key })
    .from(schema.rollTables)
    .where(and(inArray(schema.rollTables.key, keys), eq(schema.rollTables.ruleset, ruleset), isNull(schema.rollTables.packId)))
  const ids = new Map(rows.map(r => [r.key as RollTableKey, r.id]))
  const missing = keys.filter(k => !ids.has(k))
  if (missing.length) {
    throw new Error(`[seedClass] table(s) ${missing.join(', ')} (${ruleset}) introuvable(s) : lancer le seed rollTables d'abord`)
  }
  return ids
}

async function _syncRollTable(featureId: number, key: RollTableKey | null | undefined, ids: Map<RollTableKey, number>) {
  if (key === undefined) return
  const rollTableId = key === null ? null : ids.get(key)!
  await db.update(schema.features).set({ rollTableId }).where(eq(schema.features.id, featureId))
}

/** Idempotent : une feature porte au plus une progression par `kind`. */
async function _syncProgression(featureId: number, prog: ProgressionDef | null | undefined) {
  if (!prog) return
  const existing = await db
    .select({ id: schema.progression.id })
    .from(schema.progression)
    .where(and(eq(schema.progression.featureId, featureId), eq(schema.progression.kind, prog.kind)))
    .limit(1)
    .get()
  const values = {
    count: prog.count,
    optionSource: prog.optionSource,
    replaceable: prog.replaceable ?? false,
  }
  if (existing) {
    await db.update(schema.progression).set(values).where(eq(schema.progression.id, existing.id))
  } else {
    await db.insert(schema.progression).values({ featureId, kind: prog.kind, ...values })
  }
}

async function _resyncFeatureContent(
  existing: {
    id: number
    description: string | null
    actionType: ActionType | null
    rechargeType: RechargeType | null
    maxUsesFormula: Formula | null
  },
  data: {
    description?: string | null
    actionType?: ActionType | null
    rechargeType?: RechargeType | null
    maxUsesFormula?: Formula | null
  },
) {
  const desc = data.description ?? null
  const action = data.actionType ?? null
  const recharge = data.rechargeType ?? null
  const maxUses = data.maxUsesFormula ?? null
  const maxUsesJson = maxUses != null ? JSON.stringify(maxUses) : null
  const existingMaxUsesJson = existing.maxUsesFormula != null ? JSON.stringify(existing.maxUsesFormula) : null
  if (
    existing.description !== desc
    || existing.actionType !== action
    || existing.rechargeType !== recharge
    || existingMaxUsesJson !== maxUsesJson
  ) {
    await db.run(sql`UPDATE features SET description = ${desc}, action_type = ${action}, recharge_type = ${recharge}, max_uses_formula = ${maxUsesJson}, updated_at = ${new Date().toISOString()} WHERE id = ${existing.id}`)
  }
}

async function _seedEffects(featureId: number, effects: Effect[]) {
  for (const effect of effects) {
    const effectId = await effectIdFor(db, effect)
    await db.insert(schema.featureEffects).values({ featureId, effectId }).onConflictDoNothing()
  }
}
