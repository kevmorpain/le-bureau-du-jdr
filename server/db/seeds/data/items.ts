import type { ItemType, ItemProperties, WeaponProperties, ArmorProperties, EquipmentProperties, ToolProperties } from '../../schema/items'
import type { Source } from '~~/shared/rules/source'
import type { Rarity } from '~~/shared/rules/itemRarity'
import type { AmmunitionType } from '~~/shared/rules/ammunition'
import { itemPricing } from './itemPricing'

export interface ItemSeed {
  // Used only when free: see `seedItems`.
  id: number
  name: string
  itemType: ItemType
  properties: ItemProperties
  description?: string
  source?: Source
  rarity?: Rarity
  requiresAttunement?: boolean
  attunementNote?: string
  weightG?: number | null
  costCp?: number | null
  lotSize?: number
}

function weapon(
  id: number,
  name: string,
  props: WeaponProperties,
  description?: string,
): ItemSeed {
  return { id, name, itemType: 'weapon', properties: props, description }
}

function armor(
  id: number,
  name: string,
  props: ArmorProperties,
  description?: string,
): ItemSeed {
  return { id, name, itemType: 'armor', properties: props, description }
}

function equipment(
  id: number,
  name: string,
  category: string,
  description?: string,
): ItemSeed {
  return { id, name, itemType: 'equipment', properties: { category } satisfies EquipmentProperties, description }
}

function ammunition(
  id: number,
  name: string,
  ammunition_type: AmmunitionType,
): ItemSeed {
  return { id, name, itemType: 'equipment', properties: { category: 'Munition', ammunition_type } satisfies EquipmentProperties }
}

function tool(
  id: number,
  name: string,
  tool_type: ToolProperties['tool_type'],
  category: string,
  description?: string,
): ItemSeed {
  return { id, name, itemType: 'tool', properties: { tool_type, category } satisfies ToolProperties, description }
}

// Le seed reconnaît un objet à son type et à son nom : les renommages passent par migration (cf. 0076_items_phb_naming).

const simpleMeleeWeapons: ItemSeed[] = [
  weapon(1, 'Gourdin', {
    damage_dice: '1d4',
    damage_type: 'bludgeoning',
    weapon_category: 'simple_melee',
    weapon_properties: ['light'],
  }),
  weapon(2, 'Dague', {
    damage_dice: '1d4',
    damage_type: 'piercing',
    weapon_category: 'simple_melee',
    weapon_properties: ['finesse', 'light', 'thrown'],
    range: { normal: 6, long: 18 },
  }),
  weapon(3, 'Massue', {
    damage_dice: '1d8',
    damage_type: 'bludgeoning',
    weapon_category: 'simple_melee',
    weapon_properties: ['two_handed'],
  }),
  weapon(4, 'Hachette', {
    damage_dice: '1d6',
    damage_type: 'slashing',
    weapon_category: 'simple_melee',
    weapon_properties: ['light', 'thrown'],
    range: { normal: 6, long: 18 },
  }),
  weapon(5, 'Javeline', {
    damage_dice: '1d6',
    damage_type: 'piercing',
    weapon_category: 'simple_melee',
    weapon_properties: ['thrown'],
    range: { normal: 9, long: 36 },
  }),
  weapon(6, 'Marteau léger', {
    damage_dice: '1d4',
    damage_type: 'bludgeoning',
    weapon_category: 'simple_melee',
    weapon_properties: ['light', 'thrown'],
    range: { normal: 6, long: 18 },
  }),
  weapon(7, 'Masse d\'armes', {
    damage_dice: '1d6',
    damage_type: 'bludgeoning',
    weapon_category: 'simple_melee',
    weapon_properties: [],
  }),
  weapon(8, 'Bâton', {
    damage_dice: '1d6',
    damage_type: 'bludgeoning',
    weapon_category: 'simple_melee',
    weapon_properties: ['versatile'],
    versatile_damage: '1d8',
  }),
  weapon(9, 'Serpe', {
    damage_dice: '1d4',
    damage_type: 'slashing',
    weapon_category: 'simple_melee',
    weapon_properties: ['light'],
  }),
  weapon(10, 'Lance', {
    damage_dice: '1d6',
    damage_type: 'piercing',
    weapon_category: 'simple_melee',
    weapon_properties: ['thrown', 'versatile'],
    range: { normal: 6, long: 18 },
    versatile_damage: '1d8',
  }),
]

const simpleRangedWeapons: ItemSeed[] = [
  weapon(11, 'Arbalète légère', {
    damage_dice: '1d8',
    damage_type: 'piercing',
    weapon_category: 'simple_ranged',
    weapon_properties: ['ammunition', 'loading', 'two_handed'],
    range: { normal: 24, long: 96 },
    ammunition_type: 'bolt',
  }),
  weapon(12, 'Fléchette', {
    damage_dice: '1d4',
    damage_type: 'piercing',
    weapon_category: 'simple_ranged',
    weapon_properties: ['finesse', 'thrown'],
    range: { normal: 6, long: 18 },
  }),
  weapon(13, 'Fronde', {
    damage_dice: '1d4',
    damage_type: 'bludgeoning',
    weapon_category: 'simple_ranged',
    weapon_properties: ['ammunition'],
    range: { normal: 9, long: 36 },
    ammunition_type: 'bullet',
  }),
  weapon(14, 'Arc court', {
    damage_dice: '1d6',
    damage_type: 'piercing',
    weapon_category: 'simple_ranged',
    weapon_properties: ['ammunition', 'two_handed'],
    range: { normal: 24, long: 96 },
    ammunition_type: 'arrow',
  }),
]

const martialMeleeWeapons: ItemSeed[] = [
  weapon(15, 'Hache d\'armes', {
    damage_dice: '1d8',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['versatile'],
    versatile_damage: '1d10',
  }),
  weapon(16, 'Fléau d\'armes', {
    damage_dice: '1d8',
    damage_type: 'bludgeoning',
    weapon_category: 'martial_melee',
    weapon_properties: [],
  }),
  weapon(17, 'Coutille', {
    damage_dice: '1d10',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['heavy', 'reach', 'two_handed'],
  }),
  weapon(18, 'Hache à deux mains', {
    damage_dice: '1d12',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['heavy', 'two_handed'],
  }),
  weapon(19, 'Épée à deux mains', {
    damage_dice: '2d6',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['heavy', 'two_handed'],
  }),
  weapon(20, 'Hallebarde', {
    damage_dice: '1d10',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['heavy', 'reach', 'two_handed'],
  }),
  weapon(21, 'Lance d\'arçon', {
    damage_dice: '1d12',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: ['reach'],
  }, 'Désavantage aux attaques contre les cibles à 1,50 m ou moins. Nécessite deux mains hors monture.'),
  weapon(22, 'Épée longue', {
    damage_dice: '1d8',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['versatile'],
    versatile_damage: '1d10',
  }),
  weapon(23, 'Morgenstern', {
    damage_dice: '1d8',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: [],
  }),
  weapon(25, 'Pic de guerre', {
    damage_dice: '1d8',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: [],
  }),
  weapon(26, 'Rapière', {
    damage_dice: '1d8',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: ['finesse'],
  }),
  weapon(27, 'Cimeterre', {
    damage_dice: '1d6',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['finesse', 'light'],
  }),
  weapon(28, 'Épée courte', {
    damage_dice: '1d6',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: ['finesse', 'light'],
  }),
  weapon(29, 'Trident', {
    damage_dice: '1d6',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: ['thrown', 'versatile'],
    range: { normal: 6, long: 18 },
    versatile_damage: '1d8',
  }),
  weapon(30, 'Fouet', {
    damage_dice: '1d4',
    damage_type: 'slashing',
    weapon_category: 'martial_melee',
    weapon_properties: ['finesse', 'reach'],
  }),
  weapon(31, 'Marteau de guerre', {
    damage_dice: '1d8',
    damage_type: 'bludgeoning',
    weapon_category: 'martial_melee',
    weapon_properties: ['versatile'],
    versatile_damage: '1d10',
  }),
  // Ajouts PHB 2014 (absents du seed initial) — ids dans le trou 35-36.
  weapon(35, 'Maillet', {
    damage_dice: '2d6',
    damage_type: 'bludgeoning',
    weapon_category: 'martial_melee',
    weapon_properties: ['heavy', 'two_handed'],
  }),
  weapon(36, 'Pique', {
    damage_dice: '1d10',
    damage_type: 'piercing',
    weapon_category: 'martial_melee',
    weapon_properties: ['heavy', 'reach', 'two_handed'],
  }),
]

const martialRangedWeapons: ItemSeed[] = [
  weapon(32, 'Arbalète de poing', {
    damage_dice: '1d6',
    damage_type: 'piercing',
    weapon_category: 'martial_ranged',
    weapon_properties: ['ammunition', 'light', 'loading'],
    range: { normal: 9, long: 36 },
    ammunition_type: 'bolt',
  }),
  weapon(33, 'Arbalète lourde', {
    damage_dice: '1d10',
    damage_type: 'piercing',
    weapon_category: 'martial_ranged',
    weapon_properties: ['ammunition', 'heavy', 'loading', 'two_handed'],
    range: { normal: 30, long: 120 },
    ammunition_type: 'bolt',
  }),
  weapon(34, 'Arc long', {
    damage_dice: '1d8',
    damage_type: 'piercing',
    weapon_category: 'martial_ranged',
    weapon_properties: ['ammunition', 'heavy', 'two_handed'],
    range: { normal: 45, long: 180 },
    ammunition_type: 'arrow',
  }),
  // Ajouts PHB 2014 (armes spéciales) — ids dans le trou 37-38.
  // Filet : sans dégâts (le schéma exige un dé → "0"), effet d'entrave en description.
  weapon(37, 'Filet', {
    damage_dice: '0',
    damage_type: 'bludgeoning',
    weapon_category: 'martial_ranged',
    weapon_properties: ['thrown'],
    range: { normal: 1.5, long: 4.5 },
  }, 'Sans dégâts. Une créature de taille G ou inférieure touchée est entravée jusqu\'à libération : une action et un jet de Force DD 10, ou 5 dégâts tranchants infligés au filet (CA 10). Une seule attaque par action, action bonus ou réaction, quel que soit le nombre d\'attaques.'),
  // Sarbacane : 1 dégât fixe → modélisé "1d1" (jet toujours = 1).
  weapon(38, 'Sarbacane', {
    damage_dice: '1d1',
    damage_type: 'piercing',
    weapon_category: 'martial_ranged',
    weapon_properties: ['ammunition', 'loading'],
    range: { normal: 7.5, long: 30 },
    ammunition_type: 'needle',
  }, 'Dégâts fixes de 1 (aiguille de sarbacane), sans jet de dé.'),
]

const armors: ItemSeed[] = [
  // Armures légères
  armor(40, 'Armure de cuir', {
    armor_type: 'light',
    base_ac: 11,
    dex_limit: null,
    stealth_disadvantage: false,
  }),
  armor(41, 'Armure de cuir clouté', {
    armor_type: 'light',
    base_ac: 12,
    dex_limit: null,
    stealth_disadvantage: false,
  }),
  // Armure matelassée (ajout PHB) — id dans le trou 52.
  armor(52, 'Armure matelassée', {
    armor_type: 'light',
    base_ac: 11,
    dex_limit: null,
    stealth_disadvantage: true,
  }),
  // Armures intermédiaires
  armor(42, 'Armure de peaux', {
    armor_type: 'medium',
    base_ac: 12,
    dex_limit: 2,
    stealth_disadvantage: false,
  }),
  armor(43, 'Chemise de mailles', {
    armor_type: 'medium',
    base_ac: 13,
    dex_limit: 2,
    stealth_disadvantage: false,
  }),
  armor(44, 'Armure d\'écailles', {
    armor_type: 'medium',
    base_ac: 14,
    dex_limit: 2,
    stealth_disadvantage: true,
  }),
  armor(45, 'Cuirasse', {
    armor_type: 'medium',
    base_ac: 14,
    dex_limit: 2,
    stealth_disadvantage: false,
  }),
  armor(46, 'Demi-plate', {
    armor_type: 'medium',
    base_ac: 15,
    dex_limit: 2,
    stealth_disadvantage: true,
  }),
  // Armures lourdes
  armor(47, 'Broigne', {
    armor_type: 'heavy',
    base_ac: 14,
    dex_limit: 0,
    stealth_disadvantage: true,
  }),
  armor(48, 'Cotte de mailles', {
    armor_type: 'heavy',
    base_ac: 16,
    dex_limit: 0,
    strength_requirement: 13,
    stealth_disadvantage: true,
  }),
  armor(49, 'Clibanion', {
    armor_type: 'heavy',
    base_ac: 17,
    dex_limit: 0,
    strength_requirement: 15,
    stealth_disadvantage: true,
  }),
  armor(50, 'Harnois', {
    armor_type: 'heavy',
    base_ac: 18,
    dex_limit: 0,
    strength_requirement: 15,
    stealth_disadvantage: true,
  }),
  // Bouclier
  armor(51, 'Bouclier', {
    armor_type: 'shield',
    base_ac: 2,
    dex_limit: null,
    stealth_disadvantage: false,
  }),
]

const equipmentItems: ItemSeed[] = [
  equipment(60, 'Sac à dos', 'Conteneur', 'Contient jusqu\'à 30 livres de matériel.'),
  equipment(61, 'Sac de couchage', 'Repos'),
  equipment(62, 'Torche', 'Éclairage', 'Éclaire sur 6 mètres en lumière vive et 6 mètres supplémentaires en lumière faible. Dure 1 heure.'),
  equipment(63, 'Rations (1 jour)', 'Nourriture'),
  equipment(64, 'Corde en chanvre (15 m)', 'Outil'),
  equipment(65, 'Grappin', 'Outil'),
  equipment(66, 'Lanterne à capote', 'Éclairage', 'Éclaire sur 9 mètres en lumière vive et 9 mètres en lumière faible. Dure 6 heures par flasque d\'huile.'),
  equipment(67, 'Huile (flasque)', 'Consommable'),
  equipment(68, 'Trousse de soins', 'Médical', 'Stabilise un personnage mourant. 10 utilisations.'),
  equipment(69, 'Outils de voleur', 'Outil', 'Nécessaires pour crocheter des serrures et désamorcer des pièges. Maîtrise requise.'),
]

// Contenu des sacs d'équipement, focaliseurs, munitions et équipement d'historique (ids 120-194).
// Rattrapés par la migration 0154 : toute modification se répercute dans les deux.
const startingGear: ItemSeed[] = [
  ammunition(120, 'Flèche', 'arrow'),
  ammunition(121, 'Carreau d\'arbalète', 'bolt'),
  ammunition(122, 'Bille de fronde', 'bullet'),
  ammunition(123, 'Aiguille de sarbacane', 'needle'),
  equipment(124, 'Carquois', 'Conteneur'),
  equipment(125, 'Gourde (pleine)', 'Conteneur'),
  equipment(126, 'Boite d\'allume-feu', 'Outil'),
  equipment(127, 'Gamelle', 'Outil'),
  equipment(128, 'Pied-de-biche', 'Outil'),
  equipment(129, 'Marteau', 'Outil'),
  equipment(130, 'Piton', 'Outil'),
  equipment(131, 'Billes (sac de 1000)', 'Outil'),
  equipment(132, 'Chaîne (3 m)', 'Outil'),
  equipment(133, 'Cloche', 'Outil'),
  equipment(134, 'Bougie', 'Éclairage'),
  equipment(135, 'Lampe', 'Éclairage'),
  equipment(136, 'Coffre', 'Conteneur'),
  equipment(137, 'Étui à cartes ou parchemins', 'Conteneur'),
  equipment(138, 'Encre (bouteille de 30 ml)', 'Écriture'),
  equipment(139, 'Plume d\'écriture', 'Écriture'),
  equipment(140, 'Papier (une feuille)', 'Écriture'),
  equipment(141, 'Parchemin (une feuille)', 'Écriture'),
  equipment(142, 'Cire à cacheter', 'Écriture'),
  equipment(143, 'Parfum (fiole)', 'Divers'),
  equipment(144, 'Savon', 'Divers'),
  equipment(145, 'Couverture', 'Repos'),
  equipment(146, 'Boîte pour l\'aumône', 'Divers'),
  equipment(147, 'Bâtonnet d\'encens', 'Divers'),
  equipment(148, 'Encensoir', 'Divers'),
  equipment(149, 'Livre', 'Divers'),
  equipment(150, 'Petit sac de sable', 'Divers'),
  equipment(151, 'Petit couteau', 'Outil'),
  equipment(152, 'Vêtements, communs', 'Vêtements'),
  equipment(153, 'Vêtements, voyage', 'Vêtements'),
  equipment(154, 'Vêtements, fins', 'Vêtements'),
  equipment(155, 'Vêtements, costume', 'Vêtements'),
  equipment(156, 'Vêtements, communs sombres avec capuche', 'Vêtements'),
  equipment(157, 'Habits de cérémonie', 'Vêtements'),
  equipment(158, 'Focaliseur arcanique (baguette)', 'Focaliseur arcanique'),
  equipment(159, 'Focaliseur arcanique (bâton)', 'Focaliseur arcanique'),
  equipment(160, 'Focaliseur arcanique (boule de cristal)', 'Focaliseur arcanique'),
  equipment(161, 'Focaliseur arcanique (orbe)', 'Focaliseur arcanique'),
  equipment(162, 'Focaliseur arcanique (sceptre)', 'Focaliseur arcanique'),
  equipment(163, 'Focaliseur druidique (baguette d\'if)', 'Focaliseur druidique'),
  equipment(164, 'Focaliseur druidique (bâton)', 'Focaliseur druidique'),
  equipment(165, 'Focaliseur druidique (branche de gui)', 'Focaliseur druidique'),
  equipment(166, 'Focaliseur druidique (totem)', 'Focaliseur druidique'),
  equipment(167, 'Symbole sacré (amulette)', 'Symbole sacré'),
  equipment(168, 'Symbole sacré (emblème)', 'Symbole sacré'),
  equipment(169, 'Symbole sacré (reliquaire)', 'Symbole sacré'),
  equipment(170, 'Sacoche à composantes', 'Composantes'),
  equipment(171, 'Grimoire', 'Divers'),
  equipment(172, 'Livre de prières', 'Divers'),
  equipment(173, 'Lettre de recommandation de la guilde', 'Divers'),
  equipment(174, 'Pelle', 'Outil'),
  equipment(175, 'Pot en fer', 'Conteneur'),
  equipment(176, 'Chevalière', 'Divers'),
  equipment(177, 'Lettre de noblesse', 'Divers'),
  equipment(178, 'Lettre d\'un collègue mort', 'Divers'),
  equipment(179, 'Corde en soie (15 m)', 'Outil'),
  equipment(180, 'Porte-bonheur', 'Divers'),
  equipment(181, 'Insigne de grade', 'Divers'),
  equipment(182, 'Trophée pris sur un ennemi', 'Divers'),
  equipment(183, 'Carte de la ville', 'Divers'),
  equipment(184, 'Souris domestiquée', 'Divers'),
  equipment(185, 'Souvenir de vos parents', 'Divers'),
  equipment(186, 'Piège à mâchoires', 'Outil'),
  equipment(187, 'Trophée d\'animal', 'Divers'),
  equipment(188, 'Cadeau d\'un admirateur', 'Divers'),
  equipment(189, 'Mule', 'Monture'),
  equipment(190, 'Charrette', 'Véhicule'),
  equipment(191, 'Bouteilles bouchonnées remplies d\'un liquide coloré (10)', 'Outils d\'escroquerie'),
  equipment(192, 'Dés truqués', 'Outils d\'escroquerie'),
  equipment(193, 'Cartes marquées', 'Outils d\'escroquerie'),
  equipment(194, 'Fausse chevalière de duc', 'Outils d\'escroquerie'),
]

const toolItems: ItemSeed[] = [
  // Outils d'artisan
  tool(70, 'Outils de forgeron', 'artisan', 'Outils d\'artisan'),
  tool(71, 'Outils de charpentier', 'artisan', 'Outils d\'artisan'),
  tool(72, 'Outils de cordonnier', 'artisan', 'Outils d\'artisan'),
  tool(73, 'Ustensiles de cuisinier', 'artisan', 'Outils d\'artisan'),
  tool(75, 'Outils de bijoutier', 'artisan', 'Outils d\'artisan'),
  tool(76, 'Outils de maçon', 'artisan', 'Outils d\'artisan'),
  tool(77, 'Matériel de peintre', 'artisan', 'Outils d\'artisan'),
  tool(78, 'Outils de potier', 'artisan', 'Outils d\'artisan'),
  tool(79, 'Outils de tanneur', 'artisan', 'Outils d\'artisan'),
  tool(80, 'Outils de tisserand', 'artisan', 'Outils d\'artisan'),
  tool(82, 'Outils de souffleur de verre', 'artisan', 'Outils d\'artisan'),
  tool(83, 'Matériel d\'alchimiste', 'artisan', 'Outils d\'artisan'),
  tool(84, 'Matériel de brasseur', 'artisan', 'Outils d\'artisan'),
  tool(85, 'Matériel de calligraphe', 'artisan', 'Outils d\'artisan'),
  // Ajouts PHB (outils d'artisan) — ids dans le trou 86-88.
  tool(86, 'Outils de cartographe', 'artisan', 'Outils d\'artisan'),
  tool(87, 'Outils de bricoleur', 'artisan', 'Outils d\'artisan'),
  tool(88, 'Outils de menuisier', 'artisan', 'Outils d\'artisan'),
  // Instruments de musique
  tool(90, 'Cornemuse', 'musical', 'Instrument de musique'),
  tool(91, 'Cor', 'musical', 'Instrument de musique'),
  tool(92, 'Flûte', 'musical', 'Instrument de musique'),
  tool(93, 'Luth', 'musical', 'Instrument de musique'),
  tool(94, 'Lyre', 'musical', 'Instrument de musique'),
  tool(95, 'Tambour', 'musical', 'Instrument de musique'),
  tool(96, 'Viole', 'musical', 'Instrument de musique'),
  // Ajouts PHB (instruments) — ids dans le trou 97-99.
  tool(97, 'Chalemie', 'musical', 'Instrument de musique'),
  tool(98, 'Flûte de pan', 'musical', 'Instrument de musique'),
  tool(99, 'Tympanon', 'musical', 'Instrument de musique'),
  // Jeux
  tool(100, 'Jeu de dés', 'gaming', 'Jeu'),
  tool(101, 'Jeu de cartes', 'gaming', 'Jeu'),
  tool(102, 'Jeu d\'échecs draconiques', 'gaming', 'Jeu'),
  // Ajout PHB (jeu) — id dans le trou 103.
  tool(103, 'Jeu des Dragons', 'gaming', 'Jeu'),
  // Outils spéciaux
  tool(110, 'Outils de voleur', 'other', 'Outil spécial', 'Permet de crocheter des serrures et désamorcer des pièges. Maîtrise requise.'),
  tool(111, 'Kit de déguisement', 'other', 'Outil spécial'),
  tool(112, 'Kit d\'empoisonneur', 'other', 'Outil spécial'),
  tool(113, 'Kit d\'herboriste', 'other', 'Outil spécial'),
  tool(114, 'Outils de navigateur', 'other', 'Outil spécial'),
  tool(115, 'Véhicules (terrestres)', 'other', 'Véhicule'),
  tool(116, 'Véhicules (maritimes)', 'other', 'Véhicule'),
  // Ajout PHB (kit) — id dans le trou 104.
  tool(104, 'Kit de contrefaçon', 'other', 'Outil spécial'),
]

// Objets magiques d'extension (GATÉS).
const magicItems: ItemSeed[] = [
  {
    id: 200,
    name: 'Fragment de Féérie',
    itemType: 'equipment',
    properties: { category: 'Objet merveilleux' } satisfies EquipmentProperties,
    source: 'tasha',
    rarity: 'uncommon',
    requiresAttunement: true,
    attunementNote: 'par un ensorceleur',
    description: '- Sert de focaliseur d\'incantation.\n- Quand vous appliquez une option de Métamagie à un sort, vous pouvez lancer sur la table de Pic de magie sauvage (surcharge chaotique ajoutée au sort).\n- Par une action, le fixer à un petit objet (arme, bijou) ou l\'en détacher ; il tombe si l\'harmonisation cesse.',
  },
]

// Added to existing databases by migration 0200: change both together.
const healingPotions: ItemSeed[] = ([
  [201, 'Potion de guérison', 'common', '2d4 + 2'],
  [202, 'Potion de guérison majeure', 'uncommon', '4d4 + 4'],
  [203, 'Potion de guérison supérieure', 'rare', '8d4 + 8'],
  [204, 'Potion de guérison suprême', 'very_rare', '10d4 + 20'],
] as const).map(([id, name, rarity, healing]) => ({
  id,
  name,
  itemType: 'equipment',
  properties: { category: 'Potion' } satisfies EquipmentProperties,
  rarity,
  description: `Lorsque vous buvez cette potion, vous regagnez ${healing} points de vie. Quelle que soit sa puissance, le liquide rouge de la potion se met à luire lorsqu'il est agité. Boire ou administrer une potion prend une action.`,
}))

export const itemsData: ItemSeed[] = [
  ...magicItems,
  ...healingPotions,
  ...simpleMeleeWeapons,
  ...simpleRangedWeapons,
  ...martialMeleeWeapons,
  ...martialRangedWeapons,
  ...armors,
  ...equipmentItems,
  ...startingGear,
  ...toolItems,
].map(item => ({ ...item, ...itemPricing[item.name] }))
