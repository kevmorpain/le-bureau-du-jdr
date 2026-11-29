import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import * as schema from '~~/server/db/schema'
import { buildCatalog } from '~~/server/utils/catalog'
import { CharacterValidationError } from '~~/server/utils/characterCreate'
import { loadSheetPackIds } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'
import { featurePickStmts, ownedFeatureIds, replacedPickError } from '~~/server/utils/featurePicks'
import { featurePicksError, optionFeatureIds } from '~~/shared/rules/featurePicks'
import { resolveChoices, type ResolvedChoice } from '~~/shared/rules/resolve'

export const optionSwapSchema = z.object({
  progressionId: z.number().int().positive(),
  fromFeatureId: z.number().int().positive(),
  toFeatureId: z.number().int().positive(),
})

export type OptionSwap = z.infer<typeof optionSwapSchema>

// The packs of the owner, read each time: without access, the sheet keeps its option and cannot change it.
async function loadSwappableChoices(db: Db, characterSheetId: number): Promise<{ choices: ResolvedChoice[], classId: number | null }> {
  const classes = await db
    .select({ classId: schema.characterClasses.classId, level: schema.characterClasses.level, subclassId: schema.characterClasses.subclassId })
    .from(schema.characterClasses)
    .where(eq(schema.characterClasses.characterSheetId, characterSheetId))
  if (!classes.length) return { choices: [], classId: null }
  const catalog = await buildCatalog(db, {
    classIds: classes.map(owner => owner.classId), speciesIds: [], lineageIds: [], backgroundIds: [],
    packIds: await loadSheetPackIds(db, characterSheetId),
  })
  const { choices } = resolveChoices({
    classLevels: Object.fromEntries(classes.map(owner => [owner.classId, owner.level])),
    subclassIds: classes.flatMap(owner => owner.subclassId ?? []),
    ignorePrerequisites: true,
  }, catalog)
  return {
    choices: choices.filter(({ optionSource }) => optionSource.type === 'feature_group' && optionSource.isSwappable),
    classId: classes[0]!.classId,
  }
}

/** Options of the sheet that may be replaced at any time, each with what may replace it. */
export async function loadOptionSwaps(db: Db, characterSheetId: number) {
  const { choices } = await loadSwappableChoices(db, characterSheetId)
  if (!choices.length) return []
  const picks = await db
    .select({ progressionId: schema.characterChoices.progressionId, featureId: schema.characterChoices.selectedFeatureId })
    .from(schema.characterChoices)
    .where(and(
      eq(schema.characterChoices.characterSheetId, characterSheetId),
      inArray(schema.characterChoices.progressionId, choices.map(choice => choice.progressionId)),
    ))
  const owned = await ownedFeatureIds(db, characterSheetId)
  const optionIds = choices.flatMap(optionFeatureIds).filter(id => !owned.has(id))
  const options = optionIds.length
    ? await db
        .select({ id: schema.features.id, name: schema.features.name, description: schema.features.description })
        .from(schema.features)
        .where(inArray(schema.features.id, optionIds))
    : []
  return picks.flatMap(({ progressionId, featureId }) => {
    const allowed = optionFeatureIds(choices.find(choice => choice.progressionId === progressionId)!)
    const others = options.filter(option => allowed.includes(option.id))
    return featureId === null || !others.length ? [] : [{ progressionId, featureId, options: others }]
  })
}

export async function swapOption(db: Db, characterSheetId: number, swap: OptionSwap): Promise<void> {
  const { progressionId, fromFeatureId, toFeatureId } = swap
  const { choices, classId } = await loadSwappableChoices(db, characterSheetId)
  const choice = choices.find(candidate => candidate.progressionId === progressionId)
  if (!choice || classId === null) throw new CharacterValidationError('Cette option ne peut pas être changée.')

  const picks = [{ progressionId, featureId: toFeatureId }]
  const replacements = [{ progressionId, featureId: fromFeatureId }]
  // One option for another: nothing more is learned.
  const swapped = [{ ...choice, replaceable: true, remaining: 0 }]
  const error = featurePicksError(picks, swapped, await ownedFeatureIds(db, characterSheetId), replacements)
    ?? await replacedPickError(db, characterSheetId, replacements)
  if (error) throw new CharacterValidationError(error)

  const [sheet] = await db
    .select({ ruleset: schema.characterSheets.ruleset })
    .from(schema.characterSheets)
    .where(eq(schema.characterSheets.id, characterSheetId))
  const stmts = await featurePickStmts(db, { characterSheetId, classId, ruleset: sheet!.ruleset, picks, replacements, choices: swapped })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (db as any).batch(stmts as [any, ...any[]])
}
