// Key = spell level. A patron adds these spells to the warlock list: they are learned like the others, unlike domain or
// oath spells (`alwaysPreparedSpells.ts`), which are given.
export const WARLOCK_PATRON_SPELLS = {
  'L\'Archifée': {
    1: ['Lueurs féeriques', 'Sommeil'],
    2: ['Apaisement des émotions', 'Force fantasmagorique'],
    3: ['Clignotement', 'Croissance végétale'],
    4: ['Domination de bête', 'Invisibilité supérieure'],
    5: ['Apparence trompeuse', 'Domination de personne'],
  },
  'Le Fiélon': {
    1: ['Injonction', 'Mains brûlantes'],
    2: ['Cécité/Surdité', 'Rayon ardent'],
    3: ['Boule de feu', 'Nuage nauséabond'],
    4: ['Bouclier de feu', 'Mur de feu'],
    5: ['Colonne de flamme', 'Sanctification'],
  },
  'Le Grand Ancien': {
    1: ['Fou rire de Tasha', 'Murmures dissonants'],
    2: ['Détection des pensées', 'Force fantasmagorique'],
    3: ['Clairvoyance', 'Communication à distance'],
    4: ['Domination de bête', 'Tentacules noirs d\'Evard'],
    5: ['Domination de personne', 'Télékinésie'],
  },
} as const satisfies Record<string, Record<number, readonly [string, string]>>

export type WarlockPatron = keyof typeof WARLOCK_PATRON_SPELLS

export function patronSpellsDescription(patron: WarlockPatron): string {
  const lines = Object.entries(WARLOCK_PATRON_SPELLS[patron]).map(([spellLevel, spells]) => {
    const classLevel = Number(spellLevel) * 2 - 1
    return `Niveaux ${classLevel}-${classLevel + 1} : ${spells.join(', ')}`
  })
  return `${patron} vous permet d'apprendre certains sorts supplémentaires :\n\n${lines.join('\n')}`
}
