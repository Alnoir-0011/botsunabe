CREATE TABLE `seasoning_vote` (
	`round_id` text NOT NULL,
	`member_id` text NOT NULL,
	`seasoning` text NOT NULL,
	PRIMARY KEY(`round_id`, `member_id`),
	FOREIGN KEY (`round_id`) REFERENCES `round`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "seasoning_vote_values" CHECK("seasoning_vote"."seasoning" in ('plain', 'junkApp', 'soloDev', 'kids', 'miniGame', 'tool'))
);
