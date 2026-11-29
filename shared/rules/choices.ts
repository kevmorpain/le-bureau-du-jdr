import { z } from 'zod'
import type { FeatureTag } from './featureTags'
import type { FeatCategory } from './featCategories'
import type { SkillKey } from './skills'
import type { AbilityKey } from './abilities'

export type { FeatCategory } from './featCategories'

// `kind` au pluriel (`invocations`) nomme le point de choix ; le `FeatureTag` au singulier nomme le groupe d'options.
export const CHOICE_KINDS = [
  'subclass',
  'lineage',
  'pact_boon',
  'fighting_style',
  'additional_fighting_style',
  'expertise',
  'invocations',
  'asi_or_feat',
  'metamagic',
  'maneuvers',
  'elemental_disciplines',
  // Options of one class, in a group named in the database (`features.option_key`).
  'class_options',
  // Same for the options of one background.
  'origin_options',
  'ability_scores',
  'skill',
  'language',
  'tool',
  'cantrip',
  // A spell that a feat gives, and that is derived (`sheetGrantedSpells`).
  'granted_spell',
  'spell',
  'ancestry',
  'weapon_mastery',
  'terrain',
  'favored_enemy',
  'spellcasting_ability',
] as const

export type ChoiceKind = (typeof CHOICE_KINDS)[number]

export const choiceKindEnum = z.enum(CHOICE_KINDS)

// Point de choix déclaré par un seed sur une feature (trait d'espèce ou de lignée, porteur de classe ou
// d'historique), `count` fixe.
export interface FeatureChoice {
  kind: ChoiceKind
  count: number
  optionSource: OptionSource
}

// Choix dont chaque pick est une maîtrise (valeur typée sans table), un sort mineur ou un simple libellé (terrain
// du Cercle de la terre ou du Rôdeur, ennemi juré, caractéristique d'incantation de la Fadette) : ils passent par un chemin générique
// (`choicePicks`). Les autres ont chacun leur champ dédié. Seules les maîtrises se dérivent en effets ; un
// libellé est lu tel quel par ce qui en dépend.
export const VALUE_CHOICE_KINDS = ['skill', 'tool', 'language'] as const satisfies readonly ChoiceKind[]
export const SPELL_CHOICE_KINDS = ['cantrip', 'granted_spell'] as const satisfies readonly ChoiceKind[]
export const LABEL_CHOICE_KINDS = ['terrain', 'favored_enemy', 'spellcasting_ability'] as const satisfies readonly ChoiceKind[]
export const PICK_CHOICE_KINDS: readonly ChoiceKind[] = [...VALUE_CHOICE_KINDS, ...SPELL_CHOICE_KINDS, ...LABEL_CHOICE_KINDS]

// Choix d'une option parmi un groupe de features (`feature_group`), par le chemin générique des `featurePicks` : chaque
// pick est matérialisé sur la fiche.
export const FEATURE_PICK_KINDS = [
  'fighting_style',
  'additional_fighting_style',
  'pact_boon',
  'invocations',
  'metamagic',
  'maneuvers',
  'elemental_disciplines',
  'class_options',
  'origin_options',
] as const satisfies readonly ChoiceKind[]

// Les manifestations et les options de classe se remplacent à chaque niveau de la classe, même quand le niveau n'en donne aucune nouvelle ; les autres
// points de choix remplaçables (manœuvres, disciplines) ne s'échangent qu'en en apprenant de nouvelles.
export const REPLACEABLE_EVERY_LEVEL_KINDS = ['invocations', 'class_options'] as const satisfies readonly ChoiceKind[]

// `proficient_skills` / `proficient_weapons` se résolvent contre l'état du perso (non cachables) ; le reste via le catalogue.
export type OptionSource
  = | { type: 'enum', values: string[] }
    | { type: 'subclasses' }
    | { type: 'lineages' } // sous-races 2014 / lignées 2024 de l'espèce propriétaire (D17)
    // `key`: required by `class_option` and `origin_option`, and only by them. The options belong to the class, to one of
    // its subclasses, or to the background; a feat offers those of a class of its pack. `isSwappable`: the sheet may
    // replace the option at any time.
    | { type: 'feature_group', group: FeatureTag, key?: string, isSwappable?: boolean }
    | { type: 'skills', from: SkillKey[] | 'all' }
    | { type: 'proficient_skills' }
    | { type: 'proficient_weapons' } // maîtrise d'armes 5.5 : N armes parmi celles déjà maîtrisées
    | { type: 'languages', from?: string[] }
  // `orLanguages` : une langue au choix peut remplacer l'outil (Marchand de guilde).
    | { type: 'tools', from?: string[], orLanguages?: boolean }
    | { type: 'abilities', from: AbilityKey[], distributions: ('2+1' | '1+1+1')[] }
    // Any spell of a class list. `schoolsByOption`: schools that each option the character picked gives access to, by the
    // `contentKey` of the option.
    | { type: 'listed_spells', level: number, schoolsByOption: Record<string, string[]> }
    | { type: 'spells', spellClass: string, maxLevel?: number, cantripsOnly?: boolean }
    | { type: 'feats', category?: FeatCategory }
