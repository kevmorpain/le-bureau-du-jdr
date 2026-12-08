<template>
  <div class="grimoire">
    <section class="grimoire__main">
      <DsBlock
        v-if="casterRows.length"
        class="casters"
      >
        <table class="casters__table">
          <thead>
            <tr>
              <th>{{ $t('sheet.grimoire.columns.class') }}</th>
              <th>{{ $t('sheet.grimoire.columns.ability') }}</th>
              <th>{{ $t('sheet.grimoire.columns.dc') }}</th>
              <th>{{ $t('sheet.grimoire.columns.attack') }}</th>
              <th>{{ $t('sheet.grimoire.columns.prepared') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in casterRows"
              :key="row.classId"
            >
              <td class="casters__name">
                <button
                  v-if="casterRows.length > 1"
                  type="button"
                  class="casters__choose"
                  :class="{ 'casters__choose--on': row.isActive }"
                  :aria-pressed="row.isActive"
                  @click="setSelectedCaster(row.classId)"
                >
                  <DsDiamond :state="row.isActive ? 'filled' : 'empty'" />
                  {{ row.className }}
                </button>
                <template v-else>
                  {{ row.className }}
                </template>
              </td>
              <td>{{ $t(`ability_scores.${row.ability}`) }}</td>
              <td class="ds-number">
                {{ row.dc ?? '—' }}
              </td>
              <td class="ds-number">
                {{ row.attackBonus === null ? '—' : formatModifier(row.attackBonus) }}
              </td>
              <td>{{ row.limit === null ? '—' : $t('ds.count_of', { value: row.count, max: row.limit }) }}</td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="casterRows.length > 1"
          class="prepared"
        >
          {{ $t('sheet.grimoire.active_hint') }}
        </p>
        <div
          v-if="slotRows.length"
          class="slots"
        >
          <span class="ds-label">{{ $t('sheet.grimoire.slots') }}</span>
          <span
            v-for="row in slotRows"
            :key="row.key"
            class="slots__group"
          >
            <b>{{ row.label }}</b>
            <DsCounter
              :model-value="row.current"
              :max="row.max"
              :aria-label="$t('sheet.grimoire.slots_of', { level: row.label, value: row.current, max: row.max })"
              readonly
            />
          </span>
        </div>
        <div
          v-if="freeCasts.length"
          class="slots"
        >
          <span class="ds-label">{{ $t('sheet.grimoire.free_casts') }}</span>
          <span
            v-for="row in freeCasts"
            :key="row.featureId"
            class="slots__group"
          >
            <b>{{ $t('sheet.play.slot.free', { name: row.name, level: row.spellLevel }) }}</b>
            <DsCounter
              :model-value="row.remaining"
              :max="row.max"
              :aria-label="$t('sheet.grimoire.slots_of', { level: row.name, value: row.remaining, max: row.max })"
              readonly
            />
          </span>
        </div>
        <p
          v-if="preparedLimit !== null"
          class="prepared"
        >
          {{ $t('sheet.grimoire.prepared_count', { count: preparedCount, limit: preparedLimit }) }}
        </p>
      </DsBlock>

      <DsCategoryTabs
        v-model="level"
        :options="levelOptions"
        :label="$t('sheet.grimoire.levels_label')"
      />

      <div class="toolbar">
        <DsChips
          v-model="flags"
          :options="flagOptions"
          :label="$t('sheet.grimoire.flags_label')"
        />
        <DsChips
          v-model="missingComponents"
          :options="componentOptions"
          :label="$t('sheet.play.components_title')"
        />
        <DsTextField
          v-model="search"
          :label="$t('sheet.grimoire.search')"
          :placeholder="$t('sheet.grimoire.search')"
          icon="search"
          :width="170"
          class="toolbar__search"
        />
        <DsLinkButton
          plus
          :label="$t('sheet.grimoire.add')"
          @click="isAddOpen = true"
        />
      </div>

      <div
        class="list-head"
        :class="{ 'list-head--narrow': !!selectedSpell }"
        aria-hidden="true"
      >
        <span>{{ $t('sheet.grimoire.columns.spell') }}</span>
        <span>{{ $t('sheet.grimoire.columns.casting_time') }}</span>
        <span class="wide">{{ $t('sheet.grimoire.columns.range') }}</span>
        <span class="wide">{{ $t('sheet.grimoire.columns.duration') }}</span>
        <span class="wide">{{ $t('sheet.grimoire.columns.traits') }}</span>
      </div>

      <div class="grimoire__list">
        <p
          v-if="!groups.length"
          class="empty"
        >
          {{ characterSpells.length ? $t('sheet.grimoire.empty_filtered') : $t('sheet.grimoire.empty') }}
        </p>

        <section
          v-for="group in groups"
          :key="group.key"
          class="group"
          :aria-label="group.label"
        >
          <DsGroupTitle :label="group.label" />
          <button
            v-for="cs in group.spells"
            :key="cs.spellId"
            type="button"
            class="spell-row"
            :class="{ 'spell-row--selected': cs.spellId === selectedId, 'spell-row--narrow': !!selectedSpell }"
            :aria-pressed="cs.spellId === selectedId"
            @click="handleSelect(cs.spellId)"
          >
            <span class="spell-row__name">
              <b>{{ cs.spell.name }}</b>
              <small>
                {{ schoolOf(cs) }}
                <span
                  v-if="spellSourceLabel(cs.source)"
                  class="spell-row__source"
                >{{ spellSourceLabel(cs.source) }}</span>
              </small>
            </span>
            <span class="spell-row__cell">
              <DsCostTag
                v-if="spellCostTagOf(cs.spell.castingTime)"
                :cost="spellCostTagOf(cs.spell.castingTime)!"
              />
              {{ cs.spell.castingTime }}
            </span>
            <span class="spell-row__cell wide">{{ formatSpellRange(cs.spell) }}</span>
            <span class="spell-row__cell wide">{{ cs.spell.duration }}</span>
            <span class="spell-row__traits wide">
              <span
                v-if="cs.spell.concentration"
                class="trait"
              ><DsIcon
                name="concentration"
                :size="11"
              />{{ $t('sheet.grimoire.flags.concentration') }}</span>
              <span
                v-if="cs.spell.ritual"
                class="trait"
              ><DsIcon
                name="ritual"
                :size="11"
              />{{ $t('sheet.grimoire.flags.ritual') }}</span>
              <DsBadge
                v-if="BADGE_STATUSES.includes(statusOf(cs))"
                :label="$t(`sheet.grimoire.statuses.${statusOf(cs)}`)"
                variant="equipped"
              />
            </span>
          </button>
        </section>
      </div>
    </section>

    <SheetPlayDrawer
      v-if="selectedSpell && selectedCard && selectedDetail"
      :character-sheet-id="characterSheet.id"
      :card="selectedCard"
      :detail="selectedDetail"
      :actions="[]"
      :warning="armorSpellcastingWarning"
      @close="selectedId = null"
    >
      <DsGroupTitle :label="$t('sheet.grimoire.management')" />
      <dl class="manage">
        <dt>{{ $t('sheet.grimoire.source') }}</dt>
        <dd>{{ sourceOf(selectedSpell) }}</dd>
        <dt>{{ $t('sheet.grimoire.status') }}</dt>
        <dd>{{ $t(`sheet.grimoire.statuses.${statusOf(selectedSpell)}`) }}</dd>
      </dl>
      <p
        v-if="isPreparedFull && statusOf(selectedSpell) === 'unprepared'"
        class="manage__note"
      >
        {{ $t('sheet.grimoire.prepared_full', { limit: selectedLimit }) }}
      </p>

      <template #actions>
        <DsButton
          v-for="action in selectedActions"
          :key="action.key"
          :label="action.label"
          :detail="action.detail"
          :variant="action.variant"
          :disabled="action.isDisabled"
          block
          class="grimoire__action"
          @click="handleAction(action.key)"
        />
      </template>
    </SheetPlayDrawer>

    <DsConfirmModal
      v-model:open="isRemoveOpen"
      :title="$t('sheet.grimoire.remove.title')"
      :confirm-label="$t('sheet.grimoire.remove.confirm')"
      @confirm="handleConfirmRemove"
    >
      <p>{{ $t('sheet.grimoire.remove.body', { name: selectedSpell?.spell.name ?? '' }) }}</p>
    </DsConfirmModal>

    <ClientOnly>
      <SheetAddSpellWindow
        v-model:open="isAddOpen"
        :character-sheet="characterSheet"
      />
    </ClientOnly>
  </div>
</template>

<script lang="ts" setup>
import type { CharacterSpellWithSpell } from '~/composables/character/useCharacterSpells'
import { hasAvailableSlot } from '~/composables/character/useCharacterSpells'
import type { SlotsByType } from '~/composables/character/useCharacterSpellcasting'
import { usePlayCardDetails } from '~/composables/character/usePlayCardDetails'
import { useGrantedCasting } from '~/composables/character/useGrantedCasting'
import { usePointCasting } from '~/composables/character/usePointCasting'
import { usePreparedSpells } from '~/composables/character/usePreparedSpells'
import { useSpellCasting } from '~/composables/character/useSpellCasting'
import { toSpellCard } from '~/utils/playCards'
import { SPELL_COMPONENT_KEYS, isCastableWithout, type SpellComponentKey } from '~/utils/spellComponents'
import { spellSourceLabel } from '~/utils/spellSources'
import { spellCostTagOf } from '~~/shared/rules/actionCost'
import { isClassSpell } from '~~/shared/rules/spellGrants'
import { conditionLabels } from '~~/shared/utils/labels'
import { matchesSearch } from '~~/shared/utils/search'

const characterSheet = defineModel<CharacterSheet>('characterSheet', { required: true })

const { t } = useI18n()
const spellSlots = inject<Ref<SlotsByType>>('spellSlots')!
const sheet = useCharacterSheet(characterSheet)
const {
  characterSpells, spellcasterClasses, activeCasterClass, setSelectedCaster, statsForCasterClass, togglePrepared, removeSpell,
  blockingConditions, armorSpellcastingWarning,
} = sheet
const spellCasting = useSpellCasting(characterSheet, { ...sheet, spellSlots })
const pointCasting = usePointCasting(characterSheet, sheet)
const { freeCasts } = pointCasting
const grantedCasting = useGrantedCasting(characterSheet, { ...sheet, spellSlots })
const { getDetail } = usePlayCardDetails({ ...sheet, spellSlots, spellCasting, pointCasting, grantedCasting })
const { getPreparedLimit, getPreparedCount, preparedLimit, preparedCount } = usePreparedSpells(characterSheet, sheet)

const casterRows = computed(() => spellcasterClasses.value.map((caster) => {
  const stats = statsForCasterClass(caster.classId)
  return {
    ...caster,
    dc: stats?.dc ?? null,
    attackBonus: stats?.attackBonus ?? null,
    limit: getPreparedLimit(caster.classId),
    count: getPreparedCount(caster.classId),
    isActive: caster.classId === activeCasterClass.value?.classId,
  }
}))

const slotRows = computed(() => [
  ...Object.entries(spellSlots.value.pact_magic ?? {}).map(([slotLevel, slot]) => ({ key: `pact-${slotLevel}`, label: t('sheet.grimoire.pact_level', { level: slotLevel }), ...slot })),
  ...Object.entries(spellSlots.value.spellcasting ?? {}).map(([slotLevel, slot]) => ({ key: `slot-${slotLevel}`, label: t('sheet.grimoire.slot_level', { level: slotLevel }), ...slot })),
].filter(row => row.max > 0))

const spells = computed<CharacterSpellWithSpell[]>(() => characterSpells.value ?? [])

const levelLabel = (spellLevel: number) =>
  spellLevel === 0 ? t('sheet.grimoire.cantrips') : t('sheet.grimoire.level', { level: spellLevel })

const getFreeCastLabel = (spellLevel: number) => {
  const name = freeCasts.value.find(cast => cast.spellLevel === spellLevel)?.name
  return name ? t('sheet.play.slot.free', { name, level: spellLevel }) : levelLabel(spellLevel)
}

const level = ref<number | 'all'>('all')
const levelOptions = computed(() => {
  const present = [...new Set(spells.value.map(cs => cs.spell.level))].sort((a, b) => a - b)
  return [
    { value: 'all' as const, label: t('sheet.grimoire.all'), count: spells.value.length },
    ...present.map(value => ({
      value,
      label: value === 0 ? t('sheet.grimoire.cantrips') : t('sheet.grimoire.level_short', { level: value }),
      count: spells.value.filter(cs => cs.spell.level === value).length,
    })),
  ]
})

type Flag = 'concentration' | 'ritual' | 'prepared'
const flags = ref<Flag[]>([])
const flagOptions = computed(() => (['concentration', 'ritual', 'prepared'] as const).map(value => ({ value, label: t(`sheet.grimoire.flags.${value}`) })))
const missingComponents = ref<SpellComponentKey[]>([])
const componentOptions = computed(() => SPELL_COMPONENT_KEYS.map(value => ({
  value,
  label: t('sheet.play.without_component', { letter: t(`sheet.play.components.${value}_letter`) }),
})))
const search = ref('')

const groups = computed(() => {
  const visible = spells.value
    .filter(cs => (level.value === 'all' || cs.spell.level === level.value)
      && (!flags.value.includes('concentration') || cs.spell.concentration)
      && (!flags.value.includes('ritual') || cs.spell.ritual)
      && (!flags.value.includes('prepared') || ['prepared', 'always'].includes(statusOf(cs)))
      && isCastableWithout(cs.spell.components, missingComponents.value)
      && matchesSearch(cs.spell.name, search.value))
    .sort((a, b) => a.spell.name.localeCompare(b.spell.name, 'fr'))
  const toGroups = (list: CharacterSpellWithSpell[], prefix: string, getLabel: (spellLevel: number) => string) =>
    [...new Set(list.map(cs => cs.spell.level))]
      .sort((a, b) => a - b)
      .map(spellLevel => ({
        key: `${prefix}-${spellLevel}`,
        label: getLabel(spellLevel),
        spells: list.filter(cs => cs.spell.level === spellLevel),
      }))
  return [
    ...toGroups(visible.filter(cs => !cs.freeCast), 'level', levelLabel),
    ...toGroups(visible.filter(cs => cs.freeCast), 'free', getFreeCastLabel),
  ]
})

const schoolOf = (cs: CharacterSpellWithSpell) => {
  const school = (cs.spell as { school?: { name: string } | null }).school?.name
  return school ? t(`schools.${school}`) : ''
}

type SpellStatus = 'always' | 'free' | 'prepared' | 'unprepared' | 'known'
const BADGE_STATUSES: readonly SpellStatus[] = ['always', 'free', 'prepared']
const statusOf = (cs: CharacterSpellWithSpell): SpellStatus => {
  if (cs.alwaysPrepared) return 'always'
  if (cs.freeCast) return 'free'
  if (cs.spell.level === 0 || !spellCasting.isPreparationNeeded(cs)) return 'known'
  return cs.isPrepared ? 'prepared' : 'unprepared'
}

const sourceOf = (cs: CharacterSpellWithSpell) =>
  spellSourceLabel(cs.source) || spellcasterClasses.value.find(caster => caster.classId === cs.classId)?.className || t('sheet.grimoire.no_source')

const selectedId = ref<number | null>(null)
const selectedSpell = computed(() => spells.value.find(cs => cs.spellId === selectedId.value) ?? null)
// A spell added without a class counts against the active one.
const selectedClassId = computed(() => selectedSpell.value?.classId ?? activeCasterClass.value?.classId)
const selectedLimit = computed(() => getPreparedLimit(selectedClassId.value))
const isPreparedFull = computed(() => selectedLimit.value !== null && getPreparedCount(selectedClassId.value) >= selectedLimit.value)
const blockedBy = computed(() => blockingConditions.value.map(condition => conditionLabels[condition]).join(', '))
const selectedCard = computed(() => {
  const cs = selectedSpell.value
  if (!cs) return null
  const arcanumRemaining = spellCasting.getArcanumRemaining(cs)
  return toSpellCard({
    spellId: cs.spellId,
    isArcanum: spellCasting.isArcanumSpell(cs),
    isRitualOnly: spellCasting.isRitualOnly(cs),
    hasSlotAvailable: grantedCasting.canCastByGrant(cs)
      || (spellCasting.canPayCast(cs) && (pointCasting.usesPoints(cs) ? pointCasting.canPay(cs) : hasAvailableSlot(spellSlots.value, cs.spell.level))),
    arcanumUses: arcanumRemaining === null ? null : { max: 1, remaining: arcanumRemaining },
    spell: cs.spell,
  })
})
// Casting at a chosen level belongs to the play view: the grimoire drawer only reads the spell.
const selectedDetail = computed(() => (selectedSpell.value && selectedCard.value
  ? { ...getDetail(selectedCard.value, { kind: 'spell', characterSpell: selectedSpell.value }), slotOptions: [] }
  : null))

const handleSelect = (spellId: number) => {
  selectedId.value = selectedId.value === spellId ? null : spellId
}

type GrimoireActionKey = 'ritual' | 'prepare' | 'remove'
const selectedActions = computed(() => {
  const cs = selectedSpell.value
  if (!cs) return []
  const status = statusOf(cs)
  const actions: { key: GrimoireActionKey, label: string, detail?: string, variant: 'primary' | 'secondary', isDisabled: boolean }[] = []
  if (spellCasting.canRitual(cs)) actions.push({ key: 'ritual', label: t('sheet.grimoire.actions.ritual'), detail: blockedBy.value || undefined, variant: 'primary', isDisabled: !!blockedBy.value })
  if (status === 'prepared' || status === 'unprepared') {
    actions.push({
      key: 'prepare',
      label: t(status === 'prepared' ? 'sheet.grimoire.actions.unprepare' : 'sheet.grimoire.actions.prepare'),
      variant: actions.length ? 'secondary' : 'primary',
      isDisabled: status === 'unprepared' && isPreparedFull.value,
    })
  }
  // Derived: there is nothing to remove, unless a class also knows it.
  if (status !== 'always' && status !== 'free' && (!cs.grants?.length || isClassSpell(cs))) actions.push({ key: 'remove', label: t('sheet.grimoire.actions.remove'), variant: 'secondary', isDisabled: false })
  return actions
})

const isRemoveOpen = ref(false)
const isAddOpen = ref(false)

const handleAction = async (key: GrimoireActionKey) => {
  const cs = selectedSpell.value
  if (!cs) return
  if (key === 'ritual') spellCasting.castAsRitual(cs)
  else if (key === 'prepare') await togglePrepared(cs.spellId, !cs.isPrepared)
  else isRemoveOpen.value = true
}

const handleConfirmRemove = async () => {
  const cs = selectedSpell.value
  if (!cs) return
  selectedId.value = null
  await removeSpell(cs.spellId)
}
</script>

<style scoped>
.grimoire {
  display: flex;
  flex: 1;
  gap: 12px;
  min-height: 0;
}

.grimoire__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
}

.grimoire__list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  margin-right: -6px;
  padding-right: 6px;
  overflow-y: auto;
}

.casters__choose {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 28px;
  cursor: pointer;
}

.casters__choose--on { color: var(--color-ds-gold); }
.casters__choose:focus-visible { outline: 2px solid var(--color-ds-gold); }

.casters__table {
  width: 100%;
  font-size: 12.5px;
  border-collapse: collapse;
}

.casters__table th {
  padding: 2px 6px 4px 0;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-align: left;
  text-transform: uppercase;
  color: var(--color-ds-faint);
}

.casters__table td {
  padding: 5px 6px 5px 0;
  border-top: 1px solid var(--color-ds-line);
}

.casters__table td.ds-number { font-size: 17px; }

.casters__name {
  font-family: var(--font-bodoni);
  font-size: 15px;
  font-weight: 700;
}

.slots {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  padding-top: 6px;
  border-top: 1px solid var(--color-ds-line);
}

.slots__group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
}

.prepared {
  font-size: 12px;
  color: var(--color-ds-mute);
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.toolbar__search { margin-left: auto; }

.list-head,
.spell-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 110px 80px 80px 120px;
  align-items: center;
  gap: 8px;
}

.list-head--narrow,
.spell-row--narrow { grid-template-columns: minmax(0, 1fr) auto; }

.list-head--narrow .wide,
.spell-row--narrow .wide { display: none; }

.list-head {
  padding: 0 8px 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--color-ds-faint);
  border-bottom: 1px solid var(--color-ds-line);
}

.empty {
  padding: 12px 4px;
  font-size: 13px;
  color: var(--color-ds-mute);
}

.group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.spell-row {
  padding: 7px 8px;
  text-align: left;
  color: var(--color-ds-ink);
  border-bottom: 1px solid var(--color-ds-line);
}

.spell-row:hover { background: var(--color-ds-panel); }

.spell-row--selected {
  background: var(--color-ds-panel-raised);
  box-shadow: inset 3px 0 0 var(--color-ds-gold);
}

.spell-row__name {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.spell-row__name b { font-size: 13px; }

.spell-row__name small {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--color-ds-mute);
}

.spell-row__source { color: var(--color-ds-spell); }

.spell-row__cell {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--color-ds-mute);
}

.spell-row__traits {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

.trait {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--color-ds-mute);
}

.manage {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 12px;
  padding: 8px 10px;
  font-size: 12px;
  background: var(--color-ds-panel-raised);
}

.manage dt {
  font-size: 11px;
  color: var(--color-ds-mute);
}

.manage__note {
  font-size: 12px;
  color: var(--color-ds-bad);
}

.grimoire__action { width: 240px; }

@media (max-width: 767px) {
  .list-head,
  .spell-row { grid-template-columns: minmax(0, 1fr) auto; }

  .list-head .wide,
  .spell-row .wide { display: none; }
}
</style>
