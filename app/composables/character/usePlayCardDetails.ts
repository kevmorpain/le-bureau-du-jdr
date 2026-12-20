import type { WeaponProperties } from '~~/server/db/schema/items'
import type { ActionCost } from '~~/shared/rules/actionCost'
import { reduceDice } from '~~/shared/rules/spellPoints'
import { resolveAttackCount, resolveDamageDie, resolveHealDie, type CastLevels } from '~~/shared/rules/spellScaling'
import { weaponCategoryLabels, weaponPropertyLabels } from '~~/shared/utils/item'
import { isWaitingForAttack, needsToAct, type PlayCard, type PlayTurn } from '~/utils/playCards'
import { UNARMED_ENTRY_ID } from '~~/shared/rules/martialArts'
import { hasSpellComponent } from '~/utils/spellComponents'
import type { WeaponStats } from './useCharacterInventory'
import type { CharacterSpellWithSpell, SlotType } from './useCharacterSpells'
import type { SlotsByType } from './useCharacterSpellcasting'
import type { PlayCardSource } from './usePlayCards'
import type { useFeatureFacts } from './useFeatureFacts'
import type { GrantCastOption, useGrantedCasting } from './useGrantedCasting'
import type { PointPayment, usePointCasting } from './usePointCasting'
import type { useSpellCasting } from './useSpellCasting'

type CharacterSheetApi = ReturnType<typeof useCharacterSheet>
type PlayCardDetailsDeps = Pick<CharacterSheetApi, 'statsForSpell' | 'statsForGrant' | 'characterLevel' | 'classTraits'> & {
  getFeatureFacts?: ReturnType<typeof useFeatureFacts>['getFacts']
  spellSlots: Ref<SlotsByType>
  pointCasting: Pick<ReturnType<typeof usePointCasting>, 'usesPoints' | 'getOptions'>
  grantedCasting: Pick<ReturnType<typeof useGrantedCasting>, 'getGrantOptions'>
  spellCasting: Pick<ReturnType<typeof useSpellCasting>,
    | 'isAttackSpell' | 'isArcanumSpell' | 'isRitualOnly' | 'canPayCast' | 'canRitual' | 'getCastLevel' | 'isEldritchBlast' | 'eldritchBlastMods' | 'getDamageModifier'>
}

type TaggedCost = Exclude<ActionCost, 'other'>

export type PlayFactIcon = 'range' | 'area' | 'attack' | 'save' | 'damage' | 'concentration' | 'ritual' | 'recharge' | 'note'

export interface PlayFact {
  icon: PlayFactIcon
  text: string
  damageType?: string
}

export interface PlayTile {
  label: string
  value: string
  cost?: TaggedCost
  suffix?: string
  damageType?: string
}

export interface PlaySlotOption {
  key: string
  // A grant has its own ability, uses and, for some invocations, slot.
  payment: { kind: 'slot', slotType: SlotType } | { kind: 'grant', option: GrantCastOption } | PointPayment
  level: number
  reducesDice: boolean
  label: string
  detail: string | null
  damageType: string | undefined
  // null: cast at will, or paid with points, which have their own reserve.
  uses: { max: number, current: number } | null
  isAvailable: boolean
  effect: string
}

export type PlayActionKey = `use-upgrade-${number}` | 'cast-slot' | 'cast-cantrip' | 'cast-arcanum' | 'cast-ritual' | 'spell-damage' | 'attack' | 'bonus-attack' | 'damage' | 'offhand-damage' | 'use' | 'open-reserve' | 'activate' | 'end'

// Rolled after the fact, or undoing something: never blocked by a condition.
const FREE_ACTIONS: readonly PlayActionKey[] = ['spell-damage', 'damage', 'end']

export interface PlayContext {
  blockedBy: string | null
  isInCombat: boolean
  turn: PlayTurn | null
}

export interface PlayAction {
  key: PlayActionKey
  label: string
  detail?: string
  variant: 'primary' | 'secondary'
  isDisabled: boolean
}

export interface PlayDetail {
  typeLabel: string
  badges: string[]
  subtitle: string
  tiles: PlayTile[]
  components: { verbal: boolean, somatic: boolean, material: boolean, materialText: string | null } | null
  breakdown: string | null
  properties: string[]
  description: string | null
  usesLabel: string | null
  slotOptions: PlaySlotOption[]
  rollTableId: number | null
}

export const isMeleeAttack = (weapon: Pick<WeaponStats, 'isRanged' | 'throwing'>): boolean => !weapon.isRanged && !weapon.throwing

export const usePlayCardDetails = ({ statsForSpell, statsForGrant, characterLevel, classTraits, getFeatureFacts, spellSlots, pointCasting, grantedCasting, spellCasting }: PlayCardDetailsDeps) => {
  const { t } = useI18n()
  const { previewAt } = useSpellEffectPreview()

  const getCostTag = (card: PlayCard): TaggedCost | undefined =>
    card.cost === 'other' ? undefined : card.cost

  const getSpellRange = (characterSpell: CharacterSpellWithSpell): string => {
    const { spell } = characterSpell
    if (spellCasting.isEldritchBlast(characterSpell) && spellCasting.eldritchBlastMods.value.rangeExtended) return t('sheet.play.eldritch_blast.range')
    return formatSpellRange(spell)
  }

  const getEldritchBlastNotes = (characterSpell: CharacterSpellWithSpell): string[] =>
    spellCasting.isEldritchBlast(characterSpell) && spellCasting.eldritchBlastMods.value.repelling ? [t('sheet.play.eldritch_blast.repelling')] : []

  const formatBonus = (bonus: number): string => (bonus ? ` ${formatModifier(bonus).replace(/^([+-])/, '$1 ')}` : '')

  const getSpellEffects = (characterSpell: CharacterSpellWithSpell, levels: CastLevels): PlayFact[] => {
    const { spell } = characterSpell
    const facts: PlayFact[] = []
    // The seeded dice of a multi-attack spell are the total of its attacks, and the modifier applies to each of them.
    const attackCount = resolveAttackCount(spell.multiAttack, levels)?.count ?? 1
    for (const damage of spell.damages ?? []) {
      const die = resolveDamageDie(damage, levels)
      if (die) facts.push({ icon: 'damage', text: `${die}${formatBonus(spellCasting.getDamageModifier(characterSpell, damage) * attackCount)} ${t(`damage_types.${damage.damage_type}`, 1)}`, damageType: damage.damage_type })
    }
    const healDie = spell.heal ? resolveHealDie(spell.heal, levels) : undefined
    const healBonus = spell.heal?.isSpellcastingModifierAdded ? statsForSpell(characterSpell)?.modifier ?? 0 : 0
    if (spell.heal && healDie) facts.push({ icon: 'damage', text: `${healDie}${formatBonus(healBonus)} ${t(`heal_types.${spell.heal.heal_type}`, 2)}`, damageType: 'heal' })
    return facts
  }

  // A spell that only a feature casts is never below the level of that feature.
  const getShownLevel = (characterSpell: CharacterSpellWithSpell): number => {
    const level = spellCasting.getCastLevel(characterSpell)
    const grantLevels = (characterSpell.grants ?? []).flatMap(({ castLevel }) => castLevel ?? [])
    return characterSpell.isGrantOnly && grantLevels.length ? Math.max(level, Math.min(...grantLevels)) : level
  }

  const getSpellCheck = (characterSpell: CharacterSpellWithSpell): PlayFact | null => {
    const stats = statsForSpell(characterSpell)
    const { spell } = characterSpell
    if (spell.attackType && stats) return { icon: 'attack', text: formatModifier(stats.attackBonus) }
    if (spell.dc) {
      const ability = t(`sheet.rail.abilities.${spell.dc.ability}`)
      return { icon: 'save', text: stats ? t('sheet.play.save_dc', { ability, dc: stats.dc }) : ability }
    }
    return null
  }

  const getWeaponAttack = (weapon: WeaponStats) => (weapon.throwing && weapon.thrown ? weapon.thrown : weapon)

  const getWeaponDamage = (weapon: WeaponStats): string => {
    const { damageDice, damageBonus } = getWeaponAttack(weapon)
    return `${damageDice ? `${damageDice}${formatBonus(damageBonus)}` : damageBonus} ${t(`damage_types.${weapon.damageType}`, 1)}`
  }

  const getWeaponBreakdown = (weapon: WeaponStats): string => {
    const { attackParts, damageParts } = getWeaponAttack(weapon)
    const isThrown = weapon.throwing && !!weapon.thrown
    const format = (parts: { label: string, amount: number }[]) =>
      parts.filter(({ amount }) => amount).map(({ label, amount }) => `${label} ${formatModifier(amount)}`).join(', ') || '0'
    const base = [{ label: t(`ability_scores.${weapon.ability}`), amount: weapon.abilityModifier }]
    const magic = [{ label: t('sheet.play.weapon.magic'), amount: weapon.magicBonus }]
    return t('sheet.play.weapon.breakdown', {
      attack: format([
        ...base,
        { label: t('sheet.play.weapon.proficiency'), amount: weapon.proficiencyBonus },
        ...magic,
        { label: t('sheet.play.weapon.archery'), amount: isThrown ? 0 : weapon.archeryBonus },
        ...attackParts,
      ]),
      damage: format([
        ...base,
        ...magic,
        { label: t('sheet.play.weapon.dueling'), amount: isThrown ? 0 : weapon.duelingBonus },
        { label: t('sheet.play.weapon.rage'), amount: isThrown ? 0 : weapon.rageBonus },
        ...damageParts,
      ]),
    })
  }

  const getWeaponSmites = (weapon: WeaponStats) => (isMeleeAttack(weapon) ? classTraits.value.slotDamage : [])

  const getRechargeLabel = (card: PlayCard): string | null =>
    card.rechargeType ? t(`sheet.play.recharge.${card.rechargeType}`) : null

  const getPaymentLabel = ({ resource, amount }: Pick<NonNullable<PlayCard['payment']>, 'resource' | 'amount'>): string => t(`sheet.resources.amounts.${resource}`, amount)

  const getCardFacts = (card: PlayCard, source: PlayCardSource): PlayFact[] => {
    switch (source.kind) {
      case 'spell': {
        const { spell } = source.characterSpell
        const levels = { characterLevel: characterLevel.value, slotLevel: getShownLevel(source.characterSpell) }
        const check = getSpellCheck(source.characterSpell)
        return [
          { icon: 'range', text: getSpellRange(source.characterSpell) },
          ...(spell.areaOfEffect ? [{ icon: 'area' as const, text: areaLabel(spell.areaOfEffect) }] : []),
          ...(check ? [check] : []),
          ...(spell.concentration ? [{ icon: 'concentration' as const, text: t('sheet.play.concentration') }] : []),
          ...getSpellEffects(source.characterSpell, levels),
          ...getEldritchBlastNotes(source.characterSpell).map(text => ({ icon: 'note' as const, text })),
        ]
      }
      case 'weapon':
        return [
          ...(source.weapon.rangeText ? [{ icon: 'range' as const, text: source.weapon.rangeText }] : []),
          { icon: 'attack', text: formatModifier(getWeaponAttack(source.weapon).attackBonus) },
          { icon: 'damage', text: getWeaponDamage(source.weapon), damageType: source.weapon.damageType },
          ...(source.weapon.attacksPerAction > 1 ? [{ icon: 'note' as const, text: t('sheet.play.weapon.attacks', source.weapon.attacksPerAction) }] : []),
          ...source.weapon.extraDamageDice.map(dice => ({ icon: 'note' as const, text: `+ ${dice.count}d${dice.sides} ${dice.name}` })),
          ...getWeaponSmites(source.weapon).map(smite => ({ icon: 'note' as const, text: smite.name, damageType: smite.damageType })),
        ]
      default: {
        if (card.payment) {
          const note = card.waitsForAttack ? t('sheet.play.after_attack') : card.summary
          return [{ icon: 'note', text: getPaymentLabel(card.payment) }, ...(note ? [{ icon: 'note' as const, text: note }] : [])]
        }
        if (card.points) return [{ icon: 'note', text: t('ds.count_of', { value: card.points.remaining, max: card.points.max }) }]
        const recharge = getRechargeLabel(card)
        return recharge && !card.uses ? [{ icon: 'recharge', text: recharge }] : []
      }
    }
  }

  const getSlotLabel = (slotType: SlotType, level: number): string =>
    t(slotType === 'pact_magic' ? 'sheet.play.slot.pact' : 'sheet.play.slot.level', { level })

  const getSlotOptions = (characterSpell: CharacterSpellWithSpell): PlaySlotOption[] => {
    const { spell } = characterSpell
    if (spell.level === 0 || spellCasting.isArcanumSpell(characterSpell) || spellCasting.isRitualOnly(characterSpell)) return []
    const getDc = (stats: ReturnType<typeof statsForSpell>) =>
      (stats ? t('sheet.play.slot_dc', { dc: stats.dc, ability: t(`sheet.rail.abilities.${stats.ability}`) }) : null)
    const detail = getDc(statsForSpell(characterSpell))
    const damageType = spell.damages?.[0]?.damage_type ?? (spell.heal ? 'heal' : undefined)
    const granted = grantedCasting.getGrantOptions(characterSpell).map((option): PlaySlotOption => {
      const { key, grant, level, uses, spendsPactSlot, isAvailable } = option
      return {
        key,
        payment: { kind: 'grant', option },
        level,
        reducesDice: false,
        label: t(spendsPactSlot ? 'sheet.play.slot.granted_pact' : 'sheet.play.slot.free', { name: grant.name, level }),
        detail: grant.abilities.length ? getDc(statsForGrant(grant)) : detail,
        damageType,
        uses: uses && { max: uses.max, current: uses.remaining },
        isAvailable,
        effect: previewAt(spell, level),
      }
    })
    if (!spellCasting.canPayCast(characterSpell)) return granted
    if (pointCasting.usesPoints(characterSpell)) {
      const paid = pointCasting.getOptions(characterSpell).map(({ key, level, payment, isAvailable, reducesDice }) => {
        const effect = previewAt(spell, level)
        return {
          key,
          payment,
          level,
          reducesDice,
          label: payment.kind === 'points'
            ? t('sheet.play.slot.points', { level, points: t('sheet.resources.amounts.spell_points', payment.cost) })
            : t('sheet.play.slot.free', { name: payment.name, level }),
          detail,
          damageType,
          uses: payment.kind === 'free' ? { max: payment.max, current: payment.remaining } : null,
          isAvailable,
          effect: reducesDice ? reduceDice(effect) : effect,
        }
      })
      return [...paid, ...granted]
    }
    return [...granted, ...(['pact_magic', 'spellcasting'] as const).flatMap(slotType =>
      Object.entries(spellSlots.value[slotType])
        .map(([level, slot]) => ({ level: Number(level), slot }))
        .filter(({ level, slot }) => level >= spell.level && slot.max > 0)
        .map(({ level, slot }) => ({
          key: `${slotType}-${level}`,
          payment: { kind: 'slot' as const, slotType },
          level,
          reducesDice: false,
          label: getSlotLabel(slotType, level),
          detail,
          damageType,
          uses: { max: slot.max, current: slot.current },
          isAvailable: slot.current > 0,
          effect: previewAt(spell, level),
        })))]
  }

  const getCardUsesLabel = (card: PlayCard): string | null => {
    if (!card.uses) return null
    if (card.resource === 'arcanum') return t('sheet.play.arcanum_recharge')
    return getRechargeLabel(card) ?? (card.resource ? t(`sheet.play.resources.${card.resource}`) : null)
  }

  const getUsesLabel = (card: PlayCard): string | null => {
    if (!card.uses) return null
    const count = t('ds.count_of', { value: card.uses.remaining, max: card.uses.max })
    const recharge = getRechargeLabel(card)
    return recharge ? t('sheet.play.uses_with_recharge', { count, recharge }) : count
  }

  const getSpellDetail = (card: PlayCard, characterSpell: CharacterSpellWithSpell): PlayDetail => {
    const { spell } = characterSpell
    const levels = { characterLevel: characterLevel.value, slotLevel: getShownLevel(characterSpell) }
    const check = getSpellCheck(characterSpell)
    const school = (spell as { school?: { name: string } | null }).school?.name
    return {
      typeLabel: t('sheet.play.kinds.spell'),
      badges: [spell.level === 0 ? t('sheet.play.cantrip') : t('sheet.play.spell_level', { level: spell.level })],
      subtitle: school ? t(`schools.${school}`) : '',
      tiles: [
        { label: t('sheet.play.tiles.casting_time'), value: spell.castingTime, cost: getCostTag(card) },
        { label: t('sheet.play.tiles.range'), value: getSpellRange(characterSpell) },
        ...(spell.areaOfEffect ? [{ label: t('sheet.play.tiles.area'), value: areaLabel(spell.areaOfEffect) }] : []),
        { label: t('sheet.play.tiles.duration'), value: spell.duration },
        ...(spell.concentration ? [{ label: t('sheet.play.concentration'), value: t('sheet.play.yes') }] : []),
        ...(check?.icon === 'attack' ? [{ label: t('sheet.play.tiles.attack'), value: check.text }] : []),
        ...(check?.icon === 'save' ? [{ label: t('sheet.play.tiles.save'), value: check.text }] : []),
        ...getSpellEffects(characterSpell, levels).map(effect => ({
          label: effect.damageType === 'heal' ? t('sheet.play.tiles.healing') : t('sheet.play.tiles.damage'),
          value: effect.text,
          damageType: effect.damageType,
        })),
      ],
      components: {
        verbal: hasSpellComponent(spell.components, 'verbal'),
        somatic: hasSpellComponent(spell.components, 'somatic'),
        material: hasSpellComponent(spell.components, 'material'),
        materialText: spell.material ?? null,
      },
      breakdown: null,
      properties: getEldritchBlastNotes(characterSpell),
      description: spell.description ?? null,
      usesLabel: getUsesLabel(card),
      slotOptions: getSlotOptions(characterSpell),
      rollTableId: spell.rollTableId ?? null,
    }
  }

  const getDetail = (card: PlayCard, source: PlayCardSource): PlayDetail => {
    const base = { badges: [], components: null, breakdown: null, properties: [], usesLabel: getUsesLabel(card), slotOptions: [], rollTableId: null }
    switch (source.kind) {
      case 'spell':
        return getSpellDetail(card, source.characterSpell)
      case 'weapon': {
        const properties = source.entry?.item?.properties as WeaponProperties | undefined
        return {
          ...base,
          typeLabel: t('sheet.play.kinds.weapon'),
          subtitle: properties ? weaponCategoryLabels[properties.weapon_category] ?? '' : '',
          tiles: [
            { label: t('sheet.play.tiles.attack'), value: formatModifier(getWeaponAttack(source.weapon).attackBonus), cost: 'action' },
            { label: t('sheet.play.tiles.damage'), value: getWeaponDamage(source.weapon), damageType: source.weapon.damageType },
            ...(source.weapon.rangeText ? [{ label: t('sheet.play.tiles.range'), value: source.weapon.rangeText }] : []),
            ...(source.weapon.attacksPerAction > 1 ? [{ label: t('sheet.play.tiles.attacks'), value: t('sheet.play.weapon.per_action', { n: source.weapon.attacksPerAction }) }] : []),
          ],
          breakdown: getWeaponBreakdown(source.weapon),
          properties: source.weapon.properties.map(property => weaponPropertyLabels[property] ?? property),
          description: source.entry?.item?.description ?? null,
        }
      }
      case 'feature':
        return {
          ...base,
          typeLabel: t('sheet.play.kinds.feature'),
          subtitle: source.feature.origin.label,
          tiles: [
            { label: t('sheet.play.tiles.cost'), value: card.cost === 'other' ? t('sheet.play.no_cost') : t(`sheet.play.costs.${card.cost}`), cost: getCostTag(card) },
            ...(card.payment ? [{ label: card.payment.name, value: getPaymentLabel(card.payment) }] : []),
            ...(card.points ? [{ label: t('sheet.play.tiles.points'), value: t('ds.count_of', { value: card.points.remaining, max: card.points.max }) }] : []),
            ...(card.rechargeType ? [{ label: t('sheet.play.tiles.recharge'), value: getRechargeLabel(card)! }] : []),
          ],
          properties: (getFeatureFacts?.(source.feature) ?? []).map(({ label, value }) => t('sheet.play.feature_fact', { label, value })),
          description: source.feature.description ?? null,
          rollTableId: source.feature.rollTableId ?? null,
        }
      case 'item':
        return {
          ...base,
          typeLabel: t('sheet.play.kinds.item'),
          subtitle: '',
          tiles: card.rechargeType ? [{ label: t('sheet.play.tiles.recharge'), value: getRechargeLabel(card)! }] : [],
          description: source.entry.item?.description ?? null,
        }
    }
  }

  const getUseDetail = (card: PlayCard): string | undefined => {
    if (card.payment) return getPaymentLabel(card.payment)
    return card.resource ? t(`sheet.play.actions.spend.${card.resource}`) : undefined
  }

  const getAllActions = (card: PlayCard, source: PlayCardSource, slot: PlaySlotOption | null, isInCombat: boolean): PlayAction[] => {
    switch (source.kind) {
      case 'spell': {
        const characterSpell = source.characterSpell
        const actions: PlayAction[] = []
        if (card.spellLevel === 0) {
          actions.push({ key: 'cast-cantrip', label: t('sheet.play.actions.cast'), detail: t('sheet.play.actions.no_slot'), variant: 'primary', isDisabled: false })
        } else if (spellCasting.isRitualOnly(characterSpell)) {
          return [{ key: 'cast-ritual', label: t('sheet.play.actions.cast_ritual'), detail: t('sheet.play.actions.no_slot'), variant: 'primary', isDisabled: false }]
        } else if (card.resource === 'arcanum') {
          actions.push({ key: 'cast-arcanum', label: t('sheet.play.actions.cast'), detail: t('sheet.play.actions.arcanum'), variant: 'primary', isDisabled: !card.isAvailable })
        } else {
          actions.push({
            key: 'cast-slot',
            label: t('sheet.play.actions.cast'),
            detail: slot?.label,
            variant: 'primary',
            isDisabled: !slot?.isAvailable,
          })
        }
        if (spellCasting.canRitual(characterSpell)) {
          actions.push({ key: 'cast-ritual', label: t('sheet.play.actions.cast_ritual'), detail: t('sheet.play.actions.no_slot'), variant: 'secondary', isDisabled: false })
        }
        if (spellCasting.isAttackSpell(characterSpell) && characterSpell.spell.damages?.length) {
          actions.push({ key: 'spell-damage', label: t('sheet.play.actions.damage'), variant: 'secondary', isDisabled: false })
        }
        return actions
      }
      case 'weapon':
        return [
          { key: 'attack', label: t('sheet.play.actions.attack'), detail: formatModifier(getWeaponAttack(source.weapon).attackBonus), variant: 'primary', isDisabled: !card.isAvailable },
          ...(getWeaponAttack(source.weapon).damageDice ? [{ key: 'damage' as const, label: t('sheet.play.actions.damage'), variant: 'secondary' as const, isDisabled: false }] : []),
          ...(source.weapon.hasMartialArts && source.weapon.entryId === UNARMED_ENTRY_ID ? [{ key: 'bonus-attack' as const, label: t('sheet.play.actions.bonus_attack'), detail: formatModifier(source.weapon.attackBonus), variant: 'secondary' as const, isDisabled: false }] : []),
          ...(source.weapon.isLight && !source.weapon.throwing ? [{ key: 'offhand-damage' as const, label: t('sheet.play.actions.offhand_damage'), detail: `${source.weapon.damageDice}${formatBonus(source.weapon.damageBonusOffhand)}`, variant: 'secondary' as const, isDisabled: false }] : []),
        ]
      case 'feature':
        if (source.feature.meta?.whileActive) {
          const isActive = 'active' in source.feature && source.feature.active
          return [isActive
            ? { key: 'end', label: t('sheet.play.actions.end'), variant: 'secondary', isDisabled: false }
            : { key: 'activate', label: t('sheet.play.actions.activate'), detail: card.uses ? t('sheet.play.actions.spend.uses') : undefined, variant: 'primary', isDisabled: !card.isAvailable }]
        }
        if (card.points) return [{ key: 'open-reserve', label: t('sheet.play.actions.open_reserve'), variant: 'primary', isDisabled: false }]
        // Nothing to spend: using it only ticks the action of the turn.
        return card.uses || card.payment || (isInCombat && card.cost !== 'other')
          ? [
              { key: 'use', label: t('sheet.play.actions.use'), detail: getUseDetail(card), variant: 'primary', isDisabled: !card.isAvailable },
              ...(card.payment?.upgrades ?? []).map(({ label, amount }, index): PlayAction => {
                const total = card.payment!.amount + amount
                return {
                  key: `use-upgrade-${index}`,
                  label,
                  detail: getPaymentLabel({ resource: card.payment!.resource, amount: total }),
                  variant: 'secondary',
                  isDisabled: !card.isAvailable || (card.payment!.remaining ?? Infinity) < total,
                }
              }),
            ]
          : []
      default:
        return card.uses
          ? [{ key: 'use', label: t('sheet.play.actions.use'), detail: t(`sheet.play.actions.spend.${card.resource}`), variant: 'primary', isDisabled: !card.isAvailable }]
          : []
    }
  }

  const getActions = (card: PlayCard, source: PlayCardSource, slot: PlaySlotOption | null, { blockedBy, isInCombat, turn }: PlayContext): PlayAction[] =>
    getAllActions(card, source, slot, isInCombat).map((action) => {
      if (blockedBy && needsToAct(card) && !FREE_ACTIONS.includes(action.key)) return { ...action, detail: blockedBy, isDisabled: true }
      if (isWaitingForAttack(card, turn)) return { ...action, detail: t('sheet.play.after_attack'), isDisabled: true }
      if (action.key === 'bonus-attack' && turn) {
        if (turn.spentCosts.includes('bonus')) return { ...action, isDisabled: true }
        if (!turn.hasTakenAttackAction) return { ...action, detail: t('sheet.play.after_attack'), isDisabled: true }
      }
      return action
    })

  return { getWeaponSmites, getCardFacts, getCardUsesLabel, getDetail, getActions }
}
