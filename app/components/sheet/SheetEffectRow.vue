<template>
  <div class="row">
    <span class="row__type">{{ typeLabel }}</span>
    <div class="row__fields">
      <template v-if="effect.type === 'weapon_damage_dice'">
        <DsTextField
          :model-value="effect.value.name"
          :label="$t('sheet.effects.fields.name')"
          :width="150"
          @update:model-value="update({ name: $event })"
        />
        <DsNumberField
          :model-value="fixedAmount(effect.value.dice) ?? null"
          :label="$t('sheet.effects.fields.dice')"
          :min="1"
          @update:model-value="update({ dice: fixed($event ?? 1) })"
        />
        <DsNumberField
          :model-value="effect.value.sides"
          :label="$t('sheet.effects.fields.sides')"
          :min="2"
          @update:model-value="update({ sides: $event ?? 6 })"
        />
        <DsSelectField
          :model-value="effect.value.limit"
          :options="diceLimitOptions"
          :label="$t('sheet.effects.fields.limit')"
          :width="160"
          @update:model-value="update({ limit: $event })"
        />
      </template>
      <template v-else-if="effect.type === 'advantage'">
        <DsSelectField
          :model-value="effect.value.rollType"
          :options="advantageRollOptions"
          :label="$t('sheet.effects.fields.roll')"
          :width="180"
          @update:model-value="update({ rollType: $event })"
        />
        <DsTextField
          :model-value="effect.value.condition ?? ''"
          :label="$t('sheet.effects.fields.condition')"
          :placeholder="$t('sheet.effects.fields.condition')"
          :width="180"
          @update:model-value="update({ condition: $event })"
        />
      </template>
      <DsNumberField
        v-else-if="typeof effect.value === 'number'"
        :model-value="effect.value"
        :label="$t('sheet.effects.fields.meters')"
        :step="1.5"
        :min="1"
        @update:model-value="replace($event ?? 0)"
      />
      <DsNumberField
        v-else-if="effect.type === 'darkvision'"
        :model-value="effect.value.range"
        :label="$t('sheet.effects.fields.meters')"
        :min="1"
        @update:model-value="update({ range: $event ?? 0 })"
      />
      <DsSelectField
        v-if="'ability' in value"
        :model-value="value.ability"
        :options="['saving_throw_bonus', 'advantage'].includes(effect.type) ? saveAbilityOptions : abilityOptions"
        :label="$t('sheet.effects.fields.ability')"
        :width="140"
        @update:model-value="update({ ability: $event })"
      />
      <DsSelectField
        v-if="'damageType' in value"
        :model-value="value.damageType"
        :options="damageTypeOptions"
        :label="$t('sheet.effects.fields.damage_type')"
        :width="140"
        @update:model-value="update({ damageType: $event })"
      />
      <DsSelectField
        v-if="'skill' in value"
        :model-value="value.skill"
        :options="passiveSkillOptions"
        :label="$t('sheet.effects.fields.skill')"
        :width="170"
        @update:model-value="update({ skill: $event })"
      />
      <DsSelectField
        v-if="'weapons' in value"
        :model-value="value.weapons"
        :options="weaponScopeOptions"
        :label="$t('sheet.effects.fields.weapons')"
        :width="130"
        @update:model-value="update({ weapons: $event })"
      />
      <DsNumberField
        v-if="effect.type === 'speed_bonus'"
        :model-value="speedAmount"
        :label="$t('sheet.effects.fields.meters')"
        :step="1.5"
        :min="-30"
        :max="30"
        @update:model-value="update({ amount: fixed($event ?? 0) })"
      />
      <DsNumberField
        v-else-if="'score' in value"
        :model-value="value.score"
        :label="$t('sheet.effects.fields.score')"
        :min="1"
        :max="30"
        @update:model-value="update({ score: $event ?? 0 })"
      />
      <DsNumberField
        v-else-if="'amount' in value"
        :model-value="value.amount as number"
        :label="$t('sheet.effects.fields.amount')"
        :min="-10"
        :max="10"
        @update:model-value="update({ amount: $event ?? 0 })"
      />
      <DsNumberField
        v-if="effect.type === 'ability_increase'"
        :model-value="effect.value.max ?? null"
        :label="$t('sheet.effects.fields.max')"
        :min="1"
        :max="30"
        @update:model-value="update({ max: $event ?? undefined })"
      />
    </div>
    <DsCornerButton
      :label="$t('sheet.effects.remove_effect', { type: typeLabel })"
      @click="emit('remove')"
    />
  </div>
</template>

<script lang="ts" setup>
import type { DsOption } from '~/components/ds/DsSegmented.vue'
import type { Effect } from '~~/server/db/schema/effects'
import { fixed, fixedAmount } from '~~/shared/utils/formula'

type EffectValue = Record<string, unknown> & { ability?: string, damageType?: string, skill?: string, weapons?: string, score?: number, amount?: unknown }

const effect = defineModel<Effect>({ required: true })
const emit = defineEmits<{ remove: [] }>()

const toOptions = (list: readonly { label: string, value: string }[]): DsOption<string>[] => list.map(({ label, value }) => ({ label, value }))
const abilityOptions = toOptions(EFFECT_ABILITY_OPTIONS)
const saveAbilityOptions = toOptions(EFFECT_SAVE_ABILITY_OPTIONS)
const damageTypeOptions = toOptions(EFFECT_DAMAGE_TYPE_OPTIONS)
const passiveSkillOptions = toOptions(EFFECT_PASSIVE_SKILL_OPTIONS)
const weaponScopeOptions = toOptions(EFFECT_WEAPON_SCOPE_OPTIONS)

const diceLimitOptions = toOptions(EFFECT_DICE_LIMIT_OPTIONS)
const advantageRollOptions = toOptions(EFFECT_ADVANTAGE_ROLL_OPTIONS)

// A speed is a bare number: it has none of the fields below.
const value = computed(() => (typeof effect.value.value === 'object' ? effect.value.value : {}) as EffectValue)
const typeLabel = computed(() => EFFECT_TYPE_OPTIONS.find(o => o.value === effect.value.type)?.label ?? effect.value.type)
const speedAmount = computed(() => (effect.value.type === 'speed_bonus' ? fixedAmount(effect.value.value.amount) ?? null : null))

const replace = (next: number) => {
  effect.value = { ...effect.value, value: next } as Effect
}

const update = (patch: Record<string, unknown>) => {
  effect.value = { ...effect.value, value: { ...value.value, ...patch } } as Effect
}
</script>

<style scoped>
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  background: var(--color-ds-panel-raised);
}

.row__type {
  flex: 1 1 160px;
  font-size: 12.5px;
}

.row__fields {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
</style>
