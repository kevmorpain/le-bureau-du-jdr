import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { getQuery, readBody } from 'h3'
import { clearNuxtData, useState } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { barbareFeatures } from '../../server/db/seeds/data/barbare'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { paladinFeatures } from '../../server/db/seeds/data/paladin'
import { roublardFeatures } from '../../server/db/seeds/data/roublard'
import { spells } from '../../server/db/seeds/data/spells'
import { characterStorageKey } from '../../app/utils/storage'
import { abilityScores, featureRow, named } from '../fixtures/classSheet'
import { classSpellcasting } from '../fixtures/spellcasting'
import { inventoryEntry } from './fixtures/mountSheet'

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }))
mockNuxtImport('navigateTo', () => navigateToMock)

const SHEET_ID = 9420
const URL = `/api/character_sheets/${SHEET_ID}`
const CLASS_ID = 4

let sheet: Record<string, unknown>
let ownedSpells: unknown[]
let inventory: unknown[]
const featurePuts: { featureId: number, currentUses?: number }[][] = []
const inventoryPuts: Record<string, unknown>[] = []
const proficiencyCalls: unknown[] = []

registerEndpoint(URL, () => sheet)
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint(`${URL}/spells`, () => ownedSpells)
registerEndpoint(`${URL}/inventory`, () => inventory)
for (const id of [1, 2]) {
  registerEndpoint(`${URL}/inventory/${id}`, {
    method: 'PUT',
    handler: async (event) => {
      inventoryPuts.push({ id, ...await readBody(event) })
      return { ok: true }
    },
  })
}
registerEndpoint(`${URL}/features`, {
  method: 'PUT',
  handler: async (event) => {
    featurePuts.push(await readBody(event))
    return { ok: true }
  },
})
for (const method of ['PUT', 'DELETE'] as const) {
  registerEndpoint(`${URL}/proficiency-overrides`, {
    method,
    handler: async (event) => {
      proficiencyCalls.push({ method, ...(method === 'DELETE' ? getQuery(event) : await readBody(event)) })
      return { ok: true }
    },
  })
}
registerEndpoint(`${URL}/spell-slots`, { method: 'PUT', handler: async event => readBody(event) })
for (const part of ['backgrounds', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint('/api/items', () => [])

const buildSheet = (className: string, level: number, over: Record<string, unknown> = {}) => ({
  id: SHEET_ID,
  name: 'Toru',
  ruleset: '5',
  updatedAt: '2026-11-29T10:00:00.000Z',
  hpBase: 40,
  hpAdjustment: 0,
  currentHp: 40,
  temporaryHp: 0,
  exhaustionLevel: 0,
  deathSaveSuccesses: 0,
  deathSaveFailures: 0,
  concentratingSpellId: null,
  concentratingOn: null,
  baseAbilityScores: abilityScores({ str: 16, dex: 14, wis: 16, cha: 16 }),
  classes: [{ classId: CLASS_ID, level, isMain: true, class: { name: className, hitDice: '1d8', ...classSpellcasting(className), spellcastingAbility: 'cha' }, subclass: null }],
  features: [],
  spellSlots: [],
  proficiencyOverrides: [],
  abilityScoreImprovements: [],
  temporaryEffects: [],
  species: null,
  preferences: null,
  owner: { id: 1, name: 'PM', preferences: null },
  ...over,
})

const characterSpell = (name: string, spellId: number, over: Record<string, unknown> = {}) => ({
  characterSheetId: SHEET_ID,
  spellId,
  classId: CLASS_ID,
  isKnown: true,
  isPrepared: false,
  alwaysPrepared: false,
  source: null,
  spell: { ...spells.find(spell => spell.name === name)!, id: spellId, school: { name: 'Evocation' } },
  ...over,
})

const LONGSWORD = { damage_dice: '1d8', damage_type: 'slashing', weapon_category: 'martial_melee', weapon_properties: ['versatile'], versatile_damage: '1d10' }
const DAGGER = { damage_dice: '1d4', damage_type: 'piercing', weapon_category: 'simple_melee', weapon_properties: ['finesse', 'light', 'thrown'], range: { normal: 6, long: 18 } }

const mounted: { unmount: () => void }[] = []

beforeEach(() => {
  clearNuxtData()
  localStorage.clear()
  ownedSpells = []
  inventory = []
  for (const list of [featurePuts, inventoryPuts, proficiencyCalls]) list.length = 0
  navigateToMock.mockClear()
  useState('dice-toasts').value = []
  useState(`sheet-windows-${SHEET_ID}`).value = null
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  localStorage.clear()
})

const store = (key: string, value: unknown) => localStorage.setItem(characterStorageKey(SHEET_ID, key), JSON.stringify(value))
const stored = (key: string) => {
  const value = localStorage.getItem(characterStorageKey(SHEET_ID, key))
  return value ? JSON.parse(value) : null
}

const mountView = async (view = '') => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}${view && `?view=${view}`}` })
  mounted.push(wrapper)
  await flushPromises()
  await nextTick()
  return wrapper
}

const findButton = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === label || button.textContent?.trim().startsWith(label))
const click = async (root: ParentNode, label: string) => {
  await vi.waitFor(() => expect(findButton(root, label), label).toBeDefined())
  findButton(root, label)!.click()
  await flushPromises()
}
const tick = async (wrapper: VueWrapper, label: string) => {
  await wrapper.findAll('label.checkbox').find(box => box.text().includes(label))!.get('input').setValue(true)
  await flushPromises()
}
const rail = (wrapper: VueWrapper) => wrapper.get('.sheet__rail').element
const drawer = (wrapper: VueWrapper) => wrapper.get('aside.drawer').element
const openCard = async (wrapper: VueWrapper, name: string) => {
  await wrapper.findAll('button.play-card').find(card => card.text().includes(name))!.trigger('click')
}
const cardNames = (wrapper: VueWrapper) => wrapper.findAll('.play-card__name').map(name => name.text())
const dialog = () => document.body.querySelector('[role="dialog"]')!
const startCombat = () => {
  store('combat', true)
}

describe('sorts', () => {
  it('un sort connu a sa carte sans être préparé ; un sort à préparer n\'en a pas', async () => {
    sheet = buildSheet('Ensorceleur', 3, { spellSlots: [{ slotType: 'spellcasting', slotLevel: 1, total: 4, used: 0, created: 0 }] })
    ownedSpells = [characterSpell('Projectile magique', 701)]
    expect(cardNames(await mountView())).toEqual(['Projectile magique', 'Mains nues'])

    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    clearNuxtData()
    sheet = buildSheet('Magicien', 3)
    expect(cardNames(await mountView())).toEqual(['Mains nues'])
  })

  it('une fiche en cache d\'avant les règles en base garde la carte d\'un sort non préparé', async () => {
    const outdated = buildSheet('Magicien', 3)
    const [owner] = outdated.classes
    sheet = { ...outdated, classes: [{ ...owner!, class: { ...owner!.class, spellRules: undefined as never } }] }
    ownedSpells = [characterSpell('Projectile magique', 701)]
    expect(cardNames(await mountView())).toEqual(['Projectile magique', 'Mains nues'])
  })

  it('un sort du Livre des secrets anciens ne se lance qu\'en rituel', async () => {
    sheet = buildSheet('Occultiste', 3)
    ownedSpells = [characterSpell('Détection de la magie', 702, { source: 'book_of_ancient_secrets' })]
    const wrapper = await mountView()

    await openCard(wrapper, 'Détection de la magie')
    const actions = wrapper.findAll('.drawer__action').map(action => action.text())
    expect(actions).toHaveLength(1)
    expect(actions[0]).toContain('Rituel')
  })

  it.each([
    { className: 'Magicien', isPrepared: false, canRitual: true },
    { className: 'Clerc', isPrepared: false, canRitual: false },
    { className: 'Clerc', isPrepared: true, canRitual: true },
  ])('rituel, $className, sort préparé $isPrepared : $canRitual', async ({ className, isPrepared, canRitual }) => {
    sheet = buildSheet(className, 5)
    ownedSpells = [characterSpell('Détection de la magie', 911, { isPrepared })]
    const wrapper = await mountView('grimoire')
    await wrapper.get('.spell-row').trigger('click')
    await flushPromises()
    expect(!!findButton(drawer(wrapper), 'Lancer en rituel')).toBe(canRitual)
  })

  it('la zone, le DD et l\'effet par niveau d\'emplacement se lisent dans le tiroir', async () => {
    sheet = buildSheet('Ensorceleur', 7, {
      spellSlots: [3, 4].map(slotLevel => ({ slotType: 'spellcasting', slotLevel, total: 2, used: 0, created: 0 })),
    })
    ownedSpells = [characterSpell('Boule de feu', 912)]
    const wrapper = await mountView()
    await openCard(wrapper, 'Boule de feu')
    expect(drawer(wrapper).textContent).toContain('Sphère de 6 m de rayon')
    expect(drawer(wrapper).textContent).toContain('DD 14') // 8 + maîtrise 3 + Charisme +3
    expect(drawer(wrapper).textContent).toContain('8d6')
    expect(drawer(wrapper).textContent).toContain('9d6')
  })

  it('« Sans S » retire les sorts à composante somatique, en jeu et dans le grimoire', async () => {
    sheet = buildSheet('Ensorceleur', 3)
    ownedSpells = [characterSpell('Projectile magique', 701), characterSpell('Mot de guérison', 703)]
    const wrapper = await mountView()
    await wrapper.findAll('[role="tab"]').find(tab => tab.text().startsWith('Sorts'))!.trigger('click')
    await click(wrapper.element, 'Sans S')
    expect(cardNames(wrapper)).toEqual(['Mot de guérison'])

    mounted.splice(0).forEach(w => w.unmount())
    const grimoire = await mountView('grimoire')
    await click(grimoire.element, 'Sans S')
    expect(grimoire.findAll('.spell-row__name b').map(name => name.text())).toEqual(['Mot de guérison'])
  })
})

describe('états bloquants', () => {
  beforeEach(() => {
    sheet = buildSheet('Guerrier', 5)
    inventory = [inventoryEntry(SHEET_ID, 1, 'Épée longue', 'weapon', LONGSWORD)]
    store('activeConditions', ['stunned'])
  })

  it('bloquent l\'attaque en donnant la raison, mais pas les dégâts ; « Désactiver » dans la colonne lève le blocage', async () => {
    const wrapper = await mountView()
    await vi.waitFor(() => expect(wrapper.find('.play-card--spent').exists()).toBe(true))
    expect(rail(wrapper).textContent).toContain('Bloqué : actions, actions bonus et réactions.')

    await openCard(wrapper, 'Épée longue')
    expect(findButton(drawer(wrapper), 'Attaquer')!.disabled).toBe(true)
    expect(findButton(drawer(wrapper), 'Attaquer')!.textContent).toContain('Étourdi')
    expect(findButton(drawer(wrapper), 'Dégâts')!.disabled).toBe(false)

    await click(rail(wrapper), 'Désactiver : Étourdi')
    expect(findButton(drawer(wrapper), 'Attaquer')!.disabled).toBe(false)
    expect(wrapper.find('.play-card--spent').exists()).toBe(false)
    expect(findButton(rail(wrapper), 'Réactiver : Étourdi')).toBeDefined()
  })
})

describe('inconscience', () => {
  const rage = () => featureRow(named(barbareFeatures, 'Rage'), CLASS_ID, { active: true })

  it('ouvrir la fiche d\'un personnage déjà inconscient ne met pas fin à une Rage rétablie', async () => {
    sheet = buildSheet('Barbare', 5, { features: [rage()] })
    store('activeConditions', ['unconscious'])
    const wrapper = await mountView()
    await vi.waitFor(() => expect(rail(wrapper).textContent).toContain('Inconscient'))
    await flushPromises()
    expect(featurePuts).toEqual([])
  })

  it('tomber inconscient ensuite y met bien fin', async () => {
    const active = rage()
    sheet = buildSheet('Barbare', 5, { features: [active] })
    store('activeConditions', ['unconscious'])
    store('disabledConditions', ['unconscious'])
    const wrapper = await mountView()
    await click(rail(wrapper), 'Réactiver : Inconscient')
    await vi.waitFor(() => expect(featurePuts).toEqual([[{ featureId: active.featureId, active: false }]]))
  })
})

describe('effets dans la colonne', () => {
  it('trois lignes, puis « Tout voir » ; un état désactivé qui empêchait d\'agir garde son rappel', async () => {
    sheet = buildSheet('Guerrier', 5)
    store('activeConditions', ['petrified'])
    const wrapper = await mountView()
    await vi.waitFor(() => expect(rail(wrapper).querySelectorAll('.effects__line')).toHaveLength(3))

    await click(rail(wrapper), 'Tout voir (+3)')
    expect(rail(wrapper).querySelectorAll('.effects__line')).toHaveLength(6)

    await click(rail(wrapper), 'Désactiver : Pétrifié')
    expect(rail(wrapper).querySelectorAll('.effects__line')).toHaveLength(0)
    expect(wrapper.get('.play__blocked--off').text()).toContain('Pétrifié')
    await click(wrapper.get('.play__blocked--off').element, 'Réactiver')
    expect(wrapper.find('.play__blocked--off').exists()).toBe(false)
    expect(rail(wrapper).textContent).toContain('Bloqué')
  })
})

describe('armes', () => {
  it('mêlée ou lancer, longue portée, et deux mains', async () => {
    sheet = buildSheet('Roublard', 5)
    inventory = [inventoryEntry(SHEET_ID, 1, 'Dague', 'weapon', DAGGER), inventoryEntry(SHEET_ID, 2, 'Épée longue', 'weapon', LONGSWORD)]
    const wrapper = await mountView()

    await openCard(wrapper, 'Dague')
    expect(findButton(drawer(wrapper), 'Main secondaire')!.textContent).toContain('1d4')
    expect(drawer(wrapper).textContent).not.toContain('Longue portée')
    await click(drawer(wrapper), 'Lancer')
    expect(findButton(drawer(wrapper), 'Main secondaire')).toBeUndefined()
    await tick(wrapper, 'Longue portée')
    expect(drawer(wrapper).textContent).toContain('Désavantage au jet : Longue portée')

    await openCard(wrapper, 'Épée longue')
    expect(drawer(wrapper).textContent).toContain('1d8 + 3 tranchant')
    await tick(wrapper, 'Tenue à deux mains')
    await vi.waitFor(() => expect(inventoryPuts).toEqual([{ id: 2, usingTwoHanded: true }]))
    expect(drawer(wrapper).textContent).toContain('1d10 + 3 tranchant')
  })

  it('l\'Attaque sournoise lance ses dés à part', async () => {
    sheet = buildSheet('Roublard', 5, { features: [featureRow(named(roublardFeatures, 'Attaque sournoise'), CLASS_ID)] })
    inventory = [inventoryEntry(SHEET_ID, 1, 'Dague', 'weapon', DAGGER)]
    const wrapper = await mountView()

    await openCard(wrapper, 'Dague')
    await click(drawer(wrapper), '3d6')
    expect((useState<{ label: string, rolls: number[] }[]>('dice-toasts').value[0])).toMatchObject({ label: 'Attaque sournoise — Dague' })
    expect(useState<{ rolls: number[] }[]>('dice-toasts').value[0]!.rolls).toHaveLength(3)
  })

  it('le Châtiment divin dépense un emplacement et ajoute un dé contre sa cible', async () => {
    sheet = buildSheet('Paladin', 5, {
      features: [featureRow(named(paladinFeatures, 'Châtiment divin'), CLASS_ID)],
      spellSlots: [{ slotType: 'spellcasting', slotLevel: 1, total: 4, used: 3, created: 0 }],
    })
    inventory = [inventoryEntry(SHEET_ID, 1, 'Épée longue', 'weapon', LONGSWORD)]
    const wrapper = await mountView()

    await openCard(wrapper, 'Épée longue')
    expect(findButton(drawer(wrapper), 'Châtier')!.textContent).toContain('2d8')
    await click(drawer(wrapper), 'Châtier')
    expect(useState<{ rolls: number[] }[]>('dice-toasts').value[0]!.rolls).toHaveLength(2)
    expect(findButton(drawer(wrapper), 'Châtier')!.disabled).toBe(true)
  })

  it('en combat, une attaque coche l\'action et compte les attaques ; en réaction, elle coche la réaction', async () => {
    sheet = buildSheet('Paladin', 5, { features: [featureRow(named(paladinFeatures, 'Attaque supplémentaire'), CLASS_ID)] })
    inventory = [inventoryEntry(SHEET_ID, 1, 'Épée longue', 'weapon', LONGSWORD)]
    startCombat()
    const wrapper = await mountView()
    await vi.waitFor(() => expect(wrapper.find('.combat').exists()).toBe(true))

    await openCard(wrapper, 'Épée longue')
    await click(drawer(wrapper), 'Dégâts')
    expect(wrapper.findAll('.combat__action')[0]!.attributes('aria-pressed')).toBe('false')
    await click(drawer(wrapper), 'Attaquer')
    expect(wrapper.findAll('.combat__action').map(action => action.attributes('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(wrapper.get('.combat__attacks').text()).toBe('1 attaque restante')

    await click(drawer(wrapper), 'Réaction')
    await click(drawer(wrapper), 'Attaquer')
    expect(wrapper.findAll('.combat__action').map(action => action.attributes('aria-pressed'))).toEqual(['true', 'false', 'true'])
    expect(wrapper.get('.combat__attacks').text()).toBe('1 attaque restante')

    await wrapper.findAll('.combat__action')[0]!.trigger('click')
    expect(wrapper.findAll('.combat__action')[0]!.attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('.combat__attacks').exists()).toBe(false)
  })

  it('hors combat, rien n\'est coché', async () => {
    sheet = buildSheet('Guerrier', 1)
    inventory = [inventoryEntry(SHEET_ID, 1, 'Épée longue', 'weapon', LONGSWORD)]
    const wrapper = await mountView()
    await openCard(wrapper, 'Épée longue')
    await click(drawer(wrapper), 'Attaquer')
    expect(stored('actions')?.action ?? false).toBe(false)
  })
})

describe('réserves', () => {
  it('le ki est dans la colonne, sans carte à lui : ses cases et sa fenêtre dépensent la même réserve', async () => {
    const ki = featureRow(named(moineFeatures, 'Ki'), CLASS_ID)
    sheet = buildSheet('Moine', 5, { features: [ki] })
    const wrapper = await mountView()
    expect(cardNames(wrapper)).toEqual(['Mains nues', 'Défense patiente', 'Déluge de coups', 'Déplacement aérien'])

    const cells = () => rail(wrapper).querySelectorAll('.reserve .counter__cell[aria-pressed="true"]').length
    expect(cells()).toBe(5)
    rail(wrapper).querySelectorAll<HTMLButtonElement>('.reserve .counter__cell')[4]!.click()
    await vi.waitFor(() => expect(featurePuts.at(-1)).toEqual([{ featureId: ki.featureId, currentUses: 1 }]))
    expect(cells()).toBe(4)

    await click(rail(wrapper), 'Gérer : Ki')
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Déluge de coups'))
    await click(dialog(), 'Payer')
    await vi.waitFor(() => expect(featurePuts.at(-1)).toEqual([{ featureId: ki.featureId, currentUses: 2 }]))
    expect(cells()).toBe(3)
  })

  it('Imposition des mains : un nombre, une barre, et une carte qui ouvre la fenêtre', async () => {
    const layOnHands = featureRow(named(paladinFeatures, 'Imposition des mains'), CLASS_ID, { currentUses: 5 })
    sheet = buildSheet('Paladin', 5, { features: [layOnHands] })
    const wrapper = await mountView()
    expect(rail(wrapper).querySelector('.reserve')!.textContent).toContain('20 / 25')
    expect(rail(wrapper).querySelector('.reserve [role="meter"]')).not.toBeNull()

    await openCard(wrapper, 'Imposition des mains')
    await click(drawer(wrapper), 'Ouvrir la réserve')
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('sur 25'))
    await click(dialog(), 'Dépenser')
    await vi.waitFor(() => expect(featurePuts.at(-1)).toEqual([{ featureId: layOnHands.featureId, currentUses: 6 }]))
  })

  it('une capacité à coût paie sa réserve depuis sa carte, et ne coûte rien quand la réserve est insuffisante', async () => {
    const ki = featureRow(named(moineFeatures, 'Ki'), CLASS_ID, { currentUses: 2 })
    const arts = featureRow({ name: 'Arts des ombres', description: '', levelRequired: 3, actionType: 'action', meta: { cost: { resource: 'ki', amount: 2 } } } as never, CLASS_ID)
    sheet = buildSheet('Moine', 5, { features: [ki, arts] })
    startCombat()
    const wrapper = await mountView()
    await vi.waitFor(() => expect(wrapper.find('.combat').exists()).toBe(true))

    await openCard(wrapper, 'Arts des ombres')
    expect(findButton(drawer(wrapper), 'Utiliser')!.textContent).toContain('2 ki')
    await click(drawer(wrapper), 'Utiliser')
    await vi.waitFor(() => expect(featurePuts.at(-1)).toEqual([{ featureId: ki.featureId, currentUses: 4 }]))
    await vi.waitFor(() => expect(wrapper.findAll('.combat__action')[0]!.attributes('aria-pressed')).toBe('true'))
    expect(findButton(drawer(wrapper), 'Utiliser')!.disabled).toBe(true)
  })
})

describe('Rage', () => {
  const rageSheet = (level: number, currentUses: number) => {
    const rage = featureRow(named(barbareFeatures, 'Rage'), CLASS_ID, { currentUses })
    sheet = buildSheet('Barbare', level, { features: [rage] })
    return rage
  }

  it('ne s\'active plus quand les utilisations sont épuisées', async () => {
    rageSheet(1, 2)
    const wrapper = await mountView()
    await openCard(wrapper, 'Rage')
    expect(findButton(drawer(wrapper), 'Activer')!.disabled).toBe(true)
  })

  it('niveau 20 : illimitée, l\'activer ne dépense rien', async () => {
    const rage = rageSheet(20, 0)
    const wrapper = await mountView()
    await openCard(wrapper, 'Rage')
    await click(drawer(wrapper), 'Activer')
    await vi.waitFor(() => expect(featurePuts).toEqual([[{ featureId: rage.featureId, active: true }]]))
  })
})

describe('concentration', () => {
  it('se rompt depuis le bandeau', async () => {
    sheet = buildSheet('Clerc', 3, { concentratingOn: 'Ténèbres' })
    const wrapper = await mountView()
    await click(rail(wrapper), 'Gérer la concentration')
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Ténèbres'))
    await click(dialog(), 'Rompre')
    expect(findButton(rail(wrapper), 'Gérer la concentration')).toBeUndefined()
  })
})

describe('classe lanceuse active', () => {
  it('le choix du grimoire change la colonne, et survit à un rechargement', async () => {
    const classes = [
      { classId: CLASS_ID, level: 5, isMain: true, class: { name: 'Clerc', hitDice: '1d8', ...classSpellcasting('Clerc') }, subclass: null },
      { classId: 12, level: 3, isMain: false, class: { name: 'Magicien', hitDice: '1d6', ...classSpellcasting('Magicien') }, subclass: null },
    ]
    sheet = buildSheet('Clerc', 5, { classes })
    const wrapper = await mountView('grimoire')
    expect(rail(wrapper).textContent).toContain('Magie · Clerc')

    await click(wrapper.get('.casters').element, 'Magicien')
    await vi.waitFor(() => expect(rail(wrapper).textContent).toContain('Magie · Magicien'))

    mounted.splice(0).forEach(w => w.unmount())
    const reloaded = await mountView()
    await vi.waitFor(() => expect(rail(reloaded).textContent).toContain('Magie · Magicien'))
  })
})

describe('personnage', () => {
  it('mène à la montée de niveau et ne montre le détail des scores que sur demande', async () => {
    sheet = buildSheet('Guerrier', 5)
    const wrapper = await mountView('character')
    expect(wrapper.text()).not.toContain('Base 16')
    await click(wrapper.element, 'Voir le détail')
    expect(wrapper.text()).toContain('Base 16')

    await click(wrapper.element, 'Monter de niveau')
    expect(navigateToMock).toHaveBeenCalledWith(`/characters/${SHEET_ID}/level-up`)
  })

  it('modifie les maîtrises sans descendre sous ce que donnent les règles', async () => {
    sheet = buildSheet('Guerrier', 5, { backgroundEffects: [{ type: 'skill_proficiency', value: { skill: 'athletics' } }] })
    const wrapper = await mountView('character')
    await click(wrapper.element, 'Modifier les maîtrises')
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Acrobaties'))

    const level = (skill: string, option: string) => [...dialog().querySelectorAll('.level')]
      .find(row => row.textContent?.includes(skill))!
      .querySelectorAll('button')
      .values().find(button => button.textContent?.trim() === option)!
    expect(level('Athlétisme', 'Aucune').disabled).toBe(true)
    level('Athlétisme', 'Expertise').click()
    await vi.waitFor(() => expect(proficiencyCalls).toEqual([
      { method: 'PUT', proficiencyType: 'skill', value: 'athletics', action: 'expertise' },
    ]))
    await nextTick()
    level('Athlétisme', 'Maîtrise').click()
    await vi.waitFor(() => expect(proficiencyCalls.at(-1)).toMatchObject({ method: 'DELETE', value: 'athletics' }))
  })
})

describe('jets de caractéristique', () => {
  const lastRoll = () => useState<{ label: string }[]>('dice-toasts').value[0]?.label

  it('le score, la sauvegarde et la compétence lancent chacun leur jet', async () => {
    sheet = buildSheet('Guerrier', 1)
    const wrapper = await mountView('character')
    const strength = wrapper.findAll('.tile').find(tile => tile.text().includes('Force'))!
    const labels: (string | undefined)[] = []
    for (const button of [strength.findAll('button')[0]!, strength.get('.tile__save'), wrapper.findAll('.skill').find(skill => skill.text().includes('Athlétisme'))!]) {
      useState('dice-toasts').value = []
      await button.trigger('click')
      await vi.waitFor(() => expect(lastRoll()).toBeDefined())
      labels.push(lastRoll())
    }
    expect(new Set(labels).size).toBe(3)
    expect(labels[0]).toContain('Force')
    expect(labels[2]).toContain('Athlétisme')
  })
})

describe('inventaire', () => {
  it('cherche un objet, recharge ses charges avec un jet saisi et garde ses notes', async () => {
    const wand = inventoryEntry(SHEET_ID, 2, 'Baguette de feu', 'equipment', { category: 'Baguette' })
    inventory = [
      inventoryEntry(SHEET_ID, 1, 'Corde', 'equipment', { category: 'Équipement' }),
      { ...wand, currentUses: 5, item: { ...wand.item, maxUses: 7, rechargeType: 'dawn', rechargeDice: '1d6+1' } },
    ]
    sheet = buildSheet('Guerrier', 5)
    const wrapper = await mountView('inventory')
    await wrapper.get('input[aria-label="Rechercher un objet"]').setValue('baguette')
    expect(wrapper.findAll('.item-row__name b').map(name => name.text())).toEqual(['Baguette de feu'])

    await wrapper.get('.item-row').trigger('click')
    await wrapper.get('input[aria-label="Résultat de 1d6+1"]').setValue('3')
    await click(wrapper.get('.recharge').element, 'Ajouter')
    await vi.waitFor(() => expect(inventoryPuts).toEqual([{ id: 2, currentUses: 2 }]))

    await wrapper.get('textarea[aria-label="Notes"]').setValue('Trouvée dans la crypte')
    await vi.waitFor(() => expect(inventoryPuts.at(-1)).toEqual({ id: 2, notes: 'Trouvée dans la crypte' }), { timeout: 2000 })
  })
})
