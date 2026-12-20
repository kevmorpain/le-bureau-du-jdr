import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { clearNuxtData } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { useCombatTracker } from '../../app/composables/character/useCombatTracker'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { abilityScores, featureRow, named } from '../fixtures/classSheet'

// The auth middleware would redirect to the login page and drop the sheet id from the route.
mockNuxtImport('navigateTo', () => vi.fn())

const SHEET_ID = 9411
const URL = `/api/character_sheets/${SHEET_ID}`
const MONK_ID = 8

const ki = featureRow(named(moineFeatures, 'Ki'), MONK_ID)
const rows = [ki, featureRow(named(moineFeatures, 'Frappe étourdissante'), MONK_ID), featureRow(named(moineFeatures, 'Arts martiaux'), MONK_ID)]

const featurePuts: unknown[] = []

registerEndpoint(URL, () => ({
  id: SHEET_ID,
  name: 'Liang',
  ruleset: '5',
  updatedAt: '2026-12-19T10:00:00.000Z',
  hpBase: 38,
  currentHp: 38,
  temporaryHp: 0,
  exhaustionLevel: 0,
  deathSaveSuccesses: 0,
  deathSaveFailures: 0,
  concentratingSpellId: null,
  concentratingOn: null,
  baseAbilityScores: abilityScores({ dex: 18, wis: 16 }),
  classes: [{ classId: MONK_ID, level: 5, isMain: true, class: { name: 'Moine', hitDice: '1d8' }, subclass: null }],
  features: rows,
  spellSlots: [],
  proficiencyOverrides: [],
  abilityScoreImprovements: [],
  temporaryEffects: [],
  species: null,
  preferences: null,
  owner: { id: 1, name: 'PM', preferences: null },
}))
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint(`${URL}/features`, {
  method: 'PUT',
  handler: async (event) => {
    featurePuts.push(await readBody(event))
    return { ok: true }
  },
})
for (const part of ['spells', 'inventory', 'backgrounds', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])

beforeEach(() => {
  clearNuxtData()
  featurePuts.length = 0
  localStorage.clear()
})

const mountPage = async () => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}` })
  await flushPromises()
  return wrapper
}

const cardOf = (wrapper: Awaited<ReturnType<typeof mountPage>>, name: string) =>
  wrapper.findAll('button.play-card').find(card => card.find('.play-card__name').text() === name)!

describe('nouvelle fiche — moine en jeu', () => {
  it('les dépenses qui sont des actions bonus ont leur carte ; le Ki et Frappe étourdissante n\'en ont pas', async () => {
    const wrapper = await mountPage()
    expect(wrapper.findAll('.play-card__name').map(name => name.text())).toEqual(['Mains nues', 'Défense patiente', 'Déluge de coups', 'Déplacement aérien'])
    expect(cardOf(wrapper, 'Défense patiente').text()).toContain('Esquiver')
    expect(cardOf(wrapper, 'Déluge de coups').text()).toContain('Après Attaquer')
  })

  it('la carte paie 1 ki et coche l\'action bonus', async () => {
    useCombatTracker(SHEET_ID).start({ total: 12, natural: 10 })
    const wrapper = await mountPage()
    await cardOf(wrapper, 'Défense patiente').trigger('click')
    await wrapper.get('aside.drawer').findAll('button').find(button => button.text().startsWith('Utiliser'))!.trigger('click')
    await vi.waitFor(() => expect(featurePuts).toEqual([[{ featureId: ki.featureId, currentUses: 1 }]]))
    expect(useCombatTracker(SHEET_ID).usedActions.value.bonus_action).toBe(true)
  })

  it('en combat, Déluge de coups attend l\'action Attaquer', async () => {
    const tracker = useCombatTracker(SHEET_ID)
    tracker.start({ total: 12, natural: 10 })
    const wrapper = await mountPage()
    expect(cardOf(wrapper, 'Déluge de coups').classes()).toContain('play-card--spent')
    expect(cardOf(wrapper, 'Défense patiente').classes()).not.toContain('play-card--spent')

    await cardOf(wrapper, 'Déluge de coups').trigger('click')
    const use = () => wrapper.get('aside.drawer').findAll('button').find(button => button.text().startsWith('Utiliser'))!
    expect(use().attributes('disabled')).toBeDefined()
    expect(use().text()).toContain('Après Attaquer')

    tracker.recordAttack('action', 2)
    await flushPromises()
    expect(cardOf(wrapper, 'Déluge de coups').classes()).not.toContain('play-card--spent')
    expect(use().attributes('disabled')).toBeUndefined()
  })

  it('mains nues : le dé d\'arts martiaux, et l\'attaque bonus après l\'action Attaquer', async () => {
    const tracker = useCombatTracker(SHEET_ID)
    tracker.start({ total: 12, natural: 10 })
    const wrapper = await mountPage()
    expect(cardOf(wrapper, 'Mains nues').text()).toContain('1d6 + 4 contondant')

    await cardOf(wrapper, 'Mains nues').trigger('click')
    const action = (label: string) => wrapper.get('aside.drawer').findAll('button').find(button => button.text().startsWith(label))!
    expect(action('Attaque bonus').attributes('disabled')).toBeDefined()

    await action('Attaquer').trigger('click')
    await flushPromises()
    expect(action('Attaque bonus').attributes('disabled')).toBeUndefined()
    await action('Attaque bonus').trigger('click')
    await flushPromises()
    expect(tracker.usedActions.value.bonus_action).toBe(true)
    expect(action('Attaque bonus').attributes('disabled')).toBeDefined()
  })
})
