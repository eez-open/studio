import type { IStore } from "eez-studio-shared/store";
import { MIME_EEZ_DLOG, MIME_EEZ_LIST } from "instrument/connection/file-type";
import {
    convertWaveformToDlog,
    convertMultiWaveformToDlog,
    convertPlotterToDlog
} from "instrument/window/waveform/convert-to-dlog";
import {
    isUncompressedDlog,
    isCompressedDlog,
    compressDlogData,
    decompressDlogData
} from "instrument/window/waveform/dlog-compression";

export interface IMigrateChartsProgress {
    phase: "scanning" | "migrating" | "done" | "cancelled" | "error";
    tableName?: string;
    processed: number;
    total: number;
    convertedToDlog: number;
    compressedDlog: number;
    alreadyUpToDate: number;
    skipped: number;
    errors: number;
    bytesBefore: number;
    bytesAfter: number;
    errorMessage?: string;
}

export interface IMigrateChartsOptions {
    tables?: string[];
    onProgress?: (progress: IMigrateChartsProgress) => void;
    isCancelled?: () => boolean;
    yieldToEventLoop?: boolean;
}

type ChartCandidateKind = "multi" | "plotter" | "waveform" | "dlog";

interface ChartCandidate {
    tableName: string;
    id: number | string;
    date: number;
    type: string;
    message: string;
    messageObj: any;
    kind: ChartCandidateKind;
}

const DEFAULT_TABLES = ["activityLog", "notebook/items"];

const CANDIDATE_TYPES_SQL = `'instrument/chart', 'instrument/plotter', 'instrument/file-download', 'instrument/file-upload', 'instrument/file-attachment', 'instrument/received'`;

function getFileMime(msg: any): string | undefined {
    const ft = msg?.fileType;
    if (!ft) {
        return undefined;
    }
    return typeof ft === "string" ? ft : ft.mime;
}

function classifyCandidate(
    type: string,
    message: string
): { kind: ChartCandidateKind; messageObj: any } | undefined {
    let messageObj: any = {};
    if (message && message.startsWith("{")) {
        try {
            messageObj = JSON.parse(message);
        } catch {
            if (type !== "instrument/chart" && type !== "instrument/plotter") {
                return undefined;
            }
        }
    } else if (message && message.startsWith("[") && type === "instrument/chart") {
        try {
            messageObj = JSON.parse(message);
        } catch {
            return undefined;
        }
    } else if (type !== "instrument/chart" && type !== "instrument/plotter") {
        return undefined;
    }

    if (type === "instrument/chart") {
        return { kind: "multi", messageObj };
    }

    if (type === "instrument/plotter") {
        return { kind: "plotter", messageObj };
    }

    const mime = getFileMime(messageObj);
    if (mime === MIME_EEZ_LIST) {
        return undefined;
    }

    if (
        mime === MIME_EEZ_DLOG ||
        (typeof messageObj?.sourceFilePath === "string" &&
            messageObj.sourceFilePath.toLowerCase().endsWith(".dlog"))
    ) {
        return { kind: "dlog", messageObj };
    }

    if (
        messageObj?.waveformDefinition ||
        mime === "application/eez-raw" ||
        mime === "application/eez-binary-list" ||
        mime === "text/csv"
    ) {
        return { kind: "waveform", messageObj };
    }

    return undefined;
}

function rawByteLength(data: any): number {
    if (!data) {
        return 0;
    }
    if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
        return data.byteLength;
    }
    if (typeof data === "string") {
        return Buffer.byteLength(data, "binary");
    }
    return 0;
}

function tableExists(db: any, tableName: string): boolean {
    const row = db
        .prepare(
            `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`
        )
        .get(tableName);
    return !!row;
}

function createSqliteStoreAdapter(db: any, tableName: string): IStore {
    const stmt = db.prepare(
        `SELECT id, date, oid, sid, type, message, data FROM "${tableName}" WHERE id = ?`
    );
    return {
        storeName: tableName,
        findById(id: string) {
            const row = stmt.get(id) as any;
            if (!row) {
                return undefined;
            }
            return {
                id: String(row.id),
                date: row.date ? new Date(Number(row.date)) : new Date(0),
                oid: row.oid != null ? String(row.oid) : "0",
                sid: row.sid != null ? String(row.sid) : null,
                type: row.type,
                message: row.message,
                data: decompressDlogData(row.data)
            };
        }
    } as unknown as IStore;
}

function buildDlogMessage(
    msgObj: any,
    dlogLength: number,
    cleanWaveformFields: boolean
): string {
    const next = Array.isArray(msgObj)
        ? { waveformLinks: msgObj }
        : Object.assign({}, msgObj);
    next.state = "success";
    next.fileType = { ext: "dlog", mime: MIME_EEZ_DLOG };
    next.dataLength = dlogLength;
    delete next.viewOptions;
    delete next.rulers;
    delete next.measurements;
    if (cleanWaveformFields) {
        delete next.waveformDefinition;
        delete next.horizontalScale;
        delete next.verticalScale;
    }
    return JSON.stringify(next);
}

const KIND_ORDER: Record<ChartCandidateKind, number> = {
    multi: 0,
    plotter: 1,
    waveform: 2,
    dlog: 3
};

/**
 * Migrates all legacy chart rows (Waveform, MultiWaveform, Plotter) into DLOG
 * v2 format and compresses all DLOG blobs ("EEZ-DLGZ") across activityLog and
 * notebook/items. Safe to re-run (idempotent) and supports cancellation.
 */
export async function migrateChartsInDatabase(
    db: any,
    options?: IMigrateChartsOptions
): Promise<IMigrateChartsProgress> {
    const tables = options?.tables ?? DEFAULT_TABLES;
    const onProgress = options?.onProgress;
    const isCancelled = options?.isCancelled ?? (() => false);
    const shouldYield = options?.yieldToEventLoop !== false;

    const progress: IMigrateChartsProgress = {
        phase: "scanning",
        processed: 0,
        total: 0,
        convertedToDlog: 0,
        compressedDlog: 0,
        alreadyUpToDate: 0,
        skipped: 0,
        errors: 0,
        bytesBefore: 0,
        bytesAfter: 0
    };

    const emit = () => {
        if (onProgress) {
            onProgress({ ...progress });
        }
    };

    emit();

    const candidates: ChartCandidate[] = [];

    try {
        for (const tableName of tables) {
            if (!tableExists(db, tableName)) {
                continue;
            }
            const rows = db
                .prepare(
                    `SELECT id, date, type, message FROM "${tableName}" WHERE type IN (${CANDIDATE_TYPES_SQL})`
                )
                .all() as {
                id: number | string;
                date: number;
                type: string;
                message: string;
            }[];

            const tableCandidates: ChartCandidate[] = [];
            for (const row of rows) {
                const classified = classifyCandidate(row.type, row.message);
                if (classified) {
                    tableCandidates.push({
                        tableName,
                        id: row.id,
                        date: row.date,
                        type: row.type,
                        message: row.message,
                        messageObj: classified.messageObj,
                        kind: classified.kind
                    });
                }
            }

            // Convert MultiWaveform rows before their linked single waveforms
            // so linked raw waveform definitions can be read directly.
            tableCandidates.sort(
                (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
            );
            candidates.push(...tableCandidates);
        }

        progress.total = candidates.length;
        progress.phase = "migrating";
        emit();

        const stmtCache = new Map<
            string,
            {
                selectData: any;
                updateData: any;
                updateMsgAndData: any;
                storeAdapter: IStore;
            }
        >();

        const getTableStmts = (tableName: string) => {
            let entry = stmtCache.get(tableName);
            if (!entry) {
                entry = {
                    selectData: db.prepare(
                        `SELECT data FROM "${tableName}" WHERE id = ?`
                    ),
                    updateData: db.prepare(
                        `UPDATE "${tableName}" SET data = ? WHERE id = ?`
                    ),
                    updateMsgAndData: db.prepare(
                        `UPDATE "${tableName}" SET message = ?, data = ? WHERE id = ?`
                    ),
                    storeAdapter: createSqliteStoreAdapter(db, tableName)
                };
                stmtCache.set(tableName, entry);
            }
            return entry;
        };

        let lastYield = Date.now();

        for (const cand of candidates) {
            if (isCancelled()) {
                progress.phase = "cancelled";
                emit();
                return progress;
            }

            progress.tableName = cand.tableName;
            const stmts = getTableStmts(cand.tableName);

            try {
                const row = stmts.selectData.get(cand.id) as
                    | { data: any }
                    | undefined;
                const rawData = row?.data;
                const rawLen = rawByteLength(rawData);
                const date = cand.date ? new Date(Number(cand.date)) : undefined;

                if (cand.kind === "dlog") {
                    if (!rawData || rawLen === 0) {
                        progress.skipped++;
                    } else if (isCompressedDlog(rawData)) {
                        progress.alreadyUpToDate++;
                        progress.bytesBefore += rawLen;
                        progress.bytesAfter += rawLen;
                    } else if (isUncompressedDlog(rawData)) {
                        const compressed = compressDlogData(rawData);
                        if (
                            compressed !== rawData &&
                            isCompressedDlog(compressed)
                        ) {
                            stmts.updateData.run(compressed, cand.id);
                            progress.compressedDlog++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += compressed.length;
                        } else {
                            progress.alreadyUpToDate++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += rawLen;
                        }
                    } else {
                        progress.skipped++;
                    }
                } else if (cand.kind === "waveform") {
                    if (!rawData || rawLen === 0) {
                        progress.skipped++;
                    } else if (isCompressedDlog(rawData)) {
                        const decompressed = decompressDlogData(rawData);
                        const newMsg = buildDlogMessage(
                            cand.messageObj,
                            rawByteLength(decompressed),
                            true
                        );
                        if (newMsg !== cand.message) {
                            stmts.updateMsgAndData.run(
                                newMsg,
                                rawData,
                                cand.id
                            );
                            progress.convertedToDlog++;
                        } else {
                            progress.alreadyUpToDate++;
                        }
                        progress.bytesBefore += rawLen;
                        progress.bytesAfter += rawLen;
                    } else if (isUncompressedDlog(rawData)) {
                        const storedData = compressDlogData(rawData);
                        const newMsg = buildDlogMessage(
                            cand.messageObj,
                            rawLen,
                            true
                        );
                        stmts.updateMsgAndData.run(newMsg, storedData, cand.id);
                        progress.compressedDlog++;
                        progress.bytesBefore += rawLen;
                        progress.bytesAfter += rawByteLength(storedData);
                    } else {
                        const dlogBuf = convertWaveformToDlog(
                            cand.messageObj,
                            rawData,
                            date
                        );
                        if (!dlogBuf) {
                            progress.skipped++;
                        } else {
                            const storedData = compressDlogData(dlogBuf);
                            const newMsg = buildDlogMessage(
                                cand.messageObj,
                                dlogBuf.length,
                                true
                            );
                            stmts.updateMsgAndData.run(
                                newMsg,
                                storedData,
                                cand.id
                            );
                            progress.convertedToDlog++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += rawByteLength(storedData);
                        }
                    }
                } else if (cand.kind === "plotter") {
                    if (!rawData || rawLen === 0) {
                        progress.skipped++;
                    } else if (isCompressedDlog(rawData)) {
                        progress.alreadyUpToDate++;
                        progress.bytesBefore += rawLen;
                        progress.bytesAfter += rawLen;
                    } else if (isUncompressedDlog(rawData)) {
                        const storedData = compressDlogData(rawData);
                        if (
                            storedData !== rawData &&
                            isCompressedDlog(storedData)
                        ) {
                            stmts.updateData.run(storedData, cand.id);
                            progress.compressedDlog++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += storedData.length;
                        } else {
                            progress.alreadyUpToDate++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += rawLen;
                        }
                    } else {
                        const dlogBuf = convertPlotterToDlog(
                            cand.messageObj,
                            rawData,
                            date
                        );
                        if (!dlogBuf) {
                            progress.skipped++;
                        } else {
                            const storedData = compressDlogData(dlogBuf);
                            const newMsg = buildDlogMessage(
                                cand.messageObj,
                                dlogBuf.length,
                                false
                            );
                            stmts.updateMsgAndData.run(
                                newMsg,
                                storedData,
                                cand.id
                            );
                            progress.convertedToDlog++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += rawByteLength(storedData);
                        }
                    }
                } else if (cand.kind === "multi") {
                    if (rawData && isCompressedDlog(rawData)) {
                        progress.alreadyUpToDate++;
                        progress.bytesBefore += rawLen;
                        progress.bytesAfter += rawLen;
                    } else if (rawData && isUncompressedDlog(rawData)) {
                        const storedData = compressDlogData(rawData);
                        if (
                            storedData !== rawData &&
                            isCompressedDlog(storedData)
                        ) {
                            stmts.updateData.run(storedData, cand.id);
                            progress.compressedDlog++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += storedData.length;
                        } else {
                            progress.alreadyUpToDate++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += rawLen;
                        }
                    } else {
                        const dlogBuf = convertMultiWaveformToDlog(
                            stmts.storeAdapter,
                            cand.messageObj,
                            date
                        );
                        if (!dlogBuf) {
                            progress.skipped++;
                        } else {
                            const storedData = compressDlogData(dlogBuf);
                            const newMsg = buildDlogMessage(
                                cand.messageObj,
                                dlogBuf.length,
                                false
                            );
                            stmts.updateMsgAndData.run(
                                newMsg,
                                storedData,
                                cand.id
                            );
                            progress.convertedToDlog++;
                            progress.bytesBefore += rawLen;
                            progress.bytesAfter += rawByteLength(storedData);
                        }
                    }
                }
            } catch (err) {
                console.error(
                    `Failed to migrate chart ${cand.tableName}#${cand.id}:`,
                    err
                );
                progress.errors++;
            }

            progress.processed++;

            const now = Date.now();
            if (shouldYield && now - lastYield >= 25) {
                emit();
                await new Promise(resolve => setTimeout(resolve, 0));
                lastYield = Date.now();
            }
        }

        progress.phase = "done";
        emit();
        return progress;
    } catch (err: any) {
        progress.phase = "error";
        progress.errorMessage = err?.message || String(err);
        emit();
        return progress;
    }
}
