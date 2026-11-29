import { db, schema } from '~~/server/utils/db'
import { and, eq, isNull } from 'drizzle-orm'
import { upsertByName } from './lib/upsertByName'
import { rulesetOf } from './lib/rulesetOf'
import { seedBackgroundProficiencies } from './lib/seedBackgroundProficiencies'
import { seedDuplicateReplacement } from './lib/seedDuplicateReplacement'
import { backgroundsData } from './data/backgrounds'

export default async function seed() {
  // Keyé par (name, ruleset) : un homonyme 5.5 est une ligne DISTINCTE, pas une mise à jour (D2).
  const report = await upsertByName(
    (name, ruleset) => db.query.backgrounds.findFirst({
      where: and(eq(schema.backgrounds.name, name), eq(schema.backgrounds.ruleset, ruleset), isNull(schema.backgrounds.packId)),
    }),
    bg => db.insert(schema.backgrounds).values({
      name: bg.name,
      ruleset: rulesetOf(bg),
      description: bg.description,
      skillProficiencies: bg.skillProficiencies,
      toolProficiencies: bg.toolProficiencies,
      languageProficiencies: bg.languageProficiencies,
      featureName: bg.featureName,
      featureDescription: bg.featureDescription,
      characterSheetId: null,
    }),
    backgroundsData,
  )

  const proficiencies = await seedBackgroundProficiencies(db, backgroundsData)

  // Remplacement d'une maîtrise reçue en double : règle du chapitre Historiques, sans propriétaire.
  const duplicateReplacement = await seedDuplicateReplacement(db)

  return { ...report, proficiencies, duplicateReplacement }
}
