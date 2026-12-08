import { and, asc, eq, getTableColumns, inArray, isNotNull, isNull, like, notInArray, or, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Effect } from '~~/server/db/schema/effects'
import type { FeaturePrerequisite } from '~~/server/db/schema/features'
import type { ItemType } from '~~/server/db/schema/items'
import type { Ruleset } from '~~/shared/rules/ruleset'
import { CORE_SOURCE } from '~~/shared/rules/source'
import type { AbilityKey } from '~~/shared/rules/abilities'
import type { RollTable } from '~~/shared/rules/rollTables'
import { loadClassProficiencyGrants, type ClassProficiencyGrants } from '~~/server/utils/classProficiencyDerivation'
import { isAccessible, PUBLIC_ONLY, type PackIds } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'
import { isPassiveGrant } from '~~/server/utils/features'

const { description: _description, ...classColumns } = getTableColumns(schema.classes)

type ClassRow = Omit<typeof schema.classes.$inferSelect, 'description'>
type SubclassRow = typeof schema.subclasses.$inferSelect

export type CatalogClass = ClassRow & { subclasses: SubclassRow[], proficiencies: ClassProficiencyGrants }

export async function loadClasses(db: Db, ruleset: Ruleset = '5', extended = false, packIds: PackIds = PUBLIC_ONLY): Promise<CatalogClass[]> {
  const rows = await db
    .select({ classes: classColumns, subclasses: schema.subclasses })
    .from(schema.classes)
    // Le filtre `source` des sous-classes va dans le ON (pas le WHERE) : une classe socle
    // n'ayant que des sous-classes gatées doit remonter quand même (leftJoin), sa liste vide.
    .leftJoin(schema.subclasses, and(
      eq(schema.subclasses.classId, schema.classes.id),
      isAccessible(schema.subclasses.packId, packIds),
      ...(extended ? [] : [eq(schema.subclasses.source, CORE_SOURCE)]),
    ))
    .where(and(
      eq(schema.classes.ruleset, ruleset),
      isAccessible(schema.classes.packId, packIds),
      ...(extended ? [] : [eq(schema.classes.source, CORE_SOURCE)]),
    ))
    .orderBy(asc(schema.classes.id), asc(schema.subclasses.name))

  const proficiencies = await loadClassProficiencyGrants(db, [...new Set(rows.map(r => r.classes.id))])
  const byId = new Map<number, CatalogClass>()
  for (const r of rows) {
    const cls = r.classes
    if (!byId.has(cls.id)) byId.set(cls.id, { ...cls, subclasses: [], proficiencies: proficiencies.get(cls.id)! })
    if (r.subclasses) byId.get(cls.id)!.subclasses.push(r.subclasses)
  }
  return [...byId.values()]
}

export async function loadSpecies(db: Db, ruleset: Ruleset = '5', extended = false, packIds: PackIds = PUBLIC_ONLY): Promise<{ id: number, name: string, packId?: number }[]> {
  const rows = await db
    .select({ id: schema.characterSpecies.id, name: schema.characterSpecies.name, packId: schema.characterSpecies.packId })
    .from(schema.characterSpecies)
    .where(and(
      eq(schema.characterSpecies.ruleset, ruleset),
      isAccessible(schema.characterSpecies.packId, packIds),
      ...(extended ? [] : [eq(schema.characterSpecies.source, CORE_SOURCE)]),
    ))
    .orderBy(asc(schema.characterSpecies.name))
  return rows.map(({ packId, ...species }) => (packId === null ? species : { ...species, packId }))
}

// Classe résolue par `(name, ruleset)` : `subclasses` n'a pas de `ruleset` et les noms de classe seront partagés en 5.5.
export async function loadSubclasses(db: Db, className: string, ruleset: Ruleset = '5', extended = false, packIds: PackIds = PUBLIC_ONLY): Promise<{ id: number, name: string, description: string | null }[]> {
  const [cls] = await db
    .select({ id: schema.classes.id })
    .from(schema.classes)
    .where(and(eq(schema.classes.name, className), eq(schema.classes.ruleset, ruleset), isAccessible(schema.classes.packId, packIds)))
    .limit(1)
  if (!cls) return []

  return await db
    .select({
      id: schema.subclasses.id,
      name: schema.subclasses.name,
      description: schema.subclasses.description,
    })
    .from(schema.subclasses)
    .where(and(
      eq(schema.subclasses.classId, cls.id),
      isAccessible(schema.subclasses.packId, packIds),
      ...(extended ? [] : [eq(schema.subclasses.source, CORE_SOURCE)]),
    ))
}

export async function loadFeats(db: Db, ruleset: Ruleset = '5', extended = false, packIds: PackIds = PUBLIC_ONLY) {
  const isListedFeat = and(
    eq(schema.features.featureType, 'feat'),
    isAccessible(schema.features.packId, packIds),
    eq(schema.features.ruleset, ruleset),
    ...(extended ? [] : [eq(schema.features.source, CORE_SOURCE)]),
  )
  const feats = await db
    .select({
      id: schema.features.id,
      name: schema.features.name,
      description: schema.features.description,
      prerequisites: schema.features.prerequisites,
      featCategory: schema.features.featCategory, // catégorie 2024 (null pour les dons 2014)
    })
    .from(schema.features)
    .where(isListedFeat)

  if (feats.length === 0) return []

  const links = await db
    .select({ featureId: schema.featureEffects.featureId, effect: schema.effects })
    .from(schema.featureEffects)
    .innerJoin(schema.effects, eq(schema.featureEffects.effectId, schema.effects.id))
    .where(inArray(schema.featureEffects.featureId, db.select({ id: schema.features.id }).from(schema.features).where(isListedFeat)))

  const effectsByFeat = new Map<number, (typeof schema.effects.$inferSelect)[]>()
  for (const link of links) {
    if (!effectsByFeat.has(link.featureId)) effectsByFeat.set(link.featureId, [])
    effectsByFeat.get(link.featureId)!.push(link.effect)
  }

  return feats
    .map(f => ({ ...f, effects: effectsByFeat.get(f.id) ?? [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

export async function loadInvocations(db: Db, ruleset: Ruleset = '5', extended = false, packIds: PackIds = PUBLIC_ONLY) {
  const isListedInvocation = and(
    eq(schema.features.featureType, 'eldritch_invocation'),
    isAccessible(schema.features.packId, packIds),
    eq(schema.features.ruleset, ruleset),
    ...(extended ? [] : [eq(schema.features.source, CORE_SOURCE)]),
  )
  const features = await db
    .select({
      id: schema.features.id,
      name: schema.features.name,
      description: schema.features.description,
      levelRequired: schema.features.levelRequired,
      prerequisites: schema.features.prerequisites,
    })
    .from(schema.features)
    .where(isListedInvocation)

  if (features.length === 0) return []

  const effectRows = await db
    .select({
      featureId: schema.featureEffects.featureId,
      type: schema.effects.type,
      value: schema.effects.value,
    })
    .from(schema.featureEffects)
    .innerJoin(schema.effects, eq(schema.featureEffects.effectId, schema.effects.id))
    .where(inArray(schema.featureEffects.featureId, db.select({ id: schema.features.id }).from(schema.features).where(isListedInvocation)))

  const effectsByFeature = new Map<number, Effect[]>()
  for (const row of effectRows) {
    const list = effectsByFeature.get(row.featureId) ?? []
    list.push({ type: row.type, value: row.value } as Effect)
    effectsByFeature.set(row.featureId, list)
  }

  return features.map(f => ({
    id: f.id,
    name: f.name,
    description: f.description,
    levelRequired: f.levelRequired ?? 1,
    prerequisites: f.prerequisites as FeaturePrerequisite | null,
    effects: effectsByFeature.get(f.id) ?? [],
  }))
}

export interface CatalogClassFeature {
  featureType: 'class_feature' | 'subclass_feature'
  classId: number | null
  subclassId: number | null
  levelRequired: number
  effects: Effect[]
}

// Les capacités que `createCharacter` attribue d'office (même sélection, `isPassiveGrant`), réduites à celles qui portent
// des effets : le builder en projette ce que la fiche créée en dérivera.
export async function loadClassFeatures(db: Db, ruleset: Ruleset = '5', packIds: PackIds = PUBLIC_ONLY): Promise<CatalogClassFeature[]> {
  const isListedFeature = and(
    inArray(schema.features.featureType, ['class_feature', 'subclass_feature']),
    isPassiveGrant(),
    isAccessible(schema.features.packId, packIds),
    eq(schema.features.ruleset, ruleset),
  )
  const features = await db
    .select({
      id: schema.features.id,
      featureType: schema.features.featureType,
      classId: schema.features.classId,
      subclassId: schema.features.subclassId,
      levelRequired: schema.features.levelRequired,
    })
    .from(schema.features)
    .where(isListedFeature)
    .orderBy(asc(schema.features.id))

  if (features.length === 0) return []

  const effectRows = await db
    .select({ featureId: schema.featureEffects.featureId, type: schema.effects.type, value: schema.effects.value })
    .from(schema.featureEffects)
    .innerJoin(schema.effects, eq(schema.featureEffects.effectId, schema.effects.id))
    .where(inArray(schema.featureEffects.featureId, db.select({ id: schema.features.id }).from(schema.features).where(isListedFeature)))

  const effectsByFeature = new Map<number, Effect[]>()
  for (const row of effectRows) {
    const list = effectsByFeature.get(row.featureId) ?? []
    list.push({ type: row.type, value: row.value } as Effect)
    effectsByFeature.set(row.featureId, list)
  }

  return features.flatMap((f) => {
    const effects = effectsByFeature.get(f.id)
    if (!effects?.length) return []
    return [{
      featureType: f.featureType as CatalogClassFeature['featureType'],
      classId: f.classId,
      subclassId: f.subclassId,
      levelRequired: f.levelRequired ?? 1,
      effects,
    }]
  })
}

/** Options de point de choix (features taguées) par identifiant ; une feature sans tag n'est pas une option. */
export async function loadFeatureOptions(db: Db, ids: number[], packIds: PackIds = PUBLIC_ONLY): Promise<{ id: number, name: string, description: string | null }[]> {
  return await db
    .select({ id: schema.features.id, name: schema.features.name, description: schema.features.description })
    .from(schema.features)
    .where(and(
      // A single parameter: with the packs, 100 ids would not fit in a D1 statement.
      sql`${schema.features.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
      isNotNull(schema.features.tag),
      isAccessible(schema.features.packId, packIds),
    ))
    .orderBy(asc(schema.features.name))
}

// Avec `characterSheetId`, ajoute les historiques homebrew de la fiche (non cachable).
export async function loadBackgrounds(db: Db, characterSheetId?: number, ruleset: Ruleset = '5', extended = false, packIds: PackIds = PUBLIC_ONLY) {
  // The sheet keeps showing its background after its owner loses access to the pack.
  const isSheetBackground = characterSheetId
    ? inArray(schema.backgrounds.id, db
        .select({ id: schema.characterSheets.backgroundId })
        .from(schema.characterSheets)
        .where(eq(schema.characterSheets.id, characterSheetId)))
    : undefined
  return await db
    .select()
    .from(schema.backgrounds)
    .where(
      and(
        eq(schema.backgrounds.ruleset, ruleset),
        or(isAccessible(schema.backgrounds.packId, packIds), isSheetBackground),
        characterSheetId
          ? or(isNull(schema.backgrounds.characterSheetId), eq(schema.backgrounds.characterSheetId, characterSheetId))
          : isNull(schema.backgrounds.characterSheetId),
        ...(extended ? [] : [eq(schema.backgrounds.source, CORE_SOURCE)]),
      ),
    )
    .orderBy(schema.backgrounds.name)
}

// Un sort porte son propre `ruleset` (description/effets divergent entre 2014 et 2024).
// `subclassId` and `backgroundId` add their spells to the class list; without a class, the catalog has them all already.
// A private class may share its name with a public one: only `classId` tells them apart.
interface SpellFilters {
  className?: string
  classId?: number
  subclassId?: number | null
  backgroundId?: number | null
  /** Only the spells that are in no class list. */
  isUnlisted?: boolean
  ruleset?: Ruleset
  extended?: boolean
  packIds?: PackIds
}

export async function loadSpells(db: Db, opts: SpellFilters = {}) {
  const ruleset = opts.ruleset ?? '5'
  const packIds = opts.packIds ?? PUBLIC_ONLY
  const visibilityFilter = [
    isAccessible(schema.spells.packId, packIds),
    ...(opts.extended ? [] : [eq(schema.spells.source, CORE_SOURCE)]),
  ]

  if (opts.className || opts.classId != null) {
    const classSpellIds = db
      .select({ spellId: schema.spellClasses.spellId })
      .from(schema.spellClasses)
      .innerJoin(schema.classes, eq(schema.spellClasses.classId, schema.classes.id))
      .where(and(
        opts.classId != null ? eq(schema.classes.id, opts.classId) : eq(schema.classes.name, opts.className!),
        eq(schema.classes.ruleset, ruleset),
        eq(schema.spellClasses.ruleset, ruleset),
        ...(opts.extended ? [] : [eq(schema.spellClasses.source, CORE_SOURCE)]),
        isAccessible(schema.classes.packId, packIds),
      ))
    const subclassSpellIds = opts.subclassId == null
      ? null
      : db
          .select({ spellId: schema.spellSubclasses.spellId })
          .from(schema.spellSubclasses)
          .innerJoin(schema.subclasses, eq(schema.spellSubclasses.subclassId, schema.subclasses.id))
          .innerJoin(schema.classes, eq(schema.subclasses.classId, schema.classes.id))
          .where(and(
            eq(schema.subclasses.id, opts.subclassId),
            isAccessible(schema.subclasses.packId, packIds),
            isAccessible(schema.classes.packId, packIds),
          ))
    const backgroundSpellIds = opts.backgroundId == null
      ? null
      : db
          .select({ spellId: schema.spellBackgrounds.spellId })
          .from(schema.spellBackgrounds)
          .innerJoin(schema.backgrounds, eq(schema.spellBackgrounds.backgroundId, schema.backgrounds.id))
          .where(and(eq(schema.backgrounds.id, opts.backgroundId), isAccessible(schema.backgrounds.packId, packIds)))
    const rows = await db
      .select({ spell: schema.spells, school: schema.magicSchools })
      .from(schema.spells)
      .leftJoin(schema.magicSchools, eq(schema.spells.schoolId, schema.magicSchools.id))
      .where(and(
        or(
          inArray(schema.spells.id, classSpellIds),
          subclassSpellIds ? inArray(schema.spells.id, subclassSpellIds) : undefined,
          backgroundSpellIds ? inArray(schema.spells.id, backgroundSpellIds) : undefined,
        ),
        eq(schema.spells.ruleset, ruleset),
        ...visibilityFilter,
      ))
      .orderBy(asc(schema.spells.level), asc(schema.spells.name))
    return rows.map(r => ({ ...r.spell, school: r.school }))
  }

  const listedSpellIds = db
    .select({ spellId: schema.spellClasses.spellId })
    .from(schema.spellClasses)
    .innerJoin(schema.classes, eq(schema.spellClasses.classId, schema.classes.id))
    .where(isAccessible(schema.classes.packId, packIds))
  const rows = await db
    .select({ spell: schema.spells, school: schema.magicSchools })
    .from(schema.spells)
    .leftJoin(schema.magicSchools, eq(schema.spells.schoolId, schema.magicSchools.id))
    .where(and(
      eq(schema.spells.ruleset, ruleset),
      ...visibilityFilter,
      opts.isUnlisted ? notInArray(schema.spells.id, listedSpellIds) : undefined,
    ))
    .orderBy(asc(schema.spells.level), asc(schema.spells.name))
  return rows.map(r => ({ ...r.spell, school: r.school }))
}

export async function loadItems(db: Db, opts: { type?: ItemType, search?: string, packIds?: PackIds } = {}) {
  return await db
    .select()
    .from(schema.items)
    .where(and(
      isAccessible(schema.items.packId, opts.packIds ?? PUBLIC_ONLY),
      opts.type ? eq(schema.items.itemType, opts.type) : undefined,
      opts.search ? like(schema.items.name, `%${opts.search}%`) : undefined,
    ))
    .orderBy(asc(schema.items.itemType), asc(schema.items.name))
}

export interface CatalogLineage {
  id: number
  name: string
  description: string | null
  /** Bonus de carac. COMBINÉS base ⊕ lignée (le builder n'applique que ceux de la sous-race). */
  abilityBonuses: Partial<Record<AbilityKey, number>>
  speed: number
  darkvision: number | null
  traits: string[]
  /** Effets PROPRES à la lignée (non combinés, contrairement aux bonus) : ceux de la base sont sur l'espèce. */
  effects: Effect[]
}

export interface CatalogSpeciesRich {
  id: number
  name: string
  speed: number
  size: string
  effects: Effect[]
  lineages: CatalogLineage[]
}

function abilityBonusesFrom(effects: { type: string, value: unknown }[]): Partial<Record<AbilityKey, number>> {
  const bonuses: Partial<Record<AbilityKey, number>> = {}
  for (const e of effects) {
    if (e.type !== 'ability_increase') continue
    const v = e.value as { ability?: AbilityKey, amount?: number } | null
    if (v?.ability && typeof v.amount === 'number') bonuses[v.ability] = (bonuses[v.ability] ?? 0) + v.amount
  }
  return bonuses
}

// `lineages: []` pour une espèce sans lignée (le builder retombe alors sur son blob `RaceData`).
export async function loadSpeciesLineages(db: Db, speciesId: number, extended = false, packIds: PackIds = PUBLIC_ONLY): Promise<CatalogSpeciesRich | null> {
  const [base] = await db
    .select({ id: schema.characterSpecies.id, name: schema.characterSpecies.name, speed: schema.characterSpecies.speed, size: schema.characterSpecies.size })
    .from(schema.characterSpecies)
    .where(and(eq(schema.characterSpecies.id, speciesId), isAccessible(schema.characterSpecies.packId, packIds)))
    .limit(1)
  if (!base) return null

  const baseEffects = await db
    .select({ type: schema.effects.type, value: schema.effects.value })
    .from(schema.speciesFeatures)
    .innerJoin(schema.featureEffects, eq(schema.featureEffects.featureId, schema.speciesFeatures.featureId))
    .innerJoin(schema.effects, eq(schema.effects.id, schema.featureEffects.effectId))
    .where(eq(schema.speciesFeatures.speciesId, speciesId))
  const baseAbilityBonuses = abilityBonusesFrom(baseEffects)

  const lineages = await db
    .select({ id: schema.speciesLineages.id, name: schema.speciesLineages.name, description: schema.speciesLineages.description })
    .from(schema.speciesLineages)
    .where(and(
      eq(schema.speciesLineages.speciesId, speciesId),
      isAccessible(schema.speciesLineages.packId, packIds),
      ...(extended ? [] : [eq(schema.speciesLineages.source, CORE_SOURCE)]),
    ))
    .orderBy(asc(schema.speciesLineages.id))
  const meta = { id: base.id, name: base.name, speed: base.speed, size: base.size, effects: baseEffects as Effect[] }
  if (!lineages.length) return { ...meta, lineages: [] }

  const lineageIds = lineages.map(l => l.id)
  const featRows = await db
    .select({ id: schema.features.id, name: schema.features.name, lineageId: schema.features.lineageId })
    .from(schema.features)
    .where(inArray(schema.features.lineageId, lineageIds))
  const featIds = featRows.map(f => f.id)
  const effRows = featIds.length
    ? await db
        .select({ featureId: schema.featureEffects.featureId, type: schema.effects.type, value: schema.effects.value })
        .from(schema.featureEffects)
        .innerJoin(schema.effects, eq(schema.effects.id, schema.featureEffects.effectId))
        .where(inArray(schema.featureEffects.featureId, featIds))
    : []

  const effectsByFeat = new Map<number, { type: string, value: unknown }[]>()
  for (const r of effRows) {
    const list = effectsByFeat.get(r.featureId) ?? []
    list.push({ type: r.type, value: r.value })
    effectsByFeat.set(r.featureId, list)
  }
  const featsByLineage = new Map<number, typeof featRows>()
  for (const f of featRows) {
    if (f.lineageId == null) continue
    const list = featsByLineage.get(f.lineageId) ?? []
    list.push(f)
    featsByLineage.set(f.lineageId, list)
  }

  // Une feature n'est PAS un trait à afficher si tous ses effets sont carac./vitesse (déjà en badges).
  const BADGE_ONLY = new Set(['ability_increase', 'walking_speed'])

  const derived: CatalogLineage[] = lineages.map((lin) => {
    const feats = featsByLineage.get(lin.id) ?? []
    const allEffects = feats.flatMap(f => effectsByFeat.get(f.id) ?? [])
    const abilityBonuses = { ...baseAbilityBonuses }
    for (const [k, v] of Object.entries(abilityBonusesFrom(allEffects)) as [AbilityKey, number][]) {
      abilityBonuses[k] = (abilityBonuses[k] ?? 0) + v
    }
    const speedEffect = allEffects.find(e => e.type === 'walking_speed')
    const speed = typeof speedEffect?.value === 'number' ? speedEffect.value : base.speed
    const dv = allEffects.find(e => e.type === 'darkvision')?.value as { range?: number } | undefined
    const darkvision = typeof dv?.range === 'number' ? dv.range : null
    const traits = feats
      .filter((f) => {
        const es = effectsByFeat.get(f.id) ?? []
        return !(es.length > 0 && es.every(e => BADGE_ONLY.has(e.type)))
      })
      .map(f => f.name)
    return { id: lin.id, name: lin.name, description: lin.description, abilityBonuses, speed, darkvision, traits, effects: allEffects as Effect[] }
  })

  return { ...meta, lineages: derived }
}

export async function loadRollTable(db: Db, id: number, packIds: PackIds = PUBLIC_ONLY): Promise<RollTable | null> {
  const [row] = await db
    .select({ name: schema.rollTables.name, die: schema.rollTables.die, entries: schema.rollTables.entries })
    .from(schema.rollTables)
    .where(and(eq(schema.rollTables.id, id), isAccessible(schema.rollTables.packId, packIds)))
    .limit(1)
  return row ?? null
}
