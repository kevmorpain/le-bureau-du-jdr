<template>
  <div class="reduced">
    <DsCheckbox
      v-model="isReduced"
      :label="$t('sheet.play.reduced.label', { name: reduction.name, points: $t('sheet.resources.amounts.spell_points', reduction.amount) })"
    />
    <template v-if="isReduced">
      <DsCheckbox
        v-if="reduction.canKeepDice"
        v-model="keepsDice"
        :label="$t('sheet.play.reduced.keep_dice')"
      />
      <p class="reduced__note">
        {{ $t(keepsDice && reduction.canKeepDice ? 'sheet.play.reduced.other_effects' : 'sheet.play.reduced.dice_applied') }}
      </p>
      <LightMarkdown
        v-if="reduction.description"
        :source="reduction.description"
        class="reduced__note"
      />
    </template>
  </div>
</template>

<script lang="ts" setup>
const { reduction } = defineProps<{
  reduction: { name: string, description: string | null, amount: number, canKeepDice: boolean }
}>()

const isReduced = defineModel<boolean>('isReduced', { required: true })
const keepsDice = defineModel<boolean>('keepsDice', { required: true })
</script>

<style scoped>
.reduced {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.reduced__note {
  font-size: 12px;
  color: var(--color-ds-mute);
}
</style>
