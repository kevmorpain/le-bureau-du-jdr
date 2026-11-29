import type { ProficiencyOverrideType } from '~~/shared/utils/proficiency_overrides'
import { LANGUAGE_LABELS } from '~~/shared/rules/languages'
import { TOOL_CATEGORIES } from '~~/shared/rules/tools'
import { armorProficiencyLabels, weaponProficiencyLabels } from '~~/shared/utils/item'

export type ListedProficiencyType = Extract<ProficiencyOverrideType, 'weapon' | 'armor' | 'tool' | 'language'>

export interface ProficiencyOptionGroup {
  label: string | null
  options: { value: string, label: string }[]
}

const WEAPONS: Record<string, string[]> = {
  'Armes simples de mêlée': [
    'Gourdin',
    'Dague',
    'Massue',
    'Hachette',
    'Javeline',
    'Marteau léger',
    'Masse d\'armes',
    'Bâton',
    'Serpe',
    'Lance',
  ],
  'Armes simples à distance': [
    'Arbalète légère',
    'Fléchette',
    'Fronde',
    'Arc court',
  ],
  'Armes de guerre de mêlée': [
    'Hache d\'armes',
    'Fléau d\'armes',
    'Coutille',
    'Hache à deux mains',
    'Épée à deux mains',
    'Hallebarde',
    'Lance d\'arçon',
    'Maillet',
    'Pique',
    'Épée longue',
    'Morgenstern',
    'Pic de guerre',
    'Rapière',
    'Cimeterre',
    'Épée courte',
    'Trident',
    'Fouet',
    'Marteau de guerre',
  ],
  'Armes de guerre à distance': [
    'Arbalète de poing',
    'Arbalète lourde',
    'Arc long',
    'Filet',
    'Sarbacane',
  ],
}

const toOptions = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))

const toGroups = (lists: Record<string, readonly string[]>): ProficiencyOptionGroup[] =>
  Object.entries(lists).map(([label, values]) => ({ label, options: values.map(value => ({ value, label: value })) }))

export const PROFICIENCY_OPTIONS: Record<ListedProficiencyType, ProficiencyOptionGroup[]> = {
  weapon: [{ label: 'Catégories', options: toOptions(weaponProficiencyLabels) }, ...toGroups(WEAPONS)],
  armor: [{ label: null, options: toOptions(armorProficiencyLabels) }],
  tool: toGroups(TOOL_CATEGORIES),
  language: [{ label: null, options: toOptions(LANGUAGE_LABELS) }],
}
