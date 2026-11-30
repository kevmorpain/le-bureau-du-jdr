import type { ContentPackInput, PackContent } from '../../shared/content-packs/pack'
import { createFeature, createSpell } from './contentPack'
import { createPointPack } from './pointPack'

// Made-up values, on purpose unlike any published content.
export const ORIGIN_GROUP = 'fake-paths'
export const SWAP_GROUP = 'fake-tools'
export const FEAT_LEVEL = 3
export const RESERVED_POINTS = 3
export const TABLE_ENTRIES = [{ min: 1, max: 2, text: 'Résultat bas' }, { min: 3, max: 6, text: 'Résultat haut' }]

const fixed = (value: number) => ({ op: 'fixed' as const, value })
const none = { owner: null, levelRequired: null }
const background = { type: 'background' as const, key: 'fake-background' }

export const createOriginPack = (edit: (content: PackContent) => void = () => {}): ContentPackInput => createPointPack((content) => {
  content.backgrounds.push({ ...content.backgrounds[0]!, key: 'other-background', name: 'Autre historique factice' })
  Object.assign(content.backgrounds[0]!, {
    prerequisite: { creatureType: 'fey', isExcluded: true },
    startingEquipment: [{ fixed: [{ item: 'Objet fake-item' }, { po: 7 }] }],
    suggestions: { personality: ['Trait factice'], ideals: [], bonds: [], flaws: [] },
    publicSpells: ['Sort public'],
  })
  Object.assign(content.classes[0]!, {
    startingEquipment: [{ options: [{ refs: [{ pack: 'scholar' }] }, { refs: [{ pick: { tool: 'musical' } }] }] }],
  })
  content.rollTables.push({ key: 'fake-table', name: 'Table factice', die: 6, entries: TABLE_ENTRIES })

  content.features.push(
    createFeature({
      key: 'species-scores',
      featureType: 'species_trait',
      owner: { type: 'species', key: 'fake-species' },
      levelRequired: null,
      choices: [{ kind: 'ability_scores', count: fixed(1), optionSource: { type: 'abilities', from: ['str', 'dex', 'con'], distributions: ['2+1'] }, replaceable: false }],
    }),
    createFeature({
      key: 'lineage-magic',
      name: 'Magie factice',
      featureType: 'lineage_feature',
      owner: { type: 'lineage', key: 'fake-lineage' },
      levelRequired: null,
      maxUsesFormula: fixed(2),
      rechargeType: 'long_rest',
      meta: { grantedSpells: { abilities: ['int', 'cha'], castLevel: { op: 'floor', value: { op: 'div', left: { op: 'var', name: 'level' }, right: fixed(3) } } } },
      effects: [{ type: 'spell_grant', value: { level: 1, spellcastingAbility: 'int', spellName: 'Sort granted-spell', countPerLongRest: 2, slotUse: 'none' } }],
    }),

    // A background that gives a feat and a choice, on which a spell then depends.
    createFeature({
      key: 'given-feat',
      name: 'Don offert',
      featureType: 'feat',
      ...none,
      owner: background,
      rollTable: 'fake-table',
      maxUsesFormula: fixed(2),
      rechargeType: 'long_rest',
      prerequisites: { requiredBackgroundKey: 'fake-background' },
      choices: [{ kind: 'spellcasting_ability', count: fixed(1), optionSource: { type: 'enum', values: ['int', 'cha'] }, replaceable: false }],
    }),
    createFeature({
      key: 'paths',
      featureType: 'choice_carrier',
      owner: background,
      choices: [{ kind: 'origin_options', count: fixed(1), optionSource: { type: 'feature_group', group: 'origin_option', key: ORIGIN_GROUP }, replaceable: false }],
    }),
    ...['first', 'second'].map(key => createFeature({
      key: `path-${key}`,
      name: `Voie ${key}`,
      featureType: 'background_feature',
      owner: background,
      levelRequired: null,
      tag: 'origin_option',
      optionKey: ORIGIN_GROUP,
      meta: { grantedSpells: { abilityFrom: 'given-feat' } },
      effects: [
        { type: 'spell_grant', value: { level: 0, spellcastingAbility: 'int', spellName: `Tour ${key}`, countPerLongRest: null, slotUse: 'none' } },
        ...(key === 'first' ? [{ type: 'darkvision' as const, value: { range: 9 } }] : []),
      ],
    })),
    // Same group key, for another background.
    createFeature({
      key: 'other-paths',
      featureType: 'choice_carrier',
      owner: { type: 'background', key: 'other-background' },
      choices: [{ kind: 'origin_options', count: fixed(1), optionSource: { type: 'feature_group', group: 'origin_option', key: ORIGIN_GROUP }, replaceable: false }],
    }),
    createFeature({
      key: 'path-other',
      name: 'Voie d\'ailleurs',
      featureType: 'background_feature',
      owner: { type: 'background', key: 'other-background' },
      levelRequired: null,
      tag: 'origin_option',
      optionKey: ORIGIN_GROUP,
    }),
    createFeature({
      key: 'next-feat',
      name: 'Don suivant',
      featureType: 'feat',
      ...none,
      levelRequired: FEAT_LEVEL,
      maxUsesFormula: fixed(1),
      rechargeType: 'long_rest',
      meta: { grantedSpells: { abilityFrom: 'given-feat', castLevel: fixed(2) } },
      prerequisites: { requiredFeatureKey: 'given-feat' },
      choices: [{
        kind: 'granted_spell',
        count: fixed(1),
        optionSource: { type: 'listed_spells', level: 1, schoolsByOption: { 'path-first': ['Evocation'], 'path-second': ['Abjuration'] } },
        replaceable: false,
      }],
    }),
    createFeature({ key: 'background-feat', name: 'Don réservé', featureType: 'feat', ...none, prerequisites: { requiredBackgroundKey: 'fake-background' } }),
    createFeature({ key: 'species-feat', name: 'Don d\'espèce', featureType: 'feat', ...none, prerequisites: { requiredSpeciesKey: 'fake-species' } }),

    // A feat that offers the options of a class, with points for them only.
    createFeature({
      key: 'option-feat',
      name: 'Don à options',
      featureType: 'feat',
      ...none,
      maxUsesFormula: fixed(RESERVED_POINTS),
      rechargeType: 'long_rest',
      meta: { resource: 'option_points', pool: true },
      choices: [{ kind: 'class_options', count: fixed(1), optionSource: { type: 'feature_group', group: 'class_option', key: 'fake-options' }, replaceable: true }],
    }),

    // Options that may change at any time.
    createFeature({
      key: 'tools',
      featureType: 'choice_carrier',
      levelRequired: 2,
      choices: [{ kind: 'class_options', count: fixed(1), optionSource: { type: 'feature_group', group: 'class_option', key: SWAP_GROUP, isSwappable: true }, replaceable: false }],
    }),
    ...['first', 'second'].map(key => createFeature({ key: `tool-${key}`, name: `Outil ${key}`, levelRequired: null, tag: 'class_option', optionKey: SWAP_GROUP })),
  )
  content.spells.push(
    ...['first', 'second'].map(key => createSpell({ key: `trick-${key}`, name: `Tour ${key}`, level: 0, classes: [] })),
    createSpell({ key: 'warding', name: 'Sort d\'abjuration', school: 'Abjuration' }),
    createSpell({ key: 'background-spell', name: 'Sort d\'historique', classes: [], backgrounds: [{ key: 'fake-background' }], range: 0, rangeLabel: 'À vue' }),
  )
  edit(content)
})
