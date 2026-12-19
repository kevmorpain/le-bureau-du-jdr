<template>
  <div
    v-if="attack && (rollOffers.length || asksResult)"
    class="spends"
  >
    <template v-if="rollOffers.length">
      <div class="spends__result">
        <span class="spends__text">
          <span class="ds-label">{{ $t('sheet.play.spends.attack_roll') }}</span>
          <small>{{ attackLine.detail }}</small>
        </span>
        <b class="ds-number spends__total">{{ attackLine.total }}</b>
      </div>
      <DsGroupTitle :label="$t(isRolled ? 'sheet.play.spends.after_d20' : 'sheet.play.spends.after_table_roll')" />
      <div
        v-for="offer in rollOffers"
        :key="offer.featureId"
        class="spends__row"
      >
        <span class="spends__text">
          <b>{{ offer.name }}</b>
          <small>{{ $t('sheet.play.spends.on_roll', { bonus: addLabel(offer) }) }}</small>
        </span>
        <span class="spends__cost">{{ costLabel(offer) }}</span>
        <DsButton
          variant="secondary"
          :label="offer.blockedBy === 'paid' ? $t('sheet.play.spends.paid') : isRolled ? addLabel(offer) : $t('sheet.resources.pay')"
          :disabled="!!offer.blockedBy"
          @click="handlePay(offer)"
        />
      </div>
    </template>

    <template v-if="asksResult">
      <DsGroupTitle :label="$t('sheet.play.spends.result')" />
      <DsSegmented
        v-model="result"
        :options="resultOptions"
        :label="$t('sheet.play.spends.result')"
      />
    </template>

    <template v-if="hit === true && (choiceOffers.length || rowOffers.length)">
      <DsGroupTitle :label="$t('sheet.play.spends.after_hit')" />
      <template v-if="choiceOffers.length">
        <p
          v-if="choiceBlock"
          class="spends__note"
        >
          {{ $t(`sheet.play.spends.choice_blocked.${choiceBlock}`) }}
        </p>
        <template v-else>
          <span class="spends__label">{{ $t('sheet.play.spends.choose_maneuver', { dc: dcOf(choiceOffers[0]!.resource) }) }}</span>
          <DsSegmented
            v-model="choice"
            :options="choiceOptions"
            :label="$t('sheet.play.spends.choose_maneuver', { dc: dcOf(choiceOffers[0]!.resource) })"
          />
          <p
            v-if="chosen"
            class="spends__note"
          >
            {{ effectText(chosen) }}
          </p>
          <DsButton
            :label="chosen && isRolled && chosen.trigger.adds?.amount === 'die' ? $t('sheet.play.spends.roll_die') : $t('sheet.play.spends.pay_cost', { cost: costLabel(choiceOffers[0]!) })"
            :disabled="!chosen"
            class="self-start"
            @click="chosen && handlePay(chosen)"
          />
        </template>
      </template>
      <div
        v-for="offer in rowOffers"
        :key="offer.featureId"
        class="spends__row"
      >
        <span class="spends__text">
          <b>{{ offer.name }}</b>
          <small>{{ effectText(offer) }}</small>
        </span>
        <span class="spends__cost">{{ costLabel(offer) }}</span>
        <DsButton
          variant="secondary"
          :label="offer.blockedBy === 'paid' ? $t('sheet.play.spends.paid') : $t('sheet.resources.pay')"
          :disabled="!!offer.blockedBy"
          @click="handlePay(offer)"
        />
      </div>
    </template>

    <p
      v-for="line in damageLines"
      :key="line"
      class="spends__out"
    >
      {{ line }}
    </p>
  </div>
</template>

<script lang="ts" setup>
import type { WeaponStats } from '~/composables/character/useCharacterInventory'
import { useAttackSpends, type AttackRecord } from '~/composables/character/useAttackSpends'
import { useClassResources } from '~/composables/character/useClassResources'
import type { SlotsByType } from '~/composables/character/useCharacterSpellcasting'
import { isMeleeAttack } from '~/composables/character/usePlayCardDetails'
import { hasHitSpends, isOnePerAttack, offerAttackSpends, type AttackSpend, type AttackSpendOffer } from '~~/shared/rules/attackSpends'

type Result = 'hit' | 'miss'

interface PaidAdd {
  featureId: number
  to: 'attack' | 'damage'
  // null: a die the player rolls on the table.
  amount: number | null
  sides: number | null
}

const { characterSheet, weapon, attack } = defineProps<{
  characterSheet: CharacterSheet
  weapon: WeaponStats
  attack: AttackRecord | null
}>()

const { t } = useI18n()
const characterSheetRef = toRef(() => characterSheet)
const spellSlots = inject<Ref<SlotsByType> | undefined>('spellSlots', undefined)
const sheet = useCharacterSheet(characterSheetRef)
const { payTogether } = useClassResources(characterSheetRef, spellSlots)
const { spends, dieOf, dcOf, pay } = useAttackSpends({ ...sheet, payTogether })
const { roll, rollsEnabled } = useDiceRoller()

const result = ref<Result>()
const paid = ref<number[]>([])
const adds = ref<PaidAdd[]>([])
const choice = ref(0)

watch(() => attack?.serial, () => {
  result.value = undefined
  paid.value = []
  adds.value = []
  choice.value = 0
})

const isMelee = computed(() => isMeleeAttack(weapon))
const isRolled = computed(() => rollsEnabled.value && !!attack?.roll)
const hit = computed(() => (result.value ? result.value === 'hit' : null))
const asksResult = computed(() => hasHitSpends(spends.value, isMelee.value))

const offers = computed(() => offerAttackSpends(spends.value, { isMelee: isMelee.value, hit: hit.value, paid: paid.value }))
const rollOffers = computed(() => offers.value.filter(offer => offer.trigger.on === 'attack_roll'))
const hitOffers = computed(() => offers.value.filter(offer => offer.trigger.on === 'hit'))
const choiceOffers = computed(() => hitOffers.value.filter(offer => isOnePerAttack(offer.resource)))
const rowOffers = computed(() => hitOffers.value.filter(offer => !isOnePerAttack(offer.resource)))

const resultOptions = computed(() => (['hit', 'miss'] as const).map(value => ({ value, label: t(`sheet.play.spends.${value}`) })))
const choiceOptions = computed(() => [
  { value: 0, label: t('sheet.play.spends.none') },
  ...choiceOffers.value.map(offer => ({ value: offer.featureId, label: offer.name })),
])
const chosen = computed(() => choiceOffers.value.find(offer => offer.featureId === choice.value && !offer.blockedBy))
// Once one is paid, or another of the same reserve was paid on the roll, the attack has its maneuver.
const choiceBlock = computed(() => {
  const blocks = choiceOffers.value.map(offer => offer.blockedBy)
  if (blocks.includes('paid') || blocks.includes('one_per_attack')) return 'used'
  return blocks.every(block => block === 'cannot_pay') ? 'cannot_pay' : null
})

const addLabel = (spend: AttackSpend): string => {
  const amount = spend.trigger.adds?.amount
  if (amount === 'die') return `+1d${dieOf(spend.resource) ?? '?'}`
  return amount ? formatModifier(amount) : ''
}

const costLabel = (spend: AttackSpend): string => t(`sheet.resources.amounts.${spend.resource}`, spend.amount)

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const saveText = (spend: AttackSpend): string => {
  const { save, effect } = spend.trigger
  if (!effect) return ''
  if (!save) return `${capitalize(effect)}.`
  const dc = dcOf(spend.resource)
  const ability = t(`ability_scores.${save}`)
  return dc === null ? t('sheet.play.spends.save_without_dc', { ability, effect }) : t('sheet.play.spends.save', { ability, dc, effect })
}

const effectText = (spend: AttackSpend): string => [
  spend.trigger.adds?.to === 'damage' ? t('sheet.play.spends.to_damage', { bonus: addLabel(spend) }) : '',
  saveText(spend),
].filter(Boolean).join(' ')

const getAttackBonus = () => (weapon.throwing && weapon.thrown ? weapon.thrown : weapon).attackBonus

const attackLine = computed(() => {
  const added = adds.value.filter(add => add.to === 'attack')
  const parts = added.map((add) => {
    const name = spends.value.find(spend => spend.featureId === add.featureId)?.name ?? ''
    return add.amount === null ? t('sheet.play.spends.your_die', { name, sides: add.sides }) : `${name} ${formatModifier(add.amount)}`
  })
  const bonus = added.reduce((sum, add) => sum + (add.amount ?? 0), 0)
  const rolled = isRolled.value ? attack?.roll : null
  if (rolled) {
    return {
      total: String(rolled.total + bonus),
      detail: [t('sheet.play.spends.d20', { n: rolled.natural }), t('sheet.play.spends.attack', { bonus: formatModifier(rolled.modifier) }), ...parts].join(' · '),
    }
  }
  return {
    total: formatModifier(getAttackBonus() + bonus),
    detail: [t('sheet.play.spends.your_d20'), t('sheet.play.spends.attack', { bonus: formatModifier(getAttackBonus()) }), ...parts].join(' · '),
  }
})

const damageLines = computed(() => adds.value.filter(add => add.to === 'damage').map((add) => {
  const spend = spends.value.find(s => s.featureId === add.featureId)
  if (!spend) return ''
  const done = add.amount === null
    ? t('sheet.play.spends.table_damage', { name: spend.name, cost: costLabel(spend), sides: add.sides })
    : t('sheet.play.spends.rolled_damage', { name: spend.name, die: `1d${add.sides}`, value: add.amount })
  return [done, saveText(spend)].filter(Boolean).join(' ')
}).filter(Boolean))

const rollAdd = (spend: AttackSpend, sides: number, to: 'attack' | 'damage'): number | null => {
  if (!isRolled.value) return null
  return roll(t('weapon_attack.roll.extra', { name: spend.name, weapon: weapon.name }), 0, sides, 1, to === 'damage' ? { damage: {} } : {})
}

const handlePay = async (offer: AttackSpendOffer) => {
  if (offer.blockedBy || !await pay(offer)) return
  paid.value = [...paid.value, offer.featureId]
  const add = offer.trigger.adds
  if (!add) return
  const sides = add.amount === 'die' ? dieOf(offer.resource) : null
  const amount = add.amount === 'die' ? (sides ? rollAdd(offer, sides, add.to) : null) : add.amount
  adds.value = [...adds.value, { featureId: offer.featureId, to: add.to, amount, sides }]
}
</script>

<style scoped>
.spends,
.spends__text {
  display: flex;
  flex-direction: column;
}

.spends { gap: 8px; }

.spends__text {
  flex: 1;
  min-width: 0;
  gap: 2px;
}

.spends__row,
.spends__result {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  font-size: 12.5px;
  background: var(--color-ds-panel-raised);
}

.spends__text small,
.spends__note,
.spends__label {
  font-size: 11.5px;
  color: var(--color-ds-mute);
}

.spends__note { line-height: 1.45; }

.spends__cost {
  font-weight: 700;
  color: var(--color-ds-gold);
}

.spends__total {
  font-size: 20px;
  color: var(--color-ds-gold);
}

.spends__out {
  padding: 7px 10px;
  font-size: 12.5px;
  line-height: 1.5;
  border-left: 2px solid var(--color-ds-gold);
  background: var(--color-ds-panel-raised);
}
</style>
