import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, provide, ref, Suspense, type Component, type Ref } from 'vue'
import { createClient, type Client } from '@libsql/client'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { flushPromises } from '@vue/test-utils'
import { createError, getQuery, readBody } from 'h3'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { clearNuxtData, clearNuxtState } from '#app'
import FeatCards from '../../app/components/character_builder/FeatCards.vue'
import SpellCardBuilder from '../../app/components/character_builder/SpellCardBuilder.vue'
import StepBackground from '../../app/components/character_builder/StepBackground.vue'
import StepClass from '../../app/components/character_builder/StepClass.vue'
import StepFeats from '../../app/components/character_builder/StepFeats.vue'
import StepRace from '../../app/components/character_builder/StepRace.vue'
import StepSpells from '../../app/components/character_builder/StepSpells.vue'
import LevelUpStepAsi from '../../app/components/level_up/LevelUpStepAsi.vue'
import LevelUpStepClass from '../../app/components/level_up/LevelUpStepClass.vue'
import LevelUpStepFeatures from '../../app/components/level_up/LevelUpStepFeatures.vue'
import LevelUpStepSpells from '../../app/components/level_up/LevelUpStepSpells.vue'
import NewCharacterPage from '../../app/pages/characters/new.vue'
import { useCharacterAbilities } from '../../app/composables/character/useCharacterAbilities'
import { useCharacterBuilder } from '../../app/composables/useCharacterBuilder'
import { useAbilityEffectInputs } from '../../app/composables/useCharacterSheet'
import { useContentAccess } from '../../app/composables/useContentAccess'
import { levelUpSheetKey, useLevelUp, type CharacterSheetWithASI } from '../../app/composables/useLevelUp'
import * as schema from '../../server/db/schema'
import { buildCatalog } from '../../server/utils/catalog'
import {
  loadBackgrounds, loadClasses, loadClassFeatures, loadFeats, loadFeatureOptions, loadInvocations, loadItems, loadSpecies,
  loadSpeciesLineages, loadSpells,
} from '../../server/utils/catalogSources'
import { CharacterValidationError, createCharacter, createCharacterSchema } from '../../server/utils/characterCreate'
import { characterLevelUp, levelUpSchema } from '../../server/utils/characterLevelUp'
import { loadCharacterSheet } from '../../server/utils/characterSheetLoader'
import { loadContentPack, previewContentPack } from '../../server/utils/contentPackLoader'
import { loadUserPackIds, type PackIds } from '../../server/utils/contentPacks'
import { loadPrivateDetails, loadPrivateSpells } from '../../server/utils/privateCatalog'
import { loadSheetSpells } from '../../server/utils/sheetSpells'
import { createFeature } from '../fixtures/contentPack'
import { enforceD1Limits } from '../fixtures/d1Limits'
import { createFakeD1 } from '../fixtures/fakeD1'
import { replayMigrations } from '../fixtures/migrations'
import { createOriginPack } from '../fixtures/originPack'

// The wizards against the real loaders and the real validations, with made-up content only. The private class, its
// subclass and an item all share their name with public ones.

const formattedText = (key: string) => `**Texte ${key}**\n\n- Point de Texte ${key}`

const MEMBER = 1
const PUBLIC_CLASS = 1
const PUBLIC_SUBCLASS = 40
const CLASS_NAME = 'Barde'
const SUBCLASS_NAME = 'Sous-classe homonyme'
const ITEM_NAME = 'Objet homonyme'

let client: Client
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any
let packId: number
let requests: string[]
let payloads: Record<string, unknown>[]
let isServerDown: boolean
let isAccessDown: boolean
let areListsDown: boolean

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loader = (query: Record<string, any>, packIds: PackIds, id: number) => Promise<unknown>
const LOADERS: Record<string, Loader> = {
  // Private rows first: a lookup by name that takes the first match would find them.
  'classes': async (_query, packIds) => (await loadClasses(db, '5', false, packIds)).toReversed(),
  'species': async (_query, packIds) => (await loadSpecies(db, '5', false, packIds)).toReversed(),
  'backgrounds': async (_query, packIds) => (await loadBackgrounds(db, undefined, '5', false, packIds)).toReversed(),
  'feats': (_query, packIds) => loadFeats(db, '5', false, packIds),
  'invocations': (_query, packIds) => loadInvocations(db, '5', false, packIds),
  'class-features': (_query, packIds) => loadClassFeatures(db, '5', packIds),
  'progressions': (_query, packIds) => buildCatalog(db, { featIds: packIds.length ? 'all' : [], packIds }),
  'feature-options': ({ ids }, packIds) => loadFeatureOptions(db, String(ids ?? '').split(',').filter(Boolean).map(Number), packIds),
  'items': (_query, packIds) => loadItems(db, { packIds }),
}
const respond = (path: string, load: () => Promise<unknown>) => {
  requests.push(path)
  const isAccess = path === '/api/account/permissions'
  if (isServerDown || (isAccess ? isAccessDown : areListsDown)) throw createError({ statusCode: 503 })
  return load()
}
for (const [path, load] of Object.entries(LOADERS)) {
  const publicPath = path === 'items' ? '/api/items' : `/api/catalog/${path}`
  registerEndpoint(publicPath, event => respond(publicPath, () => load(getQuery(event), [], 0)))
  registerEndpoint(`/api/private-catalog/${path}`, event =>
    respond(`/api/private-catalog/${path}`, async () => load(getQuery(event), await loadUserPackIds(db, MEMBER), 0)))
}
// These endpoints take no parameter in their path.
for (let id = 1; id <= 60; id++) {
  registerEndpoint(`/api/catalog/species/${id}`, () => respond('/api/catalog/species/:id', () => loadSpeciesLineages(db, id)))
  registerEndpoint(`/api/private-catalog/species/${id}`, () => respond('/api/private-catalog/species/:id', async () =>
    loadSpeciesLineages(db, id, false, await loadUserPackIds(db, MEMBER))))
}
registerEndpoint('/api/spells', event => respond('/api/spells', () => loadSpells(db, getQuery(event))))
registerEndpoint('/api/private-catalog/spells', event => respond('/api/private-catalog/spells', async () => {
  const { classId, subclassId, backgroundId, unlisted } = getQuery(event)
  const toId = (value: unknown) => (value ? Number(value) : null)
  return loadPrivateSpells(db, {
    classId: toId(classId), subclassId: toId(subclassId), backgroundId: toId(backgroundId), isUnlisted: unlisted === '1',
    ruleset: '5', extended: false, packIds: await loadUserPackIds(db, MEMBER),
  })
}))
registerEndpoint('/api/private-catalog/details', () => respond('/api/private-catalog/details', async () => loadPrivateDetails(db, await loadUserPackIds(db, MEMBER))))
registerEndpoint('/api/account/permissions', () => respond('/api/account/permissions', async () =>
  ({ canManageAccess: false, hasPrivateContent: (await loadUserPackIds(db, MEMBER)).length > 0 })))

const asRefusal = async <T>(write: () => Promise<T>): Promise<T> => {
  try {
    return await write()
  } catch (error) {
    if (error instanceof CharacterValidationError) throw createError({ statusCode: 422, statusMessage: 'Refused', message: error.message })
    throw error
  }
}
registerEndpoint('/api/character_sheets', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    payloads.push(body)
    return asRefusal(() => createCharacter(db, createCharacterSchema.parse(body), MEMBER))
  },
})
registerEndpoint('/api/character_sheets/1/level-up', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    payloads.push(body)
    return asRefusal(() => characterLevelUp(db, 1, levelUpSchema.parse(body)))
  },
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const findId = async (table: any, key: string): Promise<number> =>
  (await db.select({ id: table.id }).from(table).where(and(eq(table.contentKey, key), eq(table.packId, packId))))[0].id
const featureId = (key: string) => findId(schema.features, key)
const spellId = (key: string) => findId(schema.spells, key)
const progressionId = async (key: string): Promise<number> =>
  (await db.select().from(schema.progression).where(eq(schema.progression.featureId, await featureId(key))))[0].id
const getCard = async (table: unknown, key: string) => `private-${await findId(table, key)}`
const revokeAccess = () => db.delete(schema.contentPackUsers)

const mounted: { unmount: () => void }[] = []
const mount = async (component: Component | null, setup: () => void) => {
  const wrapper = await mountSuspended(defineComponent({
    setup() {
      setup()
      return () => (component ? h(component) : h('div'))
    },
  }), { global: { stubs: { UTooltip: { template: '<div><slot /></div>' } } } })
  mounted.push(wrapper)
  return wrapper
}

const mountBuilder = async (component: Component | null = null, draft: Record<string, unknown> = {}) => {
  await useContentAccess().loadAccess()
  let builder!: ReturnType<typeof useCharacterBuilder>
  const wrapper = await mount(component, () => {
    builder = useCharacterBuilder()
    builder.resetBuilder()
    Object.assign(builder.state.value, draft)
  })
  await vi.waitFor(() => expect(builder.classCards.value.length).toBeGreaterThanOrEqual(12))
  await flushPromises()
  const findButton = (text: string) => wrapper.findAll('button').find(button => button.text().includes(text))
  const click = async (text: string) => {
    await vi.waitFor(() => expect(findButton(text), text).toBeDefined())
    await findButton(text)!.trigger('click')
    await flushPromises()
  }
  return { builder, wrapper, click, findButton }
}

const ABILITIES = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

/** A complete private character: every kind of choice that a pack can ask for. */
const createCompleteDraft = async () => ({
  name: 'Personnage factice', alignment: 'nn', level: 4, abilities: { ...ABILITIES }, hadPrivateContent: true,
  raceId: await getCard(schema.characterSpecies, 'fake-species'),
  subraceId: String(await findId(schema.speciesLineages, 'fake-lineage')),
  abilityScorePicks: { [await progressionId('species-scores')]: { str: 2, con: 1 } },
  classId: await getCard(schema.classes, 'fake-class'),
  subclass: SUBCLASS_NAME, subclassId: await findId(schema.subclasses, 'fake-subclass'),
  skills: ['arcana', 'nature'],
  backgroundId: await getCard(schema.backgrounds, 'fake-background'),
  featurePicks: {
    [await progressionId('options')]: [await featureId('option-first'), await featureId('option-of-fake-subclass')],
    [await progressionId('tools')]: [await featureId('tool-first')],
    [await progressionId('paths')]: [await featureId('path-first')],
    [await progressionId('option-feat')]: [await featureId('option-second')],
  },
  choicePicks: {
    [await progressionId('given-feat')]: ['cha'],
    [await progressionId('next-feat')]: [await spellId('second-spell')],
  },
  bonusFeatureId: await featureId('option-feat'),
  asiChoice: { 4: 'feat' }, asiFeats: { 4: await featureId('next-feat') },
  selectedSpells: [await spellId('homonym-spell'), await spellId('background-spell')],
  equipmentSelection: { options: {}, picks: {} },
})

const ShellStub = { emits: ['finish'], template: '<button class="finish" @click="$emit(\'finish\')"><slot /></button>' }

const mountPage = async () => {
  const wrapper = await mountSuspended(defineComponent({ render: () => h(Suspense, null, { default: () => h(NewCharacterPage) }) }), {
    global: { stubs: { BuilderShell: ShellStub } },
  })
  mounted.push(wrapper)
  await vi.waitFor(() => expect(wrapper.find('.finish').exists()).toBe(true))
  return wrapper
}

beforeEach(async () => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  // A request of the previous test may still be on its way.
  await new Promise(resolve => setTimeout(resolve, 50))
  localStorage.clear()
  clearNuxtData()
  clearNuxtState(undefined, { reset: false })
  requests = []
  payloads = []
  isServerDown = false
  isAccessDown = false
  areListsDown = false

  client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  db = drizzle(createFakeD1(enforceD1Limits(client)), { schema })
  await db.insert(schema.users).values({ id: MEMBER, provider: 'discord', providerUserId: 'member', name: 'Membre' })
  await db.insert(schema.abilityScores).values(Object.keys(ABILITIES).map(id => ({ id, name: id })))
  await db.insert(schema.magicSchools).values([{ id: 1, name: 'Abjuration' }, { id: 5, name: 'Evocation' }])
  await db.insert(schema.characterSpecies).values({ id: 1, name: 'Humain', size: 'M', speed: 9, creatureTypes: ['humanoid'] })
  await db.insert(schema.classes).values({ id: PUBLIC_CLASS, name: CLASS_NAME, hitDice: '1d8', subclassLevel: 2 })
  await db.insert(schema.subclasses).values({ id: PUBLIC_SUBCLASS, classId: PUBLIC_CLASS, name: SUBCLASS_NAME })
  await db.insert(schema.backgrounds).values({ id: 1, name: 'Sage' })
  await db.insert(schema.items).values({ id: 800, name: ITEM_NAME, itemType: 'equipment', properties: { category: 'Divers' } })
  await db.insert(schema.features).values({ id: 900, name: 'Amélioration publique', featureType: 'choice_carrier', classId: PUBLIC_CLASS, levelRequired: 4 })
  await db.insert(schema.spells).values(['Sort public', 'Autre sort public'].map((name, i) => (
    { id: 100 + i, name, level: 1, castingTime: '1 action', range: 9, duration: 'Instantanée', schoolId: 5 })))

  const pack = createOriginPack((content) => {
    content.classes[0]!.name = CLASS_NAME
    content.classes[0]!.startingEquipment = [{ fixed: [{ item: ITEM_NAME }] }]
    content.backgrounds[0]!.startingEquipment = [{ fixed: [{ item: ITEM_NAME }, { po: 7 }] }]
    content.subclasses.forEach((sub, i) => {
      if (i === 0) sub.name = SUBCLASS_NAME
    })
    content.items[0]!.name = ITEM_NAME
    // A listed ritual outside the class list, next to the unlisted one of the fixture.
    content.spells.find(spell => spell.key === 'any-ritual')!.classes = [{ publicName: CLASS_NAME }]
    content.spells.find(spell => spell.key === 'unlisted')!.ritual = true
    for (const spell of content.spells) {
      spell.classes = spell.classes.map(ref => (ref.publicName ? { publicName: CLASS_NAME } : ref))
    }
    content.features.push(createFeature({
      key: 'improvement', featureType: 'choice_carrier', levelRequired: 4,
      choices: [{ kind: 'asi_or_feat', count: { op: 'fixed', value: 1 }, optionSource: { type: 'abilities', from: ['str'], distributions: ['2+1'] }, replaceable: false }],
    }))
    for (const feature of content.features) feature.description = formattedText(feature.key)
    content.subclasses[0]!.description = formattedText('fake-subclass')
    Object.assign(content.backgrounds[0]!, { featureName: 'Aptitude', featureDescription: formattedText('fake-background') })
  })
  const preview = await previewContentPack(db, pack)
  if (preview.status !== 'ready') throw new Error(JSON.stringify(preview.issues))
  expect((await loadContentPack(db, pack, { digest: preview.preview.digest, createPack: true, allowRemovals: false })).status).toBe('loaded')
  packId = (await db.select().from(schema.contentPacks))[0]!.id
  await db.insert(schema.contentPackUsers).values({ packId, userId: MEMBER })
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  client.close()
})

describe('character creation with private content', () => {
  it('offers it next to the public homonyms, and only asks for the private catalog', async () => {
    const { builder, wrapper } = await mountBuilder(StepClass)
    const id = await getCard(schema.classes, 'fake-class')
    await vi.waitFor(() => expect(builder.classCards.value.filter(card => card.name === CLASS_NAME).map(card => card.id)).toEqual(['bard', id]))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Description de classe factice'))
    expect(requests.filter(path => path.startsWith('/api/catalog') || path === '/api/spells' || path === '/api/items')).toEqual([])
  })

  it('tells the two classes and the two subclasses apart by their ids', async () => {
    const { builder, click } = await mountBuilder(StepClass, { level: 2 })
    await click('Description de classe factice')
    expect(builder.classDbId.value).toBe(await findId(schema.classes, 'fake-class'))
    await click(SUBCLASS_NAME)
    expect(builder.subclassDbId.value).toBe(await findId(schema.subclasses, 'fake-subclass'))

    // The subclass of another class is not one of its own.
    builder.state.value.subclassId = PUBLIC_SUBCLASS
    expect(builder.subclassDbId.value).toBeNull()
    expect(builder.isStepComplete.value('class')).toBe(false)

    Object.assign(builder.state.value, { classId: 'bard', subclassId: null, subclass: SUBCLASS_NAME })
    expect(builder.classDbId.value).toBe(PUBLIC_CLASS)
    // A draft from before the ids: its subclass is a public one.
    expect(builder.subclassDbId.value).toBe(PUBLIC_SUBCLASS)
  })

  it('names each choice of the class after the feature that gives it', async () => {
    const { wrapper } = await mountBuilder(StepClass, { level: 2, classId: await getCard(schema.classes, 'fake-class') })
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Capacité options')
      expect(wrapper.text()).toContain('Capacité tools')
      expect(wrapper.text()).toContain('Option first')
    })
    expect(wrapper.text()).not.toContain('Options de classe')
  })

  it('spreads the bonuses of the species, as its choice allows', async () => {
    const { builder, click, wrapper } = await mountBuilder(StepRace, { abilities: { ...ABILITIES } })
    await click('Espèce factice')
    await vi.waitFor(() => expect(builder.abilityScoreChoices.value).toHaveLength(1))
    await vi.waitFor(() => expect(builder.state.value.subraceId).not.toBeNull())
    expect(builder.isStepComplete.value('race')).toBe(false)
    // The bonuses also appear on the cards of the species: only the exact labels are buttons of the picker.
    const add = async (label: string) => {
      await wrapper.findAll('button').find(button => new RegExp(`^${label}(?: ?\\+\\d)?$`).test(button.text().trim()))!.trigger('click')
      await flushPromises()
    }
    await add('FOR')
    await add('FOR')
    await add('CON')
    expect(builder.isStepComplete.value('race')).toBe(true)
    expect(builder.finalAbilities.value).toMatchObject({ str: 12, con: 11, dex: 10 })
    expect(builder.abilityScoreChoicesPayload.value).toEqual([{ progressionId: await progressionId('species-scores'), payload: { str: 2, con: 1 } }])
    // 1+1+1 is not allowed here.
    await add('FOR')
    await add('FOR')
    await add('DEX')
    expect(builder.isStepComplete.value('race')).toBe(false)
  })

  it('asks for the choices of the background and of the feat it gives, and warns about the creature type', async () => {
    const { builder, wrapper, click } = await mountBuilder(StepBackground, { raceId: 'human' })
    await click('Historique factice')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Don offert'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Voie first'))
    expect(wrapper.text()).not.toContain('Voie d\'ailleurs')
    expect(builder.backgroundSkills.value).toEqual(['arcana'])
    expect(builder.isStepComplete.value('background')).toBe(false)
    await click('Voie second')
    expect(builder.isStepComplete.value('background')).toBe(false)
    await click('Charisme')
    expect(builder.isStepComplete.value('background')).toBe(true)
    builder.state.value.featurePicks = {}
    expect(builder.isStepComplete.value('background')).toBe(false)
    builder.state.value.featurePicks = { [await progressionId('paths')]: [await featureId('path-second')] }
    // It excludes fey: a human is fine, an unknown type is worth a warning.
    expect(builder.unmetCreatureType.value).toBeNull()
    await db.update(schema.characterSpecies).set({ creatureTypes: ['fey'] }).where(eq(schema.characterSpecies.id, 1))
    clearNuxtData()
    const other = await mountBuilder(StepBackground, { raceId: 'human', backgroundId: builder.state.value.backgroundId })
    await vi.waitFor(() => expect(other.wrapper.text()).toContain('n\'est pas prévu pour le type'))
  })

  it('locks the feats whose requirement is missing, and drops one that is no longer met', async () => {
    const background = await getCard(schema.backgrounds, 'fake-background')
    const { builder, wrapper, findButton, click } = await mountBuilder(StepFeats, {
      level: 3, classId: await getCard(schema.classes, 'fake-class'), backgroundId: background,
    })
    await vi.waitFor(() => expect(builder.backgroundData.value).not.toBeNull())
    await vi.waitFor(() => expect(findButton('Don d\'espèce')!.attributes('disabled')).toBeDefined())
    expect(findButton('Don d\'espèce')!.text()).toContain('Réservé à une autre espèce')
    expect(findButton('Don offert')).toBeUndefined()

    await click('Don suivant')
    expect(wrapper.text()).toContain('fais d\'abord les choix dont il dépend')
    builder.state.value.featurePicks = { [await progressionId('paths')]: [await featureId('path-first')] }
    await click('Sort second-spell')
    expect(builder.isStepComplete.value('feats')).toBe(true)
    expect(builder.choicePicksPayload.value).toContainEqual({ progressionId: await progressionId('next-feat'), spellId: await spellId('second-spell') })

    // The other path gives access to another school: the spell is no longer an option.
    builder.state.value.featurePicks = { [await progressionId('paths')]: [await featureId('path-second')] }
    await flushPromises()
    expect(builder.isStepComplete.value('feats')).toBe(false)

    builder.selectBackground('sage')
    await flushPromises()
    expect(builder.state.value.bonusFeatureId).toBeNull()
  })

  it('does not send a spell that the chosen option no longer gives access to', async () => {
    const draft = await createCompleteDraft()
    const progression = await progressionId('next-feat')
    const { builder } = await mountBuilder(null, draft)
    const getSent = () => builder.choicePicksPayload.value.filter(pick => pick.progressionId === progression)
    await vi.waitFor(() => expect(getSent()).toHaveLength(1))
    // No picker is shown here: nothing cleans the draft up.
    builder.state.value.featurePicks = { ...builder.state.value.featurePicks, [await progressionId('paths')]: [await featureId('path-second')] }
    expect(builder.state.value.choicePicks[progression]).toHaveLength(1)
    expect(getSent()).toEqual([])
    expect(builder.isStepComplete.value('asi')).toBe(false)
  })

  it('reads each list once, however many composables use it', async () => {
    await mountBuilder(StepClass)
    const counts = Object.fromEntries(['classes', 'species', 'backgrounds', 'items', 'feats', 'progressions', 'details']
      .map(path => [path, requests.filter(request => request === `/api/private-catalog/${path}`).length]))
    // Two places of the code read the species: Nuxt only shares the request of one place.
    expect(counts).toEqual({ classes: 1, species: 2, backgrounds: 1, items: 1, feats: 1, progressions: 1, details: 1 })
  })

  it('shows points instead of slots, and the rituals of the other class lists only', async () => {
    const { builder, wrapper } = await mountBuilder(StepSpells, {
      level: 2, abilities: { ...ABILITIES }, classId: await getCard(schema.classes, 'fake-class'),
      subclass: SUBCLASS_NAME, subclassId: await findId(schema.subclasses, 'fake-subclass'),
      backgroundId: await getCard(schema.backgrounds, 'fake-background'),
    })
    await vi.waitFor(() => expect(wrapper.text()).toContain('Rituel hors liste'))
    // A range that no number tells.
    expect(wrapper.text()).toContain('À vue')
    const text = wrapper.text().replace(/\s+/g, '')
    expect(text).toContain('8Points')
    expect(text).toContain('niv.+2Coûtd\'unsort')
    expect(text).not.toContain('Emplacementsdesorts')
    for (const listed of ['Sort subclass-spell', 'Sort d\'historique', 'Sort public']) expect(wrapper.text()).toContain(listed)
    expect(wrapper.text()).not.toContain('Sort hors liste')
    wrapper.findAllComponents(SpellCardBuilder).find(card => card.text().includes('Rituel hors liste'))!.vm.$emit('click')
    expect(builder.state.value.selectedSpells).toEqual([await spellId('any-ritual')])
  })

  it('drops the spells when a private background comes or goes', async () => {
    const { builder } = await mountBuilder(null, { selectedSpells: [1], backgroundId: 'sage' })
    builder.selectBackground('acolyte')
    expect(builder.state.value.selectedSpells).toEqual([1])
    builder.selectBackground(await getCard(schema.backgrounds, 'fake-background'))
    expect(builder.state.value.selectedSpells).toEqual([])
    builder.state.value.selectedSpells = [1]
    builder.selectBackground('sage')
    expect(builder.state.value.selectedSpells).toEqual([])
  })

  it('creates the complete character, with the choices and the items of its pack', async () => {
    localStorage.setItem('character-builder-state', JSON.stringify(await createCompleteDraft()))
    const wrapper = await mountPage()
    await vi.waitFor(() => expect(requests).toContain('/api/private-catalog/species/:id'))
    let builder!: ReturnType<typeof useCharacterBuilder>
    await mount(null, () => {
      builder = useCharacterBuilder()
    })
    await vi.waitFor(() => {
      const incomplete = builder.activeSteps.value.filter(step => !builder.isStepComplete.value(step.id)).map(step => step.id)
      expect(incomplete).toEqual([])
    })
    const announced = { ...builder.finalAbilities.value }
    expect(announced).toMatchObject({ str: 12, con: 11 })
    await wrapper.find('.finish').trigger('click')
    const findSubmit = () => wrapper.findAll('button').find(button => button.text().includes('Créer le personnage'))
    await vi.waitFor(() => expect(findSubmit()).toBeDefined())
    for (const text of ['Barde niveau 4', SUBCLASS_NAME, 'Historique factice', 'Capacité options', 'Option first']) {
      await vi.waitFor(() => expect(wrapper.text()).toContain(text))
    }
    await findSubmit()!.trigger('click')
    await vi.waitFor(async () => expect(await db.select().from(schema.characterSheets)).toHaveLength(1))
    await vi.waitFor(async () => expect((await db.select().from(schema.characterSheets))[0].currentHp).toBeGreaterThan(0))

    const [{ id }] = await db.select().from(schema.characterSheets)
    const sheet = await loadCharacterSheet(db, id)
    expect(sheet!.originAbilityBonuses).toEqual({ str: 2, con: 1 })
    let abilities!: ReturnType<typeof useCharacterAbilities>
    await mount(null, () => {
      const created = ref(JSON.parse(JSON.stringify(sheet)))
      abilities = useCharacterAbilities(created, { ...useAbilityEffectInputs(created), proficiencyBonus: computed(() => 2) })
    })
    // The sheet shows what the wizard announced.
    expect(Object.fromEntries(Object.entries(abilities.abilityScores.value).map(([key, score]) => [key, score.total]))).toEqual(announced)
    expect(sheet!.classes).toMatchObject([{ classId: await findId(schema.classes, 'fake-class'), subclassId: await findId(schema.subclasses, 'fake-subclass') }])
    const keys = sheet!.features.map((row: { feature: { contentKey: string } }) => row.feature.contentKey)
    expect(keys).toEqual(expect.arrayContaining([
      'given-feat', 'path-first', 'next-feat', 'option-feat', 'option-first', 'option-second', 'option-of-fake-subclass', 'tool-first',
    ]))
    const spellKeys = (await loadSheetSpells(db, id)).map(row => row.spell.contentKey)
    expect(spellKeys).toEqual(expect.arrayContaining(['trick-first', 'second-spell', 'background-spell', 'homonym-spell']))
    const inventory = await db.select().from(schema.characterInventory)
    expect(inventory).toMatchObject([{ itemId: await findId(schema.items, 'fake-item'), quantity: 2 }])
    expect(sheet!.po).toBe(7)
    // The draft is dropped last: the next test must not lose its own.
    await vi.waitFor(() => expect(builder.state.value.name).toBe(''), { timeout: 10_000 })
  })
})

describe('draft and access', () => {
  const openPage = async (draft: Record<string, unknown>) => {
    localStorage.setItem('character-builder-state', JSON.stringify(draft))
    await mountPage()
    await flushPromises()
    let builder!: ReturnType<typeof useCharacterBuilder>
    await mount(null, () => {
      builder = useCharacterBuilder()
    })
    return builder.state
  }

  it('keeps the whole draft while the access lasts', async () => {
    const draft = await createCompleteDraft()
    expect((await openPage(draft)).value).toMatchObject(draft)
  })

  it('removes the private choices once the access is gone, keeps the texts and reads nothing private', async () => {
    const draft = { ...await createCompleteDraft(), personality: 'Texte gardé' }
    await revokeAccess()
    const state = await openPage(draft)
    await vi.waitFor(() => expect(state.value.classId).toBeNull())
    expect(state.value).toMatchObject({
      raceId: null, backgroundId: null, subclassId: null, bonusFeatureId: null, asiFeats: {}, selectedSpells: [], featurePicks: {},
      name: 'Personnage factice', personality: 'Texte gardé', hadPrivateContent: false,
    })
    expect(requests.filter(path => path.startsWith('/api/private-catalog'))).toEqual([])
  })

  it.each([
    ['nothing answers', () => {
      isServerDown = true
    }],
    ['the access is not known', () => {
      isAccessDown = true
    }],
    ['a list is missing', () => {
      areListsDown = true
    }],
  ])('removes nothing when %s', async (_name, fail) => {
    const draft = await createCompleteDraft()
    fail()
    const state = await openPage(draft)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(state.value).toMatchObject(draft)
  })

  it('removes the private choices when the access goes while the wizard is open', async () => {
    const state = await openPage(await createCompleteDraft())
    await revokeAccess()
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(state.value.classId).toBeNull())
    expect(state.value.name).toBe('Personnage factice')
  })
})

describe('texts of the content', () => {
  const expectFormatted = async (wrapper: Awaited<ReturnType<typeof mountBuilder>>['wrapper'], bold: string) => {
    await vi.waitFor(() => expect(wrapper.text()).toContain(bold))
    expect(wrapper.text()).not.toContain('**')
    expect(wrapper.findAll('span.font-semibold').map(element => element.text())).toContain(bold)
    expect(wrapper.findAll('li').map(element => element.text())).toContain(`Point de ${bold}`)
  }

  it('shows the features and the options of the class with their formatting', async () => {
    const { wrapper } = await mountBuilder(StepClass, { level: 2, classId: await getCard(schema.classes, 'fake-class') })
    await expectFormatted(wrapper, 'Texte passive')
    await expectFormatted(wrapper, 'Texte option-first')
  })

  it('shows the background, its options and the feat it gives with their formatting', async () => {
    const { wrapper, click } = await mountBuilder(StepBackground, { raceId: 'human' })
    await click('Historique factice')
    for (const bold of ['Texte path-first', 'Texte given-feat', 'Texte fake-background']) await expectFormatted(wrapper, bold)
  })

  it('shows the subclasses and the options with their formatting when leveling up', async () => {
    const { id } = await createCharacter(db, createCharacterSchema.parse({
      name: 'Fiche', hpBase: 10, classId: await findId(schema.classes, 'fake-class'), level: 1, speciesId: 1,
      abilityScores: ABILITIES, classSkills: [], spellIds: [],
    }), MEMBER)
    const sheet = ref(JSON.parse(JSON.stringify(await loadCharacterSheet(db, id)))) as Ref<CharacterSheetWithASI | null>
    let levelUp!: ReturnType<typeof useLevelUp>
    await useContentAccess().loadAccess()
    const wrapper = await mount(LevelUpStepFeatures, () => {
      provide(levelUpSheetKey, sheet)
      levelUp = useLevelUp(sheet)
      levelUp.resetWizard()
    })
    await vi.waitFor(() => expect(levelUp.isCatalogLoaded.value).toBe(true))
    levelUp.selectClass(await getCard(schema.classes, 'fake-class'), 1)
    await expectFormatted(wrapper, 'Texte fake-subclass')
    await expectFormatted(wrapper, 'Texte option-first')
  })

  it('shows the feats with their formatting', async () => {
    const feat = { id: 1, name: 'Don', description: '**Gras**\n\n- Un point', effects: [] } as unknown as Feat
    const wrapper = await mountSuspended(FeatCards, { props: { feats: [feat], selectedId: null, requirements: {}, getUnmet: () => null } })
    expect(wrapper.find('span.font-semibold').text()).toBe('Gras')
    expect(wrapper.find('li').text()).toBe('Un point')
    expect(wrapper.text()).not.toContain('**')
  })
})

describe('account without access', () => {
  it('only asks for the public catalog, and sees nothing private', async () => {
    await revokeAccess()
    for (const step of [StepRace, StepClass, StepBackground, StepFeats]) {
      const { wrapper } = await mountBuilder(step, { classId: 'bard', level: 2 })
      await flushPromises()
      expect(wrapper.text()).not.toMatch(/factice|Privé/)
    }
    expect(requests.filter(path => path.startsWith('/api/private-catalog'))).toEqual([])
    expect(requests).toContain('/api/catalog/classes')
  })
})

describe('level-up with private content', () => {
  const createSheet = async (over: Record<string, unknown> = {}) => (await createCharacter(db, createCharacterSchema.parse({
    name: 'Fiche', hpBase: 10, classId: await findId(schema.classes, 'fake-class'), level: 1, speciesId: 1,
    abilityScores: ABILITIES, classSkills: [], spellIds: [], ...over,
  }), MEMBER)).id
  const createLevel3 = async () => createSheet({
    level: 3, hpBase: 22,
    subclassId: await findId(schema.subclasses, 'fake-subclass'),
    backgroundId: await findId(schema.backgrounds, 'fake-background'),
    bonusFeatureId: await featureId('option-feat'),
    featurePicks: [
      { progressionId: await progressionId('options'), featureId: await featureId('option-first') },
      { progressionId: await progressionId('option-feat'), featureId: await featureId('option-second') },
      { progressionId: await progressionId('paths'), featureId: await featureId('path-first') },
    ],
  })

  const mountLevelUp = async (sheetId: number, component: Component | null = null) => {
    await useContentAccess().loadAccess()
    const sheet = ref(JSON.parse(JSON.stringify(await loadCharacterSheet(db, sheetId)))) as Ref<CharacterSheetWithASI | null>
    let levelUp!: ReturnType<typeof useLevelUp>
    const wrapper = await mount(component, () => {
      provide(levelUpSheetKey, sheet)
      levelUp = useLevelUp(sheet)
      levelUp.resetWizard()
    })
    await vi.waitFor(() => expect(levelUp.isCatalogLoaded.value).toBe(true))
    await flushPromises()
    const findButton = (text: string) => wrapper.findAll('button').find(button => button.text().includes(text))
    const click = async (text: string) => {
      await vi.waitFor(() => expect(findButton(text), text).toBeDefined())
      await findButton(text)!.trigger('click')
      await flushPromises()
    }
    return { levelUp, wrapper, click, findButton }
  }

  it('continues the private class, not its public homonym, up to the choice of its subclass', async () => {
    const id = await createSheet()
    const { levelUp, click, wrapper } = await mountLevelUp(id, LevelUpStepClass)
    expect(levelUp.charClasses.value).toMatchObject([{ classId: await getCard(schema.classes, 'fake-class'), isAvailable: true }])
    expect(wrapper.text()).toContain('Cette classe ne permet pas le multiclassage')
    await click('niv. 1 → 2')

    const features = await mountLevelUp(id, LevelUpStepFeatures)
    features.levelUp.selectClass(await getCard(schema.classes, 'fake-class'), 1)
    await features.click(SUBCLASS_NAME)
    expect(features.levelUp.state.value.newSubclassId).toBe(await findId(schema.subclasses, 'fake-subclass'))
    expect(features.wrapper.text()).toContain('Capacité subclass-feature')
    await features.click('Option de fake-subclass')
    await features.click('Outil first')
    expect(features.levelUp.isStepComplete.value('features')).toBe(true)
    await features.levelUp.submit()
    expect(payloads.at(-1)).toMatchObject({ classId: await findId(schema.classes, 'fake-class'), subclassId: await findId(schema.subclasses, 'fake-subclass') })
    expect((await loadCharacterSheet(db, id))!.classes).toMatchObject([{ level: 2 }])
  })

  it('counts the ability bonuses chosen with the species, in the scores and in the hit points', async () => {
    const id = await createSheet({
      speciesId: await findId(schema.characterSpecies, 'fake-species'),
      selectedLineageId: await findId(schema.speciesLineages, 'fake-lineage'),
      abilityScoreChoices: [{ progressionId: await progressionId('species-scores'), payload: { con: 2, str: 1 } }],
    })
    const { levelUp } = await mountLevelUp(id)
    expect(levelUp.finalAbilities.value).toMatchObject({ con: 12, str: 11, dex: 10 })
    expect(levelUp.currentHpMax.value).toBe(10 + 1)
  })

  it('shows how the points change instead of the slots', async () => {
    const { levelUp, wrapper } = await mountLevelUp(await createSheet(), LevelUpStepSpells)
    levelUp.selectClass(await getCard(schema.classes, 'fake-class'), 1)
    await flushPromises()
    const text = wrapper.text().replace(/\s+/g, '')
    expect(text).toContain('4→8Points')
    expect(text).toContain('niv.+2Coûtd\'unsort')
    expect(text).not.toMatch(/emplacement/i)
  })

  it('does not offer a class that cannot be combined, to a character of the public homonym', async () => {
    const id = await createSheet({ classId: PUBLIC_CLASS, hpBase: 8 })
    const { levelUp } = await mountLevelUp(id)
    expect(levelUp.charClasses.value.map(cls => cls.classId)).toEqual(['bard'])
    const joinable = levelUp.joinableClasses.value.map(card => card.id)
    expect(joinable).toContain('wizard')
    expect(joinable).not.toContain('bard')
    expect(joinable).not.toContain(await getCard(schema.classes, 'fake-class'))
  })

  it('takes a feat with its spell, and replaces only the option that this feat gave', async () => {
    const id = await createLevel3()
    const { levelUp, click, wrapper, findButton } = await mountLevelUp(id, LevelUpStepAsi)
    levelUp.selectClass(await getCard(schema.classes, 'fake-class'), 3)
    await click('📜 Don')
    await vi.waitFor(() => expect(findButton('Don d\'espèce')!.attributes('disabled')).toBeDefined())
    expect(findButton('Don offert')).toBeUndefined()
    await click('Don suivant')
    expect(levelUp.isStepComplete.value('asi')).toBe(false)
    await click('Sort second-spell')
    expect(levelUp.isStepComplete.value('asi')).toBe(true)

    await vi.waitFor(() => expect(wrapper.text()).toContain('Remplacer une option déjà prise'))
    const replaceable = levelUp.featOptionChoices.value.map(levelUp.replaceableIdsOf)
    expect(replaceable).toEqual([[await featureId('option-second')]])
    await click('Option second')
    expect(levelUp.isStepComplete.value('asi')).toBe(false)
    await click('Option third')
    expect(levelUp.isStepComplete.value('asi')).toBe(true)

    const options = levelUp.newFeaturePickChoices.value.find(choice => choice.count > 0)!
    levelUp.state.value.featurePicks[options.progressionId] = [await featureId('option-of-fake-subclass')]
    await levelUp.submit()
    const keys = (await loadCharacterSheet(db, id))!.features.map((row: { feature: { contentKey: string } }) => row.feature.contentKey)
    expect(keys).toEqual(expect.arrayContaining(['next-feat', 'option-third', 'option-first']))
    expect(keys).not.toContain('option-second')
    expect((await loadSheetSpells(db, id)).map(row => row.spell.contentKey)).toContain('second-spell')
  })

  it('only replaces the option of a feat at a level that gives an improvement', async () => {
    const id = await createSheet({
      level: 2, hpBase: 16, subclassId: await findId(schema.subclasses, 'fake-subclass'), bonusFeatureId: await featureId('option-feat'),
      featurePicks: [{ progressionId: await progressionId('option-feat'), featureId: await featureId('option-second') }],
    })
    const { levelUp } = await mountLevelUp(id)
    levelUp.selectClass(await getCard(schema.classes, 'fake-class'), 2)
    await vi.waitFor(() => expect(levelUp.newFeaturePickChoices.value.length).toBeGreaterThan(0))
    expect(levelUp.featOptionChoices.value).toEqual([])
    levelUp.selectClass(await getCard(schema.classes, 'fake-class'), 3)
    expect(levelUp.featOptionChoices.value).toHaveLength(1)
  })

  it('locks the private class after the access is removed, and still names it', async () => {
    const id = await createLevel3()
    await revokeAccess()
    const { levelUp, wrapper, findButton } = await mountLevelUp(id, LevelUpStepClass)
    expect(levelUp.charClasses.value).toMatchObject([{ className: CLASS_NAME, isAvailable: false }])
    expect(levelUp.charClasses.value[0]!.classId).not.toBe('bard')
    expect(wrapper.text()).toContain('n\'est plus disponible')
    expect(findButton('niv. 3 → 4')!.attributes('disabled')).toBeDefined()
    await expect(characterLevelUp(db, id, levelUpSchema.parse({ classId: await findId(schema.classes, 'fake-class'), isMulticlass: false, hpDie: 5 })))
      .rejects.toThrow(/introuvable/)
    expect(requests.filter(path => path.startsWith('/api/private-catalog'))).toEqual([])
  })
})
