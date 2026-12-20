import type { AttackSpend } from '~~/shared/rules/attackSpends'
import { saveDcOf, type ResourceKey } from '~~/shared/rules/classResources'
import type { useClassResources } from './useClassResources'
import { getFeaturePayment } from './usePlayCards'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>
type AttackSpendsDeps = Pick<CharacterSheetApi, 'allCharacterFeatures' | 'resourceGroups' | 'classTraits' | 'proficiencyBonus' | 'abilityModifiers'>
  & Pick<ReturnType<typeof useClassResources>, 'payTogether'>

// The attack the drawer follows: `roll` is null when the player rolls on the table.
export interface AttackRecord {
  serial: number
  roll: { natural: number, modifier: number, total: number } | null
}

export const useAttackSpends = ({ allCharacterFeatures, resourceGroups, classTraits, proficiencyBonus, abilityModifiers, payTogether }: AttackSpendsDeps) => {
  const payments = computed(() => new Map(allCharacterFeatures.value.flatMap((feature) => {
    const payment = feature.meta?.trigger ? getFeaturePayment(feature, resourceGroups.value) : null
    return payment ? [[feature.id, { feature, payment }] as const] : []
  })))

  const spends = computed<AttackSpend[]>(() => [...payments.value.values()].map(({ feature, payment }) => ({
    featureId: feature.id,
    name: feature.name,
    trigger: feature.meta!.trigger!,
    resource: payment.resource,
    amount: payment.amount,
    remaining: payment.remaining,
  })))

  const dieOf = (resource: ResourceKey): number | null => classTraits.value.resourceDie[resource] ?? null

  const dcOf = (resource: ResourceKey): number | null =>
    saveDcOf(resourceGroups.value.find(({ key }) => key === resource)?.saveDcAbility, proficiencyBonus.value, abilityModifiers.value)

  const pay = async (spend: AttackSpend): Promise<boolean> => {
    const payment = payments.value.get(spend.featureId)?.payment
    if (!payment) return false
    const groups = payment.resources.flatMap(resource => resourceGroups.value.find(({ key }) => key === resource) ?? [])
    return payTogether(groups, payment.amount)
  }

  return { spends, dieOf, dcOf, pay }
}
