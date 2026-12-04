/**
 * Zip-bomb guard (safety pass, 2026-12-04).
 *
 * epub2 (via adm-zip) inflates entries in memory with no size cap, so a
 * small hostile upload that expands to gigabytes could run the server out
 * of memory and take the library down. Before parseEpub hands a file to
 * epub2, this reads the zip's central directory (the table of contents at
 * the end of every zip) and refuses the file when the sizes it declares
 * are absurd for a fic.
 *
 * The limits are far above any real EPUB: the longest fics in the library
 * (900+ chapters) unpack to a few tens of MB.
 *
 * Read-only and allocation-free: it only looks at the bytes already in the
 * upload buffer. It doesn't try to be a zip parser beyond what's needed;
 * anything it can't read is refused, because epub2 couldn't open it either.
 */

/** Largest total unpacked size accepted. */
export const MAX_TOTAL_UNCOMPRESSED = 512 * 1024 * 1024;
/** Largest single unpacked file accepted. */
export const MAX_ENTRY_UNCOMPRESSED = 128 * 1024 * 1024;
/** More files than any EPUB has. */
export const MAX_ENTRIES = 20_000;

const EOCD_SIG = 0x06054b50;
const CDH_SIG = 0x02014b50;
const EOCD_MIN = 22;

export class UnsafeZipError extends Error {}

/**
 * Throws UnsafeZipError when the buffer isn't a readable zip, uses ZIP64
 * (no EPUB needs it), or declares unpacked sizes over the limits above.
 */
export function assertSafeZip(buf: Buffer): void {
	if (buf.length < EOCD_MIN) throw new UnsafeZipError('not a zip file');

	// The end-of-central-directory record sits in the last 22 bytes plus an
	// optional comment of up to 65,535 bytes. Scan backwards for it.
	const stop = Math.max(0, buf.length - EOCD_MIN - 0xffff);
	let eocd = -1;
	for (let i = buf.length - EOCD_MIN; i >= stop; i--) {
		if (buf.readUInt32LE(i) === EOCD_SIG) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new UnsafeZipError('not a zip file');

	const entries = buf.readUInt16LE(eocd + 10);
	const cdSize = buf.readUInt32LE(eocd + 12);
	const cdOffset = buf.readUInt32LE(eocd + 16);
	if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
		throw new UnsafeZipError('ZIP64 archives are not supported');
	}
	if (entries > MAX_ENTRIES) throw new UnsafeZipError('too many files in archive');
	if (cdOffset + cdSize > eocd) throw new UnsafeZipError('corrupt zip directory');

	let p = cdOffset;
	let total = 0;
	for (let n = 0; n < entries; n++) {
		if (p + 46 > eocd || buf.readUInt32LE(p) !== CDH_SIG) {
			throw new UnsafeZipError('corrupt zip directory');
		}
		const size = buf.readUInt32LE(p + 24);
		if (size === 0xffffffff) throw new UnsafeZipError('ZIP64 archives are not supported');
		if (size > MAX_ENTRY_UNCOMPRESSED)
			throw new UnsafeZipError('a file in the archive is too large');
		total += size;
		if (total > MAX_TOTAL_UNCOMPRESSED) throw new UnsafeZipError('archive unpacks too large');
		const nameLen = buf.readUInt16LE(p + 28);
		const extraLen = buf.readUInt16LE(p + 30);
		const commentLen = buf.readUInt16LE(p + 32);
		p += 46 + nameLen + extraLen + commentLen;
	}
}
