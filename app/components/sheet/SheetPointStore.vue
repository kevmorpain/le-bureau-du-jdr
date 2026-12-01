<template>
  <div class="store">
    <DsGroupTitle :label="store.name" />
    <template v-if="isUsable">
      <p class="store__held">
        <b v-if="store.entry?.item">{{ store.entry.item.name }}</b>
        {{ $t('sheet.resources.store.held', { held: store.held, max: store.max }) }}
      </p>
      <div
        v-if="group"
        class="store__actions"
      >
        <DsNumberField
          v-model="amount"
          :label="$t('sheet.resources.amount')"
          :min="1"
          :max="Math.max(1, store.max, store.held)"
        />
        <DsButton
          variant="secondary"
          :label="$t('sheet.resources.store.put')"
          :disabled="!canMove(validAmount)"
          @click="transferToStore(group, store, validAmount)"
        />
        <DsButton
          variant="secondary"
          :label="$t('sheet.resources.store.take')"
          :disabled="!canMove(-validAmount)"
          @click="transferToStore(group, store, -validAmount)"
        />
        <DsLinkButton
          v-if="store.held > 0"
          :label="$t('sheet.resources.store.empty')"
          @click="setFeatureSpent(store.featureId, 0)"
        />
      </div>
      <ul
        v-if="bonusLines.length"
        class="store__held"
      >
        <li
          v-for="line in bonusLines"
          :key="line"
        >
          {{ line }}
        </li>
      </ul>
      <p
        v-if="!store.canTransfer"
        class="store__note"
        role="note"
      >
        {{ $t('sheet.resources.store.not_equipped') }}
      </p>
      <p class="store__note">
        {{ $t('sheet.resources.store.note') }}
      </p>
    </template>
    <p
      v-else
      class="store__note"
    >
      {{ $t('sheet.resources.store.no_item') }}
    </p>
    <DsButton
      v-if="store.needsItem"
      variant="secondary"
      :label="$t(`sheet.resources.store.${store.entry ? 'replace_item' : 'create_item'}`)"
      class="store__create"
      @click="openStoreItem(store.featureId)"
    />
  </div>
</template>

<script lang="ts" setup>
import { useClassResources } from '~/composables/character/useClassResources'
import type { PointStore } from '~/composables/character/usePointStores'
import { useSheetWindows } from '~/composables/character/useSheetWindows'
import { transferPoints } from '~~/shared/rules/spellPoints'

const { characterSheet, store } = defineProps<{ characterSheet: CharacterSheet, store: PointStore }>()

const { t } = useI18n()
const characterSheetRef = toRef(() => characterSheet)
const { resourceGroups } = useCharacterSheet(characterSheetRef)
const { transferToStore, setFeatureSpent } = useClassResources(characterSheetRef)
const { openStoreItem } = useSheetWindows(characterSheetRef)

const group = computed(() => resourceGroups.value.find(({ key }) => key === store.resource))
const isUsable = computed(() => !store.needsItem || !!store.entry)

const bonusLines = computed(() => {
  if (!store.bonuses) return []
  const { healingPerLevel, damages, summonArmorClass, spellsWithoutMaterial } = store.bonuses
  return [
    ...(healingPerLevel ? [t('sheet.store_bonus.healing_per_level', { n: healingPerLevel })] : []),
    ...damages.map(({ count, sides, damageType }) =>
      t('sheet.store_bonus.damage', { dice: `${count}d${sides} ${t(`damage_types.${damageType}`, 1)}` })),
    ...(summonArmorClass ? [t('sheet.store_bonus.summon_armor_class', { n: summonArmorClass })] : []),
    ...spellsWithoutMaterial.map(spell => t('sheet.store_bonus.spell_without_material', { spell })),
  ]
})

const amount = ref<number | null>(1)
const validAmount = computed(() => (amount.value && amount.value > 0 ? Math.round(amount.value) : 0))

// All of it or nothing: the button says how much moves.
const canMove = (moved: number): boolean => {
  if (moved === 0 || !store.canTransfer || !group.value) return false
  const after = transferPoints({ spent: group.value.spent, poolMax: group.value.max ?? 0, held: store.held, storeMax: store.max }, moved)
  return after.held - store.held === moved
}
</script>

<style scoped>
.store {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.store__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.store__held { font-size: 13px; }

.store__note {
  font-size: 12px;
  color: var(--color-ds-mute);
}

.store__create { align-self: flex-start; }
</style>
