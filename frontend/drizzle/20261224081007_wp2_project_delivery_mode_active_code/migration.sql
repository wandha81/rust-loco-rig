ALTER TABLE `projects` ADD `delivery_mode` text DEFAULT 'NEW' NOT NULL;--> statement-breakpoint
-- WP2 reconciliation (hand-added): backfill the durable delivery_mode from each project's
-- latest delegation run snapshot; projects never queued keep the NEW default.
UPDATE `projects` SET `delivery_mode` = COALESCE((SELECT `r`.`delivery_mode` FROM `project_delegation_runs` `r` WHERE `r`.`project_id` = `projects`.`id` ORDER BY `r`.`id` DESC LIMIT 1), 'NEW');--> statement-breakpoint
-- WP2 reconciliation (hand-added): de-duplicate normalized active codes before the partial
-- unique index below. The earliest project keeps the code; later duplicates are suffixed
-- with their id (deterministic, reversible by inspection of project_activity/rows).
UPDATE `projects` SET `code` = `code` || '-' || `id` WHERE `archived_at` IS NULL AND `id` NOT IN (SELECT MIN(`id`) FROM `projects` WHERE `archived_at` IS NULL GROUP BY upper(`code`));--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_verification_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`link_id` integer NOT NULL,
	`fetched_at` integer NOT NULL,
	`contract_version` text DEFAULT 'rimora-verification.v1' NOT NULL,
	`source_version` text DEFAULT '' NOT NULL,
	`target_ref` text NOT NULL,
	`target_name` text NOT NULL,
	`target_surface` text DEFAULT 'web' NOT NULL,
	`coverage_json` text DEFAULT '{"requirementDocs":0,"requirements":0,"cases":0,"casesTraced":0,"workflows":0,"workflowsRun":0}' NOT NULL,
	`truncated_json` text DEFAULT '{"workflows":false,"runs":false,"runsOmitted":0}' NOT NULL,
	`runs_omitted` integer DEFAULT 0 NOT NULL,
	`verdict` text NOT NULL,
	`verdict_method` text DEFAULT 'rimora-verification.v1' NOT NULL,
	`evidence_digest` text DEFAULT '' NOT NULL,
	`actor_id` integer,
	`actor_name` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_verification_snapshots_link_id_verification_links_id_fk` FOREIGN KEY (`link_id`) REFERENCES `verification_links`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_verification_snapshots_actor_id_agents_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_verification_snapshots`(`id`, `link_id`, `fetched_at`, `contract_version`, `source_version`, `target_ref`, `target_name`, `target_surface`, `coverage_json`, `truncated_json`, `runs_omitted`, `verdict`, `verdict_method`, `evidence_digest`, `actor_id`, `actor_name`, `created_at`) SELECT `id`, `link_id`, `fetched_at`, `contract_version`, `source_version`, `target_ref`, `target_name`, `target_surface`, `coverage_json`, `truncated_json`, `runs_omitted`, `verdict`, `verdict_method`, `evidence_digest`, `actor_id`, `actor_name`, `created_at` FROM `verification_snapshots`;--> statement-breakpoint
DROP TABLE `verification_snapshots`;--> statement-breakpoint
ALTER TABLE `__new_verification_snapshots` RENAME TO `verification_snapshots`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `verification_snapshots_link_idx` ON `verification_snapshots` (`link_id`,`fetched_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `projects_active_code_idx` ON `projects` (upper("code")) WHERE "projects"."archived_at" IS NULL;