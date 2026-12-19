import { describe, it, expect } from 'vitest'
import type { FeatureDef } from '../../server/db/seeds/lib/seedClass'
import { clercSubclasses } from '../../server/db/seeds/data/clerc'
import { maneuverFeatures } from '../../server/db/seeds/data/maneuvers'
import { moineFeatures } from '../../server/db/seeds/data/moine'
import { hasHitSpends, offerAttackSpends, type AttackSpend, type AttackState } from '../../shared/rules/attackSpends'

let nextId = 1
const spendOf = (feature: FeatureDef, remaining: number | null = 3): AttackSpend => {
  const { cost, trigger } = feature.meta!
  return { featureId: nextId++, name: feature.name, trigger: trigger!, resource: cost!.resource, amount: cost!.amount as number, remaining }
}
const maneuver = (name: string, remaining?: number | null) => spendOf(maneuverFeatures.find(f => f.name === name)!, remaining)
const stunningStrike = (remaining?: number) => spendOf(moineFeatures.find(f => f.name === 'Frappe étourdissante')!, remaining)
const guidedStrike = () => spendOf(clercSubclasses.flatMap(s => s.features).find(f => f.name === 'Conduit divin : Frappe guidée')!)

const melee: AttackState = { isMelee: true, hit: null, paid: [] }
const offered = (spends: AttackSpend[], state: AttackState) =>
  Object.fromEntries(offerAttackSpends(spends, state).map(o => [o.name, o.blockedBy]))

describe('dépenses proposées pendant une attaque d\'arme', () => {
  it('seules les manœuvres de l\'attaque ont un déclencheur : ni Parade, ni Riposte, ni Balayage', () => {
    expect(maneuverFeatures.filter(f => f.meta?.trigger).map(f => f.name).sort()).toEqual([
      'Attaque menaçante', 'Attaque précise', 'Croc-en-jambe', 'Diversion', 'Désarmement', 'Manœuvre tactique', 'Provocation', 'Repousser',
    ].sort())
  })

  it('au jet : Attaque précise et Frappe guidée ; à la touche, seulement si l\'attaque a touché', () => {
    const spends = [maneuver('Attaque précise'), maneuver('Croc-en-jambe'), guidedStrike()]
    expect(offered(spends, melee)).toEqual({ 'Attaque précise': null, 'Conduit divin : Frappe guidée': null })
    expect(offered(spends, { ...melee, hit: false })).toEqual({ 'Attaque précise': 'result_known', 'Conduit divin : Frappe guidée': 'result_known' })
    expect(offered(spends, { ...melee, hit: true })).toMatchObject({ 'Croc-en-jambe': null })
  })

  it('une seule manœuvre par attaque, mais Frappe guidée reste possible', () => {
    const precise = maneuver('Attaque précise')
    const spends = [precise, maneuver('Croc-en-jambe'), guidedStrike()]
    expect(offered(spends, { ...melee, hit: true, paid: [precise.featureId] })).toEqual({
      'Attaque précise': 'paid', 'Croc-en-jambe': 'one_per_attack', 'Conduit divin : Frappe guidée': 'result_known',
    })
    expect(offered(spends, { ...melee, paid: [precise.featureId] })).toMatchObject({ 'Conduit divin : Frappe guidée': null })
  })

  it('Frappe étourdissante : au corps à corps seulement, et pas sans ki', () => {
    expect(offered([stunningStrike()], { ...melee, hit: true })).toEqual({ 'Frappe étourdissante': null })
    expect(offered([stunningStrike(0)], { ...melee, hit: true })).toEqual({ 'Frappe étourdissante': 'cannot_pay' })
    expect(offered([stunningStrike()], { isMelee: false, hit: true, paid: [] })).toEqual({})
    expect(hasHitSpends([stunningStrike()], false)).toBe(false)
    expect(hasHitSpends([stunningStrike()], true)).toBe(true)
  })

  it('une réserve sans limite paie toujours', () => {
    expect(offered([maneuver('Provocation', null)], { ...melee, hit: true })).toEqual({ Provocation: null })
  })
})
