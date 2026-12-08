import type { Client } from '@libsql/client'
import {
  CONTENT_SECTIONS, type ContentPackInput, type PackContent, type PackFeature, type PackItem, type PackSpell,
} from '../../shared/content-packs/pack'

// Made-up content only: the real one never enters the repository.

export const PACK_KEY = 'fake-pack'
export const HOMONYM_CLASS = 'Classe homonyme'
export const HOMONYM_SPELL = 'Sort homonyme'

export const createFeature = (over: Partial<PackFeature> & Pick<PackFeature, 'key'>): PackFeature => ({
  name: `Capacité ${over.key}`,
  description: 'Description factice',
  featureType: 'class_feature',
  owner: { type: 'class', key: 'fake-class' },
  levelRequired: 1,
  tag: null,
  optionKey: null,
  actionType: null,
  maxUsesFormula: null,
  rechargeType: null,
  meta: null,
  prerequisites: null,
  rollTable: null,
  effects: [],
  choices: [],
  ...over,
})

export const createSpell = (over: Partial<PackSpell> & Pick<PackSpell, 'key'>): PackSpell => ({
  name: `Sort ${over.key}`,
  level: 1,
  castingTime: '1 action',
  range: 18,
  isTouch: false,
  rangeLabel: null,
  components: ['V', 'S'],
  material: null,
  materialCost: null,
  ritual: false,
  concentration: true,
  durationUnit: 'minute',
  durationValue: 1,
  durationText: null,
  description: 'Description factice',
  school: 'Evocation',
  dc: null,
  attackType: null,
  areaOfEffect: null,
  damages: null,
  heal: null,
  multiAttack: null,
  classes: [{ key: 'fake-class' }],
  subclasses: [],
  backgrounds: [],
  ...over,
})

export const createItem = (key: string): PackItem => ({
  key,
  name: `Objet ${key}`,
  description: null,
  itemType: 'equipment',
  properties: { category: 'Divers' },
  maxUses: null,
  rechargeType: null,
  rechargeDice: null,
  rarity: null,
  requiresAttunement: false,
  attunementNote: null,
  weightG: 500,
  costCp: 100,
  lotSize: 1,
  effects: [{ type: 'armor_class_bonus', value: { amount: 1 } }],
})

const zeros = Array<number>(20).fill(0)

const createContent = (): PackContent => ({
  classes: [{
    key: 'fake-class',
    name: HOMONYM_CLASS,
    description: 'Description de classe factice',
    hitDice: '1d10',
    subclassLevel: 2,
    spellcastingType: 'full',
    spellcastingAbility: 'wis',
    spellRules: {
      learning: 'known',
      cantripsKnown: zeros,
      ritualCasting: 'none',
      spellsKnown: Array.from({ length: 20 }, (_, i) => i + 2),
      anyListSpells: [],
    },
    allowsMulticlass: true,
    startingEquipment: [],
    multiclassSkillCount: 1,
    multiclassPrerequisites: [{ wis: 13 }],
    publicSpells: ['Sort public'],
  }],
  subclasses: [
    {
      key: 'fake-subclass',
      class: { key: 'fake-class' },
      name: 'Sous-classe factice',
      description: null,
      spellcastingAbility: null,
      spellRules: null,
      publicSpells: ['Autre sort public'],
    },
    {
      key: 'caster-subclass',
      class: { publicName: 'Classe sans magie' },
      name: 'Sous-classe lanceuse factice',
      description: null,
      spellcastingAbility: 'int',
      spellRules: {
        casting: {
          type: 'third',
          listClassName: HOMONYM_CLASS,
          schools: ['Evocation'],
          anySchoolSpells: [],
          rules: { learning: 'known', cantripsKnown: zeros, ritualCasting: 'none', spellsKnown: [0, 0, ...Array<number>(18).fill(2)], anyListSpells: [] },
        },
        extraSpells: [],
      },
      publicSpells: [],
    },
  ],
  species: [{ key: 'fake-species', name: 'Espèce factice', description: 'Description d\'espèce factice', size: 'M', speed: 9, creatureTypes: ['humanoid'] }],
  lineages: [{ key: 'fake-lineage', species: { key: 'fake-species' }, name: 'Lignée factice', description: null }],
  backgrounds: [{
    key: 'fake-background',
    name: 'Historique factice',
    description: 'Description factice',
    skillProficiencies: [],
    toolProficiencies: [],
    languageProficiencies: [],
    featureName: '',
    featureDescription: '',
    prerequisite: null,
    startingEquipment: [],
    suggestions: { personality: [], ideals: [], bonds: [], flaws: [] },
    publicSpells: [],
  }],
  rollTables: [],
  features: [
    createFeature({
      key: 'class-proficiencies',
      featureType: 'proficiency_grant',
      effects: [
        { type: 'saving_throw_proficiency', value: { ability: 'wis' } },
        { type: 'proficiency', value: 'light' },
      ],
    }),
    createFeature({
      key: 'class-skills',
      featureType: 'choice_carrier',
      choices: [{ kind: 'skill', count: { op: 'fixed', value: 2 }, optionSource: { type: 'skills', from: ['arcana', 'nature', 'religion'] }, replaceable: false }],
    }),
    createFeature({
      key: 'subclass-choice',
      featureType: 'choice_carrier',
      levelRequired: 2,
      choices: [{ kind: 'subclass', count: { op: 'fixed', value: 1 }, optionSource: { type: 'subclasses' }, replaceable: false }],
    }),
    createFeature({
      key: 'passive',
      maxUsesFormula: { op: 'var', name: 'prof_bonus' },
      rechargeType: 'long_rest',
      effects: [{ type: 'darkvision', value: { range: 18 } }],
    }),
    createFeature({ key: 'later-passive', levelRequired: 3 }),
    createFeature({
      key: 'subclass-feature',
      featureType: 'subclass_feature',
      owner: { type: 'subclass', key: 'fake-subclass' },
      levelRequired: 2,
      effects: [{ type: 'always_prepared_spell', value: { spellName: 'Sort granted-spell', unlockLevel: 2 } }],
    }),
    createFeature({
      key: 'species-trait',
      featureType: 'species_trait',
      owner: { type: 'species', key: 'fake-species' },
      levelRequired: null,
      choices: [{ kind: 'lineage', count: { op: 'fixed', value: 1 }, optionSource: { type: 'lineages' }, replaceable: false }],
    }),
    createFeature({ key: 'lineage-trait', featureType: 'lineage_feature', owner: { type: 'lineage', key: 'fake-lineage' } }),
    createFeature({
      key: 'background-proficiencies',
      featureType: 'proficiency_grant',
      owner: { type: 'background', key: 'fake-background' },
      effects: [{ type: 'skill_proficiency', value: { skill: 'arcana' } }],
    }),
    createFeature({ key: 'fake-feat', featureType: 'feat', owner: null, levelRequired: null, prerequisites: { requiredSpellName: 'Sort public' } }),
  ],
  spells: [
    createSpell({ key: 'homonym-spell', name: HOMONYM_SPELL, classes: [{ key: 'fake-class' }, { publicName: 'Classe publique' }] }),
    createSpell({ key: 'second-spell', damages: [{ damage_type: 'fire', damage_at_slot_level: { 1: '2d6', 2: '3d6' } }] }),
    createSpell({ key: 'subclass-spell', classes: [], subclasses: [{ key: 'fake-subclass' }] }),
    createSpell({ key: 'granted-spell', classes: [] }),
  ],
  items: [createItem('fake-item')],
})

/** Counts follow the content unless `edit` breaks them afterwards. */
export function createPack(edit: (content: PackContent) => void = () => {}, over: Partial<ContentPackInput> = {}): ContentPackInput {
  const content = createContent()
  edit(content)
  const counts = Object.fromEntries(CONTENT_SECTIONS.map(section => [section, content[section].length])) as ContentPackInput['counts']
  return { formatVersion: 6, pack: { key: PACK_KEY, name: 'Paquet factice' }, counts, content, ...over }
}

export const removeByKey = <T extends { key: string }>(list: T[], ...keys: string[]) => {
  for (const key of keys) list.splice(list.findIndex(element => element.key === key), 1)
}

const CONTENT_TABLES = [
  'classes', 'subclasses', 'character_species', 'species_lineages', 'backgrounds', 'features', 'spells', 'items', 'progression',
  'feature_effects', 'item_effects', 'species_features', 'background_features', 'spell_classes', 'spell_subclasses',
  'spell_backgrounds', 'roll_tables',
]
const SHEET_TABLES = ['character_sheets', 'character_classes', 'character_features', 'character_spells', 'character_choices', 'character_inventory']

/** Every row of these tables, to prove that nothing moved. */
export async function dumpTables(client: Client, tables: string[]): Promise<Record<string, unknown[]>> {
  const dump: Record<string, unknown[]> = {}
  for (const table of tables) dump[table] = (await client.execute(`SELECT * FROM ${table} ORDER BY rowid`)).rows.map(row => ({ ...row }))
  return dump
}

export const dumpContent = (client: Client) => dumpTables(client, ['content_packs', 'content_pack_users', 'effects', ...CONTENT_TABLES])
export const dumpSheets = (client: Client) => dumpTables(client, SHEET_TABLES)

/** Rows of every pack but this one, and the public ones. */
export async function dumpOutsidePack(client: Client, packId: number): Promise<Record<string, unknown[]>> {
  const dump: Record<string, unknown[]> = {}
  for (const table of ['classes', 'subclasses', 'character_species', 'species_lineages', 'backgrounds', 'features', 'spells', 'items', 'roll_tables']) {
    dump[table] = (await client.execute({ sql: `SELECT * FROM ${table} WHERE pack_id IS NULL OR pack_id <> ? ORDER BY id`, args: [packId] }))
      .rows.map(row => ({ ...row }))
  }
  return dump
}
