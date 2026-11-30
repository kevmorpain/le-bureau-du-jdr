import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import { clearNuxtData, useState } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { abilityScores } from '../fixtures/classSheet'

// Made-up content only: the real one never enters the repository.

mockNuxtImport('navigateTo', () => vi.fn())

const SHEET_ID = 7700
const URL = `/api/character_sheets/${SHEET_ID}`
const FEATURE = { trait: 1, given: 2, option: 3, pool: 4, reserved: 5, tool: 6, foreign: 7 }
const fixed = (value: number) => ({ op: 'fixed', value })

const feature = (id: number, name: string, over: Record<string, unknown> = {}) => ({
  id, name, description: `Texte de ${name}`, featureType: 'feat', classId: null, subclassId: null, lineageId: null, levelRequired: null, tag: null,
  actionType: null, maxUsesFormula: null, rechargeType: 'long_rest', meta: null, rollTableId: null, featureEffects: [], ...over,
})
const row = (value: ReturnType<typeof feature>, currentUses: number, source: string | null = null) => ({
  characterSheetId: SHEET_ID, featureId: value.id, currentUses, active: false, source, classLevel: null, choices: null, feature: value,
})

let spent: Record<keyof typeof FEATURE, number>
let creatureTypes: string[] | null
let hasMinimum: boolean
let refusedFeature: number | null
let featurePuts: { featureId: number, currentUses: number }[]
let swaps: unknown[]

const trait = feature(FEATURE.trait, 'Trait factice', { featureType: 'species_trait', maxUsesFormula: fixed(2), meta: { grantedSpells: {} } })
const optionOver = {
  featureType: 'class_feature', classId: 1, tag: 'class_option', rechargeType: null, actionType: 'action',
  meta: { cost: { resource: 'spell_points', amount: 3 } },
}

registerEndpoint(URL, () => ({
  id: SHEET_ID, name: 'Personnage factice', ruleset: '5', updatedAt: '2026-11-29T10:00:00.000Z', backgroundId: 40,
  hpBase: 30, currentHp: 10, temporaryHp: 0, exhaustionLevel: 0, deathSaveSuccesses: 0, deathSaveFailures: 0,
  concentratingSpellId: null, concentratingOn: null, currentHitDie: [],
  baseAbilityScores: abilityScores({ int: 12, cha: 18, wis: 14 }),
  classes: [{
    classId: 1, level: 4, isMain: true, subclass: null,
    class: { name: 'Classe factice', hitDice: '1d8', spellcastingType: 'full', spellcastingAbility: 'wis', subclassLevel: 3, allowsMulticlass: true,
      spellRules: { learning: 'known', cantripsKnown: Array(20).fill(0), ritualCasting: 'none', spellsKnown: Array(20).fill(2), anyListSpells: [] },
    },
  }],
  features: [
    row(trait, spent.trait, 'species'),
    row(feature(FEATURE.given, 'Don offert', {
      rollTableId: 60, featureEffects: hasMinimum ? [{ effect: { id: 1, type: 'armor_class_minimum', value: { minimum: 17 } } }] : [],
    }), 0, 'background'),
    row(feature(FEATURE.option, 'Option payante', optionOver), 0),
    row(feature(FEATURE.tool, 'Outil factice', { ...optionOver, actionType: null, meta: null }), 0),
    row(feature(FEATURE.foreign, 'Option d\'ailleurs', { ...optionOver, classId: 99, actionType: null, meta: null }), 0),
    row(feature(FEATURE.pool, 'Réserve factice', { featureType: 'class_feature', classId: 1, maxUsesFormula: fixed(5), meta: { resource: 'spell_points', pool: true } }), spent.pool),
    row(feature(FEATURE.reserved, 'Points réservés', { maxUsesFormula: fixed(2), meta: { resource: 'option_points', pool: true } }), spent.reserved),
  ],
  spellSlots: [{ slotType: 'spellcasting', slotLevel: 1, total: 2, used: 0, created: 0 }], proficiencyOverrides: [], abilityScoreImprovements: [], temporaryEffects: [],
  species: { id: 1, name: 'Espèce factice', size: 'M', speed: 9, creatureTypes, speciesFeatures: [{ speciesId: 1, featureId: FEATURE.trait, feature: trait }] },
  preferences: null, owner: { id: 1, name: 'PM', preferences: null },
}))
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
const givenSpell = {
  characterSheetId: SHEET_ID, spellId: 10, classId: null as number | null, isKnown: true, isPrepared: false, source: 'species' as string | null, alwaysPrepared: false, freeCast: false,
  isGrantOnly: true, grants: [{ featureId: FEATURE.trait, name: 'Trait factice', abilities: ['int', 'cha'], castLevel: 2, uses: { kind: 'feature' }, slotUse: 'none' }],
  spell: {
    id: 10, name: 'Sort donné', level: 1, castingTime: '1 action', range: 0, isTouch: false, rangeLabel: 'À vue', components: ['V'], material: null,
    ritual: false, concentration: false, duration: 'Instantanée', description: null, dc: null, attackType: null as string | null, areaOfEffect: null,
    damages: [{ damage_type: 'fire', damage_at_slot_level: { 1: '1d6', 2: '2d6' } }], heal: null, multiAttack: null, rollTableId: null, school: { name: 'Evocation' },
  },
}
registerEndpoint(`${URL}/spells`, () => [givenSpell, {
  ...givenSpell, spellId: 11, classId: 1, source: null, isGrantOnly: false, spell: { ...givenSpell.spell, id: 11, name: 'Sort partagé', attackType: 'ranged' },
}])
registerEndpoint(`${URL}/features`, {
  method: 'PUT',
  handler: async (event) => {
    const saved = await readBody(event)
    if (saved.some((put: { featureId: number }) => put.featureId === refusedFeature)) throw createError({ statusCode: 422 })
    featurePuts.push(...saved)
    return { success: true }
  },
})
registerEndpoint(`${URL}/backgrounds`, () => [{
  id: 40, name: 'Historique factice', description: 'Texte', skillProficiencies: [], toolProficiencies: [], languageProficiencies: [],
  featureName: '', featureDescription: '', characterSheetId: null, prerequisite: { creatureType: 'fey', isExcluded: false },
}])
registerEndpoint(`${URL}/roll-tables/60`, () => ({ name: 'Table factice', die: 6, entries: [{ min: 1, max: 6, text: 'Résultat factice' }] }))
registerEndpoint(`${URL}/option-swaps`, () => [{ progressionId: 80, featureId: FEATURE.tool, options: [{ id: 99, name: 'Autre outil', description: null }] }])
registerEndpoint(`${URL}/option-swaps`, {
  method: 'POST',
  handler: async (event) => {
    swaps.push(await readBody(event))
    return { success: true }
  },
})
registerEndpoint(`${URL}/spell-slots`, { method: 'PUT', handler: async event => readBody(event) })
for (const part of ['inventory', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])
registerEndpoint('/api/spells', () => [])

const mounted: VueWrapper[] = []

beforeEach(() => {
  clearNuxtData()
  localStorage.clear()
  spent = { trait: 0, given: 0, option: 0, pool: 0, reserved: 0, tool: 0, foreign: 0 }
  creatureTypes = ['humanoid']
  hasMinimum = false
  refusedFeature = null
  featurePuts = []
  swaps = []
  useState('dice-toasts').value = []
})
afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

// What follows a save waits for the answer of the server: flushing promises is not enough.
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
    await flushPromises()
  }
}
const mountSheet = async (query = '') => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}${query}` })
  mounted.push(wrapper)
  await settle()
  return wrapper
}
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const clickText = async (wrapper: VueWrapper, selector: string, text: string) => {
  await wrapper.findAll(selector).find(element => clean(element.text()).includes(text))!.trigger('click')
  await settle()
}

describe('sort donné par un trait', () => {
  it('se lance avec ses utilisations, son niveau et la meilleure caractéristique, sans emplacement', async () => {
    const wrapper = await mountSheet()
    await clickText(wrapper, '.play-card', 'Sort donné')
    const drawer = wrapper.get('aside.drawer')
    expect(clean(drawer.text())).toContain('À vue')
    expect(clean(drawer.text())).toContain('Trait factice · niveau 2')
    expect(clean(drawer.text())).toContain('DD 14 · Cha')
    expect(drawer.findAll('[role="radio"]')).toHaveLength(1)
    await clickText(wrapper, 'aside.drawer button', 'Lancer')
    expect(featurePuts).toEqual([{ featureId: FEATURE.trait, currentUses: 1 }])
  })

  it('appris aussi par la classe, il garde la caractéristique de chaque lancement', async () => {
    const getAttackBonuses = () => (useState<{ modifier: number }[]>('dice-toasts').value ?? []).map(toast => toast.modifier)
    const wrapper = await mountSheet()
    await clickText(wrapper, '.play-card', 'Sort partagé')
    const options = wrapper.findAll('aside.drawer [role="radio"]').map(option => clean(option.text()))
    expect(options).toHaveLength(2)
    expect(options[0]).toContain('DD 14 · Cha')
    expect(options[1]).toContain('DD 12 · Sag')
    await clickText(wrapper, 'aside.drawer button', 'Lancer')
    expect(getAttackBonuses()).toEqual([6])
    await clickText(wrapper, 'aside.drawer [role="radio"]', 'DD 12')
    await clickText(wrapper, 'aside.drawer button', 'Lancer')
    expect(getAttackBonuses().sort()).toEqual([4, 6])
  })

  it('ne se lance plus une fois les utilisations dépensées', async () => {
    spent.trait = 2
    const wrapper = await mountSheet()
    await clickText(wrapper, '.play-card', 'Sort donné')
    expect(wrapper.findAll('aside.drawer button').find(button => clean(button.text()).startsWith('Lancer'))!.attributes('disabled')).toBeDefined()
  })

  it('ne se retire pas du grimoire', async () => {
    const wrapper = await mountSheet('?view=grimoire')
    await clickText(wrapper, '.spell-row', 'Sort donné')
    expect(wrapper.get('aside.drawer').text()).not.toContain('Retirer')
  })
})

describe('capacités de l\'espèce et de l\'historique', () => {
  it('montre une seule fois le trait, avec ses utilisations, et l\'origine du don', async () => {
    spent.trait = 1
    const wrapper = await mountSheet()
    const cards = wrapper.findAll('.play-card').filter(card => card.text().includes('Trait factice'))
    expect(cards).toHaveLength(1)
    await cards[0]!.trigger('click')
    await settle()
    expect(clean(wrapper.get('aside.drawer').text())).toMatch(/1 ?(sur|\/) ?2/)

    const character = await mountSheet('?view=character')
    await clickText(character, '.accordion', 'Don offert')
    expect(clean(character.text())).toContain('Résultat factice')
  })

  it('range avec les dons une option d\'une classe que le personnage n\'a pas', async () => {
    const wrapper = await mountSheet('?view=character')
    const group = wrapper.findAll('div').filter(div => div.find('.accordion').exists() && div.text().includes('Option d\'ailleurs')).at(-2)!
    expect(clean(group.text())).toMatch(/^Don ?Option d'ailleurs/)
  })

  it('prévient si le type de créature ne convient pas ou n\'est pas connu, sans bloquer', async () => {
    const getText = async () => {
      clearNuxtData()
      const wrapper = await mountSheet('?view=character')
      await clickText(wrapper, '.accordion', 'Historique factice')
      return clean(wrapper.text())
    }
    expect(await getText()).toContain('Cet historique demande le type fée')
    creatureTypes = null
    expect(await getText()).toContain('n\'est pas renseigné')
    creatureTypes = ['fey', 'humanoid']
    expect(await getText()).not.toContain('Voyez avec votre MJ')
  })

  it('applique la CA minimale', async () => {
    expect(clean((await mountSheet()).get('.sheet__rail').text())).toContain('10')
    clearNuxtData()
    hasMinimum = true
    expect(clean((await mountSheet()).get('.sheet__rail').text())).toContain('17')
  })
})

describe('points réservés', () => {
  const useOption = async (wrapper: VueWrapper) => {
    await clickText(wrapper, '.play-card', 'Option payante')
    await clickText(wrapper, 'aside.drawer button', 'Utiliser')
  }

  it('partent en premier, puis la réserve complète', async () => {
    await useOption(await mountSheet())
    expect(featurePuts).toEqual([{ featureId: FEATURE.reserved, currentUses: 2 }, { featureId: FEATURE.pool, currentUses: 1 }])
  })

  it('sont rendus si la réserve refuse de compléter', async () => {
    refusedFeature = FEATURE.pool
    await useOption(await mountSheet())
    expect(featurePuts).toEqual([{ featureId: FEATURE.reserved, currentUses: 2 }, { featureId: FEATURE.reserved, currentUses: 0 }])
  })

  it('bloquent l\'option si les deux réserves ne suffisent pas', async () => {
    spent.pool = 5
    const wrapper = await mountSheet()
    await clickText(wrapper, '.play-card', 'Option payante')
    expect(wrapper.findAll('aside.drawer button').find(button => clean(button.text()).startsWith('Utiliser'))!.attributes('disabled')).toBeDefined()
  })
})

describe('option que l\'on peut changer', () => {
  it('envoie le changement', async () => {
    const wrapper = await mountSheet('?view=character')
    await clickText(wrapper, '.accordion', 'Outil factice')
    expect(clean(wrapper.text())).toContain('Autre outil')
    await clickText(wrapper, '.swap button', 'Choisir')
    expect(swaps).toEqual([{ progressionId: 80, fromFeatureId: FEATURE.tool, toFeatureId: 99 }])
  })
})
