import type { Effect } from '~~/server/db/schema/effects'
import { hasHeavyWeaponDisadvantage } from '~~/shared/rules/creatureSize'
import { archeryAttackBonus, defenseAcBonus, duelingDamageBonus, twoWeaponOffhandUsesAbilityMod } from '~~/shared/rules/fightingStyleEffects'
import { bestUnarmoredDefense, getMinimumArmorClass } from '~~/shared/rules/armorClass'
import { armorClassBonusParts, sumBonusParts, weaponBonusParts, type BonusPart, type EffectSource } from '~~/shared/rules/effectBonuses'
import { activeItemEffectSources, isItemActive } from '~~/shared/rules/characterEffects'
import { damageDiceAppliesToWeapon, itemWeaponDamageDice } from '~~/shared/rules/classResources'
import type { ClassTraits } from '~~/shared/rules/classResources'
import { canAttune } from '~~/shared/rules/attunement'
import { pactWeaponBonus, type PactWeaponBonus } from '~~/shared/rules/pactWeapon'
import type { RollSource } from '~~/shared/rules/rolls'
import { rangeRollSources, type RangeChoice } from '~~/shared/rules/weaponRange'
import { UNARMED_ENTRY_ID, UNARMED_STRIKE, isMonkWeapon, martialArtsApplies, withMartialArtsDie } from '~~/shared/rules/martialArts'
import { AMMUNITION_LABELS, ammunitionAvailable, stackToSpend, type AmmunitionStack, type AmmunitionType } from '~~/shared/rules/ammunition'
import { withProficiencyOverrides, type ProficiencyOverrideRow } from '~~/shared/rules/proficiencyOverrides'
import { useWeaponRange } from './useWeaponRange'
import { useSheetResource } from './useSheetResource'
import type {
  WeaponProperties,
  ArmorProperties,
  EquipmentProperties,
  ToolProperties,
} from '~~/server/db/schema/items'
import type { Rarity } from '~~/shared/rules/itemRarity'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface InventoryItem {
  id: number
  name: string
  itemType: 'weapon' | 'armor' | 'equipment' | 'tool'
  properties: WeaponProperties | ArmorProperties | { category: string } | ToolProperties
  description: string | null
  // Effets baked-in de l'item (item_effects), fixes : pour un autre effet, créer un item custom.
  effects: Effect[]
  maxUses: number | null
  rechargeType: 'short_rest' | 'long_rest' | 'dawn' | null
  rechargeDice: string | null
  isCustom: boolean
  packId?: number | null
  contentKey?: string | null
  rarity: Rarity | null
  requiresAttunement: boolean
  attunementNote: string | null
  weightG: number | null
  costCp: number | null
  lotSize: number
}

export interface InventoryEntry {
  id: number
  characterSheetId: number
  itemId: number
  quantity: number
  equipped: boolean
  magicBonus: number
  currentUses: number
  notes: string | null
  usingTwoHanded: boolean
  attuned: boolean
  isPactWeapon: boolean
  storeFeatureId?: number | null
  item: InventoryItem | null
}

// Lancer une arme de corps à corps (propriété lancer) : une attaque à distance, à part de l'attaque de mêlée.
export interface ThrownStats {
  attackBonus: number
  damageDice: string
  damageBonus: number
  attackRollSources: RollSource[]
  attackParts: BonusPart[]
  damageParts: BonusPart[]
}

export interface WeaponStats {
  entryId: number
  name: string
  attackBonus: number
  damageDice: string
  damageBonus: number
  damageBonusOffhand: number // dégâts main secondaire (pas de mod sauf si négatif)
  damageType: string
  properties: string[]
  versatileDamage?: string
  isVersatile: boolean
  isLight: boolean
  usingTwoHanded: boolean
  warnings: string[]
  isRanged: boolean
  // Mêlée menée avec la Force (Rage, Attaque téméraire).
  usesStrength: boolean
  // Désavantages propres à l'arme, ajoutés à ceux de la fiche au jet d'attaque.
  attackRollSources: RollSource[]
  rangeText: string | null
  // Distance de la cible choisie par le joueur ; null pour une arme qui ne frappe pas à distance.
  rangeChoice: RangeChoice | null
  thrown: ThrownStats | null
  // Le joueur a basculé cette arme en mode Lancer : le mode Mêlée reste celui par défaut.
  throwing: boolean
  magicBonus: number
  isProficient: boolean
  // Part de `damageBonus` due à la Rage (arme de corps à corps maniée avec la Force).
  rageBonus: number
  // What the attack and damage bonuses start from, before the effects below.
  ability: 'str' | 'dex'
  abilityModifier: number
  proficiencyBonus: number
  archeryBonus: number
  duelingBonus: number
  // Part de `attackBonus` / `damageBonus` due aux effets (capacités, objets, effets temporaires), source par source.
  attackParts: BonusPart[]
  damageParts: BonusPart[]
  // Dés ajoutés à l'attaque (Attaque sournoise, Châtiment divin amélioré) : jetés à part.
  extraDamageDice: ClassTraits['weaponDamageDice']
  // Dégâts fixes d'un autre type ajoutés à ceux de l'arme (Buveuse de vie) : à lire, rien à jeter.
  extraDamageFixed: PactWeaponBonus['extraDamage']
  // Attaques de l'action Attaquer menées avec cette arme (Lame assoiffée : deux avec l'arme de pacte).
  attacksPerAction: number
  // Munition tirée à chaque attaque ; null sans propriété munitions, si le type n'est pas renseigné (arme sur mesure) ou si la fiche ne décompte pas les munitions.
  ammunition: { type: AmmunitionType, label: string, available: number } | null
  hasMartialArts: boolean
}

interface WeaponEntry {
  entryId: number
  name: string
  properties: WeaponProperties
  isProficient: boolean
  magicBonus: number
  usingTwoHanded: boolean
  isPactWeapon: boolean
  itemDamageDice: ClassTraits['weaponDamageDice']
}

export interface ArmorClassBreakdown {
  total: number
  detail: string
  armorName?: string
  hasShield: boolean
}

// ─── Composable ──────────────────────────────────────────────────────────────

export const useCharacterInventory = (
  characterSheet?: Ref<CharacterSheet>,
  deps?: {
    allEffects: ComputedRef<Effect[]>
    abilityModifiers: ComputedRef<Record<string, number>>
    proficiencyBonus: ComputedRef<number>
    spellcastingAbility: ComputedRef<string | null>
    temporaryEffectSources?: ComputedRef<EffectSource[]>
    classTraits?: ComputedRef<ClassTraits>
    proficiencyOverrides?: ComputedRef<ProficiencyOverrideRow[]>
    ammunitionTracked?: ComputedRef<boolean>
  },
) => {
  const { t } = useNuxtApp().$i18n
  const characterId = computed(() => characterSheet?.value?.id)
  const weaponRange = useWeaponRange(characterSheet?.value?.id)
  const { offlineMutate } = useOfflineMutation(() => characterId.value ?? 0)
  const { refreshPendingCount } = useOfflineSync()

  // ─── Data fetching ────────────────────────────────────────────────────────

  const { data: inventoryData, refresh: refreshInventory } = useSheetResource<InventoryEntry[]>(characterId, 'inventory', () => [])

  const inventory = computed<InventoryEntry[]>(() => inventoryData.value)
  const proficiencyOverrides = computed(() => deps?.proficiencyOverrides?.value ?? [])

  // ─── Equipped items ───────────────────────────────────────────────────────

  const equippedWeapons = computed(() =>
    inventory.value.filter(e => e.equipped && e.item?.itemType === 'weapon'),
  )

  const equippedBodyArmor = computed(() =>
    inventory.value.find((e) => {
      if (!e.equipped || e.item?.itemType !== 'armor') return false
      const props = e.item.properties as ArmorProperties
      return props.armor_type !== 'shield'
    }) ?? null,
  )

  const equippedShield = computed(() =>
    inventory.value.find((e) => {
      if (!e.equipped || e.item?.itemType !== 'armor') return false
      const props = e.item.properties as ArmorProperties
      return props.armor_type === 'shield'
    }) ?? null,
  )

  // ─── Magic item effects → merged into allEffects upstream ─────────────────

  const activeItemSources = computed<EffectSource[]>(() => activeItemEffectSources(inventory.value))

  // ─── Proficiencies ────────────────────────────────────────────────────────

  const weaponProficiencies = computed<string[]>(() => {
    const fromEffects = (deps?.allEffects.value ?? [])
      .filter(e => e.type === 'weapon_proficiency')
      .map(e => e.value as string)
    return withProficiencyOverrides(fromEffects, proficiencyOverrides.value, 'weapon')
  })

  const armorProficiencies = computed<string[]>(() => {
    const fromEffects = (deps?.allEffects.value ?? [])
      .filter(e => e.type === 'proficiency')
      .map(e => e.value as string)
      .filter(v => ['light', 'medium', 'heavy', 'shield', 'all_armor'].some(a => v.includes(a) || v === a))
    return withProficiencyOverrides(fromEffects, proficiencyOverrides.value, 'armor')
  })

  const isWeaponProficient = (item: InventoryItem): boolean => {
    const props = item.properties as WeaponProperties
    const cat = props.weapon_category
    return weaponProficiencies.value.some(p =>
      p === cat
      || (p === 'simple_weapons' && cat.startsWith('simple'))
      || (p === 'martial_weapons' && cat.startsWith('martial'))
      || p.toLowerCase() === item.name.toLowerCase(),
    )
  }

  const isArmorProficient = (item: InventoryItem): boolean => {
    const props = item.properties as ArmorProperties
    const type = props.armor_type
    return armorProficiencies.value.some(p =>
      p === type || p === 'all_armor',
    )
  }

  // ─── Style de combat (F2 tranche 3) ───────────────────────────────────────
  // Grande arme (relance de dés) et Protection (réaction) ne sont pas des bonus statiques.
  const fightingStyleKinds = computed<Set<string>>(() => {
    const kinds = new Set<string>()
    for (const e of deps?.allEffects.value ?? []) {
      if (e.type === 'fighting_style_modifier') kinds.add((e.value as { kind: string }).kind)
    }
    return kinds
  })

  // ─── Armor class ──────────────────────────────────────────────────────────

  const bonusSources = computed<EffectSource[]>(() => [
    { label: 'Capacités', effects: deps?.allEffects.value ?? [] },
    ...activeItemSources.value,
    ...(deps?.temporaryEffectSources?.value ?? []),
  ])
  const acBonusParts = computed(() => armorClassBonusParts(bonusSources.value))

  const wornAC = computed<ArmorClassBreakdown>(() => {
    const dexMod = deps?.abilityModifiers.value.dex ?? 0
    const shieldBonus = equippedShield.value ? 2 + (equippedShield.value.magicBonus ?? 0) : 0
    const effectsBonus = sumBonusParts(acBonusParts.value)
    const effectsDetail = acBonusParts.value.map(p => ` + ${p.label} ${formatModifier(p.amount)}`).join('')

    if (!equippedBodyArmor.value) {
      const modifiers = deps?.abilityModifiers.value ?? {}
      const unarmored = bestUnarmoredDefense(deps?.allEffects.value ?? [], modifiers, !!equippedShield.value)
      const abilitiesDetail = unarmored.abilities.map(a => ` + ${a.toUpperCase()} ${formatModifier(modifiers[a] ?? 0)}`).join('')
      return {
        total: unarmored.total + shieldBonus + effectsBonus,
        detail: `${unarmored.base}${abilitiesDetail}${shieldBonus ? ` + bouclier +${shieldBonus}` : ''}${effectsDetail}`,
        hasShield: !!equippedShield.value,
      }
    }

    const armor = equippedBodyArmor.value
    const props = armor.item!.properties as ArmorProperties
    const magicAC = armor.magicBonus ?? 0
    let acFromArmor = props.base_ac + magicAC

    let dexContrib = 0
    let dexDetail = ''

    if (props.dex_limit === null) {
      dexContrib = dexMod
      dexDetail = dexMod >= 0 ? ` + DEX +${dexMod}` : ` + DEX ${dexMod}`
    } else if (props.dex_limit > 0) {
      dexContrib = Math.min(dexMod, props.dex_limit)
      dexDetail = ` + DEX ${dexContrib >= 0 ? '+' : ''}${dexContrib} (max +${props.dex_limit})`
    }

    acFromArmor += dexContrib

    const defenseBonus = defenseAcBonus(fightingStyleKinds.value, true)

    const total = acFromArmor + shieldBonus + defenseBonus + effectsBonus
    const shieldDetail = shieldBonus ? ` + bouclier +${shieldBonus}` : ''
    const magicDetail = magicAC > 0 ? ` +${magicAC}` : ''
    const defenseDetail = defenseBonus ? ' + Défense +1' : ''

    return {
      total,
      detail: `${armor.item!.name} ${props.base_ac}${magicDetail}${dexDetail}${shieldDetail}${defenseDetail}${effectsDetail}`,
      armorName: armor.item!.name,
      hasShield: !!equippedShield.value,
    }
  })

  const computedAC = computed<ArmorClassBreakdown>(() => {
    const minimum = getMinimumArmorClass(bonusSources.value.flatMap(source => source.effects))
    return wornAC.value.total >= minimum
      ? wornAC.value
      : { ...wornAC.value, total: minimum, detail: `${wornAC.value.detail} (minimum ${minimum})` }
  })

  // ─── Armor penalties ──────────────────────────────────────────────────────

  const equippedArmorProficiencyWarning = computed<string | null>(() => {
    const armor = equippedBodyArmor.value
    if (!armor || !armor.item) return null
    if (isArmorProficient(armor.item)) return null

    const type = (armor.item.properties as ArmorProperties).armor_type
    const typeLabel = { light: 'légère', medium: 'intermédiaire', heavy: 'lourde', shield: 'bouclier' }[type] ?? type
    return `Armure ${typeLabel} non maîtrisée`
  })

  const armorNonProficiencyDisadvantage = computed<string | null>(() => {
    if (!equippedArmorProficiencyWarning.value) return null
    return 'Armure non maîtrisée : désavantage aux jets d\'attaque et de Force/Dextérité'
  })

  const armorSpellcastingWarning = computed<string | null>(() => {
    if (!equippedArmorProficiencyWarning.value) return null
    if (!deps?.spellcastingAbility.value) return null
    return 'Armure non maîtrisée : impossible de lancer des sorts'
  })

  const armorStealthDisadvantage = computed<boolean>(() => {
    const armor = equippedBodyArmor.value
    if (!armor?.item) return false
    return (armor.item.properties as ArmorProperties).stealth_disadvantage === true
  })

  // ─── Weapon combat stats ──────────────────────────────────────────────────

  const speciesSize = computed(() => characterSheet?.value?.species?.size ?? null)

  const pactWeapon = computed(() => pactWeaponBonus(deps?.allEffects.value ?? [], deps?.abilityModifiers.value.cha ?? 0))

  const ammunitionStacks = computed<AmmunitionStack[]>(() =>
    inventory.value.flatMap((entry) => {
      const type = entry.item?.itemType === 'equipment' ? (entry.item.properties as EquipmentProperties).ammunition_type : undefined
      return type ? [{ entryId: entry.id, quantity: entry.quantity, ammunitionType: type }] : []
    }),
  )

  const martialArtsDie = computed(() => {
    const die = deps?.classTraits?.value.martialArtsDie ?? null
    return martialArtsApplies(die, { body: !!equippedBodyArmor.value, shield: !!equippedShield.value }) ? die : null
  })

  const toWeaponStats = (entry: WeaponEntry): WeaponStats => {
    const props = entry.properties
    const martialDie = martialArtsDie.value !== null && (entry.entryId === UNARMED_ENTRY_ID || isMonkWeapon(entry.name, props)) ? martialArtsDie.value : null
    const propList = props.weapon_properties
    const isFinesse = propList.includes('finesse')
    const isLight = propList.includes('light')
    const isHeavy = propList.includes('heavy')
    const isTwoHanded = propList.includes('two_handed')
    const isLoading = propList.includes('loading')
    const isVersatile = propList.includes('versatile')
    const isThrown = propList.includes('thrown')
    const isRanged = props.weapon_category.endsWith('ranged')
    const strMod = deps?.abilityModifiers.value.str ?? 0
    const dexMod = deps?.abilityModifiers.value.dex ?? 0
    const profBonus = deps?.proficiencyBonus.value ?? 2
    const proficient = entry.isProficient
    const usesFinesse = isFinesse || martialDie !== null

    const abilityMod = usesFinesse
      ? Math.max(strMod, dexMod)
      : isRanged ? dexMod : strMod

    const styles = fightingStyleKinds.value
    const archeryBonus = archeryAttackBonus(styles, isRanged)
    const duelingBonus = duelingDamageBonus(styles, {
      isMelee: !isRanged && entry.entryId !== UNARMED_ENTRY_ID,
      isTwoHanded,
      usingTwoHanded: entry.usingTwoHanded,
      equippedWeaponCount: equippedWeapons.value.length,
    })

    const attackParts = weaponBonusParts(bonusSources.value, 'attack', { isRanged })
    const damageParts = [
      ...(props.damage_dice || martialDie !== null ? [] : [{ label: entry.name, amount: 1 }]),
      ...weaponBonusParts(bonusSources.value, 'damage', { isRanged }),
    ]
    const effectAttackBonus = sumBonusParts(attackParts)
    const effectDamageBonus = sumBonusParts(damageParts)

    const attackBonus = abilityMod + (proficient ? profBonus : 0) + entry.magicBonus + archeryBonus + effectAttackBonus
    // Rage : le bonus vaut pour une attaque de corps à corps avec une arme utilisant la Force.
    const usesStrength = !isRanged && strMod >= (usesFinesse ? dexMod : strMod)
    const rageBonus = usesStrength ? deps?.classTraits?.value.meleeStrengthDamageBonus ?? 0 : 0
    const damageBonus = abilityMod + entry.magicBonus + duelingBonus + rageBonus + effectDamageBonus
    // Dégâts main secondaire : normalement sans modificateur (sauf négatif, règle PHB) ; le
    // style Combat à deux armes ajoute le modificateur de caractéristique.
    const offhandMod = twoWeaponOffhandUsesAbilityMod(styles) ? abilityMod : (abilityMod < 0 ? abilityMod : 0)
    const damageBonusOffhand = offhandMod + entry.magicBonus + rageBonus + effectDamageBonus

    const weaponDice = isVersatile && entry.usingTwoHanded
      ? props.versatile_damage ?? props.damage_dice
      : props.damage_dice
    const damageDice = martialDie === null ? weaponDice : withMartialArtsDie(weaponDice, martialDie)

    const warnings: string[] = []
    const attackRollSources: RollSource[] = []
    // Codes de taille EN BASE (T/S/M/L/H/G) — les littéraux FR « P »/« TP » ne matchaient jamais.
    if (isHeavy && hasHeavyWeaponDisadvantage(speciesSize.value)) {
      warnings.push('Désavantage : arme lourde + Petite taille')
      attackRollSources.push({ label: 'Arme lourde + Petite taille', mode: 'disadvantage' })
    }
    if (isTwoHanded && equippedShield.value) {
      warnings.push('Impossible d\'utiliser cette arme avec un bouclier équipé')
    }
    if (isLoading) {
      warnings.push('Une attaque par action quel que soit le nombre d\'attaques disponibles')
    }
    const ammunitionType = propList.includes('ammunition') && (deps?.ammunitionTracked?.value ?? true) ? props.ammunition_type ?? null : null
    const ammunition = ammunitionType
      ? { type: ammunitionType, label: AMMUNITION_LABELS[ammunitionType], available: ammunitionAvailable(ammunitionStacks.value, ammunitionType) }
      : null
    if (ammunition?.available === 0) {
      warnings.push(`Plus de ${ammunition.label} : impossible de tirer`)
    }

    let rangeText: string | null = null
    if (props.range && (isRanged || isThrown)) {
      rangeText = `${props.range.normal} m / ${props.range.long} m`
    }

    // Une arme de corps à corps à lancer garde son attaque de mêlée ; le lancer est une attaque à distance à part,
    // menée avec la même caractéristique mais sans les bonus propres au corps à corps (Rage, Duel, Archerie).
    const canThrow = isThrown && !isRanged
    const rangeChoice = isRanged || canThrow ? weaponRange.choiceOf(entry.entryId) : null
    const rangeSources = rangeChoice ? rangeRollSources(rangeChoice) : []
    const throwAttackParts = canThrow ? weaponBonusParts(bonusSources.value, 'attack', { isRanged: true }) : []
    const throwDamageParts = canThrow ? weaponBonusParts(bonusSources.value, 'damage', { isRanged: true }) : []
    const thrown: ThrownStats | null = canThrow
      ? {
          attackBonus: abilityMod + (proficient ? profBonus : 0) + entry.magicBonus + sumBonusParts(throwAttackParts),
          damageDice: martialDie === null ? props.damage_dice : withMartialArtsDie(props.damage_dice, martialDie),
          damageBonus: abilityMod + entry.magicBonus + sumBonusParts(throwDamageParts),
          attackRollSources: [...attackRollSources, ...rangeSources],
          attackParts: throwAttackParts,
          damageParts: throwDamageParts,
        }
      : null

    return {
      entryId: entry.entryId,
      name: entry.name,
      attackBonus,
      damageDice,
      damageBonus,
      damageBonusOffhand,
      damageType: props.damage_type,
      properties: propList,
      versatileDamage: props.versatile_damage,
      isVersatile,
      isLight,
      usingTwoHanded: entry.usingTwoHanded,
      warnings,
      isRanged,
      usesStrength,
      attackRollSources: isRanged ? [...attackRollSources, ...rangeSources] : attackRollSources,
      rangeText,
      rangeChoice,
      thrown,
      throwing: thrown !== null && weaponRange.isThrowing(entry.entryId),
      magicBonus: entry.magicBonus,
      isProficient: proficient,
      rageBonus,
      ability: usesFinesse ? (dexMod > strMod ? 'dex' : 'str') : isRanged ? 'dex' : 'str',
      abilityModifier: abilityMod,
      proficiencyBonus: proficient ? profBonus : 0,
      archeryBonus,
      duelingBonus,
      attackParts,
      damageParts,
      extraDamageDice: [
        ...(deps?.classTraits?.value.weaponDamageDice ?? [])
          .filter(d => damageDiceAppliesToWeapon(d.weapons, { isRanged, isFinesse })),
        ...entry.itemDamageDice,
      ],
      extraDamageFixed: entry.isPactWeapon ? pactWeapon.value.extraDamage : [],
      attacksPerAction: Math.max(deps?.classTraits?.value.attacksPerAction ?? 1, entry.isPactWeapon ? pactWeapon.value.attacksPerAction : 1),
      ammunition,
      hasMartialArts: martialDie !== null,
    }
  }

  const equippedWeaponStats = computed<WeaponStats[]>(() =>
    equippedWeapons.value
      .filter(entry => entry.item)
      .map(entry => toWeaponStats({
        entryId: entry.id,
        name: entry.item!.name,
        properties: entry.item!.properties as WeaponProperties,
        isProficient: isWeaponProficient(entry.item!),
        magicBonus: entry.magicBonus ?? 0,
        usingTwoHanded: entry.usingTwoHanded ?? false,
        isPactWeapon: entry.isPactWeapon,
        itemDamageDice: isItemActive(entry) ? itemWeaponDamageDice(entry.item!.effects ?? []) : [],
      })),
  )

  const unarmedStrikeStats = computed<WeaponStats>(() => toWeaponStats({
    entryId: UNARMED_ENTRY_ID,
    name: t('weapon_attack.unarmed'),
    properties: UNARMED_STRIKE,
    isProficient: true,
    magicBonus: 0,
    usingTwoHanded: false,
    isPactWeapon: false,
    itemDamageDice: [],
  }))

  const attackStats = computed(() => [...equippedWeaponStats.value, unarmedStrikeStats.value])

  // ─── Mutations ────────────────────────────────────────────────────────────

  // Mutations optimistes routées via la file hors-ligne ; la réconciliation post-synchro récupère
  // l'état serveur canonique.

  const addItem = async (itemId: number, options: {
    quantity?: number
    equipped?: boolean
    magicBonus?: number
    notes?: string
    item?: InventoryItem
    isPrivate?: boolean
  } = {}) => {
    if (!characterId.value) return
    const { item: optimisticItem, quantity = 1, equipped = false, magicBonus = 0, notes, isPrivate = false } = options

    // Insertion optimiste avec id temporaire négatif (pas de collision avec les ids serveur).
    const tempId = -Date.now()
    inventoryData.value = [...inventoryData.value, {
      id: tempId,
      characterSheetId: characterId.value,
      itemId,
      quantity,
      equipped,
      magicBonus,
      currentUses: 0,
      notes: notes ?? null,
      usingTwoHanded: false,
      attuned: false,
      isPactWeapon: false,
      item: optimisticItem ?? null,
    }]

    await offlineMutate({
      endpoint: `/api/character_sheets/${characterId.value}/inventory`,
      method: 'POST',
      body: { itemId, quantity, equipped, magicBonus, ...(notes !== undefined ? { notes } : {}) },
      // dedupeKey unique par ajout : permet d'annuler l'ajout si l'objet est retiré avant synchro.
      dedupeKey: `inv-new:${tempId}`,
      label: 'Objet ajouté',
      requiresConnection: isPrivate,
      onServerResponse: (res) => {
        inventoryData.value = inventoryData.value.map(e => e.id === tempId ? (res as InventoryEntry) : e)
      },
    }).catch((error: unknown) => {
      inventoryData.value = inventoryData.value.filter(entry => entry.id !== tempId)
      throw error
    })
  }

  const removeItem = async (entryId: number) => {
    if (!characterId.value) return
    inventoryData.value = inventoryData.value.filter(e => e.id !== entryId)

    // Objet ajouté hors-ligne puis retiré avant toute synchro : on annule l'ajout en file
    // (sinon il réapparaîtrait à la reconnexion).
    if (entryId < 0) {
      writeQueue(characterId.value, readQueue(characterId.value).filter(o => o.dedupeKey !== `inv-new:${entryId}`))
      refreshPendingCount()
      return
    }

    await offlineMutate({
      endpoint: `/api/character_sheets/${characterId.value}/inventory/${entryId}`,
      method: 'DELETE',
      dedupeKey: `inv:${entryId}`,
      label: 'Objet retiré',
    })
  }

  const updateEntry = async (entryId: number, updates: {
    quantity?: number
    equipped?: boolean
    magicBonus?: number
    currentUses?: number
    notes?: string
    usingTwoHanded?: boolean
    attuned?: boolean
  }) => {
    if (!characterId.value) return
    inventoryData.value = inventoryData.value.map(e =>
      e.id === entryId ? { ...e, ...updates } : e,
    )

    // Entrée pas encore synchronisée (id temporaire) : la modif part avec le POST au refresh.
    if (entryId < 0) return

    await offlineMutate({
      endpoint: `/api/character_sheets/${characterId.value}/inventory/${entryId}`,
      method: 'PUT',
      body: updates,
      // La ligne est keyée par id : la dernière action (update/delete) sur l'entrée gagne.
      dedupeKey: `inv:${entryId}`,
      label: 'Inventaire',
    })
  }

  const toggleEquipped = (entryId: number) => {
    const entry = inventory.value.find(e => e.id === entryId)
    if (!entry) return
    return updateEntry(entryId, { equipped: !entry.equipped })
  }

  const attunedCount = computed(() => inventory.value.filter(e => e.attuned).length)

  // La limite se garde ici et dans l'interface, pas sur le serveur : un refus au rejeu resterait en tête de la file
  // hors-ligne et bloquerait tout ce qui la suit.
  const toggleAttuned = (entryId: number) => {
    const entry = inventory.value.find(e => e.id === entryId)
    if (!entry) return
    if (!entry.attuned && !canAttune(attunedCount.value)) return
    return updateEntry(entryId, { attuned: !entry.attuned })
  }

  const setUsingTwoHanded = async (entryId: number, value: boolean) => {
    await updateEntry(entryId, { usingTwoHanded: value })
  }

  const spendAmmunition = (weaponEntryId: number): boolean => {
    const ammunition = equippedWeaponStats.value.find(w => w.entryId === weaponEntryId)?.ammunition
    if (!ammunition) return true
    const stack = stackToSpend(ammunitionStacks.value, ammunition.type)
    if (!stack) return false
    updateEntry(stack.entryId, { quantity: stack.quantity - 1 })
    return true
  }

  return {
    inventory,
    equippedWeapons,
    equippedBodyArmor,
    equippedShield,
    activeItemSources,
    weaponProficiencies,
    armorProficiencies,
    isArmorProficient,
    computedAC,
    equippedArmorProficiencyWarning,
    armorNonProficiencyDisadvantage,
    armorSpellcastingWarning,
    armorStealthDisadvantage,
    equippedWeaponStats,
    attackStats,
    addItem,
    removeItem,
    updateEntry,
    toggleEquipped,
    toggleAttuned,
    attunedCount,
    setUsingTwoHanded,
    spendAmmunition,
    setRangeChoice: weaponRange.setChoice,
    setThrowing: weaponRange.setThrowing,
    refreshInventory,
  }
}
