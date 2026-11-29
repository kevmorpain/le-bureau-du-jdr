import type { ContentPackInput, PackContent } from '../../shared/content-packs/pack'
import type { PointCasting } from '../../shared/rules/spellRules'
import { createFeature, createPack, createSpell } from './contentPack'

// Made-up values, on purpose unlike any published class.
export const POINTS: PointCasting = {
  costBase: 2,
  maxSpellLevel: [1, 1, 1, 2, 2, 2, ...Array<number>(14).fill(3)],
}
export const PREPARED_SPELLS = Array.from({ length: 20 }, (_, i) => 4 + i)
export const HIT_DICE_LIMIT = 3
export const STORE_MAX = 4
/** Spell level of each free cast, by class level. */
export const FREE_CASTS = [{ classLevel: 5, spellLevel: 5 }, { classLevel: 8, spellLevel: 7 }]
export const OPTION_GROUP = 'fake-options'

export const getPointPool = (classLevel: number) => 4 * classLevel

const fixed = (value: number) => ({ op: 'fixed' as const, value })

/** The fake class casts with points and cannot be combined with another one. */
export const createPointPack = (edit: (content: PackContent) => void = () => {}): ContentPackInput => createPack((content) => {
  Object.assign(content.classes[0]!, {
    spellcastingType: 'points',
    allowsMulticlass: false,
    spellRules: {
      learning: 'prepared',
      cantripsKnown: Array<number>(20).fill(0),
      ritualCasting: 'any',
      points: POINTS,
      preparedSpells: PREPARED_SPELLS,
    },
  })
  content.subclasses = [
    content.subclasses[0]!,
    { ...content.subclasses[0]!, key: 'other-subclass', name: 'Autre sous-classe factice', publicSpells: [] },
  ]
  content.features.push(
    createFeature({
      key: 'pool',
      name: 'Réserve factice',
      meta: { resource: 'spell_points', pool: true },
      maxUsesFormula: { op: 'mul', left: fixed(4), right: { op: 'var', name: 'class_level' } },
      rechargeType: 'long_rest',
    }),
    createFeature({ key: 'reduced', name: 'Version réduite', meta: { reducedCasting: { reduction: fixed(2), minCost: 1, ignoresOneFromClassLevel: 4 } } }),
    createFeature({ key: 'store', name: 'Coffre factice', meta: { pointStore: { resource: 'spell_points' } }, maxUsesFormula: fixed(STORE_MAX) }),
    createFeature({
      key: 'exchange',
      name: 'Échange factice',
      meta: { hitDiceExchange: { resource: 'spell_points' } },
      maxUsesFormula: fixed(HIT_DICE_LIMIT),
      rechargeType: 'long_rest',
    }),
    ...FREE_CASTS.map(({ classLevel, spellLevel }) => createFeature({
      key: `free-${spellLevel}`,
      name: `Gratuit ${spellLevel}`,
      levelRequired: classLevel,
      meta: { freeCast: { spellLevel } },
      maxUsesFormula: fixed(1),
      rechargeType: 'long_rest',
    })),
    createFeature({
      key: 'options',
      featureType: 'choice_carrier',
      levelRequired: 2,
      choices: [{
        kind: 'class_options',
        count: { op: 'lookup', table: [0, 1, 1, 2] },
        optionSource: { type: 'feature_group', group: 'class_option', key: OPTION_GROUP },
        replaceable: true,
      }],
    }),
    ...['first', 'second', 'third'].map(key => createFeature({
      key: `option-${key}`,
      name: `Option ${key}`,
      tag: 'class_option',
      optionKey: OPTION_GROUP,
      meta: { cost: { resource: 'spell_points', amount: 1, upgrades: [{ label: 'Version forte', amount: 2, minClassLevel: 4 }] } },
    })),
    ...['fake-subclass', 'other-subclass'].map(key => createFeature({
      key: `option-of-${key}`,
      name: `Option de ${key}`,
      featureType: 'subclass_feature',
      owner: { type: 'subclass', key },
      levelRequired: 2,
      tag: 'class_option',
      optionKey: OPTION_GROUP,
    })),
  )
  content.spells.push(
    ...[2, 3, 4, 5, 6, 7, 8].map(level => createSpell({ key: `level-${level}`, name: `Sort de niveau ${level}`, level, classes: [{ key: 'fake-class' }] })),
    createSpell({ key: 'any-ritual', name: 'Rituel hors liste', ritual: true, classes: [] }),
    createSpell({ key: 'high-ritual', name: 'Rituel trop haut', ritual: true, level: 4, classes: [] }),
    createSpell({ key: 'unlisted', name: 'Sort hors liste', classes: [] }),
  )
  edit(content)
})
