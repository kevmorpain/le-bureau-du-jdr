import { describe, expect, it } from 'vitest'
import { getPointStoreState, getStoreItemStatus } from '../../shared/rules/pointStore'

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
