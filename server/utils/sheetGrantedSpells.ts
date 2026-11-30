import { and, asc, eq, inArray, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { FeatChoices } from '~~/server/db/schema/character_features'
import type { Effect } from '~~/server/db/schema/effects'
import { loadSheetRelations } from '~~/server/utils/characterSheetLoader'
import type { Db } from '~~/server/utils/db'
import { findGrantedSpell } from '~~/server/utils/grantedSpells'
import { ABILITY_KEYS, type AbilityKey } from '~~/shared/rules/abilities'
import { profBonusAtLevel } from '~~/shared/rules/math'
import { allowsSlots, type SpellGrant, type SpellSlotUse } from '~~/shared/rules/spellGrants'
import { evaluate } from '~~/shared/utils/formula'

type GrantSource = 'species' | 'feat' | 'background' | 'invocation'

type GrantingFeature = Pick<typeof schema.features.$inferSelect, 'id' | 'name' | 'packId' | 'featureType' | 'meta'>
  & { featureEffects?: { effect: { type: string, value: unknown } }[] }

interface FoundGrant {
  feature: GrantingFeature
  source: GrantSource
  abilities: AbilityKey[]
  spell: { name: string } | { id: number }
  /** Casts that do not come from the uses of the feature; `null` per long rest: at will. */
  casts: { level: number, perLongRest: number | null }
  slotUse: SpellSlotUse
}

// The spells of this feat are not in its effects: a fixed one, and one that the player picks with the feat.
const FEY_TOUCHED = { marker: 'fey_touched_spells', spellName: 'Foulée brumeuse' }
const FEY_TOUCHED_CASTS = { casts: { level: 0, perLongRest: 1 }, slotUse: 'optional' } as const

const NO_CASTS = { level: 0, perLongRest: 0 }

const loadGrantPicks = (db: Db, characterSheetId: number) => db
  .select({
    featureId: schema.progression.featureId,
    packId: schema.features.packId,
    contentKey: schema.features.contentKey,
    kind: schema.progression.kind,
    value: schema.characterChoices.selectedValue,
    spellId: schema.characterChoices.selectedSpellId,
  })
  .from(schema.characterChoices)
  .innerJoin(schema.progression, eq(schema.progression.id, schema.characterChoices.progressionId))
  .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
  .where(and(
    eq(schema.characterChoices.characterSheetId, characterSheetId),
    inArray(schema.progression.kind, ['granted_spell', 'spellcasting_ability']),
  ))

function findGrants(
  feature: GrantingFeature,
  source: GrantSource,
  { level, choices, picks }: { level: number, choices: FeatChoices | null, picks: Awaited<ReturnType<typeof loadGrantPicks>> },
): FoundGrant[] {
  const getAbilities = (fallback: readonly (string | undefined)[]): AbilityKey[] => {
    const { abilities, abilityFrom } = feature.meta?.grantedSpells ?? {}
    const pick = picks.find(({ kind, featureId, packId, contentKey }) => kind === 'spellcasting_ability'
      && (abilityFrom === undefined ? featureId === feature.id : packId === feature.packId && contentKey === abilityFrom))
    const chosen = pick?.value ? [pick.value] : abilities ?? fallback
    return ABILITY_KEYS.filter(key => chosen.includes(key))
  }

  const fromEffects = (feature.featureEffects ?? []).flatMap((row): FoundGrant[] => {
    const effect = row.effect as Effect
    if (effect.type === 'spell_grant') {
      const { spellName, spellcastingAbility, unlockLevel = 0, level: castLevel, countPerLongRest, slotUse } = effect.value
      if (unlockLevel > level) return []
      return [{
        feature, source, slotUse,
        abilities: getAbilities([spellcastingAbility]),
        spell: { name: spellName },
        casts: { level: castLevel, perLongRest: countPerLongRest },
      }]
    }
    if (effect.type !== 'other' || (effect.value as { kind?: string }).kind !== FEY_TOUCHED.marker) return []
    const abilities = getAbilities([choices?.ability])
    return [
      { feature, source, abilities, spell: { name: FEY_TOUCHED.spellName }, ...FEY_TOUCHED_CASTS },
      ...(choices?.spellId == null ? [] : [{ feature, source, abilities, spell: { id: choices.spellId }, ...FEY_TOUCHED_CASTS }]),
    ]
  })
  const picked = picks.flatMap(({ kind, featureId, spellId }): FoundGrant[] =>
    kind === 'granted_spell' && featureId === feature.id && spellId !== null
      ? [{ feature, source, abilities: getAbilities([]), spell: { id: spellId }, casts: NO_CASTS, slotUse: feature.meta?.grantedSpells?.castLevel ? 'none' : 'optional' }]
      : [])
  return [...fromEffects, ...picked]
}

/**
 * Spells given by the species, the feats, the background and the invocations of the sheet, with how they are cast. They
 * are derived: they follow its level, its choices and its background, and stay after its owner loses access to a pack.
 * Only the spells of invocations are also stored.
 */
export async function loadSheetGrantedSpells(db: Db, characterSheetId: number) {
  const sheet = await loadSheetRelations(db, characterSheetId)
  if (!sheet) return []
  const level: number = sheet.classes.reduce((sum: number, cls: { level: number }) => sum + cls.level, 0)
  const picks = await loadGrantPicks(db, characterSheetId)

  const grants = [
    ...(sheet.species?.speciesFeatures ?? []).flatMap(({ feature }: { feature: GrantingFeature }) =>
      findGrants(feature, 'species', { level, choices: null, picks })),
    ...sheet.features.flatMap(({ feature, source, choices }: { feature: GrantingFeature, source: string | null, choices: FeatChoices | null }) => {
      if (source === 'background' || feature.featureType === 'background_feature') return findGrants(feature, 'background', { level, choices: null, picks })
      if (feature.featureType === 'feat') return findGrants(feature, 'feat', { level, choices, picks })
      return feature.featureType === 'eldritch_invocation' ? findGrants(feature, 'invocation', { level, choices: null, picks }) : []
    }),
  ] as FoundGrant[]
  if (!grants.length) return []

  const names = [...new Set(grants.flatMap(({ spell }) => ('name' in spell ? [spell.name] : [])))]
  const ids = [...new Set(grants.flatMap(({ spell }) => ('id' in spell ? [spell.id] : [])))]
  const rows = await db
    .select({ spell: schema.spells, school: schema.magicSchools })
    .from(schema.spells)
    .innerJoin(schema.magicSchools, eq(schema.magicSchools.id, schema.spells.schoolId))
    .where(or(inArray(schema.spells.name, names), inArray(schema.spells.id, ids)))
    .orderBy(asc(schema.spells.id))
  const spells = rows.map(row => ({ ...row.spell, school: row.school }))

  // A cast level depends on the character level only.
  const context = {
    level, class_level: level, prof_bonus: profBonusAtLevel(level),
    str_mod: 0, dex_mod: 0, con_mod: 0, int_mod: 0, wis_mod: 0, cha_mod: 0,
  }
  const bySpell = new Map<number, { spell: (typeof spells)[number], source: GrantSource, grants: SpellGrant[] }>()
  for (const { feature, source, abilities, spell: wanted, casts, slotUse } of grants) {
    const spell = 'id' in wanted
      ? spells.find(({ id }) => id === wanted.id)
      : findGrantedSpell(spells, { spellName: wanted.name, packId: feature.packId }, sheet.ruleset)
    if (!spell) continue
    const formula = feature.meta?.grantedSpells?.castLevel
    const getCast = (): Pick<SpellGrant, 'castLevel' | 'uses'> => {
      if (spell.level === 0) return { castLevel: null, uses: null }
      if (formula) return { castLevel: Math.min(9, Math.max(spell.level, evaluate(formula, context))), uses: { kind: 'feature' } }
      if (casts.perLongRest === 0) return { castLevel: null, uses: null }
      return {
        castLevel: Math.max(spell.level, casts.level),
        uses: casts.perLongRest === null ? { kind: 'at_will' } : { kind: 'spell', max: casts.perLongRest },
      }
    }
    const row = bySpell.get(spell.id) ?? { spell, source, grants: [] }
    row.grants.push({ featureId: feature.id, name: feature.name, abilities, ...getCast(), slotUse })
    bySpell.set(spell.id, row)
  }

  return [...bySpell.values()].map(({ spell, source, grants: spellGrants }) => ({
    characterSheetId,
    spellId: spell.id,
    classId: null,
    isKnown: true,
    isPrepared: false,
    source,
    alwaysPrepared: false,
    freeCast: false,
    grants: spellGrants,
    // Nothing else lets the sheet cast it: neither a slot nor points can pay for it.
    isGrantOnly: spell.level > 0 && !allowsSlots(spellGrants),
    spell,
  }))
}
