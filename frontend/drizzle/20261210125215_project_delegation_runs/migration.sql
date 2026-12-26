CREATE TABLE `project_delegation_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`run_id` text NOT NULL UNIQUE,
	`thread_id` text NOT NULL UNIQUE,
	`project_id` integer NOT NULL,
	`workflow_id` integer,
	`workflow_slug` text,
	`workflow_name` text DEFAULT '' NOT NULL,
	`graph_json` text DEFAULT '{"nodes":[],"edges":[]}' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`cto_agent_id` integer,
	`lead_agent_id` integer,
	`steps_json` text DEFAULT '[]' NOT NULL,
	`transcript_json` text DEFAULT '[]' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`source` text DEFAULT 'local' NOT NULL,
	`source_label` text DEFAULT '' NOT NULL,
	`error_detail` text,
	`approval_expires_at` integer,
	`claim_token` text,
	`claim_expires_at` integer,
	`attempt` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 3 NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`completed_at` integer,
	CONSTRAINT `fk_project_delegation_runs_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_project_delegation_runs_workflow_id_workflow_definitions_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow_definitions`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_project_delegation_runs_cto_agent_id_agents_id_fk` FOREIGN KEY (`cto_agent_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_project_delegation_runs_lead_agent_id_agents_id_fk` FOREIGN KEY (`lead_agent_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_delegation_project_unique_idx` ON `project_delegation_runs` (`project_id`);--> statement-breakpoint
CREATE INDEX `project_delegation_status_idx` ON `project_delegation_runs` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `project_delegation_claim_idx` ON `project_delegation_runs` (`status`,`claim_expires_at`);