DROP TABLE "sync_sessions" CASCADE;--> statement-breakpoint
DROP TABLE "sync_state" CASCADE;--> statement-breakpoint
ALTER TABLE "activities" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "activities_connection" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "activity_gears" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "activity_laps" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "gears" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "gears_connection" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "provider_activities" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "provider_gears" DROP COLUMN "server_updated_at";--> statement-breakpoint
ALTER TABLE "inbody" DROP COLUMN "server_updated_at";