import type { CreatureType } from '~~/shared/rules/creatureTypes'

const HUMANOIDS = [
  'Humain', 'Elfe', 'Haut-elfe', 'Elfe des bois', 'Elfe noir', 'Nain', 'Nain des collines', 'Nain des montagnes',
  'Halfelin', 'Halfelin pied-léger', 'Halfelin robuste', 'Gnome', 'Gnome des roches', 'Gnome des forêts',
  'Demi-elfe', 'Demi-orc', 'Tieffelin', 'Tieffelin (Asmodée)', 'Drakéide',
]

export const CREATURE_TYPES_BY_SPECIES: Record<string, CreatureType[]> = {
  ...Object.fromEntries(HUMANOIDS.map((name): [string, CreatureType[]] => [name, ['humanoid']])),
  Fadette: ['fey'],
}

export const getCreatureTypes = (species: { name: string, ruleset?: string }): CreatureType[] | null =>
  species.ruleset === '5.5' ? null : CREATURE_TYPES_BY_SPECIES[species.name] ?? null
