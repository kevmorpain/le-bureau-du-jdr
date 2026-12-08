import { db, schema } from '~~/server/utils/db'
import { effectIdFor } from '~~/server/utils/effectRows'
import { eq, and, isNull } from 'drizzle-orm'
import { characterSpecies } from './data/character_species'
import { getCreatureTypes } from './data/creatureTypes'
import { rulesetOf } from './lib/rulesetOf'
import { ensureFeatureChoice } from './lib/featureChoice'

export default async function seed() {
  let speciesInserted = 0
  let speciesSkipped = 0
  let featuresInserted = 0

  for (const species of characterSpecies) {
    const { traits, ...speciesData } = species

    // Keyé par (name, ruleset) : un homonyme 5.5 est une ligne DISTINCTE, pas une mise à jour (D2).
    const existingSpecies = await db.query.characterSpecies.findFirst({
      where: and(
        eq(schema.characterSpecies.name, speciesData.name),
        eq(schema.characterSpecies.ruleset, rulesetOf(speciesData)),
        isNull(schema.characterSpecies.packId),
      ),
    })

    const insertedSpecies = existingSpecies ?? await db
      .insert(schema.characterSpecies)
      .values({ ...speciesData, creatureTypes: getCreatureTypes(speciesData) })
      .returning()
      .get()

    if (existingSpecies) speciesSkipped++
    else speciesInserted++

    if (!traits?.length) continue

    for (const trait of traits) {
      const { effects, choice, ...traitData } = trait

      const existingFeature = await db
        .select({ id: schema.features.id })
        .from(schema.features)
        .innerJoin(schema.speciesFeatures, eq(schema.speciesFeatures.featureId, schema.features.id))
        .where(
          and(
            eq(schema.speciesFeatures.speciesId, insertedSpecies.id),
            eq(schema.features.name, traitData.name),
          ),
        )
        .limit(1)
        .get()

      if (existingFeature) {
        if (choice) await ensureFeatureChoice(db, existingFeature.id, choice)
        continue
      }

      featuresInserted++

      const insertedFeature = await db
        .insert(schema.features)
        .values({ ...traitData, featureType: 'species_trait' })
        .returning()
        .get()

      for (const effect of effects ?? []) {
        const effectId = await effectIdFor(db, effect)
        await db
          .insert(schema.featureEffects)
          .values({ featureId: insertedFeature.id, effectId })
          .onConflictDoNothing()
      }

      await db
        .insert(schema.speciesFeatures)
        .values({ speciesId: insertedSpecies.id, featureId: insertedFeature.id })
        .onConflictDoNothing()

      if (choice) await ensureFeatureChoice(db, insertedFeature.id, choice)
    }
  }

  return { species: { inserted: speciesInserted, skipped: speciesSkipped }, featuresInserted }
}
