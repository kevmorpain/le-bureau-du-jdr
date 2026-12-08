import type { SlotsByType } from './useCharacterSpellcasting'
import { resourceFeaturesOf, restRecovery } from '~~/shared/rules/classResources'
import { diceBounds } from '~~/shared/rules/dice'
import { hitDiceTotals, recoverHitDice, remainingHitDice } from '~~/shared/rules/hitDice'
import { getSpellUsed } from '~~/shared/rules/spellGrants'
import { REST_RECHARGE_MAP, type RestType } from '~~/shared/utils/rest'

export interface RechargeDie { inventoryId: number, dice: string, min: number, max: number, spent: number }

export type RestRecapRow
  = | { key: string, label: string, kind: 'counter', after: number, max: number, regained: number, possible: number, note?: string, recharge?: RechargeDie }
    | { key: string, label: string, kind: 'text', text: string }

// What a rest gives back, read with the same rules the server applies (`characterRest`), before anything is applied.
export const useRestRecap = (characterSheet: Ref<CharacterSheet>, spellSlots: Ref<SlotsByType>) => {
  const { t } = useI18n()
  const { resolvedFeatures, resourceGroups, inventory, exhaustionLevel, characterSpells } = useCharacterSheet(characterSheet)

  // `after` counts what is available once rested, regained included, as DsCounter reads it.
  const counter = (key: string, label: string, after: number, max: number, regained: number, possible = 0, note?: string, recharge?: RechargeDie): RestRecapRow =>
    ({ key, label, kind: 'counter', after, max, regained, possible, note, recharge })
  const text = (key: string, label: string, value: string): RestRecapRow => ({ key, label, kind: 'text', text: value })

  const slotRows = (rest: RestType) => {
    const types = rest === 'short' ? (['pact_magic'] as const) : rest === 'long' ? (['pact_magic', 'spellcasting'] as const) : []
    return types.flatMap(slotType => Object.entries(spellSlots.value[slotType] ?? {}).flatMap(([level, slot]) => {
      // A long rest drops the slots created with sorcery points, as `useRest` does.
      const max = rest === 'long' ? slot.max - (slot.created ?? 0) : slot.max
      const regained = max - slot.current
      if (max <= 0 || regained <= 0) return []
      const label = t(slotType === 'pact_magic' ? 'sheet.play.slot.pact' : 'sheet.play.slot.level', { level })
      return [counter(`slot-${slotType}-${level}`, label, max, max, regained)]
    }))
  }

  const featureRows = (rest: RestType) => {
    const recovery = restRecovery(resourceFeaturesOf(characterSheet.value.features ?? []), characterSheet.value.classes ?? [], rest)
    const regainedOf = (id: number, spent: number) =>
      recovery.reset.includes(id) ? spent : Math.min(spent, recovery.regain.find(r => r.featureId === id)?.amount ?? 0)

    const grouped = new Set(resourceGroups.value.flatMap(group => group.featureIds))
    const groups = resourceGroups.value
      .filter(group => group.max !== null && !group.unlimited)
      .map(group => ({ key: `group-${group.key}`, name: group.name, max: group.max!, spent: Math.min(group.spent, group.max!), regained: Math.min(group.max!, regainedOf(group.primaryId, group.spent)) }))
    const singles = resolvedFeatures.value
      .filter(feature => !grouped.has(feature.id) && feature.maxUses !== null && !feature.unlimited)
      .map(feature => ({ key: `feature-${feature.id}`, name: feature.name, max: feature.maxUses!, spent: Math.min(feature.currentUses, feature.maxUses!), regained: regainedOf(feature.id, Math.min(feature.currentUses, feature.maxUses!)) }))

    return [...groups, ...singles]
      .filter(row => row.regained > 0)
      .map(row => counter(row.key, row.name, row.max - row.spent + row.regained, row.max, row.regained))
  }

  const grantedSpellRows = () => (characterSpells.value ?? []).flatMap(({ spellId, spell, grants }) => (grants ?? []).flatMap(({ featureId, name, uses }) => {
    if (uses?.kind !== 'spell') return []
    const used = Math.min(uses.max, getSpellUsed(characterSheet.value.spellUses, featureId, spellId))
    return used > 0
      ? [counter(`granted-${featureId}-${spellId}`, t('sheet.rest.recap.granted_spell', { spell: spell.name, name }), uses.max, uses.max, used)]
      : []
  }))

  const itemRows = (rest: RestType) => (inventory.value ?? [])
    .filter(entry => entry.item?.rechargeType && REST_RECHARGE_MAP[rest].includes(entry.item.rechargeType) && entry.currentUses > 0 && entry.item.maxUses)
    .map((entry) => {
      const max = entry.item!.maxUses!
      const remaining = Math.max(0, max - entry.currentUses)
      const dice = entry.item!.rechargeDice
      const bounds = dice ? diceBounds(dice) : null
      if (!dice) return counter(`item-${entry.id}`, entry.item!.name, max, max, entry.currentUses)
      const recharge = bounds ? { inventoryId: entry.id, dice, ...bounds, spent: entry.currentUses } : undefined
      return counter(`item-${entry.id}`, entry.item!.name, remaining, max, 0, entry.currentUses, t('sheet.rest.recap.rolled_on_rest', { dice }), recharge)
    })

  const hitDiceRows = () => {
    const totals = hitDiceTotals((characterSheet.value.classes ?? []).map(cls => ({ level: cls.level, hitDice: cls.class?.hitDice })))
    const before = remainingHitDice(characterSheet.value.currentHitDie, totals)
    const after = recoverHitDice(before, totals)
    return totals.flatMap(({ die, count }) => {
      const now = before.find(d => d.die === die)?.count ?? count
      const regained = (after.find(d => d.die === die)?.count ?? now) - now
      return regained > 0 ? [counter(`hit-dice-${die}`, t('sheet.rest.recap.hit_dice', { die }), now + regained, count, regained)] : []
    })
  }

  const endingRows = (rest: RestType) => rest === 'dawn'
    ? []
    : resolvedFeatures.value.filter(feature => feature.active).map(feature => text(`ending-${feature.id}`, feature.name, t('sheet.rest.recap.ends')))

  const longRows = (fedAndWatered: boolean) => [
    ...(characterSheet.value.deathSaveSuccesses || characterSheet.value.deathSaveFailures
      ? [text('death-saves', t('sheet.rest.recap.death_saves'), t('sheet.rest.recap.reset'))]
      : []),
    ...(exhaustionLevel.value > 0
      ? [text('exhaustion', t('sheet.rest.recap.exhaustion'), fedAndWatered
          ? t('sheet.rest.recap.exhaustion_down', { from: exhaustionLevel.value, to: exhaustionLevel.value - 1 })
          : t('sheet.rest.recap.exhaustion_kept'))]
      : []),
  ]

  const recapFor = (rest: RestType, { fedAndWatered = true } = {}): RestRecapRow[] => [
    ...(rest === 'long' ? hitDiceRows() : []),
    ...slotRows(rest),
    ...(rest === 'long' ? grantedSpellRows() : []),
    ...featureRows(rest),
    ...itemRows(rest),
    ...(rest === 'long' ? longRows(fedAndWatered) : []),
    ...endingRows(rest),
  ]

  return { recapFor }
}
