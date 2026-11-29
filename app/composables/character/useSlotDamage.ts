import type { RollFn } from '~/composables/useDiceRoller'
import { slotDamageDiceCount, type SlotDamage } from '~~/shared/rules/classResources'
import type { SlotsByType } from './useCharacterSpellcasting'

// Divine Smite: the slot is spent when the damage is rolled, once the player knows that the attack hit.
export const useSlotDamage = ({ spellSlots, roll }: { spellSlots: Ref<SlotsByType>, roll: RollFn }) => {
  const { t } = useI18n()

  const slots = computed(() => Object.entries(spellSlots.value.spellcasting)
    .map(([level, slot]) => ({ level: Number(level), max: slot.max, current: slot.current }))
    .filter(slot => slot.max > 0))

  const rollSlotDamage = (damage: SlotDamage, level: number, isBonusApplied: boolean): boolean => {
    const slot = spellSlots.value.spellcasting[level]
    if (!slot || slot.current < 1) return false
    slot.current -= 1
    roll(t('weapon_attack.roll.slot_damage', { name: damage.name, level }), 0, damage.sides, slotDamageDiceCount(damage, level, isBonusApplied), { damage: {} })
    return true
  }

  return { slots, rollSlotDamage }
}
