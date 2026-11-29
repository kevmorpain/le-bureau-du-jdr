import { spellClassMappingsLevel4 } from './spells_niveau_4'
import { spellClassMappingsLevel5 } from './spells_niveau_5'
import { spellClassMappingsLevel6 } from './spells_niveau_6'
import { spellClassMappingsLevel7 } from './spells_niveau_7'
import { spellClassMappingsLevel8 } from './spells_niveau_8'
import { spellClassMappingsLevel9 } from './spells_niveau_9'
import { spellClassMappingsLevel3 } from './spells_niveau_3'
import { spellClassMappingsLevel2 } from './spells_niveau_2'
import { spellClassMappingsLevel1 } from './spells_niveau_1'
import { spellClassMappingsLevel0 } from './spells_niveau_0'
import { spellClassMappingsLevelHorsSocle0 } from './spells_hors_socle_niveau_0'
import { spellClassMappingsLevelHorsSocle1 } from './spells_hors_socle_niveau_1'
import { spellClassMappingsLevelHorsSocle2 } from './spells_hors_socle_niveau_2'
import { spellClassMappingsLevelHorsSocle3 } from './spells_hors_socle_niveau_3'
import { spellClassMappingsLevelHorsSocle4 } from './spells_hors_socle_niveau_4'
import { spellClassMappingsLevelHorsSocle5 } from './spells_hors_socle_niveau_5'
import { spellClassMappingsLevelHorsSocle6 } from './spells_hors_socle_niveau_6'
import { spellClassMappingsLevelHorsSocle7 } from './spells_hors_socle_niveau_7'
import { spellClassMappingsLevelHorsSocle8 } from './spells_hors_socle_niveau_8'
import { spellClassMappingsLevelHorsSocle9 } from './spells_hors_socle_niveau_9'
import { tashaSpellClassMappings } from './spell_class_mappings_tasha'

import type { Ruleset } from '~~/shared/rules/ruleset'
import type { Source } from '~~/shared/rules/source'

// `classNames` doit correspondre exactement aux noms de data/classes.ts ; sort et classes partagent l'édition.
export type SpellClassMapping = { spellName: string, classNames: string[], ruleset?: Ruleset, source?: Source }

const baseMappings: { spellName: string, classNames: string[] }[] = [
  { spellName: 'Assistance', classNames: ['Clerc', 'Druide'] },
  { spellName: 'Flamme sacrée', classNames: ['Clerc'] },
  { spellName: 'Glas', classNames: ['Clerc', 'Magicien', 'Occultiste'] },
  { spellName: 'Lumière', classNames: ['Barde', 'Clerc', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Trait de feu', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Rayon affaiblissant', classNames: ['Magicien', 'Occultiste'] },
  { spellName: 'Contact glacial', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Prestidigitation', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Aide', classNames: ['Clerc', 'Paladin'] },
  { spellName: 'Identification', classNames: ['Barde', 'Magicien'] },
  { spellName: 'Injonction', classNames: ['Clerc', 'Paladin'] },
  { spellName: 'Soins', classNames: ['Barde', 'Clerc', 'Druide', 'Paladin', 'Rôdeur'] },
  { spellName: 'Mot de guérison', classNames: ['Barde', 'Clerc', 'Druide'] },
  { spellName: 'Bouclier de la foi', classNames: ['Clerc', 'Paladin'] },
  { spellName: 'Détection de la magie', classNames: ['Barde', 'Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Paladin', 'Rôdeur'] },
  { spellName: 'Détection du mal et du bien', classNames: ['Clerc', 'Paladin'] },
  { spellName: 'Protection contre le mal et le bien', classNames: ['Clerc', 'Magicien', 'Occultiste', 'Paladin'] },
  { spellName: 'Éclair traçant', classNames: ['Clerc'] },
  { spellName: 'Bénédiction', classNames: ['Clerc', 'Paladin'] },
  { spellName: 'Blessure', classNames: ['Clerc'] },
  { spellName: 'Maléfice', classNames: ['Occultiste'] },
  { spellName: 'Compréhension des langues', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Armure d\'Agathys', classNames: ['Occultiste'] },
  { spellName: 'Alarme', classNames: ['Magicien', 'Rôdeur'] },
  { spellName: 'Détection du poison et des maladies', classNames: ['Clerc', 'Druide', 'Paladin', 'Rôdeur'] },

  { spellName: 'Augure', classNames: ['Clerc'] },
  { spellName: 'Suggestion', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Arme spirituelle', classNames: ['Clerc'] },
  { spellName: 'Cécité/Surdité', classNames: ['Barde', 'Clerc', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Immobilisation de personne', classNames: ['Barde', 'Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Lien de protection', classNames: ['Clerc'] },
  { spellName: 'Localisation d\'objet', classNames: ['Barde', 'Clerc', 'Druide', 'Magicien', 'Paladin', 'Rôdeur'] },
  { spellName: 'Prière de guérison', classNames: ['Clerc'] },
  { spellName: 'Protection contre le poison', classNames: ['Clerc', 'Druide', 'Paladin', 'Rôdeur'] },
  { spellName: 'Restauration partielle', classNames: ['Barde', 'Clerc', 'Druide', 'Paladin', 'Rôdeur'] },
  { spellName: 'Sens des pièges', classNames: ['Clerc', 'Druide', 'Rôdeur'] },
  { spellName: 'Zone de vérité', classNames: ['Barde', 'Clerc', 'Paladin'] },
  { spellName: 'Pattes d\'araignée', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Peur', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Vol', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Tentacules noirs d\'Evard', classNames: ['Magicien'] },
  { spellName: 'Charme-monstre', classNames: ['Barde', 'Druide', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Flétrissement', classNames: ['Druide', 'Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Contact avec un autre plan', classNames: ['Magicien', 'Occultiste'] },
  { spellName: 'Perturbations synaptiques', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Prison mentale', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Cercle de mort', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Invocation de fée', classNames: ['Druide', 'Occultiste'] },
  { spellName: 'Création de mort-vivant', classNames: ['Clerc', 'Magicien', 'Occultiste'] },
  { spellName: 'Désintégration', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Mauvais oeil', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Vision suprême', classNames: ['Barde', 'Clerc', 'Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Cage de force', classNames: ['Barde', 'Magicien', 'Occultiste'] },
  { spellName: 'Doigt de mort', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Forme éthérée', classNames: ['Barde', 'Clerc', 'Magicien', 'Occultiste', 'Ensorceleur'] },
  { spellName: 'Changement de plan', classNames: ['Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Occultiste'] },

  // Sorts mineurs
  { spellName: 'Décharge occulte', classNames: ['Occultiste'] },
  { spellName: 'Lame aux flammes vertes', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Piqûre mentale', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Bouffée de poison', classNames: ['Druide', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Contrôle des flammes', classNames: ['Druide', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Lame retentissante', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },

  // Niveau 1
  { spellName: 'Tentacules de Hadar', classNames: ['Occultiste'] },
  { spellName: 'Armure de mage', classNames: ['Ensorceleur', 'Magicien'] },

  // Niveau 2
  { spellName: 'Foulée brumeuse', classNames: ['Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Force fantasmagorique', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },

  // Niveau 1 (Pacte de la Chaîne — apprendre via aptitude, pas liste Occultiste)
  { spellName: 'Appel de familier', classNames: ['Magicien'] },

  // Niveau 4 — Compulsion (référencé par manifestation Murmures ensorcelants)
  { spellName: 'Compulsion', classNames: ['Barde'] },

  // Niveau 3
  { spellName: 'Voracité de Hadar', classNames: ['Occultiste'] },
  { spellName: 'Ennemis à foison', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Délivrance des malédictions', classNames: ['Clerc', 'Magicien', 'Occultiste', 'Paladin'] },
  { spellName: 'Motif hypnotique', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },

  { spellName: 'Antidétection', classNames: ['Barde', 'Magicien', 'Rôdeur'] },
  { spellName: 'Cercle magique', classNames: ['Clerc', 'Magicien', 'Occultiste', 'Paladin'] },
  { spellName: 'Clairvoyance', classNames: ['Barde', 'Clerc', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Communication avec les morts', classNames: ['Barde', 'Clerc'] },
  { spellName: 'Communication à distance', classNames: ['Barde', 'Clerc', 'Magicien'] },
  { spellName: 'Dissipation de la magie', classNames: ['Barde', 'Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Occultiste', 'Paladin'] },
  { spellName: 'Don des langues', classNames: ['Barde', 'Clerc', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Esprits gardiens', classNames: ['Clerc'] },
  { spellName: 'Fusion dans la pierre', classNames: ['Clerc', 'Druide'] },
  { spellName: 'Glyphe de protection', classNames: ['Barde', 'Clerc', 'Magicien'] },
  { spellName: 'Lueur d\'espoir', classNames: ['Clerc'] },
  { spellName: 'Lumière du jour', classNames: ['Clerc', 'Druide', 'Ensorceleur', 'Paladin', 'Rôdeur'] },
  { spellName: 'Malédiction', classNames: ['Barde', 'Clerc', 'Magicien'] },
  { spellName: 'Mort simulée', classNames: ['Barde', 'Clerc', 'Druide', 'Magicien'] },
  { spellName: 'Mot de guérison de groupe', classNames: ['Clerc'] },
  { spellName: 'Protection contre une énergie', classNames: ['Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Rôdeur'] },
  { spellName: 'Retour à la vie', classNames: ['Clerc', 'Paladin'] },
  { spellName: 'Transfert de vie', classNames: ['Clerc', 'Magicien'] },

  // Sorts octroyés par les manifestations occultes (listes de classe AideDD)
  // L'occultiste ne les a pas tous sur sa liste : il y accède via l'invocation.
  { spellName: 'Communication avec les animaux', classNames: ['Barde', 'Druide', 'Rôdeur'] },
  { spellName: 'Simulacre de vie', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Déguisement', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Image silencieuse', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Fléau', classNames: ['Barde', 'Clerc'] },
  { spellName: 'Saut', classNames: ['Druide', 'Ensorceleur', 'Magicien', 'Rôdeur'] },
  { spellName: 'Lévitation', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Modification d\'apparence', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Lenteur', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Confusion', classNames: ['Barde', 'Druide', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Métamorphose', classNames: ['Barde', 'Druide', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Oeil magique', classNames: ['Magicien'] },
  { spellName: 'Immobilisation de monstre', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Invocation d\'élémentaire', classNames: ['Druide', 'Magicien'] },
  { spellName: 'Rayon de givre', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Illusion mineure', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Charme-personne', classNames: ['Barde', 'Druide', 'Ensorceleur', 'Occultiste', 'Magicien'] },
  { spellName: 'Voir l\'invisible', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Boule de feu', classNames: ['Ensorceleur', 'Magicien'] },
  { spellName: 'Éclair de chaos', classNames: ['Ensorceleur'] },
  { spellName: 'Espièglerie de nathair', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Murmures dissonants', classNames: ['Barde'] },
  { spellName: 'Détection des pensées', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Invisibilité', classNames: ['Barde', 'Ensorceleur', 'Magicien', 'Occultiste'] },
  { spellName: 'Barbes argentées', classNames: ['Barde', 'Ensorceleur', 'Magicien'] },
  { spellName: 'Druidisme', classNames: ['Druide'] },
  { spellName: 'Lueurs féeriques', classNames: ['Barde', 'Druide'] },
  { spellName: 'Agrandissement/rapetissement', classNames: ['Ensorceleur', 'Magicien'] },
]

export const spellClassMappings: SpellClassMapping[] = [...baseMappings, ...spellClassMappingsLevel4, ...spellClassMappingsLevel5, ...spellClassMappingsLevel6, ...spellClassMappingsLevel7, ...spellClassMappingsLevel8, ...spellClassMappingsLevel9, ...spellClassMappingsLevel3, ...spellClassMappingsLevel2, ...spellClassMappingsLevel1, ...spellClassMappingsLevel0, ...spellClassMappingsLevelHorsSocle0, ...spellClassMappingsLevelHorsSocle1, ...spellClassMappingsLevelHorsSocle2, ...spellClassMappingsLevelHorsSocle3, ...spellClassMappingsLevelHorsSocle4, ...spellClassMappingsLevelHorsSocle5, ...spellClassMappingsLevelHorsSocle6, ...spellClassMappingsLevelHorsSocle7, ...spellClassMappingsLevelHorsSocle8, ...spellClassMappingsLevelHorsSocle9, ...tashaSpellClassMappings]
