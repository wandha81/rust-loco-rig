CREATE TABLE `meeting_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`run_id` text NOT NULL UNIQUE,
	`thread_id` text NOT NULL UNIQUE,
	`status` text DEFAULT 'queued' NOT NULL,
	`caller_id` integer,
	`caller_name` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'discussion' NOT NULL,
	`place` text DEFAULT 'scrum' NOT NULL,
	`agenda` text DEFAULT '' NOT NULL,
	`participant_ids` text DEFAULT '[]' NOT NULL,
	`draft_transcript` text DEFAULT '[]' NOT NULL,
	`subjects` text DEFAULT '[]' NOT NULL,
	`pending_resume` text,
	`stop_reason` text,
	`meeting_id` integer,
	`expires_at` integer NOT NULL,
	`claim_id` text,
	`claimed_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`completed_at` integer,
	CONSTRAINT `fk_meeting_runs_caller_id_agents_id_fk` FOREIGN KEY (`caller_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_meeting_runs_meeting_id_meetings_id_fk` FOREIGN KEY (`meeting_id`) REFERENCES `meetings`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `meeting_runs_status_idx` ON `meeting_runs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `meeting_runs_expiry_idx` ON `meeting_runs` (`expires_at`);