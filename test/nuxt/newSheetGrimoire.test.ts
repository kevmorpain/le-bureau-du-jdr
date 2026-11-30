import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { getQuery, readBody } from 'h3'
import { clearNuxtData, clearNuxtState } from '#app'
import NewSheetPage from '../../app/pages/characters/[id]/index.vue'
import { spells as spellSeeds } from '../../server/db/seeds/data/spells'
import { abilityScores } from '../fixtures/classSheet'
import { classSpellcasting } from '../fixtures/spellcasting'
import { enqueueMutation } from '../../app/utils/offlineQueue'

mockNuxtImport('navigateTo', () => vi.fn())

const SHEET_ID = 9406
const URL = `/api/character_sheets/${SHEET_ID}`
const CLERIC_ID = 2
const DOMAIN = { id: 20, name: 'Domaine factice', spellRules: null }

const catalogSpell = (name: string, id: number) => ({ ...spellSeeds.find(spell => spell.name === name)!, id, school: { name: 'Evocation' } })

const BLESS = catalogSpell('Bénédiction', 901)
const DETECT = catalogSpell('Détection de la magie', 902)
const SACRED_FLAME = catalogSpell('Flamme sacrée', 903)
const CURE = catalogSpell('Soins', 904)
const GUIDANCE = catalogSpell('Assistance', 905)
const MAGIC_MISSILE = catalogSpell('Projectile magique', 906)

const characterSpell = (spell: ReturnType<typeof catalogSpell>, over: Record<string, unknown> = {}) => ({
  characterSheetId: SHEET_ID,
  spellId: spell.id,
  classId: CLERIC_ID,
  isKnown: true,
  isPrepared: false,
  alwaysPrepared: false,
  source: null,
  spell,
  ...over,
})

// Made-up private content, with a class of the same name as the public one.
const PRIVATE_CLERIC_ID = 92
const PACK_ID = 9
const PRIVATE_LISTED = { ...catalogSpell('Soins', 951), name: 'Sort listé factice', packId: PACK_ID }
const PRIVATE_UNLISTED = { ...catalogSpell('Détection de la magie', 952), name: 'Sort sans liste factice', packId: PACK_ID }

let hasPrivateContent: boolean
let isPrivateCleric: boolean
const privateQueries: Record<string, unknown>[] = []
let subclass: typeof DOMAIN | null
let ownedSpells: ReturnType<typeof characterSpell>[]
const spellPuts: unknown[] = []
const spellDeletes: unknown[] = []

registerEndpoint(URL, () => ({
  id: SHEET_ID,
  name: 'Ambroise',
  ruleset: '5',
  updatedAt: '2026-11-27T10:00:00.000Z',
  hpBase: 24,
  currentHp: 24,
  temporaryHp: 0,
  exhaustionLevel: 0,
  deathSaveSuccesses: 0,
  deathSaveFailures: 0,
  concentratingSpellId: null,
  concentratingOn: null,
  baseAbilityScores: abilityScores({ wis: 16 }),
  backgroundId: 30,
  classes: [{
    classId: isPrivateCleric ? PRIVATE_CLERIC_ID : CLERIC_ID,
    level: 3,
    isMain: true,
    class: { id: isPrivateCleric ? PRIVATE_CLERIC_ID : CLERIC_ID, packId: isPrivateCleric ? PACK_ID : null, name: 'Clerc', hitDice: '1d8', ...classSpellcasting('Clerc') },
    subclass,
  }],
  features: [],
  spellSlots: [{ slotType: 'spellcasting', slotLevel: 1, total: 4, used: 1, created: 0 }],
  proficiencyOverrides: [],
  abilityScoreImprovements: [],
  temporaryEffects: [],
  species: null,
  preferences: null,
  owner: { id: 1, name: 'PM', preferences: null },
}))
registerEndpoint(URL, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint(`${URL}/spells`, () => ownedSpells)
registerEndpoint(`${URL}/spells`, {
  method: 'PUT',
  handler: async (event) => {
    const body = await readBody(event) as { spellId: number }[]
    spellPuts.push(body)
    for (const { spellId } of body) {
      if (!ownedSpells.some(cs => cs.spellId === spellId)) {
        const spell = [GUIDANCE, MAGIC_MISSILE, PRIVATE_LISTED, PRIVATE_UNLISTED].find(candidate => candidate.id === spellId)!
        ownedSpells = [...ownedSpells, characterSpell(spell)]
      }
    }
    return { ok: true }
  },
})
registerEndpoint(`${URL}/spells`, {
  method: 'DELETE',
  handler: async (event) => {
    const body = await readBody(event) as { spellId: number }
    spellDeletes.push(body)
    ownedSpells = ownedSpells.filter(cs => cs.spellId !== body.spellId)
    return { ok: true }
  },
})
// The catalogue answers a class's spells when asked for one class.
registerEndpoint('/api/spells', (event) => {
  const { className, subclassId } = getQuery(event)
  const all = [BLESS, DETECT, SACRED_FLAME, CURE, GUIDANCE, MAGIC_MISSILE]
  if (className === 'Clerc' && subclassId === String(DOMAIN.id)) return all
  return className === 'Clerc' ? all.filter(spell => spell !== MAGIC_MISSILE) : className ? [MAGIC_MISSILE] : all
})
registerEndpoint('/api/account/permissions', () => ({ canManageAccess: false, hasPrivateContent }))
registerEndpoint('/api/private-catalog/classes', () => [
  { id: CLERIC_ID, name: 'Clerc', packId: null, spellcastingType: 'full' },
  { id: PRIVATE_CLERIC_ID, name: 'Clerc', packId: PACK_ID, spellcastingType: 'points' },
  { id: 93, name: 'Classe factice sans magie', packId: PACK_ID, spellcastingType: 'none' },
])
registerEndpoint('/api/private-catalog/spells', (event) => {
  const query = getQuery(event)
  privateQueries.push(query)
  if (query.unlisted) return [PRIVATE_UNLISTED]
  if (query.classId === String(PRIVATE_CLERIC_ID)) return [PRIVATE_LISTED]
  return query.classId ? [GUIDANCE] : [GUIDANCE, MAGIC_MISSILE, PRIVATE_LISTED, PRIVATE_UNLISTED]
})
for (const part of ['inventory', 'backgrounds', 'spell_slots']) registerEndpoint(`${URL}/${part}`, () => [])
registerEndpoint(`${URL}/spell-slots`, { method: 'PUT', handler: async event => readBody(event) })
registerEndpoint('/api/items', () => [])

const mounted: { unmount: () => void }[] = []

beforeEach(() => {
  clearNuxtData()
  clearNuxtState(['content-access', 'content-access-status'])
  localStorage.clear()
  hasPrivateContent = false
  isPrivateCleric = false
  privateQueries.length = 0
  subclass = null
  ownedSpells = [
    characterSpell(BLESS, { isPrepared: true }),
    characterSpell(DETECT, { isPrepared: true }),
    characterSpell(SACRED_FLAME),
    characterSpell(CURE, { alwaysPrepared: true, isPrepared: true, source: 'feat' }),
  ]
  spellPuts.length = 0
  spellDeletes.length = 0
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

const mountGrimoire = async () => {
  const wrapper = await mountSuspended(NewSheetPage, { route: `/characters/${SHEET_ID}?view=grimoire` })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

type Wrapper = Awaited<ReturnType<typeof mountGrimoire>>

const labelOf = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim().replace(/^\+ ?/, '')
const dialog = () => document.body.querySelector('[role="dialog"]')!
const listedSpells = (wrapper: Wrapper) =>
  Object.fromEntries(wrapper.findAll('section.group').map(group => [group.attributes('aria-label'), group.findAll('.spell-row b').map(name => name.text())]))
const openSpell = async (wrapper: Wrapper, name: string) => {
  await wrapper.findAll('.spell-row').find(row => row.text().includes(name))!.trigger('click')
  await flushPromises()
  return wrapper.get('aside.drawer')
}
const clickAction = async (wrapper: Wrapper, label: string) => {
  await wrapper.get('aside.drawer').findAll('button').find(button => labelOf(button.text()).startsWith(label))!.trigger('click')
  await flushPromises()
}

describe('nouvelle fiche — vue Grimoire', () => {
  it('montre la classe lanceuse, les sorts préparés et les sorts groupés par niveau', async () => {
    const wrapper = await mountGrimoire()

    const casters = wrapper.get('.casters')
    expect(casters.text()).toContain('Clerc')
    expect(casters.text()).toContain('Sagesse')
    expect(casters.get('tbody').text()).toMatch(/13\s*\+5/)
    expect(casters.text()).toMatch(/Sorts préparés : 2 sur \d/)
    expect(listedSpells(wrapper)).toEqual({
      'Tours de magie': ['Flamme sacrée'],
      'Niveau 1': ['Bénédiction', 'Détection de la magie', 'Soins'],
    })
  })

  it('les filtres Concentration et Rituel se cumulent', async () => {
    const wrapper = await mountGrimoire()

    const chip = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!
    await chip('Rituel').trigger('click')
    expect(listedSpells(wrapper)).toEqual({ 'Niveau 1': ['Détection de la magie'] })
    await chip('Rituel').trigger('click')
    await chip('Concentration').trigger('click')
    expect(listedSpells(wrapper)['Niveau 1']).toEqual(['Bénédiction', 'Détection de la magie'])
  })

  it('le tiroir montre la source et le statut, et ne plus préparer met à jour le compte', async () => {
    const wrapper = await mountGrimoire()

    let drawer = await openSpell(wrapper, 'Détection de la magie')
    expect(drawer.text()).toContain('Préparé')
    expect(drawer.text()).toContain('Lancer en rituel')
    await clickAction(wrapper, 'Ne plus préparer')

    await vi.waitFor(() => expect(spellPuts).toEqual([[{ spellId: 902, isKnown: true, isPrepared: false }]]))
    drawer = wrapper.get('aside.drawer')
    expect(drawer.text()).toContain('Non préparé')
    expect(wrapper.get('.casters').text()).toContain('Sorts préparés : 1 sur')

    drawer = await openSpell(wrapper, 'Soins')
    expect(drawer.text()).toContain('Don')
    expect(drawer.text()).toContain('Toujours préparé')
    expect(drawer.findAll('button').map(button => labelOf(button.text()))).not.toContain('Retirer du grimoire')
  })

  it('retirer un sort passe par une confirmation et l\'efface de la liste', async () => {
    const wrapper = await mountGrimoire()

    await openSpell(wrapper, 'Bénédiction')
    await clickAction(wrapper, 'Retirer du grimoire')
    await vi.waitFor(() => expect(dialog().textContent).toContain('Bénédiction quitte le grimoire.'))
    expect(spellDeletes).toEqual([])

    Array.from(dialog().querySelectorAll('button')).find(button => labelOf(button.textContent) === 'Retirer')!.click()
    await vi.waitFor(() => expect(spellDeletes).toEqual([{ spellId: 901 }]))
    expect(listedSpells(wrapper)['Niveau 1']).toEqual(['Détection de la magie', 'Soins'])
  })

  it('l\'ajout de sort filtre d\'abord sur la classe du personnage, et un sort ajouté se reprend', async () => {
    const wrapper = await mountGrimoire()

    await wrapper.findAll('button').find(button => labelOf(button.text()) === 'Ajouter un sort')!.trigger('click')
    await vi.waitFor(() => expect(dialog().querySelectorAll('.result').length).toBe(5))
    const names = () => Array.from(dialog().querySelectorAll('.result__name')).map(name => labelOf(name.textContent).replace(/^[ABR] /, ''))
    expect(names()).not.toContain('Projectile magique')
    expect(dialog().querySelectorAll('.result--owned')).toHaveLength(4)

    const guidance = () => Array.from(dialog().querySelectorAll('.result')).find(row => row.textContent?.includes('Assistance'))!
    guidance().querySelector('input')!.click()
    await vi.waitFor(() => expect(dialog().textContent).toContain('1 sort ajouté pendant cette visite'))
    expect(spellPuts).toEqual([[{ spellId: 905, classId: CLERIC_ID, isKnown: true, isPrepared: false }]])
    await vi.waitFor(() => expect(listedSpells(wrapper)['Tours de magie']).toContain('Assistance'))

    guidance().querySelector('input')!.click()
    await vi.waitFor(() => expect(spellDeletes).toEqual([{ spellId: 905 }]))
    await vi.waitFor(() => expect(listedSpells(wrapper)['Tours de magie']).not.toContain('Assistance'))

    Array.from(dialog().querySelectorAll<HTMLButtonElement>('[aria-label="Classe"] button')).find(button => button.textContent?.trim() === 'Clerc')!.click()
    await vi.waitFor(() => expect(names()).toContain('Projectile magique'))
  })

  it('the class list of the add window includes the spells of the character\'s subclass', async () => {
    subclass = DOMAIN
    const wrapper = await mountGrimoire()
    await wrapper.findAll('button').find(button => labelOf(button.text()) === 'Ajouter un sort')!.trigger('click')
    await vi.waitFor(() => expect(dialog().querySelectorAll('.result').length).toBe(6))
    expect(dialog().textContent).toContain('Projectile magique')
  })

  it('sur téléphone, la liste et l\'aperçu d\'un sort alternent : toucher un sort l\'ouvre, « Retour à la liste » y revient', async () => {
    const wrapper = await mountGrimoire()

    await wrapper.findAll('button').find(button => labelOf(button.text()) === 'Ajouter un sort')!.trigger('click')
    await vi.waitFor(() => expect(dialog().querySelectorAll('.result').length).toBe(5))
    const catalog = () => dialog().querySelector('.catalog')!
    const guidance = () => Array.from(dialog().querySelectorAll('.result')).find(row => row.textContent?.includes('Assistance'))!
    expect(catalog().classList).not.toContain('catalog--preview')

    guidance().querySelector('input')!.click()
    await vi.waitFor(() => expect(dialog().textContent).toContain('1 sort ajouté pendant cette visite'))
    expect(catalog().classList).not.toContain('catalog--preview')

    guidance().querySelector<HTMLButtonElement>('.result__body')!.click()
    await vi.waitFor(() => expect(catalog().classList).toContain('catalog--preview'))
    expect(dialog().querySelector('.preview__name')?.textContent?.trim()).toBe('Assistance')

    Array.from(dialog().querySelectorAll<HTMLButtonElement>('.preview button')).find(button => labelOf(button.textContent) === 'Retour à la liste')!.click()
    await vi.waitFor(() => expect(catalog().classList).not.toContain('catalog--preview'))
  })
})

describe('adding a private spell to the sheet', () => {
  const openWindow = async () => {
    const wrapper = await mountGrimoire()
    await wrapper.findAll('button').find(button => labelOf(button.text()) === 'Ajouter un sort')!.trigger('click')
    await vi.waitFor(() => expect(dialog()).not.toBeNull())
    return wrapper
  }
  const names = () => Array.from(dialog().querySelectorAll('.result__name')).map(name => labelOf(name.textContent).replace(/^[ABR] /, ''))
  const listChips = () => Array.from(dialog().querySelectorAll<HTMLButtonElement>('[aria-label="Classe"] button'))
  const clickChip = async (label: string) => {
    listChips().find(chip => labelOf(chip.textContent) === label)!.click()
    await flushPromises()
  }
  const add = (name: string) => Array.from(dialog().querySelectorAll('.result')).find(row => row.textContent?.includes(name))!.querySelector('input')!.click()

  it('shows nothing private without access, and asks for none of it', async () => {
    await openWindow()
    await vi.waitFor(() => expect(names()).toContain('Assistance'))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(listChips().map(chip => labelOf(chip.textContent))).not.toContain('Sans liste de classe')
    expect(dialog().textContent).not.toMatch(/factice|Privé/)
    expect(privateQueries).toEqual([])
  })

  it('opens on the list of the private class, not on that of its public homonym', async () => {
    hasPrivateContent = true
    isPrivateCleric = true
    await openWindow()
    await vi.waitFor(() => expect(names()).toEqual(['Sort listé factice']))
    expect(privateQueries).toContainEqual({ classId: String(PRIVATE_CLERIC_ID), backgroundId: '30' })
    expect(listChips().map(chip => labelOf(chip.textContent))).toEqual(expect.arrayContaining(['Clerc', 'Clerc · Privé', 'Sans liste de classe']))
    expect(listChips().some(chip => chip.textContent?.includes('sans magie'))).toBe(false)

    await clickChip('Clerc · Privé')
    await clickChip('Clerc')
    await vi.waitFor(() => expect(names()).toEqual(['Assistance']))
    // It is not a class of the character: its background adds nothing to that list.
    expect(privateQueries).toContainEqual({ classId: String(CLERIC_ID) })
  })

  it('adds a spell that is in no list, and filters the rituals', async () => {
    hasPrivateContent = true
    isPrivateCleric = true
    const wrapper = await openWindow()
    await vi.waitFor(() => expect(names()).toEqual(['Sort listé factice']))
    await clickChip('Clerc · Privé')
    await vi.waitFor(() => expect(names()).toHaveLength(4))
    Array.from(dialog().querySelectorAll('label')).find(label => labelOf(label.textContent) === 'Rituel')!.querySelector('input')!.click()
    await vi.waitFor(() => expect(names()).toEqual(['Sort sans liste factice']))

    await clickChip('Sans liste de classe')
    await vi.waitFor(() => expect(privateQueries).toContainEqual({ unlisted: '1' }))
    await vi.waitFor(() => expect(names()).toEqual(['Sort sans liste factice']))
    add('Sort sans liste factice')
    await vi.waitFor(() => expect(spellPuts).toEqual([[{ spellId: 952, classId: PRIVATE_CLERIC_ID, isKnown: true, isPrepared: false }]]))
    await vi.waitFor(() => expect(Object.values(listedSpells(wrapper)).flat()).toContain('Sort sans liste factice'))
  })

  it('never queues a private spell: changes that wait must be sent first', async () => {
    hasPrivateContent = true
    await openWindow()
    await vi.waitFor(() => expect(listChips().length).toBeGreaterThan(8))
    await clickChip('Sans liste de classe')
    await vi.waitFor(() => expect(names()).toContain('Sort sans liste factice'))
    enqueueMutation({ id: 'pending', ts: 1, characterId: SHEET_ID, endpoint: '/api/unknown', method: 'PUT' })
    const before = localStorage.getItem(`char:${SHEET_ID}:syncQueue`)

    add('Sort sans liste factice')
    await vi.waitFor(() => expect(dialog().textContent).toContain('ne s\'ajoute qu\'en ligne'))
    expect(localStorage.getItem(`char:${SHEET_ID}:syncQueue`)).toBe(before)
    expect(spellPuts).toEqual([])
  })
})
