import { describe, it, expect } from 'vitest'
import { computed, defineComponent, h, ref, toRef } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { useUnconsciousEndings } from '../../app/composables/character/useUnconsciousEndings'
import { useCharacterSheet } from '../../app/composables/useCharacterSheet'
import { barbareFeatures } from '../../server/db/seeds/data/barbare'
import { classSheet, featureRow, named } from '../fixtures/classSheet'

const BARBARIAN = 1

// `useFetch` met l'inventaire en cache par URL : une fiche (donc des endpoints) par montage.
let sheetSeq = 9400
const nextSheetId = () => {
  const id = ++sheetSeq
  registerEndpoint(`/api/character_sheets/${id}/inventory`, () => [])
  registerEndpoint(`/api/character_sheets/${id}/backgrounds`, () => [])
  registerEndpoint(`/api/character_sheets/${id}/spells`, () => [])
  registerEndpoint(`/api/character_sheets/${id}/features`, { method: 'PUT', handler: () => ({ success: true }) })
  return id
}

const barbarian = (level: number, active: boolean, extra: Record<string, unknown> = {}) =>
  classSheet(nextSheetId(), 'Barbare', BARBARIAN, level, [featureRow(named(barbareFeatures, 'Rage'), BARBARIAN, { active })], {
    currentHp: 30, temporaryHp: 0, deathSaveSuccesses: 0, deathSaveFailures: 0, ...extra,
  })

const tick = () => new Promise(r => setTimeout(r, 30))
describe('sorts interdits en rage', () => {
  it.each([true, false])('rage active : %s', async (active) => {
    let warning!: ReturnType<typeof useCharacterSheet>['spellcastingBlockedWarning']
    const cs = barbarian(5, active)
    cs.classes.push({ classId: 2, level: 5, isMain: false, class: { name: 'Magicien', spellcastingAbility: 'int' }, subclass: null })
    await mountSuspended(defineComponent({
      setup() {
        warning = useCharacterSheet(ref(cs)).spellcastingBlockedWarning
        return () => h('div')
      },
    }))
    if (active) expect(warning.value).toContain('Rage : vous ne pouvez ni lancer de sorts ni vous concentrer sur eux.')
    else expect(warning.value).toBeNull()
  })
})

describe('Fiche — la rage prend fin à l\'inconscience', () => {
  let toggleCondition: (condition: 'unconscious') => void
  const Harness = defineComponent({
    props: { characterSheet: { type: Object, required: true } },
    setup(props) {
      const sheet = toRef(props, 'characterSheet') as never
      const layers = useCharacterSheet(sheet)
      toggleCondition = layers.toggleCondition
      useUnconsciousEndings(sheet, {
        unconscious: computed(() => layers.isDying.value || layers.activeConditions.value.includes('unconscious')),
        ending: layers.featuresEndingWhenUnconscious,
      })
      return () => h('div')
    },
  })

  it('tomber à 0 PV met fin à la rage', async () => {
    const cs = barbarian(5, true)
    await mountSuspended(Harness, { props: { characterSheet: cs } })
    await tick()
    expect(cs.features[0].active).toBe(true)

    cs.currentHp = 0
    await flushPromises()
    await tick()

    expect(cs.features[0].active).toBe(false)
  })

  it('l\'état Inconscient aussi, sans toucher aux PV', async () => {
    const cs = barbarian(5, true)
    await mountSuspended(Harness, { props: { characterSheet: cs } })
    await tick()

    toggleCondition('unconscious')
    await flushPromises()
    await tick()

    expect(cs.features[0].active).toBe(false)
    toggleCondition('unconscious')
  })

  it('une fiche déjà à 0 PV au chargement n\'est pas touchée : seule la chute y met fin', async () => {
    const cs = barbarian(5, true, { currentHp: 0 })
    await mountSuspended(Harness, { props: { characterSheet: cs } })
    await tick()

    expect(cs.features[0].active).toBe(true)
  })
})
