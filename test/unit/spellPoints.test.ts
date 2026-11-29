import { describe, expect, it } from 'vitest'
import { getCostUpgrades, type OwnerClass, type ResourceFeature } from '../../shared/rules/classResources'
import { firstCastingLevel, getMaxSpellLevel, resolveClassSpellcasting, spellcastingInfoOf } from '../../shared/rules/classSpellcasting'
import { canCombineClasses } from '../../shared/rules/multiclass'
import { canCastAsRitual } from '../../shared/rules/ritualCasting'
import { spellRulesSchema, subclassSpellRulesSchema, type SpellRules } from '../../shared/rules/spellRules'
import { combinedSpellSlots } from '../../shared/rules/spellSlots'
import { preparedSpellsLimit } from '../../shared/rules/spellsKnown'
import {
  canKeepDice, canReduceSpell, getFreeCasts, getHitDiceExchange, getHitDiceExchangeGain, getPointCost, getReducedCost, isTouchSpell,
  reduceDice, transferPoints,
} from '../../shared/rules/spellPoints'
import { formatRange } from '../../app/utils/format'
import { POINTS, PREPARED_SPELLS } from '../fixtures/pointPack'

const rules: SpellRules = {
  learning: 'prepared', cantripsKnown: Array(20).fill(0), ritualCasting: 'any', points: POINTS, preparedSpells: PREPARED_SPELLS,
}
const pointClass = { spellcastingType: 'points' as const, spellcastingAbility: 'wis', spellRules: rules }

const CLASS = 1
const classes = (level: number): (OwnerClass & { class: { hitDice: string } })[] => [{ classId: CLASS, level, class: { hitDice: '1d8' } }]
const feature = (id: number, over: Partial<ResourceFeature> = {}): ResourceFeature => ({
  id, name: `Capacité ${id}`, featureType: 'class_feature', classId: CLASS, levelRequired: 1, currentUses: 0, effects: [], ...over,
})
const context = (level: number) => ({
  level, class_level: level, prof_bonus: 3, str_mod: 0, dex_mod: 0, con_mod: 0, int_mod: 0, wis_mod: 0, cha_mod: 0,
})

describe('coût en points', () => {
  it('suit le niveau de lancement, pas celui du sort', () => {
    expect([1, 2, 3].map(level => getPointCost(POINTS, level))).toEqual([3, 4, 5])
  })

  it('la réduction s\'arrête au minimum, sans jamais augmenter un coût plus bas', () => {
    expect(getReducedCost(5, 2, 1)).toBe(3)
    expect(getReducedCost(2, 4, 1)).toBe(1)
    expect(getReducedCost(1, 1, 3)).toBe(1)
  })
})

describe('sort qui peut être réduit', () => {
  const spell = { castingTime: '1 action', range: 18 }

  it('distingue le contact d\'une portée de 1,5 m', () => {
    expect(isTouchSpell({ range: 1.5 })).toBe(true)
    expect(isTouchSpell({ range: 1.5, isTouch: null })).toBe(true)
    expect(isTouchSpell({ range: 1.5, isTouch: true })).toBe(true)
    expect(isTouchSpell({ range: 1.5, isTouch: false })).toBe(false)
    expect(isTouchSpell({ range: 9 })).toBe(false)
    expect(formatRange(1.5)).toBe('Contact')
    expect(formatRange(1.5, null)).toBe('Contact')
    expect(formatRange(1.5, false)).toMatch(/^1,5\sm$/)
  })

  it.each([
    ['1 action', 18, undefined, true],
    ['1 action bonus', 18, undefined, true],
    ['1 réaction, quand une créature tombe', 18, undefined, false],
    ['1 minute', 18, undefined, false],
    ['10 minutes', 18, undefined, false],
    ['1 action', 0, undefined, false],
    ['1 action', 1.5, undefined, false],
    ['1 action', 1.5, true, false],
    ['1 action', 1.5, false, true],
  ])('%s, portée %s, contact %s : %s', (castingTime, range, isTouch, expected) => {
    expect(canReduceSpell({ ...spell, castingTime, range, isTouch })).toBe(expected)
  })

  it('baisse la taille des dés d\'un cran, jusqu\'au d4, sans toucher au reste', () => {
    expect(['1d12', '2d10', '3d8+2', '10d6', '1d4', '5d4+5', '70'].map(reduceDice)).toEqual(['1d10', '2d8', '3d6+2', '10d4', '1d4', '5d4+5', '70'])
    expect(reduceDice('2d8 feu + 1d6 froid')).toBe('2d6 feu + 1d4 froid')
  })
})

describe('règles d\'une classe qui lance avec des points', () => {
  it('lit le niveau de sort maximal dans sa table, et celui des autres dans leurs emplacements', () => {
    const casting = resolveClassSpellcasting(pointClass)
    expect(casting.status).toBe('ready')
    expect([0, 1, 4, 7, 20, 25].map(level => getMaxSpellLevel(casting, level))).toEqual([0, 1, 2, 3, 3, 3])
    expect(getMaxSpellLevel({ type: 'full', rules: null }, 5)).toBe(3)
    expect(getMaxSpellLevel({ type: 'none', rules }, 5)).toBe(0)
    expect(spellcastingInfoOf(casting)).toEqual({ ability: 'wis', type: 'points', startsAtLevel: 1 })
    expect(firstCastingLevel({ type: 'points', rules: { ...rules, points: { ...POINTS, maxSpellLevel: [0, 0, ...Array<number>(18).fill(1)] } } })).toBe(3)
  })

  it('n\'a jamais d\'emplacements', () => {
    expect(combinedSpellSlots([{ casterType: 'points', level: 10 }])).toEqual({ regular: null, pact: null })
  })

  it('refuse des règles qui ne vont pas avec le type', () => {
    expect(resolveClassSpellcasting({ ...pointClass, spellcastingType: 'full' }).status).toBe('missing')
    const { points: _, ...withoutPoints } = rules
    expect(resolveClassSpellcasting({ ...pointClass, spellRules: withoutPoints }).status).toBe('missing')
  })

  it('demande une table ou une formule pour les sorts préparés, pas les deux ni aucune', () => {
    const { preparedSpells, ...base } = rules as Extract<SpellRules, { learning: 'prepared' }>
    expect(spellRulesSchema.safeParse({ ...base, preparedSpells }).success).toBe(true)
    expect(spellRulesSchema.safeParse({ ...base, preparedLevelDivisor: 1 }).success).toBe(true)
    expect(spellRulesSchema.safeParse(base).success).toBe(false)
    expect(spellRulesSchema.safeParse({ ...base, preparedSpells, preparedLevelDivisor: 1 }).success).toBe(false)
    expect(preparedSpellsLimit(rules, 3, 5)).toBe(PREPARED_SPELLS[2])
    expect(preparedSpellsLimit({ ...base, preparedLevelDivisor: 2 }, 5, 3)).toBe(5)
  })

  it('refuse un niveau de sort impossible, une table qui baisse et des points sur une sous-classe', () => {
    const withTable = (maxSpellLevel: number[]) => spellRulesSchema.safeParse({ ...rules, points: { ...POINTS, maxSpellLevel } }).success
    expect(withTable(Array(20).fill(10))).toBe(false)
    expect(withTable([2, ...Array<number>(19).fill(1)])).toBe(false)
    const casting = (castingRules: SpellRules) => subclassSpellRulesSchema.safeParse({
      casting: { type: 'third', listClassName: 'x', schools: ['x'], anySchoolSpells: [], rules: castingRules }, extraSpells: [],
    }).success
    const { points: _, ...withoutPoints } = rules
    expect(casting(withoutPoints as SpellRules)).toBe(true)
    expect(casting(rules)).toBe(false)
  })

  it('lance en rituel sans préparation, jusqu\'au niveau accessible', () => {
    const cast = (level: number, over = {}) =>
      canCastAsRitual({ ritual: true, level, ...over }, { rules, isPrepared: false, source: null, maxSpellLevel: 2 })
    expect([1, 2, 3].map(level => cast(level))).toEqual([true, true, false])
    expect(cast(1, { ritual: false })).toBe(false)
  })
})

describe('lancements sans points', () => {
  const features = [
    feature(1, { levelRequired: 8, meta: { freeCast: { spellLevel: 7 } } }),
    feature(2, { levelRequired: 5, currentUses: 1, meta: { freeCast: { spellLevel: 5 } } }),
    feature(3),
  ]

  it('ne donne que ceux du niveau atteint, dans l\'ordre, avec leurs utilisations', () => {
    expect(getFreeCasts(features, classes(4), () => 1)).toEqual([])
    expect(getFreeCasts(features, classes(5), () => 1)).toEqual([{ featureId: 2, name: 'Capacité 2', spellLevel: 5, remaining: 0, max: 1 }])
    expect(getFreeCasts(features, classes(8), () => 2).map(({ featureId, remaining }) => [featureId, remaining])).toEqual([[2, 1], [1, 2]])
  })

  it('garde les dés à partir du niveau prévu seulement', () => {
    const reduced = feature(4, { meta: { reducedCasting: { reduction: { op: 'fixed', value: 1 }, minCost: 1, ignoresOneFromClassLevel: 5 } } })
    expect([4, 5].map(level => canKeepDice(reduced, classes(level)))).toEqual([false, true])
    expect(canKeepDice(feature(5, { meta: { reducedCasting: { reduction: { op: 'fixed', value: 1 }, minCost: 1 } } }), classes(20))).toBe(false)
  })

  it('ne propose les versions fortes qu\'à partir de leur niveau, sous-classe comprise', () => {
    const cost = { cost: { resource: 'spell_points' as const, amount: 1, upgrades: [{ label: 'a', amount: 1 }, { label: 'b', amount: 2, minClassLevel: 4 }] } }
    expect(getCostUpgrades(feature(1, { meta: cost }), classes(3))).toEqual([{ label: 'a', amount: 1 }])
    const option = feature(2, { featureType: 'subclass_feature', classId: null, subclassId: 9, meta: cost })
    expect(getCostUpgrades(option, [{ classId: CLASS, level: 4, subclass: { id: 9 } }])).toHaveLength(2)
    expect(getCostUpgrades(option, [{ classId: CLASS, level: 4, subclass: { id: 8 } }])).toEqual([])
  })
})

describe('réserve secondaire', () => {
  const state = { spent: 4, poolMax: 10, held: 2, storeMax: 5 }

  it('déplace des points sans en créer, dans la limite des deux maximums', () => {
    expect(transferPoints(state, 2)).toEqual({ spent: 6, held: 4 })
    expect(transferPoints(state, 9)).toEqual({ spent: 7, held: 5 })
    expect(transferPoints({ ...state, spent: 9 }, 3)).toEqual({ spent: 10, held: 3 })
    expect(transferPoints(state, -1)).toEqual({ spent: 3, held: 1 })
    expect(transferPoints(state, -9)).toEqual({ spent: 2, held: 0 })
    expect(transferPoints({ ...state, spent: 1 }, -2)).toEqual({ spent: 0, held: 1 })
    expect(transferPoints({ ...state, spent: 0 }, -2)).toEqual({ spent: 0, held: 2 })
  })

  it('au-dessus de son maximum, elle ne peut que se vider', () => {
    expect(transferPoints({ ...state, held: 7 }, 1)).toEqual({ spent: 4, held: 7 })
    expect(transferPoints({ ...state, held: 7 }, -1)).toEqual({ spent: 3, held: 6 })
  })
})

describe('échange de dés de vie', () => {
  it('compare le total des dés au modificateur de Constitution, une seule fois', () => {
    expect(getHitDiceExchangeGain([1, 1], 5)).toBe(5)
    expect(getHitDiceExchangeGain([4, 3], 5)).toBe(7)
    expect(getHitDiceExchangeGain([1], -1)).toBe(1)
  })

  it('donne le dé de la classe et ce qu\'il reste à échanger', () => {
    const exchange = feature(6, {
      levelRequired: 2, currentUses: 1, maxUsesFormula: { op: 'var', name: 'prof_bonus' }, meta: { hitDiceExchange: { resource: 'spell_points' } },
    })
    expect(getHitDiceExchange([exchange], classes(1), context(1))).toBeNull()
    expect(getHitDiceExchange([exchange], classes(2), context(2)))
      .toEqual({ featureId: 6, name: 'Capacité 6', die: '8', remaining: 2, resource: 'spell_points' })
    expect(getHitDiceExchange([feature(1)], classes(2), context(2))).toBeNull()
  })
})

describe('multiclassage interdit', () => {
  it('par l\'une ou l\'autre des classes, sans gêner une classe seule', () => {
    expect(canCombineClasses([{ allowsMulticlass: false }])).toBe(true)
    expect(canCombineClasses([{ allowsMulticlass: true }, {}])).toBe(true)
    expect(canCombineClasses([{ allowsMulticlass: true }, { allowsMulticlass: false }])).toBe(false)
    expect(canCombineClasses([{ allowsMulticlass: false }, { allowsMulticlass: true }])).toBe(false)
  })
})
