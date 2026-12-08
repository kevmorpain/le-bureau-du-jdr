<template>
  <aside class="rail">
    <DsFrame shape="stepped">
      <div class="identity">
        <SheetIdentityHead :character-sheet="characterSheet" />

        <SheetVitals :character-sheet="characterSheet" />

        <div class="identity__stats">
          <button
            type="button"
            class="identity__stat identity__stat--shield"
            :aria-expanded="detail === 'armor'"
            :aria-label="$t('sheet.rail.armor_class_detail', { value: armorClass.total })"
            @click="toggleDetail('armor')"
          >
            <DsShield
              class="identity__shield"
              :label="$t('sheet.rail.armor_class')"
              :value="armorClass.total"
            />
          </button>
          <DsStatBase
            :label="$t('sheet.rail.initiative')"
            :value="formatModifier(initiativeBonus)"
          />
          <button
            type="button"
            class="identity__stat"
            :aria-expanded="detail === 'speed'"
            :aria-label="$t('sheet.rail.speed_detail', { n: effectiveSpeed })"
            @click="toggleDetail('speed')"
          >
            <DsStatBase
              :label="$t('sheet.rail.speed')"
              :value="$t('sheet.rail.speed_value', { n: effectiveSpeed })"
            />
          </button>
        </div>
        <div
          v-if="detailLines.length"
          class="identity__detail"
          role="note"
        >
          <p
            v-for="line in detailLines"
            :key="line"
          >
            {{ line }}
          </p>
        </div>

        <div class="identity__row identity__inspiration">
          <span class="ds-label">{{ $t('sheet.rail.inspiration') }}</span>
          <span class="identity__inspiration-state">
            {{ characterSheet.inspiration ? $t('sheet.rail.inspiration_on') : $t('sheet.rail.inspiration_off') }}
            <DsCounter
              :model-value="characterSheet.inspiration ? 1 : 0"
              :max="1"
              :aria-label="$t('sheet.rail.inspiration_toggle')"
              @update:model-value="handleInspirationChange"
            />
          </span>
        </div>

        <dl class="abilities">
          <div
            v-for="ability in ABILITY_KEYS"
            :key="ability"
            class="abilities__item"
          >
            <dt class="ds-label">
              <abbr :title="$t(`ability_scores.${ability}`)">{{ $t(`sheet.rail.abilities.${ability}`) }}</abbr>
            </dt>
            <dd class="ds-number">
              {{ formatModifier(abilityModifiers[ability] ?? 0) }}
            </dd>
          </div>
        </dl>
      </div>
    </DsFrame>

    <SheetConcentrationStatus :character-sheet="characterSheet" />

    <DsBlock
      v-if="spellcastingStats || slotRows.length"
      :ribbon="activeCasterClass ? $t('sheet.rail.magic_of', { name: activeCasterClass.className }) : $t('sheet.rail.magic')"
    >
      <dl
        v-if="spellcastingStats"
        class="magic"
      >
        <div class="magic__row">
          <dt class="ds-label">
            {{ $t('sheet.rail.spell_save_dc') }}
          </dt>
          <dd class="ds-number magic__value">
            {{ spellcastingStats.dc }}
          </dd>
        </div>
        <div class="magic__row">
          <dt class="ds-label">
            {{ $t('sheet.rail.spell_attack') }}
          </dt>
          <dd class="ds-number magic__value">
            {{ formatModifier(spellcastingStats.attackBonus) }}
          </dd>
        </div>
      </dl>
      <DsCounter
        v-for="row in slotRows"
        :key="row.key"
        :model-value="row.slot.current"
        :max="row.slot.max"
        :label="row.label"
        class="magic__slots"
        @update:model-value="handleSlotChange(row.slot, $event)"
      />
    </DsBlock>

    <DsBlock
      v-if="resourceGroups.length"
      :ribbon="$t('sheet.resources.title')"
    >
      <div
        v-for="group in resourceGroups"
        :key="group.key"
        class="reserve"
      >
        <button
          type="button"
          class="ds-label reserve__name"
          :aria-label="$t('sheet.resources.manage', { name: group.name })"
          @click="openReserve(group.key)"
        >
          {{ group.name }}
        </button>
        <span
          v-if="group.unlimited || group.max === null"
          class="reserve__count"
        >{{ group.unlimited ? '∞' : '' }}</span>
        <template v-else>
          <span
            v-if="group.max > MAX_CELLS"
            class="reserve__count"
          >{{ remaining(group) }} / {{ group.max }}</span>
          <SheetReserveMeter
            :max="group.max"
            :remaining="remaining(group) ?? 0"
            :label="group.name"
            class="reserve__meter"
            @update="value => setSpent(group, group.max! - value)"
          />
        </template>
      </div>
    </DsBlock>

    <DsBlock :ribbon="$t('sheet.character.skills')">
      <DsLinkButton
        class="rail__toggle"
        :label="$t(areSkillsShown ? 'sheet.rail.collapse' : 'sheet.rail.skills_show')"
        :aria-expanded="areSkillsShown"
        @click="areSkillsShown = !areSkillsShown"
      />
      <SheetSkillList
        v-if="areSkillsShown"
        :character-sheet="characterSheet"
      />
    </DsBlock>

    <DsBlock
      :ribbon="$t('sheet.rail.effects')"
      class="rail__effects"
    >
      <button
        type="button"
        class="effects__open"
        :aria-label="$t('sheet.rail.manage_effects')"
        @click="open('effects')"
      />
      <ul
        v-if="effects.length"
        class="effects"
      >
        <li
          v-for="effect in effects"
          :key="effect.key"
          class="effects__item"
          :class="{ 'effects__item--bad': effect.isHarmful, 'effects__item--off': effect.isDisabled }"
        >
          <div class="effects__head">
            <span class="effects__name">{{ effect.name }}</span>
            <span v-if="effect.remaining">{{ effect.remaining }}</span>
          </div>
          <p
            v-if="effect.isBlocking"
            class="effects__blocked"
          >
            {{ $t('sheet.rail.blocked') }}
          </p>
          <p
            v-for="line in getVisibleLines(effect)"
            :key="line"
            class="effects__line"
            :class="{ 'effects__line--clamped': !isExpanded(effect.key) }"
          >
            {{ line }}
          </p>
          <div
            v-if="effect.toggle || isLong(effect)"
            class="effects__actions"
          >
            <button
              v-if="effect.toggle"
              type="button"
              class="effects__action"
              :aria-label="$t(effect.isDisabled ? 'sheet.effects.enable_of' : 'sheet.effects.disable_of', { name: effect.name })"
              @click="effect.toggle()"
            >
              {{ $t(effect.isDisabled ? 'sheet.effects.enable' : 'sheet.effects.disable') }}
            </button>
            <button
              v-if="isLong(effect)"
              type="button"
              class="effects__action"
              :aria-expanded="isExpanded(effect.key)"
              @click="toggleExpanded(effect.key)"
            >
              {{ getExpandLabel(effect) }}
            </button>
          </div>
        </li>
      </ul>
      <p
        v-else
        class="effects__empty"
      >
        {{ $t('sheet.rail.no_effects') }}
      </p>
    </DsBlock>

    <div class="rail__actions">
      <DsButton
        variant="secondary"
        :label="$t('sheet.rail.rest')"
        @click="open('rest')"
      />
      <DsButton
        :variant="isInCombat ? 'primary' : 'secondary'"
        :label="isInCombat ? $t('sheet.rail.end_combat') : $t('sheet.rail.combat')"
        @click="handleToggleCombat"
      />
    </div>
  </aside>
</template>

<script lang="ts" setup>
import { ABILITY_KEYS } from '~~/shared/rules/abilities'
import { MAX_CELLS } from '~/utils/reserves'
import { conditionConsequences, exhaustionImpactLines } from '~~/shared/utils/condition-effects'
import { conditionLabels } from '~~/shared/utils/labels'
import { useClassResources } from '~/composables/character/useClassResources'
import { useCombatTurn } from '~/composables/character/useCombatTurn'
import { useSheetWindows } from '~/composables/character/useSheetWindows'
import type { SlotState, SlotsByType } from '~/composables/character/useCharacterSpellcasting'

const characterSheet = defineModel<CharacterSheet>('characterSheet', { required: true })

const { t } = useI18n()

const {
  armorClass, initiativeBonus, effectiveSpeed, abilityModifiers, temporaryEffects, toggleTemporaryEffect,
  presentConditions, disabledConditions, blockingConditions, setConditionDisabled, resourceGroups,
  speedDetail, speedModifiers, conditionRounds, exhaustionLevel, spellcastingStats, activeCasterClass,
} = useCharacterSheet(characterSheet)

const { open, openReserve } = useSheetWindows(characterSheet)

type Detail = 'armor' | 'speed'
const detail = ref<Detail | null>(null)
const toggleDetail = (value: Detail) => {
  detail.value = detail.value === value ? null : value
}
const detailLines = computed(() => {
  if (detail.value === 'armor') return [armorClass.value.detail]
  if (detail.value === 'speed') return [speedDetail.value, ...speedModifiers.value]
  return []
})

const areSkillsShown = ref(true)

const { isActive: isInCombat, endCombat } = useCombatTurn(characterSheet)

const handleToggleCombat = () => {
  if (isInCombat.value) endCombat()
  else open('combatStart')
}

const handleInspirationChange = (value: number) => {
  characterSheet.value.inspiration = value > 0
}

const spellSlots = inject<Ref<SlotsByType> | null>('spellSlots', null)

const { remaining, setSpent } = useClassResources(characterSheet)

const slotRows = computed(() => (['pact_magic', 'spellcasting'] as const).flatMap(slotType =>
  Object.entries(spellSlots?.value[slotType] ?? {})
    .filter(([, slot]) => slot.max > 0)
    .map(([level, slot]) => ({
      key: `${slotType}-${level}`,
      label: t(slotType === 'pact_magic' ? 'sheet.play.slot.pact' : 'sheet.play.slot.level', { level }),
      slot,
    }))))

const handleSlotChange = (slot: SlotState, current: number) => {
  slot.current = current
}

const getRoundsText = (n: number | undefined) => (n ? t('sheet.rail.rounds', n) : undefined)

interface RailEffect {
  key: string
  name: string
  remaining?: string
  lines: string[]
  isHarmful: boolean
  isBlocking?: boolean
  isDisabled?: boolean
  toggle?: () => void
}

const COLLAPSED_LINES = 3
// About three lines of the rail: past that, a line is clamped until it is expanded.
const CLAMPED_LENGTH = 110

const expandedKeys = ref<string[]>([])
const isExpanded = (key: string) => expandedKeys.value.includes(key)
const toggleExpanded = (key: string) => {
  expandedKeys.value = isExpanded(key) ? expandedKeys.value.filter(other => other !== key) : [...expandedKeys.value, key]
}
const isLong = ({ lines }: RailEffect) => lines.length > COLLAPSED_LINES || lines.some(line => line.length > CLAMPED_LENGTH)
const getVisibleLines = ({ key, lines }: RailEffect) => (isExpanded(key) ? lines : lines.slice(0, COLLAPSED_LINES))
const getExpandLabel = ({ key, lines }: RailEffect) => {
  if (isExpanded(key)) return t('sheet.rail.collapse')
  const hidden = lines.length - COLLAPSED_LINES
  return hidden > 0 ? t('sheet.rail.expand_count', { n: hidden }) : t('sheet.rail.expand')
}

// A disabled condition stays in sight, struck through; a disabled custom effect moves to the effects window.
const effects = computed<RailEffect[]>(() => [
  ...temporaryEffects.value
    .filter(entry => entry.active)
    .map(entry => ({
      key: `effect-${entry.id}`,
      name: entry.name,
      remaining: getRoundsText(entry.countdown?.remaining),
      lines: [...entry.effects.map(effectLabel), ...(entry.description ? [entry.description] : [])],
      isHarmful: false,
      toggle: () => toggleTemporaryEffect(entry.id),
    })),
  ...presentConditions.value.map((condition) => {
    const isDisabled = disabledConditions.value.includes(condition)
    return {
      key: `condition-${condition}`,
      name: conditionLabels[condition],
      remaining: isDisabled ? t('sheet.rail.disabled') : getRoundsText(conditionRounds.value[condition]),
      lines: isDisabled ? [] : conditionConsequences(condition),
      isHarmful: !isDisabled,
      isBlocking: blockingConditions.value.includes(condition),
      isDisabled,
      toggle: () => setConditionDisabled(condition, !isDisabled),
    }
  }),
  ...(exhaustionLevel.value > 0
    ? [{
        key: 'exhaustion',
        name: t('sheet.rail.exhaustion'),
        remaining: t('sheet.rail.exhaustion_level', { n: exhaustionLevel.value }),
        lines: exhaustionImpactLines.slice(0, exhaustionLevel.value),
        isHarmful: true,
      }]
    : []),
])
</script>

<style scoped>
.rail {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
}

.identity {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.identity__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.identity__inspiration { align-items: center; }

.identity__inspiration-state {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--color-ds-mute);
}

.identity__stats {
  display: flex;
  align-items: stretch;
  gap: 7px;
}

.identity__stat {
  display: flex;
  flex-shrink: 0;
  cursor: pointer;
}

/* The shield is the one that gives way when the three figures do not fit. */
.identity__stat--shield {
  flex: 0 1 58px;
  min-width: 0;
}
.identity__stat .identity__shield { width: 100%; }

.identity__stat:focus-visible { outline: 2px solid var(--color-ds-gold); }

.identity__detail {
  padding: 6px 8px;
  font-size: 11.5px;
  background: var(--color-ds-panel-raised);
}

.reserve {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.reserve__name {
  min-height: 24px;
  text-align: left;
  cursor: pointer;
}

.reserve__name:focus-visible { outline: 2px solid var(--color-ds-gold); }

.reserve__count {
  margin-left: auto;
  font-size: 12px;
  color: var(--color-ds-mute);
}

.reserve__meter { margin-left: auto; }
.reserve__meter :deep(.counter__cells) { justify-content: flex-end; }

.abilities {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 6px;
}

.abilities__item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 3px 7px;
  background: var(--color-ds-panel-raised);
}

.abilities__item abbr { text-decoration: none; }

.abilities__item dd { font-size: 14px; }

.magic {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.magic__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.magic__value { font-size: 16px; }

.magic__slots {
  margin-top: 6px;
}

.rail__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.rail__actions > * { flex: 1 1 auto; }

.rail__toggle { align-self: flex-end; }

/* Fills the free height, but never below its effects: past that, the rail itself scrolls. */
.rail__effects {
  position: relative;
  flex: 1 0 auto;
}

.effects__open {
  position: absolute;
  inset: 0;
  z-index: 1;
  cursor: pointer;
}

.effects__open:focus-visible { outline: 2px solid var(--color-ds-gold); }

.effects {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.effects__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 8px 6px;
  background: var(--color-ds-panel-raised);
}

.effects__head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--color-ds-mute);
}

.effects__name {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--color-ds-ink);
}

.effects__item--bad .effects__name { color: var(--color-ds-bad); }

.effects__item--off .effects__name {
  color: var(--color-ds-mute);
  text-decoration: line-through;
}

.effects__blocked {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--color-ds-bad);
}

.effects__line--clamped {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

/* Above the button that covers the whole block. */
.effects__actions {
  position: relative;
  z-index: 2;
  display: flex;
  align-self: flex-start;
  gap: 14px;
}

.effects__action {
  min-height: 26px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--color-ds-gold);
  cursor: pointer;
}

.effects__action:focus-visible { outline: 2px solid var(--color-ds-gold); }

@media (max-width: 767px) {
  .effects__action,
  .reserve__name { min-height: 44px; }
}

.effects__line,
.effects__empty {
  font-size: 11.5px;
  color: var(--color-ds-mute);
}
</style>
