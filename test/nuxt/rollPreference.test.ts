import { describe, it, expect, afterEach, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import type { VueWrapper } from '@vue/test-utils'
import SheetRollPanel from '../../app/components/sheet/SheetRollPanel.vue'
import RollTablePanel from '../../app/components/spells/RollTablePanel.vue'
import { idlePending, rollEngineKey, type RollEngine } from '../../app/composables/character/useCharacterRolls'
import { useDiceRoller } from '../../app/composables/useDiceRoller'
import { baseScores, mountSheet } from './fixtures/mountSheet'

// Préférence « lancer les dés dans l'application » (D18 : fiche ?? compte ?? défaut) : désactivée, plus aucun jet ni toast, et les
// jets qui écrivent un état (jets contre la mort, table aléatoire, initiative) acceptent le résultat lancé à la table.

afterEach(() => vi.restoreAllMocks())

// Le moteur que la page fournit : seul `rollsEnabled` varie.
const engineOf = (enabled: boolean): RollEngine => ({
  characterId: undefined,
  policy: () => ({ sources: [], rerollOn: null, minimum: null, critFrom: 20, autoFail: [] }),
  situations: computed(() => []),
  criticalExtraDice: computed(() => 0),
  pending: ref(idlePending()),
  rollsEnabled: computed(() => enabled),
})
const rollsOff = { provide: { [rollEngineKey as symbol]: engineOf(false) } }

const buttonWith = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').find(b => b.text().includes(text))

describe('préférence de la fiche — fiche ?? compte ?? défaut codé', () => {
  const scores = baseScores(10, 10, 10, 10)
  const rollsEnabled = async (scenario: { preferences?: { diceRolls?: boolean } | null, ownerPreferences?: { diceRolls?: boolean } | null }) =>
    (await mountSheet({ scores, ...scenario })).rollEngine.rollsEnabled.value

  it('activés par défaut', async () => {
    expect(await rollsEnabled({})).toBe(true)
  })

  it('une fiche qui n\'a rien tranché suit le compte', async () => {
    expect(await rollsEnabled({ ownerPreferences: { diceRolls: false } })).toBe(false)
    expect(await rollsEnabled({ ownerPreferences: { diceRolls: true } })).toBe(true)
  })

  it('la fiche l\'emporte sur le compte, dans les deux sens', async () => {
    expect(await rollsEnabled({ preferences: { diceRolls: true }, ownerPreferences: { diceRolls: false } })).toBe(true)
    expect(await rollsEnabled({ preferences: { diceRolls: false }, ownerPreferences: { diceRolls: true } })).toBe(false)
  })

  it('basculer écrit sur la fiche, « défaut du compte » efface la clé et rend la main au compte', async () => {
    const s = await mountSheet({ scores, ownerPreferences: { diceRolls: true } })

    s.setPreference('diceRolls', false)
    expect(s.ownPreferences.value).toEqual({ diceRolls: false })
    expect(s.rollEngine.rollsEnabled.value).toBe(false)

    s.setPreference('diceRolls', null)
    expect(s.ownPreferences.value).toBeNull()
    expect(s.rollEngine.rollsEnabled.value).toBe(true)
  })
})

describe('useDiceRoller — jets désactivés', () => {
  const mountRoller = async (engine: RollEngine) => {
    let api!: ReturnType<typeof useDiceRoller>
    await mountSuspended(defineComponent({
      setup() {
        api = useDiceRoller(engine)
        return () => h('div')
      },
    }))
    api.toasts.value = []
    return api
  }

  it('ne lance aucun dé, n\'affiche rien et ne garde rien', async () => {
    const random = vi.spyOn(Math, 'random')
    const api = await mountRoller(engineOf(false))
    const before = api.history.entries.value.length

    expect(api.roll('Sagesse', 3, 20, 1, { d20: { type: 'check', ability: 'wis' } })).toBe(0)
    expect(random).not.toHaveBeenCalled()
    expect(api.toasts.value).toEqual([])
    expect(api.history.entries.value).toHaveLength(before)
  })

  it('activés, le jet se fait', async () => {
    const api = await mountRoller(engineOf(true))
    expect(api.roll('d6', 0, 6)).toBeGreaterThan(0)
    expect(api.toasts.value).toHaveLength(1)
  })
})

describe('panneau de jets', () => {
  it.each([true, false])('son bouton suit la préférence (jets activés : %s)', async (enabled) => {
    const wrapper = await mountSuspended(SheetRollPanel, { global: { provide: { [rollEngineKey as symbol]: engineOf(enabled) } } })
    expect(wrapper.find('button.trigger').exists()).toBe(enabled)
  })
})

describe('RollTablePanel sans jet de l\'application', () => {
  const table = {
    name: 'Table test',
    die: 4,
    entries: [
      { min: 1, max: 2, text: 'Effet bas' },
      { min: 3, max: 4, text: 'Effet haut' },
    ],
  }
  const highlighted = (wrapper: VueWrapper) =>
    wrapper.findAll('li').filter(li => li.attributes('aria-current') === 'true').map(li => li.text())

  it('le résultat saisi surligne la ligne, comme un jet', async () => {
    const wrapper = await mountSuspended(RollTablePanel, { props: { table }, global: rollsOff })
    expect(buttonWith(wrapper, 'Lancer le d4')).toBeUndefined()

    await wrapper.find('input[aria-label="Résultat du d4"]').setValue('3')
    await buttonWith(wrapper, 'Voir le résultat')!.trigger('click')
    expect(highlighted(wrapper)).toEqual(['3-4Effet haut'])

    await wrapper.find('input[aria-label="Résultat du d4"]').setValue('1')
    await buttonWith(wrapper, 'Voir le résultat')!.trigger('click')
    expect(highlighted(wrapper)).toEqual(['1-2Effet bas'])
    expect(wrapper.findAll('li')[1]!.classes()).toContain('bg-elevated')
  })

  it('un résultat hors du dé ne se valide pas', async () => {
    const wrapper = await mountSuspended(RollTablePanel, { props: { table }, global: rollsOff })
    await wrapper.find('input[aria-label="Résultat du d4"]').setValue('5')
    expect(buttonWith(wrapper, 'Voir le résultat')!.attributes('disabled')).toBeDefined()
  })
})
