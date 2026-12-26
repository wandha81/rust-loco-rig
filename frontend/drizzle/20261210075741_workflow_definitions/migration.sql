CREATE TABLE `workflow_definitions` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`slug` text UNIQUE,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`category` text DEFAULT 'Custom' NOT NULL,
	`graph_json` text DEFAULT '{"nodes":[],"edges":[]}' NOT NULL,
	`is_template` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `workflow_definitions_category_idx` ON `workflow_definitions` (`category`,`name`);