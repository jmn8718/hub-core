import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { uuidv7 } from "uuidv7";

// One row per decision a sync or upload made about a provider activity.
export const importLog = sqliteTable(
	"import_log",
	{
		id: text("id")
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		createdAt: text("created_at")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
		provider: text("provider").notNull(),
		providerActivityId: text("provider_activity_id").notNull(),
		activityId: text("activity_id"),
		outcome: text("outcome").notNull(),
		message: text("message").notNull().default(""),
	},
	(table) => [index("import_log_provider_idx").on(table.provider)],
);
