import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Each test migrates a fresh SQLite file; on a slow disk the migration
		// tests take ~10s, past vitest's 5s default.
		testTimeout: 30_000,
	},
});
