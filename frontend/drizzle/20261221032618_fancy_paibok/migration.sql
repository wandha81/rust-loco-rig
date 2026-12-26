ALTER TABLE `project_delegation_runs` ADD `lifecycle_status` text DEFAULT 'not_started' NOT NULL;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_phase` text;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_gate_version` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_visit_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_revision_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_pending_decision` text;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_pending_note` text;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_claim_token` text;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `lifecycle_claim_expires_at` integer;