import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { clearNuxtData } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { useOfflineSync } from '../../app/composables/useOfflineSync'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

const SHEET_ID = 9401
const URL = `/api/character_sheets/${SHEET_ID}`

let stored: Record<string, unknown>
const events: string[] = []
const puts: Record<string, unknown>[] = []

const buildSheet = (over: Record<string, unknown> = {}) => ({
  id: SHEET_ID,
  name: 'Ambroise',
  updatedAt: '2026-11-22T10:00:00.000Z',
  hpBase: 20,
  currentHp: 14,
  temporaryHp: 5,
  exhaustionLevel: 0,
  deathSaveSuccesses: 0,
  deathSaveFailures: 0,
  concentratingSpellId: null,
  concentratingOn: null,
  baseAbilityScores: [{ abilityId: 'dex', value: 14 }],
  classes: [{ classId: 1, level: 3, isMain: true, class: { name: 'Occultiste', hitDice: '1d8' } }],
  features: [],
  proficiencyOverrides: [],
  abilityScoreImprovements: [],
  temporaryEffects: [],
  species: null,
  preferences: null,
  owner: { id: 1, name: 'PM', preferences: null },
  ...over,
})

registerEndpoint(URL, () => {
  events.push('get')
  return stored
})
registerEndpoint(URL, {
  method: 'PUT',
  handler: async (event) => {
    const body = await readBody(event)
    puts.push(body)
    events.push('put')
    stored = body
    return body
  },
})
for (const part of ['inventory', 'backgrounds', 'spells', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])

beforeEach(() => {
  // Every test fetches the same URL: without a purge, `useFetch` would serve the previous test's sheet.
  clearNuxtData()
  stored = buildSheet()
  events.length = 0
  puts.length = 0
  navigateToMock.mockReset()
  // Mounting with `route` also calls navigateTo, with an object: only the sheet's own string paths count.
  navigateToMock.mockImplementation((to: unknown) => {
    if (typeof to === 'string') events.push(`navigate ${to}`)
  })
  useOfflineSync().conflicts.value = []
})

enableAutoUnmount(afterEach)

const getNavigations = () => events.filter(event => event.startsWith('navigate'))

const mountNew = (query = '') => mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}${query}` })

describe('nouvelle fiche — coquille', () => {
  it('la tranche liste les six vues et le retour aux personnages, la vue courante marquée', async () => {
    const wrapper = await mountNew('?view=inventory')

    const nav = wrapper.get('nav')
    const labels = nav.findAll('a').map(link => link.text())
    expect(labels).toEqual(['En jeu', 'Personnage', 'Inventaire', 'Grimoire', 'Notes', 'Réglages', 'Personnages'])
    expect(nav.get('[aria-current="page"]').text()).toBe('Inventaire')
    expect(nav.get('[aria-label^="Sauvegarde"]').attributes('aria-label')).toBe('Sauvegarde : enregistré')
  })

  it('le rail montre le personnage : nom, classe, PV et effets en cours', async () => {
    stored = buildSheet({
      temporaryEffects: [{ id: 'b', name: 'Bénédiction', active: true, effects: [], countdown: { rounds: 10, remaining: 3 } }],
    })
    const wrapper = await mountNew()

    const rail = wrapper.get('aside')
    expect(rail.text()).toContain('Ambroise')
    expect(rail.text()).toContain('Occultiste · niv. 3')
    expect(rail.text()).toContain('14')
    expect(rail.text()).toContain('+5 temp.')
    expect(rail.text()).toContain('Bénédiction')
    expect(rail.text()).toContain('3 rounds')
  })

  it('au toucher, l\'indicateur détaille l\'état et propose l\'action utile', async () => {
    const wrapper = await mountNew()
    useOfflineSync().pendingCount.value = 3
    await flushPromises()

    await wrapper.get('[aria-label^="Sauvegarde"]').trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('3 changements en attente')
    expect(document.body.textContent).toContain('Envoyer maintenant')
    useOfflineSync().pendingCount.value = 0
  })

  it('un conflit sur ce personnage affiche le bandeau', async () => {
    const wrapper = await mountNew()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    useOfflineSync().conflicts.value = [SHEET_ID]
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('Conflit de synchronisation')
  })
})

describe('ancien choix de design', () => {
  it.each([true, false])('enregistré (%s), il n\'est ni suivi ni compté dans les Réglages', async (newSheet) => {
    stored = buildSheet({ preferences: { newSheet } })
    const wrapper = await mountNew('?view=settings')
    expect(getNavigations()).toEqual([])
    expect(wrapper.findAll('dd').at(-1)!.text()).toBe('Ceux du compte')
  })
})
