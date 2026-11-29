import { describe, it, expect } from 'vitest'
import { defineComponent, h, provide, ref, type Component, type Ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import StepClass from '../../app/components/character_builder/StepClass.vue'
import LevelUpStepFeatures from '../../app/components/level_up/LevelUpStepFeatures.vue'
import { useCharacterBuilder } from '../../app/composables/useCharacterBuilder'
import { levelUpSheetKey, useLevelUp, type CharacterSheetWithASI } from '../../app/composables/useLevelUp'
import type { Catalog } from '../../shared/rules/resolve'
import { catalogClasses } from '../fixtures/catalogClasses'

// A spell learned thanks to a subclass is hidden as soon as the subclass changes, but it would still be sent.

const warlock = catalogClasses().find(c => c.name === 'Occultiste')!
const [fiend, archfey] = warlock.subclasses

registerEndpoint('/api/spells', () => [])
registerEndpoint('/api/catalog/classes', catalogClasses)
registerEndpoint('/api/catalog/classes/Occultiste/subclasses', () => warlock.subclasses)
registerEndpoint('/api/catalog/progressions', (): Catalog => ({
  progressions: [{
    progressionId: 1,
    ownerClassId: warlock.id,
    ownerLevelRequired: 1,
    kind: 'subclass',
    count: { op: 'fixed', value: 1 },
    optionSource: { type: 'subclasses' },
    replaceable: false,
    options: warlock.subclasses.map(({ id }) => ({ subclassId: id })),
  }],
}))

const mount = async (component: Component, setup: () => void) => {
  const Host = defineComponent({
    setup() {
      setup()
      return () => h(component)
    },
  })
  const wrapper = await mountSuspended(Host)
  const buttonOf = (label: string) => wrapper.findAll('button').find(b => b.text().includes(label))
  return async (label: string) => {
    for (let i = 0; i < 200 && !buttonOf(label); i++) {
      await flushPromises()
      await new Promise(r => setTimeout(r, 10))
    }
    await buttonOf(label)!.trigger('click')
    await flushPromises()
  }
}

describe('character builder, class step', () => {
  const PICKS = { selectedCantrips: [1], selectedSpells: [2, 3], preparedSpells: [2] }
  const NO_PICKS = { selectedCantrips: [], selectedSpells: [], preparedSpells: [] }

  const mountBuilder = async (subclass: string | null) => {
    let builder!: ReturnType<typeof useCharacterBuilder>
    const click = await mount(StepClass, () => {
      builder = useCharacterBuilder()
      builder.resetBuilder()
      Object.assign(builder.state.value, { classId: 'warlock', level: 1, subclass, ...structuredClone(PICKS) })
    })
    return { click, state: builder.state }
  }

  it('keeps the spells when the first subclass is chosen, or the same one again', async () => {
    const { click, state } = await mountBuilder(null)
    await click(fiend!.name)
    expect(state.value).toMatchObject({ subclass: fiend!.name, ...PICKS })
    await click(fiend!.name)
    expect(state.value).toMatchObject(PICKS)
  })

  it('clears the spells when the subclass changes', async () => {
    const { click, state } = await mountBuilder(fiend!.name)
    await click(archfey!.name)
    expect(state.value).toMatchObject({ subclass: archfey!.name, ...NO_PICKS })
  })

  it('clears the spells when the class changes', async () => {
    const { click, state } = await mountBuilder(fiend!.name)
    await click('Magicien')
    expect(state.value).toMatchObject({ classId: 'wizard', subclass: null, ...NO_PICKS })
  })
})

describe('level-up, features step', () => {
  it('clears the new spells only when another subclass replaces the chosen one', async () => {
    const charSheet = ref({
      id: 1,
      ruleset: '5',
      classes: [{ classId: 5, level: 1, isMain: true, class: { name: 'Guerrier' } }],
      baseAbilityScores: [{ abilityId: 'cha', value: 16 }],
      proficiencyOverrides: [],
      spells: [],
    }) as unknown as Ref<CharacterSheetWithASI | null>
    let levelUp!: ReturnType<typeof useLevelUp>
    const picks = { newCantripIds: [1], newSpellIds: [2] }
    const click = await mount(LevelUpStepFeatures, () => {
      provide(levelUpSheetKey, charSheet)
      levelUp = useLevelUp(charSheet)
      levelUp.resetWizard()
      Object.assign(levelUp.state.value, { pickedClassId: 'warlock', isMulticlass: true, fromLevel: 0, toLevel: 1, ...structuredClone(picks) })
    })

    await click(fiend!.name)
    expect(levelUp.state.value).toMatchObject({ newSubclassId: fiend!.id, ...picks })
    await click(archfey!.name)
    expect(levelUp.state.value).toMatchObject({ newSubclassId: archfey!.id, newCantripIds: [], newSpellIds: [] })
  })
})
