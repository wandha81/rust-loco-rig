ALTER TABLE `agent_async_tasks` ADD `parent_task_id` text REFERENCES agent_async_tasks(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `agent_async_tasks` ADD `run_id` text;--> statement-breakpoint
ALTER TABLE `agent_async_tasks` ADD `thread_id` text;--> statement-breakpoint
ALTER TABLE `agent_async_tasks` ADD `payload_json` text;--> statement-breakpoint
ALTER TABLE `agent_async_tasks` ADD `result_json` text;--> statement-breakpoint
ALTER TABLE `deepagent_run_bindings` ADD `agent_id` integer REFERENCES agents(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `deepagent_run_bindings` ADD `parent_run_id` text;--> statement-breakpoint
ALTER TABLE `deepagent_run_bindings` ADD `async_task_id` text;--> statement-breakpoint
CREATE INDEX `agent_async_tasks_run_idx` ON `agent_async_tasks` (`run_id`);--> statement-breakpoint
CREATE INDEX `agent_async_tasks_parent_idx` ON `agent_async_tasks` (`parent_task_id`,`status`);