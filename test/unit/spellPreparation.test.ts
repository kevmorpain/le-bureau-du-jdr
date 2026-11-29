import { describe, it, expect } from 'vitest'
import { isRitualOnly, needsPreparation } from '../../shared/rules/spellPreparation'
import { resolveClassSpellcasting } from '../../shared/rules/classSpellcasting'
import { classSpellcasting, subclassSpellcasting } from '../fixtures/spellcasting'

const ownerClass = (classId: number, className: string, subclassName?: string) =>
  ({ classId, rules: resolveClassSpellcasting(classSpellcasting(className), subclassName ? subclassSpellcasting(subclassName) : null).rules })

const CLERIC = ownerClass(1, 'Clerc')
const WIZARD = ownerClass(2, 'Magicien')
const SORCERER = ownerClass(3, 'Ensorceleur')
const TRICKSTER = ownerClass(4, 'Roublard', 'Escroc arcanique')
const FIGHTER = ownerClass(5, 'Guerrier')

describe('needsPreparation', () => {
  it('suit la classe du sort : préparé ou grimoire, mais pas un sort connu', () => {
    expect(needsPreparation({ classId: 1 }, [CLERIC])).toBe(true)
    expect(needsPreparation({ classId: 2 }, [WIZARD])).toBe(true)
    expect(needsPreparation({ classId: 3 }, [SORCERER])).toBe(false)
    expect(needsPreparation({ classId: 4 }, [TRICKSTER])).toBe(false)
  })

  it('en multiclassé, chaque sort suit sa propre classe', () => {
    expect(needsPreparation({ classId: 3 }, [CLERIC, SORCERER])).toBe(false)
    expect(needsPreparation({ classId: 1 }, [CLERIC, SORCERER])).toBe(true)
  })

  it('un sort donné par un don, l\'espèce, un pacte ou une manifestation ne se prépare pas', () => {
    for (const source of ['feat', 'species', 'pact_chain', 'invocation', 'arcanum_6']) {
      expect(needsPreparation({ classId: 1, source }, [CLERIC])).toBe(false)
    }
  })

  it('un sort sans classe se prépare dès qu\'une classe prépare', () => {
    expect(needsPreparation({ classId: null }, [SORCERER, WIZARD])).toBe(true)
    expect(needsPreparation({ classId: null }, [SORCERER])).toBe(false)
    expect(needsPreparation({ classId: null }, [FIGHTER])).toBe(false)
  })
})

describe('isRitualOnly', () => {
  it('ne vise que les sorts du Livre des secrets anciens', () => {
    expect(isRitualOnly({ source: 'book_of_ancient_secrets' })).toBe(true)
    expect(isRitualOnly({ source: 'pact_chain' })).toBe(false)
    expect(isRitualOnly({ source: null })).toBe(false)
  })
})
