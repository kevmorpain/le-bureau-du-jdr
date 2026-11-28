<template>
  <UModal
    v-model:open="open"
    title="Préférences du compte"
    description="Valables pour toutes vos fiches, sauf celles qui ont tranché pour elles-mêmes."
  >
    <template #body>
      <div class="space-y-4">
        <USwitch
          v-for="key in SWITCH_PREFERENCE_KEYS"
          :key
          :model-value="resolved[key]"
          :label="PREFERENCES[key].label"
          :description="PREFERENCES[key].description"
          :disabled="!isLoaded"
          @update:model-value="value => save(key, value)"
        />
        <URadioGroup
          :model-value="resolved.theme"
          :items="themeItems"
          :legend="$t('sheet.settings.account.theme')"
          :disabled="!isLoaded"
          orientation="horizontal"
          variant="card"
          indicator="hidden"
          @update:model-value="value => save('theme', value as SheetTheme)"
        >
          <template #label="{ item }">
            <span
              class="block rounded px-3 py-2 text-center mb-1 font-bodoni"
              :data-ds-theme="item.value"
              style="color: var(--color-ds-ink); background: var(--color-ds-bg)"
              aria-hidden="true"
            >Aa</span>
            {{ item.label }}
          </template>
        </URadioGroup>
      </div>
    </template>
  </UModal>
</template>

<script lang="ts" setup>
import { PREFERENCES, SHEET_THEMES, SWITCH_PREFERENCE_KEYS, type SheetTheme } from '~~/shared/rules/preferences'

const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const { resolved, isLoaded, error, load, save } = useAccountPreferences()

const themeItems = computed(() => SHEET_THEMES.map(value => ({ value, label: t(`sheet.settings.themes.${value}`) })))

watch(open, (isOpen) => {
  if (isOpen) void load()
})

const ERROR_TITLES = { load: 'Impossible de lire les préférences', save: 'Préférence non enregistrée' } as const
watch(error, (value) => {
  if (value) useToast().add({ title: ERROR_TITLES[value], color: 'error' })
})
</script>
