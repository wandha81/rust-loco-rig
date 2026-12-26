CREATE TABLE `approval_channel_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`channel` text NOT NULL,
	`surface` text NOT NULL,
	`tool_request_id` text,
	`approval_request_id` integer,
	`remote_execution_job_id` integer,
	`decision` text,
	`outcome` text,
	`http_status` integer,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`request_headers_json` text,
	`request_body` text,
	`body_hash` text DEFAULT '' NOT NULL,
	`body_truncated` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_approval_channel_events_tool_request_id_tool_execution_requests_request_id_fk` FOREIGN KEY (`tool_request_id`) REFERENCES `tool_execution_requests`(`request_id`) ON DELETE SET NULL,
	CONSTRAINT `fk_approval_channel_events_approval_request_id_approval_requests_id_fk` FOREIGN KEY (`approval_request_id`) REFERENCES `approval_requests`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_approval_channel_events_remote_execution_job_id_remote_execution_jobs_id_fk` FOREIGN KEY (`remote_execution_job_id`) REFERENCES `remote_execution_jobs`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `approval_channel_tool_idx` ON `approval_channel_events` (`tool_request_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `approval_channel_created_idx` ON `approval_channel_events` (`created_at`);