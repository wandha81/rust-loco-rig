ALTER TABLE `agent_async_tasks` ADD `checkpoint_json` text;--> statement-breakpoint
ALTER TABLE `agent_async_tasks` ADD `checkpoint_seq` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD `continuation_id` text;--> statement-breakpoint
ALTER TABLE `deepagent_continuations` ADD `idempotency_key` text;--> statement-breakpoint
ALTER TABLE `deepagent_continuations` ADD `lease_token` text;--> statement-breakpoint
ALTER TABLE `deepagent_continuations` ADD `claim_expires_at` integer;--> statement-breakpoint
ALTER TABLE `deepagent_continuations` ADD `max_retries` integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `deepagent_continuations` ADD `delivered_at` integer;--> statement-breakpoint
ALTER TABLE `deepagent_continuations` ADD `dispatched_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `chat_messages_continuation_id_idx` ON `chat_messages` (`continuation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `deepagent_continuations_idempotency_idx` ON `deepagent_continuations` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `deepagent_continuations_lease_idx` ON `deepagent_continuations` (`status`,`claim_expires_at`);