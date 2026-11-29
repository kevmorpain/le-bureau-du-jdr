import { and, eq, inArray, isNull, not, or, type Column, type SQL } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { loadAlwaysPreparedSpells } from '~~/server/utils/alwaysPreparedSpells'
import type { Db } from '~~/server/utils/db'
import { loadFreeCastSpells } from '~~/server/utils/freeCastSpells'

export type PackIds = readonly number[]

// Default of every loader: forgetting to pass the packs hides private content instead of serving it.
export const PUBLIC_ONLY: PackIds = []

export const isAccessible = (packId: Column, packIds: PackIds): SQL =>
  packIds.length ? or(isNull(packId), inArray(packId, [...packIds]))! : isNull(packId)

export async function loadUserPackIds(db: Db, userId: number): Promise<number[]> {
  const rows = await db
    .select({ packId: schema.contentPackUsers.packId })
    .from(schema.contentPackUsers)
    .where(eq(schema.contentPackUsers.userId, userId))
  return rows.map(r => r.packId)
}

/** Packs of the sheet's owner, read on each call: a removed access applies to the next request. */
export async function loadSheetPackIds(db: Db, characterSheetId: number): Promise<number[]> {
  const rows = await db
    .select({ packId: schema.contentPackUsers.packId })
    .from(schema.contentPackUsers)
    .innerJoin(schema.characterSheets, eq(schema.characterSheets.ownerId, schema.contentPackUsers.userId))
    .where(eq(schema.characterSheets.id, characterSheetId))
  return rows.map(r => r.packId)
}

const CONTENT_TABLES = {
  class: schema.classes,
  subclass: schema.subclasses,
  species: schema.characterSpecies,
  lineage: schema.speciesLineages,
  background: schema.backgrounds,
  feature: schema.features,
  spell: schema.spells,
  item: schema.items,
}

export type ContentKind = keyof typeof CONTENT_TABLES
export type ContentRefs = Partial<Record<ContentKind, ReadonlyArray<number | null | undefined>>>
interface ContentRef { kind: ContentKind, id: number }

// D1 binds at most 100 parameters per statement, the pack ids included.
const IDS_PER_QUERY = 50

async function findInaccessibleContent(db: Db, packIds: PackIds, refs: ContentRefs): Promise<ContentRef[]> {
  const inaccessible: ContentRef[] = []
  for (const kind of Object.keys(refs) as ContentKind[]) {
    const table = CONTENT_TABLES[kind]
    const ids = [...new Set((refs[kind] ?? []).filter((id): id is number => id != null))]
    for (let start = 0; start < ids.length; start += IDS_PER_QUERY) {
      const rows = await db
        .select({ id: table.id })
        .from(table)
        .where(and(inArray(table.id, ids.slice(start, start + IDS_PER_QUERY)), not(isAccessible(table.packId, packIds))))
      inaccessible.push(...rows.map(r => ({ kind, id: r.id })))
    }
  }
  return inaccessible
}

// Neutral wording: the message must not say that private content exists.
const getNotFoundMessage = (ref: ContentRef | undefined): string | null => ref ? `Contenu introuvable (id=${ref.id}).` : null

/** Error for the first reference outside the given packs, `null` when all of them may be used. */
export async function getContentAccessError(db: Db, packIds: PackIds, refs: ContentRefs): Promise<string | null> {
  return getNotFoundMessage((await findInaccessibleContent(db, packIds, refs))[0])
}

async function isOnSheet(db: Db, characterSheetId: number, { kind, id }: ContentRef): Promise<boolean> {
  const [sheet] = await db
    .select({
      speciesId: schema.characterSheets.speciesId,
      backgroundId: schema.characterSheets.backgroundId,
      concentratingSpellId: schema.characterSheets.concentratingSpellId,
    })
    .from(schema.characterSheets)
    .where(eq(schema.characterSheets.id, characterSheetId))
    .limit(1)
  if (!sheet) return false

  if (kind === 'species') return sheet.speciesId === id
  if (kind === 'background') return sheet.backgroundId === id

  if (kind === 'spell') {
    if (sheet.concentratingSpellId === id) return true
    const [stored] = await db
      .select({ spellId: schema.characterSpells.spellId })
      .from(schema.characterSpells)
      .where(and(eq(schema.characterSpells.characterSheetId, characterSheetId), eq(schema.characterSpells.spellId, id)))
      .limit(1)
    return !!stored
      || (await loadAlwaysPreparedSpells(db, characterSheetId)).some(s => s.spellId === id)
      || (await loadFreeCastSpells(db, characterSheetId)).some(s => s.spellId === id)
  }

  if (kind === 'feature') {
    const [stored] = await db
      .select({ featureId: schema.characterFeatures.featureId })
      .from(schema.characterFeatures)
      .where(and(eq(schema.characterFeatures.characterSheetId, characterSheetId), eq(schema.characterFeatures.featureId, id)))
      .limit(1)
    if (stored) return true
    // Species and lineage traits are derived: their uses are only stored once spent.
    const [trait] = await db
      .select({ featureId: schema.speciesFeatures.featureId })
      .from(schema.speciesFeatures)
      .where(and(eq(schema.speciesFeatures.speciesId, sheet.speciesId), eq(schema.speciesFeatures.featureId, id)))
      .limit(1)
    if (trait) return true
    const [lineageTrait] = await db
      .select({ id: schema.features.id })
      .from(schema.features)
      .innerJoin(schema.characterChoices, eq(schema.characterChoices.selectedLineageId, schema.features.lineageId))
      .where(and(eq(schema.features.id, id), eq(schema.characterChoices.characterSheetId, characterSheetId)))
      .limit(1)
    return !!lineageTrait
  }

  return false
}

/**
 * Same check with the packs of the sheet's owner. `allowsOwned` accepts what the sheet already holds: a sheet stays
 * playable after its owner loses access to a pack, but nothing more can be added to it.
 */
export async function getSheetContentError(
  db: Db,
  characterSheetId: number,
  refs: ContentRefs,
  { allowsOwned = false }: { allowsOwned?: boolean } = {},
): Promise<string | null> {
  const inaccessible = await findInaccessibleContent(db, await loadSheetPackIds(db, characterSheetId), refs)
  if (!allowsOwned) return getNotFoundMessage(inaccessible[0])
  for (const ref of inaccessible) {
    if (!await isOnSheet(db, characterSheetId, ref)) return getNotFoundMessage(ref)
  }
  return null
}

interface SheetUpdate {
  speciesId?: number | null
  concentratingSpellId?: number | null
  classes?: Array<{ classId: number, level: number, subclassId?: number | null }>
}

// The client saves the whole sheet each time: only a class that is new, gains a level or changes subclass is checked.
export async function getSheetUpdateError(db: Db, characterSheetId: number, update: SheetUpdate): Promise<string | null> {
  const ownedError = await getSheetContentError(
    db,
    characterSheetId,
    { species: [update.speciesId], spell: [update.concentratingSpellId] },
    { allowsOwned: true },
  )
  if (ownedError || !update.classes?.length) return ownedError

  const current = await db
    .select({
      classId: schema.characterClasses.classId,
      level: schema.characterClasses.level,
      subclassId: schema.characterClasses.subclassId,
    })
    .from(schema.characterClasses)
    .where(eq(schema.characterClasses.characterSheetId, characterSheetId))
  const changed = update.classes.filter((cls) => {
    const held = current.find(c => c.classId === cls.classId)
    return !held || cls.level > held.level || (cls.subclassId != null && cls.subclassId !== held.subclassId)
  })
  if (!changed.length) return null
  return getSheetContentError(db, characterSheetId, {
    class: changed.map(c => c.classId),
    subclass: changed.map(c => c.subclassId),
  })
}
