<template>
  <DsCounter
    v-if="max <= MAX_CELLS"
    :model-value="remaining"
    :max="max"
    :aria-label="label"
    class="cells"
    @update:model-value="value => emit('update', value)"
  />
  <div
    v-else
    class="bar"
    role="meter"
    :aria-label="label"
    :aria-valuenow="remaining"
    :aria-valuemin="0"
    :aria-valuemax="max"
  >
    <span :style="{ width: `${(remaining / max) * 100}%` }" />
  </div>
</template>

<script lang="ts" setup>
import { MAX_CELLS } from '~/utils/reserves'

const { max, remaining, label } = defineProps<{ max: number, remaining: number, label: string }>()
const emit = defineEmits<{ update: [remaining: number] }>()
</script>

<style scoped>
.cells :deep(.counter__cells) { flex-wrap: wrap; }

.bar {
  width: 100%;
  height: 7px;
  background: var(--color-ds-bg);
  box-shadow: 0 0 0 1px var(--color-ds-line);
}

.bar span {
  display: block;
  height: 100%;
  background: var(--color-ds-gold);
}
</style>
