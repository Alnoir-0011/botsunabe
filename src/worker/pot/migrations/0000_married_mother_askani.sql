CREATE TABLE `member` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`nickname` text NOT NULL,
	`seat` integer NOT NULL,
	`is_host` integer NOT NULL,
	`guest_token_digest` text,
	CONSTRAINT "member_user_xor_guest" CHECK(("member"."user_id" is null) <> ("member"."guest_token_digest" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_seat_unique` ON `member` (`seat`);--> statement-breakpoint
CREATE UNIQUE INDEX `member_host_unique` ON `member` (`is_host`) WHERE "member"."is_host" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `member_user_id_unique` ON `member` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `member_guest_token_digest_unique` ON `member` (`guest_token_digest`);--> statement-breakpoint
CREATE TABLE `pot` (
	`id` integer PRIMARY KEY NOT NULL,
	`invite_token` text NOT NULL,
	`capacity` integer NOT NULL,
	`rounds` integer NOT NULL,
	`hand_size` integer NOT NULL,
	`drawn_cards` text NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	CONSTRAINT "pot_single_row" CHECK("pot"."id" = 1),
	CONSTRAINT "pot_capacity_range" CHECK("pot"."capacity" between 2 and 4),
	CONSTRAINT "pot_rounds_range" CHECK("pot"."rounds" between 1 and 5),
	CONSTRAINT "pot_hand_size_range" CHECK("pot"."hand_size" between "pot"."rounds" and 7),
	CONSTRAINT "pot_drawn_cards_values" CHECK("pot"."drawn_cards" in ('keep', 'remove')),
	CONSTRAINT "pot_status_values" CHECK("pot"."status" in ('waiting', 'playing', 'finished'))
);
