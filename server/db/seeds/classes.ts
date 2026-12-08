import { db, schema } from '~~/server/utils/db'
import { and, eq, isNull } from 'drizzle-orm'
import { classesData } from './data/classes'
import { rulesetOf } from './lib/rulesetOf'

export default async function seed() {
  let inserted = 0
  let updated = 0
  let skipped = 0

  for (const cls of classesData) {
    const existing = await db
      .select({
        id: schema.classes.id,
        hitDice: schema.classes.hitDice,
        spellcastingAbility: schema.classes.spellcastingAbility,
        subclassLevel: schema.classes.subclassLevel,
        spellcastingType: schema.classes.spellcastingType,
        multiclassSkillCount: schema.classes.multiclassSkillCount,
        multiclassPrerequisites: schema.classes.multiclassPrerequisites,
        spellRules: schema.classes.spellRules,
      })
      .from(schema.classes)
      // Keyé par (name, ruleset) : un homonyme 5.5 est une ligne DISTINCTE, pas une mise à jour (D2).
      .where(and(eq(schema.classes.name, cls.name), eq(schema.classes.ruleset, rulesetOf(cls)), isNull(schema.classes.packId)))
      .get()

    if (!existing) {
      await db.insert(schema.classes).values(cls)
      inserted++
    } else if (
      existing.hitDice !== cls.hitDice
      || existing.spellcastingAbility !== cls.spellcastingAbility
      || existing.subclassLevel !== cls.subclassLevel
      || existing.spellcastingType !== cls.spellcastingType
      || existing.multiclassSkillCount !== cls.multiclassSkillCount
      || JSON.stringify(existing.multiclassPrerequisites) !== JSON.stringify(cls.multiclassPrerequisites)
      || JSON.stringify(existing.spellRules) !== JSON.stringify(cls.spellRules)
    ) {
      await db
        .update(schema.classes)
        .set({
          hitDice: cls.hitDice,
          spellcastingAbility: cls.spellcastingAbility,
          subclassLevel: cls.subclassLevel,
          spellcastingType: cls.spellcastingType,
          multiclassSkillCount: cls.multiclassSkillCount,
          multiclassPrerequisites: cls.multiclassPrerequisites,
          spellRules: cls.spellRules,
        })
        .where(eq(schema.classes.id, existing.id))
      updated++
    } else {
      skipped++
    }
  }

  return { inserted, updated, skipped }
}
