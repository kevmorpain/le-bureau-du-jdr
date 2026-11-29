import { describe, it, expect, vi, afterEach } from 'vitest'
import { nextTick, reactive, ref } from 'vue'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import { clearNuxtData, useState } from '#app'
import SheetHitPointsWindow from '../../app/components/sheet/SheetHitPointsWindow.vue'
import SheetConcentrationWindow from '../../app/components/sheet/SheetConcentrationWindow.vue'
import SheetDeathSavesWindow from '../../app/components/sheet/SheetDeathSavesWindow.vue'
import SheetRestWindow from '../../app/components/sheet/SheetRestWindow.vue'
import SheetEffectsWindow from '../../app/components/sheet/SheetEffectsWindow.vue'

const SHEET_ID = 9501
const URL = `/api/character_sheets/${SHEET_ID}`

let inventory: unknown[] = []
registerEndpoint(`${URL}/inventory`, () => inventory)
registerEndpoint(`${URL}/backgrounds`, () => [])
registerEndpoint(`${URL}/spells`, () => [])
const restBodies: Record<string, unknown>[] = []
registerEndpoint(`${URL}/rest`, {
  method: 'POST',
  handler: async (event) => {
    restBodies.push(await readBody(event))
    return { success: true, rechargedItems: [] }
  },
})

// Niveau 3, CON 10 : 20 PV de base, aucun modificateur.
const sheet = (over: Record<string, unknown> = {}) => reactive({
  id: SHEET_ID,
  name: 'Ambroise',
  hpBase: 20,
  currentHp: 20,
  temporaryHp: 0,
  exhaustionLevel: 0,
  deathSaveSuccesses: 0,
  deathSaveFailures: 0,
  concentratingSpellId: null,
  concentratingOn: null,
  currentHitDie: null,
  baseAbilityScores: [],
  classes: [{ classId: 1, level: 3, isMain: true, class: { name: 'Occultiste', hitDice: '1d8' } }],
  features: [],
  proficiencyOverrides: [],
  abilityScoreImprovements: [],
  temporaryEffects: [],
  species: null,
  ...over,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any) as any

const body = () => document.body
const dialogText = () => body().querySelector('[role="dialog"]')?.textContent ?? ''
const visibleText = (b: HTMLElement) => Array.from(b.childNodes)
  .filter(n => n.nodeType === Node.TEXT_NODE || (n instanceof HTMLElement && n.getAttribute('aria-hidden') !== 'true'))
  .map(n => n.textContent).join('').trim()
const buttonOf = (label: string) =>
  Array.from(body().querySelectorAll('button')).find(b => b.getAttribute('aria-label') === label || visibleText(b) === label) as HTMLButtonElement | undefined
const inputOf = (label: string, index = 0) => body().querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)[index]!
const type = (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  element.value = value
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input'))
}
const click = async (label: string) => {
  await vi.waitFor(() => expect(buttonOf(label)).toBeDefined())
  buttonOf(label)!.click()
  await nextTick()
}

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  mounted.splice(0).forEach(w => w.unmount())
  useState(`concentration-checks-${SHEET_ID}`).value = []
  localStorage.clear()
})

const mount = async (component: unknown, props: Record<string, unknown>, slots: Record<string, unknown> = { spellcasting: {}, pact_magic: {} }) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrapper = await mountSuspended(component as any, {
    props,
    global: { provide: { spellSlots: ref(slots) } },
  })
  mounted.push(wrapper)
  await vi.waitFor(() => expect(body().querySelector('[role="dialog"]')).not.toBeNull())
  return wrapper
}

describe('fenêtre des points de vie', () => {
  it('dégâts par type : la résistance divise la ligne concernée', async () => {
    const s = sheet({
      temporaryEffects: [{ id: 1, name: 'Protection contre le poison', active: true, effects: [{ type: 'damage_resistance', value: { damageType: 'poison' } }] }],
    })
    await mount(SheetHitPointsWindow, { characterSheet: s, open: true })

    type(inputOf('Dégâts'), '9')
    await click('Autre type de dégâts, même coup')
    type(inputOf('Dégâts', 1), '7')
    type(inputOf('Type de dégâts', 1), 'poison')
    await vi.waitFor(() => expect(dialogText()).toContain('Résistance (poison) : 7 → 3'))
    await click('Appliquer')

    expect(s.currentHp).toBe(8)
  })

  it('deux sources : un jet de concentration par source, puis « Raté » rompt la concentration', async () => {
    const s = sheet({ concentratingOn: 'Ténèbres' })
    await mount(SheetHitPointsWindow, { characterSheet: s, open: true })

    type(inputOf('Dégâts'), '4')
    await click('Autre source de dégâts')
    type(inputOf('Dégâts', 1), '6')
    await vi.waitFor(() => expect(dialogText()).toContain('Source 2'))
    await click('Appliquer')
    expect(s.currentHp).toBe(10)

    mounted.splice(0).forEach(w => w.unmount())
    await mount(SheetConcentrationWindow, { characterSheet: s })
    expect(dialogText()).toContain('Les 4 dégâts reçus')
    await click('Réussi')
    await vi.waitFor(() => expect(dialogText()).toContain('Les 6 dégâts reçus'))
    await click('Raté')

    expect(s.concentratingOn).toBeNull()
  })

  it('des dégâts absorbés par les PV temporaires demandent quand même le jet, au DD des dégâts complets', async () => {
    const s = sheet({ temporaryHp: 30, concentratingOn: 'Ténèbres' })
    await mount(SheetHitPointsWindow, { characterSheet: s, open: true })

    type(inputOf('Dégâts'), '24')
    await vi.waitFor(() => expect(dialogText()).toContain('jet de sauvegarde de Constitution, DD 12'))
    await click('Appliquer')
    expect(s).toMatchObject({ currentHp: 20, temporaryHp: 6 })

    mounted.splice(0).forEach(w => w.unmount())
    await mount(SheetConcentrationWindow, { characterSheet: s })
    expect(dialogText()).toContain('Les 24 dégâts reçus')
  })

  it('soins : remettent les jets contre la mort à zéro', async () => {
    const s = sheet({ currentHp: 0, deathSaveFailures: 2 })
    await mount(SheetHitPointsWindow, { characterSheet: s, open: true, initialMode: 'heal' })

    type(inputOf('PV récupérés'), '5')
    await click('Appliquer')

    expect(s).toMatchObject({ currentHp: 5, deathSaveFailures: 0 })
  })

  it('modifier le maximum enregistre l\'écart, garde le maximum initial et plafonne les PV', async () => {
    const s = sheet()
    await mount(SheetHitPointsWindow, { characterSheet: s, open: true })

    await click('Modifier le maximum')
    await vi.waitFor(() => expect(inputOf('Maximum')).toBeDefined())
    expect(dialogText()).not.toContain('Maximum modifié')
    type(inputOf('Maximum'), '17')
    await vi.waitFor(() => expect(dialogText()).toContain('Maximum modifié17'))
    expect(dialogText()).toContain('Maximum initial20')
    await click('Enregistrer')

    expect(s).toMatchObject({ hpBase: 20, hpAdjustment: -3, currentHp: 17 })
    await vi.waitFor(() => expect(dialogText()).toContain('initial 20, modification -3'))
  })

  it('revenir au maximum initial remet l\'écart à zéro', async () => {
    const s = sheet({ hpAdjustment: 4 })
    await mount(SheetHitPointsWindow, { characterSheet: s, open: true })

    await click('Modifier le maximum')
    await click('Revenir au maximum initial')
    await click('Enregistrer')

    expect(s.hpAdjustment).toBe(0)
  })
})

describe('fenêtre des jets contre la mort', () => {
  it('un 20 naturel saisi à la main ramène à 1 PV', async () => {
    const s = sheet({ currentHp: 0, deathSaveFailures: 1 })
    await mount(SheetDeathSavesWindow, { characterSheet: s, open: true })

    await click('Saisir le d20 à la main')
    type(inputOf('d20 obtenu'), '20')
    await click('Valider')

    expect(s).toMatchObject({ currentHp: 1, deathSaveFailures: 0 })
  })
})

describe('fenêtre de repos', () => {
  it('repos court : les dés de vie saisis soignent et quittent les dés restants', async () => {
    restBodies.length = 0
    const s = sheet({ currentHp: 6 })
    await mount(SheetRestWindow, { characterSheet: s, open: true })

    await click('Saisir les jets à la main')
    const dice = () => Array.from(body().querySelectorAll<HTMLButtonElement>('button[aria-label^="Dé de vie d8"]'))
    dice()[0]!.click()
    await nextTick()
    dice()[1]!.click()
    await nextTick()
    type(inputOf('Résultat du dé 1'), '5')
    type(inputOf('Résultat du dé 2'), '3')
    await vi.waitFor(() => expect(dialogText()).toContain('PV 6 → 14'))
    await click('Terminer le repos court')

    await vi.waitFor(() => expect(s.currentHp).toBe(14))
    expect(s.currentHitDie).toEqual([{ die: '8', count: 1 }])
    expect(restBodies[0]).toMatchObject({ type: 'short', hitDiceSpent: [{ die: '8', count: 1, healAmount: 5 }, { die: '8', count: 1, healAmount: 3 }] })
  })

  it('repos long : le récapitulatif annonce les dés de vie rendus', async () => {
    const s = sheet({ currentHp: 6, currentHitDie: [{ die: '8', count: 0 }] })
    await mount(SheetRestWindow, { characterSheet: s, open: true })

    await click('Repos long')
    await vi.waitFor(() => expect(dialogText()).toContain('Ce que le repos long rétablit'))
    expect(dialogText()).toContain('Dés de vie · d8')
    expect(dialogText()).toContain('PV 6 → 20')
  })

  it('aube : les charges rechargées aux dés se saisissent à la main et partent au serveur', async () => {
    restBodies.length = 0
    clearNuxtData()
    inventory = [{
      id: 70, characterSheetId: SHEET_ID, itemId: 800, quantity: 1, equipped: false, magicBonus: 0, currentUses: 3, notes: null,
      usingTwoHanded: false, attuned: false, isPactWeapon: false,
      item: { id: 800, name: 'Masse terrifiante', itemType: 'equipment', properties: { category: 'wondrous' }, effects: [], maxUses: 3, rechargeType: 'dawn', rechargeDice: '1d3' },
    }]
    try {
      await mount(SheetRestWindow, { characterSheet: sheet(), open: true })
      await click('Aube')
      await vi.waitFor(() => expect(dialogText()).toContain('Masse terrifiante'))
      expect(buttonOf('Passer l\'aube')!.disabled).toBe(false)

      await click('Saisir les jets à la main')
      expect(buttonOf('Passer l\'aube')!.disabled).toBe(true)
      type(inputOf('Charges rendues : Masse terrifiante (1d3)'), '2')
      await click('Passer l\'aube')

      await vi.waitFor(() => expect(restBodies).toHaveLength(1))
      expect(restBodies[0]).toMatchObject({ type: 'dawn', rechargeRolls: [{ inventoryId: 70, rolled: 2 }] })
    } finally {
      inventory = []
      clearNuxtData()
    }
  })

  it('repos long : les emplacements dépensés reviennent, ceux des points de sorcellerie disparaissent', async () => {
    const s = sheet()
    const slots = { spellcasting: { 1: { max: 4, current: 2 }, 2: { max: 3, current: 0 }, 3: { max: 4, current: 1, created: 1 } }, pact_magic: {} }
    await mount(SheetRestWindow, { characterSheet: s, open: true }, slots)

    await click('Repos long')
    const cells = (label: string) => Array.from(body().querySelectorAll(`[aria-label="${label}"] [data-state]`)).map(c => c.getAttribute('data-state'))
    await vi.waitFor(() => expect(cells('Niveau 1')).toEqual(['filled', 'filled', 'regained', 'regained']))
    expect(cells('Niveau 2')).toEqual(['regained', 'regained', 'regained'])
    expect(cells('Niveau 3')).toEqual(['filled', 'regained', 'regained'])
  })
})

describe('fenêtre des états et effets', () => {
  it('un état touché s’active et se retire de la liste des actifs', async () => {
    const s = sheet()
    await mount(SheetEffectsWindow, { characterSheet: s, open: true })

    await click('Empoisonné')
    await vi.waitFor(() => expect(dialogText()).toContain('Empoisonné · ce qui s\'applique'))
    expect(dialogText()).toContain('La fiche applique d\'elle-même')
    await click('Retirer')
    await vi.waitFor(() => expect(dialogText()).toContain('Aucun état ni effet actif.'))
  })

  it('un effet désactivé reste dans la fenêtre : il se modifie, se réactive avec sa durée, et se retire', async () => {
    const s = sheet({
      temporaryEffects: [{ id: 3, name: 'Malédiction', active: false, effects: [{ type: 'armor_class_bonus', value: { amount: -1 } }], countdown: { rounds: 5, remaining: 0 } }],
    })
    await mount(SheetEffectsWindow, { characterSheet: s, open: true })
    expect(dialogText()).toContain('durée terminée')

    await click('Modifier')
    await vi.waitFor(() => expect(inputOf('Nom')).toBeDefined())
    type(inputOf('Nom'), 'Malédiction de la crypte')
    await click('Enregistrer')
    expect(s.temporaryEffects).toHaveLength(1)
    expect(s.temporaryEffects[0]).toMatchObject({ id: 3, name: 'Malédiction de la crypte', active: false })

    await click('Réactiver')
    expect(s.temporaryEffects[0]).toMatchObject({ active: true, countdown: { remaining: 5 } })
    await click('Désactiver')
    expect(s.temporaryEffects[0].active).toBe(false)
    await click('Retirer')
    expect(s.temporaryEffects).toEqual([])
  })

  it('un effet chiffré s’ajoute à la fiche', async () => {
    const s = sheet()
    await mount(SheetEffectsWindow, { characterSheet: s, open: true })

    await click('Effet')
    type(inputOf('Nom'), 'Bouclier de la foi')
    await click('Bonus à la CA')
    type(inputOf('Bonus'), '2')
    await click('Ajouter l\'effet')

    expect(s.temporaryEffects).toMatchObject([{ name: 'Bouclier de la foi', active: true, effects: [{ type: 'armor_class_bonus', value: { amount: 2 } }] }])
  })
})
