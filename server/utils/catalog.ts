import { and, eq, inArray, isNull, lte, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { classNameFromSlug } from '~~/shared/rules/classSlugs'
import { SKILL_KEYS } from '~~/shared/rules/skills'
import { LANGUAGE_KEYS } from '~~/shared/rules/languages'
import { ALL_TOOLS } from '~~/shared/rules/tools'
import type { Ruleset } from '~~/shared/rules/ruleset'
import { CORE_SOURCE } from '~~/shared/rules/source'
import type { OptionSource } from '~~/shared/rules/choices'
import type { Formula } from '~~/shared/utils/formula'
import type { Catalog, CatalogProgression, ClassGrant, ResolvedOption } from '~~/shared/rules/resolve'
import type { FeaturePrerequisite, FeatureType } from '~~/server/db/schema/features'
import { isAccessible, PUBLIC_ONLY, type PackIds } from '~~/server/utils/contentPacks'
import type { Db } from '~~/server/utils/db'

// Génériques `any` : D1 et libsql ont des TRunResult/TFullSchema différents.

// Filtres par propriétaire ; une règle générale (`global`) est toujours incluse.
export interface BuildCatalogOptions {
  classIds?: number[]
  speciesIds?: number[]
  lineageIds?: number[]
  backgroundIds?: number[]
  /** The choices of a feat are only read for a character who has or takes it; `all` leaves that to `resolveChoices`. */
  featIds?: number[] | 'all'
  extended?: boolean
  packIds?: PackIds
}

const CLASS_GRANT_BY_FEATURE_TYPE: Partial<Record<FeatureType, ClassGrant>> = {
  proficiency_grant: 'start',
  multiclass_proficiency_grant: 'multiclass',
}

export async function buildCatalog(db: Db, opts: BuildCatalogOptions = {}): Promise<Catalog> {
  const packIds = opts.packIds ?? PUBLIC_ONLY
  const rows = await db
    .select({
      progressionId: schema.progression.id,
      featureId: schema.progression.featureId,
      kind: schema.progression.kind,
      count: schema.progression.count,
      optionSource: schema.progression.optionSource,
      replaceable: schema.progression.replaceable,
      ownerClassId: schema.features.classId,
      ownerSubclassId: schema.features.subclassId,
      ownerLineageId: schema.features.lineageId,
      ownerFeatureType: schema.features.featureType,
      ownerLevelRequired: schema.features.levelRequired,
      // Édition du propriétaire de la progression : filtre les options cachables (feats /
      // feature_group / spells) sur la même édition → aucune fuite 5.5 dans un parcours 2014.
      ownerRuleset: schema.features.ruleset,
      ownerPackId: schema.features.packId,
    })
    .from(schema.progression)
    .innerJoin(schema.features, eq(schema.progression.featureId, schema.features.id))
    .where(isAccessible(schema.features.packId, packIds))

  const subclassIds = [...new Set(
    rows.filter(r => r.ownerClassId == null && r.ownerSubclassId != null).map(r => r.ownerSubclassId!),
  )]
  const classIdBySubclass = new Map<number, number>()
  if (subclassIds.length) {
    const subs = await db
      .select({ id: schema.subclasses.id, classId: schema.subclasses.classId })
      .from(schema.subclasses)
      .where(inArray(schema.subclasses.id, subclassIds))
    for (const s of subs) classIdBySubclass.set(s.id, s.classId)
  }

  const orphanFeatureIds = [...new Set(
    rows.filter(r => r.ownerClassId == null && r.ownerSubclassId == null && r.ownerLineageId == null).map(r => r.featureId),
  )]
  const speciesIdByFeature = new Map<number, number>()
  const backgroundIdByFeature = new Map<number, number>()
  if (orphanFeatureIds.length) {
    const speciesLinks = await db
      .select({ featureId: schema.speciesFeatures.featureId, speciesId: schema.speciesFeatures.speciesId })
      .from(schema.speciesFeatures)
      .where(inArray(schema.speciesFeatures.featureId, orphanFeatureIds))
    for (const l of speciesLinks) speciesIdByFeature.set(l.featureId, l.speciesId)
    const backgroundLinks = await db
      .select({ featureId: schema.backgroundFeatures.featureId, backgroundId: schema.backgroundFeatures.backgroundId })
      .from(schema.backgroundFeatures)
      .where(inArray(schema.backgroundFeatures.featureId, orphanFeatureIds))
    for (const l of backgroundLinks) backgroundIdByFeature.set(l.featureId, l.backgroundId)
  }

  const publicClasses = rows.some(r => (r.optionSource as OptionSource).type === 'spells')
    ? await db
        .select({ id: schema.classes.id, name: schema.classes.name, ruleset: schema.classes.ruleset })
        .from(schema.classes)
        .where(isNull(schema.classes.packId))
    : []

  const progressions: CatalogProgression[] = []
  const plans: { progression: CatalogProgression, query: OptionQuery }[] = []
  for (const r of rows) {
    const ownerClassId = r.ownerClassId
      ?? (r.ownerSubclassId != null ? classIdBySubclass.get(r.ownerSubclassId) : undefined)
    const ownerLineageId = ownerClassId == null ? r.ownerLineageId ?? undefined : undefined
    const ownerFeatId = r.ownerFeatureType === 'feat' ? r.featureId : undefined
    if (ownerFeatId != null && opts.featIds !== 'all' && !opts.featIds?.includes(ownerFeatId)) continue
    const isOrphan = ownerClassId == null && ownerLineageId == null && ownerFeatId == null
    const ownerSpeciesId = isOrphan ? speciesIdByFeature.get(r.featureId) : undefined
    const ownerBackgroundId = isOrphan && ownerSpeciesId == null ? backgroundIdByFeature.get(r.featureId) : undefined
    // Porteur sans propriétaire : règle générale, due à tout personnage (remplacement d'une maîtrise en double).
    const global = isOrphan && ownerSpeciesId == null && ownerBackgroundId == null && r.ownerFeatureType === 'choice_carrier'
    if (ownerClassId == null && ownerLineageId == null && ownerSpeciesId == null && ownerBackgroundId == null && ownerFeatId == null && !global) continue
    if (ownerClassId != null && opts.classIds && !opts.classIds.includes(ownerClassId)) continue
    if (ownerSpeciesId != null && opts.speciesIds && !opts.speciesIds.includes(ownerSpeciesId)) continue
    if (ownerLineageId != null && opts.lineageIds && !opts.lineageIds.includes(ownerLineageId)) continue
    if (ownerBackgroundId != null && opts.backgroundIds && !opts.backgroundIds.includes(ownerBackgroundId)) continue

    const optionSource = r.optionSource as OptionSource
    const planned = planOptions(db, optionSource, { ownerClassId, ownerSpeciesId, ownerBackgroundId, ownerFeatId, ownerPackId: r.ownerPackId, ruleset: r.ownerRuleset, extended: opts.extended ?? false, packIds, publicClasses })
    const classGrant = ownerClassId != null ? CLASS_GRANT_BY_FEATURE_TYPE[r.ownerFeatureType] : undefined

    const progression: CatalogProgression = {
      progressionId: r.progressionId,
      ownerFeatureId: r.featureId,
      ...(ownerClassId != null ? { ownerClassId } : {}),
      ...(ownerSpeciesId != null ? { ownerSpeciesId } : {}),
      ...(ownerLineageId != null ? { ownerLineageId } : {}),
      ...(ownerBackgroundId != null ? { ownerBackgroundId } : {}),
      ...(ownerFeatId != null ? { ownerFeatId } : {}),
      ...(classGrant ? { classGrant } : {}),
      ...(global ? { global } : {}),
      ownerSubclassId: r.ownerSubclassId ?? undefined,
      ownerLevelRequired: r.ownerLevelRequired ?? 1,
      kind: r.kind,
      count: r.count as Formula,
      optionSource,
      replaceable: r.replaceable,
      ...(Array.isArray(planned) ? { options: planned } : {}),
    }
    progressions.push(progression)
    if (planned && !Array.isArray(planned)) plans.push({ progression, query: planned })
  }

  // One query for D1, which limits their number, however many choices there are.
  const statements = plans.flatMap(({ query }) => query.statements)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const results: any[][] = statements.length ? await (db as any).batch(statements) : []
  for (const { progression, query } of plans) {
    progression.options = query.toOptions(results.splice(0, query.statements.length))
  }

  return { progressions }
}

interface OptionOwner {
  ownerClassId?: number
  ownerSpeciesId?: number
  ownerBackgroundId?: number
  ownerFeatId?: number
  ownerPackId: number | null
  ruleset: Ruleset
  extended: boolean
  packIds: PackIds
  publicClasses: { id: number, name: string, ruleset: Ruleset }[]
}

// In a batch, Drizzle reads D1 rows by column name: a statement cannot select two columns with the same name.
interface OptionQuery {
  statements: unknown[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  toOptions: (results: any[][]) => ResolvedOption[]
}

// Les sources globales (feats / feature_group / spells) sont filtrées sur le `ruleset` de l'owner :
// un choix 2014 ne propose jamais une entité 5.5.
function planOptions(db: Db, source: OptionSource, owner: OptionOwner): ResolvedOption[] | OptionQuery | undefined {
  switch (source.type) {
    case 'feature_group': {
      // Restreint aussi à la classe propriétaire : les styles de combat sont dupliqués par classe (sous-ensembles différents).
      const conds = [eq(schema.features.tag, source.group), eq(schema.features.ruleset, owner.ruleset), isAccessible(schema.features.packId, owner.packIds)]
      if (!owner.extended) conds.push(eq(schema.features.source, CORE_SOURCE))
      if (source.group === 'class_option') {
        if (!source.key || (owner.ownerClassId == null && (owner.ownerFeatId == null || owner.ownerPackId == null))) return []
        conds.push(eq(schema.features.optionKey, source.key))
        // A feat offers the options of a class of its pack, which the character may not have.
        if (owner.ownerFeatId != null) conds.push(eq(schema.features.packId, owner.ownerPackId!))
      }
      if (source.group === 'class_option' && owner.ownerClassId != null) {
        const ownSubclasses = db
          .select({ id: schema.subclasses.id })
          .from(schema.subclasses)
          .where(eq(schema.subclasses.classId, owner.ownerClassId))
        conds.push(or(eq(schema.features.classId, owner.ownerClassId), inArray(schema.features.subclassId, ownSubclasses))!)
      } else if (source.group === 'origin_option') {
        if (owner.ownerBackgroundId == null || !source.key) return []
        conds.push(
          eq(schema.features.optionKey, source.key),
          inArray(schema.features.id, db
            .select({ id: schema.backgroundFeatures.featureId })
            .from(schema.backgroundFeatures)
            .where(eq(schema.backgroundFeatures.backgroundId, owner.ownerBackgroundId))),
        )
      } else if (owner.ownerClassId != null) {
        conds.push(or(eq(schema.features.classId, owner.ownerClassId), isNull(schema.features.classId))!)
      }
      const options = db
        .select({
          id: schema.features.id,
          subclassId: schema.features.subclassId,
          levelRequired: schema.features.levelRequired,
          prerequisites: schema.features.prerequisites,
        })
        .from(schema.features)
        .where(and(...conds))
      type Option = Awaited<typeof options>[number]
      return { statements: [options], toOptions: ([found]) => (found as Option[]).map(f => ({
        featureId: f.id,
        ...(source.group === 'class_option' && f.subclassId != null ? { requiredSubclassId: f.subclassId } : {}),
        ...(f.levelRequired != null ? { levelRequired: f.levelRequired } : {}),
        ...(f.prerequisites ? { prerequisites: f.prerequisites as FeaturePrerequisite } : {}),
      })) }
    }

    case 'subclasses': {
      if (owner.ownerClassId == null) return []
      const subs = db
        .select({ id: schema.subclasses.id })
        .from(schema.subclasses)
        .where(and(
          eq(schema.subclasses.classId, owner.ownerClassId),
          isAccessible(schema.subclasses.packId, owner.packIds),
          ...(owner.extended ? [] : [eq(schema.subclasses.source, CORE_SOURCE)]),
        ))
      return { statements: [subs], toOptions: ([found]) => found!.map(s => ({ subclassId: s.id })) }
    }

    case 'lineages': {
      if (owner.ownerSpeciesId == null) return []
      const lineages = db
        .select({ id: schema.speciesLineages.id })
        .from(schema.speciesLineages)
        .where(and(
          eq(schema.speciesLineages.speciesId, owner.ownerSpeciesId),
          isAccessible(schema.speciesLineages.packId, owner.packIds),
          ...(owner.extended ? [] : [eq(schema.speciesLineages.source, CORE_SOURCE)]),
        ))
      return { statements: [lineages], toOptions: ([found]) => found!.map(l => ({ lineageId: l.id })) }
    }

    case 'spells': {
      const className = classNameFromSlug(source.spellClass)
      if (!className) return []
      const cls = owner.publicClasses.find(c => c.name === className && c.ruleset === owner.ruleset)
      if (!cls) return []
      const conds = [
        eq(schema.spellClasses.classId, cls.id),
        eq(schema.spellClasses.ruleset, owner.ruleset),
        eq(schema.spells.ruleset, owner.ruleset),
        isAccessible(schema.spells.packId, owner.packIds),
      ]
      if (!owner.extended) conds.push(eq(schema.spells.source, CORE_SOURCE), eq(schema.spellClasses.source, CORE_SOURCE))
      if (source.cantripsOnly) conds.push(eq(schema.spells.level, 0))
      else if (source.maxLevel != null) conds.push(lte(schema.spells.level, source.maxLevel))
      const spells = db
        .select({ id: schema.spells.id })
        .from(schema.spellClasses)
        .innerJoin(schema.spells, eq(schema.spellClasses.spellId, schema.spells.id))
        .where(and(...conds))
      return { statements: [spells], toOptions: ([found]) => found!.map(s => ({ spellId: s.id })) }
    }

    case 'listed_spells': {
      const optionKeys = Object.keys(source.schoolsByOption)
      if (owner.ownerPackId == null) return []
      const keyedOptions = db
        .select({ id: schema.features.id, contentKey: schema.features.contentKey })
        .from(schema.features)
        .where(and(eq(schema.features.packId, owner.ownerPackId), inArray(schema.features.contentKey, optionKeys)))
      const spells = db
        .select({ id: schema.spells.id, school: schema.magicSchools.name })
        .from(schema.spells)
        .innerJoin(schema.magicSchools, eq(schema.magicSchools.id, schema.spells.schoolId))
        .where(and(
          eq(schema.spells.level, source.level),
          eq(schema.spells.ruleset, owner.ruleset),
          isAccessible(schema.spells.packId, owner.packIds),
          inArray(schema.spells.id, db.select({ id: schema.spellClasses.spellId }).from(schema.spellClasses)),
        ))
      return {
        statements: [keyedOptions, spells],
        toOptions: ([options, found]) => (found as Awaited<typeof spells>).flatMap(({ id, school }) => {
          const requiredFeatureIds = (options as Awaited<typeof keyedOptions>)
            .filter(({ contentKey }) => source.schoolsByOption[contentKey!]?.includes(school))
            .map(option => option.id)
          return requiredFeatureIds.length ? [{ spellId: id, requiredFeatureIds }] : []
        }),
      }
    }

    case 'feats': {
      const conds = [eq(schema.features.featureType, 'feat'), eq(schema.features.ruleset, owner.ruleset), isAccessible(schema.features.packId, owner.packIds)]
      if (!owner.extended) conds.push(eq(schema.features.source, CORE_SOURCE))
      if (source.category) conds.push(eq(schema.features.featCategory, source.category))
      const feats = db
        .select({ id: schema.features.id, prerequisites: schema.features.prerequisites })
        .from(schema.features)
        .where(and(...conds))
      return { statements: [feats], toOptions: ([found]) => (found as Awaited<typeof feats>).map(f => ({
        featureId: f.id,
        ...(f.prerequisites ? { prerequisites: f.prerequisites as FeaturePrerequisite } : {}),
      })) }
    }

    case 'enum':
      return source.values.map(value => ({ value }))

    case 'skills': {
      const keys = source.from === 'all' ? SKILL_KEYS : source.from
      return keys.map(value => ({ value }))
    }

    case 'languages':
      return (source.from ?? LANGUAGE_KEYS).map(value => ({ value }))

    case 'tools':
      return [...(source.from ?? ALL_TOOLS), ...(source.orLanguages ? LANGUAGE_KEYS : [])].map(value => ({ value }))

    case 'proficient_skills': // résolu live dans resolveChoices contre projection.proficientSkills
    case 'abilities':
    default:
      return undefined
  }
}
