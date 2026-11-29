<template>
  <div
    v-if="isConcentrating && concentrationName"
    class="status"
  >
    <DsConcentration
      :spell="concentrationName"
      :remaining="remaining"
      :is-inline="isInline"
    />
    <button
      type="button"
      class="status__open"
      :aria-label="$t('sheet.rail.manage_concentration')"
      @click="open('concentration')"
    />
  </div>
</template>

<script lang="ts" setup>
import { useSheetWindows } from '~/composables/character/useSheetWindows'

const { characterSheet, isInline = false } = defineProps<{ characterSheet: CharacterSheet, isInline?: boolean }>()

const { t } = useI18n()
const characterSheetRef = toRef(() => characterSheet)

const { isConcentrating, concentrationName, concentratingSpellId, temporaryEffects } = useCharacterSheet(characterSheetRef)
const { open } = useSheetWindows(characterSheetRef)

const remaining = computed(() => {
  const rounds = temporaryEffects.value.find(e => e.concentration && e.spellId === concentratingSpellId.value)?.countdown?.remaining
  return rounds ? t('sheet.rail.rounds', rounds) : undefined
})
</script>

<style scoped>
.status { position: relative; }

.status__open {
  position: absolute;
  inset: 0;
  cursor: pointer;
}

.status__open:focus-visible { outline: 2px solid var(--color-ds-gold); }
</style>
