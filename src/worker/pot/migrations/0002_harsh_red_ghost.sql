CREATE TABLE `assignment` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`drawer_id` text NOT NULL,
	`drawee_id` text NOT NULL,
	`drawn_hand_id` text,
	FOREIGN KEY (`round_id`) REFERENCES `round`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`drawer_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`drawee_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`drawn_hand_id`) REFERENCES `hand`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "assignment_not_self" CHECK("assignment"."drawer_id" <> "assignment"."drawee_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assignment_round_drawer_unique` ON `assignment` (`round_id`,`drawer_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `assignment_round_drawee_unique` ON `assignment` (`round_id`,`drawee_id`);--> statement-breakpoint
CREATE TABLE `round` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`seasoning` text,
	`status` text DEFAULT 'drawing' NOT NULL,
	CONSTRAINT "round_number_positive" CHECK("round"."number" >= 1),
	CONSTRAINT "round_seasoning_values" CHECK("round"."seasoning" in ('plain', 'junkApp', 'soloDev', 'kids', 'miniGame', 'tool')),
	CONSTRAINT "round_status_values" CHECK("round"."status" in ('drawing', 'simmering', 'revealed', 'burnt'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `round_number_unique` ON `round` (`number`);--> statement-breakpoint
ALTER TABLE `pot` ADD `delete_at` integer DEFAULT 0 NOT NULL;