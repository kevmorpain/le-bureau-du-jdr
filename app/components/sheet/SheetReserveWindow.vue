<template>
  <DsModal
    v-model:open="open"
    :title="group?.name ?? ''"
    :description="$t('sheet.resources.description')"
  >
    <template v-if="group">
      <div class="summary">
        <span class="ds-number summary__value">{{ left ?? '∞' }}</span>
        <span
          v-if="left !== null"
          class="summary__max"
        >{{ $t('sheet.resources.of', { max: group.max }) }}</span>
        <span class="summary__badges">
          <DsBadge
            v-if="group.rechargeType"
            :label="$t(`sheet.play.recharge.${group.rechargeType}`)"
          />
          <DsBadge
            v-if="classTraits.resourceDie[group.key]"
            :label="`d${classTraits.resourceDie[group.key]}`"
          />
          <DsBadge
            v-if="saveDc !== null"
            :label="$t('sheet.resources.save_dc', { dc: saveDc })"
          />
        </span>
      </div>

      <template v-if="left !== null">
        <SheetReserveMeter
          :max="group.max!"
          :remaining="left"
          :label="group.name"
          @update="handleSetRemaining"
        />
        <div class="amount">
          <DsNumberField
            v-model="amount"
            :label="$t('sheet.resources.amount')"
            :min="1"
            :max="group.max!"
          />
          <DsButton
            variant="secondary"
            :label="$t('sheet.resources.spend')"
            :disabled="!validAmount || !canSpend(group, validAmount)"
            @click="spend(group, validAmount)"
          />
          <DsButton
            variant="secondary"
            :label="$t('sheet.resources.regain')"
            :disabled="!validAmount || group.spent === 0"
            @click="regain(group, validAmount)"
          />
        </div>
      </template>

      <SheetPointStore
        v-for="store in stores"
        :key="store.featureId"
        :store="store"
        :spent="group.spent"
        :pool-max="group.max ?? 0"
        @transfer="transferToStore(group, store, $event)"
        @empty="setFeatureSpent(store.featureId, 0)"
      />

      <template v-if="payments.length">
        <DsGroupTitle :label="$t(isSorcery ? 'sheet.resources.metamagic' : 'sheet.resources.spend_for')" />
        <div
          v-for="payment in payments"
          :key="payment.key"
          class="line"
        >
          <span class="line__name">
            <b>{{ payment.label }}</b>
            <small v-if="payment.isSpellLevel">{{ $t('sheet.resources.spell_level_cost') }}</small>
          </span>
          <span class="line__amount">{{ $t(`sheet.resources.amounts.${group.key}`, payment.amount) }}</span>
          <DsButton
            variant="secondary"
            :label="$t('sheet.resources.pay')"
            :disabled="!canSpend(group, payment.amount)"
            @click="spend(group, payment.amount)"
          />
          <DsSegmented
            v-if="payment.isSpellLevel"
            v-model="spellLevel"
            :options="spellLevelOptions"
            :label="$t('sheet.resources.spell_level')"
            class="line__levels"
          />
        </div>
      </template>

      <template v-if="group.regains.length">
        <DsGroupTitle :label="$t('sheet.resources.regain')" />
        <div
          v-for="entry in group.regains"
          :key="entry.label"
          class="line"
        >
          <b class="line__name">{{ entry.label }}</b>
          <span class="line__amount">+{{ entry.amount }}</span>
          <DsButton
            variant="secondary"
            :label="$t('sheet.resources.regain')"
            :disabled="group.spent === 0 || (entry.whenEmpty && left !== 0)"
            @click="regain(group, entry.amount)"
          />
        </div>
      </template>

      <template v-if="isSorcery">
        <DsGroupTitle :label="$t('sheet.resources.flexible_casting')" />
        <DsSegmented
          v-model="conversion"
          :options="conversionOptions"
          :label="$t('sheet.resources.flexible_casting')"
        />
        <p
          v-if="!conversions.length"
          class="hint"
        >
          {{ $t('sheet.resources.no_slot') }}
        </p>
        <div
          v-for="row in conversions"
          :key="row.level"
          class="line"
        >
          <span class="line__name">
            <b>{{ $t('sheet.play.slot.level', { level: row.level }) }}</b>
            <small>{{ $t('sheet.resources.slots', { current: row.current, max: row.max }) }}</small>
          </span>
          <span class="line__amount">{{ row.sign }}{{ $t('sheet.resources.amounts.sorcery_points', row.points) }}</span>
          <DsButton
            variant="secondary"
            :label="$t(`sheet.resources.conversions.${conversion}_action`)"
            :disabled="!row.isPossible"
            @click="row.apply()"
          />
        </div>
      </template>

      <p
        v-if="beastShape"
        class="hint"
      >
        {{ $t('sheet.resources.beast_shape', {
          challenge: formatChallenge(beastShape.maxChallenge),
          flying: $t(`sheet.resources.flying.${beastShape.flying}`),
          swimming: $t(`sheet.resources.swimming.${beastShape.swimming}`),
          hours: beastShape.hours,
        }) }}
      </p>
    </template>
  </DsModal>
</template>

<script lang="ts" setup>
import type { SlotsByType } from '~/composables/character/useCharacterSpellcasting'
import { useClassResources } from '~/composables/character/useClassResources'
import { saveDcOf, type ResourceKey } from '~~/shared/rules/classResources'
import { metamagicCost, slotCreationCost } from '~~/shared/rules/sorcery'

type Conversion = 'create' | 'convert'

const { characterSheet, resource } = defineProps<{ characterSheet: CharacterSheet, resource: ResourceKey | null }>()
const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const characterSheetRef = toRef(() => characterSheet)
const spellSlots = inject<Ref<SlotsByType> | undefined>('spellSlots', undefined)
const { resourceGroups, resolvedFeatures, classTraits, proficiencyBonus, abilityModifiers } = useCharacterSheet(characterSheetRef)
const { remaining, canSpend, spend, regain, setSpent, setFeatureSpent, transferToStore, convertSlotToPoints, createSlot } = useClassResources(characterSheetRef, spellSlots)

const group = computed(() => resourceGroups.value.find(({ key }) => key === resource))
const left = computed(() => (group.value ? remaining(group.value) : null))
const saveDc = computed(() => saveDcOf(group.value?.saveDcAbility, proficiencyBonus.value, abilityModifiers.value))
// What a store holds is its `currentUses`.
const stores = computed(() => resolvedFeatures.value
  .filter(feature => feature.meta?.pointStore && feature.meta.pointStore.resource === group.value?.key && feature.maxUses !== null)
  .map(feature => ({ featureId: feature.id, name: feature.name, held: feature.currentUses, max: feature.maxUses! })))
const isSorcery = computed(() => group.value?.key === 'sorcery_points')
const beastShape = computed(() => (group.value?.key === 'wild_shape' ? classTraits.value.beastShape : null))

const amount = ref<number | null>(1)
const validAmount = computed(() => (amount.value && amount.value > 0 ? Math.round(amount.value) : 0))

const spellLevel = ref(1)
const conversion = ref<Conversion>('create')

watch(open, (isOpen) => {
  if (!isOpen) return
  amount.value = 1
  spellLevel.value = 1
  conversion.value = 'create'
})

const handleSetRemaining = (value: number) => {
  if (group.value?.max) void setSpent(group.value, group.value.max - value)
}

const spellLevelOptions = computed(() => Array.from({ length: 10 }, (_, value) => ({
  value,
  label: value ? String(value) : t('sheet.resources.cantrip'),
})))

const payments = computed(() => [
  ...(group.value?.spends ?? []).map(({ label, amount: cost }) => ({ key: `spend-${label}`, label, amount: cost, isSpellLevel: false })),
  ...(group.value?.costs ?? []).flatMap((cost) => {
    const base = { key: `cost-${cost.featureId}`, label: cost.name, amount: metamagicCost(cost.amount, spellLevel.value), isSpellLevel: cost.amount === 'spell_level' }
    return [base, ...cost.upgrades.map((upgrade, index) => ({
      key: `${base.key}-${index}`, label: `${cost.name} · ${upgrade.label}`, amount: base.amount + upgrade.amount, isSpellLevel: false,
    }))]
  }),
])

const conversionOptions = computed(() => (['create', 'convert'] as const).map(value => ({ value, label: t(`sheet.resources.conversions.${value}`) })))

const conversions = computed(() => {
  const points = group.value
  if (!points) return []
  return Object.entries(spellSlots?.value.spellcasting ?? {}).flatMap(([key, slot]) => {
    const level = Number(key)
    if (!slot.max) return []
    const row = { level, current: slot.current, max: slot.max }
    if (conversion.value === 'convert') {
      return [{ ...row, points: level, sign: '+', isPossible: slot.current > 0, apply: () => convertSlotToPoints(points, level) }]
    }
    const cost = slotCreationCost(level)
    return cost === null ? [] : [{ ...row, points: cost, sign: '−', isPossible: canSpend(points, cost), apply: () => createSlot(points, level) }]
  })
})
</script>

<style scoped>
.summary {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.summary__value { font-size: 34px; }

.summary__max,
.hint {
  font-size: 12px;
  color: var(--color-ds-mute);
}

.summary__badges {
  display: flex;
  gap: 6px;
  margin-left: auto;
}

.amount {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  font-size: 13px;
  background: var(--color-ds-panel-raised);
}

.line__name {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.line__name small {
  font-size: 11.5px;
  color: var(--color-ds-mute);
}

.line .line__levels { flex-basis: 100%; }

.line__amount {
  font-weight: 700;
  color: var(--color-ds-gold);
  white-space: nowrap;
}
</style>
