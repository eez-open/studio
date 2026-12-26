// A recording of the field history of BB3+ (SENSe:HISTory:RECording) in the
// Scope view: as the history, but only its time and its fields, the times are
// relative to its trigger.

import type { IDlogEdits } from "instrument/window/waveform/dlog-edits";
import type { DlogViewColumn } from "instrument/window/waveform/ui/dlog-view";
import type {
    HistoryDlog,
    ScopeFullTimeWindow,
    ScopeRecording
} from "instrument/window/waveform/ui/scope-model";
import {
    HistoryModel,
    RECORDING_EVENT_TYPES,
    getFieldKey,
    getRecordingName,
    type HistoryHost,
    type HistorySettings
} from "instrument/bb3plus/HistoryModel";
import {
    parseRecordings,
    type HistoryEvent,
    type HistoryRecording,
    type RecordingColumn
} from "instrument/bb3plus/history-data";
import type { HistoryExportRequest } from "instrument/bb3plus/files";

// the shortest time window (seconds), of a recording that has just started
const MIN_LENGTH = 1e-3;

// the file with all of the recording
export function getRecordingExport(
    { id, from, to }: HistoryRecording,
    columns: RecordingColumn[]
): HistoryExportRequest {
    return {
        recordingId: id,
        from,
        to,
        fields: [],
        // a float, or the bits
        rowSize: columns.reduce(
            (size, { bit, bits }) =>
                size + (bit != undefined ? 1 / 8 : bits > 0 ? bits / 8 : 4),
            1
        )
    };
}

export class RecordingModel extends HistoryModel {
    private info: HistoryRecording;
    private readonly columns: RecordingColumn[];

    constructor(
        host: HistoryHost,
        // of the history: how it is shown, not what
        settings: HistorySettings,
        info: HistoryRecording,
        columns: RecordingColumn[],
        // as it was shown last on BB3+
        view?: IDlogEdits
    ) {
        super(host, {
            traces: [],
            alignAxes: settings.alignAxes,
            unitLanes: settings.unitLanes,
            readoutSize: settings.readoutSize,
            showOptions: settings.showOptions,
            channelColors: settings.channelColors,
            hiddenEventTypes: settings.hiddenEventTypes
        });
        this.info = info;
        this.columns = columns;
        this.ref = info.trigger || info.from;
        // all of it
        this.scopeViewSpan = undefined;
        for (const { source, name, bit } of columns) {
            const key = getFieldKey(source, name);
            const trace =
                this.traces.find(trace => trace.key == key) ??
                this.createTrace({ source, name });
            if (bit != undefined) {
                trace.recordedPins = (trace.recordedPins ?? 0) | (1 << bit);
            }
        }
        this.setInfo(info);
        if (view) {
            this.setDlogView(view, this.getDlogColumns());
        }
    }

    // of its DLOG file
    private getDlogColumns(): DlogViewColumn[] {
        return this.columns.flatMap(({ source, name, bit, bits }) => {
            const key = getFieldKey(source, name);
            const trace = this.traces.find(trace => trace.key == key)!;
            return bits == 0
                ? [{ trace }]
                : bit != undefined
                  ? [{ trace, bit }]
                  : Array.from({ length: bits }, (_, bit) => ({ trace, bit }));
        });
    }

    protected getStep() {
        return this.info.period;
    }

    get id() {
        return this.info.id;
    }

    get recording(): ScopeRecording {
        return {
            name: getRecordingName(this.info.id, this.info.name),
            isRunning: this.info.state == "RUNNING"
        };
    }

    // its first sample (UTC, seconds since 1970)
    get startTime() {
        return this.info.from;
    }

    private setInfo(info: HistoryRecording) {
        this.info = info;
        // (a bit field has more columns)
        this.setCatalog(
            this.traces.map(trace => {
                const column = this.columns.find(
                    ({ source, name }) => getFieldKey(source, name) == trace.key
                )!;
                return { ...column, first: info.from, last: info.to };
            })
        );
    }

    protected async loadCatalog() {
        const { output, errors } = await this.host.sendCommand(
            "SENSe:HISTory:RECording:CATalog?"
        );
        if (errors.length > 0) {
            this.setCommandError(errors);
            return false;
        }
        const info = parseRecordings(output).find(({ id }) => id == this.id);
        if (!info) {
            this.setError("The recording is deleted");
            return false;
        }
        if (info.size == 0) {
            this.setError("The samples are deleted, there is only the DLOG file");
            return false;
        }
        this.setError(undefined);
        this.setInfo(info);
        return true;
    }

    // it is not deleted by the limits of the history anyway
    protected async loadProtectedRanges() {}

    protected getRequestCommand(id: number) {
        return `SENSe:HISTory:RECording:REQuest ${id},${this.id}`;
    }

    protected getSampleCommand() {
        return `SENSe:HISTory:RECording:SAMPle? ${this.id},`;
    }

    protected getStatisticsCommand(id: number) {
        return `SENSe:HISTory:RECording:REQuest:STATistics ${id},${this.id},`;
    }

    getFullTimeWindow(): ScopeFullTimeWindow {
        const start = this.oldest;
        return {
            start,
            end: Math.max(this.newest, start + MIN_LENGTH),
            ref: this.ref,
            oldest: start
        };
    }

    get isFollowing() {
        return this.recording.isRunning && super.isFollowing;
    }

    // only the ones in its time
    protected async getEvents(
        from: number,
        to: number,
        count: number,
        offset: number
    ): Promise<HistoryEvent[] | undefined> {
        const inTime = (time: number) =>
            Math.max(this.oldest, Math.min(time, this.newest));
        from = inTime(from);
        to = inTime(to);
        return from != to ? super.getEvents(from, to, count, offset) : [];
    }

    // (its start and its end are the ends of the plot)
    protected isEventShown(event: HistoryEvent) {
        return (
            super.isEventShown(event) &&
            !(
                RECORDING_EVENT_TYPES.includes(event.type) &&
                event.value == this.id
            )
        );
    }

    // all of it
    async exportDlog(): Promise<HistoryDlog | undefined> {
        const { from, to } = this.info;
        const dlog = await this.runExport(
            getRecordingExport(this.info, this.columns)
        );
        return (
            dlog && {
                ...dlog,
                recording: this.recording.name,
                start: from,
                end: to,
                columns: this.getDlogColumns()
            }
        );
    }
}
