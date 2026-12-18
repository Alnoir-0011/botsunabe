CREATE TABLE `draw_slot` (
	`assignment_id` text NOT NULL,
	`position` integer NOT NULL,
	`hand_id` text NOT NULL,
	PRIMARY KEY(`assignment_id`, `position`),
	FOREIGN KEY (`assignment_id`) REFERENCES `assignment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hand_id`) REFERENCES `hand`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "draw_slot_position_not_negative" CHECK("draw_slot"."position" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `draw_slot_assignment_hand_unique` ON `draw_slot` (`assignment_id`,`hand_id`);--> statement-breakpoint
ALTER TABLE `assignment` ADD `drawn_by_server` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `member` ADD `offline_since` integer;