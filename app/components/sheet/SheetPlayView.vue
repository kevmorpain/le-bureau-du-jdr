<template>
  <div class="play">
    <section class="play__main">
      <SheetCombatBar
        v-if="isInCombat"
        :character-sheet="characterSheet"
      />

      <div
        v-for="condition in blockingConditions"
        :key="condition"
        class="play__blocked"
        role="alert"
      >
        <span><strong>{{ conditionLabels[condition] }}</strong> {{ $t('sheet.play.blocked') }}</span>
        <DsLinkButton
          :label="$t('sheet.effects.disable')"
          @click="setConditionDisabled(condition, true)"
        />
      </div>
      <div
        v-for="condition in liftedConditions"
        :key="condition"
        class="play__blocked play__blocked--off"
      >
        <span><s>{{ conditionLabels[condition] }}</s> {{ $t('sheet.play.lifted') }}</span>
        <DsLinkButton
          :label="$t('sheet.effects.enable')"
          @click="setConditionDisabled(condition, false)"
        />
      </div>
      <p
        v-if="isDying"
        class="play__dying"
        role="note"
      >
        {{ $t('sheet.play.dying') }}
      </p>

      <DsCategoryTabs
        v-model="kind"
        :options="kindOptions"
        :label="$t('sheet.play.filters.kind')"
      />

      <div class="play__row">
        <span class="ds-label">{{ $t('sheet.play.filters.cost') }}</span>
        <DsSegmented
          v-model="cost"
          :options="costOptions"
          :label="$t('sheet.play.filters.cost')"
          class="play__cost"
        >
          <template #option="{ option }">
            <DsCostTag
              v-if="option.value !== 'all' && option.value !== 'other'"
              :cost="option.value"
            />
            {{ option.label }}
          </template>
        </DsSegmented>
        <DsTextField
          v-model="search"
          :label="$t('sheet.play.filters.search')"
          :placeholder="$t('sheet.play.filters.search')"
          icon="search"
          :width="150"
          class="play__search"
        />
      </div>

      <div
        v-if="facetOptions.length"
        class="play__row"
      >
        <span class="ds-label">{{ $t(`sheet.play.facet_titles.${kind}`) }}</span>
        <DsChips
          v-model="facets"
          :options="facetOptions"
          :label="$t(`sheet.play.facet_titles.${kind}`)"
        />
        <template v-if="kind === 'spell'">
          <span class="ds-label">{{ $t('sheet.play.components_title') }}</span>
          <DsChips
            v-model="missingComponents"
            :options="componentOptions"
            :label="$t('sheet.play.components_title')"
          />
        </template>
      </div>

      <div class="play__list">
        <p
          v-if="!groups.length"
          class="play__empty"
        >
          {{ cards.length ? $t('sheet.play.empty_filtered') : $t('sheet.play.empty') }}
        </p>

        <section
          v-for="group in groups"
          :key="group.cost"
          class="play__group"
          :aria-label="$t(`sheet.play.costs.${group.cost}`)"
        >
          <DsGroupTitle class="play__group-title">
            <DsCostTag
              v-if="group.cost !== 'other'"
              :cost="group.cost"
            />
            {{ $t(`sheet.play.costs.${group.cost}`) }}
          </DsGroupTitle>
          <div class="play__grid">
            <SheetPlayCard
              v-for="card in group.cards"
              :key="card.key"
              :card="card"
              :facts="getFacts(card)"
              :uses-label="getCardUsesLabel(card)"
              :is-selected="card.key === selectedKey"
              :is-blocked="(!!blockedBy && needsToAct(card)) || isSpentThisTurn(card, turn) || isWaitingForAttack(card, turn)"
              @click="handleSelect(card.key)"
            />
          </div>
        </section>
      </div>
    </section>

    <SheetPlayDrawer
      v-if="selectedCard && selectedDetail"
      v-model:selected-slot-key="selectedSlotKey"
      :character-sheet-id="characterSheet.id"
      :card="selectedCard"
      :detail="selectedDetail"
      :actions="selectedActions"
      :warning="selectedCard.kind === 'spell' ? spellcastingWarning : null"
      @close="selectedKey = null"
      @action="handleAction"
      @set-remaining="handleSetRemaining"
    >
      <template
        v-if="selectedSource?.kind === 'spell'"
        #options
      >
        <SheetStoreSpellBonus
          :bonuses="getSpellBonuses(selectedSource.characterSpell, selectedSlot?.level ?? spellCasting.getCastLevel(selectedSource.characterSpell))"
          :level="selectedSlot?.level ?? spellCasting.getCastLevel(selectedSource.characterSpell)"
          :last-cast="getLastCast(selectedSource.characterSpell)"
          :items-without-material="getItemsWithoutMaterial(selectedSource.characterSpell)"
          @roll="rollBonusDamage(selectedSource.characterSpell)"
        />
        <SheetReducedCasting
          v-if="reduction && canReduce(selectedSource.characterSpell)"
          v-model:is-reduced="isReduced"
          v-model:keeps-dice="keepsDice"
          :reduction="reduction"
        />
      </template>
      <template
        v-else-if="selectedSource?.kind === 'weapon'"
        #options
      >
        <SheetWeaponOptions
          :key="selectedSource.weapon.entryId"
          v-model:attack-cost="attackCost"
          :weapon="selectedSource.weapon"
          :smites="getWeaponSmites(selectedSource.weapon)"
          :slots="slots"
          :is-in-combat="isInCombat"
          @throwing="isThrowing => setThrowing(selectedCard!.id, isThrowing)"
          @range="patch => setRangeChoice(selectedCard!.id, patch)"
          @two-handed="isTwoHanded => setUsingTwoHanded(selectedCard!.id, isTwoHanded)"
          @extra="dice => rollExtraDice(selectedCard!.id, dice)"
          @smite="rollSlotDamage"
        />
        <SheetAttackSpends
          :key="selectedSource.weapon.entryId"
          :character-sheet="characterSheet"
          :weapon="selectedSource.weapon"
          :attack="lastAttack"
        />
      </template>
      <template
        v-else-if="selectedStore"
        #options
      >
        <SheetPointStore
          :key="selectedStore.featureId"
          :character-sheet="characterSheet"
          :store="selectedStore"
        />
      </template>
    </SheetPlayDrawer>

    <SheetSpellDamageWindow
      v-if="damageSpell"
      v-model:open="isSpellDamageOpen"
      :spell="damageSpell.spell"
      :owned-levels="spellCasting.ownedSlotLevels.value"
      :cast-level="spellCasting.getCastLevel(damageSpell)"
      @roll="handleRollSpellDamage"
    />
  </div>
</template>

<script lang="ts" setup>
import type { DsOption } from '~/components/ds/DsSegmented.vue'
import type { AttackCost } from '~/components/sheet/SheetWeaponOptions.vue'
import type { AttackRecord } from '~/composables/character/useAttackSpends'
import type { SlotsByType } from '~/composables/character/useCharacterSpellcasting'
import { useClassResources } from '~/composables/character/useClassResources'
import { useCombatTracker } from '~/composables/character/useCombatTracker'
import type { CharacterSpellWithSpell } from '~/composables/character/useCharacterSpells'
import { usePlayCardDetails, type PlayActionKey } from '~/composables/character/usePlayCardDetails'
import { usePlayCards } from '~/composables/character/usePlayCards'
import { useGrantedCasting } from '~/composables/character/useGrantedCasting'
import { usePointCasting } from '~/composables/character/usePointCasting'
import { usePointStores } from '~/composables/character/usePointStores'
import { useFeatureFacts } from '~/composables/character/useFeatureFacts'
import { useSheetWindows } from '~/composables/character/useSheetWindows'
import { useSlotDamage } from '~/composables/character/useSlotDamage'
import { useSpellCasting } from '~/composables/character/useSpellCasting'
import { useStoreSpellBonuses } from '~/composables/character/useStoreSpellBonuses'
import { useWeaponAttacks } from '~/composables/character/useWeaponAttacks'
import { ACTION_COSTS, type ActionCost } from '~~/shared/rules/actionCost'
import { conditionMechanics } from '~~/shared/utils/condition-effects'
import { conditionLabels } from '~~/shared/utils/labels'
import {
  FACETS_BY_KIND,
  PLAY_CARD_ICONS,
  PLAY_CARD_KINDS,
  filterPlayCards,
  groupPlayCardsByCost,
  isSpentThisTurn,
  isWaitingForAttack,
  needsToAct,
  type PlayCard,
  type PlayCardKind,
  type PlayFacet,
  type PlayTurn,
} from '~/utils/playCards'
import { SPELL_COMPONENT_KEYS, type SpellComponentKey } from '~/utils/spellComponents'

const { characterSheet } = defineProps<{ characterSheet: CharacterSheet }>()

const { t } = useI18n()
const characterSheetRef = toRef(() => characterSheet)
const spellSlots = inject<Ref<SlotsByType>>('spellSlots')!

const sheet = useCharacterSheet(characterSheetRef)
const {
  resourceGroups, spellcastingBlockedWarning, armorSpellcastingWarning, updateInventoryEntry, blockingConditions, disabledConditions, setConditionDisabled,
  isDying, setThrowing, setRangeChoice, setUsingTwoHanded,
} = sheet
const { roll, rollsEnabled, history } = useDiceRoller()
const { stores, getStore } = usePointStores(sheet)
const { getSpellBonuses, getItemsWithoutMaterial, recordCast, getLastCast, rollBonusDamage } = useStoreSpellBonuses({ stores, roll })
const spellCasting = useSpellCasting(characterSheetRef, { ...sheet, spellSlots, onCast: recordCast })
const pointCasting = usePointCasting(characterSheetRef, sheet)
const grantedCasting = useGrantedCasting(characterSheetRef, { ...sheet, spellSlots })
const { pool: spellPointPool, reduction, isReduced, keepsDice, canReduce, resetReduction } = pointCasting
const { getFacts: getFeatureFacts } = useFeatureFacts(characterSheetRef)
const { cards, getSource } = usePlayCards({ ...sheet, spellSlots, spellCasting, pointCasting, grantedCasting })
const { getCardFacts, getCardUsesLabel, getDetail, getActions, getWeaponSmites } = usePlayCardDetails({ ...sheet, getFeatureFacts, spellSlots, spellCasting, pointCasting, grantedCasting })
const { rollAttack, rollDamage, rollOffhandDamage, rollExtraDice } = useWeaponAttacks({ ...sheet, roll })
const { slots, rollSlotDamage } = useSlotDamage({ spellSlots, roll })
const { spend, payTogether, setFeatureSpent, setActive } = useClassResources(characterSheetRef, spellSlots)
const { isActive: isInCombat, spentCosts, attacksLeft, hasTakenAttackAction, spendAction, recordAttack } = useCombatTracker(characterSheet.id)
const turn = computed<PlayTurn | null>(() => (isInCombat.value
  ? { spentCosts: spentCosts.value, attacksLeft: attacksLeft.value, hasTakenAttackAction: hasTakenAttackAction.value }
  : null))
const { openReserve } = useSheetWindows(characterSheetRef)

const liftedConditions = computed(() => disabledConditions.value.filter(condition => conditionMechanics[condition]?.incapacitating))
const blockedBy = computed(() => blockingConditions.value.map(condition => conditionLabels[condition]).join(', ') || null)
const spellcastingWarning = computed(() => [spellcastingBlockedWarning.value, armorSpellcastingWarning.value].filter(Boolean).join(' ') || null)

const kind = ref<PlayCardKind | 'all'>('all')
const cost = ref<ActionCost | 'all'>('all')
const facets = ref<PlayFacet[]>([])
const missingComponents = ref<SpellComponentKey[]>([])
const search = ref('')

watch(kind, () => {
  facets.value = []
  missingComponents.value = []
})

const kindOptions = computed(() => (['all', ...PLAY_CARD_KINDS] as const).map(value => ({
  value,
  label: t(`sheet.play.filters.kinds.${value}`),
  icon: value === 'all' ? undefined : PLAY_CARD_ICONS[value],
  count: value === 'all' ? cards.value.length : cards.value.filter(card => card.kind === value).length,
})))

const costOptions = computed<DsOption<ActionCost | 'all'>[]>(() => (['all', ...ACTION_COSTS] as const).map(value => ({
  value,
  label: t(`sheet.play.filters.costs.${value}`),
})))

const facetOptions = computed<DsOption<PlayFacet>[]>(() => FACETS_BY_KIND[kind.value].map(value => ({
  value,
  label: t(`sheet.play.facets.${value}`),
})))

const componentOptions = computed<DsOption<SpellComponentKey>[]>(() => SPELL_COMPONENT_KEYS.map(value => ({
  value,
  label: t('sheet.play.without_component', { letter: t(`sheet.play.components.${value}_letter`) }),
})))

const groups = computed(() => groupPlayCardsByCost(filterPlayCards(cards.value, {
  kind: kind.value,
  cost: cost.value,
  facets: facets.value,
  missingComponents: missingComponents.value,
  search: search.value,
  turn: turn.value,
})))

const getFacts = (card: PlayCard) => {
  const source = getSource(card.key)
  return source ? getCardFacts(card, source) : []
}

const selectedKey = ref<string | null>(null)
const selectedSlotKey = ref<string | null>(null)

const selectedCard = computed(() => cards.value.find(card => card.key === selectedKey.value) ?? null)
const selectedSource = computed(() => (selectedKey.value ? getSource(selectedKey.value) : undefined))
const selectedStore = computed(() => (selectedSource.value?.kind === 'feature' ? getStore(selectedSource.value.feature.id) : null))
const selectedDetail = computed(() => (selectedCard.value && selectedSource.value ? getDetail(selectedCard.value, selectedSource.value) : null))
const selectedSlot = computed(() => selectedDetail.value?.slotOptions.find(slot => slot.key === selectedSlotKey.value) ?? null)
const selectedActions = computed(() => (selectedCard.value && selectedSource.value
  ? getActions(selectedCard.value, selectedSource.value, selectedSlot.value, { blockedBy: blockedBy.value, isInCombat: isInCombat.value, turn: turn.value })
  : []))

const attackCost = ref<AttackCost>('action')
const lastAttack = ref<AttackRecord | null>(null)

// `roll` writes its entry first in the history it shares with this view.
const recordLastAttack = () => {
  const entry = rollsEnabled.value ? history.entries.value[0] : undefined
  lastAttack.value = {
    serial: (lastAttack.value?.serial ?? 0) + 1,
    roll: entry ? { natural: entry.natural, modifier: entry.modifier, total: entry.result } : null,
  }
}

const getDefaultSlotKey = () => selectedDetail.value?.slotOptions.find(slot => slot.isAvailable)?.key ?? null

// After a cast empties the chosen slot level, the next cast falls back to the next level still available.
watch(() => selectedDetail.value?.slotOptions, (options) => {
  const selected = options?.find(slot => slot.key === selectedSlotKey.value)
  if (!selected?.isAvailable) selectedSlotKey.value = getDefaultSlotKey()
})

const handleSelect = (key: string) => {
  selectedKey.value = selectedKey.value === key ? null : key
  resetReduction()
  selectedSlotKey.value = getDefaultSlotKey()
  attackCost.value = 'action'
  lastAttack.value = null
}

const damageSpell = ref<CharacterSpellWithSpell | null>(null)
const isSpellDamageOpen = ref(false)

const handleRollSpellDamage = (slotLevel: number) => {
  if (!damageSpell.value) return
  spellCasting.rememberCastLevel(damageSpell.value.spellId, slotLevel)
  spellCasting.rollSpellEffect(damageSpell.value, slotLevel)
}

const getPool = (featureId: number) => resourceGroups.value.find(group => group.featureIds.includes(featureId))

const handleSetRemaining = async (remaining: number) => {
  const card = selectedCard.value
  const source = selectedSource.value
  if (!card?.uses || !source) return
  const spent = card.uses.max - remaining
  if (source.kind === 'feature') {
    await setFeatureSpent(card.id, spent, getPool(card.id))
  } else if (source.kind === 'weapon' || source.kind === 'item') {
    await updateInventoryEntry(card.id, { currentUses: spent })
  }
}

// Uses and payment leave together: nothing is spent when the reserve cannot pay.
const handleUse = async (card: PlayCard, upgradeAmount = 0) => {
  if (card.payment) {
    const groups = card.payment.resources.flatMap(resource => resourceGroups.value.find(({ key }) => key === resource) ?? [])
    if (!await payTogether(groups, card.payment.amount + upgradeAmount)) return
  }
  if (card.uses) await handleSetRemaining(card.uses.remaining - 1)
  spendAction(card.cost)
}

const handleCast = async (key: PlayActionKey, characterSpell: CharacterSpellWithSpell, cost: ActionCost) => {
  if (key === 'cast-slot') {
    if (!selectedSlot.value) return
    const { payment, level, reducesDice } = selectedSlot.value
    if (payment.kind === 'slot') {
      spellCasting.castWithSlot(characterSpell, level, payment.slotType, null)
    } else if (payment.kind === 'grant') {
      if (!await grantedCasting.spendGrant(characterSpell, payment.option)) return
      spellCasting.resolveCast(characterSpell, level, { grant: payment.option.grant })
    } else {
      const isPaid = payment.kind === 'free'
        ? await setFeatureSpent(payment.featureId, payment.max - payment.remaining + 1)
        : !!spellPointPool.value && await spend(spellPointPool.value, payment.cost)
      if (!isPaid) return
      spellCasting.resolveCast(characterSpell, level, { reducesDice })
      resetReduction()
    }
  } else if (key === 'cast-arcanum') {
    if (!await spellCasting.castArcanum(characterSpell)) return
  } else {
    spellCasting.castCantrip(characterSpell)
  }
  spendAction(cost)
}

const handleAction = (key: PlayActionKey) => {
  const card = selectedCard.value
  const source = selectedSource.value
  if (!card || !source) return
  if (source.kind === 'spell') {
    const characterSpell = source.characterSpell
    if (key === 'cast-ritual') spellCasting.castAsRitual(characterSpell)
    else if (key === 'spell-damage') {
      damageSpell.value = characterSpell
      isSpellDamageOpen.value = true
    } else void handleCast(key, characterSpell, card.cost)
    return
  }
  if (key === 'attack') {
    if (source.kind === 'weapon' && rollAttack(card.id)) {
      recordAttack(attackCost.value, source.weapon.attacksPerAction)
      recordLastAttack()
    }
  } else if (key === 'bonus-attack') {
    if (rollAttack(card.id)) {
      spendAction('bonus')
      recordLastAttack()
    }
  } else if (key === 'damage') rollDamage(card.id)
  else if (key === 'offhand-damage') {
    rollOffhandDamage(card.id)
    spendAction('bonus')
  } else if (key === 'open-reserve') openReserve(card.points!.resource)
  else if (key.startsWith('use-upgrade-')) {
    const upgrade = card.payment?.upgrades[Number(key.slice('use-upgrade-'.length))]
    if (upgrade) void handleUse(card, upgrade.amount)
  } else if (key === 'use') void handleUse(card)
  else if (key === 'activate') {
    void setActive(card.id, true, getPool(card.id))
    spendAction(card.cost)
  } else if (key === 'end') void setActive(card.id, false, getPool(card.id))
}
</script>

<style scoped>
/* The rail, which also names the blocking condition, is folded away on a phone. */
.play__blocked { display: none; }

.play__blocked,
.play__dying {
  padding: 7px 12px;
  font-size: 12.5px;
  background: color-mix(in srgb, var(--color-ds-bad) 12%, var(--color-ds-panel));
  box-shadow: inset 3px 0 0 var(--color-ds-bad);
}

.play__blocked--off {
  color: var(--color-ds-mute);
  background: var(--color-ds-panel);
  box-shadow: inset 3px 0 0 var(--color-ds-line);
}

.play__blocked strong { color: var(--color-ds-bad); }

@media (max-width: 767px) {
  .play__blocked {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
}

.play {
  display: flex;
  flex: 1;
  gap: 12px;
  min-height: 0;
}

.play__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  min-height: 0;
}

.play__list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  margin-right: -6px;
  padding-right: 6px;
  overflow-y: auto;
}

.play__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.play__row .play__cost {
  width: auto;
  max-width: 100%;
  overflow-x: auto;
}

.play__search {
  margin-left: auto;
}

.play__empty {
  font-size: 13px;
  color: var(--color-ds-mute);
}

.play__group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.play__group-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.play__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 8px;
}
</style>
