import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { clearNuxtData, useState } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { enqueueMutation, readQueue } from '../../app/utils/offlineQueue'
import { abilityScores } from '../fixtures/classSheet'

// Made-up content only: the real one never enters the repository.

mockNuxtImport('navigateTo', () => vi.fn())

const SHEET_ID = 9518
const URL = `/api/character_sheets/${SHEET_ID}`
const PACK = 4
const POOL = 1
const STORE = 2
const STORE_MAX = 4

const fixed = (value: number) => ({ op: 'fixed', value })
const featureRow = (id: number, name: string, over: Record<string, unknown>, currentUses: number) => ({
  characterSheetId: SHEET_ID, featureId: id, currentUses, active: false,
  feature: {
    id, name, description: `Texte de ${name}`, featureType: 'class_feature', classId: 1, subclassId: null, levelRequired: 1, packId: PACK,
    actionType: null, rechargeType: null, maxUsesFormula: null, meta: null, tag: null, featureEffects: [], ...over,
  },
})
const entryRow = (id: number, key: string, over: Record<string, unknown> = {}) => ({
  id, characterSheetId: SHEET_ID, itemId: id, quantity: 1, equipped: false, magicBonus: 0, currentUses: 0, notes: null,
  usingTwoHanded: false, attuned: false, isPactWeapon: false, storeFeatureId: null as number | null,
  item: {
    id, packId: PACK, contentKey: key, name: `Objet ${key}`, itemType: 'equipment', properties: { category: 'Divers' }, description: null, effects: [],
    maxUses: null, rechargeType: null, rechargeDice: null, isCustom: false, rarity: null, requiresAttunement: false, attunementNote: null,
    weightG: null, costCp: null, lotSize: 1,
  },
  ...over,
})

const SPELL = { heal: 801, attack: 802, cantrip: 803, temporary: 804 }
const spellRow = (id: number, name: string, over: Record<string, unknown>) => ({
  characterSheetId: SHEET_ID, spellId: id, classId: null, isKnown: true, isPrepared: true, alwaysPrepared: false, freeCast: false, source: null,
  spell: {
    id, name, level: 1, castingTime: '1 action', range: 18, isTouch: null, components: ['V', 'M'], material: 'Composante factice', ritual: false,
    concentration: false, duration: 'Instantanée', durationUnit: 'instant', durationValue: null, description: 'Texte', attackType: null, dc: null,
    areaOfEffect: null, damages: null, heal: null, multiAttack: null, rollTableId: null, school: { name: 'Evocation' }, ...over,
  },
})
const healOf = (type: string) => ({ heal: { heal_type: type, heal_at_slot_level: { 1: '1d8', 2: '2d8' } } })

let spent: number
let itemEffects: { type: string, value: object }[]
let held: number
let actionType: string | null
let inventory: ReturnType<typeof entryRow>[]
let calls: unknown[]
let isCreationRefused: boolean

registerEndpoint(URL, () => ({
  id: SHEET_ID, name: 'Personnage factice', ruleset: '5', updatedAt: '2026-12-01T10:00:00.000Z',
  hpBase: 30, currentHp: 10, temporaryHp: 0, exhaustionLevel: 0, deathSaveSuccesses: 0, deathSaveFailures: 0,
  concentratingSpellId: null, concentratingOn: null, currentHitDie: [], baseAbilityScores: abilityScores({ wis: 14 }),
  classes: [{ classId: 1, level: 5, isMain: true, subclass: null, class: { name: 'Classe factice', hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'wis', subclassLevel: 3,
    spellRules: { learning: 'known', cantripsKnown: Array(20).fill(1), ritualCasting: 'none', spellsKnown: Array(20).fill(2), anyListSpells: [] },
  } }],
  features: [
    featureRow(POOL, 'Réserve factice', { meta: { resource: 'spell_points', pool: true }, maxUsesFormula: fixed(10), rechargeType: 'long_rest' }, spent),
    featureRow(STORE, 'Réceptacle factice', {
      actionType, meta: { pointStore: { resource: 'spell_points', items: ['a', 'b'] } }, maxUsesFormula: fixed(STORE_MAX),
    }, held),
  ],
  spellSlots: [1, 2].map(slotLevel => ({ slotType: 'spellcasting', slotLevel, total: 2, used: 0, created: 0 })), proficiencyOverrides: [], abilityScoreImprovements: [], temporaryEffects: [], species: null, preferences: null,
  owner: { id: 1, name: 'PM', preferences: null },
}))
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint(`${URL}/inventory`, () => inventory.map(entry => ({ ...entry, item: { ...entry.item, effects: itemEffects } })))
registerEndpoint(`${URL}/inventory/11`, {
  method: 'PUT',
  handler: async (event) => {
    const body = await readBody(event)
    calls.push(body)
    inventory = inventory.map(entry => (entry.id === 11 ? { ...entry, ...body } : entry))
    return {}
  },
})
registerEndpoint(`${URL}/inventory/11`, {
  method: 'DELETE',
  handler: () => {
    calls.push('delete')
    inventory = inventory.filter(entry => entry.id !== 11)
    return {}
  },
})
registerEndpoint(`${URL}/features`, {
  method: 'PUT',
  handler: async (event) => {
    const [saved] = await readBody(event)
    calls.push(saved)
    if (saved.featureId === STORE) held = saved.currentUses
    else spent = saved.currentUses
    return { success: true }
  },
})
registerEndpoint(`${URL}/point-stores/${STORE}`, () => ['a', 'b'].map((key, i) => ({ id: 21 + i, name: `Objet ${key}`, description: `Forme ${key}` })))
registerEndpoint(`${URL}/point-stores/${STORE}`, {
  method: 'POST',
  handler: async (event) => {
    if (isCreationRefused) throw createError({ statusCode: 404 })
    const { itemId } = await readBody(event)
    calls.push({ itemId })
    held = 0
    inventory = [
      ...inventory.map(entry => ({ ...entry, storeFeatureId: null, equipped: false })),
      entryRow(itemId, itemId === 21 ? 'a' : 'b', { storeFeatureId: STORE, equipped: true }),
    ]
    return { success: true }
  },
})
registerEndpoint(`${URL}/spells`, () => [
  spellRow(SPELL.heal, 'Soin factice', healOf('hit_points')),
  spellRow(SPELL.attack, 'Attaque factice', { attackType: 'ranged', damages: [{ damage_type: 'cold', damage_at_slot_level: { 1: '1d10' } }] }),
  spellRow(SPELL.cantrip, 'Tour factice', { level: 0 }),
  spellRow(SPELL.temporary, 'Vigueur factice', healOf('temporary_hit_points')),
])
registerEndpoint(`${URL}/spell-slots`, { method: 'PUT', handler: async event => readBody(event) })
for (const part of ['backgrounds', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])
registerEndpoint('/api/spells', () => [])

const mounted: VueWrapper[] = []

beforeEach(() => {
  clearNuxtData()
  localStorage.clear()
  useState(`sheet-windows-${SHEET_ID}`).value = null
  useState('dice-toasts').value = []
  itemEffects = []
  spent = 3
  held = 2
  actionType = 'bonus_action'
  inventory = [entryRow(11, 'a', { storeFeatureId: STORE, equipped: true })]
  calls = []
  isCreationRefused = false
})
afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
    await flushPromises()
  }
}
const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim()

const mountSheet = async (query = '') => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}${query}` })
  mounted.push(wrapper)
  await settle()
  return wrapper
}
const openCard = async (wrapper: VueWrapper, name: string) => {
  await wrapper.findAll('button.play-card').find(card => card.text().includes(name))!.trigger('click')
  await settle()
  return wrapper.get('aside.drawer')
}
const openStore = async () => openCard(await mountSheet(), 'Réceptacle factice')
const openItem = async (name: string) => {
  const wrapper = await mountSheet('?view=inventory')
  await wrapper.findAll('button.item-row').find(row => row.text().includes(name))!.trigger('click')
  await settle()
  return wrapper
}
const getButton = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find(button => clean(button.textContent) === label || button.getAttribute('aria-label') === label)
const getDialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!
const click = async (root: ParentNode, label: string) => {
  getButton(root, label)!.click()
  await settle()
}

describe('capacité qui crée son objet', () => {
  it('sans objet, ignore le nombre enregistré, bloque les transferts et propose d\'en créer un', async () => {
    inventory = []
    const { element: drawer } = await openStore()
    expect(clean(drawer.textContent)).toContain('Aucun objet actif')
    expect(clean(drawer.textContent)).not.toContain('en réserve')
    expect(getButton(drawer, 'Stocker')).toBeUndefined()

    await click(drawer, 'Créer un objet')
    expect(clean(getDialog().textContent)).toContain('Texte de Réceptacle factice')
    expect(clean(getDialog().textContent)).toContain('Forme b')
    expect(clean(getDialog().textContent)).not.toContain('inerte')
    await click(getDialog(), 'Créer : Objet b')
    expect(calls).toEqual([{ itemId: 22 }])
    expect(clean(drawer.textContent)).toContain('Objet b 0 sur 4 en réserve')
  })

  it('équipé, transfère dans les deux sens', async () => {
    const { element: drawer } = await openStore()
    expect(clean(drawer.textContent)).toContain('Objet a 2 sur 4 en réserve')
    await click(drawer, 'Stocker')
    await click(drawer, 'Reprendre')
    expect(calls).toEqual([
      { featureId: POOL, currentUses: 4 }, { featureId: STORE, currentUses: 3 },
      { featureId: STORE, currentUses: 2 }, { featureId: POOL, currentUses: 3 },
    ])
  })

  it('non équipé, montre les points et dit pourquoi les transferts sont bloqués', async () => {
    inventory[0]!.equipped = false
    const { element: drawer } = await openStore()
    expect(clean(drawer.textContent)).toContain('2 sur 4 en réserve')
    expect(clean(drawer.textContent)).toContain('Équipe cet objet')
    for (const label of ['Stocker', 'Reprendre']) expect(getButton(drawer, label)!.disabled).toBe(true)
  })

  it('sans action, la même réserve s\'ouvre avec la capacité passive', async () => {
    actionType = null
    const wrapper = await mountSheet('?view=character')
    await wrapper.findAll('button.accordion').find(button => button.text().includes('Réceptacle factice'))!.trigger('click')
    expect(clean(wrapper.get('.store').text())).toContain('2 sur 4 en réserve')
  })
})

describe('remplacement', () => {
  it('prévient, reprend ce que la réserve peut recevoir, puis crée', async () => {
    spent = 1
    const { element: drawer } = await openStore()
    await click(drawer, 'Remplacer l\'objet')
    expect(clean(getDialog().textContent)).toContain('Objet a restera dans l\'inventaire, mais deviendra inerte.')
    expect(clean(getDialog().textContent)).toContain('Les 2 points stockés seront perdus.')

    await click(getDialog(), 'Reprendre 1 point')
    expect(calls).toEqual([{ featureId: STORE, currentUses: 1 }, { featureId: POOL, currentUses: 0 }])
    expect(clean(getDialog().textContent)).toContain('Le point stocké sera perdu.')
    expect(clean(getDialog().textContent)).toContain('Ta réserve est pleine')

    calls = []
    await click(getDialog(), 'Créer : Objet a')
    expect(calls).toEqual([{ itemId: 21 }])
    expect(clean(drawer.textContent)).toContain('0 sur 4 en réserve')
  })

  it('demande d\'équiper l\'ancien objet pour reprendre ses points', async () => {
    inventory[0]!.equipped = false
    const { element: drawer } = await openStore()
    await click(drawer, 'Remplacer l\'objet')
    expect(clean(getDialog().textContent)).toContain('équipe d\'abord cet objet')
    expect(getButton(getDialog(), 'Reprendre 2 points')).toBeUndefined()
  })

  it.each([
    [1, 3, 'Pour le reprendre, équipe', false], [2, 3, 'Pour les reprendre, équipe', false],
    [1, 0, 'elle ne peut pas le reprendre', true], [2, 0, 'elle ne peut pas les reprendre', true],
  ])('accorde le texte : %i point(s) stocké(s), %i dépensé(s) : « %s »', async (count, spentPoints, text, equipped) => {
    held = count
    spent = spentPoints
    inventory[0]!.equipped = equipped
    const { element: drawer } = await openStore()
    await click(drawer, 'Remplacer l\'objet')
    expect(clean(getDialog().textContent)).toContain(text)
  })

  it('un refus du serveur garde l\'objet et ses points', async () => {
    isCreationRefused = true
    const { element: drawer } = await openStore()
    await click(drawer, 'Remplacer l\'objet')
    await click(getDialog(), 'Créer : Objet b')
    expect(getButton(getDialog(), 'Créer : Objet b')!.disabled).toBe(false)
    expect(clean(drawer.textContent)).toContain('Objet a 2 sur 4 en réserve')
  })

  it('n\'envoie rien tant que des modifications attendent', async () => {
    const { element: drawer } = await openStore()
    await click(drawer, 'Remplacer l\'objet')
    enqueueMutation({ id: 'x', ts: 1, characterId: SHEET_ID, endpoint: `${URL}/spells`, method: 'PUT', dedupeKey: 'other' })
    await click(getDialog(), 'Créer : Objet b')
    expect(calls).not.toContainEqual({ itemId: 22 })
    expect(readQueue(SHEET_ID)).toHaveLength(1)
  })
})

describe('bonus de l\'objet', () => {
  const setBonuses = (...values: object[]) => {
    itemEffects = values.map(value => ({ type: 'store_item_bonus', value }))
  }
  const DAMAGE = { kind: 'damage', sides: 6, damageType: 'fire' }
  const getRolls = () => (useState<{ label: string, rolls: number[], modifier: number }[]>('dice-toasts').value ?? [])
  const getBonusRolls = () => getRolls().filter(({ label }) => label.includes('Objet a'))

  it('montre ses bonus avec ses points', async () => {
    setBonuses({ kind: 'healing' }, DAMAGE, { kind: 'summon_armor_class' }, { kind: 'no_material', spellName: 'Attaque factice' })
    const { element: drawer } = await openStore()
    const text = clean(drawer.textContent)
    expect(text).toContain('Soins : +2 PV par niveau du sort')
    expect(text).toContain('2d6 feu, une fois par sort')
    expect(text).toContain('+2 à la CA des créatures')
    expect(text).toContain('Attaque factice : sans composante matérielle')
    await click(drawer, 'Vider')
    expect(clean(drawer.textContent)).not.toMatch(/Soins :|2d6|à la CA/)
    expect(clean(drawer.textContent)).toContain('sans composante matérielle')
  })

  it('soins : suit le niveau choisi, sans changer le jet, puis garde celui du lancement', async () => {
    setBonuses({ kind: 'healing' })
    const { element: drawer } = await openCard(await mountSheet(), 'Soin factice')
    expect(clean(drawer.textContent)).toContain('+2 PV à une seule créature')
    ;[...drawer.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(option => option.textContent!.includes('2'))!.click()
    await settle()
    expect(clean(drawer.querySelector('.bonus')!.textContent)).toContain('au niveau 2')
    expect(clean(drawer.querySelector('.bonus')!.textContent)).toContain('+4 PV à une seule créature')

    ;[...drawer.querySelectorAll('button')].find(button => clean(button.textContent).startsWith('Lancer'))!.click()
    await settle()
    expect(clean(drawer.querySelector('.bonus__cast')!.textContent)).toContain('dernier lancement au niveau 2')
    expect(clean(drawer.querySelector('.bonus__cast')!.textContent)).toContain('+4 PV')
    expect(getRolls()).toMatchObject([{ rolls: [expect.any(Number), expect.any(Number)], modifier: 0 }])
  })

  it('dégâts : un jet à part après le lancement, une seule fois, avec les points du lancement', async () => {
    setBonuses(DAMAGE)
    const wrapper = await mountSheet()
    const { element: drawer } = await openCard(wrapper, 'Soin factice')
    expect(getButton(drawer, 'Lancer 2d6 feu')).toBeUndefined()
    const cast = async () => {
      [...drawer.querySelectorAll('button')].find(button => clean(button.textContent).startsWith('Lancer') && !button.closest('.bonus'))!.click()
      await settle()
    }
    await cast()
    expect(getBonusRolls()).toEqual([])

    await openCard(wrapper, 'Réceptacle factice')
    await click(wrapper.get('aside.drawer').element, 'Vider')
    const again = (await openCard(wrapper, 'Soin factice')).element
    await click(again, 'Lancer 2d6 feu')
    expect(getBonusRolls()).toMatchObject([{ label: 'Soin factice — Objet a', rolls: [expect.any(Number), expect.any(Number)] }])
    expect(getButton(again, 'Lancer 2d6 feu')).toBeUndefined()
    expect(clean(again.textContent)).toContain('déjà lancés')

    // Cast again, now that the object is empty.
    await cast()
    expect(again.querySelector('.bonus')).toBeNull()
    expect(getBonusRolls()).toHaveLength(1)
    expect(calls).toEqual([{ featureId: STORE, currentUses: 0 }])
  })

  it('dégâts : double ses dés si l\'attaque est critique, et chaque lancement permet un jet', async () => {
    setBonuses(DAMAGE)
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.999)
    try {
      const { element: drawer } = await openCard(await mountSheet(), 'Attaque factice')
      for (const expected of [1, 2]) {
        [...drawer.querySelectorAll('button')].find(button => clean(button.textContent).startsWith('Lancer') && !button.closest('.bonus'))!.click()
        await settle()
        await click(drawer, 'Lancer 2d6 feu')
        expect(getBonusRolls()).toHaveLength(expected)
        expect(getBonusRolls().at(-1)!.rolls).toHaveLength(4)
      }
    } finally {
      random.mockRestore()
    }
  })

  it.each(['Tour factice', 'Vigueur factice'])('rien pour « %s » : sort mineur, ou PV temporaires', async (name) => {
    setBonuses({ kind: 'healing' }, ...(name === 'Tour factice' ? [DAMAGE] : []))
    const { element: drawer } = await openCard(await mountSheet(), name)
    ;[...drawer.querySelectorAll('button')].find(button => clean(button.textContent).startsWith('Lancer'))!.click()
    await settle()
    expect(drawer.querySelector('.bonus')).toBeNull()
  })

  it.each([[true, 1], [false, 0]])('composante matérielle : équipé = %s', async (equipped, count) => {
    setBonuses({ kind: 'no_material', spellName: 'Attaque factice' })
    inventory[0]!.equipped = equipped
    held = 0
    const { element: drawer } = await openCard(await mountSheet(), 'Attaque factice')
    expect(clean(drawer.textContent).split('Sans composante matérielle').length - 1).toBe(count)
  })

  it('un objet inerte ne donne rien, et l\'inventaire ne le dit pas actif', async () => {
    setBonuses({ kind: 'healing' }, DAMAGE)
    inventory = [entryRow(11, 'a', { equipped: true })]
    const wrapper = await openItem('Objet a')
    expect(wrapper.find('.effects').exists()).toBe(false)
    const { element: drawer } = await openCard(await mountSheet(), 'Soin factice')
    expect(drawer.querySelector('.bonus')).toBeNull()
  })
})

describe('inventaire', () => {
  it('l\'objet actif montre ses points, s\'équipe et garde sa quantité', async () => {
    const wrapper = await openItem('Objet a')
    expect(clean(wrapper.get('button.item-row').text())).toContain('Actif')
    const drawer = wrapper.get('aside.drawer').element
    expect(clean(drawer.textContent)).toContain('2 sur 4 en réserve')
    expect(drawer.querySelector('.manage input')).toBeNull()

    await click(drawer, 'Ranger')
    expect(calls).toEqual([{ equipped: false }])
    expect(getButton(drawer, 'Stocker')!.disabled).toBe(true)
    await click(drawer, 'Équiper')
    expect(getButton(drawer, 'Stocker')!.disabled).toBe(false)
  })

  it('retirer l\'objet actif prévient des points perdus, sans autre écriture', async () => {
    const wrapper = await openItem('Objet a')
    await click(wrapper.get('aside.drawer').element, 'Retirer')
    expect(clean(getDialog().textContent)).toContain('Les 2 points stockés seront perdus.')
    await click(getDialog(), 'Retirer')
    expect(calls).toEqual(['delete'])
  })

  it('un objet inerte ne stocke rien et ne s\'équipe pas, mais peut se ranger', async () => {
    inventory = [entryRow(11, 'a')]
    const wrapper = await openItem('Objet a')
    expect(clean(wrapper.get('button.item-row').text())).toContain('Inerte')
    const drawer = wrapper.get('aside.drawer').element
    expect(clean(drawer.textContent)).toContain('Cet objet est inerte')
    expect(drawer.querySelector('.store')).toBeNull()
    expect(getButton(drawer, 'Équiper')).toBeUndefined()
  })

  it('un objet inerte resté équipé peut être rangé', async () => {
    inventory = [entryRow(11, 'a', { equipped: true })]
    const wrapper = await openItem('Objet a')
    await click(wrapper.get('aside.drawer').element, 'Ranger')
    expect(calls).toEqual([{ equipped: false }])
    expect(getButton(wrapper.get('aside.drawer').element, 'Équiper')).toBeUndefined()
  })

  it('un objet ordinaire n\'a pas d\'état de plus', async () => {
    inventory = [entryRow(11, 'other')]
    const wrapper = await openItem('Objet other')
    expect(clean(wrapper.get('button.item-row').text())).not.toMatch(/Actif|Inerte/)
    expect(wrapper.find('.store').exists()).toBe(false)
  })
})
