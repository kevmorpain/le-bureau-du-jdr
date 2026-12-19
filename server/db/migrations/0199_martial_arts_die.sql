-- Martial Arts: the die and the Dexterity of unarmed strikes and monk weapons.
INSERT INTO `effects` (`type`, `value`) SELECT 'martial_arts', '{"die":{"op":"lookup","table":[4,4,4,4,6,6,6,6,6,6,8,8,8,8,8,8,10,10,10,10]}}'
WHERE EXISTS (SELECT 1 FROM `features` f JOIN `classes` c ON c.`id` = f.`class_id`
    WHERE f.`pack_id` IS NULL AND f.`ruleset` = '5' AND f.`feature_type` = 'class_feature' AND f.`name` = 'Arts martiaux' AND c.`name` = 'Moine')
  AND NOT EXISTS (SELECT 1 FROM `effects` WHERE `type` = 'martial_arts' AND `value` = '{"die":{"op":"lookup","table":[4,4,4,4,6,6,6,6,6,6,8,8,8,8,8,8,10,10,10,10]}}');--> statement-breakpoint
INSERT OR IGNORE INTO `feature_effects` (`feature_id`, `effect_id`)
SELECT f.`id`, e.`id` FROM `features` f
JOIN `classes` c ON c.`id` = f.`class_id`
JOIN `effects` e ON e.`type` = 'martial_arts' AND e.`value` = '{"die":{"op":"lookup","table":[4,4,4,4,6,6,6,6,6,6,8,8,8,8,8,8,10,10,10,10]}}'
WHERE f.`pack_id` IS NULL AND f.`ruleset` = '5' AND f.`feature_type` = 'class_feature' AND f.`name` = 'Arts martiaux' AND c.`name` = 'Moine';
