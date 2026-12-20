import { describe, it, expect, vi, afterEach } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import { enableAutoUnmount } from '@vue/test-utils'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import SheetWeaponOptions from '../../app/components/sheet/SheetWeaponOptions.vue'
import { idlePending, rollEngineKey, type RollEngine } from '../../app/composables/character/useCharacterRolls'
import type { WeaponStats } from '../../app/composables/character/useCharacterInventory'
import { useSlotDamage } from '../../app/composables/character/useSlotDamage'
import { useWeaponAttacks } from '../../app/composables/character/useWeaponAttacks'
import { useCharacterSheet } from '../../app/composables/useCharacterSheet'
import { barbareFeatures } from '../../server/db/seeds/data/barbare'
import { guerrierFeatures } from '../../server/db/seeds/data/guerrier'
import { itemsData } from '../../server/db/seeds/data/items'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { paladinFeatures } from '../../server/db/seeds/data/paladin'
import { roublardFeatures } from '../../server/db/seeds/data/roublard'
import { warlockInvocationFeatures } from '../../server/db/seeds/data/warlock_invocations'
import { slotDamageDiceCount } from '../../shared/rules/classResources'
import { abilityScores, classSheet, featureRow, named } from '../fixtures/classSheet'
import { inventoryEntry } from './fixtures/mountSheet'

// Every roll says what it is (attack, weapon die, thrown…): the sheet applies advantage, rerolls and criticals from it.

const CLASS_ID = 6

enableAutoUnmount(afterEach)

// `useFetch` caches by URL: one sheet, so one set of endpoints, per mount.
let sheetSeq = 9860

const seeded = (name: string, state: { pactWeapon?: boolean } = {}) => {
  const item = itemsData.find(candidate => candidate.name === name)!
  return (sheetId: number, id: number) =>
    inventoryEntry(sheetId, id, name, item.itemType as 'weapon' | 'armor', item.properties as unknown as Record<string, unknown>, [], state)
}

const slotsOf = (levels: Record<number, number>) => ref({
  spellcasting: Object.fromEntries(Object.entries(levels).map(([level, count]) => [level, { max: count, current: count }])),
  pact_magic: {},
})

const build = async (
  className: string,
  level: number,
  features: ReturnType<typeof featureRow>[],
  items: ReturnType<typeof seeded>[],
  over: Record<string, unknown> = {},
  slots = slotsOf({}),
) => {
  const id = ++sheetSeq
  const inventory = items.map((item, index) => item(id, index + 1))
  registerEndpoint(`/api/character_sheets/${id}/inventory`, () => inventory)
  for (const part of ['backgrounds', 'spells']) registerEndpoint(`/api/character_sheets/${id}/${part}`, () => [])
  registerEndpoint(`/api/character_sheets/${id}/inventory/1`, { method: 'PUT', handler: () => ({}) })
  const roll = vi.fn()
  let sheet!: ReturnType<typeof useCharacterSheet>
  let attacks!: ReturnType<typeof useWeaponAttacks>
  const characterSheet = ref(classSheet(id, className, CLASS_ID, level, features, over))
  await mountSuspended(defineComponent({
    setup() {
      sheet = useCharacterSheet(characterSheet)
      attacks = useWeaponAttacks({ attackStats: sheet.attackStats, spendAmmunition: sheet.spendAmmunition, roll })
      return () => h('div')
    },
  }))
  await vi.waitFor(() => expect(sheet.inventory.value).toHaveLength(items.length))
  const weapon = (name = items.length ? inventory[0]!.item.name : '') => sheet.equippedWeaponStats.value.find(stats => stats.name === name)!
  return { sheet, attacks, roll, weapon, slots }
}

const engineOf = (attackMode: ReturnType<typeof idlePending>['attackMode']): RollEngine => ({
  characterId: undefined,
  policy: () => ({ sources: [], rerollOn: null, minimum: null, critFrom: 20, autoFail: [] }),
  situations: computed(() => []),
  criticalExtraDice: computed(() => 0),
  pending: ref({ ...idlePending(), attackMode }),
  rollsEnabled: computed(() => true),
})

const mountOptions = (weapon: WeaponStats, { attackMode = null, ...props }: { attackMode?: ReturnType<typeof idlePending>['attackMode'] } & Record<string, unknown> = {}) =>
  mountSuspended(SheetWeaponOptions, {
    props: { weapon, smites: [], slots: [], isInCombat: false, ...props },
    global: { provide: { [rollEngineKey as symbol]: engineOf(attackMode) } },
  })

describe('attaques par action', () => {
  it.each([{ level: 11, attacks: 3 }, { level: 4, attacks: 1 }])('Guerrier niveau $level : $attacks', async ({ level, attacks }) => {
    const { sheet } = await build('Guerrier', level, [featureRow(named(guerrierFeatures, 'Attaque supplémentaire'), CLASS_ID)], [seeded('Épée longue')])
    expect(sheet.classTraits.value.attacksPerAction).toBe(attacks)
  })
})

describe('arme de pacte', () => {
  const warlock = (cha: number, pactWeapon: boolean) => build(
    'Occultiste',
    12,
    ['Lame assoiffée', 'Buveuse de vie'].map(name => featureRow(named(warlockInvocationFeatures, name), CLASS_ID)),
    [seeded('Épée longue', { pactWeapon })],
    { baseAbilityScores: abilityScores({ cha }) },
  )

  it('Lame assoiffée donne deux attaques avec cette arme, pas à la classe', async () => {
    const { sheet, weapon } = await warlock(16, true)
    expect(weapon().attacksPerAction).toBe(2)
    expect(sheet.classTraits.value.attacksPerAction).toBe(1)
  })

  it.each([{ cha: 16, amount: 3 }, { cha: 8, amount: 1 }])('Buveuse de vie ajoute le Charisme, 1 au minimum (Charisme $cha)', async ({ cha, amount }) => {
    const { weapon } = await warlock(cha, true)
    const options = await mountOptions(weapon())
    expect(options.text()).toContain('Buveuse de vie')
    expect(options.text()).toContain(`+${amount} nécrotique`)
  })

  it('ni l\'une ni l\'autre ne vaut pour une autre arme', async () => {
    const { weapon } = await warlock(16, false)
    expect(weapon()).toMatchObject({ attacksPerAction: 1, extraDamageFixed: [] })
  })
})

describe('jets d\'une arme', () => {
  const strong = { baseAbilityScores: abilityScores({ str: 16 }) }

  it('attaque et dégâts de mêlée', async () => {
    const { attacks, roll, weapon } = await build('Guerrier', 5, [], [seeded('Épée longue')], strong)
    attacks.rollAttack(weapon().entryId)
    expect(roll).toHaveBeenLastCalledWith('Attaque — Épée longue', 3, 20, 1, { d20: { type: 'attack', weapon: true, strengthMelee: true, extra: [] } })
    attacks.rollDamage(weapon().entryId)
    expect(roll).toHaveBeenLastCalledWith('Dégâts — Épée longue', 3, 8, 1, { damage: { weaponDie: { melee: true } } })
  })

  it('les dégâts à distance ne portent pas le dé d\'une arme de mêlée', async () => {
    const { attacks, roll, weapon } = await build('Guerrier', 5, [], [seeded('Arc court')])
    attacks.rollDamage(weapon().entryId)
    expect(roll).toHaveBeenLastCalledWith('Dégâts — Arc court', expect.any(Number), 6, 1, { damage: { weaponDie: { melee: false } } })
  })

  it('arme lourde en Petite taille : le désavantage accompagne le jet et se lit dans le tiroir', async () => {
    const { attacks, roll, weapon } = await build('Guerrier', 5, [], [seeded('Hache à deux mains')], { species: { name: 'Halfelin', size: 'S', speed: 7.5, speciesFeatures: [] } })
    attacks.rollAttack(weapon().entryId)
    expect(roll.mock.lastCall![4].d20.extra).toEqual([{ label: 'Arme lourde + Petite taille', mode: 'disadvantage' }])
    expect((await mountOptions(weapon())).text()).toContain('Désavantage au jet : Arme lourde + Petite taille')
  })

  it('une arme lancée est une attaque à distance ; la longue portée ne pèse que sur le lancer', async () => {
    const { sheet, attacks, roll, weapon } = await build('Guerrier', 4, [], [seeded('Hachette')], strong)
    sheet.setThrowing(weapon().entryId, true)
    sheet.setRangeChoice(weapon().entryId, { long: true })
    attacks.rollAttack(weapon().entryId)
    expect(roll).toHaveBeenLastCalledWith('Lancer — Hachette', 3, 20, 1, { d20: { type: 'attack', weapon: true, extra: [{ label: 'Longue portée', mode: 'disadvantage' }] } })
    attacks.rollDamage(weapon().entryId)
    expect(roll).toHaveBeenLastCalledWith('Dégâts (lancer) — Hachette', 3, 6, 1, { damage: { weaponDie: { melee: false } } })

    sheet.setThrowing(weapon().entryId, false)
    attacks.rollAttack(weapon().entryId)
    expect(roll.mock.lastCall![4].d20.extra).toEqual([])
  })
})

describe('mêlée, lancer et distance', () => {
  const labels = async (name: string) => {
    const { weapon } = await build('Guerrier', 4, [], [seeded(name)])
    return (await mountOptions(weapon())).text()
  }

  it.each(['Hachette', 'Javeline'])('%s s\'ouvre en mêlée, avec le choix du lancer', async (name) => {
    const text = await labels(name)
    expect(text).toContain('Lancer')
    expect(text).not.toContain('Longue portée')
  })

  it('un arc a le choix de distance, pas de lancer', async () => {
    const text = await labels('Arc court')
    expect(text).toContain('Longue portée')
    expect(text).toContain('Ennemi à 1,50 m')
    expect(text).not.toContain('Lancer')
  })

  it('une épée n\'a ni l\'un ni l\'autre', async () => {
    const text = await labels('Épée à deux mains')
    expect(text).not.toContain('Longue portée')
    expect(text).not.toContain('Lancer')
  })
})

describe('Attaque sournoise', () => {
  const rogue = (level: number, name: string) => build('Roublard', level, [featureRow(named(roublardFeatures, 'Attaque sournoise'), CLASS_ID)], [seeded(name)])

  it.each([
    { level: 5, name: 'Rapière', dice: 3 },
    { level: 1, name: 'Arc court', dice: 1 },
  ])('$name, niveau $level : $dice d6', async ({ level, name, dice }) => {
    const { attacks, roll, weapon } = await rogue(level, name)
    expect(weapon().extraDamageDice).toHaveLength(1)
    attacks.rollExtraDice(weapon().entryId, weapon().extraDamageDice[0]!)
    expect(roll).toHaveBeenLastCalledWith(`Attaque sournoise — ${name}`, 0, 6, dice, { damage: {} })
  })

  it('pas sur une arme sans finesse ni portée', async () => {
    const { weapon } = await rogue(5, 'Épée longue')
    expect(weapon().extraDamageDice).toEqual([])
  })

  it.each([
    { attackMode: 'advantage' as const, text: 'Avantage au dernier jet d\'attaque : possible' },
    { attackMode: 'disadvantage' as const, text: 'Désavantage au dernier jet d\'attaque : impossible' },
    { attackMode: 'normal' as const, text: 'Sans avantage : il faut un ennemi' },
    { attackMode: null, text: 'Sans avantage : il faut un ennemi' },
  ])('dernier jet d\'attaque $attackMode : $text', async ({ attackMode, text }) => {
    const { weapon } = await rogue(5, 'Rapière')
    expect((await mountOptions(weapon(), { attackMode })).text()).toContain(text)
  })
})

describe('mains nues et arts martiaux', () => {
  const unarmed = (sheet: ReturnType<typeof useCharacterSheet>) => sheet.attackStats.value.find(stats => stats.name === 'Mains nues')!
  const monk = (level: number, items: ReturnType<typeof seeded>[] = []) =>
    build('Moine', level, [featureRow(named(moineFeatures, 'Arts martiaux'), CLASS_ID)], items, { baseAbilityScores: abilityScores({ str: 10, dex: 18 }) })

  it('sans Arts martiaux : 1 + Force, contondant, maîtrisé, sans dé à lancer', async () => {
    const { sheet } = await build('Guerrier', 5, [], [], { baseAbilityScores: abilityScores({ str: 16 }) })
    expect(unarmed(sheet)).toMatchObject({ attackBonus: 6, damageDice: '', damageBonus: 4, damageType: 'bludgeoning', duelingBonus: 0, hasMartialArts: false })
    expect(unarmed(sheet).damageParts).toEqual([{ label: 'Mains nues', amount: 1 }])
  })

  it.each([
    { level: 1, dice: '1d4' },
    { level: 5, dice: '1d6' },
    { level: 11, dice: '1d8' },
    { level: 17, dice: '1d10' },
  ])('moine niveau $level : $dice et la Dextérité', async ({ level, dice }) => {
    const { sheet, attacks, roll } = await monk(level)
    expect(unarmed(sheet)).toMatchObject({ damageDice: dice, damageBonus: 4, ability: 'dex', hasMartialArts: true })
    attacks.rollDamage(unarmed(sheet).entryId)
    expect(roll).toHaveBeenLastCalledWith('Dégâts — Mains nues', 4, Number(dice.slice(2)), 1, { damage: { weaponDie: { melee: true } } })
  })

  it('arme de moine : la Dextérité, et le dé d\'arts martiaux s\'il est plus gros', async () => {
    const { weapon } = await monk(11, [seeded('Bâton'), seeded('Épée courte'), seeded('Massue'), seeded('Arc court')])
    expect(weapon('Bâton')).toMatchObject({ damageDice: '1d8', ability: 'dex', hasMartialArts: true })
    expect(weapon('Épée courte')).toMatchObject({ damageDice: '1d8', hasMartialArts: true })
    expect(weapon('Massue')).toMatchObject({ damageDice: '1d8', ability: 'str', hasMartialArts: false })
    expect(weapon('Arc court')).toMatchObject({ damageDice: '1d6', hasMartialArts: false })
  })

  it('le dé de l\'arme reste s\'il est plus gros', async () => {
    const { weapon } = await monk(1, [seeded('Bâton')])
    expect(weapon('Bâton').damageDice).toBe('1d6')
  })

  it.each(['Armure de cuir', 'Bouclier'])('avec %s : plus d\'arts martiaux', async (armor) => {
    const { sheet } = await monk(5, [seeded(armor)])
    expect(unarmed(sheet)).toMatchObject({ damageDice: '', damageBonus: 1, ability: 'str', hasMartialArts: false })
  })
})

describe('Rage', () => {
  const barbarian = (active: boolean, items: ReturnType<typeof seeded>[], scores: Record<string, number>) =>
    build('Barbare', 9, [featureRow(named(barbareFeatures, 'Rage'), CLASS_ID, { active })], items, { baseAbilityScores: abilityScores(scores) })

  // Niveau 9 : +3 aux dégâts, en plus du modificateur de caractéristique.
  it.each([
    { label: 'en rage', active: true, name: 'Hache à deux mains', scores: { str: 16, dex: 10 }, bonus: 6 },
    { label: 'hors rage', active: false, name: 'Hache à deux mains', scores: { str: 16, dex: 10 }, bonus: 3 },
    { label: 'à distance', active: true, name: 'Arc court', scores: { str: 16, dex: 14 }, bonus: 2 },
    { label: 'finesse avec la Force', active: true, name: 'Rapière', scores: { str: 16, dex: 14 }, bonus: 6 },
    { label: 'finesse avec la Dextérité', active: true, name: 'Rapière', scores: { str: 10, dex: 18 }, bonus: 4 },
  ])('$label : dégâts +$bonus', async ({ active, name, scores, bonus }) => {
    const { weapon } = await barbarian(active, [seeded(name)], scores)
    expect(weapon().damageBonus).toBe(bonus)
  })

  it('une armure lourde suspend le bonus', async () => {
    const { weapon } = await barbarian(true, [seeded('Hache à deux mains'), seeded('Harnois')], { str: 16 })
    expect(weapon('Hache à deux mains').damageBonus).toBe(3)
  })
})

describe('Châtiment divin', () => {
  const paladin = (level: number, slots = slotsOf({ 1: 2, 2: 1 })) => build(
    'Paladin',
    level,
    ['Châtiment divin', 'Châtiment divin amélioré'].map(name => featureRow(named(paladinFeatures, name), CLASS_ID)),
    [seeded('Épée longue')],
    {},
    slots,
  )

  it('2d8 au niveau 1, un de plus par niveau d\'emplacement et contre sa cible', async () => {
    const { sheet } = await paladin(11)
    const [smite] = sheet.classTraits.value.slotDamage
    expect(slotDamageDiceCount(smite!, 1, false)).toBe(2)
    expect(slotDamageDiceCount(smite!, 2, true)).toBe(4)
  })

  it('lance ses dés et dépense l\'emplacement', async () => {
    const { sheet, slots } = await paladin(11)
    const roll = vi.fn()
    let damage!: ReturnType<typeof useSlotDamage>
    await mountSuspended(defineComponent({
      setup() {
        damage = useSlotDamage({ spellSlots: slots, roll } as unknown as Parameters<typeof useSlotDamage>[0])
        return () => h('div')
      },
    }))
    damage.rollSlotDamage(sheet.classTraits.value.slotDamage[0]!, 1, false)
    expect(roll).toHaveBeenCalledWith('Châtiment divin (niv. 1)', 0, 8, 2, { damage: {} })
    expect(slots.value.spellcasting[1]!.current).toBe(1)
  })

  it('sans emplacement, le dit et ne propose rien', async () => {
    const { sheet, weapon } = await paladin(5)
    const options = await mountOptions(weapon(), { smites: sheet.classTraits.value.slotDamage })
    expect(options.text()).toContain('Châtiment divin')
    expect(options.findAll('button').some(button => button.text().startsWith('Châtier'))).toBe(false)
  })

  it('Châtiment divin amélioré (niveau 11) : 1d8 à chaque coup de mêlée', async () => {
    const { attacks, roll, weapon } = await paladin(11)
    const improved = weapon().extraDamageDice.find(dice => dice.name === 'Châtiment divin amélioré')!
    attacks.rollExtraDice(weapon().entryId, improved)
    expect(roll).toHaveBeenLastCalledWith('Châtiment divin amélioré — Épée longue', 0, 8, 1, { damage: {} })
  })
})
