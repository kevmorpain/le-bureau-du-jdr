ALTER TABLE `character_inventory` ADD `store_feature_id` integer REFERENCES features(id) ON DELETE set null;--> statement-breakpoint
CREATE UNIQUE INDEX `character_inventory_store_feature_idx` ON `character_inventory` (`character_sheet_id`,`store_feature_id`);
