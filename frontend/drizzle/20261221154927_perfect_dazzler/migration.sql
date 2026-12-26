CREATE TABLE `approval_ledger` (
	`id` text PRIMARY KEY,
	`gate_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`checkpoint_id` text,
	`approver_id` integer,
	`approver_role` text DEFAULT '' NOT NULL,
	`decision` text NOT NULL,
	`artifact_hashes_json` text DEFAULT '{}' NOT NULL,
	`justification` text,
	`signature` text NOT NULL,
	`prev_hash` text NOT NULL,
	`entry_hash` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_approval_ledger_approver_id_agents_id_fk` FOREIGN KEY (`approver_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `otel_spans` (
	`trace_id` text NOT NULL,
	`span_id` text NOT NULL,
	`parent_span_id` text,
	`name` text NOT NULL,
	`kind` text DEFAULT 'internal' NOT NULL,
	`start_ns` text NOT NULL,
	`end_ns` text NOT NULL,
	`started_at_ms` integer NOT NULL,
	`status_code` text DEFAULT 'unset' NOT NULL,
	`attrs_json` text DEFAULT '{}' NOT NULL,
	`resource_json` text DEFAULT '{}' NOT NULL,
	`scope_name` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `otel_spans_pk` PRIMARY KEY(`trace_id`, `span_id`)
);
--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `breaker_counters_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `seal_hashes_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `test_suite_sha256` text;--> statement-breakpoint
ALTER TABLE `project_delegation_runs` ADD `seal_status` text DEFAULT 'DRAFT' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `approval_ledger_entry_hash_idx` ON `approval_ledger` (`entry_hash`);--> statement-breakpoint
CREATE INDEX `approval_ledger_thread_idx` ON `approval_ledger` (`thread_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `approval_ledger_gate_idx` ON `approval_ledger` (`gate_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `otel_spans_trace_started_idx` ON `otel_spans` (`trace_id`,`started_at_ms`);--> statement-breakpoint
CREATE INDEX `otel_spans_started_idx` ON `otel_spans` (`started_at_ms`);--> statement-breakpoint
CREATE INDEX `otel_spans_name_idx` ON `otel_spans` (`name`);;--> statement-breakpoint
CREATE TRIGGER `otel_spans_no_update` BEFORE UPDATE ON `otel_spans` BEGIN SELECT RAISE(ABORT, 'otel_spans is append-only'); END;--> statement-breakpoint
CREATE TRIGGER `otel_spans_no_delete` BEFORE DELETE ON `otel_spans` BEGIN SELECT RAISE(ABORT, 'otel_spans is append-only'); END;--> statement-breakpoint
CREATE TRIGGER `approval_ledger_no_update` BEFORE UPDATE ON `approval_ledger` BEGIN SELECT RAISE(ABORT, 'approval_ledger is append-only'); END;--> statement-breakpoint
CREATE TRIGGER `approval_ledger_no_delete` BEFORE DELETE ON `approval_ledger` BEGIN SELECT RAISE(ABORT, 'approval_ledger is append-only'); END;
