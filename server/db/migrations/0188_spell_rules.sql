-- Same values as server/db/seeds/data/spellRules.ts (checked by test/unit/spellRulesMigration.test.ts).
-- Drizzle parses the column on every read: one malformed text would break the whole catalog.
ALTER TABLE `classes` ADD `spell_rules` text CONSTRAINT `classes_spell_rules_json` CHECK (json_valid(`spell_rules`));
--> statement-breakpoint
ALTER TABLE `subclasses` ADD `spell_rules` text CONSTRAINT `subclasses_spell_rules_json` CHECK (json_valid(`spell_rules`));
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"known","cantripsKnown":[2,2,2,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4],"ritualCasting":"known","spellsKnown":[4,5,6,7,8,9,10,11,12,14,15,15,16,18,19,19,20,22,22,22],"anyListSpells":[{"level":10,"count":2},{"level":14,"count":2},{"level":18,"count":2}]}'
WHERE name = 'Barde' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"prepared","cantripsKnown":[3,3,3,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5],"ritualCasting":"prepared","preparedLevelDivisor":1}'
WHERE name = 'Clerc' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"prepared","cantripsKnown":[2,2,2,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4],"ritualCasting":"prepared","preparedLevelDivisor":1}'
WHERE name = 'Druide' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"prepared","cantripsKnown":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"ritualCasting":"none","preparedLevelDivisor":2}'
WHERE name = 'Paladin' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"known","cantripsKnown":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"ritualCasting":"none","spellsKnown":[0,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11],"anyListSpells":[]}'
WHERE name = 'Rôdeur' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"known","cantripsKnown":[4,4,4,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,6,6],"ritualCasting":"none","spellsKnown":[2,3,4,5,6,7,8,9,10,11,12,12,13,13,14,14,15,15,15,15],"anyListSpells":[]}'
WHERE name = 'Ensorceleur' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"known","cantripsKnown":[2,2,2,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4],"ritualCasting":"none","spellsKnown":[2,3,4,5,6,7,8,9,10,10,11,11,12,12,13,13,14,14,15,15],"anyListSpells":[]}'
WHERE name = 'Occultiste' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE classes SET spell_rules = '{"learning":"spellbook","cantripsKnown":[3,3,3,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5],"ritualCasting":"known","spellsKnown":[6,8,10,12,14,16,18,20,22,24,26,28,30,32,34,36,38,40,42,44],"preparedLevelDivisor":1}'
WHERE name = 'Magicien' AND ruleset = '5' AND pack_id IS NULL;
--> statement-breakpoint
UPDATE subclasses SET spell_rules = '{"casting":null,"extraSpells":[{"level":6,"count":2}]}'
WHERE name = 'Collège du savoir' AND pack_id IS NULL
  AND class_id IN (SELECT id FROM classes WHERE name = 'Barde' AND ruleset = '5' AND pack_id IS NULL);
--> statement-breakpoint
-- No earlier migration sets the ability of the two casting subclasses: only the seed does.
UPDATE subclasses SET spell_rules = '{"casting":{"type":"third","listClassName":"Magicien","schools":["Abjuration","Evocation"],"anySchoolSpells":[{"level":3,"count":1},{"level":8,"count":1},{"level":14,"count":1},{"level":20,"count":1}],"rules":{"learning":"known","cantripsKnown":[0,0,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3],"ritualCasting":"none","spellsKnown":[0,0,3,4,4,4,5,6,6,7,8,8,9,10,10,11,11,11,12,13],"anyListSpells":[]}},"extraSpells":[]}', spellcasting_ability = 'int'
WHERE name = 'Chevalier occulte' AND pack_id IS NULL
  AND class_id IN (SELECT id FROM classes WHERE name = 'Guerrier' AND ruleset = '5' AND pack_id IS NULL);
--> statement-breakpoint
UPDATE subclasses SET spell_rules = '{"casting":{"type":"third","listClassName":"Magicien","schools":["Enchantment","Illusion"],"anySchoolSpells":[{"level":3,"count":1},{"level":8,"count":1},{"level":14,"count":1},{"level":20,"count":1}],"rules":{"learning":"known","cantripsKnown":[0,0,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4],"ritualCasting":"none","spellsKnown":[0,0,3,4,4,4,5,6,6,7,8,8,9,10,10,11,11,11,12,13],"anyListSpells":[]}},"extraSpells":[]}', spellcasting_ability = 'int'
WHERE name = 'Escroc arcanique' AND pack_id IS NULL
  AND class_id IN (SELECT id FROM classes WHERE name = 'Roublard' AND ruleset = '5' AND pack_id IS NULL);
