// The recordings of BB3+ (SENSe:HISTory:RECording) for their list in the Scope
// view: asked for again and again while it is shown, and what the user does
// with them.

import {
    formatExportProgress,
    getRecordingName,
    sendHistoryCommand,
    type HistoryExport,
    type HistoryHost
} from "instrument/bb3plus/HistoryModel";
import { getRecordingExport } from "instrument/bb3plus/RecordingModel";
import {
    parseRecordingColumns,
    parseRecordings,
    type HistoryRecording
} from "instrument/bb3plus/history-data";
import {
    ArbitraryBlockReader,
    quoteParameter
} from "instrument/bb3plus/files-model";
import type { HistoryDlog } from "instrument/window/waveform/ui/scope-model";
import {
    decodeEditFields,
    type IDlogEdits
} from "instrument/window/waveform/dlog-edits";

const REFRESH_INTERVAL = 2000;

const COMMAND = "SENSe:HISTory:RECording";

const ERROR_TEXTS = {
    [-113]: "This firmware of BB3+ has no recordings",
    [-144]: "The name is too long",
    [-200]: "The recording is not finished",
    [-224]: "BB3+ doesn't have the recording any more"
};

export interface RecordingsHost extends HistoryHost {
    // a command line as it is sent, the bytes of its answer
    sendData(data: Buffer): Promise<{ output: Buffer; errors: number[] }>;
    readonly files: HistoryHost["files"] & {
        readDlogFile(
            filePath: string,
            title: string,
            onProgress: (stage: "read", progress: number) => void
        ): {
            result: Promise<Buffer | undefined>;
            cancel: () => void;
        };
    };
}

// it waits for its trigger or is recorded now
export function isActive({ state }: HistoryRecording) {
    return state == "ARMED" || state == "RUNNING";
}

export function isFinished({ state }: HistoryRecording) {
    return state == "DONE" || state == "INTERRUPTED";
}

// it has samples to show
export function canOpen(recording: HistoryRecording) {
    return (
        recording.size > 0 &&
        (isFinished(recording) || recording.state == "RUNNING")
    );
}

export function canSave(recording: HistoryRecording) {
    return isFinished(recording) && (recording.size > 0 || !!recording.file);
}

export class RecordingsModel {
    // the newest first, undefined until they come
    recordings: HistoryRecording[] | undefined;
    error: string | undefined;
    // the one that is read now for the history of the instrument
    saving: { id: number; progress: string; cancel: () => void } | undefined;

    private listeners = new Set<() => void>();
    private shown = false;
    private wasConnected = false;
    private refreshTimer: any;
    // the last one that was sent: the answers of the ones before are old
    private lastRefresh = 0;

    private host: RecordingsHost;

    constructor(host: RecordingsHost) {
        this.host = host;
    }

    terminate() {
        this.setShown(false);
        this.saving?.cancel();
    }

    onChange(listener: () => void) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    private emit() {
        for (const listener of this.listeners) {
            listener();
        }
    }

    onHostStatusChange() {
        const isConnected = this.host.isPushConnected;
        if (isConnected && !this.wasConnected) {
            this.poll();
        }
        this.wasConnected = isConnected;
        this.emit();
    }

    setShown(shown: boolean) {
        this.shown = shown;
        this.poll();
    }

    private async poll() {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = undefined;
        if (!this.shown) {
            return;
        }
        if (this.host.isPushConnected) {
            try {
                await this.refresh();
            } catch (err) {
                // (shown: this.error)
            }
        }
        if (this.shown && !this.refreshTimer) {
            this.refreshTimer = setTimeout(() => this.poll(), REFRESH_INTERVAL);
        }
    }

    async refresh() {
        const refresh = ++this.lastRefresh;
        let recordings: HistoryRecording[] | undefined;
        let error: Error | undefined;
        try {
            recordings = parseRecordings(await this.command("CATalog?"));
        } catch (err) {
            error = err as Error;
        }
        if (refresh == this.lastRefresh) {
            const { error: oldError, recordings: old } = this;
            this.error = this.host.isPushConnected ? error?.message : undefined;
            this.recordings = recordings ?? old;
            if (
                this.error != oldError ||
                JSON.stringify(this.recordings) != JSON.stringify(old)
            ) {
                this.emit();
            }
        }
        if (!recordings) {
            throw error;
        }
        return recordings;
    }

    private command(command: string) {
        return sendHistoryCommand(
            this.host,
            `${COMMAND}:${command}`,
            ERROR_TEXTS
        );
    }

    // as it is now, with its columns
    async load(id: number) {
        const recording = (await this.refresh()).find(
            recording => recording.id == id
        );
        if (!recording) {
            throw new Error(ERROR_TEXTS[-224]);
        }
        const columns = parseRecordingColumns(
            await this.command(`FIELds? ${id}`)
        );
        return { recording, columns };
    }

    // How it was shown last on BB3+, undefined: it was not changed, or the
    // firmware can't tell.
    async loadView(id: number): Promise<IDlogEdits | undefined> {
        const { output, errors } = await this.host.sendData(
            Buffer.from(`${COMMAND}:VIEW? ${id}\n`)
        );
        const chunks: Uint8Array[] = [];
        let isComplete = false;
        if (errors.length == 0) {
            try {
                new ArbitraryBlockReader(
                    chunk => chunks.push(chunk),
                    () => (isComplete = true)
                ).push(output);
            } catch (err) {
                // (not a block)
            }
        }
        const fields = Buffer.concat(chunks);
        return isComplete && fields.length > 0
            ? decodeEditFields(fields)
            : undefined;
    }

    async rename(id: number, name: string) {
        await this.command(`NAME ${id},${quoteParameter(name)}`);
        await this.refresh();
    }

    // its DLOG file stays
    async delete(id: number) {
        await this.command(`DELete ${id}`);
        await this.refresh();
    }

    // the one that is recorded now, or waits for its trigger (deleted then)
    async stop() {
        await sendHistoryCommand(this.host, "ABORt:DLOG");
        await this.refresh();
    }

    // The recording as a DLOG file, undefined if it was canceled. When its
    // samples were deleted it is the file made along with it.
    async exportDlog(id: number): Promise<HistoryDlog | undefined> {
        if (this.saving) {
            throw new Error("Another recording is saved now");
        }
        this.setSaving({ id, progress: "Exporting", cancel: () => {} });
        try {
            const { recording, columns } = await this.load(id);
            const { from, to, file } = recording;
            const name = getRecordingName(id, recording.name);
            const onProgress = (stage: "export" | "read", progress: number) =>
                this.setSaving({
                    ...this.saving!,
                    progress: formatExportProgress(stage, progress)
                });
            let dlog: HistoryExport;
            if (recording.size > 0) {
                dlog = this.host.files.exportHistory(
                    getRecordingExport(recording, columns),
                    onProgress
                );
            } else {
                const { result, cancel } = this.host.files.readDlogFile(
                    file,
                    `Reading ${name}`,
                    onProgress
                );
                dlog = {
                    result: result.then(
                        data =>
                            data && {
                                data,
                                period: recording.period,
                                isReduced: false
                            }
                    ),
                    cancel
                };
            }
            this.setSaving({ ...this.saving!, cancel: dlog.cancel });
            const result = await dlog.result;
            return (
                result && {
                    ...result,
                    recording: name,
                    start: from,
                    end: to,
                    columns: []
                }
            );
        } finally {
            this.setSaving(undefined);
        }
    }

    private setSaving(saving: RecordingsModel["saving"]) {
        const isChanged = saving?.progress != this.saving?.progress;
        this.saving = saving;
        if (isChanged) {
            this.emit();
        }
    }
}
