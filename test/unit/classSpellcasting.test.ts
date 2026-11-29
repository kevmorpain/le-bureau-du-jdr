import { describe, it, expect } from 'vitest'
import { firstCastingLevel, getActiveSubclass, resolveClassSpellcasting, spellcastingInfoOf } from '../../shared/rules/classSpellcasting'
import { canCastAsRitual } from '../../shared/rules/ritualCasting'
import { hasGainBeforeSubclass, spellRulesSchema, spellsGained, subclassSpellRulesSchema, type SpellRules, type SubclassSpellRules } from '../../shared/rules/spellRules'
import { anyListSpellsGained, cantripsKnownAt, preparedSpellsLimit, spellsKnownAt, spellsLearnedOnLevelUp } from '../../shared/rules/spellsKnown'
import { classesData } from '../../server/db/seeds/data/classes'
import { FROZEN_SPELL_RULES } from '../fixtures/frozenSpellRules'
import { classSpellcasting, subclassSpellcasting } from '../fixtures/spellcasting'

const LEVELS = Array.from({ length: 21 }, (_, level) => level)
const PREVIOUS_LEVELS = LEVELS.slice(0, 20)

const resolve = (className: string, subclassName: string | null = null) =>
  resolveClassSpellcasting(classSpellcasting(className), subclassName ? subclassSpellcasting(subclassName) : null)

describe('équivalence avec les anciennes tables par nom', () => {
  it('couvre les 12 classes et les 3 sous-classes qui ont des règles de sorts', () => {
    expect(FROZEN_SPELL_RULES.filter(f => !f.subclassName).map(f => f.className).sort()).toEqual(classesData.map(c => c.name).sort())
    expect(FROZEN_SPELL_RULES.flatMap(f => f.subclassName ?? [])).toEqual(['Collège du savoir', 'Chevalier occulte', 'Escroc arcanique'])
  })

  it.each(FROZEN_SPELL_RULES)('$className $subclassName', (frozen) => {
    const spellcasting = resolve(frozen.className, frozen.subclassName)
    const { rules } = spellcasting
    const learned = PREVIOUS_LEVELS.map(level => spellsLearnedOnLevelUp(rules, level, level + 1))
    const gained = PREVIOUS_LEVELS.map(level => anyListSpellsGained(spellcasting, level, level + 1))
    const atCreation = LEVELS.slice(1).map(level => anyListSpellsGained(spellcasting, 0, level))
    const isRitual = (isPrepared: boolean) => canCastAsRitual({ ritual: true }, { rules, isPrepared, source: null })

    expect({
      className: frozen.className,
      subclassName: frozen.subclassName,
      learning: rules?.learning ?? null,
      cantrips: LEVELS.map(level => cantripsKnownAt(rules, level)),
      spells: LEVELS.map(level => spellsKnownAt(rules, level)),
      preparedWithNegativeModifier: LEVELS.map(level => preparedSpellsLimit(rules, level, -3)),
      preparedWithPositiveModifier: LEVELS.map(level => preparedSpellsLimit(rules, level, 4)),
      cantripsLearned: learned.map(l => l.cantrips),
      spellsLearned: learned.map(l => l.spells),
      secretsGained: gained.map(g => g.anyList),
      extraGained: gained.map(g => g.extra),
      secretsAtCreation: atCreation.map(g => g.anyList),
      extraAtCreation: atCreation.map(g => g.extra),
      ritualUnprepared: isRitual(false),
      ritualPrepared: isRitual(true),
    }).toEqual(frozen)
  })
})

describe('resolveClassSpellcasting', () => {
  it('une classe non lanceuse n\'a ni règles ni incantation, même avec des règles en base', () => {
    const fighter = resolve('Guerrier')
    expect(fighter).toMatchObject({ status: 'none', type: 'none', ability: null, rules: null })
    expect(spellcastingInfoOf(fighter)).toBeNull()
    expect(resolveClassSpellcasting({ ...classSpellcasting('Magicien'), spellcastingType: 'none' })).toMatchObject({ status: 'none', rules: null })
    expect(resolve('Guerrier', 'Champion')).toMatchObject({ status: 'none', type: 'none' })
  })

  it('chaque classe lanceuse du seed est complète', () => {
    const casters = classesData.filter(c => c.spellcastingType !== 'none')
    expect(casters).toHaveLength(8)
    for (const cls of casters) {
      expect(resolveClassSpellcasting(cls).status, cls.name).toBe('ready')
      expect(spellcastingInfoOf(resolveClassSpellcasting(cls)), cls.name).not.toBeNull()
    }
    for (const cls of classesData.filter(c => c.spellcastingType === 'none')) expect(cls.spellRules, cls.name).toBeNull()
  })

  it('règles absentes, invalides, ou réponse en cache sans le champ : signalées comme manquantes', () => {
    const wizard = classSpellcasting('Magicien')
    const { spellRules, ...outdated } = wizard
    const incomplete = [null, undefined, {}, 'known', { ...spellRules, cantripsKnown: [3] }].map(rules => ({ ...wizard, spellRules: rules }))
    for (const cls of [outdated, ...incomplete]) {
      expect(resolveClassSpellcasting(cls)).toMatchObject({ status: 'missing', type: 'full', ability: 'int', rules: null })
    }
  })

  it('les règles d\'une sous-classe aussi, même si sa classe n\'incante pas : elle pourrait incanter', () => {
    const fighter = classSpellcasting('Guerrier')
    expect(resolveClassSpellcasting(fighter, { spellcastingAbility: 'int' }).status).toBe('missing')
    expect(resolveClassSpellcasting(fighter, { spellRules: { casting: {} } }).status).toBe('missing')
    expect(resolveClassSpellcasting(classSpellcasting('Barde'), {}).status).toBe('missing')
    expect(resolveClassSpellcasting(fighter, { spellRules: null }).status).toBe('none')
    expect(resolveClassSpellcasting(fighter, null).status).toBe('none')
  })

  it('la sous-classe n\'incante que si sa classe n\'incante pas par elle-même', () => {
    const knight = subclassSpellcasting('Chevalier occulte')
    expect(resolveClassSpellcasting(classSpellcasting('Magicien'), knight)).toMatchObject({ type: 'full', listClassName: null, schoolRestriction: null })
    expect(resolveClassSpellcasting(classSpellcasting('Guerrier'), knight)).toMatchObject({
      status: 'ready', type: 'third', ability: 'int', listClassName: 'Magicien', schoolRestriction: { schools: ['Abjuration', 'Evocation'] },
    })
    expect(resolve('Roublard', 'Escroc arcanique').schoolRestriction?.schools).toEqual(['Enchantment', 'Illusion'])
  })

  it('sorts d\'école libre : un aux niveaux 3, 8, 14 et 20', () => {
    for (const [className, subclassName] of [['Guerrier', 'Chevalier occulte'], ['Roublard', 'Escroc arcanique']] as const) {
      const { anySchoolSpells } = resolve(className, subclassName).schoolRestriction!
      expect(PREVIOUS_LEVELS.map(level => spellsGained(anySchoolSpells, level, level + 1)))
        .toEqual([0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1])
      expect(spellsGained(anySchoolSpells, 0, 9)).toBe(2)
    }
  })

  it('un nom de classe ne donne aucune règle', () => {
    const named = { name: 'Magicien', spellcastingType: 'full' as const, spellcastingAbility: 'int', spellRules: classSpellcasting('Clerc').spellRules }
    expect(resolveClassSpellcasting(named).rules?.learning).toBe('prepared')
  })
})

describe('getActiveSubclass', () => {
  it('une sous-classe n\'agit qu\'à partir du niveau qui la donne', () => {
    const subclass = { name: 'Sous-classe' }
    expect([1, 2, 3, 20].map(level => getActiveSubclass({ subclassLevel: 3 }, subclass, level))).toEqual([null, null, subclass, subclass])
    expect(getActiveSubclass({ subclassLevel: 1 }, subclass, 1)).toBe(subclass)
    expect(getActiveSubclass({}, subclass, 1)).toBe(subclass)
    expect(getActiveSubclass({ subclassLevel: 1 }, undefined, 5)).toBeNull()
  })
})

describe('hasGainBeforeSubclass', () => {
  const lore = subclassSpellcasting('Collège du savoir').spellRules!
  const knight = subclassSpellcasting('Chevalier occulte').spellRules!
  const withCasting = (casting: Partial<NonNullable<SubclassSpellRules['casting']>>) => ({ ...knight, casting: { ...knight.casting!, ...casting } })

  it('aucune sous-classe publique ne donne de sort avant son niveau', () => {
    for (const [className, subclassName] of FROZEN_SPELL_RULES.flatMap(f => f.subclassName ? [[f.className, f.subclassName] as const] : [])) {
      expect(hasGainBeforeSubclass(subclassSpellcasting(subclassName).spellRules!, classSpellcasting(className).subclassLevel), subclassName).toBe(false)
    }
  })

  it('repère chaque sorte de gain qui vient avant la sous-classe', () => {
    const { rules } = knight.casting!
    const early = [{ level: 2, count: 1 }]
    expect(hasGainBeforeSubclass({ ...lore, extraSpells: early }, 3)).toBe(true)
    expect(hasGainBeforeSubclass({ ...lore, extraSpells: early }, 2)).toBe(false)
    expect(hasGainBeforeSubclass(withCasting({ anySchoolSpells: early }), 3)).toBe(true)
    expect(hasGainBeforeSubclass(withCasting({ rules: { ...rules, anyListSpells: early } as SpellRules }), 3)).toBe(true)
    expect(hasGainBeforeSubclass(withCasting({ rules: { ...rules, spellsKnown: Array(20).fill(1) } as SpellRules }), 3)).toBe(true)
    expect(hasGainBeforeSubclass(withCasting({ rules: { ...rules, cantripsKnown: Array(20).fill(1) } }), 3)).toBe(true)
    expect(hasGainBeforeSubclass(withCasting({ rules: classSpellcasting('Clerc').spellRules! }), 3)).toBe(true)
  })
})

describe('spellcastingInfoOf', () => {
  it('l\'incantation commence au premier niveau qui donne un emplacement', () => {
    expect((['full', 'pact', 'half', 'third'] as const).map(type => firstCastingLevel({ type, rules: null }))).toEqual([1, 1, 2, 3])
    expect(spellcastingInfoOf(resolve('Paladin'))).toEqual({ ability: 'cha', type: 'half', startsAtLevel: 2 })
    expect(spellcastingInfoOf(resolve('Guerrier', 'Chevalier occulte'))).toEqual({ ability: 'int', type: 'third', startsAtLevel: 3 })
    expect(spellcastingInfoOf({ type: 'full', ability: null, rules: null })).toBeNull()
  })
})

describe('schémas des règles de sorts', () => {
  const known = classSpellcasting('Barde').spellRules as Extract<SpellRules, { learning: 'known' }>
  const isValid = (rules: unknown) => spellRulesSchema.safeParse(rules).success

  it('une table a 20 entiers positifs et ne baisse jamais', () => {
    expect(isValid(known)).toBe(true)
    for (const spellsKnown of [known.spellsKnown.slice(1), [...known.spellsKnown, 22], known.spellsKnown.with(0, -1), known.spellsKnown.with(0, 1.5), known.spellsKnown.with(3, 70)]) {
      expect(isValid({ ...known, spellsKnown })).toBe(false)
    }
  })

  it('chaque mode n\'accepte que ses champs, et les exige tous', () => {
    expect(isValid({ ...known, learning: 'spellbook' })).toBe(false)
    expect(isValid({ ...known, preparedLevelDivisor: 1 })).toBe(false)
    expect(isValid({ ...known, extra: true })).toBe(false)
    expect(isValid({ ...known, ritualCasting: 'always' })).toBe(false)
    for (const field of Object.keys(known)) {
      expect(isValid(Object.fromEntries(Object.entries(known).filter(([key]) => key !== field))), field).toBe(false)
    }
    expect(isValid({ ...classSpellcasting('Clerc').spellRules, preparedLevelDivisor: 0 })).toBe(false)
  })

  it('un palier a un niveau de 1 à 20, au moins un sort, et n\'apparaît qu\'une fois', () => {
    for (const anyListSpells of [[{ level: 0, count: 1 }], [{ level: 21, count: 1 }], [{ level: 5, count: 0 }], [{ level: 5, count: 1 }, { level: 5, count: 2 }]]) {
      expect(isValid({ ...known, anyListSpells })).toBe(false)
    }
  })

  it('les règles d\'une sous-classe suivent les mêmes contrôles', () => {
    const knight = subclassSpellcasting('Chevalier occulte').spellRules!
    const isValidSubclass = (rules: unknown) => subclassSpellRulesSchema.safeParse(rules).success
    expect(isValidSubclass(knight)).toBe(true)
    expect(isValidSubclass(subclassSpellcasting('Collège du savoir').spellRules)).toBe(true)
    expect(isValidSubclass({ casting: null })).toBe(false)
    expect(isValidSubclass({ ...knight, casting: { ...knight.casting, schools: [] } })).toBe(false)
    expect(isValidSubclass({ ...knight, casting: { ...knight.casting, rules: { learning: 'known' } } })).toBe(false)
  })
})
