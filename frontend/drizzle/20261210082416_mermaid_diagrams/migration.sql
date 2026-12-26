CREATE TABLE `mermaid_diagrams` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`title` text NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`source` text NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mermaid_diagrams_updated_idx` ON `mermaid_diagrams` (`updated_at`);