ALTER TABLE "activities" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "activities_connection" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "activity_gears" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "activity_laps" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "gears" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "gears_connection" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "provider_activities" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "provider_gears" ADD COLUMN "server_updated_at" text;--> statement-breakpoint
ALTER TABLE "inbody" ADD COLUMN "server_updated_at" text;