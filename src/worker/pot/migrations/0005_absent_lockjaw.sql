CREATE TABLE `dish` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`title` text NOT NULL,
	`tagline` text NOT NULL,
	`concept` text NOT NULL,
	`card_usages` text NOT NULL,
	`core_features` text NOT NULL,
	`yami_point` text NOT NULL,
	`prompt_version` text NOT NULL,
	`model` text NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `round`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dish_round_unique` ON `dish` (`round_id`);--> statement-breakpoint
ALTER TABLE `round` ADD `simmer_attempts` integer DEFAULT 0 NOT NULL;