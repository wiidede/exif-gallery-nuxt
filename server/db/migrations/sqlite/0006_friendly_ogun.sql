CREATE TABLE `albums` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`subhead` text,
	`description` text,
	`location_name` text,
	`parent_id` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`cover_photo_id` text,
	`duration_days` integer,
	`distance_km` real,
	`is_public` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT CURRENT_TIMESTAMP,
	`updated_at` integer DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE UNIQUE INDEX `albums_slug_unique` ON `albums` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_albums_parent_id` ON `albums` (`parent_id`);--> statement-breakpoint
CREATE INDEX `idx_albums_public_order` ON `albums` (`is_public`,`sort_order`);--> statement-breakpoint
CREATE TABLE `album_photos` (
	`album_id` text NOT NULL,
	`photo_id` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`album_id`, `photo_id`),
	FOREIGN KEY (`album_id`) REFERENCES `albums`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`photo_id`) REFERENCES `photos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_album_photos_album_order` ON `album_photos` (`album_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_album_photos_photo_id` ON `album_photos` (`photo_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO albums (id, slug, title, sort_order, is_public)
VALUES ('album-g318', 'g318', '川藏线 G318', 10, 1),
       ('album-taiwan', 'taiwan', '台湾环岛', 20, 1),
       ('album-taihu', 'taihu', '太湖骑行', 30, 1);
--> statement-breakpoint
INSERT OR IGNORE INTO album_photos (album_id, photo_id, sort_order)
SELECT a.id, pt.photo_id,
       ROW_NUMBER() OVER (PARTITION BY a.id ORDER BY COALESCE(p.taken_at, p.created_at), p.id) - 1
FROM albums a
JOIN tags t ON t.name = a.slug
JOIN photo_tags pt ON pt.tag_id = t.id
JOIN photos p ON p.id = pt.photo_id
WHERE a.slug IN ('g318', 'taiwan', 'taihu') AND p.hidden = 0;
