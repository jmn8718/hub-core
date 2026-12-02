CREATE TABLE "import_log" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" text DEFAULT CURRENT_TIMESTAMP::text NOT NULL,
	"provider" text NOT NULL,
	"provider_activity_id" text NOT NULL,
	"activity_id" text,
	"outcome" text NOT NULL,
	"message" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gears" ADD COLUMN "auto_assign_type" text;--> statement-breakpoint
ALTER TABLE "gears" ADD COLUMN "auto_assign_device" text;--> statement-breakpoint
CREATE INDEX "import_log_provider_idx" ON "import_log" USING btree ("provider");