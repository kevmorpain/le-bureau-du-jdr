import { eq, inArray, isNull, and, or, getTableColumns, type SQL } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { CONTENT_SECTIONS, type ContentSection } from '~~/shared/content-packs/pack'
import type { Ruleset } from '~~/shared/rules/ruleset'

// Packs only hold 2014 content.
export const PACK_RULESET: Ruleset = '5'

export const SECTION_TABLES = {
  classes: schema.classes,
  subclasses: schema.subclasses,
  species: schema.characterSpecies,
  lineages: schema.speciesLineages,
  backgrounds: schema.backgrounds,
  rollTables: schema.rollTables,
  features: schema.features,
  spells: schema.spells,
  items: schema.items,
} as const satisfies Record<ContentSection, SQLiteTable>

export type ContentRow = Record<string, unknown> & { id: number, name: string, contentKey: string | null }

export interface PackState {
  pack: { id: number, name: string, revision: number } | null
  rows: Record<ContentSection, ContentRow[]>
  choices: (typeof schema.progression.$inferSelect)[]
  featureEffects: EffectLink[]
  itemEffects: EffectLink[]
  speciesFeatures: { ownerId: number, featureId: number }[]
  backgroundFeatures: { ownerId: number, featureId: number }[]
  spellClasses: { spellId: number, targetId: number }[]
  spellSubclasses: { spellId: number, targetId: number }[]
  spellBackgrounds: { spellId: number, targetId: number }[]
}

export interface EffectLink { ownerId: number, effectId: number, type: string, value: unknown }

export type SpellcastingClassInfo = Pick<typeof schema.classes.$inferSelect, 'id' | 'name' | 'spellcastingType' | 'subclassLevel'>

/** Public content a pack may refer to by name. */
export interface PublicContent {
  schools: { id: number, name: string }[]
  classes: SpellcastingClassInfo[]
  species: { id: number, name: string }[]
  spells: { id: number, name: string }[]
  invocations: { id: number, name: string }[]
  items: { name: string, itemType: string }[]
}

const getEmptyRows = () =>
  Object.fromEntries(CONTENT_SECTIONS.map(section => [section, []])) as unknown as Record<ContentSection, ContentRow[]>

export async function loadPack(db: Db, packKey: string): Promise<PackState['pack']> {
  const [pack] = await db
    .select({ id: schema.contentPacks.id, name: schema.contentPacks.name, revision: schema.contentPacks.revision })
    .from(schema.contentPacks)
    .where(eq(schema.contentPacks.key, packKey))
  return pack ?? null
}

export async function loadPackState(db: Db, packKey: string): Promise<PackState> {
  const state: PackState = {
    pack: null,
    rows: getEmptyRows(),
    choices: [],
    featureEffects: [],
    itemEffects: [],
    speciesFeatures: [],
    backgroundFeatures: [],
    spellClasses: [],
    spellSubclasses: [],
    spellBackgrounds: [],
  }
  const pack = await loadPack(db, packKey)
  if (!pack) return state
  state.pack = pack

  for (const section of CONTENT_SECTIONS) {
    const table = SECTION_TABLES[section]
    state.rows[section] = await db.select(getTableColumns(table)).from(table).where(eq(table.packId, pack.id)) as ContentRow[]
  }

  const idsIn = (section: 'classes' | 'subclasses' | 'backgrounds' | 'features' | 'spells' | 'items') => {
    const table = SECTION_TABLES[section]
    return db.select({ id: table.id }).from(table).where(eq(table.packId, pack.id))
  }
  const { progression, effects, featureEffects, itemEffects, speciesFeatures, backgroundFeatures, spellClasses, spellSubclasses, spellBackgrounds } = schema

  state.choices = await db.select().from(progression).where(inArray(progression.featureId, idsIn('features')))
  state.featureEffects = await db
    .select({ ownerId: featureEffects.featureId, effectId: effects.id, type: effects.type, value: effects.value })
    .from(featureEffects)
    .innerJoin(effects, eq(effects.id, featureEffects.effectId))
    .where(inArray(featureEffects.featureId, idsIn('features')))
  state.itemEffects = await db
    .select({ ownerId: itemEffects.itemId, effectId: effects.id, type: effects.type, value: effects.value })
    .from(itemEffects)
    .innerJoin(effects, eq(effects.id, itemEffects.effectId))
    .where(inArray(itemEffects.itemId, idsIn('items')))
  state.speciesFeatures = await db
    .select({ ownerId: speciesFeatures.speciesId, featureId: speciesFeatures.featureId })
    .from(speciesFeatures)
    .where(inArray(speciesFeatures.featureId, idsIn('features')))
  state.backgroundFeatures = await db
    .select({ ownerId: backgroundFeatures.backgroundId, featureId: backgroundFeatures.featureId })
    .from(backgroundFeatures)
    .where(inArray(backgroundFeatures.featureId, idsIn('features')))
  // A link belongs to the pack as soon as one of its ends does: public spells are also on the lists of private classes.
  state.spellClasses = await db
    .select({ spellId: spellClasses.spellId, targetId: spellClasses.classId })
    .from(spellClasses)
    .where(or(inArray(spellClasses.spellId, idsIn('spells')), inArray(spellClasses.classId, idsIn('classes'))))
  state.spellSubclasses = await db
    .select({ spellId: spellSubclasses.spellId, targetId: spellSubclasses.subclassId })
    .from(spellSubclasses)
    .where(or(inArray(spellSubclasses.spellId, idsIn('spells')), inArray(spellSubclasses.subclassId, idsIn('subclasses'))))
  state.spellBackgrounds = await db
    .select({ spellId: spellBackgrounds.spellId, targetId: spellBackgrounds.backgroundId })
    .from(spellBackgrounds)
    .where(or(inArray(spellBackgrounds.spellId, idsIn('spells')), inArray(spellBackgrounds.backgroundId, idsIn('backgrounds'))))
  return state
}

export async function loadPublicContent(db: Db): Promise<PublicContent> {
  const { magicSchools, classes, characterSpecies, spells, features, items } = schema
  const isPublic = (table: typeof classes | typeof characterSpecies | typeof spells | typeof features): SQL =>
    and(isNull(table.packId), eq(table.ruleset, PACK_RULESET))!
  return {
    schools: await db.select({ id: magicSchools.id, name: magicSchools.name }).from(magicSchools),
    classes: await db
      .select({
        id: classes.id, name: classes.name, spellcastingType: classes.spellcastingType, subclassLevel: classes.subclassLevel,
      })
      .from(classes)
      .where(isPublic(classes)),
    species: await db.select({ id: characterSpecies.id, name: characterSpecies.name }).from(characterSpecies).where(isPublic(characterSpecies)),
    spells: await db.select({ id: spells.id, name: spells.name }).from(spells).where(isPublic(spells)),
    invocations: await db
      .select({ id: features.id, name: features.name })
      .from(features)
      .where(and(isPublic(features), eq(features.featureType, 'eldritch_invocation'))),
    items: await db
      .select({ name: items.name, itemType: items.itemType })
      .from(items)
      .where(and(isNull(items.packId), eq(items.isCustom, false), isNull(items.deletedAt))),
  }
}
