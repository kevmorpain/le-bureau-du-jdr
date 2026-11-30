<template>
  <div class="rounded-xl border border-amber-500/40 bg-(--ui-bg-elevated) p-4">
    <div class="flex items-center gap-2 mb-3">
      <p class="text-xs font-semibold text-amber-400">
        {{ $t('private_content.ability_scores.title') }} · {{ distributionLabels }}
      </p>
      <span
        class="text-xs font-semibold"
        :class="isComplete ? 'text-green-400' : 'text-muted'"
      >{{ total }}/{{ BONUS_TOTAL }}</span>
    </div>
    <p class="text-xs text-muted mb-3">
      {{ $t('private_content.ability_scores.hint') }}
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        v-for="ability in source.from"
        :key="ability"
        type="button"
        class="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
        :class="bonuses[ability]
          ? 'border-amber-500 bg-amber-500/10 text-amber-400'
          : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40'"
        @click="handleCycle(ability)"
      >
        {{ ABILITY_SHORT[ability] }}
        <span
          v-if="bonuses[ability]"
          class="ml-1 font-mono"
        >+{{ bonuses[ability] }}</span>
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ABILITY_SHORT, type AbilityKey } from '~/data/character-builder'
import { isValidAbilityDistribution, type AbilityDistribution } from '~~/shared/rules/composite'

// Both distributions, 2+1 and 1+1+1, add up to 3.
const BONUS_TOTAL = 3

const { source } = defineProps<{ source: { from: AbilityKey[], distributions: readonly AbilityDistribution[] } }>()
const bonuses = defineModel<Partial<Record<AbilityKey, number>>>({ default: () => ({}) })

const distributionLabels = computed(() => source.distributions
  .map(distribution => distribution.split('+').map(amount => `+${amount}`).join(' '))
  .join(' / '))
const total = computed(() => Object.values(bonuses.value).reduce((sum, amount) => sum + amount, 0))
const isComplete = computed(() => isValidAbilityDistribution(bonuses.value, source).ok)

// 0, 1, 2, then 0 again; a bonus that would go over the total goes back to 0.
const handleCycle = (ability: AbilityKey) => {
  const { [ability]: current = 0, ...others } = bonuses.value
  const next = current + 1
  const canIncrease = next <= 2 && total.value - current + next <= BONUS_TOTAL
  bonuses.value = canIncrease ? { ...others, [ability]: next } : others
}
</script>
