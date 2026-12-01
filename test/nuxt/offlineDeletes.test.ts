import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerEndpoint } from '@nuxt/test-utils/runtime'
import { getQuery, readBody, type H3Event } from 'h3'
import { useCharacterProficiencyOverrides } from '../../app/composables/character/useCharacterProficiencyOverrides'
import { useCharacterSpells } from '../../app/composables/character/useCharacterSpells'
import { readQueue, writeQueue, type QueuedMutation } from '../../app/utils/offlineQueue'

const SHEET_ID = 4343
const URL = `/api/character_sheets/${SHEET_ID}`
const TOOL = 'Outils d\'artisan / forge & co + 100 % été'

let serverVersion = 'v1'
const received: unknown[] = []

const record = (resource: string) => async (event: H3Event) => {
  received.push({ resource, method: event.method, query: getQuery(event), body: await readBody(event) })
  return { success: true }
}

registerEndpoint(URL, () => ({ updatedAt: serverVersion }))
registerEndpoint(`${URL}/spells`, () => [])
for (const resource of ['spells', 'proficiency-overrides']) {
  registerEndpoint(`${URL}/${resource}`, { method: 'DELETE', handler: record(resource) })
}
registerEndpoint(`${URL}/spell-slots`, { method: 'PUT', handler: record('spell-slots') })

const setOnline = (isOnline: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(isOnline)
  window.dispatchEvent(new Event(isOnline ? 'online' : 'offline'))
}

const deleted = (resource: string, query: Record<string, string>) => ({ resource, method: 'DELETE', query, body: undefined })

const SPELL_DELETED = deleted('spells', { spellId: '901' })
const TOOL_DELETED = deleted('proficiency-overrides', { proficiencyType: 'tool', value: TOOL })
const SLOTS_SAVED = { resource: 'spell-slots', method: 'PUT', query: {}, body: [{ slotLevel: 1, used: 2 }] }

const legacyQueue = (): QueuedMutation[] => {
  const common = { characterId: SHEET_ID, ts: 1, baseVersion: 'v1' }
  return [
    { ...common, id: 'a', endpoint: `${URL}/spells`, method: 'DELETE', body: { spellId: 901 }, dedupeKey: 'spell:901' },
    { ...common, id: 'b', endpoint: `${URL}/proficiency-overrides`, method: 'DELETE', body: { proficiencyType: 'tool', value: TOOL } },
    { ...common, id: 'c', endpoint: `${URL}/spell-slots`, method: 'PUT', body: [{ slotLevel: 1, used: 2 }], dedupeKey: 'spell-slots' },
  ]
}

const removeBoth = async () => {
  const sheet = ref({ id: SHEET_ID, proficiencyOverrides: [] } as unknown as CharacterSheet)
  await useCharacterSpells(sheet).removeSpell(901)
  await useCharacterProficiencyOverrides(sheet).removeProficiencyOverride('tool', TOOL)
}

beforeEach(() => {
  localStorage.clear()
  received.length = 0
  serverVersion = 'v1'
  setOnline(true)
  setBaseVersion(SHEET_ID, 'v1')
  useOfflineSync().conflicts.value = []
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('suppressions de la fiche', () => {
  it('en ligne, la cible part dans la requête, sans corps', async () => {
    await removeBoth()

    expect(received).toEqual([SPELL_DELETED, TOOL_DELETED])
    expect(readQueue(SHEET_ID)).toEqual([])
  })

  it('hors ligne, elles attendent puis partent de la même façon', async () => {
    setOnline(false)
    await removeBoth()
    expect(received).toEqual([])
    expect(readQueue(SHEET_ID)).toHaveLength(2)

    setOnline(true)
    await useOfflineSync().flushAll()
    expect(received).toEqual([SPELL_DELETED, TOOL_DELETED])
    expect(readQueue(SHEET_ID)).toEqual([])
  })

  it('une suppression mise en file à l\'ancien format est appliquée et ne bloque plus la suite', async () => {
    writeQueue(SHEET_ID, legacyQueue())

    await useOfflineSync().flushAll()

    expect(received).toEqual([SPELL_DELETED, TOOL_DELETED, SLOTS_SAVED])
    expect(readQueue(SHEET_ID)).toEqual([])
  })

  it('elle l\'est aussi quand le joueur la garde après un conflit', async () => {
    const sync = useOfflineSync()
    serverVersion = 'elsewhere'
    writeQueue(SHEET_ID, legacyQueue())
    await sync.flushAll()
    expect(sync.hasConflict.value).toBe(true)
    expect(received).toEqual([])

    await sync.resolveConflictWith(SHEET_ID, { sheetBody: null, droppedGroups: ['spell-slots'] })
    expect(received).toEqual([SPELL_DELETED, TOOL_DELETED])
    expect(readQueue(SHEET_ID)).toEqual([])
  })
})
