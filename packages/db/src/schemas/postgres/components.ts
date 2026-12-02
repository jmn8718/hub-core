import { doublePrecision, integer, pgTable, text } from "drizzle-orm/pg-core";
import { uuidv7 } from "uuidv7";
import { gears } from "./app";

// A part installed on a gear (chain, tyre, ...). Usage is the gear's
// activities between installedAt and removedAt, computed on read.
// shortcut: one row is one install, so a part moved between bikes splits its
// total across rows; add a separate installs table if swaps become common.
export const components = pgTable("components", {
	id: text("id")
		.primaryKey()
		.$defaultFn(() => uuidv7()),
	gearId: text("gear_id")
		.references(() => gears.id)
		.notNull(),
	name: text("name").notNull(),
	maximumDistance: integer("maximum_distance").notNull().default(0),
	installedAt: doublePrecision("installed_at").notNull(),
	removedAt: doublePrecision("removed_at"),
});
