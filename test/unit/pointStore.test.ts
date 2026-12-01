import { describe, expect, it } from 'vitest'
import type { Effect, StoreItemBonus } from '../../server/db/schema/effects'
import { getPointStoreState, getStoreItemBonuses, getStoreItemStatus, getStoreSpellBonus } from '../../shared/rules/pointStore'

const STORE = 7
const PACK = 3

const createStore = (over: object = {}) => ({
  id: STORE, packId: PACK, currentUses: 2, meta: { pointStore: { resource: 'spell_points' as const, items: ['first', 'second'] } }, ...over,
})
const createEntry = (over: object = {}) => ({ equipped: true, storeFeatureId: STORE as number | null, item: { packId: PACK as number | null, contentKey: 'first' }, ...over })

describe('getPointStoreState', () => {
  it('sans objets à créer, la réserve sert toujours', () => {
    const store = createStore({ meta: { pointStore: { resource: 'spell_points' } } })
    expect(getPointStoreState(store, [])).toEqual({ needsItem: false, entry: null, held: 2, canTransfer: true })
  })

  it('jamais créé ou retiré : plus rien, même si un nombre reste enregistré', () => {
    expect(getPointStoreState(createStore(), [])).toEqual({ needsItem: true, entry: null, held: 0, canTransfer: false })
  })

  it('équipé : points et transferts ; non équipé : points seulement', () => {
    const entry = createEntry()
    expect(getPointStoreState(createStore(), [entry])).toEqual({ needsItem: true, entry, held: 2, canTransfer: true })
    const stowed = createEntry({ equipped: false })
    expect(getPointStoreState(createStore(), [stowed])).toEqual({ needsItem: true, entry: stowed, held: 2, canTransfer: false })
  })

  it('après un remplacement, seul le nouvel objet compte', () => {
    const replaced = createEntry({ storeFeatureId: null, equipped: false })
    const current = createEntry({ item: { packId: PACK, contentKey: 'second' } })
    expect(getPointStoreState(createStore(), [replaced, current]).entry).toBe(current)
  })

  it('un objet ajouté à la main, ou lié à une autre capacité, ne sert pas', () => {
    const entries = [createEntry({ storeFeatureId: null }), createEntry({ storeFeatureId: STORE + 1 })]
    expect(getPointStoreState(createStore(), entries)).toMatchObject({ entry: null, held: 0, canTransfer: false })
  })
})

describe('bonus de l\'objet', () => {
  const BONUSES: StoreItemBonus[] = [
    { kind: 'healing' }, { kind: 'damage', sides: 6, damageType: 'fire' }, { kind: 'summon_armor_class' }, { kind: 'no_material', spellName: 'Sort factice' },
  ]
  const effects: Effect[] = BONUSES.map(value => ({ type: 'store_item_bonus', value }))
  const getBonuses = (held: number, over: object = {}, values: Effect[] = effects) => getStoreItemBonuses(getPointStoreState(
    createStore({ currentUses: held }),
    [createEntry({ item: { packId: PACK, contentKey: 'first', name: 'Objet factice', effects: values }, ...over })],
  ))
  const NOTHING = { healingPerLevel: 0, damages: [], summonArmorClass: 0 }

  it.each([1, 4])('suivent les points : %i', (held) => {
    expect(getBonuses(held)).toEqual({
      name: 'Objet factice', healingPerLevel: held, damages: [{ count: held, sides: 6, damageType: 'fire' }], summonArmorClass: held,
      spellsWithoutMaterial: ['Sort factice'],
    })
  })

  it('sans points, il ne reste que la composante matérielle', () => {
    expect(getBonuses(0)).toMatchObject({ ...NOTHING, spellsWithoutMaterial: ['Sort factice'] })
  })

  it('non équipé, il ne manque que la composante matérielle', () => {
    expect(getBonuses(2, { equipped: false })).toMatchObject({ healingPerLevel: 2, summonArmorClass: 2, spellsWithoutMaterial: [] })
  })

  it('rien pour un objet inerte, une réserve sans objet, ni un effet d\'un autre type', () => {
    expect(getBonuses(2, { storeFeatureId: null })).toBeNull()
    expect(getStoreItemBonuses(getPointStoreState(createStore({ meta: { pointStore: { resource: 'spell_points' } } }), []))).toBeNull()
    expect(getBonuses(2, {}, [{ type: 'armor_class_bonus', value: { amount: 1 } }])).toMatchObject({ ...NOTHING, spellsWithoutMaterial: [] })
  })

  it('soins : points fois le niveau de lancement, pour des points de vie seulement', () => {
    const bonuses = getBonuses(3, {}, effects.slice(0, 1))!
    const heal = { heal_type: 'hit_points' }
    expect(getStoreSpellBonus(bonuses, { level: 1, heal }, 1)).toMatchObject({ healing: 3 })
    expect(getStoreSpellBonus(bonuses, { level: 1, heal }, 4)).toMatchObject({ healing: 12, damages: [] })
    expect(getStoreSpellBonus(bonuses, { level: 1, heal: { heal_type: 'temporary_hit_points' } }, 4)).toBeNull()
    expect(getStoreSpellBonus(bonuses, { level: 1, heal: null }, 4)).toBeNull()
    expect(getStoreSpellBonus(bonuses, { level: 0, heal }, 4)).toBeNull()
  })

  it('dégâts : le même nombre de dés à tout niveau, même sans dégâts propres, jamais pour un sort mineur', () => {
    const bonuses = getBonuses(2, {}, effects.slice(1, 2))!
    for (const castLevel of [1, 5]) {
      expect(getStoreSpellBonus(bonuses, { level: 1 }, castLevel)).toMatchObject({ healing: 0, damages: [{ count: 2, sides: 6 }] })
    }
    expect(getStoreSpellBonus(bonuses, { level: 0 }, 5)).toBeNull()
  })
})

describe('getStoreItemStatus', () => {
  it('distingue l\'objet actif, un objet inerte et un objet ordinaire', () => {
    expect(getStoreItemStatus(createEntry(), [createStore()])).toBe('active')
    expect(getStoreItemStatus(createEntry({ storeFeatureId: null }), [createStore()])).toBe('inert')
    expect(getStoreItemStatus(createEntry({ item: { packId: PACK, contentKey: 'other' } }), [createStore()])).toBeNull()
    expect(getStoreItemStatus(createEntry({ item: null }), [createStore()])).toBeNull()
  })

  it('la même clé dans un autre paquet, ou hors d\'un paquet, désigne un autre objet', () => {
    expect(getStoreItemStatus(createEntry({ item: { packId: PACK + 1, contentKey: 'first' } }), [createStore()])).toBeNull()
    expect(getStoreItemStatus(createEntry({ item: { packId: null, contentKey: 'first' } }), [createStore({ packId: null })])).toBeNull()
  })

  it('sans la capacité, c\'est un objet ordinaire', () => {
    expect(getStoreItemStatus(createEntry({ storeFeatureId: null }), [])).toBeNull()
  })
})
