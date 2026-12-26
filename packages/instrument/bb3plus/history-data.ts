// What BB3+ answers about the field history (SENSe:HISTory commands,
// eez-bb3plus-firmware/src/bb3/scpi/subsystems/hist.cpp, and
// FRAME_HISTORY_DATA of push_protocol.h).

import {
    RECORD_VALUES,
    type HistorySegment,
    type HistoryStats
} from "instrument/window/waveform/ui/history-buffer";
import type { ScopeSample } from "instrument/window/waveform/ui/scope-model";

// SENSe:HISTory:REQuest: the most points
export const MAX_HISTORY_POINTS = 1000000;
// SENSe:HISTory:EVENts?: the most events
export const MAX_HISTORY_EVENTS = 1000;

const HISTORY_SAMPLES = 0;
const DATA_HEADER_SIZE = 10;
const SEGMENT_HEADER_SIZE = 21;

export interface HistoryData {
    // of the request
    id: number;
    // the SCPI error, 0 if none
    error: number;
    segments: HistorySegment[];
}

// payload of FRAME_HISTORY_DATA, undefined if it is not valid
export function parseHistoryData(payload: Buffer): HistoryData | undefined {
    if (payload.length < DATA_HEADER_SIZE) {
        return undefined;
    }
    const segments: HistorySegment[] = [];
    let offset = DATA_HEADER_SIZE;
    for (let i = payload.readUInt32LE(6); i > 0; i--) {
        if (payload.length < offset + SEGMENT_HEADER_SIZE) {
            return undefined;
        }
        const time = payload.readDoubleLE(offset);
        const period = payload.readDoubleLE(offset + 8);
        const count = payload.readUInt32LE(offset + 16);
        const samples = payload[offset + 20] == HISTORY_SAMPLES;
        offset += SEGMENT_HEADER_SIZE;
        const size = count * (samples ? 1 : RECORD_VALUES) * 4;
        if (payload.length < offset + size) {
            return undefined;
        }
        // little endian floats, as the platforms of Studio keep them
        const values = new Float32Array(size / 4);
        new Uint8Array(values.buffer).set(
            payload.subarray(offset, offset + size)
        );
        offset += size;
        segments.push({ time, period, count, samples, values });
    }
    return offset == payload.length
        ? {
              id: payload.readUInt32LE(0),
              error: payload.readInt16LE(4),
              segments
          }
        : undefined;
}

// The values of a SCPI response separated by commas, a quoted string
// ("" is a " in it) without its quotes.
export function parseScpiValues(text: string) {
    const values: string[] = [];
    const pattern = /\s*(?:"((?:[^"]|"")*)"|([^,]*))\s*(,|$)/y;
    text = text.trim();
    while (text) {
        const match = pattern.exec(text);
        if (!match) {
            break;
        }
        values.push(
            match[1] != undefined
                ? match[1].replace(/""/g, '"')
                : match[2].trim()
        );
        if (!match[3]) {
            break;
        }
    }
    return values;
}

// a recorded field, of SENSe:HISTory:CATalog?
export interface HistoryField {
    // the module with its serial number, "bb3" of BB3+ itself
    source: string;
    name: string;
    label: string;
    // per theme, "Dark=#..;Light=#.."
    color: string;
    // 0: none
    channel: number;
    unit: string;
    // of a bit field, else 0
    bits: number;
    // the time it has values of (UTC, seconds)
    first: number;
    last: number;
}

const CATALOG_VALUES = 9;

export function parseHistoryCatalog(text: string): HistoryField[] {
    const values = parseScpiValues(text);
    const fields: HistoryField[] = [];
    for (let i = 0; i + CATALOG_VALUES <= values.length; i += CATALOG_VALUES) {
        const [source, name, label, color, channel, unit, bits, first, last] =
            values.slice(i, i + CATALOG_VALUES);
        fields.push({
            source,
            name,
            label,
            color,
            channel: parseInt(channel),
            unit,
            bits: parseInt(bits),
            first: parseFloat(first),
            last: parseFloat(last)
        });
    }
    return fields;
}

// an event, of SENSe:HISTory:EVENts?
export interface HistoryEvent {
    time: number;
    type: string;
    // "" if it is of no module or field
    source: string;
    // 0: none
    slot: number;
    channel: number;
    field: string;
    value: number;
    text: string;
}

const EVENT_VALUES = 8;

export function parseHistoryEvents(text: string): HistoryEvent[] {
    const values = parseScpiValues(text).slice(1);
    const events: HistoryEvent[] = [];
    for (let i = 0; i + EVENT_VALUES <= values.length; i += EVENT_VALUES) {
        const [time, type, source, slot, channel, field, value, eventText] =
            values.slice(i, i + EVENT_VALUES);
        events.push({
            time: parseFloat(time),
            type,
            source,
            slot: parseInt(slot),
            channel: parseInt(channel),
            field,
            value: parseFloat(value),
            text: eventText
        });
    }
    return events;
}

// SENSe:HISTory:PROTect?
export function parseProtectedRanges(text: string) {
    const values = parseScpiValues(text).slice(1);
    const ranges: { start: number; end: number; text: string }[] = [];
    for (let i = 0; i + 3 <= values.length; i += 3) {
        ranges.push({
            start: parseFloat(values[i]),
            end: parseFloat(values[i + 1]),
            text: values[i + 2]
        });
    }
    return ranges;
}

export type RecordingState =
    // it waits for its trigger
    | "ARMED"
    | "RUNNING"
    | "DONE"
    // by a power cut or a crash: the samples up to it
    | "INTERRUPTED"
    // BB3+ makes it of a part of the history
    | "SAVING";

// a recording, of SENSe:HISTory:RECording:CATalog?
export interface HistoryRecording {
    id: number;
    // can be empty
    name: string;
    // UTC, seconds since 1970, 0: not started
    from: number;
    // of one that runs: the end of the samples there are now
    to: number;
    trigger: number;
    // seconds
    period: number;
    columns: number;
    // bytes; 0 after its samples were deleted, there is only its file then
    size: number;
    state: RecordingState;
    // the DLOG file made along with it, "" if none
    file: string;
}

const RECORDING_VALUES = 10;

export function parseRecordings(text: string): HistoryRecording[] {
    const values = parseScpiValues(text).slice(1);
    const recordings: HistoryRecording[] = [];
    for (
        let i = 0;
        i + RECORDING_VALUES <= values.length;
        i += RECORDING_VALUES
    ) {
        const [id, name, from, to, trigger, period, columns, size, state, file] =
            values.slice(i, i + RECORDING_VALUES);
        recordings.push({
            id: parseInt(id),
            name,
            from: parseFloat(from),
            to: parseFloat(to),
            trigger: parseFloat(trigger),
            period: parseFloat(period),
            columns: parseInt(columns),
            size: parseFloat(size),
            state: state as RecordingState,
            file
        });
    }
    return recordings;
}

// a column of a recording, of SENSe:HISTory:RECording:FIELds?
export interface RecordingColumn {
    source: string;
    name: string;
    // of a bit field from 0, undefined: all of the field
    bit: number | undefined;
    label: string;
    unit: string;
    color: string;
    // 0: none
    channel: number;
    // of a bit field, else 0
    bits: number;
}

const COLUMN_VALUES = 8;

export function parseRecordingColumns(text: string): RecordingColumn[] {
    const values = parseScpiValues(text).slice(1);
    const columns: RecordingColumn[] = [];
    for (let i = 0; i + COLUMN_VALUES <= values.length; i += COLUMN_VALUES) {
        const [source, name, bit, label, unit, color, channel, bits] =
            values.slice(i, i + COLUMN_VALUES);
        columns.push({
            source,
            name,
            bit: parseInt(bit) > 0 ? parseInt(bit) - 1 : undefined,
            label,
            unit,
            color,
            channel: parseInt(channel),
            bits: parseInt(bits)
        });
    }
    return columns;
}

// a time parameter: microseconds, as BB3+ keeps them
export function formatHistoryTime(time: number) {
    return Math.max(0, time).toFixed(6);
}

// as exact as the times of the samples are
export function formatExactHistoryTime(time: number) {
    return Math.max(0, time).toFixed(7);
}

// SENSe:HISTory:SAMPle?: one point or none
export function parseHistorySample(text: string): ScopeSample | undefined {
    const [count, time, length, min, max, avg] =
        parseScpiValues(text).map(parseFloat);
    if (!(count > 0)) {
        return undefined;
    }
    const sample = {
        time: time + length / 2,
        // (a bit field has no average)
        value: isNaN(avg) ? max : avg
    };
    return min == max ? sample : { ...sample, min, max };
}

// the values of SENSe:HISTory:STATistics?, NaN for one that is not there
const NUM_STATISTICS = 21;
const STATISTICS_HEADER_SIZE = 7;

export interface HistoryStatistics extends HistoryStats {
    // of the request
    id: number;
    // the SCPI error, 0 if none
    error: number;
    // the ones that are only of samples (from the RMS on) come later
    isPartial: boolean;
}

// payload of FRAME_HISTORY_STATISTICS, undefined if it is not valid
export function parseHistoryStatistics(
    payload: Buffer
): HistoryStatistics | undefined {
    if (payload.length != STATISTICS_HEADER_SIZE + NUM_STATISTICS * 8) {
        return undefined;
    }
    const [
        mean,
        min,
        max,
        integral,
        time,
        count,
        rms,
        acRms,
        top,
        base,
        amplitude,
        overshoot,
        undershoot,
        frequency,
        period,
        riseTime,
        fallTime,
        positiveWidth,
        negativeWidth,
        positiveDuty,
        negativeDuty
    ] = Array.from({ length: NUM_STATISTICS }, (_, i) =>
        payload.readDoubleLE(STATISTICS_HEADER_SIZE + i * 8)
    );
    return {
        id: payload.readUInt32LE(0),
        error: payload.readInt16LE(4),
        isPartial: payload[6] != 0,
        stats:
            time > 0
                ? {
                      count,
                      mean,
                      integral,
                      rms,
                      acRms,
                      min,
                      max,
                      top,
                      base,
                      amplitude,
                      overshoot,
                      undershoot,
                      period,
                      frequency,
                      riseTime,
                      fallTime,
                      positiveWidth,
                      negativeWidth,
                      positiveDuty,
                      negativeDuty
                  }
                : undefined
    };
}
