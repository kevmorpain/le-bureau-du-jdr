<template>
  <div>
    <button
      type="button"
      class="accordion"
      :aria-expanded="isOpen"
      @click="emit('toggle')"
    >
      <span class="accordion__title">{{ title }}</span>
      <span
        class="accordion__chevron"
        aria-hidden="true"
      >{{ isOpen ? '−' : '+' }}</span>
    </button>
    <template v-if="isOpen">
      <dl
        v-if="facts.length"
        class="accordion__facts"
      >
        <div
          v-for="fact in facts"
          :key="fact.label"
          class="accordion__fact"
        >
          <dt>{{ fact.label }}</dt>
          <dd>{{ fact.value }}</dd>
        </div>
      </dl>
      <slot />
      <LightMarkdown
        v-if="description"
        class="accordion__body"
        :source="description"
      />
      <SheetRollTable
        v-if="rollTableId"
        :roll-table-id="rollTableId"
        :character-sheet-id="characterSheet.id"
      />
      <SheetPointStore
        v-if="store"
        :character-sheet="characterSheet"
        :store="store"
      />
    </template>
  </div>
</template>

<script lang="ts" setup>
import type { FeatureFact } from '~/composables/character/useFeatureFacts'
import type { PointStore } from '~/composables/character/usePointStores'

const { title, isOpen, facts = [], description = null, rollTableId = null, characterSheet, store = null } = defineProps<{
  title: string
  isOpen: boolean
  facts?: FeatureFact[]
  description?: string | null
  rollTableId?: number | null
  characterSheet: CharacterSheet
  store?: PointStore | null
}>()

const emit = defineEmits<{ toggle: [] }>()
</script>

<style scoped>
.accordion {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 2px;
  font-size: 12.5px;
  font-weight: 700;
  text-align: left;
  color: inherit;
  border-bottom: 1px solid var(--color-ds-line);
}

.accordion__title { flex: 1; }

.accordion__chevron {
  font-size: 13px;
  color: var(--color-ds-gold);
}

.accordion__facts {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-top: 6px;
  font-size: 12px;
}

.accordion__fact {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.accordion__facts dt { color: var(--color-ds-mute); }

.accordion__facts dd {
  font-weight: 700;
  text-align: right;
}

.accordion__body {
  padding: 4px 2px 8px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--color-ds-mute);
}
</style>
