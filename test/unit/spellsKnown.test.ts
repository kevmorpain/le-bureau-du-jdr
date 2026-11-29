import { describe, it, expect } from 'vitest'
import { anyListSpellsGained, cantripsKnownAt, countPreparedSpells, preparedSpellsLimit, spellsKnownAt, spellsLearnedOnLevelUp } from '../../shared/rules/spellsKnown'
import { resolveClassSpellcasting } from '../../shared/rules/classSpellcasting'
import { classSpellcasting, subclassSpellcasting } from '../fixtures/spellcasting'

const rulesOf = (className: string) => resolveClassSpellcasting(classSpellcasting(className)).rules
const RULES = {
  warlock: rulesOf('Occultiste'), wizard: rulesOf('Magicien'), cleric: rulesOf('Clerc'), druid: rulesOf('Druide'), sorcerer: rulesOf('Ensorceleur'),
  bard: rulesOf('Barde'), ranger: rulesOf('Rôdeur'), paladin: rulesOf('Paladin'), fighter: rulesOf('Guerrier'),
}

// Valeurs vérifiées à la main sur les tables de classe (PHB 2014) et la règle de multiclassage :
// « Vous choisissez les sorts que vous connaissez et que vous préparez pour chacune de vos classes
// individuellement ».

describe('spellsLearnedOnLevelUp — multiclassage (classe prise au niveau 1, fromLevel = 0)', () => {
  it('Occultiste 1 : 2 sorts mineurs et 2 sorts connus', () => {
    expect(spellsLearnedOnLevelUp(RULES.warlock, 0, 1)).toEqual({ cantrips: 2, spells: 2 })
  })

  it('Magicien 1 : 3 sorts mineurs et un grimoire de six sorts', () => {
    expect(spellsLearnedOnLevelUp(RULES.wizard, 0, 1)).toEqual({ cantrips: 3, spells: 6 })
  })

  it('Clerc 1 : 3 sorts mineurs, aucun sort connu (il prépare)', () => {
    expect(spellsLearnedOnLevelUp(RULES.cleric, 0, 1)).toEqual({ cantrips: 3, spells: 0 })
  })

  it('Ensorceleur 1 : 4 sorts mineurs et 2 sorts connus ; Barde 1 : 2 et 4', () => {
    expect(spellsLearnedOnLevelUp(RULES.sorcerer, 0, 1)).toEqual({ cantrips: 4, spells: 2 })
    expect(spellsLearnedOnLevelUp(RULES.bard, 0, 1)).toEqual({ cantrips: 2, spells: 4 })
  })

  it('Rôdeur et Paladin 1 : rien (incantation au niveau 2)', () => {
    expect(spellsLearnedOnLevelUp(RULES.ranger, 0, 1)).toEqual({ cantrips: 0, spells: 0 })
    expect(spellsLearnedOnLevelUp(RULES.paladin, 0, 1)).toEqual({ cantrips: 0, spells: 0 })
  })
})

describe('spellsLearnedOnLevelUp — classe déjà possédée', () => {
  it('Occultiste 1→2 : 1 sort connu, pas de sort mineur', () => {
    expect(spellsLearnedOnLevelUp(RULES.warlock, 1, 2)).toEqual({ cantrips: 0, spells: 1 })
  })

  it('Occultiste 17→18 : rien (14 sorts connus aux deux niveaux), 18→19 : 1', () => {
    expect(spellsLearnedOnLevelUp(RULES.warlock, 17, 18)).toEqual({ cantrips: 0, spells: 0 })
    expect(spellsLearnedOnLevelUp(RULES.warlock, 18, 19)).toEqual({ cantrips: 0, spells: 1 })
  })

  it('Magicien : deux sorts de grimoire par niveau, un sort mineur au niveau 4', () => {
    expect(spellsLearnedOnLevelUp(RULES.wizard, 1, 2)).toEqual({ cantrips: 0, spells: 2 })
    expect(spellsLearnedOnLevelUp(RULES.wizard, 3, 4)).toEqual({ cantrips: 1, spells: 2 })
  })

  it('Rôdeur 2014 : sorts CONNUS — 2 au niveau 2, puis 3 au niveau 3, stable au niveau 4', () => {
    expect(RULES.ranger?.learning).toBe('known')
    expect(spellsLearnedOnLevelUp(RULES.ranger, 1, 2)).toEqual({ cantrips: 0, spells: 2 })
    expect(spellsLearnedOnLevelUp(RULES.ranger, 2, 3)).toEqual({ cantrips: 0, spells: 1 })
    expect(spellsLearnedOnLevelUp(RULES.ranger, 3, 4)).toEqual({ cantrips: 0, spells: 0 })
  })

  it('Barde 9→10 : 1 sort mineur et 2 sorts (Secrets magiques)', () => {
    expect(spellsLearnedOnLevelUp(RULES.bard, 9, 10)).toEqual({ cantrips: 1, spells: 2 })
  })

  it('Clerc 9→10 : 1 sort mineur ; Paladin 1→2 : rien à choisir (il prépare)', () => {
    expect(spellsLearnedOnLevelUp(RULES.cleric, 9, 10)).toEqual({ cantrips: 1, spells: 0 })
    expect(spellsLearnedOnLevelUp(RULES.paladin, 1, 2)).toEqual({ cantrips: 0, spells: 0 })
  })

  it('classe non lanceuse : rien', () => {
    expect(RULES.fighter).toBeNull()
    expect(spellsLearnedOnLevelUp(RULES.fighter, 2, 3)).toEqual({ cantrips: 0, spells: 0 })
  })
})

describe('cantripsKnownAt / spellsKnownAt', () => {
  it('niveau 0 (classe pas encore prise) : rien de connu', () => {
    expect(cantripsKnownAt(RULES.warlock, 0)).toBe(0)
    expect(spellsKnownAt(RULES.warlock, 0)).toBe(0)
    expect(spellsKnownAt(RULES.wizard, 0)).toBe(0)
  })

  it('grimoire : 6 au niveau 1, puis +2 par niveau', () => {
    expect(spellsKnownAt(RULES.wizard, 1)).toBe(6)
    expect(spellsKnownAt(RULES.wizard, 3)).toBe(10) // l'exemple rôdeur 4/magicien 3 : dix sorts
    expect(spellsKnownAt(RULES.wizard, 20)).toBe(44)
  })

  it('lanceur à sorts préparés : aucun sort « connu »', () => {
    expect(spellsKnownAt(RULES.cleric, 5)).toBe(0)
    expect(spellsKnownAt(RULES.druid, 5)).toBe(0)
  })
})

describe('preparedSpellsLimit — sorts préparés par jour', () => {
  it('Clerc, Druide, Magicien : modificateur + niveau de classe', () => {
    expect(preparedSpellsLimit(RULES.cleric, 5, 3)).toBe(8)
    expect(preparedSpellsLimit(RULES.druid, 1, 2)).toBe(3)
    expect(preparedSpellsLimit(RULES.wizard, 4, 3)).toBe(7)
  })

  it('Paladin : modificateur de Charisme + la moitié du niveau, arrondie à l\'inférieur', () => {
    expect(preparedSpellsLimit(RULES.paladin, 5, 3)).toBe(5)
    expect(preparedSpellsLimit(RULES.paladin, 2, 2)).toBe(3)
  })

  it('au moins un sort, même avec un modificateur négatif', () => {
    expect(preparedSpellsLimit(RULES.wizard, 1, -2)).toBe(1)
    expect(preparedSpellsLimit(RULES.paladin, 2, -3)).toBe(1)
  })

  it('classe qui ne prépare pas (sorts connus, non lanceuse) ou classe pas encore prise : null', () => {
    expect(preparedSpellsLimit(RULES.sorcerer, 5, 3)).toBeNull()
    expect(preparedSpellsLimit(RULES.ranger, 5, 3)).toBeNull()
    expect(preparedSpellsLimit(RULES.fighter, 5, 3)).toBeNull()
    expect(preparedSpellsLimit(RULES.wizard, 0, 3)).toBeNull()
  })
})

describe('countPreparedSpells — consommation de la limite quotidienne', () => {
  const row = (over: Partial<Parameters<typeof countPreparedSpells>[0][number]> = {}) =>
    ({ isPrepared: true, level: 1, classId: 7, source: null, ...over })

  it('compte les sorts préparés de la classe', () => {
    expect(countPreparedSpells([row(), row(), row({ isPrepared: false })], 7)).toBe(2)
  })

  it('ignore les sorts mineurs, les sorts toujours préparés et les sorts venus d\'ailleurs', () => {
    expect(countPreparedSpells([
      row({ level: 0 }),
      row({ alwaysPrepared: true }),
      row({ source: 'species' }),
      row({ source: 'arcanum_6' }),
      row(),
    ], 7)).toBe(1)
  })

  it('un sort d\'une autre classe n\'entre pas dans le compte ; un sort sans classe va à la classe demandée', () => {
    expect(countPreparedSpells([row({ classId: 8 }), row({ classId: null }), row()], 7)).toBe(2)
  })
})

describe('anyListSpellsGained — Secrets magiques du Barde', () => {
  const BARD = resolveClassSpellcasting(classSpellcasting('Barde'))
  const LORE_BARD = resolveClassSpellcasting(classSpellcasting('Barde'), subclassSpellcasting('Collège du savoir'))
  const VALOR_BARD = resolveClassSpellcasting(classSpellcasting('Barde'), subclassSpellcasting('Collège de la vaillance'))

  it('niveaux 10, 14 et 18 : deux sorts de n\'importe quelle liste, déjà dans le décompte des sorts connus', () => {
    expect(anyListSpellsGained(BARD, 9, 10)).toEqual({ anyList: 2, extra: 0 })
    expect(anyListSpellsGained(BARD, 13, 14)).toEqual({ anyList: 2, extra: 0 })
    expect(anyListSpellsGained(BARD, 17, 18)).toEqual({ anyList: 2, extra: 0 })
    expect(spellsLearnedOnLevelUp(RULES.bard, 9, 10).spells).toBe(2)
  })

  it('les autres niveaux : rien', () => {
    expect(anyListSpellsGained(BARD, 10, 11)).toEqual({ anyList: 0, extra: 0 })
    expect(anyListSpellsGained(BARD, 5, 6)).toEqual({ anyList: 0, extra: 0 })
  })

  it('Collège du savoir, niveau 6 : deux sorts de plus, hors décompte', () => {
    expect(anyListSpellsGained(LORE_BARD, 5, 6)).toEqual({ anyList: 0, extra: 2 })
    expect(anyListSpellsGained(VALOR_BARD, 5, 6)).toEqual({ anyList: 0, extra: 0 })
  })

  it('une création à un niveau élevé cumule les paliers franchis', () => {
    expect(anyListSpellsGained(LORE_BARD, 0, 14)).toEqual({ anyList: 4, extra: 2 })
    expect(anyListSpellsGained(BARD, 0, 20)).toEqual({ anyList: 6, extra: 0 })
  })

  it('une autre classe : rien', () => {
    expect(anyListSpellsGained(resolveClassSpellcasting(classSpellcasting('Magicien')), 0, 20)).toEqual({ anyList: 0, extra: 0 })
  })
})
