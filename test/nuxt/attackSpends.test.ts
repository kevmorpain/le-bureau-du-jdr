import { describe, it, expect, vi, afterEach } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import { enableAutoUnmount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import SheetAttackSpends from '../../app/components/sheet/SheetAttackSpends.vue'
import type { AttackRecord } from '../../app/composables/character/useAttackSpends'
import { idlePending, rollEngineKey, type RollEngine } from '../../app/composables/character/useCharacterRolls'
import { useCharacterSheet } from '../../app/composables/useCharacterSheet'
import { clercFeatures, clercSubclasses } from '../../server/db/seeds/data/clerc'
import { guerrierSubclasses } from '../../server/db/seeds/data/guerrier'
import { itemsData } from '../../server/db/seeds/data/items'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { abilityScores, classSheet, featureRow, named } from '../fixtures/classSheet'
import { formatModifier } from '../../app/utils/format'
import { inventoryEntry } from './fixtures/mountSheet'

const CLASS_ID = 7
const SUBCLASS_ID = 70

enableAutoUnmount(afterEach)

// `useFetch` caches by URL: one sheet, so one set of endpoints, per mount.
let sheetSeq = 9890

const subclassRow = (defs: Parameters<typeof named>[0], name: string, patch: { currentUses?: number } = {}) => {
  const row = featureRow(named(defs, name), CLASS_ID, patch)
  Object.assign(row.feature, { featureType: 'subclass_feature', classId: null, subclassId: SUBCLASS_ID })
  return row
}

const engine = (rollsEnabled: boolean): RollEngine => ({
  characterId: undefined,
  policy: () => ({ sources: [], rerollOn: null, minimum: null, critFrom: 20, autoFail: [] }),
  situations: computed(() => []),
  criticalExtraDice: computed(() => 0),
  pending: ref(idlePending()),
  rollsEnabled: computed(() => rollsEnabled),
})

const mountSpends = async (
  className: string,
  subclassName: string | null,
  level: number,
  features: ReturnType<typeof featureRow>[],
  weaponName: string,
  { scores = {}, rollsEnabled = true }: { scores?: Record<string, number>, rollsEnabled?: boolean } = {},
) => {
  const id = ++sheetSeq
  const item = itemsData.find(candidate => candidate.name === weaponName)!
  const inventory = [inventoryEntry(id, 1, weaponName, 'weapon', item.properties as unknown as Record<string, unknown>, [])]
  registerEndpoint(`/api/character_sheets/${id}/inventory`, () => inventory)
  for (const part of ['backgrounds', 'spells']) registerEndpoint(`/api/character_sheets/${id}/${part}`, () => [])
  registerEndpoint(`/api/character_sheets/${id}/features`, { method: 'PUT', handler: () => ({ success: true }) })
  const characterSheet = classSheet(id, className, CLASS_ID, level, features, {
    baseAbilityScores: abilityScores(scores),
    classes: [{ classId: CLASS_ID, level, isMain: true, class: { name: className }, subclass: subclassName ? { id: SUBCLASS_ID, name: subclassName } : null }],
  })
  let sheet!: ReturnType<typeof useCharacterSheet>
  await mountSuspended(defineComponent({
    setup() {
      sheet = useCharacterSheet(ref(characterSheet))
      return () => h('div')
    },
  }))
  await vi.waitFor(() => expect(sheet.equippedWeaponStats.value).toHaveLength(1))
  const weapon = sheet.equippedWeaponStats.value[0]!
  const wrapper = await mountSuspended(SheetAttackSpends, {
    props: { characterSheet, weapon, attack: null as AttackRecord | null },
    global: { provide: { [rollEngineKey as symbol]: engine(rollsEnabled) } },
  })
  return { wrapper, characterSheet, weapon }
}

const attackWith = async (wrapper: VueWrapper, serial: number, roll: AttackRecord['roll'] = null) => {
  await wrapper.setProps({ attack: { serial, roll } })
  await flushPromises()
}

const click = async (wrapper: VueWrapper, label: string) => {
  const button = wrapper.findAll('button').find(b => b.text() === label)
  expect(button, label).toBeDefined()
  await button!.trigger('click')
  await flushPromises()
}

const rowOf = (wrapper: VueWrapper, name: string) => wrapper.findAll('.spends__row').find(row => row.text().includes(name))!

describe('Maître de guerre', () => {
  const battleMaster = guerrierSubclasses.find(s => s.name === 'Maître de guerre')!.features
  const fighter = () => mountSpends('Guerrier', 'Maître de guerre', 7, [
    subclassRow(battleMaster, 'Supériorité martiale'),
    subclassRow(battleMaster, 'Attaque précise'),
    subclassRow(battleMaster, 'Croc-en-jambe'),
    subclassRow(battleMaster, 'Parade'),
  ], 'Épée longue', { scores: { str: 16 } })

  it('rien avant la première attaque', async () => {
    const { wrapper } = await fighter()
    expect(wrapper.find('.spends').exists()).toBe(false)
  })

  it('Attaque précise s\'ajoute au jet affiché ; elle prend la manœuvre de l\'attaque', async () => {
    const { wrapper, characterSheet } = await fighter()
    await attackWith(wrapper, 1, { natural: 11, modifier: 6, total: 17 })
    expect(wrapper.find('.spends__result').text()).toContain('d20 : 11 · attaque +6')
    expect(wrapper.find('.spends__total').text()).toBe('17')

    await click(wrapper, '+1d8')
    await vi.waitFor(() => expect(characterSheet.features[0]!.currentUses).toBe(1))
    expect(wrapper.find('.spends__result').text()).toContain('Attaque précise +')
    expect(Number(wrapper.find('.spends__total').text())).toBeGreaterThan(17)

    await click(wrapper, 'Touché')
    expect(wrapper.text()).toContain('Une manœuvre a déjà servi pour cette attaque.')
    expect(wrapper.text()).not.toContain('Parade')
  })

  it('à la touche : une manœuvre au choix, son DD, son dé lancé et ajouté aux dégâts', async () => {
    const { wrapper, characterSheet } = await fighter()
    await attackWith(wrapper, 1, { natural: 15, modifier: 6, total: 21 })
    await click(wrapper, 'Touché')
    await click(wrapper, 'Croc-en-jambe')
    // DD 14 : 8 + maîtrise 3 + Force +3.
    expect(wrapper.text()).toContain('+1d8 aux dégâts. Jet de Force DD 14 de la cible, sinon elle tombe à terre (taille G ou moins).')

    await click(wrapper, 'Lancer le dé')
    await vi.waitFor(() => expect(characterSheet.features[0]!.currentUses).toBe(1))
    expect(wrapper.find('.spends__out').text()).toMatch(/^Croc-en-jambe : 1d8 → [1-8], ajouté aux dégâts\. Jet de Force DD 14/)

    await attackWith(wrapper, 2, { natural: 4, modifier: 6, total: 10 })
    expect(wrapper.find('.spends__out').exists()).toBe(false)
    expect(rowOf(wrapper, 'Attaque précise').find('button').attributes('disabled')).toBeUndefined()
  })

  it('jets désactivés : le dé se paie, le joueur l\'ajoute lui-même', async () => {
    const { wrapper } = await mountSpends('Guerrier', 'Maître de guerre', 7, [
      subclassRow(battleMaster, 'Supériorité martiale'),
      subclassRow(battleMaster, 'Croc-en-jambe'),
    ], 'Épée longue', { scores: { str: 16 }, rollsEnabled: false })
    await attackWith(wrapper, 1)
    await click(wrapper, 'Touché')
    await click(wrapper, 'Croc-en-jambe')
    await click(wrapper, 'Payer 1 dé')
    expect(wrapper.find('.spends__out').text()).toContain('Croc-en-jambe : 1 dé dépensé. Ajoute ton d8 aux dégâts.')
  })
})

describe('Clerc de la guerre', () => {
  const war = clercSubclasses.find(s => s.name === 'Domaine de la guerre')!.features
  const cleric = (rollsEnabled: boolean) => mountSpends('Clerc', 'Domaine de la guerre', 2, [
    featureRow(named(clercFeatures, 'Conduit divin'), CLASS_ID),
    subclassRow(war, 'Conduit divin : Frappe guidée'),
  ], 'Masse d\'armes', { rollsEnabled })

  it('Frappe guidée : +10 au jet affiché, sans relancer', async () => {
    const { wrapper } = await cleric(true)
    await attackWith(wrapper, 1, { natural: 11, modifier: 2, total: 13 })
    await click(wrapper, '+10')
    expect(wrapper.find('.spends__total').text()).toBe('23')
    expect(wrapper.find('.spends__result').text()).toContain('Conduit divin : Frappe guidée +10')
  })

  it('jets désactivés : le bonus s\'ajoute au modificateur à appliquer au d20 de la table', async () => {
    const { wrapper, weapon, characterSheet } = await cleric(false)
    await attackWith(wrapper, 1)
    expect(wrapper.text()).toContain('Après ton jet sur la table')
    expect(wrapper.find('.spends__result').text()).toContain(`Ton d20 · attaque ${formatModifier(weapon.attackBonus)}`)
    await click(wrapper, 'Payer')
    await vi.waitFor(() => expect(characterSheet.features[0]!.currentUses).toBe(1))
    expect(wrapper.find('.spends__total').text()).toBe(formatModifier(weapon.attackBonus + 10))
  })

  it('sans dépense à la touche, la fiche ne demande pas le résultat', async () => {
    const { wrapper } = await cleric(true)
    await attackWith(wrapper, 1, { natural: 11, modifier: 2, total: 13 })
    expect(wrapper.text()).not.toContain('Résultat de l\'attaque')
  })
})

describe('Moine', () => {
  const monk = (weapon: string) => mountSpends('Moine', null, 5, [
    featureRow(named(moineFeatures, 'Ki'), CLASS_ID),
    featureRow(named(moineFeatures, 'Frappe étourdissante'), CLASS_ID),
  ], weapon, { scores: { wis: 16 } })

  it('Frappe étourdissante après une touche au corps à corps, avec le DD de ki', async () => {
    const { wrapper, characterSheet } = await monk('Bâton')
    await attackWith(wrapper, 1, { natural: 12, modifier: 3, total: 15 })
    expect(wrapper.find('.spends__result').exists()).toBe(false)
    await click(wrapper, 'Touché')
    expect(rowOf(wrapper, 'Frappe étourdissante').text()).toContain('Jet de Constitution DD 14 de la cible, sinon elle est étourdie jusqu\'à la fin de ton prochain tour.')
    await click(wrapper, 'Payer')
    await vi.waitFor(() => expect(characterSheet.features[0]!.currentUses).toBe(1))
    expect(rowOf(wrapper, 'Frappe étourdissante').find('button').text()).toBe('Payé')
  })

  it('rien à distance', async () => {
    const { wrapper } = await monk('Arc court')
    await attackWith(wrapper, 1, { natural: 12, modifier: 3, total: 15 })
    expect(wrapper.find('.spends').exists()).toBe(false)
  })
})
