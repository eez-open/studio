// Samples of a scope trace: the newest ones of a sampled module field
// (incoming instrument sample frames) and their times.
//
// Time of a sample: time(n) = t0 + n * period, n is the number of the sample
// from the start of the generation (gaps included). t0 is estimated from the
// time the chunks arrive: a sample can't arrive before it was taken, so each
// chunk gives an upper bound of t0 (arrival - n of its last sample * period),
// t0 is the lowest one. So the network jitter doesn't move the samples, and
// the traces of a module (their chunks come in the same frames) line up. t0
// may move up by CLOCK_CREEP per second, the clock of the module can be
// slower than the clock of the PC.
//
// With the times of the samples (FRAME_SAMPLES_TIME: where the stream was at
// a sync pulse and the device time of the pulse) a sample is placed by them
// instead: the middle of sample n (n + 0.5) on the line from the time before
// it to the time after it (the newest samples on the line of the last two
// times), plus the offset of the device time on the time axis (SampleClock, one
// for all the traces of a connection). So the traces of all the slots line
// up, each module samples on its own clock, also one that wanders.
//
// The minimum and the maximum of each block of BLOCK_SIZES samples are kept
// as the samples come, so the envelope of a long window (many samples per
// pixel column) is made from the blocks, not from all the samples. Of a bit
// field also the bits that are 1 in all the samples of a block and in any of
// them: a pin is low, high or changing in a pixel column (getWindowBits).

// the most samples a buffer keeps (32 MB of floats)
export const MAX_BUFFER_SAMPLES = 8 * 1024 * 1024;

// t0 may move up this much per second (200 ppm)
export const CLOCK_CREEP = 2e-4;

// The times of the samples, one at each sync pulse: a line from each time to
// the next one (before the first and after the last time the line of the
// first or the last two, with one time the period). A time less than
// TIMES_MIN_SPAN after the one before is not used. A line with its seconds
// per sample more than TIMES_PERIOD_TOLERANCE off the period starts the times
// again from its second time (a wrong time). Kept as long as the samples they
// place, at most MAX_TIMES; of the next generations (they can come before
// their first chunk) at most MAX_NEXT_TIMES.
const MAX_TIMES = 100000;
const MAX_NEXT_TIMES = 16;
const TIMES_MIN_SPAN = 0.05;
const TIMES_PERIOD_TOLERANCE = 0.01;

// of a sample number from a time: a time at a sample is that sample, also with
// a rounding error
const NUMBER_TOLERANCE = 1e-6;

// samples per block of the block levels, a pixel column takes at most 7
// blocks of a level at each end
const BLOCK_SIZES = [8, 64, 512, 4096, 32768];

// The top and the base of getStats: the level of the upper and of the lower
// half of the range where the signal is the longest time (a histogram of
// STATS_BINS bins, the average of the samples of the fullest bin and its
// neighbors) if that bin has at least STATS_FLAT_RATIO times the average time
// of the bins of its half (a flat top or base, also with noise) and more than
// STATS_PEAK_RATIO times the time of the outermost bin; else the maximum and the
// minimum (a sine, a triangle). Also the maximum and the minimum if the two
// levels are closer than STATS_MIN_AMPLITUDE of the range: then both are the
// noise around one level in the middle, from which the signal goes up and
// down (the current of a rectifier).
const STATS_BINS = 256;
const STATS_FLAT_RATIO = 4;
const STATS_PEAK_RATIO = 2;
const STATS_MIN_AMPLITUDE = 0.2;

// The edges of getStats, parts of the amplitude above the base: from below
// the low level to above the high level is a rising edge (the noise between
// them is not an edge), the rise and the fall times are between them, the
// widths and the period between the crossings of the middle level.
const STATS_EDGE_LOW = 0.1;
const STATS_EDGE_MIDDLE = 0.5;
const STATS_EDGE_HIGH = 0.9;

// What getStats measures besides the count, the mean, the minimum and the
// maximum: the RMS and the AC RMS (SampleBuffer has them always), the top and
// the base (and what comes from them), the edges (they need the top and the
// base).
export interface StatsOptions {
    rms?: boolean;
    levels?: boolean;
    edges?: boolean;
}

// The measurements of the samples of a time window (getStats), NaN if not
// measured (StatsOptions) or not there (the overshoot of a constant value,
// the period without two rising edges). Times in seconds, the overshoot,
// the undershoot and the duty cycles in %.
export interface SampleStats {
    count: number;
    mean: number;
    // the sum of the values times their time (seconds)
    integral: number;
    rms: number;
    // the RMS of the values minus the mean (the standard deviation): the
    // ripple and the noise
    acRms: number;
    min: number;
    max: number;
    top: number;
    base: number;
    amplitude: number;
    // above the top, below the base (% of the amplitude)
    overshoot: number;
    undershoot: number;
    period: number;
    frequency: number;
    riseTime: number;
    fallTime: number;
    // from a rising to the next falling edge, from a falling to the next
    // rising edge; the part of the period (%)
    positiveWidth: number;
    negativeWidth: number;
    positiveDuty: number;
    negativeDuty: number;
}

// Samples without a gap, for a spectrum: the newest ones of the longest part of
// a time window.
export interface LongestSamples {
    values: Float32Array;
    firstTime: number;
    // seconds between two of them
    period: number;
    // all the samples of the part, all the samples of the window
    partCount: number;
    windowCount: number;
}

// The passes of measureParts over a part of the samples, each a small loop (the
// JIT makes them fast): the count and the sums of the values minus shift
// (fewer digits lost for the AC RMS of a small ripple on a large value), the
// histogram, the edges. A check for NaN (a gap) in a loop makes it several
// times slower: the sums are made without it, again with it only if they
// are NaN; the other passes check only if there was a gap.
class StatsSums {
    count = 0;
    sum = 0;
    sumOfSquares = 0;
    gaps = false;

    add(data: Float32Array, begin: number, end: number, shift: number) {
        let count = end - begin;
        let sum = 0;
        let sumOfSquares = 0;
        for (let index = begin; index < end; index++) {
            const d = data[index] - shift;
            sum += d;
            sumOfSquares += d * d;
        }
        if (sum != sum) {
            this.gaps = true;
            count = 0;
            sum = 0;
            sumOfSquares = 0;
            for (let index = begin; index < end; index++) {
                const value = data[index];
                // (value == value: not NaN)
                if (value == value) {
                    const d = value - shift;
                    count++;
                    sum += d;
                    sumOfSquares += d * d;
                }
            }
        }
        this.count += count;
        this.sum += sum;
        this.sumOfSquares += sumOfSquares;
    }
}

// The time of the signal in each bin (see STATS_BINS), in samples: between
// two samples it is a straight line. The samples alone are not enough: with
// e.g. 20 samples in each period a sine has only 10 values, and each of them
// looks like a flat level.
class Histogram {
    private counts = new Float64Array(STATS_BINS);
    private sums = new Float64Array(STATS_BINS);
    private times = new Float64Array(STATS_BINS);
    // the time in the bins that a line crosses completely, as the difference
    // to the bin before
    private crossed = new Float64Array(STATS_BINS + 1);
    private min: number;
    private scale: number;
    // the sample before, in bins; NaN at the start and after a gap
    private previous = NaN;

    constructor(min: number, max: number) {
        this.min = min;
        this.scale = STATS_BINS / (max - min);
    }

    // gaps: the samples can have NaN
    add(data: Float32Array, begin: number, end: number, gaps: boolean) {
        const { counts, sums, times, crossed, min, scale } = this;
        let previous = this.previous;
        for (let index = begin; index < end; index++) {
            const value = data[index];
            if (gaps && value != value) {
                previous = NaN;
                continue;
            }
            const position = (value - min) * scale;
            const bin = Math.min(position | 0, STATS_BINS - 1);
            counts[bin]++;
            sums[bin] += value;
            if (previous == previous) {
                const previousBin = Math.min(previous | 0, STATS_BINS - 1);
                if (bin == previousBin) {
                    times[bin]++;
                } else {
                    const isUp = position > previous;
                    const low = isUp ? previous : position;
                    const high = isUp ? position : previous;
                    const lowBin = isUp ? previousBin : bin;
                    const highBin = isUp ? bin : previousBin;
                    const time = 1 / (high - low);
                    times[lowBin] += (lowBin + 1 - low) * time;
                    times[highBin] += (high - highBin) * time;
                    crossed[lowBin + 1] += time;
                    crossed[highBin] -= time;
                }
            }
            previous = position;
        }
        this.previous = previous;
    }

    // of another part of the signal with the same minimum and maximum, where
    // the time of a sample is weight times as long
    join(other: Histogram, weight: number) {
        for (let i = 0; i < STATS_BINS; i++) {
            this.counts[i] += other.counts[i] * weight;
            this.sums[i] += other.sums[i] * weight;
            this.times[i] += other.times[i] * weight;
            this.crossed[i] += other.crossed[i] * weight;
        }
    }

    // after the last add and join
    finish() {
        let time = 0;
        for (let i = 0; i < STATS_BINS; i++) {
            time += this.crossed[i];
            this.times[i] += time;
        }
    }

    // The level of the bins from to to - 1, extreme (the maximum or the
    // minimum) if there is no flat one or the signal is about as long in the
    // outermost bin (a sine is the longest time at its peaks; a flat level
    // there is the extreme value anyway).
    getLevel(from: number, to: number, outermost: number, extreme: number) {
        const { counts, sums, times } = this;
        let mode = from;
        let total = 0;
        for (let i = from; i < to; i++) {
            total += times[i];
            if (times[i] > times[mode]) {
                mode = i;
            }
        }
        if (
            times[mode] <= STATS_PEAK_RATIO * times[outermost] ||
            times[mode] < (STATS_FLAT_RATIO * total) / (to - from)
        ) {
            return extreme;
        }
        let count = 0;
        let sum = 0;
        for (
            let i = Math.max(from, mode - 1);
            i <= Math.min(to - 1, mode + 1);
            i++
        ) {
            count += counts[i];
            sum += sums[i];
        }
        return count > 0 ? sum / count : extreme;
    }
}

// where the samples previous (number - 1) and value (number) cross the level
// (they are on its two sides), a fractional sample number
function getCrossing(
    number: number,
    previous: number,
    value: number,
    level: number
) {
    return number - 1 + (level - previous) / (value - previous);
}

// The edges between the low and the high level, the crossings of the middle
// level (see STATS_EDGE_LOW), the times in sample numbers; a gap (NaN)
// starts again. A sample is in a zone between the levels: only a sample in
// another zone than the one before crosses a level (with noise, comparing
// each sample with the one before is a branch the CPU can't predict).
class EdgeScanner {
    private low: number;
    private middle: number;
    private high: number;
    // the zone of the previous sample: 0 below low, 1 below middle, 2 up to
    // high, 3 above high; -1 not known (at the start, after a gap)
    private zone = -1;
    // -1 below low last, 1 above high last, 0 neither yet
    private state = 0;
    private previous = NaN;
    // the last crossings: low and middle upwards, high and middle downwards;
    // the middle of the last rising and falling edge
    private lowUp = NaN;
    private middleUp = NaN;
    private highDown = NaN;
    private middleDown = NaN;
    private lastRising = NaN;
    private lastFalling = NaN;
    // the sums of the times between the edges and their counts
    periodSum = 0;
    periods = 0;
    riseSum = 0;
    rises = 0;
    fallSum = 0;
    falls = 0;
    positiveSum = 0;
    positives = 0;
    negativeSum = 0;
    negatives = 0;

    // (no parameter properties: Node runs this file as TypeScript in the
    // tests, without them)
    constructor(low: number, middle: number, high: number) {
        this.low = low;
        this.middle = middle;
        this.high = high;
    }

    // the samples data[begin, end) are the numbers from firstNumber on;
    // gaps: they can have NaN
    scan(
        data: Float32Array,
        begin: number,
        end: number,
        firstNumber: number,
        gaps: boolean
    ) {
        const { low, middle, high } = this;
        let {
            zone,
            state,
            previous,
            lowUp,
            middleUp,
            highDown,
            middleDown,
            lastRising,
            lastFalling
        } = this;
        let number = firstNumber;
        for (let index = begin; index < end; index++, number++) {
            const value = data[index];
            if (gaps && value != value) {
                zone = -1;
                state = 0;
                lastRising = NaN;
                lastFalling = NaN;
                continue;
            }
            const newZone =
                value < low ? 0 : value < middle ? 1 : value > high ? 3 : 2;
            if (newZone != zone) {
                if (zone >= 0 && newZone > zone) {
                    // upwards: previous is below the levels it crosses
                    if (zone == 0) {
                        lowUp = getCrossing(number, previous, value, low);
                    }
                    if (zone <= 1 && newZone >= 2) {
                        middleUp = getCrossing(number, previous, value, middle);
                    }
                    if (newZone == 3 && state == -1) {
                        // a rising edge
                        this.riseSum +=
                            getCrossing(number, previous, value, high) - lowUp;
                        this.rises++;
                        if (lastRising == lastRising) {
                            this.periodSum += middleUp - lastRising;
                            this.periods++;
                        }
                        if (lastFalling == lastFalling) {
                            this.negativeSum += middleUp - lastFalling;
                            this.negatives++;
                        }
                        lastRising = middleUp;
                    }
                } else if (zone >= 0) {
                    // downwards
                    if (zone == 3) {
                        highDown = getCrossing(number, previous, value, high);
                    }
                    if (zone >= 2 && newZone <= 1) {
                        middleDown = getCrossing(
                            number,
                            previous,
                            value,
                            middle
                        );
                    }
                    if (newZone == 0 && state == 1) {
                        // a falling edge
                        this.fallSum +=
                            getCrossing(number, previous, value, low) -
                            highDown;
                        this.falls++;
                        if (lastRising == lastRising) {
                            this.positiveSum += middleDown - lastRising;
                            this.positives++;
                        }
                        lastFalling = middleDown;
                    }
                }
                if (newZone == 3) {
                    state = 1;
                } else if (newZone == 0) {
                    state = -1;
                }
                zone = newZone;
            }
            previous = value;
        }
        Object.assign(this, {
            zone,
            state,
            previous,
            lowUp,
            middleUp,
            highDown,
            middleDown,
            lastRising,
            lastFalling
        });
    }
}

// Samples to measure: the ones of the ranges ([begin, end) each) of data one
// after another, NaN for a gap.
export interface MeasuredPart {
    data: Float32Array;
    ranges: [number, number][];
    // seconds of a sample
    period: number;
    // of the samples
    min: number;
    max: number;
}

// The measurements of all the samples of the parts (a NaN sample, a gap, is
// skipped), undefined without a part; see SampleStats and StatsOptions. A
// sample of a part with a longer period counts more: it is as much of the time.
// The times of the edges are where the samples cross the levels (linear between
// the two samples around it), the times measured are the averages of all the
// edges, but not across a gap or from a part to the next one.
export function measureParts(
    parts: MeasuredPart[],
    options: StatsOptions = {}
): SampleStats | undefined {
    if (parts.length == 0) {
        return undefined;
    }
    const min = Math.min(...parts.map(part => part.min));
    const max = Math.max(...parts.map(part => part.max));
    // the times are in the ones of a sample of the first part
    const period = parts[0].period;
    const weights = parts.map(part => part.period / period);

    const shift = (min + max) / 2;
    let count = 0;
    let time = 0;
    let sum = 0;
    let sumOfSquares = 0;
    const gaps = parts.map(({ data, ranges }, i) => {
        const sums = new StatsSums();
        for (const [begin, end] of ranges) {
            sums.add(data, begin, end, shift);
        }
        count += sums.count;
        time += sums.count * weights[i];
        sum += sums.sum * weights[i];
        sumOfSquares += sums.sumOfSquares * weights[i];
        return sums.gaps;
    });
    const meanOfShifted = sum / time;
    const meanOfSquaresOfShifted = sumOfSquares / time;
    const stats: SampleStats = {
        count,
        mean: shift + meanOfShifted,
        integral: (sum + shift * time) * period,
        rms: Math.sqrt(
            Math.max(
                0,
                meanOfSquaresOfShifted +
                    2 * shift * meanOfShifted +
                    shift * shift
            )
        ),
        acRms: Math.sqrt(
            Math.max(0, meanOfSquaresOfShifted - meanOfShifted * meanOfShifted)
        ),
        min,
        max,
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
    if (!options.levels && !options.edges) {
        return stats;
    }

    // top and base: of a constant value the value, without edges
    if (!(max > min)) {
        stats.top = max;
        stats.base = min;
        stats.amplitude = 0;
        return stats;
    }
    const histogram = new Histogram(min, max);
    parts.forEach(({ data, ranges }, i) => {
        const partHistogram = new Histogram(min, max);
        for (const [begin, end] of ranges) {
            partHistogram.add(data, begin, end, gaps[i]);
        }
        histogram.join(partHistogram, weights[i]);
    });
    histogram.finish();
    const half = STATS_BINS / 2;
    let top = histogram.getLevel(half, STATS_BINS, STATS_BINS - 1, max);
    let base = histogram.getLevel(0, half, 0, min);
    if (top - base < STATS_MIN_AMPLITUDE * (max - min)) {
        top = max;
        base = min;
    }
    const amplitude = top - base;
    stats.top = top;
    stats.base = base;
    stats.amplitude = amplitude;
    stats.overshoot = ((max - top) / amplitude) * 100;
    stats.undershoot = ((base - min) / amplitude) * 100;
    if (!options.edges) {
        return stats;
    }

    const scanners = parts.map(({ data, ranges }, i) => {
        const scanner = new EdgeScanner(
            base + amplitude * STATS_EDGE_LOW,
            base + amplitude * STATS_EDGE_MIDDLE,
            base + amplitude * STATS_EDGE_HIGH
        );
        let number = 0;
        for (const [begin, end] of ranges) {
            scanner.scan(data, begin, end, number, gaps[i]);
            number += end - begin;
        }
        return scanner;
    });
    // NaN without any
    const getMean = (
        getSum: (scanner: EdgeScanner) => number,
        getCount: (scanner: EdgeScanner) => number
    ) => {
        let sum = 0;
        let count = 0;
        scanners.forEach((scanner, i) => {
            sum += getSum(scanner) * parts[i].period;
            count += getCount(scanner);
        });
        return sum / count;
    };
    stats.period = getMean(
        scanner => scanner.periodSum,
        scanner => scanner.periods
    );
    stats.frequency = 1 / stats.period;
    stats.riseTime = getMean(
        scanner => scanner.riseSum,
        scanner => scanner.rises
    );
    stats.fallTime = getMean(
        scanner => scanner.fallSum,
        scanner => scanner.falls
    );
    stats.positiveWidth = getMean(
        scanner => scanner.positiveSum,
        scanner => scanner.positives
    );
    stats.negativeWidth = getMean(
        scanner => scanner.negativeSum,
        scanner => scanner.negatives
    );
    stats.positiveDuty = (stats.positiveWidth / stats.period) * 100;
    stats.negativeDuty = (stats.negativeWidth / stats.period) * 100;
    return stats;
}

// The device time on the time axis of the traces of a connection: axis time =
// device time + offset. As t0 of a buffer: a sample can't arrive before it was
// taken, so each chunk of a buffer with times gives an upper bound of the
// offset (its arrival - the device time of the end of its newest sample), the
// offset is the lowest one and may move up by CLOCK_CREEP per second (the
// clocks of the PC and the instrument differ a little). One offset for all the
// traces, so they keep their places to each other.
export class SampleClock {
    offset = 0;
    known = false;
    private lastArrival = 0;

    // a bound from a chunk that arrived at arrivalTime (an older arrival
    // allows CLOCK_CREEP more per second since)
    addBound(bound: number, arrivalTime: number) {
        if (!this.known) {
            this.offset = bound;
            this.known = true;
            this.lastArrival = arrivalTime;
            return;
        }
        if (arrivalTime > this.lastArrival) {
            this.offset += (arrivalTime - this.lastArrival) * CLOCK_CREEP;
            this.lastArrival = arrivalTime;
        } else {
            bound += (this.lastArrival - arrivalTime) * CLOCK_CREEP;
        }
        if (bound < this.offset) {
            this.offset = bound;
        }
    }

    clear() {
        this.offset = 0;
        this.known = false;
        this.lastArrival = 0;
    }
}

interface SampleTime {
    generation: number;
    // the position in the samples (sample n spans n to n + 1)
    sample: number;
    // device time
    time: number;
}

// the index of the last of the ascending values at or before value, 0 if
// value is before all of them
function findKnot(values: number[], value: number) {
    let low = 0;
    let high = values.length - 1;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (values[middle] <= value) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }
    return low;
}

function createLevels(capacity: number, bitField: boolean) {
    return BLOCK_SIZES.map(size => new BlockLevel(size, capacity, bitField));
}

// The minimum and the maximum of the samples of each block (the numbers
// block * size to block * size + size - 1), in a ring like the samples. A
// block of only NaN has min > max. Of a bit field also the bits that are 1
// in all its samples (ands) and in any of them (ors), -1 and 0 if it has
// only NaN.
class BlockLevel {
    size: number;
    min: Float32Array;
    max: Float32Array;
    ands: Int32Array | undefined;
    ors: Int32Array | undefined;
    // the block in each slot, -1 if none
    blocks: Float64Array;

    constructor(size: number, capacity: number, bitField: boolean) {
        this.size = size;
        const count = Math.ceil(capacity / size) + 2;
        this.min = new Float32Array(count);
        this.max = new Float32Array(count);
        if (bitField) {
            this.ands = new Int32Array(count);
            this.ors = new Int32Array(count);
        }
        this.blocks = new Float64Array(count).fill(-1);
    }

    // the minimum and the maximum of the sample or the smaller block that
    // ends at number into its block, the slot of the block (of a bit field
    // addBits next)
    add(number: number, min: number, max: number) {
        const block = Math.floor(number / this.size);
        const slot = block % this.blocks.length;
        if (this.blocks[slot] != block) {
            this.blocks[slot] = block;
            this.min[slot] = Infinity;
            this.max[slot] = -Infinity;
            if (this.ands) {
                this.ands[slot] = -1;
                this.ors![slot] = 0;
            }
        }
        // NaN changes neither
        if (min < this.min[slot]) {
            this.min[slot] = min;
        }
        if (max > this.max[slot]) {
            this.max[slot] = max;
        }
        return slot;
    }

    // the bits of the sample or the smaller block into the block of the slot
    addBits(slot: number, and: number, or: number) {
        this.ands![slot] &= and;
        this.ors![slot] |= or;
    }

    // the slot of the block of the samples from number (a multiple of size),
    // -1 if it isn't kept
    getSlot(number: number) {
        const block = number / this.size;
        const slot = block % this.blocks.length;
        return this.blocks[slot] == block ? slot : -1;
    }
}

// The points of the pins of a bit field from getWindowBits: the samples
// (envelope false: times and values, as getWindowPoints), or of each pixel
// column the time of its boundary, the bits that are 1 in all its samples
// (ands) and in any of them (ors), NaN for a gap (envelope true). A sample
// holds its state from its time to the next one, a NaN is at the end of the
// newest sample.
export interface BitPoints {
    times: number[];
    values: number[];
    ands: number[];
    ors: number[];
    envelope: boolean;
}

export class SampleBuffer {
    private span = 1;
    private data: Float32Array = new Float32Array(0);
    // the values are the states of the pins of a bit field (setBitField)
    private bitField = false;
    // from the smallest blocks
    private levels = createLevels(0, false);
    private start = 0;
    private _size = 0;
    private generation = -1;
    private nextSeq = 0;
    private nextNumber = 0;
    private _period = 0;
    private t0 = 0;
    private lastArrival = 0;
    gapSamples = 0;

    // the clock of the connection (SampleClock), the samples are placed by
    // their times with it
    clock: SampleClock | undefined;
    // the times of the generation, the oldest first (and of the next ones,
    // they can come before their first chunk)
    private times: SampleTime[] = [];
    // With a time of the generation: the times that place the samples (see
    // MAX_TIMES), the oldest first. The position knotSamples[i] was at the
    // device time knotTimes[i], knotSteps[i] is the seconds per sample from it
    // to the next one (of the last one the one before it, of a single one
    // the period).
    private hasTimes = false;
    private knotSamples: number[] = [];
    private knotTimes: number[] = [];
    private knotSteps: number[] = [];

    // the result of getMinMax (of a bit field also the bits)
    private resultMin = 0;
    private resultMax = 0;
    private resultAnd = 0;
    private resultOr = 0;

    // The min and the max (and the bits) of the complete columns of
    // getWindowPoints and getWindowBits (all their samples in the window and
    // kept): they don't change, the samples of a number never do. A ring by
    // the column number, for the column width columnStep; cleared with the
    // samples or when the width changes.
    private columnStep = 0;
    private columnNumbers = new Float64Array(0);
    private columnMins = new Float32Array(0);
    private columnMaxs = new Float32Array(0);
    private columnAnds = new Int32Array(0);
    private columnOrs = new Int32Array(0);

    // keeps the newest samples of this many seconds
    setSpan(seconds: number) {
        this.span = seconds;
        this.clear();
    }

    // The values are the states of the pins of a bit field (bit 0 the pin
    // 1): the block levels keep their bits too, see getWindowBits.
    setBitField(bitField: boolean) {
        if (bitField == this.bitField) {
            return;
        }
        this.bitField = bitField;
        // (see getTime)
        this.t0 += (bitField ? -0.5 : 0.5) * this._period;
        // the levels of the samples kept
        this.levels = createLevels(this.data.length, bitField);
        this.columnStep = 0;
        if (this._size > 0) {
            this.addKeptToLevels(
                this.nextNumber - this._size,
                this.nextNumber - 1
            );
        }
    }

    clear() {
        this.data = new Float32Array(0);
        this.levels = createLevels(0, this.bitField);
        this.start = 0;
        this._size = 0;
        this.generation = -1;
        this.nextSeq = 0;
        this.nextNumber = 0;
        this._period = 0;
        this.t0 = 0;
        this.lastArrival = 0;
        this.gapSamples = 0;
        this.columnStep = 0;
        this.clearTimes();
    }

    // Bulk-load a complete static waveform (e.g. from a DLOG file) with uniform
    // sample period, t0 is the time (see getTime) of the first sample.
    load(
        values: Float32Array,
        period: number,
        t0: number = 0,
        bitField: boolean = false
    ) {
        this.bitField = bitField;
        this.clear();
        if (!(period > 0) || values.length == 0) {
            this._period = period > 0 ? period : 0;
            this.t0 = t0;
            return;
        }
        this._period = period;
        this.t0 = t0;
        this.data = values;
        this.levels = createLevels(values.length, bitField);
        this.start = 0;
        this._size = values.length;
        this.nextNumber = values.length;
        this.span = values.length * period;
        this.addToLevels(0, values);
    }

    // placed by the times of the samples (FRAME_SAMPLES_TIME) once the clock
    // is known, else from the arrival (t0) at the period
    get timed() {
        return this.hasTimes && this.clock?.known == true;
    }

    // the device time of the position (sample n spans n to n + 1), with times
    private getPositionTime(position: number) {
        const i = findKnot(this.knotSamples, position);
        return (
            this.knotTimes[i] +
            (position - this.knotSamples[i]) * this.knotSteps[i]
        );
    }

    // the position at the device time, with times
    private getTimePosition(time: number) {
        const i = findKnot(this.knotTimes, time);
        return (
            this.knotSamples[i] + (time - this.knotTimes[i]) / this.knotSteps[i]
        );
    }

    // where the time of a sample is in it, in samples: see getTime
    private get timeOffset() {
        return this.bitField ? 0 : 0.5;
    }

    // the number (with a fraction) of the sample whose time (see getTime) it
    // is
    private getNumberOf(time: number) {
        return this.timed
            ? this.getTimePosition(time - this.clock!.offset) - this.timeOffset
            : (time - this.t0) / this._period;
    }

    // the column width of getWindowPoints: a width within the rounding errors
    // of the one before is the same width (the same columns, the cache stays)
    private setColumnStep(step: number, pixels: number) {
        // without the rounding errors of the time window: a column boundary
        // is ceil(column * step), a step of 5.000000000001 instead of 5 would
        // move all of them by a sample
        step = +step.toPrecision(9);
        if (Math.abs(step - this.columnStep) <= this.columnStep * 1e-9) {
            return this.columnStep;
        }
        this.columnStep = step;
        // the columns of a window and some more
        const size = pixels * 2 + 16;
        if (this.columnNumbers.length != size) {
            this.columnNumbers = new Float64Array(size);
            this.columnMins = new Float32Array(size);
            this.columnMaxs = new Float32Array(size);
            this.columnAnds = new Int32Array(size);
            this.columnOrs = new Int32Array(size);
        }
        this.columnNumbers.fill(-1);
        return step;
    }

    get size() {
        return this._size;
    }

    // seconds per sample, 0 before the first chunk
    get period() {
        return this._period;
    }

    // the generation of the stream (a new one starts the samples again), -1
    // before the first chunk
    get streamGeneration() {
        return this.generation;
    }

    // The values as the newest samples, the oldest ones go when the buffer is
    // full: copied into the ring (only the newest capacity of them stay),
    // all of them into the block levels.
    private pushValues(values: Float32Array) {
        const n = values.length;
        const capacity = this.data.length;
        if (n == 0 || capacity == 0) {
            return;
        }
        this.addToLevels(this.nextNumber, values);
        this.nextNumber += n;

        // where the first value goes: after the newest sample, which is over
        // the oldest one when the buffer is full
        const write = (this.start + this._size) % capacity;
        let k = Math.max(0, n - capacity);
        let position = (write + k) % capacity;
        while (k < n) {
            const count = Math.min(n - k, capacity - position);
            this.data.set(values.subarray(k, k + count), position);
            k += count;
            position = 0;
        }
        if (this._size + n <= capacity) {
            this._size += n;
        } else {
            // the oldest is after the newest
            this._size = capacity;
            this.start = (write + n) % capacity;
        }
    }

    // The values of the samples from number first on into the block levels:
    // the part of each smallest block in them at once, a block that is
    // complete into the block of the next level (a NaN changes neither the
    // minimum and the maximum nor the bits).
    private addToLevels(first: number, values: Float32Array) {
        const levels = this.levels;
        const level0 = levels[0];
        const size0 = level0.size;
        const bitField = this.bitField;
        const n = values.length;
        let i = 0;
        while (i < n) {
            const number = first + i;
            const end = Math.min(n, i + size0 - (number % size0));
            let min = Infinity;
            let max = -Infinity;
            let and = -1;
            let or = 0;
            for (let k = i; k < end; k++) {
                const value = values[k];
                if (value < min) {
                    min = value;
                }
                if (value > max) {
                    max = value;
                }
                if (bitField && value == value) {
                    and &= value | 0;
                    or |= value | 0;
                }
            }
            // the last sample of this part
            const last = first + end - 1;
            let slot = level0.add(last, min, max);
            if (bitField) {
                level0.addBits(slot, and, or);
            }
            for (let j = 1; j < levels.length; j++) {
                const smaller = levels[j - 1];
                if ((last + 1) % smaller.size != 0) {
                    break;
                }
                const smallerSlot = slot;
                slot = levels[j].add(
                    last,
                    smaller.min[smallerSlot],
                    smaller.max[smallerSlot]
                );
                if (bitField) {
                    levels[j].addBits(
                        slot,
                        smaller.ands![smallerSlot],
                        smaller.ors![smallerSlot]
                    );
                }
            }
            i = end;
        }
    }

    // the samples kept from number first to last into the block levels
    private addKeptToLevels(first: number, last: number) {
        let number = first;
        for (const [begin, end] of this.getDataParts(first, last)) {
            this.addToLevels(number, this.data.subarray(begin, end));
            number += end - begin;
        }
    }

    // A chunk that arrived at arrivalTime (seconds). A new generation starts
    // again (the period can differ), the samples missing before seq (a gap)
    // are NaN.
    add(
        generation: number,
        seq: number,
        period: number,
        values: Float32Array,
        arrivalTime: number
    ) {
        if (!(period > 0)) {
            return;
        }

        const newGeneration = generation != this.generation;
        if (newGeneration) {
            // a new start of the stream: the capacity for the span at its
            // period
            const gapSamples = this.gapSamples;
            const times = this.times.filter(
                time => time.generation == generation
            );
            this.clear();
            this.gapSamples = gapSamples;
            this.times = times;
            this.generation = generation;
            this._period = period;
            const capacity = Math.min(
                Math.ceil(this.span / period) + 1,
                MAX_BUFFER_SAMPLES
            );
            this.data = new Float32Array(capacity);
            this.levels = createLevels(capacity, this.bitField);
            this.nextSeq = seq;
            this.nextNumber = seq;
        }

        // u32 sequence numbers
        const gap = (seq - this.nextSeq) | 0;
        if (gap > 0) {
            this.gapSamples += gap;
            if (gap > this.data.length) {
                // the whole buffer would be NaN
                this.start = 0;
                this._size = 0;
                this.nextNumber += gap;
            } else {
                this.pushValues(new Float32Array(gap).fill(NaN));
            }
        }

        this.pushValues(values);
        this.nextSeq = (seq + values.length) >>> 0;

        // the newest sample was taken before it arrived (its middle)
        const bound =
            arrivalTime -
            (this.nextNumber - 0.5 - this.timeOffset) * this._period;
        if (newGeneration) {
            this.t0 = bound;
            this.updateTimes();
        } else {
            this.t0 += (arrivalTime - this.lastArrival) * CLOCK_CREEP;
            if (bound < this.t0) {
                this.t0 = bound;
            }
        }
        this.lastArrival = arrivalTime;
        this.addClockBound();
    }

    // A time of the samples (FRAME_SAMPLES_TIME): the position sample (sample
    // n spans n to n + 1) of the generation was at the device time.
    addTime(generation: number, sample: number, time: number) {
        this.times.push({ generation, sample, time });
        this.dropTimes();
        if (generation == this.generation) {
            this.updateTimes();
            // the samples already here bound the offset too
            this.addClockBound();
        }
    }

    // Of the times of the generation the ones still needed: from the last
    // one at or before the oldest sample kept on (at most MAX_TIMES); of the
    // other generations the newest MAX_NEXT_TIMES.
    private dropTimes() {
        const current = this.times.filter(
            time => time.generation == this.generation
        );
        const others = this.times.filter(
            time => time.generation != this.generation
        );
        let drop = Math.max(0, current.length - MAX_TIMES);
        if (this._size > 0) {
            const oldest = this.nextNumber - this._size;
            while (
                drop + 1 < current.length &&
                current[drop + 1].sample <= oldest
            ) {
                drop++;
            }
        }
        this.times = [
            ...current.slice(drop),
            ...others.slice(Math.max(0, others.length - MAX_NEXT_TIMES))
        ];
    }

    // the times end (e.g. a new connection: another clock), the samples are
    // placed by their arrival until new times come
    clearTimes() {
        this.times = [];
        this.hasTimes = false;
        this.knotSamples = [];
        this.knotTimes = [];
        this.knotSteps = [];
    }

    // the knots from the times of the generation (see MAX_TIMES)
    private updateTimes() {
        const samples: number[] = [];
        const times: number[] = [];
        if (this._period > 0) {
            for (const time of this.times) {
                if (time.generation != this.generation) {
                    continue;
                }
                const last = samples.length - 1;
                if (last >= 0) {
                    const span = time.time - times[last];
                    if (
                        span < TIMES_MIN_SPAN ||
                        !(time.sample > samples[last])
                    ) {
                        continue;
                    }
                    const step = span / (time.sample - samples[last]);
                    if (
                        Math.abs(step / this._period - 1) >
                        TIMES_PERIOD_TOLERANCE
                    ) {
                        // this time or the one before is wrong: from this
                        // one again
                        samples.length = 0;
                        times.length = 0;
                    }
                }
                samples.push(time.sample);
                times.push(time.time);
            }
        }
        const steps = samples.map((sample, i) =>
            i + 1 < samples.length
                ? (times[i + 1] - times[i]) / (samples[i + 1] - sample)
                : this._period
        );
        if (steps.length >= 2) {
            steps[steps.length - 1] = steps[steps.length - 2];
        }
        this.hasTimes = samples.length > 0;
        this.knotSamples = samples;
        this.knotTimes = times;
        this.knotSteps = steps;
    }

    // the newest sample ended (device time) before its chunk arrived
    private addClockBound() {
        if (this.hasTimes && this.clock && this._size > 0) {
            const end = this.getPositionTime(this.nextNumber);
            this.clock.addBound(this.lastArrival - end, this.lastArrival);
        }
    }

    private getByNumber(number: number) {
        const oldest = this.nextNumber - this._size;
        return this.data[(this.start + (number - oldest)) % this.data.length];
    }

    // The time of sample number (it can have a fraction) on the time axis: the
    // middle of the sample, of a bit field its start, the pins have their
    // state from there to the next sample.
    getTime(number: number) {
        return this.timed
            ? this.clock!.offset +
                  this.getPositionTime(number + this.timeOffset)
            : this.t0 + number * this._period;
    }

    // time of the newest sample, 0 if none
    getNewestTime() {
        return this._size ? this.getTime(this.nextNumber - 1) : 0;
    }

    // the time of the oldest sample kept, 0 if none
    getOldestTime() {
        return this._size ? this.getTime(this.nextNumber - this._size) : 0;
    }

    // the number of the first and the last sample kept with a time from
    // tFrom to tTo, undefined if none
    private getWindow(tFrom: number, tTo: number) {
        if (this._size == 0 || tTo < tFrom) {
            return undefined;
        }
        const oldest = this.nextNumber - this._size;
        const first = Math.max(
            oldest,
            Math.ceil(this.getNumberOf(tFrom) - NUMBER_TOLERANCE)
        );
        const last = Math.min(
            this.nextNumber - 1,
            Math.floor(this.getNumberOf(tTo) + NUMBER_TOLERANCE)
        );
        return last < first ? undefined : { first, last };
    }

    // The minimum and the maximum of the samples kept from number begin to
    // end - 1 in resultMin and resultMax (min > max if they are all NaN), of
    // a bit field the bits in resultAnd and resultOr: the whole blocks
    // inside from the block levels, the rest sample by sample.
    private getMinMax(begin: number, end: number) {
        const levels = this.levels;
        const bitField = this.bitField;
        let min = Infinity;
        let max = -Infinity;
        let and = -1;
        let or = 0;
        let number = begin;
        next: while (number < end) {
            // the largest block that starts here and is inside
            for (let i = levels.length - 1; i >= 0; i--) {
                const level = levels[i];
                const size = level.size;
                if (number % size == 0 && number + size <= end) {
                    const slot = level.getSlot(number);
                    if (slot != -1) {
                        if (level.min[slot] < min) {
                            min = level.min[slot];
                        }
                        if (level.max[slot] > max) {
                            max = level.max[slot];
                        }
                        if (bitField) {
                            and &= level.ands![slot];
                            or |= level.ors![slot];
                        }
                        number += size;
                        continue next;
                    }
                }
            }
            const value = this.getByNumber(number);
            if (value < min) {
                min = value;
            }
            if (value > max) {
                max = value;
            }
            if (bitField && value == value) {
                and &= value | 0;
                or |= value | 0;
            }
            number++;
        }
        this.resultMin = min;
        this.resultMax = max;
        this.resultAnd = and;
        this.resultOr = or;
    }

    // The points to draw the samples from tFrom to tTo in a plot pixels
    // wide: all of them if they fit (and the one before and after the
    // window), otherwise the minimum and the maximum of
    // each pixel column (an all NaN column is a NaN point, a gap), envelope
    // is then true. The columns start at fixed sample numbers (multiples of
    // the samples per column of the span), so the envelope doesn't change
    // as the window moves.
    getWindowPoints(tFrom: number, tTo: number, pixels: number) {
        const times: number[] = [];
        const values: number[] = [];
        const envelope = this.getWindowColumns(
            tFrom,
            tTo,
            pixels,
            times,
            values,
            time => {
                if (this.resultMin > this.resultMax) {
                    // only NaN: a gap
                    times.push(time);
                    values.push(NaN);
                } else {
                    times.push(time, time);
                    values.push(this.resultMin, this.resultMax);
                }
            }
        );
        return { times, values, envelope };
    }

    // The points to draw the pins of a bit field from tFrom to tTo in a plot
    // pixels wide, as getWindowPoints: the samples if they fit, otherwise
    // the bits of each pixel column (see BitPoints).
    getWindowBits(tFrom: number, tTo: number, pixels: number): BitPoints {
        const times: number[] = [];
        const values: number[] = [];
        const ands: number[] = [];
        const ors: number[] = [];
        const envelope = this.getWindowColumns(
            tFrom,
            tTo,
            pixels,
            times,
            values,
            time => {
                times.push(time);
                if (this.resultMin > this.resultMax) {
                    ands.push(NaN);
                    ors.push(NaN);
                } else {
                    ands.push(this.resultAnd);
                    ors.push(this.resultOr);
                }
            }
        );
        if (
            !envelope &&
            times.length > 0 &&
            times[times.length - 1] == this.getNewestTime()
        ) {
            times.push(this.getTime(this.nextNumber));
            values.push(NaN);
        }
        return { times, values, ands, ors, envelope };
    }

    // The samples from tFrom to tTo into times and values if there are at
    // most two per pixel (false), otherwise addColumn(the time of its
    // boundary) for each pixel column, with its minimum, maximum and bits in
    // the results of getMinMax (true).
    private getWindowColumns(
        tFrom: number,
        tTo: number,
        pixels: number,
        times: number[],
        values: number[],
        addColumn: (time: number) => void
    ) {
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            return false;
        }
        const { first, last } = window;
        const count = last - first + 1;
        pixels = Math.max(1, Math.floor(pixels));

        if (count <= pixels * 2) {
            // with the samples just outside the window (if kept): the lines
            // to them reach the edges of the plot, which clips them
            const from = Math.max(this.nextNumber - this._size, first - 1);
            const to = Math.min(this.nextNumber - 1, last + 1);
            for (let number = from; number <= to; number++) {
                times.push(this.getTime(number));
                values.push(this.getByNumber(number));
            }
            return false;
        }

        const step = this.setColumnStep(
            Math.max(1, (tTo - tFrom) / this._period / pixels),
            pixels
        );
        const numbers = this.columnNumbers;
        const mins = this.columnMins;
        const maxs = this.columnMaxs;
        const ands = this.columnAnds;
        const ors = this.columnOrs;
        for (let column = Math.floor(first / step); ; column++) {
            const columnBegin = Math.ceil(column * step);
            const columnEnd = Math.ceil((column + 1) * step);
            const begin = Math.max(first, columnBegin);
            if (begin > last) {
                break;
            }
            const end = Math.min(last + 1, columnEnd);
            if (end <= begin) {
                continue;
            }
            if (begin == columnBegin && end == columnEnd) {
                // complete: from the cache
                const slot = column % numbers.length;
                if (numbers[slot] === column) {
                    this.resultMin = mins[slot];
                    this.resultMax = maxs[slot];
                    this.resultAnd = ands[slot];
                    this.resultOr = ors[slot];
                } else {
                    this.getMinMax(begin, end);
                    numbers[slot] = column;
                    mins[slot] = this.resultMin;
                    maxs[slot] = this.resultMax;
                    ands[slot] = this.resultAnd;
                    ors[slot] = this.resultOr;
                }
            } else {
                this.getMinMax(begin, end);
            }
            // the time of the column boundary, not of its first sample (a
            // whole sample number): the columns are equally wide, a pixel
            // each, also with a fractional number of samples per column
            addColumn(this.getTime(column * step));
        }
        return true;
    }

    // The number of the sample shown at the time, not interpolated: the
    // nearest one, or with steps the one before (a bit field holds its value
    // until the next sample); NaN outside the samples.
    private getNumberAt(time: number, steps: boolean) {
        if (this._size == 0 || !(this._period > 0)) {
            return NaN;
        }
        const position = this.getNumberOf(time);
        const oldest = this.nextNumber - this._size;
        const newest = this.nextNumber - 1;
        if (steps) {
            const number = Math.floor(position + NUMBER_TOLERANCE);
            return number >= oldest && number <= newest ? number : NaN;
        }
        // the same for a time halfway between two samples, it is the later one
        const number = Math.floor(position + 0.5 + NUMBER_TOLERANCE);
        if (number < oldest || position > newest + 0.5 + NUMBER_TOLERANCE) {
            return NaN;
        }
        return Math.min(number, newest);
    }

    // the sample shown at the time (see getNumberAt), undefined outside the
    // samples
    getSampleAt(time: number, steps: boolean) {
        const number = this.getNumberAt(time, steps);
        if (isNaN(number)) {
            return undefined;
        }
        return { time: this.getTime(number), value: this.getByNumber(number) };
    }

    // the number of the first sample at or after the time
    getFirstNumberAt(time: number) {
        return Math.ceil(this.getNumberOf(time));
    }

    // The first edge of the samples crossing the level from the number
    // fromNumber on (each sample with the one before it): rising (from below
    // to at or above the level) or falling. A bit field crosses with its bit
    // (0 or 1) if bit >= 0. A NaN sample (a gap) is not an edge. The time of
    // the crossing (linear between the two samples), undefined if none (yet),
    // and the number to go on from (after the crossing, else after the newest
    // sample).
    findCrossing(
        fromNumber: number,
        rising: boolean,
        level: number,
        bit: number
    ): { time: number | undefined; next: number } {
        const next = this.nextNumber;
        if (this._size < 2) {
            return { time: undefined, next };
        }
        const valueOf = (number: number) => {
            const value = this.getByNumber(number);
            return bit < 0 || isNaN(value) ? value : (value >> bit) & 1;
        };
        // each sample needs the one before it
        let number = Math.max(fromNumber, next - this._size + 1);
        for (; number < next; number++) {
            const previous = valueOf(number - 1);
            const current = valueOf(number);
            if (
                rising
                    ? previous < level && current >= level
                    : previous > level && current <= level
            ) {
                // (a pin changes where the sample starts)
                const fraction = this.bitField
                    ? 1
                    : (level - previous) / (current - previous);
                return {
                    time: this.getTime(number - 1 + fraction),
                    next: number + 1
                };
            }
        }
        return { time: undefined, next };
    }

    // The samples kept from tFrom to tTo (and the one before and after) in a
    // new buffer, with the same numbers and times: the capture of a trigger.
    // Its times don't change any more (its own clock at the offset of now,
    // the knots of now).
    copyWindow(tFrom: number, tTo: number) {
        const copy = new SampleBuffer();
        copy.span = this.span;
        copy.bitField = this.bitField;
        copy.generation = this.generation;
        copy._period = this._period;
        copy.t0 = this.t0;
        if (this.timed) {
            copy.hasTimes = true;
            copy.clock = new SampleClock();
            copy.clock.known = true;
            copy.clock.offset = this.clock!.offset;
            copy.knotSamples = this.knotSamples.slice();
            copy.knotTimes = this.knotTimes.slice();
            copy.knotSteps = this.knotSteps.slice();
        }
        copy.lastArrival = this.lastArrival;
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            copy.nextNumber = copy.nextSeq = this.nextNumber;
            return copy;
        }
        const from = Math.max(this.nextNumber - this._size, window.first - 1);
        const to = Math.min(this.nextNumber - 1, window.last + 1);
        copy.data = new Float32Array(to - from + 1);
        copy.levels = createLevels(copy.data.length, this.bitField);
        copy.nextNumber = from;
        for (const [begin, end] of this.getDataParts(from, to)) {
            copy.pushValues(this.data.subarray(begin, end));
        }
        copy.nextSeq = copy.nextNumber;
        return copy;
    }

    // the minimum and the maximum of the samples kept from tFrom to tTo,
    // undefined if there are none (or only NaN)
    getRange(tFrom: number, tTo: number) {
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            return undefined;
        }
        this.getMinMax(window.first, window.last + 1);
        return this.resultMin <= this.resultMax
            ? { min: this.resultMin, max: this.resultMax }
            : undefined;
    }

    // the indexes in data of the samples from number first to last: one or
    // two parts of the ring, [begin, end) each
    private getDataParts(first: number, last: number): [number, number][] {
        const capacity = this.data.length;
        const oldest = this.nextNumber - this._size;
        const begin = (this.start + (first - oldest)) % capacity;
        const count = last - first + 1;
        return begin + count <= capacity
            ? [[begin, begin + count]]
            : [
                  [begin, capacity],
                  [0, begin + count - capacity]
              ];
    }

    // the samples kept from tFrom to tTo for measureParts, undefined if there
    // are none
    getMeasuredPart(tFrom: number, tTo: number): MeasuredPart | undefined {
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            return undefined;
        }
        const { first, last } = window;
        this.getMinMax(first, last + 1);
        if (this.resultMin > this.resultMax) {
            return undefined;
        }
        return {
            data: this.data,
            ranges: this.getDataParts(first, last),
            period: this._period,
            min: this.resultMin,
            max: this.resultMax
        };
    }

    // The measurements of the samples kept from tFrom to tTo, undefined if
    // there are none.
    getStats(
        tFrom: number,
        tTo: number,
        options: StatsOptions = {}
    ): SampleStats | undefined {
        const part = this.getMeasuredPart(tFrom, tTo);
        return part && measureParts([part], options);
    }

    // the samples kept with a time from tFrom to tTo: the number of the
    // first and the values, undefined if none
    getSamples(tFrom: number, tTo: number) {
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            return undefined;
        }
        const values = new Float32Array(window.last - window.first + 1);
        for (let i = 0; i < values.length; i++) {
            values[i] = this.getByNumber(window.first + i);
        }
        return { first: window.first, values };
    }

    // The newest samples kept with a time from tFrom to tTo, at most
    // maxCount (NaN for a gap): their values, the time of the first one, the
    // seconds between them and the count of all the samples of the window;
    // undefined if none.
    getNewestSamples(tFrom: number, tTo: number, maxCount: number) {
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            return undefined;
        }
        const first = Math.max(window.first, window.last - maxCount + 1);
        return {
            values: this.copyValues(first, window.last),
            firstTime: this.getTime(first),
            period: this.period,
            windowCount: window.last - window.first + 1
        };
    }

    // The longest part without a gap of the samples kept with a time from
    // tFrom to tTo, the first one if two are as long; undefined if there is no
    // sample. See LongestSamples.
    getLongestSamples(
        tFrom: number,
        tTo: number,
        maxCount: number
    ): LongestSamples | undefined {
        const window = this.getWindow(tFrom, tTo);
        if (!window) {
            return undefined;
        }
        let windowCount = 0;
        let partCount = 0;
        let partEnd = 0;
        // the number of the first sample after the last gap, of a sample
        let runStart = window.first;
        let number = window.first;
        const endRun = () => {
            const count = number - runStart;
            windowCount += count;
            if (count > partCount) {
                partCount = count;
                partEnd = number;
            }
        };
        const data = this.data;
        for (const [begin, end] of this.getDataParts(
            window.first,
            window.last
        )) {
            for (let index = begin; index < end; index++, number++) {
                const value = data[index];
                if (value != value) {
                    endRun();
                    runStart = number + 1;
                }
            }
        }
        endRun();
        if (partCount == 0) {
            return undefined;
        }
        const first = partEnd - Math.min(partCount, maxCount);
        return {
            values: this.copyValues(first, partEnd - 1),
            firstTime: this.getTime(first),
            period: this.period,
            partCount,
            windowCount
        };
    }

    // the values of the samples kept from number first to last
    private copyValues(first: number, last: number) {
        const values = new Float32Array(last - first + 1);
        let offset = 0;
        for (const [begin, end] of this.getDataParts(first, last)) {
            values.set(this.data.subarray(begin, end), offset);
            offset += end - begin;
        }
        return values;
    }

    // the values of the samples shown at the times start + i * step, i from
    // 0 to count - 1 (see getNumberAt), NaN outside the samples
    getValuesAt(start: number, step: number, count: number, steps: boolean) {
        const values = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            const number = this.getNumberAt(start + i * step, steps);
            values[i] = isNaN(number) ? NaN : this.getByNumber(number);
        }
        return values;
    }
}
