ALTER TABLE `activities` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `activities_connection` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `activity_gears` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `activity_laps` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `gears` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `gears_connection` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `provider_activities` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `provider_gears` ADD `server_updated_at` text;--> statement-breakpoint
ALTER TABLE `inbody` ADD `server_updated_at` text;