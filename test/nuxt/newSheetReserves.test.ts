import { describe, it, expect, vi, afterEach } from 'vitest'
import { ref } from 'vue'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import SheetReserveWindow from '../../app/components/sheet/SheetReserveWindow.vue'
import { clercFeatures, clercSubclasses } from '../../server/db/seeds/data/clerc'
import { elementalDisciplineFeatures } from '../../server/db/seeds/data/elemental_disciplines'
import { ensorceleurFeatures } from '../../server/db/seeds/data/ensorceleur'
import { ensorceleurMetamagicFeatures } from '../../server/db/seeds/data/ensorceleur_metamagic'
import { guerrierSubclasses } from '../../server/db/seeds/data/guerrier'
import { moineFeatures, moineSubclasses } from '../../server/db/seeds/data/moine'
import type { ResourceKey } from '../../shared/rules/classResources'
import { abilityScores, classSheet, featureRow, named } from '../fixtures/classSheet'

const CLASS_ID = 5
const SUBCLASS_ID = 50

enableAutoUnmount(afterEach)

// `useFetch` caches by URL: one sheet, so one set of endpoints, per mount.
let sheetSeq = 9830
const nextSheetId = () => {
  const id = ++sheetSeq
  for (const part of ['inventory', 'backgrounds', 'spells']) registerEndpoint(`/api/character_sheets/${id}/${part}`, () => [])
  registerEndpoint(`/api/character_sheets/${id}/features`, { method: 'PUT', handler: () => ({ success: true }) })
  return id
}

const subclassRow = (defs: Parameters<typeof named>[0], name: string, patch: { currentUses?: number } = {}) => {
  const row = featureRow(named(defs, name), CLASS_ID, patch)
  Object.assign(row.feature, { featureType: 'subclass_feature', classId: null, subclassId: SUBCLASS_ID })
  return row
}

const buildSheet = (className: string, subclassName: string | null, level: number, features: ReturnType<typeof featureRow>[], scores: Record<string, number> = {}) =>
  classSheet(nextSheetId(), className, CLASS_ID, level, features, {
    baseAbilityScores: abilityScores(scores),
    classes: [{ classId: CLASS_ID, level, isMain: true, class: { name: className }, subclass: subclassName ? { id: SUBCLASS_ID, name: subclassName } : null }],
  })

const slotsOf = (levels: Record<number, number>) => ref<{ spellcasting: Record<number, { max: number, current: number, created?: number }>, pact_magic: Record<number, never> }>({
  spellcasting: Object.fromEntries(Object.entries(levels).map(([level, count]) => [level, { max: count, current: count }])),
  pact_magic: {},
})

const dialog = () => document.body.querySelector('[role="dialog"]')!
const openReserve = async (characterSheet: ReturnType<typeof buildSheet>, resource: ResourceKey, spellSlots = slotsOf({})) => {
  const wrapper = await mountSuspended(SheetReserveWindow, { props: { characterSheet, resource, open: true }, global: { provide: { spellSlots } } })
  await vi.waitFor(() => expect(dialog()?.querySelector('.summary')).not.toBeNull())
  return wrapper
}

const lineOf = (text: string) => [...dialog().querySelectorAll('.line')].find(line => line.textContent!.includes(text))
const buttonOf = (text: string) => lineOf(text)!.querySelector('button')!
const use = async (text: string) => {
  buttonOf(text).click()
  await flushPromises()
}

describe('ki', () => {
  const monk = (level: number, spent = 0) => buildSheet('Moine', 'Voie de la paume', level, [
    featureRow(named(moineFeatures, 'Ki'), CLASS_ID, { currentUses: spent }),
    featureRow(named(moineFeatures, 'Frappe étourdissante'), CLASS_ID),
    subclassRow(moineSubclasses.find(s => s.name === 'Voie de la paume')!.features, 'Paume frémissante'),
    subclassRow(elementalDisciplineFeatures, 'Frappe de cendres'),
  ], { wis: 16 })

  it('niveau de moine = points de ki, avec le DD ; chaque usage dépense son coût', async () => {
    const sheet = monk(5)
    await openReserve(sheet, 'ki')
    expect(dialog().textContent).toContain('sur 5')
    expect(dialog().textContent).toContain('DD 14') // 8 + maîtrise 3 + Sagesse +3

    await use('Frappe étourdissante')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(1))
  })

  it('rien ne se paie sans assez de points', async () => {
    await openReserve(monk(5, 5), 'ki')
    expect(buttonOf('Déluge de coups').disabled).toBe(true)
  })

  it('les capacités de sous-classe et les disciplines se paient en ki', async () => {
    const sheet = monk(18)
    await openReserve(sheet, 'ki')
    await use('Paume frémissante')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(3))
    await use('Frappe de cendres')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(5))
  })

  it.each([
    { level: 13, isOffered: false },
    { level: 18, isOffered: true },
  ])('les usages suivent le niveau de moine (niveau $level)', async ({ level, isOffered }) => {
    await openReserve(monk(level), 'ki')
    for (const name of ['Âme de diamant', 'Désertion de l\'âme']) expect(!!lineOf(name), name).toBe(isOffered)
  })

  it('Perfection de l\'être rend 4 ki quand il n\'en reste plus', async () => {
    const sheet = monk(20, 20)
    await openReserve(sheet, 'ki')
    await use('Perfection de l\'être')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(16))
    expect(buttonOf('Perfection de l\'être').disabled).toBe(true)
  })

  it('Perfection de l\'être n\'existe pas avant le niveau 20', async () => {
    await openReserve(monk(19, 19), 'ki')
    expect(lineOf('Perfection de l\'être')).toBeUndefined()
  })
})

describe('Conduit divin', () => {
  const cleric = (level: number, spent = 0) => buildSheet('Clerc', 'Domaine de la vie', level, [
    featureRow(named(clercFeatures, 'Conduit divin'), CLASS_ID, { currentUses: spent }),
    featureRow(named(clercFeatures, 'Renvoi des morts-vivants'), CLASS_ID),
    subclassRow(clercSubclasses.find(s => s.name === 'Domaine de la vie')!.features, 'Conduit divin : Préservation de la vie'),
  ])

  it('chaque option dépense une utilisation, qu\'elle vienne du domaine ou de la classe', async () => {
    const sheet = cleric(6)
    await openReserve(sheet, 'channel_divinity')
    await use('Préservation de la vie')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(1))
    await use('Renvoi des morts-vivants')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(2))
    expect(buttonOf('Préservation de la vie').disabled).toBe(true)
    expect(buttonOf('Renvoi des morts-vivants').disabled).toBe(true)
  })
})

describe('dés de supériorité', () => {
  const battleMaster = guerrierSubclasses.find(s => s.name === 'Maître de guerre')!.features
  const fighter = (level: number, scores: Record<string, number>, spent = 0) => buildSheet('Guerrier', 'Maître de guerre', level, [
    subclassRow(battleMaster, 'Supériorité martiale', { currentUses: spent }),
    subclassRow(battleMaster, 'Parade'),
    subclassRow(battleMaster, 'Riposte'),
  ], scores)

  // DD : 8 + maîtrise + la meilleure de Force et de Dextérité.
  it.each([
    { level: 7, scores: { str: 10, dex: 18 }, count: 5, die: 'd8', dc: 15 },
    { level: 10, scores: { str: 20, dex: 10 }, count: 5, die: 'd10', dc: 17 },
    { level: 18, scores: { str: 10, dex: 10 }, count: 6, die: 'd12', dc: 14 },
  ])('niveau $level : $count dés $die, DD $dc', async ({ level, scores, count, die, dc }) => {
    await openReserve(fighter(level, scores), 'superiority_dice')
    expect(dialog().querySelector('.summary__value')!.textContent).toBe(String(count))
    expect(dialog().querySelector('.summary')!.textContent).toContain(`sur ${count}`)
    expect(dialog().querySelector('.summary__badges')!.textContent).toContain(die)
    expect(dialog().querySelector('.summary__badges')!.textContent).toContain(`DD ${dc}`)
    expect(dialog().querySelector('.summary__badges')!.textContent).toContain('Repos court')
  })

  it('chaque manœuvre connue dépense un dé', async () => {
    const sheet = fighter(3, {}, 3)
    await openReserve(sheet, 'superiority_dice')
    await use('Parade')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(4))
    expect(buttonOf('Riposte').disabled).toBe(true)
  })
})

describe('points de sorcellerie', () => {
  const sorcerer = (spent = 0) => buildSheet('Ensorceleur', null, 5, [
    featureRow(named(ensorceleurFeatures, 'Source de magie'), CLASS_ID, { currentUses: spent }),
    featureRow(named(ensorceleurMetamagicFeatures, 'Sort subtil'), CLASS_ID),
    featureRow(named(ensorceleurMetamagicFeatures, 'Sort jumeau'), CLASS_ID),
  ])
  const choose = async (label: string) => {
    [...dialog().querySelectorAll<HTMLElement>('[role="radio"]')].find(radio => radio.textContent!.trim() === label)!.click()
    await flushPromises()
  }

  it('la métamagie choisie se paie ; Sort jumeau coûte le niveau du sort', async () => {
    const sheet = sorcerer()
    await openReserve(sheet, 'sorcery_points')
    expect(lineOf('Sort accéléré')).toBeUndefined()

    await use('Sort subtil')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(1))
    await choose('3')
    await use('Sort jumeau')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(4))
  })

  it('créer un emplacement de niveau 2 coûte 3 points et ajoute un emplacement créé', async () => {
    const sheet = sorcerer()
    const slots = slotsOf({ 1: 4, 2: 3 })
    await openReserve(sheet, 'sorcery_points', slots)
    await use('Niveau 2')
    await vi.waitFor(() => expect(slots.value.spellcasting[2]).toEqual({ max: 4, current: 4, created: 1 }))
    expect(sheet.features[0].currentUses).toBe(3)
  })

  it('convertir un emplacement rend ses points, sans dépasser le maximum', async () => {
    const sheet = sorcerer(1)
    const slots = slotsOf({ 2: 3 })
    await openReserve(sheet, 'sorcery_points', slots)
    await choose('Regagner des points')
    await use('Niveau 2')
    await vi.waitFor(() => expect(sheet.features[0].currentUses).toBe(0))
    expect(slots.value.spellcasting[2]!.current).toBe(2)
  })

  it('avec 2 points, seul un emplacement de niveau 1 se crée', async () => {
    await openReserve(sorcerer(3), 'sorcery_points', slotsOf({ 1: 4, 3: 2 }))
    expect(buttonOf('Niveau 1').disabled).toBe(false)
    expect(buttonOf('Niveau 3').disabled).toBe(true)
  })
})
