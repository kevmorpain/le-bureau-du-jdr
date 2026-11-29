import { fixed, lookup } from '~~/shared/utils/formula'
import type { AbilityScoreKey } from '../../schema/effects'
import type { FeatureDef, SubclassDef } from '../lib/seedClass'
import { fightingStyleProgression } from './fightingStyles'
import { asiFeatures } from './asi'
import { eldritchKnightSpellRules } from './spellRules'
import { MANEUVERS_KNOWN, SUPERIORITY_DESCRIPTION, SUPERIORITY_DICE_COUNT, SUPERIORITY_DIE, maneuverFeatures } from './maneuvers'
import { TOOL_CATEGORIES } from '~~/shared/rules/tools'

export const guerrierName = 'Guerrier'

// Guerrier (index = niveau - 1) : Fougue (1) dès le niveau 2, (2) au 17 ; Inflexible (1) au 9, (2) au 13, (3) au 17 ;
// Attaque supplémentaire : 2 attaques au 5, 3 au 11, 4 au 20.
const ACTION_SURGE_USES = lookup([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2])
const INDOMITABLE_USES = lookup([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3])
const FIGHTER_ATTACKS = lookup([1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4])

export const guerrierFeatures: FeatureDef[] = [
  {
    name: 'Style de combat',
    description: `Au niveau 1, vous adoptez un style de combat particulier. Choisissez parmi :

**Archerie :** +2 aux jets d'attaque avec les armes à distance.
**Combat à deux armes :** Ajoutez votre modificateur aux dégâts de la seconde attaque.
**Défense :** +1 CA quand vous portez une armure.
**Duel :** +2 aux jets de dégâts quand vous maniez une arme à une main sans autre arme.
**Arme à deux mains :** Relancez les 1 et 2 aux dés de dégâts d'armes à deux mains.
**Protection :** Réaction pour imposer le désavantage sur une attaque contre un allié adjacent (nécessite un bouclier).`,
    // Owner INVISIBLE du choix : le style CHOISI est matérialisé sur la fiche, pas cet owner générique.
    featureType: 'choice_carrier',
    levelRequired: 1,
    actionType: null,
    rechargeType: null,
    maxUsesFormula: null,
    effects: [],
    progression: fightingStyleProgression,
  },
  {
    name: 'Second souffle',
    description: `Durant votre tour, vous pouvez utiliser une action bonus pour regagner 1d10 + votre niveau de guerrier points de vie. Utilisable une fois par repos court ou long.`,
    featureType: 'class_feature',
    levelRequired: 1,
    actionType: 'bonus_action',
    rechargeType: 'short_rest',
    maxUsesFormula: fixed(1),
    effects: [],
  },
  {
    name: 'Fougue',
    description: `À partir du niveau 2, lors de votre tour, vous pouvez effectuer une action supplémentaire. Utilisable une fois par repos court ou long (deux fois à partir du niveau 17, mais une seule fois par tour).`,
    featureType: 'class_feature',
    levelRequired: 2,
    actionType: 'action',
    rechargeType: 'short_rest',
    maxUsesFormula: ACTION_SURGE_USES,
    effects: [],
  },
  ...asiFeatures('Guerrier'),
  {
    name: 'Attaque supplémentaire',
    description: `À partir du niveau 5, vous pouvez attaquer deux fois lorsque vous choisissez l'action Attaquer. Ce nombre passe à trois au niveau 11 et à quatre au niveau 20.`,
    featureType: 'class_feature',
    levelRequired: 5,
    actionType: null,
    rechargeType: null,
    maxUsesFormula: null,
    effects: [{ type: 'extra_attack', value: { attacks: FIGHTER_ATTACKS } }],
  },
  {
    name: 'Inflexible',
    description: `À partir du niveau 9, vous pouvez relancer un jet de sauvegarde raté (vous devez utiliser le nouveau résultat). Utilisable une fois par repos long (deux fois au niveau 13, trois fois au niveau 17).`,
    featureType: 'class_feature',
    levelRequired: 9,
    actionType: null,
    rechargeType: 'long_rest',
    maxUsesFormula: INDOMITABLE_USES,
    effects: [],
  },
]

// Champion (Athlète accompli) : la moitié du bonus de maîtrise, arrondie au SUPÉRIEUR, aux jets de Force, Dextérité et Constitution.
export const REMARKABLE_ATHLETE = { abilities: ['str', 'dex', 'con'] as AbilityScoreKey[], rounding: 'up' as const }

export const guerrierSubclasses: SubclassDef[] = [
  {
    name: 'Champion',
    description: `L'archétype du Champion met l'accent sur la maîtrise des prouesses martiales brutes. Un guerrier qui adopte cet archétype combine un entraînement rigoureux avec une excellence physique pour porter des coups dévastateurs.`,
    features: [
      {
        name: 'Critique amélioré',
        description: `À partir du niveau 3, vos attaques avec des armes sont des coups critiques sur un résultat naturel de 19 ou 20 sur le d20.`,
        featureType: 'subclass_feature',
        levelRequired: 3,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [{ type: 'critical_range', value: { from: 19 } }],
      },
      {
        name: 'Athlète accompli',
        description: `À partir du niveau 7, ajoutez la moitié de votre bonus de maîtrise (arrondi au supérieur) à tout test de Force, Dextérité ou Constitution n'utilisant pas déjà votre bonus de maîtrise. De plus, votre saut en longueur avec élan augmente de votre modificateur de Force × 30 cm.`,
        featureType: 'subclass_feature',
        levelRequired: 7,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [{ type: 'half_proficiency', value: REMARKABLE_ATHLETE }],
      },
      {
        name: 'Style de combat supplémentaire',
        description: `Au niveau 10, vous pouvez choisir une deuxième option dans la capacité Style de combat de la classe guerrier.`,
        featureType: 'subclass_feature',
        levelRequired: 10,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
        progression: { kind: 'additional_fighting_style', count: fixed(1), optionSource: { type: 'feature_group', group: 'fighting_style' } },
      },
      {
        name: 'Critique supérieur',
        description: `À partir du niveau 15, vos attaques avec des armes sont des coups critiques sur un résultat naturel de 18, 19 ou 20 sur le d20.`,
        featureType: 'subclass_feature',
        levelRequired: 15,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [{ type: 'critical_range', value: { from: 18 } }],
      },
      {
        name: 'Survivant',
        description: `Au niveau 18, au début de chacun de vos tours, si vous avez au maximum la moitié de vos PV mais au moins 1 PV, vous regagnez 5 + votre modificateur de Constitution points de vie.`,
        featureType: 'subclass_feature',
        levelRequired: 18,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
    ],
  },
  {
    name: 'Chevalier occulte',
    description: `Le Chevalier mystique combine la maîtrise martiale avec un apprentissage minutieux de la magie, utilisant des techniques similaires à celles des magiciens.`,
    spellcastingAbility: 'int',
    spellRules: eldritchKnightSpellRules,
    features: [
      {
        name: 'Incantation',
        description: `Au niveau 3, vous apprenez deux sorts mineurs de magicien de votre choix et trois sorts de magicien de niveau 1 (dont deux d'abjuration ou d'évocation).

L'Intelligence est votre caractéristique d'incantation.
DD de sauvegarde = 8 + bonus de maîtrise + modificateur d'Intelligence.
Modificateur d'attaque de sort = bonus de maîtrise + modificateur d'Intelligence.`,
        featureType: 'subclass_feature',
        levelRequired: 3,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Lien avec une arme',
        description: `Au niveau 3, après un rituel de 1 heure, vous créez un lien magique avec une arme. Vous ne pouvez pas être désarmé de cette arme (sauf si incapable d'agir). Vous pouvez l'invoquer dans votre main par une action bonus. Maximum 2 armes liées.`,
        featureType: 'subclass_feature',
        levelRequired: 3,
        actionType: 'bonus_action',
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Magie de guerre',
        description: `À partir du niveau 7, quand vous utilisez votre action pour lancer un sort mineur, vous pouvez effectuer une attaque avec une arme en tant qu'action bonus.`,
        featureType: 'subclass_feature',
        levelRequired: 7,
        actionType: 'bonus_action',
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Frappe occulte',
        description: `Au niveau 10, quand vous touchez une cible avec une attaque, vous pouvez dépenser un emplacement de sort pour l'obliger à réussir un jet de sauvegarde de Constitution (DD = 8 + bonus de maîtrise + modificateur d'Intelligence) ou avoir le désavantage aux jets d'attaque et de caractéristique jusqu'à la fin de votre prochain tour.`,
        featureType: 'subclass_feature',
        levelRequired: 10,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Charge arcanique',
        description: `Au niveau 15, quand vous utilisez votre Fougue, vous pouvez vous téléporter jusqu'à 9 mètres vers un espace inoccupé visible, avant ou après l'action supplémentaire.`,
        featureType: 'subclass_feature',
        levelRequired: 15,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Magie de guerre améliorée',
        description: `Au niveau 18, quand vous utilisez votre action pour lancer un sort, vous pouvez effectuer une attaque avec une arme en tant qu'action bonus.`,
        featureType: 'subclass_feature',
        levelRequired: 18,
        actionType: 'bonus_action',
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
    ],
  },
  {
    name: 'Maître de guerre',
    description: `Le Maître de guerre emploie des techniques martiales transmises de génération en génération. Pour lui, le combat est une étude académique, parfois même un art.`,
    features: [
      {
        name: 'Supériorité martiale',
        description: SUPERIORITY_DESCRIPTION,
        featureType: 'subclass_feature',
        levelRequired: 3,
        actionType: null,
        rechargeType: 'short_rest',
        maxUsesFormula: SUPERIORITY_DICE_COUNT,
        effects: [{ type: 'resource_die', value: { sides: SUPERIORITY_DIE } }],
        meta: { resource: 'superiority_dice', saveDcAbility: ['str', 'dex'] },
        progression: { kind: 'maneuvers', count: MANEUVERS_KNOWN, optionSource: { type: 'feature_group', group: 'maneuver' }, replaceable: true },
      },
      {
        name: 'Disciple martial',
        description: `Au niveau 3, votre étude de la guerre vous octroie la maîtrise d'un type d'outils d'artisan de votre choix.`,
        featureType: 'subclass_feature',
        levelRequired: 3,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
        progression: { kind: 'tool', count: fixed(1), optionSource: { type: 'tools', from: TOOL_CATEGORIES['Outils d\'artisan'] } },
      },
      ...maneuverFeatures,
      {
        name: 'Observation de l\'ennemi',
        description: `À partir du niveau 7, après 1 minute d'observation d'une créature en dehors d'un combat, vous pouvez connaître une information parmi : Force, Dextérité, Constitution, CA, PV actuels, niveaux de classe ou niveaux de guerrier. Le MD vous dit si c'est supérieur, inférieur ou égal à vous.`,
        featureType: 'subclass_feature',
        levelRequired: 7,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Supériorité martiale améliorée',
        description: `Au niveau 10, vos dés de supériorité deviennent des d10.`,
        featureType: 'subclass_feature',
        levelRequired: 10,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Implacable',
        description: `Au niveau 15, quand vous lancez l'initiative et qu'il ne vous reste aucun dé de supériorité, vous en récupérez un.`,
        featureType: 'subclass_feature',
        levelRequired: 15,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
      {
        name: 'Supériorité martiale améliorée',
        description: `Au niveau 18, vos dés de supériorité deviennent des d12.`,
        featureType: 'subclass_feature',
        levelRequired: 18,
        actionType: null,
        rechargeType: null,
        maxUsesFormula: null,
        effects: [],
      },
    ],
  },
]
