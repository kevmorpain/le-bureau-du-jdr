<template>
  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
    <button
      v-for="{ feat, unmetLabel } in entries"
      :key="feat.id"
      type="button"
      class="text-left px-4 py-3 rounded-xl border transition-all"
      :class="[
        selectedId === feat.id
          ? 'border-amber-500/60 bg-amber-500/10'
          : 'border-(--ui-border) bg-(--ui-bg) hover:border-(--ui-border-strong)',
        { 'opacity-50 cursor-not-allowed': unmetLabel },
      ]"
      :disabled="unmetLabel !== null && selectedId !== feat.id"
      @click="$emit('select', feat.id)"
    >
      <div
        class="font-semibold text-sm"
        :class="selectedId === feat.id ? 'text-amber-400' : 'text-(--ui-text)'"
      >
        {{ feat.name }}
      </div>
      <LightMarkdown
        v-if="feat.description"
        :source="feat.description"
        class="text-xs text-muted mt-0.5 leading-snug"
      />
      <div
        v-if="unmetLabel"
        class="text-xs text-rose-400/80 mt-1.5 italic"
      >
        {{ unmetLabel }}
      </div>
    </button>
  </div>
</template>

<script lang="ts" setup>
import type { FeatRequirement, UnmetFeatRequirement } from '~~/shared/rules/featRequirements'

const { feats, requirements, getUnmet } = defineProps<{
  feats: Feat[]
  selectedId: number | null | undefined
  requirements: Record<number, FeatRequirement>
  getUnmet: (featureId: number) => UnmetFeatRequirement | null
}>()
defineEmits<{ select: [featureId: number] }>()

const { t } = useI18n()

// A feat that a background gives is not one to take.
const entries = computed(() => feats
  .filter(feat => !requirements[feat.id]?.isGiven)
  .map((feat) => {
    const unmet = getUnmet(feat.id)
    if (!unmet) return { feat, unmetLabel: null }
    const { key, params = {} } = getFeatRequirementLabel(unmet, requirements[feat.id]!)
    return { feat, unmetLabel: t(key, params) }
  }))
</script>
