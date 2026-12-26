// The measurements of a field of the history of BB3+ and its value at a time,
// made by BB3+ (SENSe:HISTory:REQuest:STATistics, SENSe:HISTory:SAMPle?): they
// are the numbers its own page shows, also where Studio has loaded less than
// all the samples.

import type {
    HistoryValueReader,
    HistoryStats
} from "instrument/window/waveform/ui/history-buffer";
import type { SampleStats } from "instrument/window/waveform/ui/sample-buffer";
import type { ScopeSample } from "instrument/window/waveform/ui/scope-model";
import {
    formatExactHistoryTime,
    parseHistorySample,
    type HistoryStatistics
} from "instrument/bb3plus/history-data";

// the values at a time that are kept
const MAX_SAMPLES = 16;
// A value of the last seconds can still change: a rule records the time
// before its condition too (MAX_RULE_BEFORE of rule.h).
const FINAL_AFTER = 60;
// nothing is asked for before this long after an error (ms)
const RETRY_DELAY = 5000;

export interface HistoryReaderHost {
    readonly isPushConnected: boolean;
    sendCommand(
        command: string
    ): Promise<{ output: string; errors: number[] }>;
}

// the field that is read
export interface HistoryReaderField {
    // the commands up to the field: the value at a time, the measurements with
    // the number of their answer
    getSampleCommand(): string;
    getStatisticsCommand(id: number): string;
    // of the history
    getNewestTime(): number;
    // the time range measured moves by itself
    isFollowing(): boolean;
    // the value asked for is there
    onSample(): void;
}

interface Sample {
    // undefined: there is nothing
    value: ScopeSample | undefined;
    final: boolean;
    // it is shown until it is read again
    stale: boolean;
}

interface StatsRequest {
    id: number;
    // of getStats
    key: string;
    startTime: number;
    // of the time range measured before, or that moves by itself
    isRepeated: boolean;
    // the measurements that don't need the samples are there
    isAnswered: boolean;
}

// The numbers of the requests, of all the readers: each reader gets all the
// answers and takes its own.
let nextRequestId = 1;

export class HistoryReader implements HistoryValueReader {
    statsRevision = 0;

    private readonly host: HistoryReaderHost;
    private readonly field: HistoryReaderField;

    // by their time, the ones used last at the end
    private samples = new Map<number, Sample>();
    private readingSample = false;

    private stats: HistoryStats | undefined;
    // of getStats, undefined if not all of the stats are there
    private statsKey: string | undefined;
    // the one that is not finished
    private request: StatsRequest | undefined;
    // the time range of the last one
    private requestedFrom = NaN;
    private requestedTo = NaN;
    // the next one
    private wanted:
        | { key: string; tFrom: number; tTo: number; needsSamples: boolean }
        | undefined;
    // the same time range is not asked for again before it
    private pauseEnd = 0;
    private pauseTimer: ReturnType<typeof setTimeout> | undefined;

    private retryTime = 0;

    constructor(host: HistoryReaderHost, field: HistoryReaderField) {
        this.host = host;
        this.field = field;
    }

    private get canRead() {
        return (
            this.host.isPushConnected && performance.now() >= this.retryTime
        );
    }

    // connected again
    onConnected() {
        this.retryTime = 0;
        // (the answer was lost with the connection)
        this.request = undefined;
        this.wanted = undefined;
        this.statsRevision++;
    }

    // there are newer values
    onNewValues() {
        for (const sample of this.samples.values()) {
            sample.stale = !sample.final;
        }
    }

    // something was deleted
    clear() {
        this.samples = new Map();
        this.abortRequest();
        this.stats = undefined;
        this.statsKey = undefined;
    }

    private onError() {
        this.retryTime = performance.now() + RETRY_DELAY;
        setTimeout(() => this.statsRevision++, RETRY_DELAY);
    }

    getSampleAt(time: number) {
        const sample = this.samples.get(time);
        if (sample) {
            this.samples.delete(time);
            this.samples.set(time, sample);
        }
        if (sample && !sample.stale) {
            return sample.value;
        }
        if (!this.canRead) {
            return sample ? sample.value : "failed";
        }
        // the next one when this one is there and drawn
        if (!this.readingSample) {
            this.readSample(time);
        }
        return sample ? sample.value : "loading";
    }

    private async readSample(time: number) {
        this.readingSample = true;
        const samples = this.samples;
        const final = time < this.field.getNewestTime() - FINAL_AFTER;
        const { output, errors } = await this.host.sendCommand(
            `${this.field.getSampleCommand()},${formatExactHistoryTime(time)}`
        );
        this.readingSample = false;
        if (errors.length > 0) {
            this.onError();
        } else {
            samples.delete(time);
            samples.set(time, {
                value: parseHistorySample(output),
                final,
                stale: false
            });
            if (samples.size > MAX_SAMPLES) {
                samples.delete(samples.keys().next().value!);
            }
        }
        this.field.onSample();
    }

    getStats(
        tFrom: number,
        tTo: number,
        needsSamples: boolean,
        revision: number
    ) {
        const key = `${tFrom},${tTo},${needsSamples},${revision}`;
        if (key == this.statsKey || key == this.request?.key) {
            this.wanted = undefined;
            return this.stats;
        }
        if (!this.canRead) {
            return undefined;
        }
        this.wanted = { key, tFrom, tTo, needsSamples };
        this.requestStats();
        return this.stats;
    }

    // One request at a time.
    private requestStats() {
        const { wanted, request } = this;
        if (!wanted) {
            return;
        }
        const now = performance.now();
        // the values change by themselves: they are newer, or the time shown
        // moves
        const isRepeated =
            (wanted.tFrom == this.requestedFrom &&
                wanted.tTo == this.requestedTo) ||
            this.field.isFollowing();
        if (request) {
            // The first answer comes soon. Then only a change by the user ends
            // the request, otherwise none would ever be finished.
            if (!request.isAnswered || isRepeated) {
                return;
            }
            this.abortRequest();
        } else if (isRepeated && now < this.pauseEnd) {
            clearTimeout(this.pauseTimer);
            this.pauseTimer = setTimeout(
                () => this.requestStats(),
                this.pauseEnd - now
            );
            return;
        }
        const { key, tFrom, tTo, needsSamples } = wanted;
        const id = nextRequestId++;
        this.wanted = undefined;
        this.request = {
            id,
            key,
            startTime: now,
            isRepeated,
            isAnswered: false
        };
        this.requestedFrom = tFrom;
        this.requestedTo = tTo;
        this.pauseEnd = 0;
        this.host
            .sendCommand(
                `${this.field.getStatisticsCommand(id)},${formatExactHistoryTime(tFrom)},${formatExactHistoryTime(tTo)},${needsSamples ? "ON" : "OFF"}`
            )
            .then(({ errors }) => {
                if (errors.length > 0) {
                    this.onStatistics({
                        id,
                        error: errors[0],
                        isPartial: false,
                        stats: undefined
                    });
                }
            });
    }

    // no more answers come
    abortRequest() {
        this.wanted = undefined;
        if (this.request) {
            this.host.sendCommand(
                `SENSe:HISTory:REQuest:STATistics:ABORt ${this.request.id}`
            );
            this.request = undefined;
        }
    }

    // FRAME_HISTORY_STATISTICS
    onStatistics({ id, error, isPartial, stats }: HistoryStatistics) {
        const { request } = this;
        if (id != request?.id) {
            return;
        }
        this.statsKey = undefined;
        if (error) {
            this.request = undefined;
            this.wanted = undefined;
            this.stats = undefined;
            this.onError();
        } else if (isPartial) {
            request.isAnswered = true;
            this.stats = {
                stats: request.isRepeated
                    ? fillStats(stats, this.stats?.stats)
                    : stats
            };
        } else {
            this.request = undefined;
            this.stats = { stats };
            this.statsKey = request.key;
            // BB3+ has as much time for the rest
            const now = performance.now();
            this.pauseEnd = now + (now - request.startTime);
        }
        this.statsRevision++;
        this.requestStats();
    }
}

// The measurements that are not there yet are the ones before, until they come:
// they don't blink.
function fillStats(
    stats: SampleStats | undefined,
    before: SampleStats | undefined
) {
    if (!stats || !before) {
        return stats;
    }
    const filled = { ...stats };
    for (const kind of Object.keys(filled) as (keyof SampleStats)[]) {
        if (isNaN(filled[kind])) {
            filled[kind] = before[kind];
        }
    }
    return filled;
}
