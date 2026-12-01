import { sql } from "drizzle-orm";
import { primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { uuidv7 } from "uuidv7";

export const appUsers = sqliteTable("app_users", {
	id: text("id")
		.primaryKey()
		.$defaultFn(() => uuidv7()),
	email: text("email"),
	displayName: text("display_name"),
	createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
	updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const authIdentities = sqliteTable(
	"auth_identities",
	{
		provider: text("provider").notNull(),
		providerUserId: text("provider_user_id").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => appUsers.id),
		email: text("email"),
		displayName: text("display_name"),
		createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
		updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
	},
	(table) => [
		primaryKey({
			columns: [table.provider, table.providerUserId],
		}),
	],
);
