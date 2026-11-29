import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { Db } from '~~/server/utils/db'
import { itemsData, type ItemSeed } from '../data/items'

const getKey = (item: { itemType: string, name: string }) => `${item.itemType}|${item.name}`

/** Items are matched by type and name, never by id: players' custom items take the next free ids, seed ones included. */
export async function seedItems(db: Db, data: ItemSeed[] = itemsData) {
  const existing = await db
    .select({
      id: schema.items.id,
      name: schema.items.name,
      itemType: schema.items.itemType,
      isCustom: schema.items.isCustom,
      packId: schema.items.packId,
      description: schema.items.description,
      source: schema.items.source,
      rarity: schema.items.rarity,
      requiresAttunement: schema.items.requiresAttunement,
      attunementNote: schema.items.attunementNote,
      weightG: schema.items.weightG,
      costCp: schema.items.costCp,
      lotSize: schema.items.lotSize,
    })
    .from(schema.items)
  const takenIds = new Set(existing.map(i => i.id))
  const publicByKey = new Map(existing.filter(i => !i.isCustom && i.packId === null).map(i => [getKey(i), i]))

  let inserted = 0
  let updated = 0

  for (const item of data) {
    // Le nom/type/properties ne sont PAS resynchronisés (les renommages passent par migration, cf. 0076) ;
    // la description et les champs d'objet magique le sont, pour corriger une base déjà peuplée.
    const content = {
      description: item.description ?? null,
      source: item.source ?? 'core',
      rarity: item.rarity ?? null,
      requiresAttunement: item.requiresAttunement ?? false,
      attunementNote: item.attunementNote ?? null,
      weightG: item.weightG ?? null,
      costCp: item.costCp ?? null,
      lotSize: item.lotSize ?? 1,
    }

    const current = publicByKey.get(getKey(item))
    if (current) {
      const hasChanged = (Object.keys(content) as (keyof typeof content)[]).some(column => current[column] !== content[column])
      if (hasChanged) {
        await db.update(schema.items).set(content).where(eq(schema.items.id, current.id))
        updated++
      }
      continue
    }

    const row = await db
      .insert(schema.items)
      .values({
        ...(takenIds.has(item.id) ? {} : { id: item.id }),
        name: item.name,
        itemType: item.itemType,
        properties: item.properties,
        isCustom: false,
        ...content,
      })
      .returning({ id: schema.items.id })
      .get()
    takenIds.add(row.id)
    inserted++
  }

  return { inserted, updated, skipped: data.length - inserted - updated }
}
