-- When the weapon drawer offers a paid feature, and which ki spends are actions of their own.
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"save":"wis","effect":"elle est effrayée jusqu''à la fin de ton prochain tour"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Attaque menaçante';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"attack_roll","adds":{"to":"attack","amount":"die"}}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Attaque précise';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"save":"str","effect":"elle tombe à terre (taille G ou moins)"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Croc-en-jambe';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"save":"str","effect":"elle lâche un objet de ton choix qu''elle tient"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Désarmement';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"effect":"la prochaine attaque d''un allié contre elle a l''avantage, jusqu''au début de ton prochain tour"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Diversion';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"effect":"un allié peut, par sa réaction, se déplacer de la moitié de sa vitesse sans attaque d''opportunité de la cible"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Manœuvre tactique';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"save":"wis","effect":"elle a le désavantage à ses attaques contre d''autres que toi jusqu''à la fin de ton prochain tour"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Provocation';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"hit","adds":{"to":"damage","amount":"die"},"save":"str","effect":"elle est repoussée jusqu''à 4,50 m (taille G ou moins)"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `tag` = 'maneuver' AND `name` = 'Repousser';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.trigger', json('{"on":"attack_roll","adds":{"to":"attack","amount":10}}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'subclass_feature' AND `name` = 'Conduit divin : Frappe guidée';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.cost', json('{"resource":"ki","amount":1}'), '$.trigger', json('{"on":"hit","meleeOnly":true,"save":"con","effect":"elle est étourdie jusqu''à la fin de ton prochain tour"}'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'class_feature' AND `name` = 'Frappe étourdissante';--> statement-breakpoint
UPDATE `features` SET `meta` = json_set(COALESCE(NULLIF(`meta`, 'null'), '{}'), '$.spends', json('[{"label":"Défense patiente","amount":1,"actionType":"bonus_action","summary":"Esquiver"},{"label":"Déluge de coups","amount":1,"actionType":"bonus_action","afterAttackAction":true,"summary":"Deux attaques à mains nues"},{"label":"Déplacement aérien","amount":1,"actionType":"bonus_action","summary":"Se désengager ou Foncer"},{"label":"Parade de projectiles (renvoi)","amount":1,"minClassLevel":3},{"label":"Âme de diamant","amount":1,"minClassLevel":14},{"label":"Désertion de l''âme","amount":4,"minClassLevel":18},{"label":"Projection astrale","amount":8,"minClassLevel":18}]'))
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'class_feature' AND `name` = 'Ki';--> statement-breakpoint
UPDATE `features` SET `description` = 'À partir du niveau 18, vous pouvez utiliser votre action et dépenser 4 points de ki pour devenir invisible pendant 1 minute. Pendant ce temps, vous avez aussi la résistance à tous les dégâts, sauf ceux de force.

Vous pouvez également dépenser 8 points de ki pour lancer le sort projection astrale sans composantes matérielles. Vous ne pouvez alors emmener aucune autre créature.'
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'class_feature' AND `name` = 'Désertion de l''âme';
