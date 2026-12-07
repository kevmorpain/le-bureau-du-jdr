<template>
  <div class="skill-list">
    <p
      v-if="hasCheckWarning && skillDisadvantageReasons.length"
      class="warning"
    >
      {{ $t('sheet.character.check_disadvantage', { reasons: skillDisadvantageReasons.join(', ') }) }}
    </p>
    <ul
      class="skills"
      :class="{ 'skills--two-columns': columns === 2 }"
    >
      <li
        v-for="skill in skillRows"
        :key="skill.key"
      >
        <button
          type="button"
          class="skill"
          :disabled="!rollsEnabled"
          :aria-label="$t('sheet.character.roll_skill', { skill: skill.name, modifier: formatModifier(skill.modifier) })"
          @click="handleRoll(skill)"
        >
          <SheetProficiencyMark
            :level="skill.proficiency"
            :title="$t(`sheet.character.proficiency.${skill.proficiency}`)"
          />
          <span class="skill__name">
            {{ skill.name }}
            <small
              v-if="skill.key === 'stealth' && armorStealthDisadvantage"
              class="warning"
            >{{ $t('sheet.character.stealth_disadvantage') }}</small>
          </span>
          <span class="ds-label skill__ability">{{ $t(`sheet.rail.abilities.${skill.ability}`) }}</span>
          <b class="ds-number skill__value">{{ formatModifier(skill.modifier) }}</b>
        </button>
        <p
          v-if="origins?.[skill.key]?.length"
          class="skill__origin"
        >
          {{ origins[skill.key]!.join(', ') }}
        </p>
      </li>
    </ul>
  </div>
</template>

<script lang="ts" setup>
import { ABILITY_KEYS } from '~~/shared/rules/abilities'

const { characterSheet, columns = 1, hasCheckWarning = true, origins } = defineProps<{
  characterSheet: CharacterSheet
  columns?: 1 | 2
  hasCheckWarning?: boolean
  origins?: Partial<Record<string, string[]>>
}>()

const emit = defineEmits<{ roll: [] }>()

const { t } = useI18n()
const { abilitySkillKeys, getSkillModifier, getEffectiveProficiency, skillDisadvantageReasons, armorStealthDisadvantage } = useCharacterSheet(toRef(() => characterSheet))
const { roll, rollsEnabled } = useDiceRoller()

const skillRows = computed(() => ABILITY_KEYS
  .flatMap(ability => (abilitySkillKeys[ability] ?? []).map(key => ({
    key,
    ability,
    name: t(`skills.${ability}.${key}`),
    modifier: getSkillModifier(ability, key),
    proficiency: getEffectiveProficiency(key),
  })))
  .sort((a, b) => a.name.localeCompare(b.name, 'fr')))

type SkillRow = typeof skillRows.value[number]

const handleRoll = ({ ability, key, name }: SkillRow) => {
  roll(name, getSkillModifier(ability, key), 20, 1, { d20: { type: 'check', ability, skill: key } })
  emit('roll')
}
</script>

<style scoped>
.skill-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.warning {
  font-size: 11px;
  color: var(--color-ds-bad);
}

.skills {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.skills--two-columns {
  grid-template-rows: repeat(9, auto);
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-flow: column;
  column-gap: 22px;
}

.skill {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 4px 2px;
  font-size: 12.5px;
  text-align: left;
  color: inherit;
  border-bottom: 1px solid var(--color-ds-line);
}

.skill:enabled:hover .skill__value { color: var(--color-ds-gold); }
.skill:disabled { cursor: default; }

.skill__name {
  flex: 1;
  min-width: 0;
}

.skill__ability {
  width: 30px;
  font-size: 9.5px;
  color: var(--color-ds-faint);
}

.skill__value {
  width: 26px;
  font-size: 14px;
  text-align: right;
}

.skill__origin {
  padding: 0 2px 4px 18px;
  font-size: 10.5px;
  color: var(--color-ds-faint);
}

@media (max-width: 767px) {
  .skills--two-columns {
    grid-template-rows: none;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-flow: row;
  }
}
</style>
