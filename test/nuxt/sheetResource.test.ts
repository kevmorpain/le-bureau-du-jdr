import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref, type Ref } from 'vue'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError } from 'h3'
import { useSheetResource } from '../../app/composables/character/useSheetResource'

const SHEET_ID = 9801
const OTHER_SHEET_ID = 9802
const READERS = 5

interface PendingRead { sheetId: number, respond: (entries: string[]) => void, fail: () => void }
let reads: PendingRead[] = []
const readsOf = (sheetId: number) => reads.filter(read => read.sheetId === sheetId)

for (const sheetId of [SHEET_ID, OTHER_SHEET_ID]) {
  registerEndpoint(`/api/character_sheets/${sheetId}/inventory`, () => new Promise<string[]>((respond, reject) => {
    reads.push({ sheetId, respond, fail: () => reject(createError({ statusCode: 400 })) })
  }))
}

const mounted: { unmount: () => void }[] = []

async function mountReaders(sheetId: Ref<number | null>, count: Ref<number> = ref(READERS), key: Ref<number> = ref(0)) {
  const resources: ReturnType<typeof useSheetResource<string[]>>[] = []
  const Reader = defineComponent({
    setup() {
      const resource = useSheetResource<string[]>(sheetId, 'inventory', () => [])
      resources.push(resource)
      return () => h('p', resource.data.value.join(','))
    },
  })
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h('div', Array.from({ length: count.value }, (_, i) => h(Reader, { key: `${key.value}-${i}` }))),
  }))
  mounted.push(wrapper)
  const texts = () => wrapper.findAll('p').map(p => p.text())
  return { resources, texts }
}

const everyReader = (text: string, count = READERS) => Array.from({ length: count }, () => text)

// Long enough for a request that should not exist to reach the endpoint.
const settle = () => new Promise(resolve => setTimeout(resolve, 50))

beforeEach(() => {
  reads = []
})

afterEach(async () => {
  reads.forEach(read => read.respond([]))
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  await settle()
})

describe('useSheetResource', () => {
  it('sends one request for all the components that read a resource', async () => {
    const { texts } = await mountReaders(ref(SHEET_ID))
    await settle()
    expect(reads).toHaveLength(1)

    reads[0]!.respond(['sword'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('sword')))
  })

  it('shares the pending request with a component mounted later', async () => {
    const count = ref(1)
    const { texts } = await mountReaders(ref(SHEET_ID), count)
    await settle()
    count.value = 2
    await settle()
    expect(reads).toHaveLength(1)

    reads[0]!.respond(['sword'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('sword', 2)))
  })

  it('sends a new request on an explicit refresh, even while an older one is pending', async () => {
    const { resources, texts } = await mountReaders(ref(SHEET_ID))
    await vi.waitFor(() => expect(reads).toHaveLength(1))

    let isRefreshed = false
    const refreshed = resources[0]!.refresh().then(() => {
      isRefreshed = true
    })
    await vi.waitFor(() => expect(reads).toHaveLength(2))

    reads[0]!.respond(['before the write'])
    await settle()
    expect(isRefreshed).toBe(false)
    expect(texts()).toEqual(everyReader(''))

    reads[1]!.respond(['after the write'])
    await refreshed
    await nextTick()
    expect(texts()).toEqual(everyReader('after the write'))
  })

  it('keeps the last refresh when two follow each other', async () => {
    const { resources, texts } = await mountReaders(ref(SHEET_ID))
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    reads[0]!.respond(['sword'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('sword')))

    const first = resources[0]!.refresh()
    const second = resources[1]!.refresh()
    await vi.waitFor(() => expect(reads).toHaveLength(3))
    reads[2]!.respond(['second write'])
    reads[1]!.respond(['first write'])
    await Promise.all([first, second])
    await nextTick()
    expect(texts()).toEqual(everyReader('second write'))
  })

  it('sends one request for the new sheet and ignores the late answer of the previous one', async () => {
    const sheetId = ref(SHEET_ID)
    const { texts } = await mountReaders(sheetId)
    await vi.waitFor(() => expect(readsOf(SHEET_ID)).toHaveLength(1))

    sheetId.value = OTHER_SHEET_ID
    await vi.waitFor(() => expect(readsOf(OTHER_SHEET_ID)).toHaveLength(1))
    readsOf(OTHER_SHEET_ID)[0]!.respond(['other sheet'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('other sheet')))

    readsOf(SHEET_ID)[0]!.respond(['first sheet'])
    await settle()
    expect(texts()).toEqual(everyReader('other sheet'))
    expect(reads).toHaveLength(2)
  })

  it('fills components that replace all the previous ones while the request is pending', async () => {
    const key = ref(0)
    const { texts } = await mountReaders(ref(SHEET_ID), ref(READERS), key)
    await vi.waitFor(() => expect(reads).toHaveLength(1))

    key.value++
    await nextTick()
    await settle()
    reads.forEach(read => read.respond(['sword']))
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('sword')))
  })
  it('reads again for a component mounted after a failed read', async () => {
    const count = ref(1)
    const { texts } = await mountReaders(ref(SHEET_ID), count)
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    reads[0]!.fail()
    await settle()

    count.value = 2
    await vi.waitFor(() => expect(reads).toHaveLength(2))
    reads[1]!.respond(['sword'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('sword', 2)))
  })

  it('does not wait for the pending request of a previous visit', async () => {
    await mountReaders(ref(SHEET_ID))
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    await settle()

    const { texts } = await mountReaders(ref(SHEET_ID))
    await vi.waitFor(() => expect(reads).toHaveLength(2))
    reads[1]!.respond(['after the write'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('after the write')))

    reads[0]!.respond(['before the write'])
    await settle()
    expect(texts()).toEqual(everyReader('after the write'))
  })

  it('does not join the read left by a sheet change when coming back to the first sheet', async () => {
    const sheetId = ref(SHEET_ID)
    const { texts } = await mountReaders(sheetId)
    await vi.waitFor(() => expect(readsOf(SHEET_ID)).toHaveLength(1))
    sheetId.value = OTHER_SHEET_ID
    await settle()
    sheetId.value = SHEET_ID
    await vi.waitFor(() => expect(readsOf(SHEET_ID)).toHaveLength(2))

    readsOf(SHEET_ID)[1]!.respond(['after the write'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('after the write')))
    expect(readsOf(OTHER_SHEET_ID)).toHaveLength(1)
  })

  it('requests nothing without a sheet id, then reads the sheet once it has one', async () => {
    const sheetId = ref<number | null>(null)
    const { texts } = await mountReaders(sheetId)
    await settle()
    expect(reads).toHaveLength(0)

    sheetId.value = SHEET_ID
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    reads[0]!.respond(['sword'])
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('sword')))
    expect(reads).toHaveLength(1)
  })
  it('keeps sharing the refresh after the older read it replaced has answered', async () => {
    const count = ref(1)
    const { resources, texts } = await mountReaders(ref(SHEET_ID), count)
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    const refreshed = resources[0]!.refresh()
    await vi.waitFor(() => expect(reads).toHaveLength(2))
    reads[0]!.respond(['before the write'])
    await settle()

    count.value = 2
    await settle()
    expect(reads).toHaveLength(2)
    reads[1]!.respond(['after the write'])
    await refreshed
    await vi.waitFor(() => expect(texts()).toEqual(everyReader('after the write', 2)))
  })

  it('reads a sheet again when a reader switches to it, even if another one already shows it', async () => {
    const { texts } = await mountReaders(ref(SHEET_ID), ref(1))
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    reads[0]!.respond(['before the write'])
    await vi.waitFor(() => expect(texts()).toEqual(['before the write']))

    const sheetId = ref(OTHER_SHEET_ID)
    await mountReaders(sheetId, ref(1))
    await vi.waitFor(() => expect(readsOf(OTHER_SHEET_ID)).toHaveLength(1))
    readsOf(OTHER_SHEET_ID)[0]!.respond([])
    await settle()

    sheetId.value = SHEET_ID
    await vi.waitFor(() => expect(readsOf(SHEET_ID)).toHaveLength(2))
    readsOf(SHEET_ID)[1]!.respond(['after the write'])
    await vi.waitFor(() => expect(texts()).toEqual(['after the write']))
  })
})
