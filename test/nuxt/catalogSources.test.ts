import { describe, it, expect, beforeAll } from 'vitest'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../server/db/schema'
import { CreatureSize } from '../../server/db/schema/character_species'
import {
  loadClasses,
  loadSpecies,
  loadSubclasses,
  loadFeats,
  loadInvocations,
  loadClassFeatures,
  loadBackgrounds,
  loadSpells,
} from '../../server/utils/catalogSources'
import { replayMigrations } from '../fixtures/migrations'

// Contrat des loaders de listes de référence : la FORME exacte dont dépendent le builder, la fiche
// et les endpoints `/api/catalog/*`. `db` injecté (libsql ici, D1 en prod).

const FIGHTER = 1
const WARLOCK = 2
const SUBCLASS_WITH_SPELLS = 10

let orm: ReturnType<typeof drizzle>

beforeAll(async () => {
  const client = createClient({ url: ':memory:' })
  await client.execute('PRAGMA foreign_keys = ON')
  await replayMigrations(client)
  orm = drizzle(client, { schema, casing: 'snake_case' })

  // Classes (Guerrier id 1, Occultiste id 2) — loadClasses trie par id de classe.
  await orm.insert(schema.classes).values([
    { id: FIGHTER, name: 'Guerrier', hitDice: '1d10' },
    { id: WARLOCK, name: 'Occultiste', hitDice: '1d8', spellcastingType: 'pact' },
  ])

  // Sous-classes du Guerrier — insérées dans le désordre pour vérifier le tri par nom asc.
  // L'Occultiste n'en a AUCUNE (vérifie subclasses: []).
  await orm.insert(schema.subclasses).values([
    { id: 11, classId: FIGHTER, name: 'Chevalier occulte', description: 'desc CO' },
    { id: 10, classId: FIGHTER, name: 'Champion', description: 'desc Champ' },
  ])

  // Espèces — insérées dans le désordre, loadSpecies trie par nom asc (Aasimar < Elfe < Nain).
  await orm.insert(schema.characterSpecies).values([
    { id: 1, name: 'Elfe', size: CreatureSize.Medium, speed: 30 },
    { id: 2, name: 'Nain', size: CreatureSize.Medium, speed: 25 },
    { id: 3, name: 'Aasimar', size: CreatureSize.Medium, speed: 30 },
  ])

  await orm.insert(schema.effects).values([
    { id: 1, type: 'skill_proficiency', value: { skill: 'perception' } },
    { id: 2, type: 'proficiency', value: 'armes de guerre' },
  ])

  // Dons (feature_type='feat') — insérés dans le désordre, loadFeats trie par nom (fr).
  await orm.insert(schema.features).values([
    { id: 100, name: 'Chanceux', featureType: 'feat', description: 'desc Chanceux' },
    { id: 101, name: 'Alerte', featureType: 'feat', description: 'desc Alerte', prerequisites: { minAbilityScore: { abilities: ['dex'], score: 13 } } },
  ])
  await orm.insert(schema.featureEffects).values({ featureId: 100, effectId: 1 })

  // Faveur permanente (feature_type='boon') : son propre catalogue, jamais mêlée aux dons.
  await orm.insert(schema.effects).values([
    { id: 30, type: 'ability_increase', value: { ability: 'con', amount: 2 } },
    { id: 31, type: 'ability_max_increase', value: { ability: 'con', amount: 2 } },
  ])
  await orm.insert(schema.features).values({ id: 105, name: 'Manuel de vitalité', featureType: 'boon', description: 'desc Manuel' })
  await orm.insert(schema.featureEffects).values([{ featureId: 105, effectId: 30 }, { featureId: 105, effectId: 31 }])

  // Porteurs de maîtrises du Guerrier : départ (JS + armure) et multiclassage. L'Occultiste n'en a pas.
  await orm.insert(schema.effects).values([
    { id: 10, type: 'saving_throw_proficiency', value: { ability: 'str' } },
    { id: 11, type: 'proficiency', value: 'all_armor' },
    { id: 12, type: 'proficiency', value: 'light' },
  ])
  await orm.insert(schema.features).values([
    { id: 300, name: 'Maîtrises de la classe', featureType: 'proficiency_grant', classId: FIGHTER, levelRequired: 1 },
    { id: 301, name: 'Maîtrises de multiclassage', featureType: 'multiclass_proficiency_grant', classId: FIGHTER, levelRequired: 1 },
  ])
  await orm.insert(schema.featureEffects).values([
    { featureId: 300, effectId: 10 },
    { featureId: 300, effectId: 11 },
    { featureId: 301, effectId: 12 },
  ])

  // Invocations (feature_type='eldritch_invocation') — l'une avec levelRequired, l'autre null
  // (→ défaut 1) + prérequis de pacte + un effet.
  await orm.insert(schema.features).values([
    { id: 200, name: 'Manifestation niv.5', featureType: 'eldritch_invocation', classId: WARLOCK, levelRequired: 5, tag: 'invocation' },
    { id: 201, name: 'Manifestation Lame', featureType: 'eldritch_invocation', classId: WARLOCK, tag: 'invocation', prerequisites: { requiredPactBoon: 'blade' } },
  ])
  await orm.insert(schema.featureEffects).values({ featureId: 201, effectId: 2 })

  // Styles de combat du Guerrier (tag fighting_style) — insérés dans le désordre, triés par id.
  await orm.insert(schema.features).values([
    { id: 212, name: 'Duel', featureType: 'fighting_style', classId: FIGHTER, tag: 'fighting_style', description: 'desc Duel' },
    { id: 210, name: 'Archerie', featureType: 'fighting_style', classId: FIGHTER, tag: 'fighting_style', description: 'desc Archerie' },
    { id: 211, name: 'Défense', featureType: 'fighting_style', classId: FIGHTER, tag: 'fighting_style', description: 'desc Défense' },
  ])

  // Capacités passives (loadClassFeatures) : l'une de classe, l'une de sous-classe (Champion), l'une sans niveau ;
  // puis les exclues : option taguée, sans effet, d'un autre type, d'une autre édition.
  await orm.insert(schema.effects).values([
    { id: 20, type: 'ability_increase', value: { ability: 'str', amount: 4 } },
    { id: 21, type: 'ability_max_increase', value: { ability: 'str', amount: 4 } },
    { id: 22, type: 'half_proficiency', value: { abilities: ['str', 'dex', 'con'], rounding: 'up' } },
    { id: 23, type: 'initiative_bonus', value: { amount: 1 } },
  ])
  await orm.insert(schema.features).values([
    { id: 400, name: 'Capacité de classe', featureType: 'class_feature', classId: FIGHTER, levelRequired: 20 },
    { id: 401, name: 'Capacité de sous-classe', featureType: 'subclass_feature', classId: FIGHTER, subclassId: 10, levelRequired: 7 },
    { id: 402, name: 'Capacité sans niveau', featureType: 'class_feature', classId: FIGHTER },
    { id: 403, name: 'Option taguée', featureType: 'class_feature', classId: FIGHTER, levelRequired: 1, tag: 'fighting_style' },
    { id: 404, name: 'Capacité sans effet', featureType: 'class_feature', classId: FIGHTER, levelRequired: 1 },
  ])
  await orm.insert(schema.featureEffects).values([
    { featureId: 400, effectId: 20 },
    { featureId: 400, effectId: 21 },
    { featureId: 401, effectId: 22 },
    { featureId: 402, effectId: 23 },
    { featureId: 403, effectId: 23 },
    { featureId: 200, effectId: 23 }, // une manifestation n'est pas une capacité de classe
  ])

  // Historiques : 2 globaux (character_sheet_id NULL) + 1 homebrew rattaché à la fiche 42.
  await orm.insert(schema.backgrounds).values([
    { id: 1, name: 'Sage' },
    { id: 2, name: 'Acolyte' },
    { id: 3, name: 'Passé mystérieux', characterSheetId: 42 },
  ])

  // Contenu 5.5 (ruleset '5.5') — DOIT rester invisible aux loaders par défaut (ruleset '5'),
  // le filet anti-pollution du builder 2014 (Lot A). Tout ce qui précède est en '5' par défaut.
  await orm.insert(schema.characterSpecies).values({ id: 4, name: 'Goliath', size: CreatureSize.Medium, speed: 30, ruleset: '5.5' })
  await orm.insert(schema.classes).values({ id: 3, name: 'Barde', hitDice: '1d8', ruleset: '5.5' })
  await orm.insert(schema.features).values({ id: 102, name: 'Vigilant', featureType: 'feat', description: 'don 5.5', ruleset: '5.5' })
  await orm.insert(schema.backgrounds).values({ id: 4, name: 'Guide', ruleset: '5.5' })

  // Guerrier 5.5 HOMONYME (id 5) + sa sous-classe : prouve que loadSubclasses résout par
  // (nom, ruleset) — sans le filtre, `.limit(1)` sur le nom seul serait non déterministe.
  await orm.insert(schema.classes).values({ id: 5, name: 'Guerrier', hitDice: '1d10', ruleset: '5.5' })
  await orm.insert(schema.subclasses).values({ id: 50, classId: 5, name: 'Arcaniste (2024)', description: 'desc 5.5' })
  await orm.insert(schema.features).values({ id: 405, name: 'Capacité 5.5', featureType: 'class_feature', classId: 5, levelRequired: 1, ruleset: '5.5' })
  await orm.insert(schema.featureEffects).values({ featureId: 405, effectId: 23 })

  // Sorts : « Projectile magique » DUPLIQUÉ par édition (contenu divergent, 0089) + un cantrip
  // 2014. Listes de classe datées : Guerrier 2014 → sort '5', Guerrier 5.5 → sort '5.5'.
  await orm.insert(schema.magicSchools).values({ id: 1, name: 'Évocation' })
  await orm.insert(schema.spells).values([
    { id: 1, name: 'Projectile magique', level: 1, castingTime: '1 action', range: 36, duration: 'Instantané', schoolId: 1 },
    { id: 2, name: 'Projectile magique', level: 1, castingTime: '1 action', range: 36, duration: 'Instantané', schoolId: 1, ruleset: '5.5' },
    { id: 3, name: 'Lumière', level: 0, castingTime: '1 action', range: 0, duration: '1 heure', schoolId: 1 },
  ])
  await orm.insert(schema.spellClasses).values([
    { spellId: 1, classId: 1 }, // Guerrier 2014 (ruleset '5' par défaut)
    { spellId: 2, classId: 5, ruleset: '5.5' }, // Guerrier 5.5
  ])

  // Contenu d'EXTENSION gaté (source 'tasha', ruleset '5') — invisible aux loaders par défaut,
  // visible seulement avec extended=true (cf. shared/rules/source.ts). Tous en '5' → ne change
  // AUCUNE assertion par défaut ci-dessus (elles filtrent implicitement source='core').
  await orm.insert(schema.characterSpecies).values({ id: 5, name: 'Fadette', size: CreatureSize.Small, speed: 30, source: 'tasha' })
  await orm.insert(schema.features).values([
    { id: 103, name: 'Faveur des fées', featureType: 'feat', description: 'don Tasha', source: 'tasha' },
    { id: 202, name: 'Invocation gatée', featureType: 'eldritch_invocation', classId: WARLOCK, tag: 'invocation', source: 'tasha' },
  ])
  await orm.insert(schema.subclasses).values({ id: 12, classId: FIGHTER, name: 'Sous-classe gatée', description: 'desc gatée', source: 'tasha' })
  await orm.insert(schema.backgrounds).values({ id: 5, name: 'Historique gaté', source: 'tasha' })
  await orm.insert(schema.spells).values({ id: 4, name: 'Sort gaté', level: 1, castingTime: '1 action', range: 36, duration: 'Instantané', schoolId: 1, source: 'tasha' })
  await orm.insert(schema.spellClasses).values([
    { spellId: 4, classId: FIGHTER }, // sort gaté sur la liste Guerrier 2014
    { spellId: 3, classId: FIGHTER, source: 'tasha' }, // sort socle ajouté à la liste par un autre livre
  ])
  // Spell 1 is on the class list too, and spell 4 stays hidden without the extended content.
  await orm.insert(schema.spellSubclasses).values([1, 3, 4].map(spellId => ({ spellId, subclassId: SUBCLASS_WITH_SPELLS })))
})

describe('loadClasses', () => {
  it('classes triées par id, sous-classes imbriquées triées par nom, classe sans sous-classe → []', async () => {
    const classes = await loadClasses(orm)
    expect(classes.map(c => c.name)).toEqual(['Guerrier', 'Occultiste'])

    const fighter = classes[0]!
    expect(fighter.hitDice).toBe('1d10')
    expect(fighter.subclasses.map(s => s.name)).toEqual(['Champion', 'Chevalier occulte'])

    const warlock = classes[1]!
    expect(warlock.subclasses).toEqual([])
  })

  it('maîtrises de chaque classe lues sur ses porteurs : départ, JS, multiclassage', async () => {
    const [fighter, warlock] = await loadClasses(orm)
    expect(fighter!.proficiencies).toEqual({
      start: [{ type: 'proficiency', value: 'all_armor' }],
      savingThrows: [{ type: 'saving_throw_proficiency', value: { ability: 'str' } }],
      multiclass: [{ type: 'proficiency', value: 'light' }],
    })
    expect(warlock!.proficiencies).toEqual({ start: [], savingThrows: [], multiclass: [] })
  })
})

describe('loadSpecies', () => {
  it('liste plate {id, name} triée par nom', async () => {
    const species = await loadSpecies(orm)
    expect(species).toEqual([
      { id: 3, name: 'Aasimar' },
      { id: 1, name: 'Elfe' },
      { id: 2, name: 'Nain' },
    ])
  })
})

describe('loadSubclasses', () => {
  it('sous-classes d\'une classe par nom {id, name, description}', async () => {
    const subs = await loadSubclasses(orm, 'Guerrier')
    expect(subs.map(s => s.name)).toEqual(['Champion', 'Chevalier occulte'])
    expect(subs[0]).toEqual({ id: 10, name: 'Champion', description: 'desc Champ' })
  })

  it('classe inconnue → []', async () => {
    expect(await loadSubclasses(orm, 'Inconnue')).toEqual([])
  })
})

describe('loadFeats', () => {
  it('dons triés par nom (fr), effets bakés, prérequis charriés', async () => {
    const feats = await loadFeats(orm)
    expect(feats.map(f => f.name)).toEqual(['Alerte', 'Chanceux'])

    const alerte = feats[0]!
    expect(alerte.prerequisites).toEqual({ minAbilityScore: { abilities: ['dex'], score: 13 } })
    expect(alerte.effects).toEqual([])

    const chanceux = feats[1]!
    expect(chanceux.effects).toHaveLength(1)
    expect(chanceux.effects[0]!.type).toBe('skill_proficiency')
    expect(chanceux.effects[0]!.value).toEqual({ skill: 'perception' })
  })
})

describe('loadFeats et les faveurs', () => {
  it('ne rend jamais de faveur', async () => {
    expect((await loadFeats(orm)).map(f => f.name)).not.toContain('Manuel de vitalité')
  })
})

describe('loadInvocations', () => {
  it('levelRequired (défaut 1 si null), prérequis, effets {type, value}', async () => {
    const invs = await loadInvocations(orm)
    const byId = new Map(invs.map(i => [i.id, i]))

    expect(byId.get(200)!.levelRequired).toBe(5)
    expect(byId.get(200)!.prerequisites).toBeNull()

    const lame = byId.get(201)!
    expect(lame.levelRequired).toBe(1) // null → défaut 1
    expect(lame.prerequisites).toEqual({ requiredPactBoon: 'blade' })
    expect(lame.effects).toEqual([{ type: 'proficiency', value: 'armes de guerre' }])
  })
})

describe('loadClassFeatures', () => {
  it('capacités passives de classe et de sous-classe qui portent des effets, avec leur niveau (option taguée, capacité sans effet et manifestation exclues)', async () => {
    expect(await loadClassFeatures(orm)).toEqual([
      {
        featureType: 'class_feature',
        classId: FIGHTER,
        subclassId: null,
        levelRequired: 20,
        effects: [
          { type: 'ability_increase', value: { ability: 'str', amount: 4 } },
          { type: 'ability_max_increase', value: { ability: 'str', amount: 4 } },
        ],
      },
      {
        featureType: 'subclass_feature',
        classId: FIGHTER,
        subclassId: 10,
        levelRequired: 7,
        effects: [{ type: 'half_proficiency', value: { abilities: ['str', 'dex', 'con'], rounding: 'up' } }],
      },
      {
        featureType: 'class_feature',
        classId: FIGHTER,
        subclassId: null,
        levelRequired: 1,
        effects: [{ type: 'initiative_bonus', value: { amount: 1 } }],
      },
    ])
  })

  it('le 5.5 reste invisible par défaut', async () => {
    expect((await loadClassFeatures(orm)).some(f => f.classId === 5)).toBe(false)
    expect((await loadClassFeatures(orm, '5.5')).map(f => f.classId)).toEqual([5])
  })
})

describe('loadBackgrounds', () => {
  it('sans characterSheetId → historiques globaux uniquement, triés par nom', async () => {
    const bgs = await loadBackgrounds(orm)
    expect(bgs.map(b => b.name)).toEqual(['Acolyte', 'Sage'])
  })

  it('avec characterSheetId → globaux + homebrew de la fiche, triés par nom', async () => {
    const bgs = await loadBackgrounds(orm, 42)
    expect(bgs.map(b => b.name)).toEqual(['Acolyte', 'Passé mystérieux', 'Sage'])
  })

  it('fiche sans homebrew → globaux uniquement', async () => {
    const bgs = await loadBackgrounds(orm, 99)
    expect(bgs.map(b => b.name)).toEqual(['Acolyte', 'Sage'])
  })
})

describe('filtre ruleset (défaut \'5\' → le builder 2014 ne voit jamais le 5.5)', () => {
  it('loadSpecies : défaut exclut le 5.5 ; \'5.5\' ne rend que le 5.5', async () => {
    expect((await loadSpecies(orm)).map(s => s.name)).toEqual(['Aasimar', 'Elfe', 'Nain'])
    expect(await loadSpecies(orm, '5.5')).toEqual([{ id: 4, name: 'Goliath' }])
  })

  it('loadClasses : défaut exclut le 5.5 ; \'5.5\' ne rend que le 5.5', async () => {
    expect((await loadClasses(orm)).map(c => c.name)).toEqual(['Guerrier', 'Occultiste'])
    // 5.5 = Barde (id 3) + Guerrier homonyme (id 5), triés par id de classe.
    expect((await loadClasses(orm, '5.5')).map(c => c.name)).toEqual(['Barde', 'Guerrier'])
  })

  it('loadSubclasses : « Guerrier » résolu par (nom, ruleset) — déterministe entre éditions', async () => {
    // Défaut '5' → le Guerrier 2014 (id 1) et SES sous-classes, jamais celles du 5.5.
    expect((await loadSubclasses(orm, 'Guerrier')).map(s => s.name)).toEqual(['Champion', 'Chevalier occulte'])
    // '5.5' → le Guerrier 2024 (id 5) et sa seule sous-classe.
    expect((await loadSubclasses(orm, 'Guerrier', '5.5')).map(s => s.name)).toEqual(['Arcaniste (2024)'])
  })

  it('loadSpells (global) : défaut = sorts 2014 ; \'5.5\' = sorts 2024', async () => {
    // Global, trié par niveau puis nom : Lumière (0) < Projectile magique (1), 2014 uniquement.
    expect((await loadSpells(orm)).map(s => s.name)).toEqual(['Lumière', 'Projectile magique'])
    expect((await loadSpells(orm)).map(s => s.id)).toEqual([3, 1])
    // 5.5 : uniquement le Projectile magique dupliqué en 2024.
    expect((await loadSpells(orm, { ruleset: '5.5' })).map(s => s.id)).toEqual([2])
  })

  it('loadSpells (par classe) : liste datée par édition, classe homonyme résolue par ruleset', async () => {
    // Guerrier 2014 → son sort 2014 (id 1), jamais le 2024.
    expect((await loadSpells(orm, { className: 'Guerrier' })).map(s => s.id)).toEqual([1])
    // Guerrier 2024 (homonyme) → son sort 2024 (id 2).
    expect((await loadSpells(orm, { className: 'Guerrier', ruleset: '5.5' })).map(s => s.id)).toEqual([2])
  })

  it('loadFeats : défaut exclut le 5.5 ; \'5.5\' ne rend que le 5.5', async () => {
    expect((await loadFeats(orm)).map(f => f.name)).toEqual(['Alerte', 'Chanceux'])
    expect((await loadFeats(orm, '5.5')).map(f => f.name)).toEqual(['Vigilant'])
  })

  it('loadBackgrounds : défaut exclut le 5.5 ; \'5.5\' ne rend que le 5.5 global', async () => {
    expect((await loadBackgrounds(orm)).map(b => b.name)).toEqual(['Acolyte', 'Sage'])
    expect((await loadBackgrounds(orm, undefined, '5.5')).map(b => b.name)).toEqual(['Guide'])
  })
})

describe('filtre source (gating extension : défaut = socle \'core\', extended = tout)', () => {
  it('loadSpecies : défaut cache le gaté ; extended l\'inclut', async () => {
    expect((await loadSpecies(orm)).map(s => s.name)).toEqual(['Aasimar', 'Elfe', 'Nain'])
    expect((await loadSpecies(orm, '5', true)).map(s => s.name)).toContain('Fadette')
  })

  it('loadFeats : défaut cache le don Tasha ; extended l\'inclut', async () => {
    expect((await loadFeats(orm)).map(f => f.name)).toEqual(['Alerte', 'Chanceux'])
    expect((await loadFeats(orm, '5', true)).map(f => f.name)).toEqual(['Alerte', 'Chanceux', 'Faveur des fées'])
  })

  it('loadInvocations : défaut cache la gatée ; extended l\'inclut', async () => {
    expect((await loadInvocations(orm)).map(i => i.name)).not.toContain('Invocation gatée')
    expect((await loadInvocations(orm, '5', true)).map(i => i.name)).toContain('Invocation gatée')
  })

  it('loadSubclasses + loadClasses : sous-classe gatée cachée par défaut (ON du leftJoin), visible en extended', async () => {
    expect((await loadSubclasses(orm, 'Guerrier')).map(s => s.name)).toEqual(['Champion', 'Chevalier occulte'])
    expect((await loadSubclasses(orm, 'Guerrier', '5', true)).map(s => s.name)).toContain('Sous-classe gatée')
    // loadClasses gate les sous-classes dans le ON → une classe socle garde sa liste 'core'…
    const fighterDefault = (await loadClasses(orm)).find(c => c.name === 'Guerrier')!
    expect(fighterDefault.subclasses.map(s => s.name)).toEqual(['Champion', 'Chevalier occulte'])
    // … et remonte la gatée en extended.
    const fighterExtended = (await loadClasses(orm, '5', true)).find(c => c.name === 'Guerrier')!
    expect(fighterExtended.subclasses.map(s => s.name)).toContain('Sous-classe gatée')
  })

  it('loadBackgrounds : défaut cache le gaté ; extended l\'inclut', async () => {
    expect((await loadBackgrounds(orm)).map(b => b.name)).toEqual(['Acolyte', 'Sage'])
    expect((await loadBackgrounds(orm, undefined, '5', true)).map(b => b.name)).toContain('Historique gaté')
  })

  it('loadSpells : global + par classe, défaut cache le gaté ; extended l\'inclut', async () => {
    expect((await loadSpells(orm)).map(s => s.name)).toEqual(['Lumière', 'Projectile magique'])
    expect((await loadSpells(orm, { extended: true })).map(s => s.name)).toContain('Sort gaté')
    // Par classe : le sort gaté est lié à la liste Guerrier 2014 → caché par défaut, visible en extended.
    expect((await loadSpells(orm, { className: 'Guerrier' })).map(s => s.id)).toEqual([1])
    expect((await loadSpells(orm, { className: 'Guerrier', extended: true })).map(s => s.id).sort()).toEqual([1, 3, 4])
  })

  it('loadSpells : subclassId adds the spells of the subclass to the class list, each one once', async () => {
    const list = async (subclassId: number | null, extended = false) =>
      (await loadSpells(orm, { className: 'Guerrier', subclassId, extended })).map(s => s.id).sort()
    expect(await list(null)).toEqual([1])
    expect(await list(SUBCLASS_WITH_SPELLS)).toEqual([1, 3])
    expect(await list(SUBCLASS_WITH_SPELLS, true)).toEqual([1, 3, 4])
    expect(await list(9999)).toEqual([1])
  })
})
