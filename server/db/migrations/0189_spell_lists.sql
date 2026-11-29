-- Same links as the seed (server/db/seeds/data/spell_class_mappings*.ts and spell_subclass_mappings.ts), for the public
-- spells, classes and subclasses of the 2014 edition. `source` hides a class's extra spells from another book, even when the spell itself is a core one.
-- Spells already on a sheet do not depend on these links: none is removed.

ALTER TABLE `spell_classes` ADD COLUMN `source` text DEFAULT 'core' NOT NULL;
--> statement-breakpoint
WITH links(spell, class) AS (VALUES
  ('Assistance', 'Magicien'),
  ('Contrôle des flammes', 'Occultiste'),
  ('Lame aux flammes vertes', 'Barde'),
  ('Lame retentissante', 'Barde'),
  ('Alarme', 'Occultiste'),
  ('Armure de mage', 'Barde'),
  ('Détection du poison et des maladies', 'Occultiste'),
  ('Protection contre le mal et le bien', 'Barde'),
  ('Immobilisation de personne', 'Paladin'),
  ('Pattes d''araignée', 'Druide'),
  ('Pattes d''araignée', 'Rôdeur'),
  ('Compulsion', 'Occultiste'),
  ('Flétrissement', 'Clerc'),
  ('Contact avec un autre plan', 'Clerc'),
  ('Désintégration', 'Occultiste'),
  ('Cécité/Surdité', 'Occultiste'),
  ('Force fantasmagorique', 'Occultiste'),
  ('Tentacules noirs d''Evard', 'Occultiste')
)
DELETE FROM spell_classes WHERE (spell_id, class_id) IN (
SELECT s.id, c.id
FROM links
JOIN spells s ON s.name = links.spell AND s.ruleset = '5' AND s.pack_id IS NULL
JOIN classes c ON c.name = links.class AND c.ruleset = '5' AND c.pack_id IS NULL
);
--> statement-breakpoint
WITH links(spell, class) AS (VALUES
  ('Druidisme', 'Druide'),
  ('Glas', 'Magicien'),
  ('Illusion mineure', 'Occultiste'),
  ('Injonction', 'Paladin'),
  ('Lueurs féeriques', 'Barde'),
  ('Lueurs féeriques', 'Druide'),
  ('Protection contre le mal et le bien', 'Occultiste'),
  ('Agrandissement/rapetissement', 'Ensorceleur'),
  ('Agrandissement/rapetissement', 'Magicien'),
  ('Espièglerie de nathair', 'Barde'),
  ('Force fantasmagorique', 'Ensorceleur'),
  ('Localisation d''objet', 'Magicien'),
  ('Localisation d''objet', 'Rôdeur'),
  ('Zone de vérité', 'Barde'),
  ('Prison mentale', 'Ensorceleur')
)
INSERT OR IGNORE INTO spell_classes (spell_id, class_id, ruleset, source)
SELECT s.id, c.id, '5', 'core'
FROM links
JOIN spells s ON s.name = links.spell AND s.ruleset = '5' AND s.pack_id IS NULL
JOIN classes c ON c.name = links.class AND c.ruleset = '5' AND c.pack_id IS NULL;
--> statement-breakpoint
WITH links(spell, class) AS (VALUES
  ('Châtiment calcinant', 'Rôdeur'),
  ('Couleurs dansantes', 'Barde'),
  ('Enchevêtrement', 'Rôdeur'),
  ('Graisse', 'Ensorceleur'),
  ('Injonction', 'Barde'),
  ('Protection contre le mal et le bien', 'Druide'),
  ('Agrandissement/rapetissement', 'Barde'),
  ('Agrandissement/rapetissement', 'Druide'),
  ('Aide', 'Barde'),
  ('Aide', 'Rôdeur'),
  ('Amélioration de caractéristique', 'Magicien'),
  ('Amélioration de caractéristique', 'Rôdeur'),
  ('Arme magique', 'Ensorceleur'),
  ('Arme magique', 'Rôdeur'),
  ('Augure', 'Druide'),
  ('Augure', 'Magicien'),
  ('Bourrasque', 'Rôdeur'),
  ('Flamme éternelle', 'Druide'),
  ('Image miroir', 'Barde'),
  ('Lame de feu', 'Ensorceleur'),
  ('Lien de protection', 'Paladin'),
  ('Prière de guérison', 'Paladin'),
  ('Préservation des morts', 'Paladin'),
  ('Sphère de feu', 'Ensorceleur'),
  ('Arme élémentaire', 'Druide'),
  ('Arme élémentaire', 'Rôdeur'),
  ('Aura de vitalité', 'Clerc'),
  ('Aura de vitalité', 'Druide'),
  ('Communication avec les morts', 'Magicien'),
  ('Fusion dans la pierre', 'Rôdeur'),
  ('Lenteur', 'Barde'),
  ('Mot de guérison de groupe', 'Barde'),
  ('Retour à la vie', 'Druide'),
  ('Retour à la vie', 'Rôdeur'),
  ('Toucher du vampire', 'Ensorceleur'),
  ('Assassin imaginaire', 'Barde'),
  ('Aura de pureté', 'Clerc'),
  ('Aura de vie', 'Clerc'),
  ('Bouclier de feu', 'Druide'),
  ('Bouclier de feu', 'Ensorceleur'),
  ('Divination', 'Druide'),
  ('Divination', 'Magicien'),
  ('Domination de bête', 'Rôdeur'),
  ('Cercle de téléportation', 'Occultiste'),
  ('Contrat', 'Occultiste'),
  ('Cône de froid', 'Druide'),
  ('Double illusoire', 'Occultiste'),
  ('Lien télépathique de Rary', 'Barde'),
  ('Main de Bigby', 'Ensorceleur'),
  ('Restauration supérieure', 'Rôdeur'),
  ('Festin des héros', 'Barde'),
  ('Pétrification', 'Druide'),
  ('Pétrification', 'Ensorceleur'),
  ('Rayon de soleil', 'Clerc'),
  ('Sphère glaciale d''Otiluke', 'Ensorceleur'),
  ('Rayons prismatiques', 'Barde'),
  ('Symbole', 'Druide'),
  ('Aversion/Attirance', 'Barde'),
  ('Demi-plan', 'Ensorceleur'),
  ('Nuage incendiaire', 'Druide'),
  ('Éclat du soleil', 'Clerc'),
  ('Ennemi subconscient', 'Occultiste'),
  ('Mot de pouvoir guérisseur', 'Clerc'),
  ('Mur prismatique', 'Barde'),
  ('Portail', 'Occultiste')
)
INSERT INTO spell_classes (spell_id, class_id, ruleset, source)
SELECT s.id, c.id, '5', 'tasha'
FROM links
JOIN spells s ON s.name = links.spell AND s.ruleset = '5' AND s.pack_id IS NULL
JOIN classes c ON c.name = links.class AND c.ruleset = '5' AND c.pack_id IS NULL
WHERE true
ON CONFLICT (spell_id, class_id) DO UPDATE SET source = 'tasha';
--> statement-breakpoint
CREATE TABLE `spell_subclasses` (
	`spell_id` integer NOT NULL,
	`subclass_id` integer NOT NULL,
	PRIMARY KEY(`spell_id`, `subclass_id`),
	FOREIGN KEY (`spell_id`) REFERENCES `spells`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subclass_id`) REFERENCES `subclasses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `spell_subclasses_subclass_id_idx` ON `spell_subclasses` (`subclass_id`);
--> statement-breakpoint
WITH links(spell, subclass) AS (VALUES
  ('Lueurs féeriques', 'L''Archifée'),
  ('Sommeil', 'L''Archifée'),
  ('Apaisement des émotions', 'L''Archifée'),
  ('Force fantasmagorique', 'L''Archifée'),
  ('Clignotement', 'L''Archifée'),
  ('Croissance végétale', 'L''Archifée'),
  ('Domination de bête', 'L''Archifée'),
  ('Invisibilité supérieure', 'L''Archifée'),
  ('Apparence trompeuse', 'L''Archifée'),
  ('Domination de personne', 'L''Archifée'),
  ('Injonction', 'Le Fiélon'),
  ('Mains brûlantes', 'Le Fiélon'),
  ('Cécité/Surdité', 'Le Fiélon'),
  ('Rayon ardent', 'Le Fiélon'),
  ('Boule de feu', 'Le Fiélon'),
  ('Nuage nauséabond', 'Le Fiélon'),
  ('Bouclier de feu', 'Le Fiélon'),
  ('Mur de feu', 'Le Fiélon'),
  ('Colonne de flamme', 'Le Fiélon'),
  ('Sanctification', 'Le Fiélon'),
  ('Fou rire de Tasha', 'Le Grand Ancien'),
  ('Murmures dissonants', 'Le Grand Ancien'),
  ('Détection des pensées', 'Le Grand Ancien'),
  ('Force fantasmagorique', 'Le Grand Ancien'),
  ('Clairvoyance', 'Le Grand Ancien'),
  ('Communication à distance', 'Le Grand Ancien'),
  ('Domination de bête', 'Le Grand Ancien'),
  ('Tentacules noirs d''Evard', 'Le Grand Ancien'),
  ('Domination de personne', 'Le Grand Ancien'),
  ('Télékinésie', 'Le Grand Ancien')
)
INSERT INTO spell_subclasses (spell_id, subclass_id)
SELECT s.id, sub.id
FROM links
JOIN spells s ON s.name = links.spell AND s.ruleset = '5' AND s.pack_id IS NULL
JOIN subclasses sub ON sub.name = links.subclass AND sub.pack_id IS NULL
JOIN classes c ON c.id = sub.class_id AND c.name = 'Occultiste' AND c.ruleset = '5' AND c.pack_id IS NULL;
--> statement-breakpoint
-- The text said these spells do not count as spells known, and named wrong ones. A text fixed by hand is kept.
UPDATE features SET description = 'Le Grand Ancien vous permet d''apprendre certains sorts supplémentaires :

Niveaux 1-2 : Fou rire de Tasha, Murmures dissonants
Niveaux 3-4 : Détection des pensées, Force fantasmagorique
Niveaux 5-6 : Clairvoyance, Communication à distance
Niveaux 7-8 : Domination de bête, Tentacules noirs d''Evard
Niveaux 9-10 : Domination de personne, Télékinésie'
WHERE name = 'Sorts étendus' AND pack_id IS NULL AND instr(description, 'Vision lucide') > 0 AND subclass_id IN (
  SELECT sub.id FROM subclasses sub
  JOIN classes c ON c.id = sub.class_id AND c.name = 'Occultiste' AND c.ruleset = '5' AND c.pack_id IS NULL
  WHERE sub.name = 'Le Grand Ancien' AND sub.pack_id IS NULL
);
--> statement-breakpoint
UPDATE features SET description = replace(description, 'Invisibilité suprême', 'Invisibilité supérieure')
WHERE name = 'Liste de sorts étendus' AND pack_id IS NULL AND subclass_id IN (
  SELECT sub.id FROM subclasses sub
  JOIN classes c ON c.id = sub.class_id AND c.name = 'Occultiste' AND c.ruleset = '5' AND c.pack_id IS NULL
  WHERE sub.name = 'L''Archifée' AND sub.pack_id IS NULL
);
