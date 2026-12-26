ALTER TABLE `approval_channel_events` ADD `response_status` integer;--> statement-breakpoint
ALTER TABLE `approval_channel_events` ADD `response_headers_json` text;--> statement-breakpoint
ALTER TABLE `approval_channel_events` ADD `response_body` text;