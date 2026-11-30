import { describe, expect, it } from 'vitest'
import { getEarlierFeatIds, getUnmetFeatRequirement, type FeatRequirement, type FeatTaker } from '../../shared/rules/featRequirements'

const NOTHING: FeatRequirement = { level: null, speciesId: null, backgroundId: null, featureId: null, isGiven: false }
const TAKER: FeatTaker = { level: 4, speciesId: 1, backgroundId: 2, featureIds: [3] }

const getUnmet = (requirement: Partial<FeatRequirement>, taker: Partial<FeatTaker> = {}) =>
  getUnmetFeatRequirement({ ...NOTHING, ...requirement }, { ...TAKER, ...taker })

describe('requirements of a feat', () => {
  it('asks for nothing by default', () => {
    expect(getUnmetFeatRequirement(undefined, TAKER)).toBeNull()
    expect(getUnmet({}, { speciesId: null, backgroundId: null, featureIds: [] })).toBeNull()
  })

  it('checks each requirement', () => {
    expect(getUnmet({ level: 4, speciesId: 1, backgroundId: 2, featureId: 3 })).toBeNull()
    expect(getUnmet({ level: 5 })).toBe('level')
    expect(getUnmet({ speciesId: 9 })).toBe('species')
    expect(getUnmet({ backgroundId: 9 })).toBe('background')
    expect(getUnmet({ featureId: 9 })).toBe('feature')
    expect(getUnmet({ isGiven: true })).toBe('given')
  })

  it('is never met when what is required no longer exists, even without a species or a background', () => {
    expect(getUnmet({ speciesId: 0 }, { speciesId: null })).toBe('species')
    expect(getUnmet({ backgroundId: 0 }, { backgroundId: null })).toBe('background')
    expect(getUnmet({ featureId: 0 }, { featureIds: [] })).toBe('feature')
  })
})

describe('feats taken before another one', () => {
  const taken = [{ featureId: 1, level: 4 }, { featureId: 2, level: 8 }, { featureId: 3, level: null }]

  it('counts the lower levels, and the bonus feat for all the others', () => {
    expect(getEarlierFeatIds(taken, { featureId: 1, level: 4 })).toEqual([3])
    expect(getEarlierFeatIds(taken, { featureId: 2, level: 8 })).toEqual([1, 3])
    expect(getEarlierFeatIds(taken, { featureId: 9, level: 4 })).toEqual([3])
    expect(getEarlierFeatIds(taken, { featureId: 3, level: null })).toEqual([])
  })
})
