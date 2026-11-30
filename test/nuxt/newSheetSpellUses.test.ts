import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { clearNuxtData, useState } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { useRest } from '../../app/composables/useRest'
import { useRestRecap } from '../../app/composables/character/useRestRecap'
import { readQueue } from '../../app/utils/offlineQueue'
import type { SpellGrant } from '../../shared/rules/spellGrants'
import { abilityScores } from '../fixtures/classSheet'

mockNuxtImport('navigateTo', () => vi.fn())

const SHEET_ID = 7800
const URL = `/api/character_sheets/${SHEET_ID}`
const TRAIT = 1
const SPELL = { first: 10, second: 11 }

let spellUses: { characterSheetId: number, featureId: number, spellId: number, used: number }[] | undefined
let spells: unknown[]
let features: unknown[]
let usePuts: unknown[]
let slotPuts: { slotType: string, used: number }[][]
let isRefused: boolean

const getSheet = () => ({
  id: SHEET_ID, name: 'Drow', ruleset: '5', updatedAt: '2026-11-30T10:00:00.000Z', backgroundId: null,
  hpBase: 30, currentHp: 10, temporaryHp: 0, exhaustionLevel: 0, deathSaveSuccesses: 0, deathSaveFailures: 0,
  concentratingSpellId: null, concentratingOn: null, currentHitDie: [],
  baseAbilityScores: abilityScores({ int: 12, cha: 18, wis: 14 }),
  classes: [{
    classId: 1, level: 5, isMain: true, subclass: null,
    class: { name: 'Classe', hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'wis', subclassLevel: 3, allowsMulticlass: true,
      spellRules: { learning: 'prepared', cantripsKnown: Array(20).fill(0), ritualCasting: 'none', preparedLevelDivisor: 1 },
    },
  }],
  features, spellUses, proficiencyOverrides: [], abilityScoreImprovements: [], temporaryEffects: [],
  spellSlots: [
    { slotType: 'spellcasting', slotLevel: 1, total: 2, used: 0, created: 0 },
    { slotType: 'pact_magic', slotLevel: 3, total: 2, used: 0, created: 0 },
  ],
  species: { id: 1, name: 'Elfe', size: 'M', speed: 9, creatureTypes: ['humanoid'], speciesFeatures: [] },
  preferences: null, owner: { id: 1, name: 'PM', preferences: null },
})

const createSpell = (id: number, name: string, grant: Partial<SpellGrant>, over: Record<string, unknown> = {}) => ({
  characterSheetId: SHEET_ID, spellId: id, classId: null, isKnown: true, isPrepared: false, source: 'species', alwaysPrepared: false, freeCast: false,
  isGrantOnly: true, grants: [{ featureId: TRAIT, name: 'Magie', abilities: ['cha'], castLevel: 1, uses: { kind: 'spell', max: 1 }, slotUse: 'none', ...grant }],
  spell: {
    id, name, level: 1, castingTime: '1 action', range: 9, isTouch: false, rangeLabel: null, components: ['V'], material: null,
    ritual: false, concentration: false, duration: 'Instantanée', description: null, dc: null, attackType: null, areaOfEffect: null,
    damages: [{ damage_type: 'fire', damage_at_slot_level: { 1: '2d10', 2: '3d10', 3: '4d10' } }], heal: null, multiAttack: null, rollTableId: null, school: { name: 'Evocation' },
  },
  ...over,
})

registerEndpoint(URL, () => getSheet())
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint(`${URL}/spells`, () => spells)
registerEndpoint(`${URL}/rest`, { method: 'POST', handler: () => ({ success: true }) })
registerEndpoint(`${URL}/spell-uses`, {
  method: 'PUT',
  handler: async (event) => {
    if (isRefused) throw createError({ statusCode: 422 })
    usePuts.push(await readBody(event))
    return { success: true }
  },
})
registerEndpoint(`${URL}/spell-slots`, {
  method: 'PUT',
  handler: async (event) => {
    slotPuts.push(await readBody(event))
    return { success: true }
  },
})
registerEndpoint(`${URL}/backgrounds`, () => [])
for (const part of ['inventory', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])
registerEndpoint('/api/spells', () => [])

const setOnline = (isOnline: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(isOnline)
  window.dispatchEvent(new Event(isOnline ? 'online' : 'offline'))
}

const mounted: VueWrapper[] = []

beforeEach(() => {
  clearNuxtData()
  localStorage.clear()
  setOnline(true)
  spellUses = []
  features = []
  spells = [createSpell(SPELL.first, 'Premier sort', { castLevel: 2 }), createSpell(SPELL.second, 'Second sort', {})]
  usePuts = []
  slotPuts = []
  isRefused = false
  useState('dice-toasts').value = []
})
afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  localStorage.clear()
  vi.restoreAllMocks()
})

// What follows a save waits for the answer of the server: flushing promises is not enough.
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
    await flushPromises()
  }
}
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const openSpell = async (name: string) => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}` })
  mounted.push(wrapper)
  await settle()
  await wrapper.findAll('.play-card').find(card => clean(card.text()).includes(name))!.trigger('click')
  await settle()
  return wrapper
}
const getOptions = (wrapper: VueWrapper) => wrapper.findAll('aside.drawer [role="radio"]').map(option => clean(option.text()))
const getCastButton = (wrapper: VueWrapper) =>
  wrapper.findAll('aside.drawer button').find(button => clean(button.text()).startsWith('Lancer'))!
const cast = async (wrapper: VueWrapper) => {
  await getCastButton(wrapper).trigger('click')
  await settle()
}

describe('lancement d\'un sort donné', () => {
  it('se fait au niveau et avec la caractéristique du trait, sans emplacement, une fois par sort', async () => {
    const wrapper = await openSpell('Premier sort')
    expect(getOptions(wrapper)).toHaveLength(1)
    expect(getOptions(wrapper)[0]).toContain('Magie · niveau 2')
    expect(getOptions(wrapper)[0]).toContain('DD 15 · Cha')
    expect(clean(wrapper.get('aside.drawer').text())).not.toContain('2d10')
    await cast(wrapper)
    expect(usePuts).toEqual([{ featureId: TRAIT, spellId: SPELL.first, used: 1 }])
    expect(getCastButton(wrapper).attributes('disabled')).toBeDefined()

    await wrapper.findAll('.play-card').find(card => card.text().includes('Second sort'))!.trigger('click')
    await settle()
    expect(getCastButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('n\'est pas dépensé si le serveur le refuse', async () => {
    isRefused = true
    const wrapper = await openSpell('Premier sort')
    await cast(wrapper)
    expect(getCastButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(useState<unknown[]>('dice-toasts').value).toEqual([])
  })

  it('s\'ajoute aux emplacements quand le trait les permet, même sans préparation', async () => {
    spells = [createSpell(SPELL.first, 'Premier sort', { slotUse: 'optional' }, { classId: 1, source: null, isGrantOnly: false })]
    const options = getOptions(await openSpell('Premier sort'))
    expect(options).toHaveLength(3)
    expect(options[0]).toContain('Magie · niveau 1')
  })

  it('appris par une classe mais pas préparé, garde seulement le lancement du trait ; préparé, il a aussi les emplacements', async () => {
    const learned = (isPrepared: boolean) => [createSpell(SPELL.first, 'Premier sort', {}, { classId: 1, source: null, isGrantOnly: false, isPrepared })]
    spells = learned(false)
    expect(getOptions(await openSpell('Premier sort'))).toHaveLength(1)
    clearNuxtData()
    spells = learned(true)
    expect(getOptions(await openSpell('Premier sort'))).toHaveLength(3)
  })

  it('à volonté, ne dépense rien', async () => {
    spells = [createSpell(SPELL.first, 'Premier sort', { uses: { kind: 'at_will' } }, { source: 'invocation' })]
    const wrapper = await openSpell('Premier sort')
    expect(getOptions(wrapper)).toHaveLength(1)
    await cast(wrapper)
    expect(getCastButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(usePuts).toEqual([])
    expect(useState<unknown[]>('dice-toasts').value).toHaveLength(1)
  })

  it('d\'une manifestation qui l\'exige, dépense aussi un emplacement de pacte, à son niveau', async () => {
    spells = [createSpell(SPELL.first, 'Premier sort', { slotUse: 'required' }, { source: 'invocation' })]
    const wrapper = await openSpell('Premier sort')
    expect(getOptions(wrapper)).toHaveLength(1)
    expect(getOptions(wrapper)[0]).toContain('Magie · pacte niv. 3')
    await cast(wrapper)
    expect(usePuts).toEqual([{ featureId: TRAIT, spellId: SPELL.first, used: 1 }])
    await vi.waitFor(() => expect(slotPuts.at(-1)?.find(slot => slot.slotType === 'pact_magic')).toMatchObject({ used: 1 }), { timeout: 2000 })
    expect(getCastButton(wrapper).attributes('disabled')).toBeDefined()
  })

  it('d\'un rituel du Livre des secrets anciens, s\'ajoute au rituel sans ouvrir les emplacements', async () => {
    const base = createSpell(SPELL.first, 'Premier sort', { uses: { kind: 'at_will' } })
    spells = [{ ...base, source: 'book_of_ancient_secrets', classId: 1, spell: { ...base.spell, ritual: true } }]
    const wrapper = await openSpell('Premier sort')
    expect(getOptions(wrapper)).toHaveLength(1)
    expect(wrapper.findAll('aside.drawer button').some(button => clean(button.text()).startsWith('Rituel'))).toBe(true)
  })
})

describe('emplacement de pacte d\'un sort à concentration', () => {
  // The effect that concentration adds to the sheet changes what the slots of the warlock are computed from.
  const fixed = (value: number) => ({ op: 'fixed', value })
  const pactMagic = {
    id: 50, name: 'Magie de pacte', description: null, featureType: 'class_feature', classId: 1, subclassId: null, lineageId: null, levelRequired: 1, tag: null,
    actionType: null, maxUsesFormula: fixed(2), rechargeType: 'short_rest', meta: { type: 'spell_slots', slotLevelFormula: fixed(3) }, rollTableId: null, featureEffects: [],
  }

  it.each([
    ['de la manifestation', { slotUse: 'required' }, { source: 'invocation' }],
    ['ordinaire', { castLevel: null, uses: null, slotUse: 'optional' }, { isGrantOnly: false }],
  ] as [string, Partial<SpellGrant>, Record<string, unknown>][])('%s : il reste dépensé et il est enregistré', async (_, grant, over) => {
    features = [{ characterSheetId: SHEET_ID, featureId: 50, currentUses: 0, active: false, source: 'class', classLevel: null, choices: null, feature: pactMagic }]
    const spell = createSpell(SPELL.first, 'Premier sort', grant, over)
    spells = [{ ...spell, spell: { ...spell.spell, concentration: true, duration: 'Concentration, jusqu\'à 1 minute' } }]
    const wrapper = await openSpell('Premier sort')
    const option = wrapper.findAll('aside.drawer [role="radio"]').find(radio => clean(radio.text()).toLowerCase().includes('pacte'))!
    await option.trigger('click')
    await cast(wrapper)
    await new Promise(resolve => setTimeout(resolve, 800))
    expect(slotPuts.at(-1)?.find(slot => slot.slotType === 'pact_magic')).toMatchObject({ used: 1 })
  })
})

describe('hors ligne', () => {
  it('compte le lancement, le garde après un rechargement et l\'envoie après le repos qui précède', async () => {
    spellUses = undefined
    setOnline(false)
    const wrapper = await openSpell('Premier sort')
    await cast(wrapper)
    expect(getCastButton(wrapper).attributes('disabled')).toBeDefined()
    const getQueue = () => readQueue(SHEET_ID).filter(op => op.endpoint !== URL).map(({ endpoint, body }) => [endpoint.replace(URL, ''), body])
    const usePut = ['/spell-uses', { featureId: TRAIT, spellId: SPELL.first, used: 1 }]
    expect(getQueue()).toContainEqual(usePut)

    mounted.splice(0).forEach(sheet => sheet.unmount())
    clearNuxtData()
    const reloaded = await openSpell('Premier sort')
    expect(getCastButton(reloaded).attributes('disabled')).toBeDefined()

    const sheet = (reloaded.findComponent({ name: 'SheetPlayView' }).props() as { characterSheet: CharacterSheet }).characterSheet
    const slots = { spellcasting: {}, pact_magic: {} }
    const Rest = defineComponent({
      setup: () => ({ ...useRest(ref(sheet) as Ref<CharacterSheet>, ref(slots), () => 30), ...useRestRecap(ref(sheet) as Ref<CharacterSheet>, ref(slots)) }),
      render: () => null,
    })
    const rest = await mountSuspended(Rest)
    mounted.push(rest)
    const { recapFor, longRest } = rest.vm as unknown as ReturnType<typeof useRest> & ReturnType<typeof useRestRecap>
    const row = expect.objectContaining({ label: 'Premier sort · Magie', after: 1, max: 1, regained: 1 })
    expect(recapFor('short')).not.toContainEqual(row)
    expect(recapFor('long')).toContainEqual(row)
    await longRest()
    await settle()
    expect(recapFor('long')).not.toContainEqual(row)
    expect(getCastButton(reloaded).attributes('disabled')).toBeUndefined()

    await cast(reloaded)
    expect(getQueue().slice(-2)).toEqual([['/rest', expect.objectContaining({ type: 'long' })], usePut])
  })
})
