import { describe, it, expect } from 'vitest'
import { isRitualOnly, needsPreparation } from '../../shared/rules/spellPreparation'

const CLERIC = { classId: 1, class: { name: 'Clerc' }, subclass: null }
const WIZARD = { classId: 2, class: { name: 'Magicien' }, subclass: null }
const SORCERER = { classId: 3, class: { name: 'Ensorceleur' }, subclass: null }
const TRICKSTER = { classId: 4, class: { name: 'Roublard' }, subclass: { name: 'Escroc arcanique' } }
const FIGHTER = { classId: 5, class: { name: 'Guerrier' }, subclass: null }

describe('needsPreparation', () => {
  it('suit la classe du sort : préparé ou grimoire, mais pas un sort connu', () => {
    expect(needsPreparation({ classId: 1 }, '5', [CLERIC])).toBe(true)
    expect(needsPreparation({ classId: 2 }, '5', [WIZARD])).toBe(true)
    expect(needsPreparation({ classId: 3 }, '5', [SORCERER])).toBe(false)
    expect(needsPreparation({ classId: 4 }, '5', [TRICKSTER])).toBe(false)
  })

  it('en multiclassé, chaque sort suit sa propre classe', () => {
    expect(needsPreparation({ classId: 3 }, '5', [CLERIC, SORCERER])).toBe(false)
    expect(needsPreparation({ classId: 1 }, '5', [CLERIC, SORCERER])).toBe(true)
  })

  it('un sort donné par un don, l\'espèce, un pacte ou une manifestation ne se prépare pas', () => {
    for (const source of ['feat', 'species', 'pact_chain', 'invocation', 'arcanum_6']) {
      expect(needsPreparation({ classId: 1, source }, '5', [CLERIC])).toBe(false)
    }
  })

  it('un sort sans classe se prépare dès qu\'une classe prépare', () => {
    expect(needsPreparation({ classId: null }, '5', [SORCERER, WIZARD])).toBe(true)
    expect(needsPreparation({ classId: null }, '5', [SORCERER])).toBe(false)
    expect(needsPreparation({ classId: null }, '5', [FIGHTER])).toBe(false)
  })
})

describe('isRitualOnly', () => {
  it('ne vise que les sorts du Livre des secrets anciens', () => {
    expect(isRitualOnly({ source: 'book_of_ancient_secrets' })).toBe(true)
    expect(isRitualOnly({ source: 'pact_chain' })).toBe(false)
    expect(isRitualOnly({ source: null })).toBe(false)
  })
})
