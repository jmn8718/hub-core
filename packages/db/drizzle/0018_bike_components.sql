CREATE TABLE `components` (
	`id` text PRIMARY KEY NOT NULL,
	`gear_id` text NOT NULL,
	`name` text NOT NULL,
	`maximum_distance` integer DEFAULT 0 NOT NULL,
	`installed_at` real NOT NULL,
	`removed_at` real,
	FOREIGN KEY (`gear_id`) REFERENCES `gears`(`id`) ON UPDATE no action ON DELETE no action
);
