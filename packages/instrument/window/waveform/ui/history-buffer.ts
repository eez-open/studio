// The part of the BB3+ field history a trace has loaded
// (FRAME_HISTORY_DATA): segments one after another, of the samples
// themselves or of records (the minimum, the maximum and the average of
// longer times). It is made again for each part loaded.

import {
    SampleBuffer,
    type BitPoints,
    type SampleStats,
    type StatsOptions
} from "instrument/window/waveform/ui/sample-buffer";
import type {
    ScopeBuffer,
    ScopeSample
} from "instrument/window/waveform/ui/scope-model";

// The values of a record: the minimum, the maximum (of a bit field the AND
// and the OR), the average (of a bit field NaN), the seconds with readings.
export const RECORD_VALUES = 4;

export interface HistorySegment {
    // the start of the first point (UTC, seconds), the seconds of a point
    time: number;
    period: number;
    count: number;
    // the points are samples (a value each), else records (RECORD_VALUES
    // values each)
    samples: boolean;
    values: Float32Array;
}

// Two segments follow each other if the time between them is at most this
// part of a point; samples are joined if none of them moves by more.
const MAX_TIME_ERROR = 0.5;

// a segment, or segments of samples joined into one
interface Part {
    time: number;
    end: number;
    period: number;
    count: number;
    samples: SampleBuffer | undefined;
    // of the records
    values: Float32Array;
}

export function getSegmentEnd(segment: HistorySegment) {
    return segment.time + segment.count * segment.period;
}

// the segments without the points that start at or after the time
export function cutSegments(segments: HistorySegment[], time: number) {
    const result: HistorySegment[] = [];
    for (const segment of segments) {
        const count = Math.min(
            segment.count,
            Math.ceil((time - segment.time) / segment.period - 1e-3)
        );
        if (count <= 0) {
            continue;
        }
        result.push(
            count == segment.count
                ? segment
                : {
                      ...segment,
                      count,
                      values: segment.values.subarray(
                          0,
                          segment.samples ? count : count * RECORD_VALUES
                      )
                  }
        );
    }
    return result;
}

// The runs of segments of samples that are one: without a gap, all of them
// at one period.
function joinSegments(segments: HistorySegment[]) {
    const runs: HistorySegment[][] = [];
    let counts: number[] = [];
    let total = 0;
    for (const segment of segments) {
        const run = runs[runs.length - 1];
        const first = run?.[0];
        let joined = false;
        if (first && first.samples && segment.samples) {
            const period = (segment.time - first.time) / total;
            const maxError = MAX_TIME_ERROR * first.period;
            joined =
                Math.abs(segment.time - getSegmentEnd(run[run.length - 1])) <=
                    maxError &&
                Math.abs(segment.period - period) * segment.count <=
                    maxError &&
                run.every(
                    (other, i) =>
                        Math.abs(
                            other.time - (first.time + counts[i] * period)
                        ) <= maxError
                );
        }
        if (joined) {
            run.push(segment);
        } else {
            runs.push([segment]);
            counts = [];
            total = 0;
        }
        counts.push(total);
        total += segment.count;
    }
    return runs;
}

function createPart(run: HistorySegment[], bitField: boolean): Part {
    const first = run[0];
    if (!first.samples) {
        return {
            time: first.time,
            end: getSegmentEnd(first),
            period: first.period,
            count: first.count,
            samples: undefined,
            values: first.values
        };
    }
    const count = run.reduce((sum, segment) => sum + segment.count, 0);
    let period = first.period;
    let values = first.values;
    if (run.length > 1) {
        const last = run[run.length - 1];
        period = (last.time - first.time) / (count - last.count);
        values = new Float32Array(count);
        let offset = 0;
        for (const segment of run) {
            values.set(segment.values, offset);
            offset += segment.count;
        }
    }
    const samples = new SampleBuffer();
    // a sample is at the middle of its time
    samples.load(values, period, first.time + period / 2, bitField);
    return {
        time: first.time,
        end: first.time + count * period,
        period,
        count,
        samples,
        values: new Float32Array(0)
    };
}

let lastRevision = 0;

export class HistoryBuffer implements ScopeBuffer {
    readonly segments: HistorySegment[];
    readonly revision = ++lastRevision;
    readonly size: number;
    readonly period: number;
    private readonly bitField: boolean;
    private readonly parts: Part[];

    constructor(segments: HistorySegment[] = [], bitField = false) {
        this.segments = segments.filter(
            segment => segment.count > 0 && segment.period > 0
        );
        this.bitField = bitField;
        this.parts = joinSegments(this.segments).map(run =>
            createPart(run, bitField)
        );
        this.size = this.parts.reduce((sum, part) => sum + part.count, 0);
        this.period = this.parts.length
            ? Math.min(...this.parts.map(part => part.period))
            : 0;
    }

    getOldestTime() {
        return this.parts.length ? this.parts[0].time : 0;
    }

    getNewestTime() {
        return this.parts.length ? this.parts[this.parts.length - 1].end : 0;
    }

    private getParts(tFrom: number, tTo: number) {
        return this.parts.filter(
            part => part.end > tFrom && part.time <= tTo
        );
    }

    // the first and the last record of the part in the time range
    private getRecords(part: Part, tFrom: number, tTo: number) {
        return {
            first: Math.max(
                0,
                Math.floor((tFrom - part.time) / part.period + 1e-6)
            ),
            last: Math.min(
                part.count - 1,
                Math.floor((tTo - part.time) / part.period)
            )
        };
    }

    // The longest and the shortest period in the time range and if all of it
    // are samples, undefined if there is nothing.
    getResolution(tFrom: number, tTo: number) {
        const parts = this.getParts(tFrom, tTo);
        return parts.length
            ? {
                  period: Math.max(...parts.map(part => part.period)),
                  shortest: Math.min(...parts.map(part => part.period)),
                  samples: parts.every(part => part.samples)
              }
            : undefined;
    }

    isSummary(tFrom: number, tTo: number) {
        return this.getParts(tFrom, tTo).some(part => !part.samples);
    }

    // The samples of the time range if all of it are samples, at most two
    // per pixel, with a NaN sample in each gap; undefined otherwise.
    private getLinePoints(tFrom: number, tTo: number, pixels: number) {
        const parts = this.getParts(tFrom, tTo);
        let count = 0;
        for (const part of parts) {
            if (!part.samples) {
                return undefined;
            }
            count +=
                (Math.min(tTo, part.end) - Math.max(tFrom, part.time)) /
                part.period;
        }
        if (count > pixels * 2) {
            return undefined;
        }
        const times: number[] = [];
        const values: number[] = [];
        parts.forEach((part, i) => {
            if (i > 0) {
                times.push(parts[i - 1].end);
                values.push(NaN);
            }
            const points = part.samples!.getWindowPoints(tFrom, tTo, Infinity);
            for (let j = 0; j < points.times.length; j++) {
                times.push(points.times[j]);
                values.push(points.values[j]);
            }
        });
        return { times, values };
    }

    // onColumn for each pixel column (or longer point) in the time range,
    // the time of its start; NaN: nothing from that time on. The columns of
    // the records start at fixed records, so they don't change as the window
    // moves.
    private forEachColumn(
        tFrom: number,
        tTo: number,
        pixels: number,
        onColumn: (time: number, min: number, max: number) => void
    ) {
        const parts = this.getParts(tFrom, tTo);
        parts.forEach((part, partIndex) => {
            if (part.samples) {
                this.forEachSampleColumn(part, tFrom, tTo, pixels, onColumn);
            } else {
                this.forEachRecordColumn(part, tFrom, tTo, pixels, onColumn);
            }
            const next = parts[partIndex + 1];
            if (
                !next ||
                next.time - part.end >
                    MAX_TIME_ERROR * Math.min(part.period, next.period)
            ) {
                onColumn(part.end, NaN, NaN);
            }
        });
    }

    private forEachSampleColumn(
        part: Part,
        tFrom: number,
        tTo: number,
        pixels: number,
        onColumn: (time: number, min: number, max: number) => void
    ) {
        const samples = part.samples!;
        const half = part.period / 2;
        if (this.bitField) {
            const points = samples.getWindowBits(tFrom, tTo, pixels);
            points.times.forEach((time, i) =>
                points.envelope
                    ? onColumn(time, points.ands[i], points.ors[i])
                    : onColumn(time - half, points.values[i], points.values[i])
            );
            return;
        }
        const { times, values, envelope } = samples.getWindowPoints(
            tFrom,
            tTo,
            pixels
        );
        for (let i = 0; i < times.length; i++) {
            if (!envelope) {
                onColumn(times[i] - half, values[i], values[i]);
            } else if (values[i] != values[i]) {
                onColumn(times[i], NaN, NaN);
            } else {
                onColumn(times[i], values[i], values[i + 1]);
                i++;
            }
        }
    }

    private forEachRecordColumn(
        part: Part,
        tFrom: number,
        tTo: number,
        pixels: number,
        onColumn: (time: number, min: number, max: number) => void
    ) {
        const { first, last } = this.getRecords(part, tFrom, tTo);
        // records per column, without the rounding errors of the window
        const step = Math.max(
            1,
            +((tTo - tFrom) / part.period / Math.max(1, pixels)).toPrecision(9)
        );
        for (let column = Math.floor(first / step); ; column++) {
            const begin = Math.max(first, Math.ceil(column * step));
            if (begin > last) {
                break;
            }
            const end = Math.min(last + 1, Math.ceil((column + 1) * step));
            const range = this.getRecordsRange(part, begin, end);
            onColumn(
                part.time +
                    (step == 1 ? begin : column * step) * part.period,
                range.min,
                range.max
            );
        }
    }

    // the minimum and the maximum of the records from begin to end - 1 (of a
    // bit field the AND and the OR), NaN if they have none
    private getRecordsRange(part: Part, begin: number, end: number) {
        const values = part.values;
        let min = NaN;
        let max = NaN;
        for (let i = begin; i < end; i++) {
            const recordMin = values[i * RECORD_VALUES];
            const recordMax = values[i * RECORD_VALUES + 1];
            if (recordMin != recordMin) {
                continue;
            }
            if (min != min) {
                min = recordMin;
                max = recordMax;
            } else if (this.bitField) {
                min = min & recordMin;
                max = max | recordMax;
            } else {
                min = Math.min(min, recordMin);
                max = Math.max(max, recordMax);
            }
        }
        return { min, max };
    }

    getWindowPoints(tFrom: number, tTo: number, pixels: number) {
        const line = this.getLinePoints(tFrom, tTo, pixels);
        if (line) {
            return { ...line, envelope: false };
        }
        const times: number[] = [];
        const values: number[] = [];
        this.forEachColumn(tFrom, tTo, pixels, (time, min, max) => {
            if (min != min) {
                times.push(time);
                values.push(NaN);
            } else {
                times.push(time, time);
                values.push(min, max);
            }
        });
        return { times, values, envelope: true };
    }

    getWindowBits(tFrom: number, tTo: number, pixels: number): BitPoints {
        const line = this.getLinePoints(tFrom, tTo, pixels);
        if (line) {
            return { ...line, ands: [], ors: [], envelope: false };
        }
        const times: number[] = [];
        const ands: number[] = [];
        const ors: number[] = [];
        this.forEachColumn(tFrom, tTo, pixels, (time, and, or) => {
            times.push(time);
            ands.push(and);
            ors.push(or);
        });
        return { times, values: [], ands, ors, envelope: true };
    }

    getSampleAt(time: number, steps: boolean): ScopeSample | undefined {
        const part = this.parts.find(
            part => time >= part.time && time < part.end
        );
        if (!part) {
            return undefined;
        }
        if (part.samples) {
            // the first half of the first sample is before its middle
            return part.samples.getSampleAt(
                Math.max(time, part.samples.getOldestTime()),
                steps
            );
        }
        const record = Math.min(
            part.count - 1,
            Math.floor((time - part.time) / part.period)
        );
        const offset = record * RECORD_VALUES;
        const min = part.values[offset];
        const max = part.values[offset + 1];
        return {
            time: part.time + (record + 0.5) * part.period,
            value: this.bitField ? max : part.values[offset + 2],
            min,
            max
        };
    }

    getRange(tFrom: number, tTo: number) {
        let min = Infinity;
        let max = -Infinity;
        for (const part of this.getParts(tFrom, tTo)) {
            let range;
            if (part.samples) {
                range = part.samples.getRange(tFrom, tTo);
            } else {
                const { first, last } = this.getRecords(part, tFrom, tTo);
                range = this.getRecordsRange(part, first, last + 1);
            }
            if (range && range.min == range.min) {
                min = Math.min(min, range.min);
                max = Math.max(max, range.max);
            }
        }
        return min <= max ? { min, max } : undefined;
    }

    // The minimum, the maximum and the mean are right on records too. The
    // RMS needs samples, the levels and the edges samples without a gap: NaN
    // if there are none.
    getStats(
        tFrom: number,
        tTo: number,
        options: StatsOptions = {}
    ): SampleStats | undefined {
        const parts = this.getParts(tFrom, tTo);
        if (parts.length == 1 && parts[0].samples) {
            return parts[0].samples.getStats(tFrom, tTo, options);
        }
        let count = 0;
        let time = 0;
        let sum = 0;
        let sumOfSquares = 0;
        for (const part of parts) {
            if (part.samples) {
                const stats = part.samples.getStats(tFrom, tTo);
                if (stats) {
                    const partTime = stats.count * part.period;
                    count += stats.count;
                    time += partTime;
                    sum += stats.mean * partTime;
                    sumOfSquares += stats.rms * stats.rms * partTime;
                }
                continue;
            }
            const { first, last } = this.getRecords(part, tFrom, tTo);
            for (let i = first; i <= last; i++) {
                const average = part.values[i * RECORD_VALUES + 2];
                const validTime = part.values[i * RECORD_VALUES + 3];
                if (average == average && validTime > 0) {
                    count++;
                    time += validTime;
                    sum += average * validTime;
                }
            }
            sumOfSquares = NaN;
        }
        const range = this.getRange(tFrom, tTo);
        if (!range || !(time > 0)) {
            return undefined;
        }
        const mean = sum / time;
        const meanOfSquares = sumOfSquares / time;
        return {
            count,
            mean,
            integral: sum,
            rms: Math.sqrt(meanOfSquares),
            acRms: Math.sqrt(Math.max(0, meanOfSquares - mean * mean)),
            min: range.min,
            max: range.max,
            top: NaN,
            base: NaN,
            amplitude: NaN,
            overshoot: NaN,
            undershoot: NaN,
            period: NaN,
            frequency: NaN,
            riseTime: NaN,
            fallTime: NaN,
            positiveWidth: NaN,
            negativeWidth: NaN,
            positiveDuty: NaN,
            negativeDuty: NaN
        };
    }

    // of the last samples without a gap, none if there are records in the
    // time range
    getNewestSamples(tFrom: number, tTo: number, maxCount: number) {
        const parts = this.getParts(tFrom, tTo);
        if (parts.some(part => !part.samples)) {
            return undefined;
        }
        return parts[parts.length - 1]?.samples?.getNewestSamples(
            tFrom,
            tTo,
            maxCount
        );
    }

    // NaN where there are no samples
    getValuesAt(start: number, step: number, count: number, steps: boolean) {
        const values = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            const sample = this.getSampleAt(start + i * step, steps);
            values[i] = sample && sample.min == undefined ? sample.value : NaN;
        }
        return values;
    }
}
