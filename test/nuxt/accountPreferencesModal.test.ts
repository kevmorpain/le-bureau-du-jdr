import { describe, it, expect, afterEach, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { readBody } from 'h3'
import AccountPreferencesModal from '../../app/components/AccountPreferencesModal.vue'

const puts: unknown[] = []
registerEndpoint('/api/account/preferences', () => ({ preferences: { theme: 'plum', diceRolls: false } }))
registerEndpoint('/api/account/preferences', {
  method: 'PUT',
  handler: async (event) => {
    const preferences = await readBody(event)
    puts.push(preferences)
    return { preferences }
  },
})

const mounted: { unmount: () => void }[] = []
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

describe('préférences du compte, menu général', () => {
  it('règle le thème des fiches sans toucher aux autres réglages', async () => {
    const wrapper = await mountSuspended(AccountPreferencesModal, { props: { open: false } })
    mounted.push(wrapper)
    await wrapper.setProps({ open: true } as Record<string, unknown>)

    const option = (value: string) => document.body.querySelector<HTMLButtonElement>(`[role="radio"][value="${value}"]`)
    await vi.waitFor(() => expect(option('plum')?.getAttribute('aria-checked')).toBe('true'))
    option('fir')!.click()
    await vi.waitFor(() => expect(puts).toEqual([{ theme: 'fir', diceRolls: false }]))
  })
})
