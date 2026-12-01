import { describe, expect, it } from "vitest";
import { fitCrc, makeFitFileIdUnique } from "./fitFileId.js";

// Minimal FIT file: file_id (time_created = export time) + session (start_time).
function buildFit(timeCreated: number, sessionStart: number) {
	const records: number[] = [];
	const u32 = (n: number) => [
		n & 0xff,
		(n >> 8) & 0xff,
		(n >> 16) & 0xff,
		(n >>> 24) & 0xff,
	];
	// definition local 0: file_id, fields serial(3,u32z) time_created(4,u32)
	records.push(0x40, 0, 0, 0, 0, 2, 3, 4, 0x8c, 4, 4, 0x86);
	records.push(0x00, ...u32(0), ...u32(timeCreated));
	// definition local 1: session, field start_time(2,u32)
	records.push(0x41, 0, 0, 18, 0, 1, 2, 4, 0x86);
	records.push(0x01, ...u32(sessionStart));
	const header = [
		14,
		0x20,
		0x08,
		0x08,
		...u32(records.length),
		0x2e,
		0x46,
		0x49,
		0x54,
		0,
		0,
	];
	const bytes = new Uint8Array([...header, ...records, 0, 0]);
	const crc = fitCrc(bytes, 0, bytes.length - 2);
	bytes[bytes.length - 2] = crc & 0xff;
	bytes[bytes.length - 1] = crc >> 8;
	return bytes;
}

describe("makeFitFileIdUnique", () => {
	it("gives same-second exports different file_ids with a valid CRC", () => {
		const a = makeFitFileIdUnique(buildFit(1164961945, 1164527067));
		const b = makeFitFileIdUnique(buildFit(1164961945, 1164959094));
		const timeCreated = (f: Uint8Array) =>
			new DataView(f.buffer).getUint32(31, true);
		expect(timeCreated(a)).toBe(1164527067);
		expect(timeCreated(b)).toBe(1164959094);
		for (const f of [a, b]) {
			expect(fitCrc(f)).toBe(0); // CRC over data + stored CRC is 0 when valid
		}
	});

	it("leaves already-correct and unparseable files untouched", () => {
		const fixed = buildFit(100, 100);
		expect(makeFitFileIdUnique(fixed)).toBe(fixed);
		const junk = new Uint8Array([1, 2, 3]);
		expect(makeFitFileIdUnique(junk)).toBe(junk);
	});
});
