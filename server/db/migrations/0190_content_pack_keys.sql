ALTER TABLE `content_packs` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `classes` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `subclasses` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `features` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `spells` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `items` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `character_species` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `species_lineages` ADD `content_key` text;--> statement-breakpoint
ALTER TABLE `backgrounds` ADD `content_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `classes_pack_content_key_idx` ON `classes` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `subclasses_pack_content_key_idx` ON `subclasses` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `features_pack_content_key_idx` ON `features` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `spells_pack_content_key_idx` ON `spells` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `items_pack_content_key_idx` ON `items` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `character_species_pack_content_key_idx` ON `character_species` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `species_lineages_pack_content_key_idx` ON `species_lineages` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `backgrounds_pack_content_key_idx` ON `backgrounds` (`pack_id`,`content_key`) WHERE content_key IS NOT NULL;
