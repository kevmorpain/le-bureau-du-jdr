import { describe, expect, it } from 'vitest'
import { getMinimumArmorClass } from '../../shared/rules/armorClass'
import { getPayingGroups, resourceFeaturesOf, resourceGroups, splitPayment, type ResourceFeature } from '../../shared/rules/classResources'
import { meetsBackgroundPrerequisite } from '../../shared/rules/creatureTypes'
import { resolveChoices, type Catalog } from '../../shared/rules/resolve'
import { getBestAbility } from '../../shared/rules/spellGrants'
import { formatSpellRange } from '../../app/utils/format'

describe('prérequis d\'un historique', () => {
  const fey = { creatureType: 'fey', isExcluded: false } as const

  it('compare le type de créature, ou dit qu\'il ne le connaît pas', () => {
    expect(meetsBackgroundPrerequisite(fey, ['fey', 'humanoid'])).toBe(true)
    expect(meetsBackgroundPrerequisite(fey, ['humanoid'])).toBe(false)
    expect(meetsBackgroundPrerequisite({ ...fey, isExcluded: true }, ['fey', 'humanoid'])).toBe(false)
    expect(meetsBackgroundPrerequisite({ ...fey, isExcluded: true }, ['humanoid'])).toBe(true)
    expect(meetsBackgroundPrerequisite(fey, null)).toBeNull()
    expect(meetsBackgroundPrerequisite(null, null)).toBe(true)
  })
})

describe('choix portés par un don', () => {
  const catalog: Catalog = {
    progressions: [{
      progressionId: 1, ownerFeatId: 7, ownerLevelRequired: 1, kind: 'granted_spell', count: { op: 'fixed', value: 1 },
      optionSource: { type: 'listed_spells', level: 1, schoolsByOption: {} }, replaceable: false,
      options: [{ spellId: 10, requiredFeatureIds: [20, 21] }, { spellId: 11, requiredFeatureIds: [22] }],
    }],
  }
  const resolve = (featIds?: number[], featureIds?: number[]) => resolveChoices({ classLevels: { 1: 4 }, featIds, featureIds }, catalog).choices

  it('ne reviennent qu\'à qui a le don', () => {
    expect(resolve()).toEqual([])
    expect(resolve([8])).toEqual([])
    expect(resolve([7])).toHaveLength(1)
  })

  it('ne proposent que ce que les options prises ouvrent', () => {
    expect(resolve([7])[0]!.options).toEqual([])
    expect(resolve([7], [21])[0]!.options).toMatchObject([{ spellId: 10 }])
  })
})

describe('caractéristique d\'un sort donné', () => {
  it('prend la plus haute de celles permises', () => {
    expect(getBestAbility(['int', 'wis', 'cha'], { int: 1, wis: 3, cha: 2, str: 5 })).toBe('wis')
    expect(getBestAbility(['int', 'cha'], { int: -1, cha: -2 })).toBe('int')
    expect(getBestAbility([], { int: 1 })).toBeNull()
  })
})

describe('points réservés aux options', () => {
  const option = { tag: 'class_option', meta: { cost: { resource: 'spell_points', amount: 1 } } } as const
  const groups = [{ key: 'spell_points' as const }, { key: 'option_points' as const }, { key: 'ki' as const }]

  it('payent en premier, et seulement les options', () => {
    expect(getPayingGroups(option, groups).map(group => group.key)).toEqual(['option_points', 'spell_points'])
    expect(getPayingGroups({ ...option, tag: null }, groups).map(group => group.key)).toEqual(['spell_points'])
    expect(getPayingGroups({ tag: 'class_option', meta: { cost: { resource: 'ki', amount: 1 } } }, groups).map(group => group.key)).toEqual(['ki'])
    expect(getPayingGroups({ tag: 'class_option', meta: null }, groups)).toEqual([])
  })

  it('se complètent avec l\'autre réserve, ou ne payent rien', () => {
    expect(splitPayment(3, [2, 5])).toEqual([2, 1])
    expect(splitPayment(2, [2, 5])).toEqual([2, 0])
    expect(splitPayment(8, [2, 5])).toBeNull()
    expect(splitPayment(8, [2, null])).toEqual([2, 6])
    expect(splitPayment(1, [])).toBeNull()
  })

  it('liste les options dans leur réserve, sans version forte pour qui n\'a pas la classe', () => {
    const base = { currentUses: 0, effects: [] }
    const features: ResourceFeature[] = [
      { ...base, id: 1, name: 'Points', featureType: 'feat', maxUsesFormula: { op: 'fixed', value: 2 }, rechargeType: 'long_rest', meta: { resource: 'option_points', pool: true } },
      { ...base, id: 2, name: 'Option', featureType: 'class_feature', classId: 9, tag: 'class_option', meta: { cost: { resource: 'spell_points', amount: 1, upgrades: [{ label: 'Forte', amount: 1, minClassLevel: 5 }] } } },
    ]
    const context = { level: 4, class_level: 4, prof_bonus: 2, str_mod: 0, dex_mod: 0, con_mod: 0, int_mod: 0, wis_mod: 0, cha_mod: 0 }
    expect(resourceGroups(features, context, [{ classId: 1, level: 4 }])).toMatchObject([
      { key: 'option_points', max: 2, costs: [{ featureId: 2, amount: 1, upgrades: [] }] },
    ])
  })

  it('gardent le tag des lignes de la fiche', () => {
    expect(resourceFeaturesOf([{ featureId: 1, currentUses: 0, feature: { name: 'Option', featureType: 'class_feature', tag: 'class_option' } }]))
      .toMatchObject([{ tag: 'class_option' }])
  })
})

describe('affichage et CA', () => {
  it('garde la plus haute CA minimale', () => {
    expect(getMinimumArmorClass([])).toBe(0)
    expect(getMinimumArmorClass([
      { type: 'armor_class_minimum', value: { minimum: 14 } }, { type: 'armor_class_minimum', value: { minimum: 17 } },
      { type: 'armor_class_bonus', value: { amount: 30 } },
    ])).toBe(17)
  })

  it('affiche la portée écrite à la place du nombre', () => {
    expect(formatSpellRange({ range: 0, rangeLabel: 'À vue' })).toBe('À vue')
    expect(formatSpellRange({ range: 1.5, isTouch: false, rangeLabel: null })).toMatch(/1,5/)
    expect(formatSpellRange({ range: 1.5 })).toBe('Contact')
  })
})
