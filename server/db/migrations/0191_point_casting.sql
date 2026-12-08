ALTER TABLE `classes` ADD `allows_multiclass` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `features` ADD `option_key` text;--> statement-breakpoint
ALTER TABLE `spells` ADD `is_touch` integer;
