CREATE TABLE `dish_record` (
	`id` text PRIMARY KEY NOT NULL,
	`pot_record_id` text NOT NULL,
	`round_number` integer NOT NULL,
	`title` text NOT NULL,
	`tagline` text NOT NULL,
	`concept` text NOT NULL,
	`core_features` text NOT NULL,
	`yami_point` text NOT NULL,
	FOREIGN KEY (`pot_record_id`) REFERENCES `pot_record`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dish_record_pot_record_id_round_number_unique` ON `dish_record` (`pot_record_id`,`round_number`);--> statement-breakpoint
CREATE TABLE `member_record` (
	`id` text PRIMARY KEY NOT NULL,
	`pot_record_id` text NOT NULL,
	`user_id` text NOT NULL,
	FOREIGN KEY (`pot_record_id`) REFERENCES `pot_record`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_record_pot_record_id_user_id_unique` ON `member_record` (`pot_record_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `member_record_user_id_idx` ON `member_record` (`user_id`);--> statement-breakpoint
CREATE TABLE `pot_record` (
	`id` text PRIMARY KEY NOT NULL,
	`closed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `used_card_record` (
	`dish_record_id` text NOT NULL,
	`member_record_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`reason` text NOT NULL,
	PRIMARY KEY(`dish_record_id`, `member_record_id`),
	FOREIGN KEY (`dish_record_id`) REFERENCES `dish_record`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_record_id`) REFERENCES `member_record`(`id`) ON UPDATE no action ON DELETE cascade
);
