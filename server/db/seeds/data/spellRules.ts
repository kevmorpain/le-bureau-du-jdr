import type { SpellRules, SubclassSpellRules } from '~~/shared/rules/spellRules'

// Pendant de la migration 0188 : les deux sources DOIVENT rester d'accord (test/unit/spellRulesMigration.test.ts).

export const bardSpellRules: SpellRules = {
  learning: 'known',
  cantripsKnown: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  ritualCasting: 'known',
  spellsKnown: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
  anyListSpells: [{ level: 10, count: 2 }, { level: 14, count: 2 }, { level: 18, count: 2 }],
}

export const clericSpellRules: SpellRules = {
  learning: 'prepared',
  cantripsKnown: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  ritualCasting: 'prepared',
  preparedLevelDivisor: 1,
}

export const druidSpellRules: SpellRules = {
  learning: 'prepared',
  cantripsKnown: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  ritualCasting: 'prepared',
  preparedLevelDivisor: 1,
}

export const paladinSpellRules: SpellRules = {
  learning: 'prepared',
  cantripsKnown: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ritualCasting: 'none',
  preparedLevelDivisor: 2,
}

// Rôdeur 2014 : sorts CONNUS (il ne prépare pas, contrairement au Rôdeur 2024).
export const rangerSpellRules: SpellRules = {
  learning: 'known',
  cantripsKnown: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ritualCasting: 'none',
  spellsKnown: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
  anyListSpells: [],
}

export const sorcererSpellRules: SpellRules = {
  learning: 'known',
  cantripsKnown: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
  ritualCasting: 'none',
  spellsKnown: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
  anyListSpells: [],
}

export const warlockSpellRules: SpellRules = {
  learning: 'known',
  cantripsKnown: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  ritualCasting: 'none',
  spellsKnown: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  anyListSpells: [],
}

export const wizardSpellRules: SpellRules = {
  learning: 'spellbook',
  cantripsKnown: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  ritualCasting: 'known',
  spellsKnown: [6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44],
  preparedLevelDivisor: 1,
}

export const loreCollegeSpellRules: SubclassSpellRules = {
  casting: null,
  extraSpells: [{ level: 6, count: 2 }],
}

// Au niveau 3, un des trois sorts de niveau 1 est de n'importe quelle école ; ceux appris aux niveaux 8, 14 et 20 aussi.
const ANY_SCHOOL_SPELLS = [{ level: 3, count: 1 }, { level: 8, count: 1 }, { level: 14, count: 1 }, { level: 20, count: 1 }]

export const eldritchKnightSpellRules: SubclassSpellRules = {
  casting: {
    type: 'third',
    listClassName: 'Magicien',
    schools: ['Abjuration', 'Evocation'],
    anySchoolSpells: ANY_SCHOOL_SPELLS,
    rules: {
      learning: 'known',
      cantripsKnown: [0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      ritualCasting: 'none',
      spellsKnown: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13],
      anyListSpells: [],
    },
  },
  extraSpells: [],
}

export const arcaneTricksterSpellRules: SubclassSpellRules = {
  casting: {
    type: 'third',
    listClassName: 'Magicien',
    schools: ['Enchantment', 'Illusion'],
    anySchoolSpells: ANY_SCHOOL_SPELLS,
    rules: {
      learning: 'known',
      cantripsKnown: [0, 0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      ritualCasting: 'none',
      spellsKnown: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13],
      anyListSpells: [],
    },
  },
  extraSpells: [],
}
