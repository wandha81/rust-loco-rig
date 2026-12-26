CREATE TABLE `skill_resources` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`skill_id` integer NOT NULL,
	`relative_path` text NOT NULL,
	`kind` text NOT NULL,
	`content_text` text NOT NULL,
	`content_sha256` text NOT NULL,
	`byte_length` integer NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_skill_resources_skill_id_skills_id_fk` FOREIGN KEY (`skill_id`) REFERENCES `skills`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `skills` ADD `license` text;--> statement-breakpoint
ALTER TABLE `skills` ADD `compatibility` text;--> statement-breakpoint
ALTER TABLE `skills` ADD `allowed_tools` text;--> statement-breakpoint
ALTER TABLE `skills` ADD `metadata_json` text;--> statement-breakpoint
ALTER TABLE `skills` ADD `spec_description` text;--> statement-breakpoint
CREATE UNIQUE INDEX `skill_resources_skill_path_idx` ON `skill_resources` (`skill_id`,`relative_path`);