<template>
  <DsModal
    v-model:open="open"
    :title="$t('sheet.character.proficiencies')"
    :description="$t('sheet.proficiencies.help')"
    width="lg"
  >
    <p class="hint">
      {{ $t('sheet.proficiencies.help') }}
    </p>
    <DsChips
      :model-value="[tab]"
      :options="tabOptions"
      :label="$t('sheet.proficiencies.kind')"
      @update:model-value="handleTab"
    />

    <template v-if="leveledRows">
      <div
        v-for="row in leveledRows"
        :key="row.levelKey"
        class="level"
      >
        <b class="level__name">{{ row.label }}</b>
        <div
          role="group"
          class="level__options"
          :aria-label="row.label"
        >
          <button
            v-for="option in PROFICIENCY_LEVELS"
            :key="option"
            type="button"
            class="level__option"
            :class="{ 'level__option--on': option === row.level }"
            :aria-pressed="option === row.level"
            :disabled="!row.allowed.includes(option)"
            @click="setLevel(row.type, row.value, row.levelKey, option)"
          >
            {{ $t(`sheet.proficiencies.levels.${option}`) }}
          </button>
        </div>
      </div>
      <p class="hint">
        {{ $t('sheet.proficiencies.level_hint') }}
      </p>
    </template>

    <template v-else-if="listedType">
      <DsRibbon :label="$t('sheet.proficiencies.owned')" />
      <p
        v-if="!ownedRows.length"
        class="hint"
      >
        {{ $t('sheet.character.none') }}
      </p>
      <ul class="owned">
        <li
          v-for="row in ownedRows"
          :key="row.value"
          class="owned__item"
          :class="{ 'owned__item--manual': row.isManual }"
        >
          {{ row.label }}
          <DsCornerButton
            :label="$t('sheet.proficiencies.remove', { name: row.label })"
            @click="remove(listedType, row.value)"
          />
        </li>
      </ul>
      <p class="hint">
        {{ $t('sheet.proficiencies.owned_hint') }}
      </p>
      <DsRibbon :label="$t('sheet.proficiencies.add')" />
      <template
        v-for="group in addableGroups"
        :key="group.label ?? ''"
      >
        <DsGroupTitle
          v-if="group.label"
          :label="group.label"
        />
        <div class="addable">
          <DsLinkButton
            v-for="option in group.options"
            :key="option.value"
            plus
            :label="option.label"
            @click="add(listedType, option.value)"
          />
        </div>
      </template>
    </template>

    <template #footer="{ close }">
      <DsButton
        :label="$t('sheet.effects.done')"
        @click="close"
      />
    </template>
  </DsModal>
</template>

<script lang="ts" setup>
import type { ProficiencyLevel } from '~/composables/character/useCharacterAbilities'
import { useProficiencyEditor, type LeveledProficiencyType } from '~/composables/character/useProficiencyEditor'
import { PROFICIENCY_OPTIONS, type ListedProficiencyType } from '~/utils/proficiencyOptions'
import { ABILITY_KEYS, savingThrowKey } from '~~/shared/rules/abilities'

const TABS = ['skill', 'saving_throw', 'weapon', 'armor', 'tool', 'language'] as const
type Tab = typeof TABS[number]
const PROFICIENCY_LEVELS = ['none', 'proficient', 'expert'] as const satisfies ProficiencyLevel[]

const characterSheet = defineModel<CharacterSheet>('characterSheet', { required: true })
const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const {
  abilitySkillKeys, getEffectiveProficiency, weaponProficiencies, armorProficiencies, toolProficiencies, languageProficiencies,
} = useCharacterSheet(characterSheet)
const { getAllowedLevels, setLevel, isManual, add, remove } = useProficiencyEditor(characterSheet)

const tab = ref<Tab>('skill')
const tabOptions = computed(() => TABS.map(value => ({ value, label: t(`sheet.proficiencies.kinds.${value}`) })))
const handleTab = (next: Tab[]) => {
  tab.value = next.find(value => value !== tab.value) ?? tab.value
}

const toLeveledRow = (type: LeveledProficiencyType, value: string, levelKey: string, label: string) =>
  ({ type, value, levelKey, label, level: getEffectiveProficiency(levelKey), allowed: getAllowedLevels(levelKey) })

const leveledRows = computed(() => {
  if (tab.value === 'saving_throw') {
    return ABILITY_KEYS.map(ability => toLeveledRow('saving_throw', ability, savingThrowKey(ability), t(`ability_scores.${ability}`)))
  }
  if (tab.value !== 'skill') return null
  return ABILITY_KEYS
    .flatMap(ability => (abilitySkillKeys[ability] ?? []).map(skill => toLeveledRow('skill', skill, skill, t(`skills.${ability}.${skill}`))))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'))
})

const listedType = computed<ListedProficiencyType | null>(() =>
  (tab.value === 'skill' || tab.value === 'saving_throw' ? null : tab.value))

const ownedByType = computed<Record<ListedProficiencyType, string[]>>(() => ({
  weapon: weaponProficiencies.value,
  armor: armorProficiencies.value,
  tool: toolProficiencies.value,
  language: languageProficiencies.value,
}))

const ownedRows = computed(() => {
  const type = listedType.value
  if (!type) return []
  const options = PROFICIENCY_OPTIONS[type].flatMap(group => group.options)
  return ownedByType.value[type].map(value => ({
    value,
    label: options.find(option => option.value === value)?.label ?? value,
    isManual: isManual(type, value),
  }))
})

const addableGroups = computed(() => {
  const type = listedType.value
  if (!type) return []
  return PROFICIENCY_OPTIONS[type]
    .map(group => ({ ...group, options: group.options.filter(option => !ownedByType.value[type].includes(option.value)) }))
    .filter(group => group.options.length)
})
</script>

<style scoped>
.hint {
  font-size: 12px;
  color: var(--color-ds-mute);
}

.level {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 4px 2px;
  font-size: 13px;
  border-bottom: 1px solid var(--color-ds-line);
}

.level__options {
  display: flex;
  gap: 1px;
  padding: 1px;
  background: var(--color-ds-gold-dim);
}

.level__option {
  min-height: 32px;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 700;
  color: var(--color-ds-mute);
  background: var(--color-ds-panel-raised);
  cursor: pointer;
}

.level__option--on {
  color: var(--color-ds-ink);
  background: color-mix(in srgb, var(--color-ds-gold) 20%, var(--color-ds-panel-raised));
  box-shadow: inset 0 -2px 0 var(--color-ds-gold);
}

.level__option:focus-visible { outline: 2px solid var(--color-ds-gold); }

.level__option:disabled {
  color: var(--color-ds-faint);
  cursor: not-allowed;
}

.owned,
.addable {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.owned__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 4px 4px 10px;
  font-size: 12.5px;
  background: var(--color-ds-panel-raised);
  box-shadow: inset 0 0 0 1px var(--color-ds-line);
}

.owned__item--manual { box-shadow: inset 0 0 0 1px var(--color-ds-gold); }
</style>
