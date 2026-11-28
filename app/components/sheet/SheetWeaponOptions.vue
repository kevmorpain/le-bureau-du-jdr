<template>
  <div class="weapon">
    <template v-if="weapon.thrown">
      <DsGroupTitle :label="$t('sheet.play.weapon.mode')" />
      <DsSegmented
        :model-value="weapon.throwing ? 'throw' : 'melee'"
        :options="modeOptions"
        :label="$t('sheet.play.weapon.mode')"
        @update:model-value="mode => emit('throwing', mode === 'throw')"
      />
    </template>

    <div
      v-if="isRangeVisible"
      class="weapon__checks"
    >
      <DsCheckbox
        :model-value="weapon.rangeChoice!.long"
        :label="$t('sheet.play.weapon.long_range')"
        @update:model-value="long => emit('range', { long })"
      />
      <DsCheckbox
        :model-value="weapon.rangeChoice!.adjacent"
        :label="$t('sheet.play.weapon.adjacent')"
        @update:model-value="adjacent => emit('range', { adjacent })"
      />
    </div>

    <DsCheckbox
      v-if="weapon.isVersatile && !weapon.throwing"
      :model-value="weapon.usingTwoHanded"
      :label="$t('sheet.play.weapon.two_handed', { dice: weapon.versatileDamage ?? weapon.damageDice })"
      @update:model-value="value => emit('two-handed', value)"
    />

    <p
      v-if="disadvantages.length"
      class="weapon__note weapon__note--bad"
    >
      {{ $t('sheet.play.weapon.disadvantage', { reasons: disadvantages.join(', ') }) }}
    </p>
    <p
      v-for="warning in weapon.warnings"
      :key="warning"
      class="weapon__note weapon__note--bad"
    >
      {{ warning }}
    </p>

    <template v-if="weapon.extraDamageDice.length || weapon.extraDamageFixed.length">
      <DsGroupTitle :label="$t('sheet.play.weapon.extra_damage')" />
      <div
        v-for="(dice, index) in weapon.extraDamageDice"
        :key="`${dice.name}-${index}`"
        class="weapon__row"
      >
        <span class="weapon__text">
          <b>{{ dice.name }}</b>
          <small v-if="dice.condition">{{ dice.condition }}</small>
          <small>{{ $t(`sheet.play.weapon.limits.${dice.limit}`) }}</small>
          <small
            v-if="dice.needsAdvantage"
            :class="`weapon__status--${eligibility}`"
          >{{ $t(`sheet.play.weapon.eligibility.${eligibility}`) }}</small>
        </span>
        <DsButton
          variant="secondary"
          :label="`${dice.count}d${dice.sides}`"
          :detail="dice.damageType ? $t(`damage_types.${dice.damageType}`, 1) : undefined"
          :disabled="!rollsEnabled"
          @click="emit('extra', dice)"
        />
      </div>
      <div
        v-for="extra in weapon.extraDamageFixed"
        :key="extra.name"
        class="weapon__row"
      >
        <span class="weapon__text">
          <b>{{ extra.name }}</b>
          <small>{{ $t('sheet.play.weapon.on_hit') }}</small>
        </span>
        <b :style="{ color: `var(--color-${extra.damageType})` }">+{{ extra.amount }} {{ $t(`damage_types.${extra.damageType}`, 1) }}</b>
      </div>
    </template>

    <template
      v-for="smite in smites"
      :key="smite.name"
    >
      <DsGroupTitle :label="smite.name" />
      <p
        v-if="!slots.length"
        class="weapon__note"
      >
        {{ $t('sheet.play.weapon.no_slot') }}
      </p>
      <template v-else>
        <DsSegmented
          v-model="smiteLevel"
          :options="slots.map(slot => ({ value: slot.level, label: $t('sheet.play.spell_level', { level: slot.level }) }))"
          :label="$t('sheet.play.weapon.smite_level')"
        />
        <DsCounter
          v-if="smiteSlot"
          :model-value="smiteSlot.current"
          :max="smiteSlot.max"
          :label="$t('sheet.play.weapon.slots_left')"
          readonly
        />
        <DsCheckbox
          v-if="smite.bonus"
          v-model="isSmiteBonusApplied"
          :label="smite.bonus.when"
        />
        <DsButton
          variant="secondary"
          :label="$t('sheet.play.weapon.smite')"
          :detail="`${slotDamageDiceCount(smite, smiteLevel, isSmiteBonusApplied)}d${smite.sides} ${$t(`damage_types.${smite.damageType}`, 2)}`"
          :disabled="!smiteSlot?.current"
          class="self-start"
          @click="emit('smite', smite, smiteLevel, isSmiteBonusApplied)"
        />
      </template>
    </template>

    <template v-if="isInCombat">
      <DsGroupTitle :label="$t('sheet.play.weapon.counts_as')" />
      <DsSegmented
        v-model="attackCost"
        :options="costOptions"
        :label="$t('sheet.play.weapon.counts_as')"
      />
    </template>
  </div>
</template>

<script lang="ts" setup>
import type { WeaponStats } from '~/composables/character/useCharacterInventory'
import { slotDamageDiceCount, type SlotDamage } from '~~/shared/rules/classResources'
import { advantageEligibility } from '~~/shared/rules/rolls'
import type { RangeChoice } from '~~/shared/rules/weaponRange'

export type AttackCost = 'action' | 'reaction'

const { weapon, smites, slots, isInCombat } = defineProps<{
  weapon: WeaponStats
  smites: SlotDamage[]
  slots: { level: number, max: number, current: number }[]
  isInCombat: boolean
}>()

const emit = defineEmits<{
  'throwing': [isThrowing: boolean]
  'range': [patch: Partial<RangeChoice>]
  'two-handed': [isTwoHanded: boolean]
  'extra': [dice: WeaponStats['extraDamageDice'][number]]
  'smite': [smite: SlotDamage, level: number, isBonusApplied: boolean]
}>()

const attackCost = defineModel<AttackCost>('attackCost', { default: 'action' })

const { t } = useI18n()
const { engine, rollsEnabled } = useDiceRoller()

const modeOptions = computed(() => (['melee', 'throw'] as const).map(value => ({ value, label: t(`sheet.play.weapon.modes.${value}`) })))
const costOptions = computed(() => (['action', 'reaction'] as const).map(value => ({ value, label: t(`sheet.play.costs.${value}`) })))

// Distance only matters to a shot or a throw.
const isRangeVisible = computed(() => weapon.rangeChoice !== null && (!weapon.thrown || weapon.throwing))

const disadvantages = computed(() =>
  (weapon.throwing && weapon.thrown ? weapon.thrown : weapon).attackRollSources.filter(source => source.mode === 'disadvantage').map(source => source.label))

// Dice that need advantage (Sneak Attack) follow the mode of the last attack roll.
const eligibility = computed(() => advantageEligibility(engine.pending.value.attackMode))

const isSmiteBonusApplied = ref(false)
const smiteLevel = ref(1)
const smiteSlot = computed(() => slots.find(slot => slot.level === smiteLevel.value))

watch(() => slots, (next) => {
  if (!smiteSlot.value?.current) smiteLevel.value = (next.find(slot => slot.current > 0) ?? next[0])?.level ?? 1
}, { immediate: true })
</script>

<style scoped>
.weapon,
.weapon__checks,
.weapon__text {
  display: flex;
  flex-direction: column;
}

.weapon { gap: 8px; }

.weapon__checks {
  flex-flow: row wrap;
  gap: 6px 18px;
}

.weapon__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  font-size: 12.5px;
  background: var(--color-ds-panel-raised);
}

.weapon__text small,
.weapon__note {
  font-size: 11.5px;
  color: var(--color-ds-mute);
}

.weapon .weapon__note--bad,
.weapon .weapon__status--blocked { color: var(--color-ds-bad); }

.weapon .weapon__status--eligible { color: var(--color-ds-gain); }
.weapon .weapon__status--unconfirmed { color: var(--color-ds-gold); }
</style>
