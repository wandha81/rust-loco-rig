CREATE TABLE `ai_call_spans` (
	`span_id` text PRIMARY KEY,
	`trace_id` text NOT NULL,
	`parent_span_id` text,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'ok' NOT NULL,
	`attrs_json` text,
	`call_id` text,
	`workflow` text,
	`run_id` text,
	`agent_task_id` text,
	`delegation_run_id` text,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_call_spans_trace_started_idx` ON `ai_call_spans` (`trace_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `ai_call_spans_created_idx` ON `ai_call_spans` (`created_at`);--> statement-breakpoint
CREATE INDEX `ai_call_spans_call_idx` ON `ai_call_spans` (`call_id`);