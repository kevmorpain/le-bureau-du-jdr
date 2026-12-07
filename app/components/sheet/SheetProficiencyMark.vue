<template>
  <span
    class="mark"
    :class="`mark--${level}`"
    :title="title"
  />
</template>

<script lang="ts" setup>
import type { ProficiencyLevel } from '~/composables/character/useCharacterAbilities'

const { level, title } = defineProps<{ level: ProficiencyLevel, title?: string }>()
</script>

<style scoped>
.mark {
  display: inline-block;
  flex-shrink: 0;
  width: 9px;
  height: 9px;
  border: 1.5px solid var(--color-ds-faint);
  transform: rotate(45deg);
}

.mark--proficient {
  background: var(--color-ds-gold);
  border-color: var(--color-ds-gold);
}

.mark--expert {
  padding: 1.5px;
  background: var(--color-ds-gold);
  background-clip: content-box;
  border-color: var(--color-ds-gold);
}
</style>
