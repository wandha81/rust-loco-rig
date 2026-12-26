CREATE TABLE `deepagent_run_bindings` (
	`run_id` text PRIMARY KEY,
	`thread_id` text NOT NULL,
	`project_id` integer NOT NULL,
	`principal_user_id` integer NOT NULL,
	`principal_agent_id` integer NOT NULL,
	`cto_agent_id` integer NOT NULL,
	`created_at` integer DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)) NOT NULL,
	CONSTRAINT `fk_deepagent_run_bindings_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_deepagent_run_bindings_principal_user_id_auth_users_id_fk` FOREIGN KEY (`principal_user_id`) REFERENCES `auth_users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_deepagent_run_bindings_principal_agent_id_agents_id_fk` FOREIGN KEY (`principal_agent_id`) REFERENCES `agents`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_deepagent_run_bindings_cto_agent_id_agents_id_fk` FOREIGN KEY (`cto_agent_id`) REFERENCES `agents`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deepagent_run_bindings_thread_unique_idx` ON `deepagent_run_bindings` (`thread_id`);--> statement-breakpoint
CREATE INDEX `deepagent_run_bindings_owner_project_idx` ON `deepagent_run_bindings` (`principal_user_id`,`project_id`,`created_at`);