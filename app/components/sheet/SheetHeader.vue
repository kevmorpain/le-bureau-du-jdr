<template>
  <header class="header">
    <DsFrame shape="stepped">
      <div class="header__body">
        <div class="header__row">
          <SheetVitals
            :character-sheet="characterSheet"
            class="header__vitals"
          />
          <DsShield
            :label="$t('sheet.rail.armor_class')"
            :value="armorClass.total"
            size="sm"
          />
          <SheetSaveStatus
            side="bottom"
            @retry="emit('retry')"
            @resolve="emit('resolve')"
          />
          <DsCornerButton
            :label="$t('sheet.header.skills')"
            class="header__button"
            @click="open('skills')"
          >
            <DsIcon
              name="skills"
              :size="16"
            />
          </DsCornerButton>
          <DsCornerButton
            :label="$t('sheet.header.expand')"
            class="header__button"
            @click="isRailOpen = true"
          >
            <DsIcon
              name="chevron-down"
              :size="16"
            />
          </DsCornerButton>
        </div>

        <SheetConcentrationStatus
          :character-sheet="characterSheet"
          is-inline
        />
      </div>
    </DsFrame>

    <DsSheet
      v-model:open="isRailOpen"
      :title="$t('sheet.header.rail_title')"
    >
      <SheetRail v-model:character-sheet="characterSheet" />
    </DsSheet>
  </header>
</template>

<script lang="ts" setup>
import { useSheetWindows } from '~/composables/character/useSheetWindows'

const characterSheet = defineModel<CharacterSheet>('characterSheet', { required: true })

const emit = defineEmits<{ retry: [], resolve: [] }>()

const { armorClass } = useCharacterSheet(characterSheet)
const { open, openModel } = useSheetWindows(characterSheet)

const isRailOpen = openModel('rail')
</script>

<style scoped>
.header {
  flex-direction: column;
  flex-shrink: 0;
  padding: 6px 12px;
}

.header__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.header__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header .header__vitals {
  flex: 1;
  min-width: 0;
}

.header .header__button {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
}
</style>
