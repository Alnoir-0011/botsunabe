CREATE TABLE `hand` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`source_card_id` text,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`reason` text NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hand_member_source_card_unique` ON `hand` (`member_id`,`source_card_id`);