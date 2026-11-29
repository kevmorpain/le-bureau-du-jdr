import type { RollFn } from '~/composables/useDiceRoller'
import type { WeaponStats } from './useCharacterInventory'

type WeaponAttackDeps = {
  equippedWeaponStats: Ref<WeaponStats[]>
  spendAmmunition: (entryId: number) => boolean
  roll: RollFn | undefined
}

const parseDice = (dice: string): { count: number, sides: number } => {
  const [count, sides] = dice.split('d').map(Number)
  return { count: count || 1, sides: sides || 6 }
}

export const useWeaponAttacks = ({ equippedWeaponStats, spendAmmunition, roll }: WeaponAttackDeps) => {
  const { t } = useI18n()
  const toast = useToast()

  const weaponStatsByEntry = computed(() => new Map(equippedWeaponStats.value.map(weapon => [weapon.entryId, weapon])))

  // False when the attack could not be made: the caller must not count its action.
  const rollAttack = (entryId: number): boolean => {
    const weapon = weaponStatsByEntry.value.get(entryId)
    if (!weapon) return false
    if (weapon.throwing && weapon.thrown) {
      roll?.(t('weapon_attack.roll.throw', { weapon: weapon.name }), weapon.thrown.attackBonus, 20, 1, {
        d20: { type: 'attack', weapon: true, extra: weapon.thrown.attackRollSources },
      })
      return true
    }
    if (!spendAmmunition(entryId)) {
      toast.add({
        title: t('weapon_attack.no_ammunition.title', { ammunition: weapon.ammunition?.label }),
        description: t('weapon_attack.no_ammunition.description', { weapon: weapon.name }),
        color: 'warning',
      })
      return false
    }
    roll?.(t('weapon_attack.roll.attack', { weapon: weapon.name }), weapon.attackBonus, 20, 1, {
      d20: { type: 'attack', weapon: true, strengthMelee: weapon.usesStrength, extra: weapon.attackRollSources },
    })
    return true
  }

  const rollDamage = (entryId: number) => {
    const weapon = weaponStatsByEntry.value.get(entryId)
    if (!weapon) return
    if (weapon.throwing && weapon.thrown) {
      const { count, sides } = parseDice(weapon.thrown.damageDice)
      roll?.(t('weapon_attack.roll.damage_thrown', { weapon: weapon.name }), weapon.thrown.damageBonus, sides, count, {
        damage: { weaponDie: { melee: false } },
      })
      return
    }
    const { count, sides } = parseDice(weapon.damageDice)
    const label = weapon.usingTwoHanded
      ? t('weapon_attack.roll.damage_two_handed', { weapon: weapon.name })
      : t('weapon_attack.roll.damage', { weapon: weapon.name })
    roll?.(label, weapon.damageBonus, sides, count, { damage: { weaponDie: { melee: !weapon.isRanged } } })
  }

  const rollOffhandDamage = (entryId: number) => {
    const weapon = weaponStatsByEntry.value.get(entryId)
    if (!weapon) return
    const { count, sides } = parseDice(weapon.damageDice)
    roll?.(t('weapon_attack.roll.damage_offhand', { weapon: weapon.name }), weapon.damageBonusOffhand, sides, count, {
      damage: { weaponDie: { melee: !weapon.isRanged } },
    })
  }

  const rollExtraDice = (entryId: number, dice: WeaponStats['extraDamageDice'][number]) => {
    const weapon = weaponStatsByEntry.value.get(entryId)
    if (weapon) roll?.(t('weapon_attack.roll.extra', { name: dice.name, weapon: weapon.name }), 0, dice.sides, dice.count, { damage: {} })
  }

  return { weaponStatsByEntry, rollAttack, rollDamage, rollOffhandDamage, rollExtraDice }
}
