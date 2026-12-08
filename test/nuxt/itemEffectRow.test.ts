import { describe, it, expect } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import SheetEffectRow from '../../app/components/sheet/SheetEffectRow.vue'
import { EFFECT_TYPE_OPTIONS, ITEM_ONLY_EFFECT_TYPES, defaultEffectValue } from '../../app/utils/effectTypes'
import type { Effect, EffectType } from '../../server/db/schema/effects'
import { TEMPORARY_EFFECT_TYPES } from '../../shared/utils/temporary_effects'

const mountRow = (type: EffectType) =>
  mountSuspended(SheetEffectRow, { props: { modelValue: { type, value: defaultEffectValue(type) } as Effect } })

const lastValue = (wrapper: Awaited<ReturnType<typeof mountRow>>) => (wrapper.emitted('update:modelValue')!.at(-1)![0] as Effect).value

describe('effets propres aux objets', () => {
  it('s\'ajoutent aux effets temporaires ; seuls les types non appliqués restent hors de la liste (#214)', () => {
    const editable: readonly string[] = [...TEMPORARY_EFFECT_TYPES, ...ITEM_ONLY_EFFECT_TYPES]
    expect(EFFECT_TYPE_OPTIONS.map(option => option.value).filter(type => !editable.includes(type)))
      .toEqual(['weapon_proficiency', 'proficiency', 'hp_per_level'])
  })

  it('dés supplémentaires : le nombre de dés reste une formule', async () => {
    const wrapper = await mountRow('weapon_damage_dice')
    await wrapper.get('input[aria-label="Nombre de dés"]').setValue('2')
    expect(lastValue(wrapper)).toMatchObject({ dice: { op: 'fixed', value: 2 }, sides: 6, limit: 'each_hit' })
    expect(wrapper.find('select[aria-label="Armes"]').exists()).toBe(true)
    expect(wrapper.find('select[aria-label="Type de dégâts"]').exists()).toBe(true)
  })

  it('avantage : jet, caractéristique et condition', async () => {
    const wrapper = await mountRow('advantage')
    await wrapper.get('input[aria-label="Condition (facultatif)"]').setValue('poison')
    expect(lastValue(wrapper)).toMatchObject({ rollType: 'saving_throw', ability: 'all', condition: 'poison' })
    expect(wrapper.find('select[aria-label="Caractéristique"]').exists()).toBe(true)
  })

  it('augmentation : bonus et maximum ; caractéristique fixée : sa valeur', async () => {
    const increase = await mountRow('ability_increase')
    expect(increase.get<HTMLInputElement>('input[aria-label="Maximum"]').element.value).toBe('20')
    await increase.get('input[aria-label="Maximum"]').setValue('24')
    expect(lastValue(increase)).toEqual({ ability: 'str', amount: 2, max: 24 })

    const fixed = await mountRow('ability_score_set')
    await fixed.get('input[aria-label="Valeur"]').setValue('21')
    expect(lastValue(fixed)).toEqual({ ability: 'str', score: 21 })
  })

  it('malus de sauvegarde et bonus de vitesse gardent la forme que lit la fiche', async () => {
    const save = await mountRow('saving_throw_bonus')
    await save.get('input[aria-label="Bonus"]').setValue('-2')
    expect(lastValue(save)).toEqual({ ability: 'all', amount: -2 })

    const speed = await mountRow('speed_bonus')
    await speed.get('input[aria-label="Mètres"]').setValue('6')
    expect(lastValue(speed)).toEqual({ amount: { op: 'fixed', value: 6 } })
  })

  it('valeurs de départ lues par la fiche', () => {
    expect(defaultEffectValue('armor_class_bonus')).toEqual({ amount: 1 })
    expect(defaultEffectValue('weapon_attack_bonus')).toEqual({ amount: 1, weapons: 'all' })
    expect(defaultEffectValue('weapon_damage_bonus')).toEqual({ amount: 1, weapons: 'all' })
    for (const type of ['swimming_speed', 'climbing_speed', 'burrowing_speed'] as const) expect(defaultEffectValue(type)).toBe(9)
  })

  it.each([...TEMPORARY_EFFECT_TYPES, ...ITEM_ONLY_EFFECT_TYPES])('%s a au moins un champ', async (type) => {
    const wrapper = await mountRow(type)
    expect(wrapper.findAll('input, select').length).toBeGreaterThan(0)
  })

  it('une vitesse est un nombre seul, la vision dans le noir une portée', async () => {
    const speed = await mountRow('swimming_speed')
    await speed.get('input[aria-label="Mètres"]').setValue('12')
    expect(lastValue(speed)).toBe(12)

    const vision = await mountRow('darkvision')
    await vision.get('input[aria-label="Mètres"]').setValue('36')
    expect(lastValue(vision)).toEqual({ range: 36 })
  })
})
