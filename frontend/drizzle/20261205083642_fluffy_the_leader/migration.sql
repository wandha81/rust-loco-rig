CREATE TABLE `remote_execution_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`remote_execution_job_id` integer NOT NULL,
	`event_type` text NOT NULL,
	`claim_id` text,
	`actor_id` integer,
	`actor_name` text DEFAULT '' NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_remote_execution_events_remote_execution_job_id_remote_execution_jobs_id_fk` FOREIGN KEY (`remote_execution_job_id`) REFERENCES `remote_execution_jobs`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_remote_execution_events_actor_id_agents_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `remote_provider_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`channel` text NOT NULL,
	`event_id` text NOT NULL,
	`approval_request_id` integer,
	`remote_execution_job_id` integer,
	`actor_ref_hash` text NOT NULL,
	`outcome` text DEFAULT 'received' NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_remote_provider_events_approval_request_id_approval_requests_id_fk` FOREIGN KEY (`approval_request_id`) REFERENCES `approval_requests`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_remote_provider_events_remote_execution_job_id_remote_execution_jobs_id_fk` FOREIGN KEY (`remote_execution_job_id`) REFERENCES `remote_execution_jobs`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
ALTER TABLE `approval_requests` ADD `token_hash` text;--> statement-breakpoint
ALTER TABLE `approval_requests` ADD `callback_ref_hash` text;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `token_hash` text;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `callback_ref_hash` text;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `claim_id` text;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `claimed_at` integer;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `lease_expires_at` integer;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `started_at` integer;--> statement-breakpoint
ALTER TABLE `remote_execution_jobs` ADD `attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_approval_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`token` text NOT NULL UNIQUE,
	`token_hash` text UNIQUE,
	`callback_ref_hash` text UNIQUE,
	`action` text NOT NULL,
	`description` text NOT NULL,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`project_id` integer,
	`actor_id` integer,
	`actor_name` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`resolved_at` integer,
	`resolved_by_id` integer,
	`resolved_by_name` text DEFAULT '' NOT NULL,
	`channel` text NOT NULL,
	`channel_ref` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_approval_requests_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_approval_requests_actor_id_agents_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_approval_requests_resolved_by_id_agents_id_fk` FOREIGN KEY (`resolved_by_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_approval_requests`(`id`, `token`, `action`, `description`, `payload_json`, `project_id`, `actor_id`, `actor_name`, `status`, `resolved_at`, `resolved_by_id`, `resolved_by_name`, `channel`, `channel_ref`, `expires_at`, `created_at`) SELECT `id`, `token`, `action`, `description`, `payload_json`, `project_id`, `actor_id`, `actor_name`, `status`, `resolved_at`, `resolved_by_id`, `resolved_by_name`, `channel`, `channel_ref`, `expires_at`, `created_at` FROM `approval_requests`;--> statement-breakpoint
DROP TABLE `approval_requests`;--> statement-breakpoint
ALTER TABLE `__new_approval_requests` RENAME TO `approval_requests`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_remote_execution_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`token` text NOT NULL UNIQUE,
	`token_hash` text UNIQUE,
	`callback_ref_hash` text UNIQUE,
	`action` text NOT NULL,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`project_id` integer,
	`actor_id` integer,
	`actor_name` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`claim_id` text,
	`claimed_at` integer,
	`lease_expires_at` integer,
	`started_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`result_json` text,
	`error` text,
	`channel` text NOT NULL,
	`channel_ref` text NOT NULL,
	`expires_at` integer NOT NULL,
	`completed_at` integer,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_remote_execution_jobs_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_remote_execution_jobs_actor_id_agents_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_remote_execution_jobs`(`id`, `token`, `action`, `payload_json`, `project_id`, `actor_id`, `actor_name`, `status`, `result_json`, `error`, `channel`, `channel_ref`, `expires_at`, `completed_at`, `created_at`) SELECT `id`, `token`, `action`, `payload_json`, `project_id`, `actor_id`, `actor_name`, `status`, `result_json`, `error`, `channel`, `channel_ref`, `expires_at`, `completed_at`, `created_at` FROM `remote_execution_jobs`;--> statement-breakpoint
DROP TABLE `remote_execution_jobs`;--> statement-breakpoint
ALTER TABLE `__new_remote_execution_jobs` RENAME TO `remote_execution_jobs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `approval_requests_status_idx` ON `approval_requests` (`status`);--> statement-breakpoint
CREATE INDEX `approval_requests_token_idx` ON `approval_requests` (`token`);--> statement-breakpoint
CREATE INDEX `approval_requests_expires_idx` ON `approval_requests` (`expires_at`);--> statement-breakpoint
CREATE INDEX `remote_execution_jobs_status_idx` ON `remote_execution_jobs` (`status`);--> statement-breakpoint
CREATE INDEX `remote_execution_jobs_token_idx` ON `remote_execution_jobs` (`token`);--> statement-breakpoint
CREATE INDEX `remote_execution_jobs_expires_idx` ON `remote_execution_jobs` (`expires_at`);--> statement-breakpoint
CREATE INDEX `remote_execution_jobs_lease_idx` ON `remote_execution_jobs` (`status`,`lease_expires_at`);--> statement-breakpoint
CREATE INDEX `remote_execution_events_job_idx` ON `remote_execution_events` (`remote_execution_job_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `remote_execution_events_claim_idx` ON `remote_execution_events` (`claim_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `remote_provider_events_channel_event_idx` ON `remote_provider_events` (`channel`,`event_id`);--> statement-breakpoint
CREATE INDEX `remote_provider_events_approval_idx` ON `remote_provider_events` (`approval_request_id`);--> statement-breakpoint
CREATE INDEX `remote_provider_events_job_idx` ON `remote_provider_events` (`remote_execution_job_id`);--> statement-breakpoint
CREATE INDEX `remote_provider_events_created_idx` ON `remote_provider_events` (`created_at`);