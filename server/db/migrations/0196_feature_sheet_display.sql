-- Features whose text says more than their effects stay among the reminders; the patrons' spell lists belong to the progression.
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.sheetDisplay', 'reminder')
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `name` IN ('Bouclier mental', 'Insensibilité à la non-vie');--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.sheetDisplay', 'reminder')
WHERE `pack_id` IS NULL AND `feature_type` = 'species_trait' AND `name` = 'Vol'
  AND `id` IN (SELECT sf.`feature_id` FROM `species_features` sf JOIN `character_species` s ON s.`id` = sf.`species_id` WHERE s.`name` = 'Fadette');--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.sheetDisplay', 'progression')
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `name` IN ('Sorts étendus', 'Liste de sorts étendus');
