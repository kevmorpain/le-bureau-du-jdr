import { describe, it, expect } from 'vitest'
import { itemsData } from '../../server/db/seeds/data/items'
import { baseScores, inventoryEntry as entry, mountSheet as mount } from './fixtures/mountSheet'

// Les armes de lancer du catalogue (hachette, javeline, dague, marteau léger…) doivent offrir un lancer : le test part des objets seedés, pas de copies écrites à la main.

const throwable = itemsData.filter(i =>
  i.itemType === 'weapon'
  && (i.properties as { weapon_properties: string[] }).weapon_properties.includes('thrown')
  && !(i.properties as { weapon_category: string }).weapon_category.endsWith('ranged'),
)

describe('armes de lancer du catalogue — fiche', () => {
  it('le catalogue compte bien des armes de corps à corps à lancer, hachette et javeline comprises', () => {
    const names = throwable.map(i => i.name)
    expect(names).toEqual(expect.arrayContaining(['Hachette', 'Javeline', 'Dague']))
  })

  it('chacune offre un lancer avec une portée et un choix de distance', async () => {
    const s = await mount({
      scores: baseScores(14, 12, 10, 10),
      classes: [{ classId: 3, level: 3 }],
      worn: id => throwable.map((item, index) => entry(id, index + 1, item.name, 'weapon', item.properties as unknown as Record<string, unknown>)),
    })
    for (const item of throwable) {
      const stats = s.equippedWeaponStats.value.find(w => w.name === item.name)!
      expect(stats.thrown, item.name).not.toBeNull()
      expect(stats.rangeChoice, item.name).not.toBeNull()
      expect(stats.rangeText, item.name).toMatch(/ m \/ \d+ m$/)
    }
  })
})
