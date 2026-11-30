CREATE TABLE `character_spell_uses` (
	`character_sheet_id` integer NOT NULL,
	`feature_id` integer NOT NULL,
	`spell_id` integer NOT NULL,
	`used` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`character_sheet_id`, `feature_id`, `spell_id`),
	FOREIGN KEY (`character_sheet_id`) REFERENCES `character_sheets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`spell_id`) REFERENCES `spells`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
-- Two features may share an effect row and need a different `slotUse`: each public feature is linked to its own value.
CREATE TABLE `__spell_grant_links` AS
SELECT fe.feature_id AS feature_id, e.id AS old_id, json_set(
    e.value,
    '$.countPerLongRest', CASE WHEN f.feature_type = 'eldritch_invocation' AND json_extract(e.value, '$.countPerLongRest') = 0
      THEN NULL ELSE json_extract(e.value, '$.countPerLongRest') END,
    '$.slotUse', CASE
      WHEN f.feature_type = 'eldritch_invocation' AND json_extract(e.value, '$.countPerLongRest') > 0 THEN 'required'
      WHEN f.name = 'Magie des fées' AND json_extract(e.value, '$.level') > 0 THEN 'optional'
      ELSE 'none' END
  ) AS new_value
FROM feature_effects fe
  JOIN effects e ON e.id = fe.effect_id AND e.type = 'spell_grant' AND json_type(e.value, '$.slotUse') IS NULL
  JOIN features f ON f.id = fe.feature_id AND f.pack_id IS NULL;--> statement-breakpoint
INSERT INTO effects (type, value)
SELECT DISTINCT 'spell_grant', l.new_value FROM `__spell_grant_links` l
WHERE NOT EXISTS (SELECT 1 FROM effects same WHERE same.type = 'spell_grant' AND same.value = l.new_value);--> statement-breakpoint
DELETE FROM feature_effects
WHERE EXISTS (SELECT 1 FROM `__spell_grant_links` l WHERE l.feature_id = feature_effects.feature_id AND l.old_id = feature_effects.effect_id);--> statement-breakpoint
INSERT OR IGNORE INTO feature_effects (feature_id, effect_id)
SELECT l.feature_id, MIN(e.id)
FROM `__spell_grant_links` l JOIN effects e ON e.type = 'spell_grant' AND e.value = l.new_value
GROUP BY l.feature_id, l.new_value;--> statement-breakpoint
DELETE FROM effects
WHERE id IN (SELECT old_id FROM `__spell_grant_links`)
  AND id NOT IN (SELECT effect_id FROM feature_effects) AND id NOT IN (SELECT effect_id FROM item_effects);--> statement-breakpoint
DROP TABLE `__spell_grant_links`;--> statement-breakpoint
UPDATE features SET description = replace(description, 'Feu féerique', 'Lueurs féeriques')
WHERE pack_id IS NULL AND name = 'Magie drow';
