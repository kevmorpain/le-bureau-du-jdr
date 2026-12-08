import { and, eq, sql, type SQL } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as schema from '~~/server/db/schema'
import type { Effect } from '~~/server/db/schema/effects'
import type { FeatureMeta } from '~~/server/db/schema/features'
import { PACK_RULESET, SECTION_TABLES, type ContentRow, type EffectLink, type PackState, type PublicContent } from '~~/server/utils/contentPackState'
import { isAnyUsed, type RemovableKind } from '~~/server/utils/contentPackUsage'
import type { Db } from '~~/server/utils/db'
import {
  CONTENT_SECTIONS, getSpellDuration, getSubclassRulesError, SECTION_BY_OWNER,
  type ContentPackInput, type ContentRef, type ContentSection, type PackContent, type PackIssue,
} from '~~/shared/content-packs/pack'
import { CORE_SOURCE } from '~~/shared/rules/source'
import { groupOptions, type EquipmentGroup } from '~~/shared/rules/startingEquipment'

/** A row of the pack, which may not exist yet, or a public one. */
type Target = { section: ContentSection, key: string } | { id: number, publicName: string }

interface DesiredRow {
  key: string
  columns: Record<string, unknown>
  /** Cannot change: the sheets rely on it. */
  fixedColumns: Record<string, unknown>
  parents: Record<string, Target | null>
  /** Rows of the pack it points to, which may change. */
  links: Record<string, Target | null>
}

interface DesiredChoice { featureKey: string, kind: string, values: Record<string, unknown> }
interface DesiredEffect { ownerKey: string, effect: Effect }
interface DesiredLink { spell: Target, target: Target }

interface Desired {
  rows: Record<ContentSection, DesiredRow[]>
  featureParents: { table: 'speciesFeatures' | 'backgroundFeatures', ownerKey: string, featureKey: string }[]
  choices: DesiredChoice[]
  featureEffects: DesiredEffect[]
  itemEffects: DesiredEffect[]
  spellClasses: DesiredLink[]
  spellSubclasses: DesiredLink[]
  spellBackgrounds: DesiredLink[]
}

interface Changes<T = string> { added: string[], changed: T[], removed: string[] }

export interface PackChanges {
  isNewPack: boolean
  isPackRenamed: boolean
  sections: Record<ContentSection, Changes<{ key: string, fields: string[] }>>
  choices: Changes
  effects: Omit<Changes, 'changed'>
  spellLinks: Omit<Changes, 'changed'>
}

export interface PackPlan {
  changes: PackChanges
  removedIds: { kind: RemovableKind, ids: number[], labels: Map<number, string> }[]
  hasChanges: boolean
  getStatements: (db: Db) => BatchItem<'sqlite'>[]
}

/** Same text for the same value, whatever the order of its keys. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value ?? null, (_, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part)
}

const labelOf = (target: Target): string => 'key' in target ? target.key : target.publicName

function createNameIndex<T extends { name: string }>(rows: readonly T[]) {
  const byName = new Map<string, T[]>()
  for (const row of rows) byName.set(row.name, [...byName.get(row.name) ?? [], row])
  return byName
}

/** Resolves every reference. Nothing is written when one of them is missing. */
export function resolveContent(content: PackContent, publicContent: PublicContent): { desired: Desired } | { issues: PackIssue[] } {
  const issues: PackIssue[] = []
  const addIssue = (path: PackIssue['path'], message: string) => issues.push({ path: ['content', ...path], message })
  const index = {
    schools: createNameIndex(publicContent.schools),
    classes: createNameIndex(publicContent.classes),
    species: createNameIndex(publicContent.species),
    spells: createNameIndex(publicContent.spells),
  }

  const findPublic = <K extends keyof typeof index>(kind: K, name: string, path: PackIssue['path']): PublicContent[K][number] | null => {
    const found = index[kind].get(name) ?? []
    if (found.length !== 1) addIssue(path, found.length ? 'Several public elements have this name' : 'No public element has this name')
    return found.length === 1 ? found[0] as PublicContent[K][number] : null
  }
  const findTarget = (kind: 'classes' | 'species', ref: ContentRef, path: PackIssue['path']): Target | null => {
    if (ref.key !== undefined) return { section: kind, key: ref.key }
    const found = findPublic(kind, ref.publicName!, [...path, 'publicName'])
    return found && { id: found.id, publicName: found.name }
  }

  // A name the app looks up: in the pack first, then among the public ones (`findGrantedSpell`).
  const ownSpellNames = new Set(content.spells.map(spell => spell.name))
  const checkSpellName = (name: string | undefined, path: PackIssue['path']) => {
    if (name !== undefined && !ownSpellNames.has(name)) findPublic('spells', name, path)
  }
  const checkEffects = (effects: readonly Effect[] | undefined, path: PackIssue['path']) => effects?.forEach((effect, i) => {
    if (effect.type === 'spell_grant' || effect.type === 'always_prepared_spell') {
      checkSpellName(effect.value.spellName, [...path, i, 'value', 'spellName'])
    } else if (effect.type === 'store_item_bonus' && effect.value.kind === 'no_material') {
      checkSpellName(effect.value.spellName, [...path, i, 'value', 'spellName'])
    }
  })
  const publicSpellLinks = (names: readonly string[], target: Target, path: PackIssue['path']): DesiredLink[] => names.flatMap((name, i) => {
    const spell = findPublic('spells', name, [...path, i])
    return spell ? [{ spell: { id: spell.id, publicName: spell.name }, target }] : []
  })

  const shared = { source: CORE_SOURCE }
  const versioned = { ...shared, ruleset: PACK_RULESET }
  const desired: Desired = {
    rows: Object.fromEntries(CONTENT_SECTIONS.map(section => [section, []])) as unknown as Desired['rows'],
    featureParents: [], choices: [], featureEffects: [], itemEffects: [], spellClasses: [], spellSubclasses: [], spellBackgrounds: [],
  }
  const addRow = (section: ContentSection, row: Pick<DesiredRow, 'key' | 'columns'> & Partial<DesiredRow>) =>
    desired.rows[section].push({ fixedColumns: {}, parents: {}, links: {}, ...row })

  const checkEquipment = (groups: readonly EquipmentGroup[], path: PackIssue['path']) => groups.forEach((group, i) =>
    groupOptions(group).forEach(({ refs }, j) => refs.forEach((ref, k) => {
      if (!('item' in ref)) return
      const isKnown = [...content.items, ...publicContent.items]
        .some(item => item.name === ref.item && (ref.itemType === undefined || item.itemType === ref.itemType))
      if (!isKnown) addIssue([...path, i, ...('options' in group ? ['options', j, 'refs'] : ['fixed']), k, 'item'], 'No item has this name')
    })))

  content.classes.forEach(({ key, publicSpells, ...columns }, i) => {
    checkEquipment(columns.startingEquipment, ['classes', i, 'startingEquipment'])
    addRow('classes', { key, columns: { ...versioned, ...columns } })
    desired.spellClasses.push(...publicSpellLinks(publicSpells, { section: 'classes', key }, ['classes', i, 'publicSpells']))
  })

  content.subclasses.forEach((sub, i) => {
    const { key, class: classRef, publicSpells, ...columns } = sub
    const parent = findTarget('classes', classRef, ['subclasses', i, 'class'])
    addRow('subclasses', { key, columns: { ...shared, ...columns }, parents: { classId: parent } })
    desired.spellSubclasses.push(...publicSpellLinks(publicSpells, { section: 'subclasses', key }, ['subclasses', i, 'publicSpells']))

    const publicClass = parent && 'id' in parent ? publicContent.classes.find(cls => cls.id === parent.id) : undefined
    const rulesError = publicClass && getSubclassRulesError(sub, publicClass)
    if (rulesError) addIssue(['subclasses', i, 'spellRules'], rulesError)

    const casting = sub.spellRules?.casting
    const castingPath = ['subclasses', i, 'spellRules', 'casting']
    if (casting && !content.classes.some(cls => cls.name === casting.listClassName)) {
      findPublic('classes', casting.listClassName, [...castingPath, 'listClassName'])
    }
    casting?.schools.forEach((school, j) => findPublic('schools', school, [...castingPath, 'schools', j]))
  })

  content.species.forEach(({ key, ...columns }) => addRow('species', { key, columns: { ...versioned, ...columns } }))

  content.lineages.forEach(({ key, species, ...columns }, i) => addRow('lineages', {
    key, columns: { ...shared, ...columns }, parents: { speciesId: findTarget('species', species, ['lineages', i, 'species']) },
  }))

  content.backgrounds.forEach(({ key, publicSpells, ...columns }, i) => {
    checkEquipment(columns.startingEquipment, ['backgrounds', i, 'startingEquipment'])
    addRow('backgrounds', { key, columns: { ...versioned, ...columns, characterSheetId: null } })
    desired.spellBackgrounds.push(...publicSpellLinks(publicSpells, { section: 'backgrounds', key }, ['backgrounds', i, 'publicSpells']))
  })

  content.rollTables.forEach(({ key, ...columns }) =>
    addRow('rollTables', { key, columns: { ...columns, key, ruleset: PACK_RULESET } }))

  content.features.forEach((feature, i) => {
    const { key, featureType, owner, effects, choices, rollTable, ...columns } = feature
    const ownerTarget: Target | null = owner && { section: SECTION_BY_OWNER[owner.type], key: owner.key }
    addRow('features', {
      key,
      columns: { ...versioned, ...columns, featCategory: null },
      links: { rollTableId: rollTable === null ? null : { section: 'rollTables', key: rollTable } },
      fixedColumns: { featureType },
      parents: {
        classId: owner?.type === 'class' ? ownerTarget : null,
        subclassId: owner?.type === 'subclass' ? ownerTarget : null,
        lineageId: owner?.type === 'lineage' ? ownerTarget : null,
      },
    })
    if (owner?.type === 'species') desired.featureParents.push({ table: 'speciesFeatures', ownerKey: owner.key, featureKey: key })
    if (owner?.type === 'background') desired.featureParents.push({ table: 'backgroundFeatures', ownerKey: owner.key, featureKey: key })
    choices.forEach(({ optionSource }, j) => {
      if (optionSource.type !== 'listed_spells') return
      for (const [option, schools] of Object.entries(optionSource.schoolsByOption)) {
        schools.forEach((school, k) =>
          findPublic('schools', school, ['features', i, 'choices', j, 'optionSource', 'schoolsByOption', option, k]))
      }
    })
    desired.choices.push(...choices.map(({ kind, ...values }) => ({ featureKey: key, kind, values })))
    desired.featureEffects.push(...effects.map(effect => ({ ownerKey: key, effect })))

    checkEffects(effects, ['features', i, 'effects'])
    checkEffects(feature.meta?.whileActive, ['features', i, 'meta', 'whileActive'])
    checkSpellName(feature.prerequisites?.requiredSpellName, ['features', i, 'prerequisites', 'requiredSpellName'])
    const invocation = feature.prerequisites?.requiredInvocationName
    const isKnownInvocation = [...content.features.filter(f => f.featureType === 'eldritch_invocation'), ...publicContent.invocations]
      .some(f => f.name === invocation)
    if (invocation !== undefined && !isKnownInvocation) {
      addIssue(['features', i, 'prerequisites', 'requiredInvocationName'], 'No invocation has this name')
    }
  })

  content.spells.forEach((spell, i) => {
    const { key, school, classes, subclasses, backgrounds, durationText: _, ...columns } = spell
    addRow('spells', {
      key,
      columns: {
        ...versioned, ...columns,
        duration: getSpellDuration(spell),
        schoolId: findPublic('schools', school, ['spells', i, 'school'])?.id ?? null,
        rollTableId: null,
        deletedAt: null,
      },
    })
    const self: Target = { section: 'spells', key }
    classes.forEach((ref, j) => {
      const target = findTarget('classes', ref, ['spells', i, 'classes', j])
      if (target) desired.spellClasses.push({ spell: self, target })
    })
    desired.spellSubclasses.push(...subclasses.map(ref => ({ spell: self, target: { section: 'subclasses' as const, key: ref.key } })))
    desired.spellBackgrounds.push(...backgrounds.map(ref => ({ spell: self, target: { section: 'backgrounds' as const, key: ref.key } })))
  })

  content.items.forEach(({ key, effects, ...columns }, i) => {
    addRow('items', { key, columns: { ...shared, ...columns, masteryProperty: null, isCustom: false, deletedAt: null } })
    desired.itemEffects.push(...effects.map(effect => ({ ownerKey: key, effect })))
    checkEffects(effects, ['items', i, 'effects'])
  })

  return issues.length ? { issues } : { desired }
}

const SPELL_LINKS = {
  classes: { table: schema.spellClasses, column: schema.spellClasses.classId, field: 'classId' },
  subclasses: { table: schema.spellSubclasses, column: schema.spellSubclasses.subclassId, field: 'subclassId' },
  backgrounds: { table: schema.spellBackgrounds, column: schema.spellBackgrounds.backgroundId, field: 'backgroundId' },
} as const

const PARENT_FIELDS: Partial<Record<ContentSection, string>> = { subclasses: 'class', lineages: 'species', features: 'owner' }

/** Compares the pack with the database. `issues`: a change the sheets could not follow. */
export function planContentPack(
  { pack, content }: ContentPackInput,
  desired: Desired,
  state: PackState,
  publicContent: PublicContent,
): { plan: PackPlan } | { issues: PackIssue[] } {
  const issues: PackIssue[] = []
  const rowsByKey = Object.fromEntries(CONTENT_SECTIONS.map(section =>
    [section, new Map(state.rows[section].map(row => [row.contentKey, row]))])) as Record<ContentSection, Map<string | null, ContentRow>>
  const keyById = Object.fromEntries(CONTENT_SECTIONS.map(section =>
    [section, new Map(state.rows[section].map(row => [row.id, row.contentKey]))])) as Record<ContentSection, Map<number, string | null>>

  for (const section of CONTENT_SECTIONS) {
    if (state.rows[section].some(row => row.contentKey === null)) {
      issues.push({ path: ['content', section], message: 'The database holds rows of this pack without a key: the loader did not write them' })
    }
  }

  const changes: PackChanges = {
    isNewPack: !state.pack,
    isPackRenamed: !!state.pack && state.pack.name !== pack.name,
    sections: Object.fromEntries(CONTENT_SECTIONS.map(section => [section, { added: [], changed: [], removed: [] }])) as unknown as PackChanges['sections'],
    choices: { added: [], changed: [], removed: [] },
    effects: { added: [], removed: [] },
    spellLinks: { added: [], removed: [] },
  }

  const packId: SQL = state.pack ? sql`${state.pack.id}` : sql`(SELECT id FROM content_packs WHERE key = ${pack.key})`
  // Read inside the batch, where the rows it has just inserted are visible.
  const idOf = (target: Target): SQL | number => {
    if ('id' in target) return target.id
    const table = sql.raw(getTableConfig(SECTION_TABLES[target.section] as SQLiteTable).name)
    return sql`(SELECT id FROM ${table} WHERE pack_id = ${packId} AND content_key = ${target.key})`
  }
  const existingIdOf = (target: Target): number | undefined =>
    'id' in target ? target.id : rowsByKey[target.section].get(target.key)?.id

  type Write = (db: Db) => BatchItem<'sqlite'>
  const deletions: Write[] = []
  const rowWrites: Write[] = []
  const linkWrites: Write[] = []
  const now = new Date().toISOString()

  const removedIds: PackPlan['removedIds'] = []
  const isKept = (section: ContentSection, id: number): boolean => {
    const key = keyById[section].get(id)
    return key === undefined || desired.rows[section].some(row => row.key === key)
  }

  for (const section of CONTENT_SECTIONS) {
    const table = SECTION_TABLES[section] as SQLiteTable & typeof schema.features
    const hasUpdatedAt = 'updatedAt' in table
    desired.rows[section].forEach((row, i) => {
      const existing = rowsByKey[section].get(row.key)
      const values: Record<string, unknown> = { ...row.columns, ...row.fixedColumns }
      if (!existing) {
        changes.sections[section].added.push(row.key)
        for (const [column, target] of Object.entries({ ...row.parents, ...row.links })) values[column] = target && idOf(target)
        rowWrites.push(db => db.insert(table).values({ ...values, packId, contentKey: row.key } as never))
        return
      }

      for (const [column, value] of Object.entries(row.fixedColumns)) {
        if (existing[column] !== value) issues.push({ path: ['content', section, i, column], message: 'Cannot change: use another key' })
      }
      for (const [column, target] of Object.entries(row.parents)) {
        if ((existing[column] ?? null) !== (target ? existingIdOf(target) : null)) {
          issues.push({ path: ['content', section, i, PARENT_FIELDS[section] ?? column], message: 'Cannot change: use another key' })
        }
      }
      const fields = Object.keys(row.columns).filter(column => canonicalJson(existing[column]) !== canonicalJson(row.columns[column]))
      const movedLinks = Object.entries(row.links)
        .filter(([column, target]) => (existing[column] ?? null) !== (target ? existingIdOf(target) : null))
      if (!fields.length && !movedLinks.length) return
      changes.sections[section].changed.push({ key: row.key, fields: [...fields, ...movedLinks.map(([column]) => column)] })
      const changed = Object.fromEntries([
        ...fields.map(column => [column, row.columns[column]]),
        ...movedLinks.map(([column, target]) => [column, target && idOf(target)]),
      ])
      rowWrites.push(db => db
        .update(table)
        .set({ ...changed, ...(hasUpdatedAt ? { updatedAt: now } : {}) } as never)
        .where(and(eq(table.id, existing.id), eq(table.packId, state.pack!.id))))
    })

    const removed = state.rows[section].filter(row => row.contentKey !== null && !isKept(section, row.id))
    changes.sections[section].removed = removed.map(row => row.contentKey!)
    if (removed.length) {
      const ids = removed.map(row => row.id)
      removedIds.push({ kind: section, ids, labels: new Map(removed.map(row => [row.id, row.contentKey!])) })
      // Children first.
      deletions.unshift(db => db
        .delete(table)
        .where(and(eq(table.packId, state.pack!.id), sql`${table.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`)))
    }
  }

  planFeatureParents()
  planChoices()
  planStoreItems()
  planEffects('features', desired.featureEffects, state.featureEffects)
  planEffects('items', desired.itemEffects, state.itemEffects)
  planSpellLinks('classes', desired.spellClasses, state.spellClasses)
  planSpellLinks('subclasses', desired.spellSubclasses, state.spellSubclasses)
  planSpellLinks('backgrounds', desired.spellBackgrounds, state.spellBackgrounds)

  // Species traits and background features are linked by a join table: their owner is compared here.
  function planFeatureParents() {
    for (const [tableName, section, column] of [
      ['speciesFeatures', 'species', 'speciesId'], ['backgroundFeatures', 'backgrounds', 'backgroundId'],
    ] as const) {
      content.features.forEach((feature, i) => {
        const existing = rowsByKey.features.get(feature.key)
        const parent = desired.featureParents.find(link => link.table === tableName && link.featureKey === feature.key)
        if (!existing) {
          if (!parent) return
          const values = { [column]: idOf({ section, key: parent.ownerKey }), featureId: idOf({ section: 'features', key: feature.key }) }
          linkWrites.push(db => db.insert(schema[tableName]).values(values as never))
          return
        }
        const owners = state[tableName].filter(link => link.featureId === existing.id).map(link => link.ownerId)
        const expected = parent ? [rowsByKey[section].get(parent.ownerKey)?.id] : []
        if (canonicalJson(owners) !== canonicalJson(expected)) {
          issues.push({ path: ['content', 'features', i, 'owner'], message: 'Cannot change: use another key' })
        }
      })
    }
  }

  function planChoices() {
    const { progression } = schema
    const matched = new Set<number>()
    for (const { featureKey, kind, values } of desired.choices) {
      const label = `${featureKey}/${kind}`
      const featureId = rowsByKey.features.get(featureKey)?.id
      const existing = featureId === undefined ? undefined : state.choices.find(choice => choice.featureId === featureId && choice.kind === kind)
      if (!existing) {
        changes.choices.added.push(label)
        linkWrites.push(db => db.insert(progression).values({ ...values, kind, featureId: idOf({ section: 'features', key: featureKey }) } as never))
        continue
      }
      matched.add(existing.id)
      const isSame = Object.entries(values).every(([column, value]) =>
        canonicalJson(existing[column as keyof typeof existing]) === canonicalJson(value))
      if (isSame) continue
      changes.choices.changed.push(label)
      linkWrites.push(db => db.update(progression).set({ ...values, updatedAt: now }).where(eq(progression.id, existing.id)))
    }

    // Those of a removed feature go with it, and its own check covers them.
    const removed = state.choices.filter(choice => !matched.has(choice.id) && isKept('features', choice.featureId))
    if (!removed.length) return
    const ids = removed.map(choice => choice.id)
    const labels = new Map(removed.map(choice => [choice.id, `${keyById.features.get(choice.featureId)}/${choice.kind}`]))
    changes.choices.removed = [...labels.values()]
    removedIds.push({ kind: 'choices', ids, labels })
    deletions.unshift(db => db.delete(progression).where(sql`${progression.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`))
  }

  // An object in use would become an ordinary one, and its points would be lost.
  function planStoreItems() {
    const labels = new Map<number, string>()
    for (const row of state.rows.features) {
      const wanted = content.features.find(feature => feature.key === row.contentKey)
      // A removed feature or item has its own check.
      if (!wanted) continue
      const stored = (row.meta as FeatureMeta | null)?.pointStore?.items ?? []
      for (const key of stored.filter(itemKey => !wanted.meta?.pointStore?.items?.includes(itemKey))) {
        const item = rowsByKey.items.get(key)
        if (item && isKept('items', item.id)) labels.set(item.id, `${row.contentKey}/${key}`)
      }
    }
    if (labels.size) removedIds.push({ kind: 'storeItems', ids: [...labels.keys()], labels })
  }

  // An `effects` row is shared by everything that has the same effect, public content included: only the links change.
  function planEffects(section: 'features' | 'items', wanted: DesiredEffect[], current: EffectLink[]) {
    const table = section === 'features' ? schema.featureEffects : schema.itemEffects
    const ownerColumn = section === 'features' ? schema.featureEffects.featureId : schema.itemEffects.itemId
    const identify = (key: string, type: string, value: unknown) => `${key}|${type}|${canonicalJson(value)}`
    const wantedIds = new Set(wanted.map(({ ownerKey, effect }) => identify(ownerKey, effect.type, effect.value)))
    const kept = new Set<string>()
    for (const link of current) {
      if (!isKept(section, link.ownerId)) continue
      const key = keyById[section].get(link.ownerId)!
      const id = identify(key, link.type, link.value)
      if (wantedIds.has(id) && !kept.has(id)) {
        kept.add(id)
        continue
      }
      changes.effects.removed.push(`${key}: ${link.type}`)
      deletions.push(db => db.delete(table).where(and(eq(ownerColumn, link.ownerId), eq(table.effectId, link.effectId))))
    }
    for (const { ownerKey, effect } of wanted) {
      if (kept.has(identify(ownerKey, effect.type, effect.value))) continue
      changes.effects.added.push(`${ownerKey}: ${effect.type}`)
      const value = JSON.stringify(effect.value)
      linkWrites.push(
        // Not `db.run()`: Drizzle cannot batch it on D1 when it has parameters. Columns in the order of the table.
        db => db.insert(schema.effects).select(sql`SELECT NULL, ${effect.type}, ${value}
          WHERE NOT EXISTS (SELECT 1 FROM effects WHERE type = ${effect.type} AND value = ${value})`),
        db => db.insert(table).values({
          [section === 'features' ? 'featureId' : 'itemId']: idOf({ section, key: ownerKey }),
          effectId: sql`(SELECT MIN(id) FROM effects WHERE type = ${effect.type} AND value = ${value})`,
        } as never),
      )
    }
  }

  function planSpellLinks(section: keyof typeof SPELL_LINKS, wanted: DesiredLink[], current: PackState['spellClasses']) {
    const { table, column, field } = SPELL_LINKS[section]
    const toTarget = (targetSection: 'spells' | keyof typeof SPELL_LINKS, id: number): Target => {
      const key = keyById[targetSection].get(id)
      if (key != null) return { section: targetSection, key }
      const publicRows: readonly { id: number, name: string }[] = targetSection === 'subclasses' || targetSection === 'backgrounds' ? [] : publicContent[targetSection]
      return { id, publicName: publicRows.find(row => row.id === id)?.name ?? `#${id}` }
    }
    const identify = (target: Target) => 'id' in target ? `id:${target.id}` : `key:${target.key}`
    const toId = (link: DesiredLink) => `${identify(link.spell)}|${identify(link.target)}`
    const toLabel = (link: DesiredLink) => `${labelOf(link.spell)} → ${labelOf(link.target)}`

    const wantedIds = new Set(wanted.map(toId))
    const currentIds = new Set<string>()
    for (const { spellId, targetId } of current) {
      const link = { spell: toTarget('spells', spellId), target: toTarget(section, targetId) }
      currentIds.add(toId(link))
      if (wantedIds.has(toId(link)) || !isKept('spells', spellId) || !isKept(section, targetId)) continue
      changes.spellLinks.removed.push(toLabel(link))
      deletions.push(db => db.delete(table).where(and(eq(table.spellId, spellId), eq(column, targetId))))
    }
    for (const link of wanted) {
      if (currentIds.has(toId(link))) continue
      changes.spellLinks.added.push(toLabel(link))
      const ends = { spellId: idOf(link.spell), [field]: idOf(link.target) }
      const values = section === 'classes' ? { ...ends, ruleset: PACK_RULESET, source: CORE_SOURCE } : ends
      linkWrites.push(db => db.insert(table).values(values as never))
    }
  }

  if (issues.length) return { issues }

  // First statement of the batch. A revision that moved, or a sheet that now uses a removed row, gives NULL: the NOT NULL
  // constraint then cancels the whole batch.
  const savePack: Write = (db) => {
    if (!state.pack) return db.insert(schema.contentPacks).values({ key: pack.key, name: pack.name, revision: 1 })
    const conditions = [
      sql`revision = ${state.pack.revision}`,
      ...removedIds.map(({ kind, ids }) => sql`NOT ${isAnyUsed(kind, ids)}`),
    ]
    return db
      .update(schema.contentPacks)
      .set({ name: pack.name, revision: sql`CASE WHEN ${sql.join(conditions, sql` AND `)} THEN revision + 1 END`, updatedAt: now })
      .where(eq(schema.contentPacks.id, state.pack.id))
  }

  const writes = [...rowWrites, ...linkWrites, ...deletions]
  return {
    plan: {
      changes,
      removedIds,
      hasChanges: changes.isNewPack || changes.isPackRenamed || writes.length > 0,
      getStatements: db => [savePack, ...writes].map(write => write(db)),
    },
  }
}
