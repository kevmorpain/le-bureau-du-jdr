import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { loadSpellcasting, type SpellcastingClass } from '~~/server/utils/classSpellcasting'
import type { Db } from '~~/server/utils/db'
import { getMaxSpellLevel } from '~~/shared/rules/classSpellcasting'
import { spellsGained } from '~~/shared/rules/spellRules'
import { anyListSpellsGained, spellsLearnedOnLevelUp } from '~~/shared/rules/spellsKnown'

export interface LearnedSpellsInput {
  cls: SpellcastingClass
  /** Niveau DANS la classe avant et après (0 à la création et au multiclassage vers la classe). */
  fromLevel: number
  toLevel: number
  /** Sorts mineurs et sorts confondus : la nature se lit sur le niveau du sort. */
  spellIds: number[]
  alreadyKnownIds: number[]
  /** Le builder range les sorts préparés d'un Clerc, Druide ou Paladin dans la même liste que les sorts appris. */
  atCreation?: boolean
  /** Un sort connu est échangé : un sort de plus que le niveau n'en accorde, et au moins un. */
  replacing?: boolean
  /** Sous-classe de la classe, qui peut incanter à sa place ou donner des sorts en plus. */
  subclassId?: number | null
  /** Background of the character, which may add spells to the list. */
  backgroundId?: number | null
}

const getMissingRulesError = (cls: SpellcastingClass): string =>
  `Les règles de sorts de la classe ${cls.name} ou de sa sous-classe sont absentes ou invalides : aucun sort ne peut être appris.`

// Bornes hautes seulement, comme les autres choix : le nombre exact est imposé par l'assistant.
export async function learnedSpellsError(db: Db, input: LearnedSpellsInput): Promise<string | null> {
  const { cls, fromLevel, toLevel, spellIds } = input
  if (!spellIds.length) return input.replacing ? 'Un sort est remplacé sans sort pour le remplacer.' : null

  const spellcasting = await loadSpellcasting(db, { cls, subclassId: input.subclassId, level: toLevel })
  const { rules, schoolRestriction, listClassId, listSubclassId } = spellcasting
  if (spellcasting.status === 'missing') return getMissingRulesError(cls)

  if (new Set(spellIds).size !== spellIds.length) return 'Un sort est choisi plusieurs fois.'
  const rows = await db
    .select({ id: schema.spells.id, name: schema.spells.name, level: schema.spells.level, ritual: schema.spells.ritual, school: schema.magicSchools.name })
    .from(schema.spells)
    .innerJoin(schema.magicSchools, eq(schema.magicSchools.id, schema.spells.schoolId))
    .where(inArray(schema.spells.id, spellIds))
  if (rows.length !== spellIds.length) return 'Un sort choisi est introuvable.'

  const known = new Set(input.alreadyKnownIds)
  const duplicate = rows.find(r => known.has(r.id))
  if (duplicate) return `Le sort « ${duplicate.name} » est déjà sur la fiche.`

  if (listClassId == null) return `La liste de sorts de la sous-classe est introuvable.`
  const classSpells = await db
    .select({ spellId: schema.spellClasses.spellId })
    .from(schema.spellClasses)
    .where(and(
      eq(schema.spellClasses.classId, listClassId),
      eq(schema.spellClasses.ruleset, cls.ruleset),
      inArray(schema.spellClasses.spellId, spellIds),
    ))
  const subclassSpells = listSubclassId == null
    ? []
    : await db
        .select({ spellId: schema.spellSubclasses.spellId })
        .from(schema.spellSubclasses)
        .where(and(eq(schema.spellSubclasses.subclassId, listSubclassId), inArray(schema.spellSubclasses.spellId, spellIds)))
  const backgroundSpells = input.backgroundId == null
    ? []
    : await db
        .select({ spellId: schema.spellBackgrounds.spellId })
        .from(schema.spellBackgrounds)
        .where(and(eq(schema.spellBackgrounds.backgroundId, input.backgroundId), inArray(schema.spellBackgrounds.spellId, spellIds)))
  const listed = new Set([...classSpells, ...subclassSpells, ...backgroundSpells].map(r => r.spellId))
  const fromAnyList = anyListSpellsGained(spellcasting, fromLevel, toLevel)
  const isAnyListRitual = (spell: { level: number, ritual: boolean }) => rules?.ritualCasting === 'any' && spell.ritual && spell.level > 0
  const unlisted = rows.filter(r => !listed.has(r.id) && !isAnyListRitual(r))
  const outsideList = unlisted.find(r => r.level === 0) ?? unlisted[fromAnyList.anyList + fromAnyList.extra]
  if (outsideList) return `Le sort « ${outsideList.name} » n'est pas dans la liste de la classe ${cls.name}.`

  const learned = spellsLearnedOnLevelUp(rules, fromLevel, toLevel)
  const cantrips = rows.filter(r => r.level === 0)
  if (cantrips.length > learned.cantrips) {
    return `Trop de sorts mineurs (${cantrips.length} pour ${learned.cantrips} appris au niveau ${toLevel} de la classe).`
  }

  const leveled = rows.filter(r => r.level > 0)
  const preparedAtCreation = input.atCreation && rules?.learning === 'prepared'
  const allowed = learned.spells + fromAnyList.extra + (input.replacing ? 1 : 0)
  if (!preparedAtCreation && leveled.length > allowed) {
    return `Trop de sorts (${leveled.length} pour ${allowed} appris au niveau ${toLevel} de la classe).`
  }
  if (input.replacing && !leveled.length) return 'Un sort est remplacé sans sort de niveau 1 ou plus pour le remplacer.'

  if (schoolRestriction) {
    const outsideSchools = leveled.filter(r => !schoolRestriction.schools.includes(r.school))
    const freeSchoolSpells = spellsGained(schoolRestriction.anySchoolSpells, fromLevel, toLevel) + (input.replacing ? 1 : 0)
    const wrongSchool = outsideSchools[freeSchoolSpells]
    if (wrongSchool) return `Le sort « ${wrongSchool.name} » n'est pas d'une école de la sous-classe (hors sorts d'école libre).`
  }

  const maxLevel = getMaxSpellLevel(spellcasting, toLevel)
  const tooHigh = leveled.find(r => r.level > maxLevel)
  if (tooHigh) return `Le sort « ${tooHigh.name} » (niveau ${tooHigh.level}) dépasse le niveau ${maxLevel} accessible à ce niveau de la classe.`
  return null
}

// Classe ou sous-classe à sorts connus : en gagnant un niveau dans la classe, on peut remplacer un sort connu de la
// classe par un autre de sa liste. Les sorts mineurs et les sorts octroyés par autre chose (pacte, espèce, don) n'en
// font pas partie.
export async function replacedSpellError(
  db: Db,
  input: { cls: LearnedSpellsInput['cls'], characterSheetId: number, fromLevel: number, replacedSpellId: number, subclassId?: number | null },
): Promise<string | null> {
  const { cls, characterSheetId, fromLevel, replacedSpellId } = input
  const { status, rules } = await loadSpellcasting(db, { cls, subclassId: input.subclassId, level: fromLevel + 1 })
  if (status === 'missing') return getMissingRulesError(cls)
  if (rules?.learning !== 'known') return `La classe ${cls.name} ne remplace pas ses sorts connus.`
  if (fromLevel < 1) return `Aucun sort de la classe ${cls.name} à remplacer : elle est rejointe à ce niveau.`

  const [row] = await db
    .select({ level: schema.spells.level, source: schema.characterSpells.source, classId: schema.characterSpells.classId })
    .from(schema.characterSpells)
    .innerJoin(schema.spells, eq(schema.spells.id, schema.characterSpells.spellId))
    .where(and(eq(schema.characterSpells.characterSheetId, characterSheetId), eq(schema.characterSpells.spellId, replacedSpellId)))
    .limit(1)
  if (!row) return `Le sort remplacé n'est pas sur la fiche.`
  if (row.level < 1 || row.source != null || (row.classId != null && row.classId !== cls.id)) {
    return `Le sort remplacé n'est pas un sort connu de la classe ${cls.name}.`
  }
  return null
}
