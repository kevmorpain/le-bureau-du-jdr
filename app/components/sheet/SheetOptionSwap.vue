<template>
  <div
    v-if="swaps.length"
    class="swap"
  >
    <span class="ds-label">{{ $t('sheet.character.swap.title') }}</span>
    <template
      v-for="swap in swaps"
      :key="swap.progressionId"
    >
      <div
        v-for="option in swap.options"
        :key="option.id"
        class="swap__option"
      >
        <div>
          <b>{{ option.name }}</b>
          <LightMarkdown
            v-if="option.description"
            :source="option.description"
            class="swap__text"
          />
        </div>
        <DsButton
          variant="secondary"
          :label="$t('sheet.character.swap.choose')"
          :aria-label="$t('sheet.character.swap.choose_option', { name: option.name })"
          :disabled="isSaving"
          @click="handleSwap(swap.progressionId, option.id)"
        />
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { sheetServerChangeKey } from '~/composables/character/useSheetServerChange'

interface OptionSwap {
  progressionId: number
  featureId: number
  options: { id: number, name: string, description: string | null }[]
}

const { characterSheetId, featureId } = defineProps<{ characterSheetId: number, featureId: number }>()

const { t } = useI18n()
const toast = useToast()
const changeOnServer = inject(sheetServerChangeKey)!

const { data } = useFetch<OptionSwap[]>(() => `/api/character_sheets/${characterSheetId}/option-swaps`, { server: false, default: () => [] })
const swaps = computed(() => data.value.filter(swap => swap.featureId === featureId))

const isSaving = ref(false)
const handleSwap = async (progressionId: number, toFeatureId: number) => {
  isSaving.value = true
  try {
    const isDone = await changeOnServer(() => $fetch(`/api/character_sheets/${characterSheetId}/option-swaps`, {
      method: 'POST',
      body: { progressionId, fromFeatureId: featureId, toFeatureId },
    }))
    if (!isDone) toast.add({ title: t('sheet.character.swap.offline'), color: 'warning' })
  } catch {
    toast.add({ title: t('sheet.character.swap.error'), color: 'error' })
  } finally {
    isSaving.value = false
  }
}
</script>

<style scoped>
.swap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
}

.swap__option {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.swap__text {
  font-size: 13px;
  color: var(--color-ds-mute);
}
</style>
