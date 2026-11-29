import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { clearNuxtData, useState } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { abilityScores } from '../fixtures/classSheet'
import { POINTS, PREPARED_SPELLS } from '../fixtures/pointPack'

// Made-up content only: the real one never enters the repository.

mockNuxtImport('navigateTo', () => vi.fn())

const SHEET_ID = 9471
const URL = `/api/character_sheets/${SHEET_ID}`
const CLASS = 90
const LEVEL = 5
const FEATURE = { pool: 1, reduced: 2, store: 3, exchange: 4, free: 5, option: 6, action: 7 }
const SPELL = { paid: 801, touch: 802, ritual: 803, free: 804, unprepared: 805 }

const fixed = (value: number) => ({ op: 'fixed', value })

const featureRow = (id: number, name: string, over: Record<string, unknown>, currentUses = 0) => ({
  characterSheetId: SHEET_ID,
  featureId: id,
  currentUses,
  active: false,
  feature: {
    id, name, description: `Texte de ${name}`, featureType: 'class_feature', classId: CLASS, subclassId: null, levelRequired: 1,
    actionType: null, rechargeType: 'long_rest', maxUsesFormula: null, meta: null, tag: null, featureEffects: [],
    ...over,
  },
})

const spellRow = (id: number, name: string, spell: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  characterSheetId: SHEET_ID, spellId: id, classId: CLASS, isKnown: true, isPrepared: true, alwaysPrepared: false, freeCast: false, source: null,
  spell: {
    id, name, level: 1, castingTime: '1 action', range: 18, isTouch: null, components: ['V'], material: null, ritual: false, concentration: false,
    duration: 'Instantanée', durationUnit: 'instant', durationValue: null, description: 'Texte', attackType: null, dc: null, areaOfEffect: null,
    damages: null, heal: null, multiAttack: null, rollTableId: null, school: { name: 'Evocation' },
    ...spell,
  },
  ...over,
})

let spent: Record<keyof typeof FEATURE, number>
let hitDieLeft: number
let isFeatureSaveRefused: boolean
let refusedFeature: number | null = null
let featurePuts: { featureId: number, currentUses: number }[]
let rests: Record<string, unknown>[]

registerEndpoint(URL, () => ({
  id: SHEET_ID,
  name: 'Personnage factice',
  ruleset: '5',
  updatedAt: '2026-11-29T10:00:00.000Z',
  hpBase: 30,
  currentHp: 10,
  temporaryHp: 0,
  exhaustionLevel: 0,
  deathSaveSuccesses: 0,
  deathSaveFailures: 0,
  concentratingSpellId: null,
  concentratingOn: null,
  currentHitDie: [{ die: '8', count: hitDieLeft }],
  baseAbilityScores: abilityScores({ wis: 16, con: 14 }),
  classes: [{
    classId: CLASS,
    level: LEVEL,
    isMain: true,
    class: {
      name: 'Classe factice', hitDice: '1d8', spellcastingType: 'points', spellcastingAbility: 'wis', subclassLevel: 2, allowsMulticlass: false,
      spellRules: {
        learning: 'prepared', cantripsKnown: Array(20).fill(0), ritualCasting: 'any', points: POINTS, preparedSpells: PREPARED_SPELLS,
      },
    },
    subclass: null,
  }],
  features: [
    featureRow(FEATURE.pool, 'Réserve factice', { meta: { resource: 'spell_points', pool: true }, maxUsesFormula: fixed(20) }, spent.pool),
    featureRow(FEATURE.reduced, 'Version réduite', { rechargeType: null, meta: { reducedCasting: { reduction: fixed(2), minCost: 1, ignoresOneFromClassLevel: 4 } } }),
    featureRow(FEATURE.store, 'Coffre factice', { rechargeType: null, meta: { pointStore: { resource: 'spell_points' } }, maxUsesFormula: fixed(4) }, spent.store),
    featureRow(FEATURE.exchange, 'Échange factice', { meta: { hitDiceExchange: { resource: 'spell_points' } }, maxUsesFormula: fixed(3) }, spent.exchange),
    featureRow(FEATURE.free, 'Gratuit factice', { meta: { freeCast: { spellLevel: 5 } }, maxUsesFormula: fixed(1) }, spent.free),
    ...[[FEATURE.option, 'Option factice', null], [FEATURE.action, 'Option à action', 'action']].map(([id, name, actionType]) => featureRow(id as number, name as string, {
      actionType, rechargeType: null, tag: 'class_option',
      meta: { cost: { resource: 'spell_points', amount: 1, upgrades: [{ label: 'Version forte', amount: 2, minClassLevel: 4 }, { label: 'Trop tôt', amount: 1, minClassLevel: 9 }] } },
    })),
  ],
  spellSlots: [],
  proficiencyOverrides: [],
  abilityScoreImprovements: [],
  temporaryEffects: [],
  species: null,
  preferences: null,
  owner: { id: 1, name: 'PM', preferences: null },
}))
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint(`${URL}/spells`, () => [
  spellRow(SPELL.paid, 'Sort payé', { damages: [{ damage_type: 'fire', damage_at_slot_level: { 1: '2d8', 2: '3d8', 3: '4d8', 5: '6d8' } }] }),
  spellRow(SPELL.touch, 'Sort de contact', { range: 1.5 }),
  spellRow(SPELL.ritual, 'Rituel non préparé', { ritual: true, level: 2 }, { isPrepared: false, classId: null }),
  spellRow(SPELL.free, 'Sort gratuit', { level: 4 }, { isPrepared: false, freeCast: true }),
  spellRow(SPELL.unprepared, 'Sort non préparé', {}, { isPrepared: false }),
])
registerEndpoint(`${URL}/features`, {
  method: 'PUT',
  handler: async (event) => {
    if (isFeatureSaveRefused) throw createError({ statusCode: 422 })
    const saved = await readBody(event)
    if (saved.some((row: { featureId: number }) => row.featureId === refusedFeature)) throw createError({ statusCode: 422 })
    featurePuts.push(...saved)
    return { success: true }
  },
})
registerEndpoint(`${URL}/rest`, {
  method: 'POST',
  handler: async (event) => {
    rests.push(await readBody(event))
    return { success: true, rechargedItems: [] }
  },
})
registerEndpoint(`${URL}/spell-slots`, { method: 'PUT', handler: async event => readBody(event) })
for (const part of ['inventory', 'backgrounds', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])
registerEndpoint('/api/spells', () => [])

type Scope = Omit<DOMWrapper<Element>, 'exists'>

const mounted: VueWrapper[] = []

beforeEach(() => {
  clearNuxtData()
  localStorage.clear()
  spent = { pool: 0, reduced: 0, store: 1, exchange: 0, free: 0, option: 0, action: 0 }
  hitDieLeft = 3
  isFeatureSaveRefused = false
  refusedFeature = null
  featurePuts = []
  rests = []
  useState('dice-toasts').value = []
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

const mountSheet = async (query = '') => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}${query}` })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

// What follows a save waits for the answer of the server: flushing promises is not enough, above all to check that
// nothing happens after a refusal.
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
    await flushPromises()
  }
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const findByText = <T extends { text: () => string }>(list: T[], text: string) => list.find(element => clean(element.text()).includes(text))!
const openCard = async (wrapper: VueWrapper, name: string) => {
  await findByText(wrapper.findAll('button.play-card'), name).trigger('click')
  await flushPromises()
  return wrapper.get('aside.drawer')
}
const getOptions = (drawer: Scope) => drawer.findAll('[role="radio"]')
  .map(option => [clean(option.get('.drawer__slot-name').element.firstChild!.textContent!), clean(option.get('.drawer__slot-effect').text())])
const click = async (scope: Scope, label: string) => {
  await findByText(scope.findAll('button'), label).trigger('click')
  await settle()
}
const check = async (drawer: Scope, label: string) => {
  await findByText(drawer.findAll('label'), label).get('input').setValue(true)
  await flushPromises()
}
const getRolls = () => (useState<{ label: string, sides?: number, count?: number }[]>('dice-toasts').value ?? [])

describe('lancer avec des points', () => {
  it('propose chaque niveau accessible avec son coût, puis le lancement sans points', async () => {
    const wrapper = await mountSheet()
    const drawer = await openCard(wrapper, 'Sort payé')
    expect(getOptions(drawer)).toEqual([
      ['Niveau 1 · 3 points', '2d8 feu'],
      ['Niveau 2 · 4 points', '3d8 feu'],
      ['Gratuit factice · niveau 5', '6d8 feu'],
    ].map(([label, effect]) => [label, expect.stringContaining(effect!.split(' ')[0]!)]))

    await findByText(drawer.findAll('[role="radio"]'), 'Niveau 2').trigger('click')
    await click(drawer, 'Lancer')
    expect(featurePuts).toEqual([{ featureId: FEATURE.pool, currentUses: 4 }])
    expect(getRolls()).not.toEqual([])
  })

  it('réduit le coût et les dés, ou garde les dés, pour ce lancement seulement', async () => {
    const wrapper = await mountSheet()
    const drawer = await openCard(wrapper, 'Sort payé')
    await check(drawer, 'Version réduite')
    expect(drawer.text()).toContain('Texte de Version réduite')
    expect(getOptions(drawer).map(([label]) => label)).toEqual(['Niveau 1 · 1 point', 'Niveau 2 · 2 points'])
    expect(getOptions(drawer)[0]![1]).toContain('2d6')

    await check(drawer, 'Ignorer la réduction des dés')
    expect(getOptions(drawer)[0]![1]).toContain('2d8')

    await click(drawer, 'Lancer')
    expect(featurePuts).toEqual([{ featureId: FEATURE.pool, currentUses: 1 }])
    expect(getOptions(wrapper.get('aside.drawer'))).toHaveLength(3)
  })

  it('ne propose pas la réduction pour un sort de contact', async () => {
    const wrapper = await mountSheet()
    const drawer = await openCard(wrapper, 'Sort de contact')
    expect(drawer.text()).toContain('Contact')
    expect(drawer.text()).not.toContain('Version réduite')
  })

  it('utilise le lancement gratuit sans dépenser de points', async () => {
    const wrapper = await mountSheet()
    const drawer = await openCard(wrapper, 'Sort gratuit')
    expect(getOptions(drawer).map(([label]) => label)).toEqual(['Gratuit factice · niveau 5'])
    expect(drawer.text()).not.toContain('Version réduite')
    await click(drawer, 'Lancer')
    expect(featurePuts).toEqual([{ featureId: FEATURE.free, currentUses: 1 }])
  })

  it('ne propose ni un sort non préparé, ni ce qui ne peut plus être payé', async () => {
    spent.pool = 18
    spent.free = 1
    const wrapper = await mountSheet()
    expect(wrapper.findAll('.play-card__name').map(name => name.text())).not.toContain('Sort non préparé')

    const drawer = await openCard(wrapper, 'Sort payé')
    expect(drawer.findAll('[role="radio"]').map(option => option.attributes('disabled') !== undefined)).toEqual([true, true, true])
    expect(findByText(drawer.findAll('button'), 'Lancer').attributes('disabled')).toBeDefined()
    await check(drawer, 'Version réduite')
    expect(drawer.findAll('[role="radio"]').map(option => option.attributes('disabled') !== undefined)).toEqual([false, false])
  })

  it.each([['Sort payé'], ['Sort gratuit']])('un refus du serveur ne lance pas « %s »', async (name) => {
    isFeatureSaveRefused = true
    const wrapper = await mountSheet()
    const drawer = await openCard(wrapper, name)
    await click(drawer, 'Lancer')
    expect(getRolls()).toEqual([])
    expect(findByText(drawer.findAll('button'), 'Lancer').attributes('disabled')).toBeUndefined()
  })

  it('paye une option, ou sa version forte si le niveau le permet', async () => {
    const wrapper = await mountSheet()
    const drawer = await openCard(wrapper, 'Option à action')
    expect(drawer.text()).not.toContain('Trop tôt')
    await click(drawer, 'Version forte')
    await click(drawer, 'Utiliser')
    expect(featurePuts).toEqual([{ featureId: FEATURE.pool, currentUses: 3 }, { featureId: FEATURE.pool, currentUses: 4 }])
  })

  it('ne montre en jeu ni les compteurs gérés ailleurs, ni une option sans action', async () => {
    const wrapper = await mountSheet()
    const names = wrapper.findAll('.play-card__name').map(name => name.text())
    for (const name of ['Gratuit factice', 'Coffre factice', 'Échange factice', 'Option factice']) expect(names).not.toContain(name)
  })
})

describe('grimoire', () => {
  it('range les sorts sans préparation dans leur section, avec leurs utilisations', async () => {
    const wrapper = await mountSheet('?view=grimoire')
    const groups = wrapper.findAll('section.group').map(group => [group.attributes('aria-label'), group.findAll('.spell-row b').map(name => name.text())])
    expect(groups.at(-1)).toEqual(['Niveau 4', ['Sort gratuit']])
    expect(wrapper.get('.casters').text()).toContain('Gratuit factice · niveau 5')
    expect(clean(wrapper.get('.casters').text())).toContain(`Sorts préparés : 2 sur ${PREPARED_SPELLS[LEVEL - 1]}`)

    await findByText(wrapper.findAll('.spell-row'), 'Sort gratuit').trigger('click')
    await flushPromises()
    const drawer = wrapper.get('aside.drawer')
    expect(drawer.text()).toContain('Sans préparation')
    expect(findByText(drawer.findAll('button'), 'Retirer du grimoire')).toBeUndefined()
    expect(findByText(drawer.findAll('button'), 'Préparer')).toBeUndefined()
  })

  it('lance un rituel sans préparation ni points, même ajouté sans classe', async () => {
    const wrapper = await mountSheet('?view=grimoire')
    await findByText(wrapper.findAll('.spell-row'), 'Rituel non préparé').trigger('click')
    await flushPromises()
    await click(wrapper.get('aside.drawer'), 'Lancer en rituel')
    expect(featurePuts).toEqual([])
  })
})

describe('réserve et repos', () => {
  const getDialog = () => document.body.querySelector('[role="dialog"]')!
  const getDialogButton = (label: string) =>
    [...getDialog().querySelectorAll('button')].find(button => clean(button.textContent ?? '').replace(/^\+ ?/, '').startsWith(label))
  const clickDialog = async (label: string) => {
    getDialogButton(label)!.click()
    await settle()
  }
  const openReserve = async (wrapper: VueWrapper) => {
    await findByText(wrapper.findAll('.reserve__name'), 'Réserve factice').trigger('click')
    await flushPromises()
  }

  it('stocke et reprend des points : d\'abord ce qui baisse, chacun dans sa requête', async () => {
    spent.pool = 5
    const wrapper = await mountSheet()
    await openReserve(wrapper)
    expect(clean(getDialog().textContent!)).toContain('1 sur 4 en réserve')
    await clickDialog('Stocker')
    expect(featurePuts).toEqual([{ featureId: FEATURE.pool, currentUses: 6 }, { featureId: FEATURE.store, currentUses: 2 }])
    featurePuts = []
    await clickDialog('Reprendre')
    expect(featurePuts).toEqual([{ featureId: FEATURE.store, currentUses: 1 }, { featureId: FEATURE.pool, currentUses: 5 }])
    featurePuts = []
    await clickDialog('Vider')
    expect(featurePuts).toEqual([{ featureId: FEATURE.store, currentUses: 0 }])
  })

  it.each([['Stocker', FEATURE.pool], ['Reprendre', FEATURE.store]])('« %s » ne donne aucun point si la première écriture est refusée', async (label, featureId) => {
    spent.pool = 5
    const wrapper = await mountSheet()
    await openReserve(wrapper)
    refusedFeature = featureId
    await clickDialog(label)
    expect(featurePuts).toEqual([])
    expect(clean(getDialog().textContent!)).toContain('1 sur 4 en réserve')
    expect(clean(getDialog().querySelector('.summary__value')!.textContent!)).toBe('15')
  })

  it('paye aussi les options et leurs versions fortes depuis la réserve', async () => {
    const wrapper = await mountSheet()
    await openReserve(wrapper)
    const lines = [...getDialog().querySelectorAll('.line')].map(line => clean(line.textContent!))
    expect(lines).toEqual([
      'Option factice1 pointPayer', 'Option factice · Version forte3 pointsPayer',
      'Option à action1 pointPayer', 'Option à action · Version forte3 pointsPayer',
    ].map(text => expect.stringMatching(new RegExp(text.replace(/(\d)/, ' ?$1').replace('Payer', ' ?\\+? ?Payer')))))
    ;([...getDialog().querySelectorAll('.line')][1]!.querySelector('button') as HTMLButtonElement).click()
    await settle()
    expect(featurePuts).toEqual([{ featureId: FEATURE.pool, currentUses: 3 }])
  })

  it('désactive un transfert qui dépasserait un maximum', async () => {
    spent.store = 4
    const wrapper = await mountSheet()
    await openReserve(wrapper)
    expect(getDialogButton('Stocker')!.disabled).toBe(true)
    expect(getDialogButton('Reprendre')!.disabled).toBe(true)
  })

  const openRest = async (wrapper: VueWrapper) => {
    await findByText(wrapper.findAll('button'), 'Repos').trigger('click')
    await settle()
  }
  const getExchangeDice = () => {
    const block = [...getDialog().querySelectorAll('.dice')].find(element => element.textContent!.includes('Échange factice'))
    return [...block?.querySelectorAll<HTMLButtonElement>('.dice__row button') ?? []]
  }
  const getHealingDice = () => [...getDialog().querySelectorAll('.dice')[0]!.querySelectorAll<HTMLButtonElement>('.dice__row button')]
  const clickDie = async (die: HTMLButtonElement) => {
    die.click()
    await settle()
  }

  it('échange des dés de vie : envoie les jets et met à jour la fiche', async () => {
    spent.pool = 20
    spent.exchange = 1
    const wrapper = await mountSheet()
    await openRest(wrapper)
    expect(getExchangeDice()).toHaveLength(2)
    await clickDie(getExchangeDice()[1]!)
    await clickDialog('Terminer le repos court')

    expect(rests).toHaveLength(1)
    const exchange = rests[0]!.hitDiceExchange as { featureId: number, rolls: number[] }
    expect(exchange.featureId).toBe(FEATURE.exchange)
    expect(exchange.rolls).toHaveLength(2)
    for (const roll of exchange.rolls) expect(roll >= 1 && roll <= 8).toBe(true)

    const gained = Math.max(2, exchange.rolls[0]! + exchange.rolls[1]!)
    await findByText(wrapper.findAll('.reserve__name'), 'Réserve factice').trigger('click')
    await settle()
    expect(clean(document.body.querySelector('.summary__value')!.textContent!)).toBe(String(gained))
    expect(rests[0]!.hitDiceSpent).toEqual([])
  })

  it('partage les dés restants entre les soins et l\'échange', async () => {
    hitDieLeft = 2
    const wrapper = await mountSheet()
    await openRest(wrapper)
    expect(getExchangeDice()).toHaveLength(2)
    await clickDie(getHealingDice()[0]!)
    expect(getExchangeDice()).toHaveLength(1)
    await clickDie(getExchangeDice()[0]!)
    expect(clean(getDialog().textContent!)).toContain('1 à dépenser · 0 restants')
    const free = getHealingDice()[1]!
    expect(free.disabled || free.getAttribute('aria-disabled') === 'true').toBe(true)
  })

  it('un dé déjà choisi pour les soins peut toujours être repris', async () => {
    const wrapper = await mountSheet()
    await openRest(wrapper)
    await clickDie(getHealingDice()[2]!)
    await clickDie(getExchangeDice()[1]!)
    expect(getHealingDice().slice(0, 3).map(die => die.disabled)).toEqual([true, true, false])
    await clickDie(getHealingDice()[2]!)
    expect(clean(getDialog().textContent!)).toContain('0 à dépenser · 1 restants')
  })

  it('ne propose pas l\'échange une fois la limite atteinte, ni ne l\'envoie sans dé choisi', async () => {
    spent.exchange = 3
    const wrapper = await mountSheet()
    await openRest(wrapper)
    expect(getExchangeDice()).toEqual([])
    await clickDialog('Terminer le repos court')
    expect(rests[0]).not.toHaveProperty('hitDiceExchange')
  })
})
