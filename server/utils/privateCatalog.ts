import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import * as schema from '~~/server/db/schema'
import type { Effect } from '~~/server/db/schema/effects'
import { loadSpells } from '~~/server/utils/catalogSources'
import { loadSpellcasting, spellcastingClassColumns } from '~~/server/utils/classSpellcasting'
import { isAccessible, type PackIds } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'
import { loadFeatRequirements } from '~~/server/utils/feats'
import { isPassiveGrant } from '~~/server/utils/features'
import { NO_PRIVATE_DETAILS, type PrivateCatalogDetails } from '~~/shared/utils/privateCatalog'
import type { Ruleset } from '~~/shared/rules/ruleset'
import { SPELL_POINTS } from '~~/shared/rules/spellPoints'

const PRIVATE_CATALOG_RE = /^\/api\/private-catalog(?:\/|$|\?)/

export const isPrivateCatalogPath = (path: string): boolean => PRIVATE_CATALOG_RE.test(path)

/** Packs of the account, read by the middleware for this request. Without them, the route is not protected: it fails. */
export function getRequestPackIds(event: H3Event): PackIds {
  const packIds = event.context.packIds as PackIds | undefined
  if (!packIds) throw createError({ statusCode: 500, statusMessage: 'Missing access check' })
  return packIds
}

/** Nothing at all without a pack: the other routes of the private catalog then answer like the public ones. */
export async function loadPrivateDetails(db: Db, packIds: PackIds): Promise<PrivateCatalogDetails> {
  if (!packIds.length) return NO_PRIVATE_DETAILS
  const inPacks = [...packIds]

  const classes = await db
    .select({ id: schema.classes.id, description: schema.classes.description })
    .from(schema.classes)
    .where(inArray(schema.classes.packId, inPacks))
  const classFeatures = await db
    .select({
      id: schema.features.id,
      name: schema.features.name,
      description: schema.features.description,
      level: schema.features.levelRequired,
      meta: schema.features.meta,
      maxUsesFormula: schema.features.maxUsesFormula,
      classId: schema.features.classId,
      subclassId: schema.features.subclassId,
      parentClassId: schema.subclasses.classId,
    })
    .from(schema.features)
    .leftJoin(schema.subclasses, eq(schema.subclasses.id, schema.features.subclassId))
    .where(and(
      inArray(schema.features.packId, inPacks),
      inArray(schema.features.featureType, ['class_feature', 'subclass_feature']),
      isPassiveGrant(),
    ))
    .orderBy(asc(schema.features.levelRequired), asc(schema.features.id))

  const species = await db
    .select({
      id: schema.characterSpecies.id,
      packId: schema.characterSpecies.packId,
      description: schema.characterSpecies.description,
      size: schema.characterSpecies.size,
      speed: schema.characterSpecies.speed,
      creatureTypes: schema.characterSpecies.creatureTypes,
    })
    .from(schema.characterSpecies)
    .where(isAccessible(schema.characterSpecies.packId, packIds))
  const traits = await db
    .select({
      speciesId: schema.speciesFeatures.speciesId,
      id: schema.features.id,
      name: schema.features.name,
      description: schema.features.description,
    })
    .from(schema.speciesFeatures)
    .innerJoin(schema.features, eq(schema.features.id, schema.speciesFeatures.featureId))
    .where(inArray(schema.features.packId, inPacks))
    .orderBy(asc(schema.features.id))

  const backgroundFeatures = await db
    .select({
      backgroundId: schema.backgroundFeatures.backgroundId,
      featureType: schema.features.featureType,
      id: schema.features.id,
      name: schema.features.name,
      description: schema.features.description,
    })
    .from(schema.backgroundFeatures)
    .innerJoin(schema.features, eq(schema.features.id, schema.backgroundFeatures.featureId))
    .where(and(
      inArray(schema.features.packId, inPacks),
      inArray(schema.features.featureType, ['feat', 'proficiency_grant']),
      isNull(schema.features.tag),
    ))
    .orderBy(asc(schema.features.id))
  const requirements = await loadFeatRequirements(db, and(
    inArray(schema.features.packId, inPacks),
    eq(schema.features.featureType, 'feat'),
  )!)

  const describedIds = [...traits, ...backgroundFeatures.filter(feature => feature.featureType === 'proficiency_grant')].map(({ id }) => id)
  const effects = await db
    .select({ featureId: schema.featureEffects.featureId, type: schema.effects.type, value: schema.effects.value })
    .from(schema.featureEffects)
    .innerJoin(schema.effects, eq(schema.effects.id, schema.featureEffects.effectId))
    .where(sql`${schema.featureEffects.featureId} IN (SELECT value FROM json_each(${JSON.stringify(describedIds)}))`)
  const getEffects = (featureIds: number[]): Effect[] => effects
    .filter(effect => featureIds.includes(effect.featureId))
    .map(({ type, value }) => ({ type, value }) as Effect)

  const choiceOwners = await db
    .selectDistinct({ id: schema.features.id, name: schema.features.name })
    .from(schema.progression)
    .innerJoin(schema.features, eq(schema.features.id, schema.progression.featureId))
    .where(inArray(schema.features.packId, inPacks))

  return {
    classes: classes.map((cls) => {
      const own = classFeatures.filter(feature => (feature.classId ?? feature.parentClassId) === cls.id)
      return {
        ...cls,
        features: own.map(({ id, name, description, level, subclassId }) => ({ id, name, description, level: level ?? 1, subclassId })),
        spellPoints: own.find(feature => feature.meta?.resource === SPELL_POINTS)?.maxUsesFormula ?? null,
      }
    }),
    species: species.filter(({ packId }) => packId !== null).map(({ id, description, size, speed }) => {
      const own = traits.filter(trait => trait.speciesId === id)
      return {
        id,
        description,
        size,
        speed,
        traits: own.map(({ speciesId: _speciesId, ...trait }) => trait),
        effects: getEffects(own.map(trait => trait.id)),
      }
    }),
    creatureTypes: Object.fromEntries(species.map(({ id, creatureTypes }) => [id, creatureTypes])),
    backgrounds: [...new Set(backgroundFeatures.map(({ backgroundId }) => backgroundId))].map((backgroundId) => {
      const own = backgroundFeatures.filter(feature => feature.backgroundId === backgroundId)
      return {
        id: backgroundId,
        feats: own.filter(({ featureType }) => featureType === 'feat').map(({ id, name, description }) => ({ id, name, description })),
        effects: getEffects(own.filter(({ featureType }) => featureType === 'proficiency_grant').map(({ id }) => id)),
      }
    }),
    featRequirements: Object.fromEntries([...requirements].map(([id, { name: _name, ...requirement }]) => [id, requirement])),
    choiceOwnerNames: Object.fromEntries(choiceOwners.map(({ id, name }) => [id, name])),
  }
}

interface PrivateSpellFilters {
  classId: number | null
  /** The caller only gives the subclass once its level is reached. */
  subclassId: number | null
  backgroundId: number | null
  isUnlisted: boolean
  ruleset: Ruleset
  extended: boolean
  packIds: PackIds
}

/** Same spells as `loadSpells`, for a class found by its id: its list may be the one of another class. */
export async function loadPrivateSpells(db: Db, { classId, subclassId, backgroundId, ...filters }: PrivateSpellFilters) {
  if (classId === null) return loadSpells(db, filters)
  const [cls] = await db
    .select(spellcastingClassColumns)
    .from(schema.classes)
    .where(and(eq(schema.classes.id, classId), isAccessible(schema.classes.packId, filters.packIds)))
    .limit(1)
  if (!cls) return []
  const { listClassId, listSubclassId } = await loadSpellcasting(db, { cls, subclassId, level: 20 })
  return listClassId === null ? [] : loadSpells(db, { ...filters, classId: listClassId, subclassId: listSubclassId, backgroundId })
}
