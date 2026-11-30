import { describe, expect, it } from 'vitest'
import type { BuilderState } from '../../app/composables/useCharacterBuilder'
import { pruneDraft, type AvailableContent } from '../../app/utils/pruneDraft'

// Made-up ids: 1 to 9 are public, 90 and more are private.

const choice = (progressionId: number, options: object[] = []) => ({ progressionId, options }) as unknown as AvailableContent['progressions'][number]

const PUBLIC: AvailableContent = {
  classes: [{ id: 1, subclasses: [{ id: 2 }] }],
  species: [{ id: 1 }],
  backgrounds: [{ id: 1 }],
  feats: [{ id: 3 }],
  spells: [{ id: 4 }, { id: 5 }],
  items: [{ id: 6 }],
  progressions: [choice(7, [{ featureId: 8 }]), choice(9, [{ lineageId: 5 }])],
}
const WITH_PRIVATE: AvailableContent = {
  classes: [...PUBLIC.classes, { id: 91, subclasses: [{ id: 92 }] }],
  species: [...PUBLIC.species, { id: 91 }],
  backgrounds: [...PUBLIC.backgrounds, { id: 91 }],
  feats: [...PUBLIC.feats, { id: 93 }],
  spells: [...PUBLIC.spells, { id: 94 }],
  items: [...PUBLIC.items, { id: 96 }],
  progressions: [choice(7, [{ featureId: 8 }, { featureId: 98 }]), choice(9, [{ lineageId: 5 }]), choice(97, [{ featureId: 98 }, { lineageId: 95 }])],
}

const TEXTS = { name: 'Nom', personality: 'Suggestion copiée', ideals: '', bonds: 'Lien', flaws: '', backstory: 'Histoire', alignment: 'ng' }

const createDraft = (over: Partial<BuilderState> = {}) => ({
  ...TEXTS,
  raceId: 'elf', subraceId: '5', classId: 'bard', subclass: 'Publique', subclassId: 2, backgroundId: 'sage',
  skills: ['arcana'], expertiseSkills: ['arcana'], hpMode: 'roll', hpRolled: [3], hpManual: null, level: 4,
  bonusFeatureId: 3, asiFeats: { 4: 3 }, featChoices: { 3: { ability: 'str', spellId: 4 } },
  choicePicks: { 7: ['arcana', 4] }, featurePicks: { 7: [8] }, abilityScorePicks: { 7: { str: 2 } },
  selectedCantrips: [4], selectedSpells: [5], preparedSpells: [5], selectedPactBoonCantripIds: [4],
  bookOfAncientSecretsSpellIds: [5], arcaneMysteriumSpellIds: { 6: 5 },
  equipmentSelection: { options: { 'class:bard:0': 1 }, picks: { 'class:bard:0:0:0': 'Luth' } },
  ...over,
}) as unknown as BuilderState

const createPrivateDraft = () => createDraft({
  raceId: 'private-91', subraceId: '95', classId: 'private-91', subclass: 'Homonyme', subclassId: 92, backgroundId: 'private-91',
  bonusFeatureId: 93, asiFeats: { 4: 93, 8: 3 }, featChoices: { 93: { ability: 'str' }, 3: { ability: 'str', spellId: 94 } },
  choicePicks: { 7: ['arcana', 94, 4], 97: ['x'] }, featurePicks: { 7: [8, 98], 97: [98] }, abilityScorePicks: { 97: { str: 2 } },
  selectedCantrips: [94, 4], selectedSpells: [5, 94], preparedSpells: [94], selectedPactBoonCantripIds: [94],
  bookOfAncientSecretsSpellIds: [94, 5], arcaneMysteriumSpellIds: { 6: 94, 7: 5 },
  equipmentSelection: { options: {}, picks: { a: 'private:96:Luth', b: 'Luth' } },
})

describe('draft of a character and removed access', () => {
  it('leaves a public draft as it is', () => {
    const draft = createDraft()
    expect(pruneDraft(draft, PUBLIC)).toBe(false)
    expect(draft).toEqual(createDraft())
  })

  it('leaves a private draft as it is while its account has access', () => {
    const draft = createPrivateDraft()
    expect(pruneDraft(draft, WITH_PRIVATE)).toBe(false)
    expect(draft).toEqual(createPrivateDraft())
  })

  it('removes every private choice without access, and keeps the texts and the public ones', () => {
    const draft = createPrivateDraft()
    expect(pruneDraft(draft, PUBLIC)).toBe(true)
    expect(draft).toEqual({
      ...createDraft(),
      raceId: null, subraceId: null, classId: null, subclass: null, subclassId: null, backgroundId: null,
      skills: [], expertiseSkills: [], hpMode: 'average', hpRolled: null,
      bonusFeatureId: null, asiFeats: { 8: 3 }, featChoices: { 3: { ability: 'str' } },
      choicePicks: { 7: ['arcana', 4] }, featurePicks: { 7: [8] }, abilityScorePicks: {},
      selectedCantrips: [4], selectedSpells: [5], preparedSpells: [], selectedPactBoonCantripIds: [],
      bookOfAncientSecretsSpellIds: [5], arcaneMysteriumSpellIds: { 7: 5 },
      equipmentSelection: { options: {}, picks: { b: 'Luth' } },
    })
    expect(draft).toMatchObject(TEXTS)
  })

  it('removes a private subclass or lineage from a public class or species, and nothing else', () => {
    const draft = createDraft({ subclass: 'Publique', subclassId: 92, subraceId: '95' })
    expect(pruneDraft(draft, PUBLIC)).toBe(true)
    expect(draft).toEqual(createDraft({ subclass: null, subclassId: null, subraceId: null }))
  })

  it('keeps a subrace that the catalog does not know by an id', () => {
    expect(pruneDraft(createDraft({ subraceId: 'high-elf' }), PUBLIC)).toBe(false)
  })
})
