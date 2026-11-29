import { db, schema } from '~~/server/utils/db'
import { and, eq, isNull } from 'drizzle-orm'
import { CORE_SOURCE } from '~~/shared/rules/source'
import { spells } from './data/spells'
import { spellClassMappings, type SpellClassMapping } from './data/spell_class_mappings'
import { spellSubclassMappings } from './data/spell_subclass_mappings'
import { nameRulesetKey, rulesetOf } from './lib/rulesetOf'

export default async function seed() {
  const allClasses = await db.select({ id: schema.classes.id, name: schema.classes.name, ruleset: schema.classes.ruleset }).from(schema.classes).where(isNull(schema.classes.packId))
  const classIdByKey = new Map(allClasses.map(c => [nameRulesetKey(c), c.id]))

  const mappingsBySpellKey = new Map<string, SpellClassMapping[]>()
  for (const mapping of spellClassMappings) {
    const key = nameRulesetKey({ name: mapping.spellName, ruleset: mapping.ruleset })
    mappingsBySpellKey.set(key, [...mappingsBySpellKey.get(key) ?? [], mapping])
  }

  // Préchargement en 2 requêtes (sinon le seed explose la limite de requêtes D1). Dédup keyée par
  // (name, ruleset) : un sort 5.5 homonyme doit INSÉRER, jamais réécrire la ligne 2014.
  const existingSpells = await db.select().from(schema.spells).where(isNull(schema.spells.packId))
  const spellByKey = new Map(existingSpells.map(s => [nameRulesetKey(s), s]))

  // Résolues avant toute écriture : un sort lié à une table absente ne doit pas laisser un seed à moitié fait.
  const rollTableRows = await db.select({ id: schema.rollTables.id, key: schema.rollTables.key, ruleset: schema.rollTables.ruleset }).from(schema.rollTables).where(isNull(schema.rollTables.packId))
  const rollTableIdBySpell = new Map<string, number>()
  for (const spell of spells.filter(s => s.rollTable)) {
    const row = rollTableRows.find(r => r.key === spell.rollTable && r.ruleset === rulesetOf(spell))
    if (!row) throw new Error(`[spells seed] table ${spell.rollTable} introuvable pour « ${spell.name} » : lancer le seed rollTables d'abord`)
    rollTableIdBySpell.set(nameRulesetKey(spell), row.id)
  }
  const rollTableIdOf = (spell: (typeof spells)[number]): number | null => rollTableIdBySpell.get(nameRulesetKey(spell)) ?? null

  const existingLinks = await db
    .select({ spellId: schema.spellClasses.spellId, classId: schema.spellClasses.classId, source: schema.spellClasses.source })
    .from(schema.spellClasses)
  const sourceByLink = new Map(existingLinks.map(l => [`${l.spellId}:${l.classId}`, l.source]))

  let inserted = 0
  let updated = 0
  let skipped = 0
  let classLinksInserted = 0
  let classLinksUpdated = 0
  const spellIdByKey = new Map<string, number>()

  for (const spell of spells) {
    const existing = spellByKey.get(nameRulesetKey(spell))

    let spellId: number
    if (existing) {
      const next = {
        level: spell.level,
        schoolId: spell.schoolId,
        castingTime: spell.castingTime,
        range: spell.range,
        duration: spell.duration,
        durationUnit: spell.durationUnit ?? 'special',
        durationValue: spell.durationValue ?? null,
        components: spell.components ?? [],
        material: spell.material ?? null,
        rollTableId: rollTableIdOf(spell),
        materialCost: spell.materialCost ?? null,
        attackType: spell.attackType ?? null,
        areaOfEffect: spell.areaOfEffect ?? null,
        damages: spell.damages ?? null,
        heal: spell.heal ?? null,
        multiAttack: spell.multiAttack ?? null,
        dc: spell.dc ?? null,
        description: spell.description ?? null,
        ritual: spell.ritual ?? false,
        concentration: spell.concentration ?? false,
      }
      const changed
        = existing.level !== next.level
          || existing.schoolId !== next.schoolId
          || existing.castingTime !== next.castingTime
          || existing.range !== next.range
          || existing.duration !== next.duration
          || existing.durationUnit !== next.durationUnit
          || existing.durationValue !== next.durationValue
          || JSON.stringify(existing.components) !== JSON.stringify(next.components)
          || existing.material !== next.material
          || existing.rollTableId !== next.rollTableId
          || JSON.stringify(existing.materialCost) !== JSON.stringify(next.materialCost)
          || existing.attackType !== next.attackType
          || JSON.stringify(existing.areaOfEffect) !== JSON.stringify(next.areaOfEffect)
          || JSON.stringify(existing.damages) !== JSON.stringify(next.damages)
          || JSON.stringify(existing.heal) !== JSON.stringify(next.heal)
          || JSON.stringify(existing.multiAttack) !== JSON.stringify(next.multiAttack)
          || JSON.stringify(existing.dc) !== JSON.stringify(next.dc)
          || existing.description !== next.description
          || existing.ritual !== next.ritual
          || existing.concentration !== next.concentration

      if (changed) {
        await db
          .update(schema.spells)
          .set(next)
          .where(eq(schema.spells.id, existing.id))
        updated++
      } else {
        skipped++
      }
      spellId = existing.id
    } else {
      const { rollTable: _, ...columns } = spell
      spellId = await db.insert(schema.spells).values({ ...columns, rollTableId: rollTableIdOf(spell) }).returning().get().then(r => (inserted++, r.id))
    }

    spellIdByKey.set(nameRulesetKey(spell), spellId)
    const ruleset = rulesetOf(spell)
    const links = (mappingsBySpellKey.get(nameRulesetKey(spell)) ?? [])
      .flatMap(({ classNames, source = CORE_SOURCE }) => classNames.map(className => ({ className, source })))
    for (const { className, source } of links) {
      const classId = classIdByKey.get(nameRulesetKey({ name: className, ruleset }))
      if (!classId) {
        console.warn(`[spells seed] Classe "${className}" (${ruleset}) introuvable pour le sort "${spell.name}"`)
        continue
      }
      const key = `${spellId}:${classId}`
      const existingSource = sourceByLink.get(key)
      if (existingSource === source) continue
      if (existingSource) {
        await db
          .update(schema.spellClasses)
          .set({ source })
          .where(and(eq(schema.spellClasses.spellId, spellId), eq(schema.spellClasses.classId, classId)))
        classLinksUpdated++
      } else {
        await db.insert(schema.spellClasses).values({ spellId, classId, ruleset, source }).onConflictDoNothing()
        classLinksInserted++
      }
      sourceByLink.set(key, source)
    }
  }

  const subclassLinksInserted = await linkSpellsToSubclasses(spellIdByKey, classIdByKey)
  return { inserted, updated, skipped, classLinksInserted, classLinksUpdated, subclassLinksInserted }
}

async function linkSpellsToSubclasses(spellIdByKey: Map<string, number>, classIdByKey: Map<string, number>): Promise<number> {
  const subclassKey = (classId: number | undefined, name: string) => `${classId}:${name}`
  const subclasses = await db
    .select({ id: schema.subclasses.id, name: schema.subclasses.name, classId: schema.subclasses.classId })
    .from(schema.subclasses)
    .where(isNull(schema.subclasses.packId))
  const subclassIdByKey = new Map(subclasses.map(s => [subclassKey(s.classId, s.name), s.id]))
  const existingLinks = await db.select().from(schema.spellSubclasses)
  const links = new Set(existingLinks.map(l => `${l.spellId}:${l.subclassId}`))

  let inserted = 0
  for (const { className, subclassName, spellNames, ...mapping } of spellSubclassMappings) {
    const ruleset = rulesetOf(mapping)
    const subclassId = subclassIdByKey.get(subclassKey(classIdByKey.get(nameRulesetKey({ name: className, ruleset })), subclassName))
    if (!subclassId) {
      console.warn(`[spells seed] Subclass "${subclassName}" (${className}, ${ruleset}) not found`)
      continue
    }
    for (const name of spellNames) {
      const spellId = spellIdByKey.get(nameRulesetKey({ name, ruleset }))
      if (!spellId) throw new Error(`[spells seed] Spell "${name}" (${ruleset}) of "${subclassName}" is not in the seed`)
      if (links.has(`${spellId}:${subclassId}`)) continue
      await db.insert(schema.spellSubclasses).values({ spellId, subclassId }).onConflictDoNothing()
      inserted++
    }
  }
  return inserted
}
