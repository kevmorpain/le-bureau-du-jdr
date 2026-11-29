import { describe, it, expect, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { baseScores, mountSheet } from './fixtures/mountSheet'

beforeEach(() => {
  localStorage.clear()
})

const mountCharacter = () => mountSheet({ scores: baseScores(10, 10, 10, 10), classes: [{ classId: 1, level: 5 }] })

describe('désactiver un état', () => {
  it('lève toutes ses conséquences sans le retirer, et les remet à la réactivation', async () => {
    const s = await mountCharacter()
    s.toggleCondition('stunned')
    await nextTick()
    expect(s.blockingConditions.value).toEqual(['stunned'])
    expect(s.effectiveSpeed.value).toBe(0)
    expect(s.saveStatuses.value.dex!.autoFail).toBe(true)

    s.setConditionDisabled('stunned', true)
    await nextTick()
    expect(s.presentConditions.value).toEqual(['stunned'])
    expect(s.activeConditions.value).toEqual([])
    expect(s.blockingConditions.value).toEqual([])
    expect(s.effectiveSpeed.value).toBe(9)
    expect(s.saveStatuses.value.dex!.autoFail).toBe(false)

    s.setConditionDisabled('stunned', false)
    await nextTick()
    expect(s.blockingConditions.value).toEqual(['stunned'])
  })

  it('sa durée continue ; arrivé au bout, il ne laisse pas de trace', async () => {
    const s = await mountCharacter()
    s.toggleCondition('stunned', 2)
    s.setConditionDisabled('stunned', true)
    await nextTick()

    s.elapseDurations({ announce: false })
    expect(s.conditionRounds.value.stunned).toBe(1)
    s.elapseDurations({ announce: false })
    await nextTick()
    expect(s.presentConditions.value).toEqual([])

    s.toggleCondition('stunned')
    await nextTick()
    expect(s.activeConditions.value).toEqual(['stunned'])
  })

  it('réactiver un état qui empêche d\'agir rompt la concentration ; le désactiver ne la rend pas', async () => {
    const s = await mountCharacter()
    s.toggleCondition('paralyzed')
    s.setConditionDisabled('paralyzed', true)
    s.setFreeConcentration('Ténèbres')
    await nextTick()
    expect(s.isConcentrating.value).toBe(true)

    s.setConditionDisabled('paralyzed', false)
    expect(s.isConcentrating.value).toBe(false)
    s.setConditionDisabled('paralyzed', true)
    expect(s.isConcentrating.value).toBe(false)
  })

  it('ancienne fiche : cocher un état désactivé le réactive au lieu de le retirer', async () => {
    const s = await mountCharacter()
    s.toggleCondition('prone')
    s.setConditionDisabled('prone', true)
    await nextTick()

    s.toggleCondition('prone')
    await nextTick()
    expect(s.activeConditions.value).toEqual(['prone'])
    s.toggleCondition('prone')
    await nextTick()
    expect(s.presentConditions.value).toEqual([])
  })

  it('un état qui n\'empêche pas d\'agir ne bloque rien', async () => {
    const s = await mountCharacter()
    s.toggleCondition('frightened')
    await nextTick()
    expect(s.blockingConditions.value).toEqual([])
  })
})
