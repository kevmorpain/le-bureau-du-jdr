ALTER TABLE `character_species` ADD `creature_types` text;--> statement-breakpoint
ALTER TABLE `backgrounds` ADD `prerequisite` text;--> statement-breakpoint
ALTER TABLE `backgrounds` ADD `starting_equipment` text;--> statement-breakpoint
ALTER TABLE `backgrounds` ADD `suggestions` text;--> statement-breakpoint
ALTER TABLE `classes` ADD `starting_equipment` text;--> statement-breakpoint
ALTER TABLE `spells` ADD `range_label` text;--> statement-breakpoint
ALTER TABLE `roll_tables` ADD `content_key` text;--> statement-breakpoint
DROP INDEX `roll_tables_key_ruleset_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `roll_tables_key_ruleset_idx` ON `roll_tables` (`key`,`ruleset`) WHERE pack_id IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `roll_tables_pack_content_key_idx` ON `roll_tables` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE TABLE `spell_backgrounds` (
	`spell_id` integer NOT NULL,
	`background_id` integer NOT NULL,
	PRIMARY KEY(`spell_id`, `background_id`),
	FOREIGN KEY (`spell_id`) REFERENCES `spells`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`background_id`) REFERENCES `backgrounds`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `spell_backgrounds_background_id_idx` ON `spell_backgrounds` (`background_id`);--> statement-breakpoint
-- Spells granted by public species were named by slugs that match no spell.
INSERT INTO effects (type, value)
SELECT DISTINCT 'spell_grant', json_set(old.value, '$.spellName', CASE json_extract(old.value, '$.spellName') WHEN 'dancing_lights' THEN 'Lumières dansantes' WHEN 'faerie_fire' THEN 'Lueurs féeriques' WHEN 'darkness' THEN 'Ténèbres' WHEN 'thaumaturgy' THEN 'Thaumaturgie' WHEN 'hellish_rebuke' THEN 'Représailles infernales' END)
FROM effects old
  JOIN feature_effects fe ON fe.effect_id = old.id
  JOIN features f ON f.id = fe.feature_id AND f.pack_id IS NULL
WHERE old.type = 'spell_grant' AND json_extract(old.value, '$.spellName') IN ('dancing_lights', 'faerie_fire', 'darkness', 'thaumaturgy', 'hellish_rebuke')
  AND NOT EXISTS (SELECT 1 FROM effects same WHERE same.type = 'spell_grant' AND same.value = json_set(old.value, '$.spellName', CASE json_extract(old.value, '$.spellName') WHEN 'dancing_lights' THEN 'Lumières dansantes' WHEN 'faerie_fire' THEN 'Lueurs féeriques' WHEN 'darkness' THEN 'Ténèbres' WHEN 'thaumaturgy' THEN 'Thaumaturgie' WHEN 'hellish_rebuke' THEN 'Représailles infernales' END));--> statement-breakpoint
INSERT OR IGNORE INTO feature_effects (feature_id, effect_id)
SELECT fe.feature_id, MIN(new.id)
FROM effects old
  JOIN feature_effects fe ON fe.effect_id = old.id
  JOIN features f ON f.id = fe.feature_id AND f.pack_id IS NULL
  JOIN effects new ON new.type = 'spell_grant' AND new.value = json_set(old.value, '$.spellName', CASE json_extract(old.value, '$.spellName') WHEN 'dancing_lights' THEN 'Lumières dansantes' WHEN 'faerie_fire' THEN 'Lueurs féeriques' WHEN 'darkness' THEN 'Ténèbres' WHEN 'thaumaturgy' THEN 'Thaumaturgie' WHEN 'hellish_rebuke' THEN 'Représailles infernales' END)
WHERE old.type = 'spell_grant' AND json_extract(old.value, '$.spellName') IN ('dancing_lights', 'faerie_fire', 'darkness', 'thaumaturgy', 'hellish_rebuke')
GROUP BY fe.feature_id, old.id;--> statement-breakpoint
DELETE FROM feature_effects
WHERE effect_id IN (SELECT id FROM effects WHERE type = 'spell_grant' AND json_extract(value, '$.spellName') IN ('dancing_lights', 'faerie_fire', 'darkness', 'thaumaturgy', 'hellish_rebuke'))
  AND feature_id IN (SELECT id FROM features WHERE pack_id IS NULL);--> statement-breakpoint
DELETE FROM effects
WHERE type = 'spell_grant' AND json_extract(value, '$.spellName') IN ('dancing_lights', 'faerie_fire', 'darkness', 'thaumaturgy', 'hellish_rebuke')
  AND id NOT IN (SELECT effect_id FROM feature_effects) AND id NOT IN (SELECT effect_id FROM item_effects);--> statement-breakpoint
UPDATE character_species SET creature_types = '["humanoid"]'
WHERE pack_id IS NULL AND ruleset = '5' AND name IN (
  'Humain', 'Elfe', 'Haut-elfe', 'Elfe des bois', 'Elfe noir', 'Nain', 'Nain des collines', 'Nain des montagnes',
  'Halfelin', 'Halfelin pied-léger', 'Halfelin robuste', 'Gnome', 'Gnome des roches', 'Gnome des forêts',
  'Demi-elfe', 'Demi-orc', 'Tieffelin', 'Tieffelin (Asmodée)', 'Drakéide'
);--> statement-breakpoint
UPDATE character_species SET creature_types = '["fey"]' WHERE pack_id IS NULL AND ruleset = '5' AND name = 'Fadette';
