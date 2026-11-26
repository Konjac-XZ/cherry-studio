CREATE TABLE IF NOT EXISTS `translate_glossary` (
	`id` text PRIMARY KEY NOT NULL,
	`source_phrase` text NOT NULL,
	`target_phrase` text NOT NULL,
	`target_language` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`target_language`) REFERENCES `translate_language`(`lang_code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `translate_glossary_target_language_idx` ON `translate_glossary` (`target_language`,`created_at`);
--> statement-breakpoint
UPDATE `user_model` SET `group` = NULL
WHERE trim(`group`) = trim(`provider_id`)
AND NOT EXISTS (SELECT 1 FROM `__drizzle_migrations` WHERE `created_at` IN (1789804777917, 1791617038481, 1793695489243));
--> statement-breakpoint
DELETE FROM `__drizzle_migrations`
WHERE `created_at` IN (1791617038481, 1793695489243)
AND `hash` = '9a3c610530fd20c74883ae2703ec1970e49f223c00fb7daad2e6fff4ef4a0656';
