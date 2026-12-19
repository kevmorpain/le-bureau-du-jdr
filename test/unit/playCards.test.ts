import { describe, it, expect } from 'vitest'
import {
  filterPlayCards,
  groupPlayCardsByCost,
  isPlayableFeature,
  isSpentThisTurn,
  isWaitingForAttack,
  toFeatureCard,
  toItemCard,
  needsToAct,
  toSpellCard,
  toSpendCard,
  toWeaponCard,
} from '../../app/utils/playCards'
import { SpellComponent } from '../../server/db/schema/spells'

const spellCard = (name: string, level: number, castingTime: string, over: Partial<Parameters<typeof toSpellCard>[0]> = {}) => toSpellCard({
  spellId: name.length,
  isArcanum: false,
  hasSlotAvailable: true,
  arcanumUses: null,
  spell: { name, level, castingTime, concentration: false, ritual: false, components: [SpellComponent.Vocal, SpellComponent.Somatic] },
  ...over,
})

const feature = (over: Partial<Parameters<typeof toFeatureCard>[0]> = {}) => ({
  id: 1, name: 'Second souffle', actionType: 'bonus_action' as const, rechargeType: 'short_rest' as const, maxUses: 1, currentUses: 0, ...over,
})

describe('projection en cartes', () => {
  it('un tour de magie ne consomme rien et reste disponible', () => {
    const card = spellCard('Décharge occulte', 0, '1 action', { hasSlotAvailable: false })
    expect(card).toMatchObject({ kind: 'spell', cost: 'action', resource: null, isAvailable: true, spellLevel: 0 })
  })

  it('un sort de niveau consomme un emplacement, indisponible sans emplacement', () => {
    const card = spellCard('Maléfice', 1, '1 action bonus', { hasSlotAvailable: false })
    expect(card).toMatchObject({ cost: 'bonus', resource: 'slot', isAvailable: false })
  })

  it('un Arcanum consomme son utilisation quotidienne, pas un emplacement', () => {
    const card = spellCard('Prison mentale', 6, '1 action', { isArcanum: true, hasSlotAvailable: false, arcanumUses: { max: 1, remaining: 1 } })
    expect(card).toMatchObject({ resource: 'arcanum', uses: { max: 1, remaining: 1 }, isAvailable: true })
  })

  it('une capacité compte ce qui reste, pas ce qui est dépensé', () => {
    expect(toFeatureCard(feature({ maxUses: 3, currentUses: 1 }))).toMatchObject({ cost: 'bonus', resource: 'uses', uses: { max: 3, remaining: 2 }, isAvailable: true })
    expect(toFeatureCard(feature({ currentUses: 1 }))).toMatchObject({ uses: { max: 1, remaining: 0 }, isAvailable: false })
    expect(toFeatureCard(feature({ unlimited: true }))).toMatchObject({ uses: null, isAvailable: true })
  })

  it('seules les capacités qui coûtent une action ou ont des utilisations se jouent', () => {
    expect(isPlayableFeature(feature({ maxUses: null }))).toBe(true)
    expect(isPlayableFeature(feature({ actionType: null }))).toBe(true)
    expect(isPlayableFeature(feature({ actionType: null, maxUses: null }))).toBe(false)
    expect(isPlayableFeature(feature({ actionType: 'free', maxUses: null }))).toBe(false)
  })

  it('une réserve sans action ne se joue pas : elle est dans la colonne ; avec une action, elle garde sa carte', () => {
    expect(isPlayableFeature(feature({ actionType: null, maxUses: 5, isPool: true }))).toBe(false)
    expect(isPlayableFeature(feature({ actionType: 'action', maxUses: 25, isPool: true }))).toBe(true)
  })

  it('une réserve de points se lit en points, pas en utilisations', () => {
    const points = { resource: 'lay_on_hands', max: 25, remaining: 20 } as const
    expect(toFeatureCard(feature({ maxUses: 25, currentUses: 5, points }))).toMatchObject({ uses: null, points, isAvailable: true })
  })

  it('une capacité à coût n\'est plus disponible quand la réserve ne peut pas la payer', () => {
    const payment = { resource: 'ki', name: 'Ki', amount: 2 } as const
    const card = (remaining: number | null) => toFeatureCard(feature({ maxUses: null, payment: { ...payment, remaining } }))
    expect(card(2)).toMatchObject({ isAvailable: true, payment: { amount: 2 } })
    expect(card(1).isAvailable).toBe(false)
    expect(card(null).isAvailable).toBe(true)
  })

  it('un sort en rituel seulement n\'utilise ni emplacement ni action', () => {
    expect(spellCard('Alarme', 1, '1 minute', { isRitualOnly: true, hasSlotAvailable: false }))
      .toMatchObject({ cost: 'other', resource: null, isAvailable: true })
  })

  it('une arme coûte une action ; sans munition elle n\'est plus disponible', () => {
    const base = { entryId: 4, name: 'Arc court', isRanged: true, maxUses: null, currentUses: 0, rechargeType: null }
    expect(toWeaponCard({ ...base, ammunition: null })).toMatchObject({ cost: 'action', reach: 'ranged', isAvailable: true, resource: null })
    expect(toWeaponCard({ ...base, ammunition: { available: 0 } })).toMatchObject({ resource: 'ammunition', isAvailable: false })
  })

  it('un objet à charges est disponible tant qu\'il en reste', () => {
    const card = toItemCard({ entryId: 7, name: 'Baguette', maxUses: 7, currentUses: 7, rechargeType: 'dawn' })
    expect(card).toMatchObject({ kind: 'item', cost: 'other', resource: 'charges', uses: { max: 7, remaining: 0 }, isAvailable: false })
  })
})

describe('filtres et groupes', () => {
  const cards = [
    spellCard('Décharge occulte', 0, '1 action'),
    spellCard('Maléfice', 1, '1 action bonus', { spell: { name: 'Maléfice', level: 1, castingTime: '1 action bonus', concentration: true, ritual: false, components: [SpellComponent.Vocal] } }),
    spellCard('Bouclier', 1, '1 réaction', { hasSlotAvailable: false }),
    toFeatureCard(feature()),
    toWeaponCard({ entryId: 4, name: 'Dague', isRanged: false, ammunition: null, maxUses: null, currentUses: 0, rechargeType: null }),
    toItemCard({ entryId: 7, name: 'Baguette', maxUses: 7, currentUses: 0, rechargeType: 'dawn' }),
  ]
  const names = (list: typeof cards) => list.map(card => card.name)
  const all = { kind: 'all', cost: 'all', facets: [], missingComponents: [], search: '' } as const

  it('par catégorie, par coût et par recherche', () => {
    expect(names(filterPlayCards(cards, { ...all, kind: 'spell' }))).toEqual(['Décharge occulte', 'Maléfice', 'Bouclier'])
    expect(names(filterPlayCards(cards, { ...all, cost: 'bonus' }))).toEqual(['Maléfice', 'Second souffle'])
    expect(names(filterPlayCards(cards, { ...all, search: 'malef' }))).toEqual(['Maléfice'])
  })

  it('les facettes se cumulent', () => {
    expect(names(filterPlayCards(cards, { ...all, facets: ['available'] }))).not.toContain('Bouclier')
    expect(names(filterPlayCards(cards, { ...all, facets: ['concentration'] }))).toEqual(['Maléfice'])
    expect(names(filterPlayCards(cards, { ...all, facets: ['cantrip'] }))).toEqual(['Décharge occulte'])
    expect(names(filterPlayCards(cards, { ...all, facets: ['melee'] }))).toEqual(['Dague'])
    expect(names(filterPlayCards(cards, { ...all, facets: ['short_rest', 'available'] }))).toEqual(['Second souffle'])
  })

  it('en combat, « Disponibles » écarte ce qui coûte une action déjà dépensée ce tour', () => {
    const turn = { spentCosts: ['action'] as const, attacksLeft: 0, hasTakenAttackAction: true }
    const available = names(filterPlayCards(cards, { ...all, facets: ['available'], turn }))
    expect(available).toEqual(['Maléfice', 'Second souffle', 'Baguette'])
    expect(isSpentThisTurn(cards[0]!, turn)).toBe(true)
    expect(isSpentThisTurn(cards[0]!, null)).toBe(false)
  })

  it('l\'arme reste jouable tant que l\'action Attaque accorde encore des attaques', () => {
    const dagger = cards[4]!
    expect(isSpentThisTurn(dagger, { spentCosts: ['action'], attacksLeft: 1, hasTakenAttackAction: true })).toBe(false)
    expect(isSpentThisTurn(cards[0]!, { spentCosts: ['action'], attacksLeft: 1, hasTakenAttackAction: true })).toBe(true)
    expect(isSpentThisTurn(dagger, { spentCosts: ['action'], attacksLeft: 0, hasTakenAttackAction: true })).toBe(true)
  })

  it('« Sans S » garde les sorts qui n\'ont pas cette composante, et ce qui n\'est pas un sort', () => {
    expect(names(filterPlayCards(cards, { ...all, missingComponents: ['somatic'] }))).toEqual(['Maléfice', 'Second souffle', 'Dague', 'Baguette'])
    expect(names(filterPlayCards(cards, { ...all, kind: 'spell', missingComponents: ['somatic', 'verbal'] }))).toEqual([])
  })

  it('un état bloquant vise les sorts et ce qui coûte une action, pas les objets à charges', () => {
    expect(names(cards.filter(needsToAct))).toEqual(['Décharge occulte', 'Maléfice', 'Bouclier', 'Second souffle', 'Dague'])
    expect(needsToAct(spellCard('Alarme', 1, '1 minute'))).toBe(true)
  })

  it('groupés dans l\'ordre action, bonus, réaction, autres ; groupes vides omis', () => {
    expect(groupPlayCardsByCost(cards).map(group => [group.cost, names(group.cards)])).toEqual([
      ['action', ['Décharge occulte', 'Dague']],
      ['bonus', ['Maléfice', 'Second souffle']],
      ['reaction', ['Bouclier']],
      ['other', ['Baguette']],
    ])
    expect(groupPlayCardsByCost([cards[0]!]).map(group => group.cost)).toEqual(['action'])
  })
})

describe('dépense nommée d\'une réserve', () => {
  const ki = { resource: 'ki' as const, resources: ['ki' as const], name: 'Ki', amount: 1, upgrades: [] }
  const spend = (over: Partial<Parameters<typeof toSpendCard>[0]> = {}) => toSpendCard({
    featureId: 7, index: 1, label: 'Déluge de coups', actionType: 'bonus_action', rechargeType: 'short_rest',
    afterAttackAction: true, summary: null, payment: { ...ki, remaining: 2 }, ...over,
  })

  it('une carte d\'action bonus par dépense, payée par la réserve', () => {
    expect(spend()).toMatchObject({ key: 'spend-7-1', kind: 'feature', id: 7, name: 'Déluge de coups', cost: 'bonus', isAvailable: true, waitsForAttack: true })
    expect(spend({ payment: { ...ki, remaining: 0 } }).isAvailable).toBe(false)
  })

  it('Déluge de coups attend l\'action Attaquer, en combat seulement', () => {
    const turn = { spentCosts: [], attacksLeft: 0, hasTakenAttackAction: false }
    expect(isWaitingForAttack(spend(), turn)).toBe(true)
    expect(isWaitingForAttack(spend(), { ...turn, hasTakenAttackAction: true })).toBe(false)
    expect(isWaitingForAttack(spend(), null)).toBe(false)
    expect(isWaitingForAttack(spend({ afterAttackAction: false }), turn)).toBe(false)
    expect(filterPlayCards([spend()], { kind: 'all', cost: 'all', facets: ['available'], missingComponents: [], search: '', turn })).toEqual([])
  })
})
