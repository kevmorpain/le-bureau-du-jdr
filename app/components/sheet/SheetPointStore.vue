<template>
  <div class="store">
    <DsGroupTitle :label="store.name" />
    <p class="store__held">
      {{ $t('sheet.resources.store.held', { held: store.held, max: store.max }) }}
    </p>
    <div class="store__actions">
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
        @click="emit('transfer', validAmount)"
      />
      <DsButton
        variant="secondary"
        :label="$t('sheet.resources.store.take')"
        :disabled="!canMove(-validAmount)"
        @click="emit('transfer', -validAmount)"
      />
      <DsLinkButton
        v-if="store.held > 0"
        :label="$t('sheet.resources.store.empty')"
        @click="emit('empty')"
      />
    </div>
    <p class="store__note">
      {{ $t('sheet.resources.store.note') }}
    </p>
  </div>
</template>

<script lang="ts" setup>
import { transferPoints } from '~~/shared/rules/spellPoints'

const { store, spent, poolMax } = defineProps<{
  store: { featureId: number, name: string, held: number, max: number }
  spent: number
  poolMax: number
}>()

const emit = defineEmits<{ transfer: [amount: number], empty: [] }>()

const amount = ref<number | null>(1)
const validAmount = computed(() => (amount.value && amount.value > 0 ? Math.round(amount.value) : 0))

// All of it or nothing: the button says how much moves.
const canMove = (moved: number): boolean => {
  if (moved === 0) return false
  const after = transferPoints({ spent, poolMax, held: store.held, storeMax: store.max }, moved)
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
</style>
