import { and, asc, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import type { Ruleset } from '~~/shared/rules/ruleset'

export interface SpellGrant {
  spellName: string
  /** Pack of the content that grants the spell, `null` for public content. */
  packId: number | null
}

/**
 * Content names the spells it grants, and a private spell may share its name with a public one: only its own pack can
 * grant it, and it then wins over the public one.
 */
export function findGrantedSpell<T extends { name: string, ruleset: Ruleset, packId: number | null }>(
  spells: readonly T[],
  grant: SpellGrant,
  ruleset: Ruleset,
): T | undefined {
  const homonyms = spells.filter(s => s.name === grant.spellName && s.ruleset === ruleset)
  return homonyms.find(s => s.packId === grant.packId) ?? homonyms.find(s => s.packId === null)
}

export async function loadGrantedSpellIds(db: Db, grants: readonly SpellGrant[], ruleset: Ruleset): Promise<number[]> {
  if (!grants.length) return []
  const spells = await db
    .select({ id: schema.spells.id, name: schema.spells.name, ruleset: schema.spells.ruleset, packId: schema.spells.packId })
    .from(schema.spells)
    .where(and(inArray(schema.spells.name, [...new Set(grants.map(g => g.spellName))]), eq(schema.spells.ruleset, ruleset)))
    .orderBy(asc(schema.spells.id))
  return [...new Set(grants.flatMap(grant => findGrantedSpell(spells, grant, ruleset)?.id ?? []))]
}
