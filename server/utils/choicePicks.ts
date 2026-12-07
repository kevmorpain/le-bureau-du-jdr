import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '~~/server/db/schema'
import { chunkRows } from '~~/server/utils/chunkRows'
import type { Db } from '~~/server/utils/db'
import type { Effect } from '~~/server/db/schema/effects'
import { PICK_CHOICE_KINDS, SPELL_CHOICE_KINDS, VALUE_CHOICE_KINDS, type ChoiceKind } from '~~/shared/rules/choices'
import { optionPickValue, type ResolvedChoice } from '~~/shared/rules/resolve'
import type { SkillKey } from '~~/shared/rules/skills'
import { LANGUAGE_KEYS } from '~~/shared/rules/languages'

export const choicePickSchema = z.object({
  progressionId: z.number().int().positive(),
  value: z.string().min(1).optional(),
  spellId: z.number().int().positive().optional(),
}).refine(p => (p.value == null) !== (p.spellId == null), 'Un choix porte soit une valeur, soit un sort.')

export type ChoicePick = z.infer<typeof choicePickSchema>

/** Premier pick illégal pour ce personnage, ou `null`. Le résultat de `resolveChoices` fait autorité. */
export function choicePicksError(picks: ChoicePick[], choices: ResolvedChoice[]): string | null {
  const byProgression = new Map<number, ChoicePick[]>()
  for (const pick of picks) byProgression.set(pick.progressionId, [...(byProgression.get(pick.progressionId) ?? []), pick])

  for (const [progressionId, group] of byProgression) {
    const choice = choices.find(c => c.progressionId === progressionId)
    if (!choice || !PICK_CHOICE_KINDS.includes(choice.kind)) return `Le point de choix (id=${progressionId}) n'est pas proposé à ce personnage.`
    if (group.length > choice.remaining) return `Trop de choix pour le point de choix (id=${progressionId}) : ${group.length} pour ${choice.remaining} restant(s).`

    const isSpell = (SPELL_CHOICE_KINDS as readonly ChoiceKind[]).includes(choice.kind)
    const picked = group.map(p => isSpell ? p.spellId : p.value)
    if (picked.some(v => v == null)) return `Le point de choix (id=${progressionId}) attend ${isSpell ? 'un sort' : 'une valeur'}.`
    if (new Set(picked).size !== picked.length) return `Le même choix est fait deux fois (point de choix id=${progressionId}).`
    const allowed = new Set(choice.options.map(optionPickValue))
    const bad = picked.find(v => !allowed.has(v))
    if (bad != null) return `« ${bad} » n'est pas une option du point de choix (id=${progressionId}).`
  }
  return null
}

// L'unicité de `character_choices` ignorerait en silence un pick déjà enregistré sur ce point de choix : un point de choix
// qui grandit au level-up (ennemi juré) ne peut pas reprendre une valeur déjà choisie.
export async function alreadyPickedError(db: Db, characterSheetId: number, picks: ChoicePick[]): Promise<string | null> {
  if (!picks.length) return null
  const rows = await db
    .select({ progressionId: schema.characterChoices.progressionId, value: schema.characterChoices.selectedValue, spellId: schema.characterChoices.selectedSpellId })
    .from(schema.characterChoices)
    .where(and(
      eq(schema.characterChoices.characterSheetId, characterSheetId),
      inArray(schema.characterChoices.progressionId, [...new Set(picks.map(p => p.progressionId))]),
    ))
  const done = new Set(rows.map(r => `${r.progressionId}|${r.value ?? r.spellId}`))
  const again = picks.find(p => done.has(`${p.progressionId}|${p.value ?? p.spellId}`))
  return again ? `« ${again.value ?? again.spellId} » est déjà choisi pour ce point de choix (id=${again.progressionId}).` : null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function choicePickWriteStmts(db: Db, characterSheetId: number, picks: ChoicePick[]): any[] {
  const rows = picks.map(p => ({
    characterSheetId,
    progressionId: p.progressionId,
    selectedValue: p.value ?? null,
    selectedSpellId: p.spellId ?? null,
  }))
  return chunkRows(schema.characterChoices, rows)
    .map(chunk => db.insert(schema.characterChoices).values(chunk).onConflictDoNothing())
}

// Au changement d'historique : les choix faits sur ses points de choix ne valent plus, ni les remplacements de
// maîtrises en double (règle générale, porteur sans propriétaire), qui dépendent de ses maîtrises fixes.
export async function deleteBackgroundChoicePicks(db: Db, characterSheetId: number): Promise<void> {
  const backgroundProgressions = db
    .select({ id: schema.progression.id })
    .from(schema.progression)
    .innerJoin(schema.backgroundFeatures, eq(schema.backgroundFeatures.featureId, schema.progression.featureId))
  const generalRuleProgressions = db
    .select({ id: schema.progression.id })
    .from(schema.progression)
    .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
    .where(and(
      eq(schema.features.featureType, 'choice_carrier'),
      isNull(schema.features.classId),
      isNull(schema.features.subclassId),
      isNull(schema.features.lineageId),
    ))
  await db
    .delete(schema.characterChoices)
    .where(and(
      eq(schema.characterChoices.characterSheetId, characterSheetId),
      or(
        inArray(schema.characterChoices.progressionId, backgroundProgressions),
        inArray(schema.characterChoices.progressionId, generalRuleProgressions),
      ),
    ))
  await db
    .delete(schema.characterFeatures)
    .where(and(
      eq(schema.characterFeatures.characterSheetId, characterSheetId),
      inArray(schema.characterFeatures.featureId, db.select({ id: schema.backgroundFeatures.featureId }).from(schema.backgroundFeatures)),
    ))
}

const PROFICIENCY_EFFECT_BY_KIND = {
  skill: (value: string): Effect => ({ type: 'skill_proficiency', value: { skill: value as SkillKey } }),
  tool: (value: string): Effect => ({ type: 'tool_proficiency', value }),
  language: (value: string): Effect => ({ type: 'language_proficiency', value }),
  expertise: (value: string): Effect => ({ type: 'skill_expertise', value: { skill: value as SkillKey } }),
} satisfies Record<(typeof VALUE_CHOICE_KINDS)[number] | 'expertise', (value: string) => Effect>

const PROFICIENCY_KINDS: readonly string[] = [...VALUE_CHOICE_KINDS, 'expertise']

// The proficiency a pick gives, or `null` when the pick gives none.
// A tool choice with `orLanguages` may hold a language: language keys and tool names never overlap.
export const choiceProficiencyEffect = (kind: string, value: string | null): Effect | null => {
  if (value == null || !PROFICIENCY_KINDS.includes(kind)) return null
  if (kind === 'tool' && LANGUAGE_KEYS.includes(value)) return PROFICIENCY_EFFECT_BY_KIND.language(value)
  return PROFICIENCY_EFFECT_BY_KIND[kind as keyof typeof PROFICIENCY_EFFECT_BY_KIND](value)
}

// Maîtrises choisies (compétences, outils, langues, expertise), quel que soit le propriétaire du point de
// choix : le pick est la seule donnée stockée, la maîtrise est produite ici à chaque lecture.
export async function deriveChoiceProficiencies(db: Db, characterSheetId: number): Promise<Effect[]> {
  const rows = await db
    .select({ kind: schema.progression.kind, value: schema.characterChoices.selectedValue })
    .from(schema.characterChoices)
    .innerJoin(schema.progression, eq(schema.progression.id, schema.characterChoices.progressionId))
    .where(and(
      eq(schema.characterChoices.characterSheetId, characterSheetId),
      inArray(schema.progression.kind, [...VALUE_CHOICE_KINDS, 'expertise']),
      isNotNull(schema.characterChoices.selectedValue),
    ))
  return rows.flatMap(r => choiceProficiencyEffect(r.kind, r.value) ?? [])
}
