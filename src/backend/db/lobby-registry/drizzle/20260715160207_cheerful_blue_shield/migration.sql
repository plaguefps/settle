CREATE TABLE `registry_room` (
	`room_id` text PRIMARY KEY,
	`name` text NOT NULL,
	`host_name` text NOT NULL,
	`player_count` integer NOT NULL,
	`max_players` integer NOT NULL,
	`settings` text NOT NULL,
	`updated_at` integer NOT NULL
);
