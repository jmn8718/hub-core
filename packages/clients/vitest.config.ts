import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		fileParallelism: false,
		maxConcurrency: 1,
		// Tests migrate a fresh SQLite file; on a slow disk that passes 5s.
		testTimeout: 30_000,
	},
});
