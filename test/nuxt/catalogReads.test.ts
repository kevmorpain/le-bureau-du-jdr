import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, provide, ref, Suspense, type Component, type Ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { createError, getQuery } from 'h3'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { clearNuxtData, clearNuxtState } from '#app'
import StepFeats from '../../app/components/character_builder/StepFeats.vue'
import LevelUpStepAsi from '../../app/components/level_up/LevelUpStepAsi.vue'
import NewCharacterPage from '../../app/pages/characters/new.vue'
import { useCharacterBuilder } from '../../app/composables/useCharacterBuilder'
import { useCatalogUrl } from '../../app/composables/useCatalogUrl'
import { useContentAccess } from '../../app/composables/useContentAccess'
import { levelUpSheetKey, useLevelUp, type CharacterSheetWithASI } from '../../app/composables/useLevelUp'
import { useSharedRequest } from '../../app/composables/useSharedRequest'
import type { Catalog, CatalogProgression } from '../../shared/rules/resolve'
import { catalogClasses, classSkillProgression } from '../fixtures/catalogClasses'

// Made-up content only.
const FIGHTER = catalogClasses().find(c => c.name === 'Guerrier')!.id
const WARLOCK = catalogClasses().find(c => c.name === 'Occultiste')!.id
const INVOCATION = { id: 950, name: 'Manifestation factice' }
const INVOCATIONS_PROGRESSION = 8
const FEATS = [{ id: 901, name: 'Premier don' }, { id: 902, name: 'Second don' }]
const SPELLS = [{ id: 101, name: 'Premier sort', level: 1 }, { id: 102, name: 'Second sort', level: 1 }]

let pending: Record<string, ((rows: unknown) => void)[]> = {}
const registerPending = (path: string) => registerEndpoint(path, () => new Promise<unknown>((respond) => {
  (pending[path] ??= []).push(respond)
}))
const countRequests = (path: string) => pending[path]?.length ?? 0
const respondAll = (path: string, rows: unknown[]) => pending[path]?.forEach(respond => respond(rows))

registerPending('/api/spells')
registerPending('/api/catalog/invocations')
registerEndpoint('/api/account/permissions', () => ({ canManageAccess: false, hasPrivateContent: false }))
registerEndpoint('/api/catalog/classes', catalogClasses)
for (const path of ['/api/catalog/class-features', '/api/catalog/species', '/api/catalog/backgrounds', '/api/items']) {
  registerEndpoint(path, () => [])
}
registerEndpoint('/api/catalog/feats', () => FEATS.map(feat => ({ ...feat, description: null, effects: [] })))
registerEndpoint('/api/catalog/feature-options', () => [{ ...INVOCATION, description: null }])
registerEndpoint('/api/catalog/progressions', (): Catalog => ({
  progressions: [
    classSkillProgression(99, WARLOCK, 'Occultiste'),
    {
      progressionId: INVOCATIONS_PROGRESSION,
      ownerClassId: WARLOCK,
      ownerLevelRequired: 2,
      kind: 'invocations',
      count: { op: 'fixed', value: 1 },
      optionSource: { type: 'feature_group', group: 'invocation' },
      replaceable: true,
      options: [{ featureId: INVOCATION.id }],
    },
    ...FEATS.map((feat, i): CatalogProgression => ({
      progressionId: 40 + i,
      ownerFeatId: feat.id,
      ownerLevelRequired: 1,
      kind: 'granted_spell',
      count: { op: 'fixed', value: 1 },
      optionSource: { type: 'listed_spells', level: 1, schoolsByOption: {} },
      replaceable: false,
      options: [{ spellId: SPELLS[i]!.id }],
    })),
  ],
}))

// Long enough for a request that should not exist to reach the endpoint.
const settle = () => new Promise(resolve => setTimeout(resolve, 50))

const mounted: { unmount: () => void }[] = []

const mount = async (component: Component, setup: () => void) => {
  const wrapper = await mountSuspended(defineComponent({
    setup() {
      setup()
      return () => h(Suspense, null, { default: () => h(component) })
    },
  }), { global: { stubs: { UTooltip: { template: '<div><slot /></div>' } } } })
  mounted.push(wrapper)
  const findButton = (text: string) =>
    wrapper.findAll('button').find(button => button.text().includes(text) && button.attributes('disabled') === undefined)
  const click = async (text: string) => {
    await vi.waitFor(() => expect(findButton(text), text).toBeDefined())
    await findButton(text)!.trigger('click')
    await flushPromises()
  }
  return { wrapper, click }
}

beforeEach(() => {
  localStorage.clear()
  clearNuxtData()
  clearNuxtState(undefined, { reset: false })
  pending = {}
})

afterEach(async () => {
  vi.unstubAllGlobals()
  Object.keys(pending).forEach(path => respondAll(path, []))
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  await settle()
})

const READERS = 5
const LIST_PATH = '/api/catalog/reads'
const OTHER_PATH = '/api/private-catalog/reads'
for (const path of [LIST_PATH, OTHER_PATH]) registerPending(path)

const byRuleset: Record<string, (rows: string[]) => void> = {}
registerEndpoint('/api/catalog/by-ruleset', event => new Promise<string[]>((respond) => {
  byRuleset[String(getQuery(event).ruleset)] = respond
}))

const mountReaders = async ({ count = ref(READERS), key = ref(0) } = {}) => {
  // Two call sites: Nuxt gives each of them its own key.
  const lists = [
    () => useFetch<string[]>(useCatalogUrl('reads'), { ...useSharedRequest(), default: () => [] }),
    () => useFetch<string[]>(useCatalogUrl('reads'), { ...useSharedRequest(), default: () => [] }),
  ]
  const Reader = defineComponent({
    props: { site: { type: Number, required: true } },
    setup(props) {
      const { data } = lists[props.site]!()
      return () => h('p', data.value.join(','))
    },
  })
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h('div', Array.from({ length: count.value }, (_, i) => h(Reader, { key: `${key.value}-${i}`, site: i % 2 }))),
  }))
  mounted.push(wrapper)
  return () => wrapper.findAll('p').map(p => p.text())
}
const everyReader = (text: string, count = READERS) => Array.from({ length: count }, () => text)

describe('useSharedRequest', () => {
  it('sends one request for all the readers, including those mounted later and those that replace others', async () => {
    const count = ref(2)
    const getTexts = await mountReaders({ count })
    await settle()
    count.value = READERS
    await settle()
    count.value = 1
    await settle()
    count.value = READERS
    await settle()
    expect(countRequests(LIST_PATH)).toBe(1)

    respondAll(LIST_PATH, ['list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('list')))
  })

  it('keeps the request when Nuxt gives up the reader that sent it', async () => {
    let respond: (rows: string[]) => void = () => {}
    const fetchMock = vi.fn((_request: string, options?: { signal?: AbortSignal }) => new Promise<string[]>((resolve, reject) => {
      respond = resolve
      options?.signal?.addEventListener('abort', () => reject(options.signal!.reason))
    }))
    vi.stubGlobal('$fetch', fetchMock)
    const getTexts = await mountReaders()
    await settle()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    respond(['list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('list')))
  })

  it('fills the readers when no other one is left', async () => {
    const key = ref(0)
    const getTexts = await mountReaders({ key })
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(1))
    key.value++
    await settle()
    respondAll(LIST_PATH, ['list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('list')))
  })

  it('fills the readers that leave a list and come back to it at once', async () => {
    const getTexts = await mountReaders()
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(1))
    const { hasPrivateContent } = useContentAccess()
    hasPrivateContent.value = true
    hasPrivateContent.value = false
    await settle()
    expect(countRequests(LIST_PATH)).toBe(1)

    respondAll(LIST_PATH, ['list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('list')))
  })

  it('keeps the list of the current URL when the previous one answers last', async () => {
    const getTexts = await mountReaders()
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(1))
    useContentAccess().hasPrivateContent.value = true
    await vi.waitFor(() => expect(countRequests(OTHER_PATH)).toBe(1))
    respondAll(OTHER_PATH, ['private list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('private list')))

    respondAll(LIST_PATH, ['public list'])
    await settle()
    expect(getTexts()).toEqual(everyReader('private list'))
    expect([countRequests(LIST_PATH), countRequests(OTHER_PATH)]).toEqual([1, 1])
  })

  it('does not mix the answers of two queries', async () => {
    const ruleset = ref('5')
    const Reader = defineComponent({
      setup() {
        const { data } = useFetch<string[]>('/api/catalog/by-ruleset', {
          ...useSharedRequest(),
          query: computed(() => ({ ruleset: ruleset.value })),
          default: () => [],
        })
        return () => h('p', data.value.join(','))
      },
    })
    const wrapper = await mountSuspended(Reader)
    mounted.push(wrapper)
    await vi.waitFor(() => expect(byRuleset['5']).toBeDefined())
    ruleset.value = '5.5'
    await vi.waitFor(() => expect(byRuleset['5.5']).toBeDefined())
    byRuleset['5.5']!(['new rules'])
    await vi.waitFor(() => expect(wrapper.text()).toBe('new rules'))
    byRuleset['5']!(['old rules'])
    await settle()
    expect(wrapper.text()).toBe('new rules')
  })

  it('does not wait for the stuck request of a previous visit', async () => {
    await mountReaders()
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(1))
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    await settle()

    const count = ref(1)
    const getTexts = await mountReaders({ count })
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(2))
    pending[LIST_PATH]![0]!(['previous visit'])
    await settle()
    count.value = READERS
    await settle()
    expect(countRequests(LIST_PATH)).toBe(2)

    pending[LIST_PATH]![1]!(['list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('list')))
  })

  it('reads again for a reader mounted after a failed read', async () => {
    const count = ref(1)
    const getTexts = await mountReaders({ count })
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(1))
    pending[LIST_PATH]![0]!(createError({ statusCode: 400 }))
    await settle()

    count.value = READERS
    await vi.waitFor(() => expect(countRequests(LIST_PATH)).toBe(2))
    pending[LIST_PATH]![1]!(['list'])
    await vi.waitFor(() => expect(getTexts()).toEqual(everyReader('list')))
  })
})

describe('catalog lists whose readers are all replaced while they load', () => {
  it('names the spells of a feat chosen instead of another one', async () => {
    const { wrapper, click } = await mount(StepFeats, () => useCharacterBuilder())
    await click('Premier don')
    await vi.waitFor(() => expect(countRequests('/api/spells')).toBe(1))
    await click('Second don')
    await settle()
    expect(countRequests('/api/spells')).toBe(1)

    respondAll('/api/spells', SPELLS)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Second sort'))
  })

  it('names them during a level-up too', async () => {
    const sheet = ref({
      id: 1,
      name: 'Personnage factice',
      hpBase: 28,
      classes: [{ classId: FIGHTER, level: 3, isMain: true, class: { name: 'Guerrier', hitDice: '1d10' } }],
      baseAbilityScores: [],
      proficiencyOverrides: [],
      spells: [],
    }) as unknown as Ref<CharacterSheetWithASI | null>
    const { wrapper, click } = await mount(LevelUpStepAsi, () => {
      provide(levelUpSheetKey, sheet)
      const levelUp = useLevelUp(sheet)
      levelUp.resetWizard()
      levelUp.selectClass('fighter', 3)
    })
    await click('📜 Don')
    await click('Premier don')
    await vi.waitFor(() => expect(countRequests('/api/spells')).toBe(1))
    await click('Second don')
    await settle()
    expect(countRequests('/api/spells')).toBe(1)

    respondAll('/api/spells', SPELLS)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Second sort'))
  })

  it('shows the chosen invocations in a summary opened before their list is there', async () => {
    const { wrapper, click } = await mount(NewCharacterPage, () => {
      Object.assign(useCharacterBuilder().state.value, {
        name: 'Personnage factice',
        alignment: 'N',
        level: 2,
        raceId: 'human',
        classId: 'warlock',
        backgroundId: 'sage',
        featurePicks: { [INVOCATIONS_PROGRESSION]: [INVOCATION.id] },
        equipmentSelection: { options: {}, picks: { 'class:warlock:3:0:1': 'Bâton' } },
      })
    })
    await vi.waitFor(() => expect(countRequests('/api/catalog/invocations')).toBe(1))
    await click('Équipement')
    await click('Terminer')
    expect(wrapper.text()).toContain('Récapitulatif')
    await settle()
    expect(countRequests('/api/catalog/invocations')).toBe(1)

    respondAll('/api/catalog/invocations', [{ ...INVOCATION, effects: [] }])
    await vi.waitFor(() => expect(wrapper.text()).toContain(INVOCATION.name))
  })
})
