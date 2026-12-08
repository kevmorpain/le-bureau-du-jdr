import { describe, expect, it } from 'vitest'
import { featureFamily, type FeatureFamily } from '../../shared/rules/featureFamilies'
import { dwarf } from '../../server/db/seeds/data/dwarf'
import { grandAncienFeatures, warlockFeatures } from '../../server/db/seeds/data/warlock'
import { warlockInvocations } from '../../server/db/seeds/data/warlock_invocations'
import { featsData } from '../../server/db/seeds/data/feats'

const noCarriers = new Set<number>()

describe('featureFamily', () => {
  it('keeps a feature without effects as a reminder', () => {
    expect(featureFamily({ id: 1, effects: [] }, noCarriers)).toBe('reminder')
  })

  it('counts a feature whose effects are all applied by the sheet', () => {
    expect(featureFamily({ id: 1, effects: [{ type: 'darkvision', value: { range: 18 } }] }, noCarriers)).toBe('counted')
  })

  it('keeps a conditional advantage as a reminder even next to a counted effect', () => {
    const effects = [
      { type: 'advantage', value: { rollType: 'saving_throw', ability: 'all', condition: 'poison' } },
      { type: 'damage_resistance', value: { damageType: 'poison' } },
    ]
    expect(featureFamily({ id: 1, effects }, noCarriers)).toBe('reminder')
  })

  it('files a choice carrier and level-based grants under progression', () => {
    expect(featureFamily({ id: 7, effects: [] }, new Set([7]))).toBe('progression')
    expect(featureFamily({ id: 1, effects: [{ type: 'asi_or_feat', value: {} }] }, noCarriers)).toBe('progression')
  })

  it('lets the catalogue override the derived family', () => {
    const feature = { id: 1, effects: [{ type: 'damage_resistance', value: { damageType: 'psychic' } }], meta: { sheetDisplay: 'reminder' as const } }
    expect(featureFamily(feature, noCarriers)).toBe('reminder')
  })
})

describe('featureFamily — contract on a dwarf warlock (Grand Ancien, Pact of the Tome)', () => {
  const hillDwarf = dwarf.lineages.find(l => l.name === 'Nain des collines')!
  const features = [
    ...dwarf.baseTraits.map(t => ({ owner: 'Nain', ...t })),
    ...hillDwarf.traits.map(t => ({ owner: 'Nain des collines', ...t })),
    ...warlockFeatures.map(f => ({ owner: 'Occultiste', ...f })),
    ...grandAncienFeatures.map(f => ({ owner: 'Grand Ancien', ...f })),
    ...warlockInvocations.map(f => ({ owner: 'Manifestation', ...f })),
    ...featsData.map(f => ({ owner: 'Don', ...f })),
  ]
  // The dwarf tool choice is stored as a pick whose effect is a tool proficiency.
  const pickEffects: Record<string, unknown[]> = {
    'Nain/Maîtrise des outils': [{ type: 'tool_proficiency', value: 'Outils de forgeron' }],
  }
  const choiceCarriers = new Set(['Occultiste/Manifestations occultes', 'Occultiste/Faveur de pacte'])

  const familyOf = (owner: string, name: string): FeatureFamily => {
    const index = features.findIndex(f => f.owner === owner && f.name === name)
    expect(index, `${owner}/${name}`).toBeGreaterThanOrEqual(0)
    const feature = features[index]!
    const key = `${owner}/${name}`
    return featureFamily(
      { id: index, effects: [...(feature.effects ?? []), ...(pickEffects[key] ?? [])], meta: 'meta' in feature ? feature.meta as never : null },
      choiceCarriers.has(key) ? new Set([index]) : noCarriers,
    )
  }

  it.each([
    ['Nain', 'Vitesse'],
    ['Nain', 'Résistance naine'],
    ['Nain', 'Connaissance de la pierre'],
    ['Grand Ancien', 'Esprit éveillé'],
    ['Grand Ancien', 'Bouclier mental'],
    ['Manifestation', 'Livre des secrets anciens'],
    ['Manifestation', 'Esprit occulte'],
    ['Manifestation', 'Don des protecteurs'],
    ['Manifestation', 'Armure d\'ombres'],
    ['Manifestation', 'Décharge déchirante'],
    ['Don', 'Observateur'],
  ])('%s — %s stays among the reminders', (owner, name) => {
    expect(familyOf(owner, name)).toBe('reminder')
  })

  it.each([
    ['Nain', 'Augmentation de caractéristiques'],
    ['Nain', 'Vision dans le noir'],
    ['Nain', 'Entraînement aux armes naines'],
    ['Nain', 'Langues'],
    ['Nain', 'Maîtrise des outils'],
    ['Nain des collines', 'Augmentation de caractéristiques'],
    ['Nain des collines', 'Ténacité naine'],
  ])('%s — %s is already counted on the sheet', (owner, name) => {
    expect(familyOf(owner, name)).toBe('counted')
  })

  it.each([
    ['Occultiste', 'Amélioration de caractéristiques'],
    ['Occultiste', 'Manifestations occultes'],
    ['Grand Ancien', 'Sorts étendus'],
  ])('%s — %s belongs to the progression', (owner, name) => {
    expect(familyOf(owner, name)).toBe('progression')
  })
})
