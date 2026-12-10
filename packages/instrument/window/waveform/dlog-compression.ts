import zlib from "zlib";

// Standard uncompressed DLOG magic ("EEZ-DLOG") and database-compressed DLOG
// envelope magic ("EEZ-DLGZ" followed by zlib deflate payload).
const DLOG_MAGIC_STR = "EEZ-DLOG";
const DLOG_COMPRESSED_MAGIC_STR = "EEZ-DLGZ";
const DLOG_MAGIC = Buffer.from(DLOG_MAGIC_STR, "ascii");
const DLOG_COMPRESSED_MAGIC = Buffer.from(DLOG_COMPRESSED_MAGIC_STR, "ascii");

// Level 3 offers ~80% reduction on float/raw DLOG waveforms while staying ~2x
// faster than default level 6 during interactive saves and DB migration.
const DLOG_COMPRESSION_LEVEL = 3;

function hasMagic(data: any, magicBuf: Buffer, magicStr: string): boolean {
    if (!data) {
        return false;
    }
    if (typeof data === "string") {
        return data.length >= magicStr.length && data.startsWith(magicStr);
    }
    if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
        if (data.length < magicBuf.length) {
            return false;
        }
        for (let i = 0; i < magicBuf.length; i++) {
            if (data[i] !== magicBuf[i]) {
                return false;
            }
        }
        return true;
    }
    return false;
}

function toBuffer(data: Buffer | Uint8Array | string): Buffer {
    if (Buffer.isBuffer(data)) {
        return data;
    }
    if (data instanceof Uint8Array) {
        return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    }
    return Buffer.from(data, "binary");
}

export function isUncompressedDlog(data: any): boolean {
    return hasMagic(data, DLOG_MAGIC, DLOG_MAGIC_STR);
}

export function isCompressedDlog(data: any): boolean {
    return hasMagic(data, DLOG_COMPRESSED_MAGIC, DLOG_COMPRESSED_MAGIC_STR);
}

/**
 * Compresses uncompressed DLOG payloads ("EEZ-DLOG...") into an "EEZ-DLGZ" +
 * deflate Buffer for SQLite storage. Non-DLOG payloads and already-compressed
 * DLOG payloads are returned untouched.
 */
export function compressDlogData(data: any): any {
    if (!isUncompressedDlog(data)) {
        return data;
    }
    const buf = toBuffer(data);
    if (buf.length < 16) {
        return data;
    }
    try {
        const compressed = zlib.deflateSync(buf, {
            level: DLOG_COMPRESSION_LEVEL
        });
        if (compressed.length + DLOG_COMPRESSED_MAGIC.length < buf.length) {
            return Buffer.concat([DLOG_COMPRESSED_MAGIC, compressed]);
        }
    } catch (err) {
        console.error("Failed to compress DLOG data:", err);
    }
    return buf;
}

/**
 * Decompresses an "EEZ-DLGZ" database payload back into standard uncompressed
 * "EEZ-DLOG" bytes. Uncompressed DLOG and non-DLOG payloads are returned
 * untouched.
 */
export function decompressDlogData(data: any): any {
    if (!isCompressedDlog(data)) {
        return data;
    }
    try {
        const buf = toBuffer(data);
        return zlib.inflateSync(buf.subarray(DLOG_COMPRESSED_MAGIC.length));
    } catch (err) {
        console.error("Failed to decompress DLOG data:", err);
        return data;
    }
}

/**
 * Compresses existing uncompressed DLOG rows in the given SQLite table
 * row-by-row (keeping peak memory to a single DLOG blob).
 */
export function compressExistingDlogRows(db: any, tableName: string) {
    const ids = db
        .prepare(
            `SELECT id FROM "${tableName}" WHERE (message LIKE '%eez-dlog%' OR message LIKE '%.dlog%' OR type = 'instrument/chart' OR type = 'instrument/plotter') AND data IS NOT NULL`
        )
        .all() as { id: number }[];

    const selectStmt = db.prepare(
        `SELECT data FROM "${tableName}" WHERE id = ?`
    );
    const updateStmt = db.prepare(
        `UPDATE "${tableName}" SET data = ? WHERE id = ?`
    );

    for (const { id } of ids) {
        const row = selectStmt.get(id) as { data: any } | undefined;
        if (!row || !isUncompressedDlog(row.data)) {
            continue;
        }
        const compressed = compressDlogData(row.data);
        if (compressed !== row.data && isCompressedDlog(compressed)) {
            updateStmt.run(compressed, id);
        }
    }
}
