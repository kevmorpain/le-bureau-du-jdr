<template>
  <div class="recharge">
    <DsButton
      v-if="!dice"
      variant="secondary"
      :label="$t('sheet.inventory.recharge.all')"
      @click="emit('recharge', spent)"
    />
    <template v-else>
      <DsButton
        v-if="rollsEnabled"
        variant="secondary"
        :label="$t('sheet.inventory.recharge.roll')"
        :detail="dice"
        @click="handleRoll"
      />
      <DsNumberField
        v-model="amount"
        :label="$t('sheet.inventory.recharge.rolled', { dice })"
        :placeholder="dice"
        :min="1"
        :width="90"
      />
      <DsButton
        variant="secondary"
        :label="$t('sheet.inventory.recharge.add')"
        :disabled="!amount || amount < 1"
        @click="handleAdd"
      />
    </template>
  </div>
</template>

<script lang="ts" setup>
import { parseDice } from '~~/shared/rules/dice'

const { name, dice, spent } = defineProps<{ name: string, dice: string | null, spent: number }>()
const emit = defineEmits<{ recharge: [amount: number] }>()

const { t } = useI18n()
const { roll, rollsEnabled } = useDiceRoller()

const amount = ref<number | null>(null)

const handleRoll = () => {
  const parsed = parseDice(dice ?? '')
  if (parsed) emit('recharge', roll(t('sheet.inventory.recharge.label', { name }), parsed.modifier, parsed.sides, parsed.count))
}

const handleAdd = () => {
  if (!amount.value || amount.value < 1) return
  emit('recharge', Math.round(amount.value))
  amount.value = null
}
</script>

<style scoped>
.recharge {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
</style>
