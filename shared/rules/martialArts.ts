import type { WeaponProperties } from '~~/server/db/schema/items'

// No inventory entry has this id: the unarmed strike is not an item.
export const UNARMED_ENTRY_ID = 0

// Its damage is 1 + the Strength modifier: no die.
export const UNARMED_STRIKE: WeaponProperties = { damage_dice: '', damage_type: 'bludgeoning', weapon_category: 'simple_melee', weapon_properties: [] }

const MONK_MARTIAL_WEAPON = 'épée courte'

export const isMonkWeapon = (name: string, props: WeaponProperties): boolean =>
  name.toLowerCase() === MONK_MARTIAL_WEAPON
  || (props.weapon_category === 'simple_melee' && !props.weapon_properties.some(property => property === 'two_handed' || property === 'heavy'))

export const martialArtsApplies = (die: number | null, worn: { body: boolean, shield: boolean }): die is number =>
  die !== null && !worn.body && !worn.shield

const sidesOf = (dice: string): number => Number(dice.split('d')[1] ?? 0)

// The martial arts die replaces the weapon's only when it is bigger.
export const withMartialArtsDie = (dice: string, die: number): string =>
  sidesOf(dice) >= die ? dice : `1d${die}`
