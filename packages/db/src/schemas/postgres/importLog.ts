import { sql } from "drizzle-orm";
import { index, pgTable, text } from "drizzle-orm/pg-core";
import { uuidv7 } from "uuidv7";

// One row per decision a sync or upload made about a provider activity.
export const importLog = pgTable(
	"import_log",
	{
		id: text("id")
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		createdAt: text("created_at")
			.notNull()
			.default(sql`CURRENT_TIMESTAMP::text`),
		provider: text("provider").notNull(),
		providerActivityId: text("provider_activity_id").notNull(),
		activityId: text("activity_id"),
		outcome: text("outcome").notNull(),
		message: text("message").notNull().default(""),
	},
	(table) => [index("import_log_provider_idx").on(table.provider)],
);
