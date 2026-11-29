<template>
  <div class="sheet font-atkinson">
    <SheetNav
      class="sheet__nav"
      :active="view"
      @retry="retrySave"
      @resolve="isConflictOpen = true"
    />

    <SheetHeader
      v-model:character-sheet="characterSheet"
      class="sheet__header"
      @retry="retrySave"
      @resolve="isConflictOpen = true"
    />

    <SheetRail
      v-model:character-sheet="characterSheet"
      class="sheet__rail"
    />

    <main class="sheet__main">
      <div
        v-if="hasConflict"
        class="sheet__conflict"
        role="alert"
      >
        <strong>{{ $t('sheet.conflict_banner.title') }}</strong>
        <span>{{ $t('sheet.conflict_banner.body') }}</span>
        <DsLinkButton
          class="ml-auto"
          :label="$t('sheet.conflict_banner.action')"
          @click="isConflictOpen = true"
        />
      </div>

      <SheetPlayView
        v-if="view === 'play'"
        :character-sheet="characterSheet"
      />
      <SheetCharacterView
        v-else-if="view === 'character'"
        v-model:character-sheet="characterSheet"
      />
      <SheetInventoryView
        v-else-if="view === 'inventory'"
        v-model:character-sheet="characterSheet"
      />
      <SheetGrimoireView
        v-else-if="view === 'grimoire'"
        v-model:character-sheet="characterSheet"
      />
      <SheetNotesView
        v-else-if="view === 'notes'"
        v-model:character-sheet="characterSheet"
      />
      <SheetSettingsView
        v-else-if="view === 'settings'"
        v-model:character-sheet="characterSheet"
        :delete-character="deleteCharacter"
        @open-legacy-sheet="openSheetPage(getLegacySheetPath(charId))"
      />
      <DsBlock
        v-else
        :ribbon="$t(`sheet.views.${view}`)"
      >
        <p class="sheet__coming">
          {{ $t('sheet.coming') }}
        </p>
      </DsBlock>
    </main>

    <SheetTabBar
      class="sheet__tabs"
      :active="view"
    />

    <SheetRollPanel />

    <ClientOnly>
      <SheetWindows v-model:character-sheet="characterSheet" />
      <SheetConflictWindow
        v-model:open="isConflictOpen"
        :character-sheet-id="charId"
        @resolved="reconcile"
      />
    </ClientOnly>
  </div>
</template>

<script lang="ts" setup>
import { rollEngineKey } from '~/composables/character/useCharacterRolls'
import { sheetServerChangeKey } from '~/composables/character/useSheetServerChange'
import { useSheetUnconsciousEndings } from '~/composables/character/useUnconsciousEndings'

definePageMeta({
  layout: 'blank',
  footer: false,
})

const route = useRoute()
const charId = computed(() => Number(route.params.id))
const view = computed(() => getSheetView(route.query.view))

const { characterSheet, refreshSheet, saveNow, retrySave, openSheetPage, deleteCharacter } = await useSheetPersistence(charId)

const { refreshInventory, refreshSpells, preferences, spellSlots, rollEngine } = useCharacterSheet(characterSheet)

// On <html> and not on the sheet: Nuxt UI teleports its windows to <body>.
useHead({ htmlAttrs: { 'data-ds-theme': () => preferences.value.theme } })

provide('spellSlots', spellSlots)
provide(rollEngineKey, rollEngine)
useSheetUnconsciousEndings(characterSheet)

const { reconcile } = useSheetReconciliation(charId, [refreshSheet, refreshInventory, refreshSpells])

// The sheet is saved first and read again afterwards: nothing unsaved is lost, and the next save is not a conflict.
provide(sheetServerChangeKey, async (change) => {
  await saveNow()
  if (hasPending(charId.value)) return false
  await change()
  await reconcile()
  return true
})

const { conflicts } = useOfflineSync()
const hasConflict = computed(() => conflicts.value.includes(charId.value))
const isConflictOpen = ref(false)
</script>

<style scoped>
.sheet {
  display: flex;
  height: 100dvh;
  overflow: hidden;
  color: var(--color-ds-ink);
  background: var(--color-ds-bg);
}

.sheet .sheet__rail {
  width: 248px;
  flex-shrink: 0;
  padding: 12px 10px 12px 0;
}

.sheet .sheet__header,
.sheet .sheet__tabs { display: none; }

.sheet__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px 12px 12px 4px;
  overflow-y: auto;
}

.sheet__conflict {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 12px;
  font-size: 12.5px;
  background: color-mix(in srgb, var(--color-ds-bad) 12%, var(--color-ds-panel));
  box-shadow: inset 3px 0 0 var(--color-ds-bad);
}

.sheet__conflict strong { color: var(--color-ds-bad); }

@media (max-width: 767px) {
  /* Height of the tab bar, which the fixed rolls button must clear. */
  .sheet { --sheet-bottom-inset: 66px; flex-direction: column; }

  .sheet .sheet__nav,
  .sheet .sheet__rail { display: none; }

  .sheet .sheet__header { display: flex; }
  .sheet .sheet__tabs { display: grid; }

  .sheet__main { padding: 0 12px 10px; }
}

.sheet__coming {
  font-size: 13px;
  color: var(--color-ds-mute);
}
</style>
