const CRC_TABLE = [
	0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001,
	0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
];

export function fitCrc(bytes: Uint8Array, start = 0, end = bytes.length) {
	let crc = 0;
	for (let i = start; i < end; i++) {
		const byte = bytes[i] as number;
		for (const nibble of [byte & 0xf, (byte >> 4) & 0xf]) {
			const tmp = CRC_TABLE[crc & 0xf] as number;
			crc = ((crc >> 4) & 0x0fff) ^ tmp ^ (CRC_TABLE[nibble] as number);
		}
	}
	return crc;
}

type Definition = {
	globalMessage: number;
	littleEndian: boolean;
	fields: { num: number; size: number }[];
	devSize: number;
};

/**
 * COROS exports every FIT file with serial 0 and `time_created` set to the
 * export time, so activities exported in the same second share one file_id
 * and Garmin rejects the later ones as duplicates. Rewrites `time_created`
 * to the session start time and fixes the file CRC. Returns the input
 * unchanged when the file can't be parsed or has nothing to fix.
 */
export function makeFitFileIdUnique(input: Uint8Array): Uint8Array {
	const bytes = new Uint8Array(input);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	try {
		const headerSize = bytes[0] as number;
		const dataEnd = headerSize + view.getUint32(4, true);
		if (dataEnd + 2 > bytes.length) return input;

		const definitions = new Map<number, Definition>();
		let timeCreated: { offset: number; littleEndian: boolean } | undefined;
		let sessionStart: number | undefined;
		let p = headerSize;

		while (p < dataEnd) {
			const header = bytes[p++] as number;
			if (!(header & 0x80) && header & 0x40) {
				const littleEndian = bytes[p + 1] === 0;
				const globalMessage = view.getUint16(p + 2, littleEndian);
				const count = bytes[p + 4] as number;
				p += 5;
				const fields = [];
				for (let i = 0; i < count; i++, p += 3) {
					fields.push({
						num: bytes[p] as number,
						size: bytes[p + 1] as number,
					});
				}
				let devSize = 0;
				if (header & 0x20) {
					const devCount = bytes[p++] as number;
					for (let i = 0; i < devCount; i++, p += 3) {
						devSize += bytes[p + 1] as number;
					}
				}
				definitions.set(header & 0xf, {
					globalMessage,
					littleEndian,
					fields,
					devSize,
				});
				continue;
			}
			const local = header & 0x80 ? (header >> 5) & 0x3 : header & 0xf;
			const definition = definitions.get(local);
			if (!definition) return input;
			for (const field of definition.fields) {
				if (
					definition.globalMessage === 0 &&
					field.num === 4 &&
					field.size === 4 &&
					!timeCreated
				) {
					timeCreated = { offset: p, littleEndian: definition.littleEndian };
				}
				if (
					definition.globalMessage === 18 &&
					field.num === 2 &&
					field.size === 4 &&
					sessionStart === undefined
				) {
					sessionStart = view.getUint32(p, definition.littleEndian);
				}
				p += field.size;
			}
			p += definition.devSize;
		}

		if (!timeCreated || sessionStart === undefined) return input;
		if (
			view.getUint32(timeCreated.offset, timeCreated.littleEndian) ===
			sessionStart
		) {
			return input;
		}
		view.setUint32(timeCreated.offset, sessionStart, timeCreated.littleEndian);
		view.setUint16(dataEnd, fitCrc(bytes, 0, dataEnd), true);
		return bytes;
	} catch {
		// Malformed file: leave it for the provider to judge.
		return input;
	}
}
