<template>
  <div class="rounded-xl border border-default bg-default p-3 space-y-4">
    <h2 class="font-semibold text-sm text-muted uppercase tracking-wide">
      Maîtrises
    </h2>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-medium">
          Armes
        </h3>
        <UPopover v-model:open="addWeaponOpen">
          <UButton
            icon="i-heroicons:plus"
            size="xs"
            variant="ghost"
          >
            Ajouter
          </UButton>
          <template #content>
            <div class="p-3 space-y-2 w-72">
              <USelect
                v-model="addWeaponSelect"
                :items="weaponAddOptions"
                placeholder="Sélectionner une arme ou catégorie..."
              />
              <UButton
                size="sm"
                class="w-full"
                :disabled="!addWeaponSelect"
                @click="addProficiency('weapon', addWeaponSelect); addWeaponOpen = false; addWeaponSelect = ''"
              >
                Ajouter
              </UButton>
            </div>
          </template>
        </UPopover>
      </div>
      <div
        v-if="weaponProficiencies.length === 0"
        class="text-sm text-muted"
      >
        Aucune maîtrise d'arme
      </div>
      <div
        v-else
        class="flex flex-wrap gap-1.5"
      >
        <UBadge
          v-for="prof in weaponProficiencies"
          :key="prof"
          :color="isManualGrant('weapon', prof) ? 'primary' : 'neutral'"
          variant="soft"
          class="gap-1"
        >
          {{ weaponProficiencyLabel(prof) }}
          <button
            class="opacity-60 hover:opacity-100 transition-opacity leading-none"
            :aria-label="`Retirer ${weaponProficiencyLabel(prof)}`"
            @click="removeProficiency('weapon', prof)"
          >
            <UIcon
              name="i-heroicons:x-mark"
              class="size-3"
            />
          </button>
        </UBadge>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-medium">
          Armures
        </h3>
        <UPopover v-model:open="addArmorOpen">
          <UButton
            icon="i-heroicons:plus"
            size="xs"
            variant="ghost"
          >
            Ajouter
          </UButton>
          <template #content>
            <div class="p-3 space-y-2 w-56">
              <USelect
                v-model="addArmorSelect"
                :items="armorAddOptions"
                placeholder="Type d'armure..."
              />
              <UButton
                size="sm"
                class="w-full"
                :disabled="!addArmorSelect"
                @click="addProficiency('armor', addArmorSelect); addArmorOpen = false; addArmorSelect = ''"
              >
                Ajouter
              </UButton>
            </div>
          </template>
        </UPopover>
      </div>
      <div
        v-if="armorProficiencies.length === 0"
        class="text-sm text-muted"
      >
        Aucune maîtrise d'armure
      </div>
      <div
        v-else
        class="flex flex-wrap gap-1.5"
      >
        <UBadge
          v-for="prof in armorProficiencies"
          :key="prof"
          :color="isManualGrant('armor', prof) ? 'primary' : 'neutral'"
          variant="soft"
          class="gap-1"
        >
          {{ armorProficiencyLabels[prof] ?? prof }}
          <button
            class="opacity-60 hover:opacity-100 transition-opacity leading-none"
            :aria-label="`Retirer ${armorProficiencyLabels[prof] ?? prof}`"
            @click="removeProficiency('armor', prof)"
          >
            <UIcon
              name="i-heroicons:x-mark"
              class="size-3"
            />
          </button>
        </UBadge>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-medium">
          Langues
        </h3>
        <UPopover v-model:open="addLanguageOpen">
          <UButton
            icon="i-heroicons:plus"
            size="xs"
            variant="ghost"
          >
            Ajouter
          </UButton>
          <template #content>
            <div class="p-3 space-y-2 w-64">
              <USelect
                v-model="addLanguageSelect"
                :items="languageAddOptions"
                placeholder="Langue connue..."
              />
              <UButton
                size="sm"
                class="w-full"
                :disabled="!addLanguageSelect"
                @click="addProficiency('language', addLanguageSelect); addLanguageOpen = false; addLanguageSelect = ''"
              >
                Ajouter
              </UButton>
            </div>
          </template>
        </UPopover>
      </div>
      <div
        v-if="languageProficiencies.length === 0"
        class="text-sm text-muted"
      >
        Aucune langue maîtrisée
      </div>
      <div
        v-else
        class="flex flex-wrap gap-1.5"
      >
        <UBadge
          v-for="lang in languageProficiencies"
          :key="lang"
          :color="isManualGrant('language', lang) ? 'primary' : 'neutral'"
          variant="soft"
          class="gap-1"
        >
          {{ languageLabel(lang) }}
          <button
            class="opacity-60 hover:opacity-100 transition-opacity leading-none"
            :aria-label="`Retirer ${languageLabel(lang)}`"
            @click="removeProficiency('language', lang)"
          >
            <UIcon
              name="i-heroicons:x-mark"
              class="size-3"
            />
          </button>
        </UBadge>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-medium">
          Outils
        </h3>
        <UPopover v-model:open="addToolOpen">
          <UButton
            icon="i-heroicons:plus"
            size="xs"
            variant="ghost"
          >
            Ajouter
          </UButton>
          <template #content>
            <div class="p-3 space-y-2 w-72">
              <USelect
                v-model="addToolSelect"
                :items="toolAddOptions"
                placeholder="Sélectionner un outil..."
              />
              <UButton
                size="sm"
                class="w-full"
                :disabled="!addToolSelect"
                @click="addProficiency('tool', addToolSelect); addToolOpen = false; addToolSelect = ''"
              >
                Ajouter
              </UButton>
            </div>
          </template>
        </UPopover>
      </div>
      <div
        v-if="toolProficiencies.length === 0"
        class="text-sm text-muted"
      >
        Aucun outil maîtrisé
      </div>
      <div
        v-else
        class="flex flex-wrap gap-1.5"
      >
        <UBadge
          v-for="tool in toolProficiencies"
          :key="tool"
          :color="isManualGrant('tool', tool) ? 'primary' : 'neutral'"
          variant="soft"
          class="gap-1"
        >
          {{ tool }}
          <button
            class="opacity-60 hover:opacity-100 transition-opacity leading-none"
            :aria-label="`Retirer ${tool}`"
            @click="removeProficiency('tool', tool)"
          >
            <UIcon
              name="i-heroicons:x-mark"
              class="size-3"
            />
          </button>
        </UBadge>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { ProficiencyOverrideType } from '~~/server/db/schema/character_proficiency_overrides'
import {
  armorProficiencyLabels,
  weaponProficiencyLabels,
} from '~~/shared/utils/item'
import { PROFICIENCY_OPTIONS, type ProficiencyOptionGroup } from '~/utils/proficiencyOptions'
import { languageLabel } from '~~/shared/rules/languages'

const props = defineProps<{
  characterSheet: CharacterSheet
}>()

const {
  weaponProficiencies,
  armorProficiencies,
  languageProficiencies,
  toolProficiencies,
  proficiencyOverrides,
  setProficiencyOverride,
  removeProficiencyOverride,
} = useCharacterSheet(toRef(props, 'characterSheet'))

const isManualGrant = (type: ProficiencyOverrideType, value: string): boolean =>
  proficiencyOverrides.value.some(o => o.proficiencyType === type && o.value === value && o.action === 'grant')

const weaponProficiencyLabel = (prof: string): string =>
  weaponProficiencyLabels[prof] ?? prof

const addProficiency = (type: ProficiencyOverrideType, value: string) => {
  if (!value.trim()) return
  setProficiencyOverride(type, value.trim(), 'grant')
}

const removeProficiency = (type: ProficiencyOverrideType, value: string) => {
  if (isManualGrant(type, value)) {
    removeProficiencyOverride(type, value)
  } else {
    setProficiencyOverride(type, value, 'revoke')
  }
}

const toSelectItems = (groups: ProficiencyOptionGroup[]) => groups.flatMap(({ label, options }, index) => [
  ...(index > 0 ? [{ type: 'separator' as const }] : []),
  ...(label ? [{ type: 'label' as const, label }] : []),
  ...options,
])

const weaponAddOptions = toSelectItems(PROFICIENCY_OPTIONS.weapon)
const armorAddOptions = toSelectItems(PROFICIENCY_OPTIONS.armor)
const languageAddOptions = toSelectItems(PROFICIENCY_OPTIONS.language)
const toolAddOptions = toSelectItems(PROFICIENCY_OPTIONS.tool)

const addWeaponOpen = ref(false)
const addWeaponSelect = ref('')

const addArmorOpen = ref(false)
const addArmorSelect = ref('')

const addLanguageOpen = ref(false)
const addLanguageSelect = ref('')

const addToolOpen = ref(false)
const addToolSelect = ref('')
</script>
