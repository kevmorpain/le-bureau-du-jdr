import { describe, expect, it } from 'vitest'
import type { ZodTypeAny } from 'zod'
import { itemsData } from '../../server/db/seeds/data/items'
import { spells } from '../../server/db/seeds/data/spells'
import { effectSchema, formulaSchema, UNSUPPORTED_EFFECT_TYPES } from '../../shared/content-packs/effects'
import {
  choiceSchema, damageEntrySchema, featureMetaSchema, featurePrerequisiteSchema, healSchema, multiAttackSchema,
} from '../../shared/content-packs/pack'

// The public seeds are the widest set of data the app handles: a strict schema that refuses some of it has forgotten a
// field or a value.

const modules = import.meta.glob('../../server/db/seeds/data/*.ts', { eager: true })

interface Found { effects: object[], metas: object[], formulas: object[], prerequisites: object[], progressions: object[] }

function collect(value: unknown, found: Found, seen = new Set<object>()): Found {
  if (typeof value !== 'object' || value === null || seen.has(value)) return found
  seen.add(value)
  const { effects, whileActive, meta, maxUsesFormula, prerequisites, progression } = value as Record<string, unknown>
  if (Array.isArray(effects)) found.effects.push(...effects)
  if (Array.isArray(whileActive)) found.effects.push(...whileActive)
  if (meta) found.metas.push(meta)
  if (maxUsesFormula) found.formulas.push(maxUsesFormula)
  if (prerequisites) found.prerequisites.push(prerequisites)
  if (progression) found.progressions.push(progression)
  for (const child of Object.values(value)) collect(child, found, seen)
  return found
}

const found = collect(Object.values(modules).map(module => ({ ...module as object })), {
  effects: [], metas: [], formulas: [], prerequisites: [], progressions: [],
})

const refused = (schema: ZodTypeAny, values: readonly unknown[]) => values.flatMap((value) => {
  // As stored: `Infinity` becomes `null`.
  const parsed = schema.safeParse(JSON.parse(JSON.stringify(value)))
  return parsed.success ? [] : [`${JSON.stringify(value)} → ${parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(' ; ')}`]
})

const isUnsupported = (effect: object) => (UNSUPPORTED_EFFECT_TYPES as readonly string[]).includes((effect as { type: string }).type)

describe('schémas d\'un paquet et données des seeds publics', () => {
  it('accepte tous les effets que l\'application sait lire', () => {
    const effects = found.effects.filter(effect => 'type' in effect && !isUnsupported(effect))
    expect(effects.length).toBeGreaterThan(200)
    expect(refused(effectSchema, effects)).toEqual([])
  })

  it.each(UNSUPPORTED_EFFECT_TYPES)('refuse l\'effet « %s », que rien ne lit', (type) => {
    expect(effectSchema.safeParse({ type, value: {} }).success).toBe(false)
  })

  it('accepte toutes les métadonnées, formules et prérequis', () => {
    expect(found.metas.length).toBeGreaterThan(20)
    expect(refused(featureMetaSchema, found.metas)).toEqual([])
    expect(found.formulas.length).toBeGreaterThan(20)
    expect(refused(formulaSchema, found.formulas)).toEqual([])
    const prerequisites = found.prerequisites.filter(value => !Array.isArray(value))
    expect(prerequisites.length).toBeGreaterThan(10)
    expect(refused(featurePrerequisiteSchema, prerequisites)).toEqual([])
  })

  it('accepte tous les points de choix', () => {
    expect(found.progressions.length).toBeGreaterThan(10)
    expect(refused(choiceSchema, found.progressions.map(choice => ({ replaceable: false, ...choice })))).toEqual([])
  })

  it('accepte les dégâts, les soins et les attaques multiples de tous les sorts', () => {
    expect(refused(damageEntrySchema, spells.flatMap(spell => spell.damages ?? []))).toEqual([])
    expect(refused(healSchema, spells.flatMap(spell => spell.heal ? [spell.heal] : []))).toEqual([])
    expect(refused(multiAttackSchema, spells.flatMap(spell => spell.multiAttack ? [spell.multiAttack] : []))).toEqual([])
  })

  it('a des objets de chaque type à comparer', () => {
    expect(new Set(itemsData.map(item => item.itemType))).toEqual(new Set(['weapon', 'armor', 'equipment', 'tool']))
  })
})
