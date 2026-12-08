import type { RollFn } from '~/composables/useDiceRoller'
import { getStoreSpellBonus, type StoreSpellBonus } from '~~/shared/rules/pointStore'
import type { CharacterSpellWithSpell } from './useCharacterSpells'
import type { PointStore } from './usePointStores'

export interface StoreBonusCast {
  level: number
  bonuses: StoreSpellBonus[]
  hasRolledDamage: boolean
}

export const useStoreSpellBonuses = ({ stores, roll }: { stores: Ref<PointStore[]>, roll: RollFn }) => {
  const { t } = useI18n()

  const getSpellBonuses = ({ spell }: CharacterSpellWithSpell, castLevel: number): StoreSpellBonus[] =>
    stores.value.flatMap(({ bonuses }) => (bonuses && getStoreSpellBonus(bonuses, spell, castLevel)) ?? [])

  const getItemsWithoutMaterial = ({ spell }: CharacterSpellWithSpell): string[] =>
    stores.value.flatMap(({ bonuses }) => (bonuses?.spellsWithoutMaterial.includes(spell.name) ? [bonuses.name] : []))

  // Last cast of each spell, with what the objects held at that time: a later transfer changes nothing. Session state,
  // deliberately not persisted.
  const lastCasts = ref<Record<number, StoreBonusCast>>({})

  const recordCast = (characterSpell: CharacterSpellWithSpell, level: number) => {
    const cast = { level, bonuses: getSpellBonuses(characterSpell, level), hasRolledDamage: false }
    lastCasts.value = { ...lastCasts.value, [characterSpell.spellId]: cast }
  }

  const getLastCast = ({ spellId }: CharacterSpellWithSpell): StoreBonusCast | null => {
    const cast = lastCasts.value[spellId]
    return cast?.bonuses.length ? cast : null
  }

  // Rolled once the player knows that a creature was hit or failed its saving throw.
  const rollBonusDamage = (characterSpell: CharacterSpellWithSpell) => {
    const cast = getLastCast(characterSpell)
    if (!cast || cast.hasRolledDamage) return
    cast.hasRolledDamage = true
    // Only attack spells double their dice on a critical hit.
    const options = characterSpell.spell.attackType != null ? { damage: {} } : undefined
    for (const { name, damages } of cast.bonuses) {
      for (const { count, sides } of damages) {
        roll(t('sheet.store_bonus.roll_label', { spell: characterSpell.spell.name, name }), 0, sides, count, options)
      }
    }
  }

  return { getSpellBonuses, getItemsWithoutMaterial, recordCast, getLastCast, rollBonusDamage }
}
