import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { clearNuxtData } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import OldSheetPage from '../../app/pages/characters/[id]/legacy.vue'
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

// An old sheet left mounted would re-render during the next test, without its UTooltip stub.
enableAutoUnmount(afterEach)

const getNavigations = () => events.filter(event => event.startsWith('navigate'))

const mountNew = (query = '') => mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}${query}` })

// UTooltip requires a UApp parent, irrelevant here: render its content only.
const mountOld = () => mountSuspended(OldSheetPage, {
  route: `/characters/${SHEET_ID}/legacy`,
  global: { stubs: { UTooltip: { template: '<div><slot /></div>' } } },
})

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

describe('passage d\'une fiche à l\'autre', () => {
  const clickButton = async (wrapper: Awaited<ReturnType<typeof mountNew>>, label: string) => {
    const button = wrapper.findAll('button').find(candidate => candidate.text() === label)
    await button!.trigger('click')
  }

  it('« Ouvrir l\'ancienne fiche » enregistre puis relit la fiche avant de changer de page', async () => {
    const wrapper = await mountNew('?view=settings')
    wrapper.findComponent({ name: 'SheetSettingsView' }).props('characterSheet').name = 'Ambre'
    events.length = 0

    await clickButton(wrapper, 'Ouvrir l\'ancienne fiche')
    await vi.waitFor(() => expect(events).toHaveLength(3))

    expect(puts.at(-1)?.name).toBe('Ambre')
    expect(events).toEqual(['put', 'get', `navigate /characters/${SHEET_ID}/legacy`])
  })

  it('« Nouvelle fiche », dans l\'ancienne, relit la fiche avant d\'ouvrir la nouvelle', async () => {
    const wrapper = await mountOld()
    events.length = 0

    await clickButton(wrapper, 'Nouvelle fiche')
    await vi.waitFor(() => expect(getNavigations()).toHaveLength(1))

    expect(events.slice(-2)).toEqual(['get', `navigate /characters/${SHEET_ID}`])
  })

  it.each([true, false])('un ancien choix de design enregistré (%s) ne renvoie plus l\'ancienne fiche ailleurs', async (newSheet) => {
    stored = buildSheet({ preferences: { newSheet }, owner: { id: 1, name: 'PM', preferences: { newSheet } } })
    await mountOld()
    expect(getNavigations()).toEqual([])
  })

  it('ni la nouvelle, dont les Réglages ne le comptent pas', async () => {
    stored = buildSheet({ preferences: { newSheet: false } })
    const wrapper = await mountNew('?view=settings')
    expect(getNavigations()).toEqual([])
    expect(wrapper.findAll('dd').at(-1)!.text()).toBe('Ceux du compte')
  })
})
