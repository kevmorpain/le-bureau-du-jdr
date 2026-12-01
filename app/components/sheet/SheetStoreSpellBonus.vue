<template>
  <div
    v-if="bonuses.length || lastCast || itemsWithoutMaterial.length"
    class="bonus"
  >
    <p
      v-for="name in itemsWithoutMaterial"
      :key="name"
    >
      {{ $t('sheet.store_bonus.without_material', { name }) }}
    </p>
    <div
      v-for="bonus in bonuses"
      :key="bonus.name"
    >
      <span class="ds-label">{{ $t('sheet.store_bonus.at_level', { name: bonus.name, level }) }}</span>
      <p
        v-for="line in getLines(bonus)"
        :key="line"
      >
        {{ line }}
      </p>
    </div>
    <div
      v-if="lastCast"
      class="bonus__cast"
    >
      <div
        v-for="bonus in lastCast.bonuses"
        :key="bonus.name"
      >
        <span class="ds-label">{{ $t('sheet.store_bonus.last_cast', { name: bonus.name, level: lastCast.level }) }}</span>
        <p v-if="bonus.healing">
          {{ $t('sheet.store_bonus.healing', { n: bonus.healing }) }}
        </p>
      </div>
      <p v-if="lastCast.hasRolledDamage">
        {{ $t('sheet.store_bonus.rolled') }}
      </p>
      <DsButton
        v-else-if="castDice"
        variant="secondary"
        :label="$t('sheet.store_bonus.roll', { dice: castDice })"
        class="bonus__roll"
        @click="emit('roll')"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { StoreBonusCast } from '~/composables/character/useStoreSpellBonuses'
import type { StoreSpellBonus } from '~~/shared/rules/pointStore'

const { bonuses, level, lastCast, itemsWithoutMaterial } = defineProps<{
  bonuses: StoreSpellBonus[]
  level: number
  lastCast: StoreBonusCast | null
  itemsWithoutMaterial: string[]
}>()

const emit = defineEmits<{ roll: [] }>()

const { t } = useI18n()

const getDice = ({ damages }: StoreSpellBonus): string[] =>
  damages.map(({ count, sides, damageType }) => `${count}d${sides} ${t(`damage_types.${damageType}`, 1)}`)

const getLines = (bonus: StoreSpellBonus): string[] => [
  ...(bonus.healing ? [t('sheet.store_bonus.healing', { n: bonus.healing })] : []),
  ...getDice(bonus).map(dice => t('sheet.store_bonus.damage', { dice })),
]

const castDice = computed(() => (lastCast?.bonuses ?? []).flatMap(getDice).join(' + '))
</script>

<style scoped>
.bonus,
.bonus__cast {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}

.bonus__cast {
  padding: 8px 12px;
  background: var(--color-ds-panel-raised);
}

.bonus__roll { align-self: flex-start; }
</style>
