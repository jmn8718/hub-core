CREATE TABLE "components" (
	"id" text PRIMARY KEY NOT NULL,
	"gear_id" text NOT NULL,
	"name" text NOT NULL,
	"maximum_distance" integer DEFAULT 0 NOT NULL,
	"installed_at" double precision NOT NULL,
	"removed_at" double precision
);
--> statement-breakpoint
ALTER TABLE "components" ADD CONSTRAINT "components_gear_id_gears_id_fk" FOREIGN KEY ("gear_id") REFERENCES "public"."gears"("id") ON DELETE no action ON UPDATE no action;