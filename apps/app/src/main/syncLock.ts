// Two provider imports running at once would both insert the same new
// activities. Only one may run at a time.
let activeSync: string | null = null;

export async function runExclusiveSync<T>(
	name: string,
	task: () => Promise<T>,
): Promise<T> {
	if (activeSync) {
		throw new Error(`${activeSync} is already running; wait for it to finish`);
	}
	activeSync = name;
	try {
		return await task();
	} finally {
		activeSync = null;
	}
}
