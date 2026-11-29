CREATE TABLE `content_packs` (
	`id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_packs_key_unique` ON `content_packs` (`key`);--> statement-breakpoint
CREATE TABLE `content_pack_users` (
	`pack_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` text,
	PRIMARY KEY(`pack_id`, `user_id`),
	FOREIGN KEY (`pack_id`) REFERENCES `content_packs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `content_pack_users_user_id_idx` ON `content_pack_users` (`user_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `is_admin` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- No ON DELETE SET NULL: deleting a pack would make its content public.
ALTER TABLE `classes` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `subclasses` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `features` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `spells` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `items` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `character_species` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `species_lineages` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `backgrounds` ADD `pack_id` integer REFERENCES content_packs(id);--> statement-breakpoint
ALTER TABLE `roll_tables` ADD `pack_id` integer REFERENCES content_packs(id);
