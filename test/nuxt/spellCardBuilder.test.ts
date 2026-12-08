import { describe, it, expect, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import SpellCardBuilder from '../../app/components/character_builder/SpellCardBuilder.vue'
import { rollTables } from '../../server/db/seeds/data/rollTables'
import { spells } from '../../server/db/seeds/data/spells'

const CONFUSION_TABLE_ID = 77
const { name, die, entries } = rollTables.find(table => table.key === 'confusion')!

describe('SpellCardBuilder — sort à table', () => {
  it('déplie le sort avec sa table', async () => {
    registerEndpoint(`/api/catalog/roll-tables/${CONFUSION_TABLE_ID}`, () => ({ name, die, entries }))
    const spell = { ...spells.find(s => s.name === 'Confusion')!, id: 504, rollTableId: CONFUSION_TABLE_ID, school: { name: 'Enchantment' } }
    const wrapper = await mountSuspended(SpellCardBuilder, {
      props: { spell: spell as never, selected: false },
      global: { stubs: { UTooltip: { template: '<div><slot /></div>' } } },
    })
    await wrapper.find('button.cursor-pointer').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('La créature agit et se déplace normalement.'))
  })
})
