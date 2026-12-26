// Tests of the pins of a bit field in the scope samples
// (packages/instrument/window/waveform/ui/sample-buffer.ts getWindowBits, run as
// TypeScript by Node 23.6+), and of the measurements:
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import { SampleBuffer, measureParts } from "../../packages/instrument/window/waveform/ui/sample-buffer.ts";

const PERIOD = 1e-3;

// a pseudo-random generator (the same values at each run)
function random(seed) {
    let state = seed;
    return () => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
}

// The states of 8 pins: pin 1 toggles at each sample, pins 2 - 4 count, pin
// 5 is always high, pin 6 always low, pins 7 and 8 hold random states for
// random lengths (a few samples to thousands).
function makeValues(count, seed) {
    const next = random(seed);
    const values = new Float32Array(count);
    let held = 0;
    let left = 0;
    for (let n = 0; n < count; n++) {
        if (left == 0) {
            held = Math.floor(next() * 4);
            left = 1 + Math.floor(Math.pow(next(), 3) * 5000);
        }
        left--;
        values[n] = (n & 1) | (((n >> 1) & 7) << 1) | (1 << 4) | (held << 6);
    }
    return values;
}

// a buffer of a bit field with the values from the sample number 0, a gap
// of gapCount samples after gapAt
function makeBuffer(values, { bitField = true, gapAt = -1, gapCount = 0 } = {}) {
    const buffer = new SampleBuffer();
    buffer.setSpan(1000);
    buffer.setBitField(bitField);
    const parts =
        gapAt >= 0
            ? [
                  [0, values.subarray(0, gapAt)],
                  [gapAt + gapCount, values.subarray(gapAt)]
              ]
            : [[0, values]];
    for (const [seq, part] of parts) {
        // chunks of 100 samples, arriving after their newest sample
        for (let i = 0; i < part.length; i += 100) {
            const chunk = part.subarray(i, i + 100);
            buffer.add(1, seq + i, PERIOD, chunk, 10 + (seq + i + chunk.length) * PERIOD);
        }
    }
    return buffer;
}

// The ands, the ors, the minimums and the maximums of each column of
// getWindowBits from the samples one by one (NaN for a column of only NaN),
// the columns from the times getWindowBits gives (each from its boundary to
// the next one).
function bruteForceColumns(buffer, tFrom, tTo, times) {
    const samples = buffer.getSamples(tFrom, tTo);
    const t0 = buffer.getTime(0);
    const last = samples.first + samples.values.length - 1;
    const boundary = time => Math.ceil((time - t0) / PERIOD - 1e-6);
    const ands = [];
    const ors = [];
    const mins = [];
    const maxs = [];
    for (let j = 0; j < times.length; j++) {
        const begin = Math.max(samples.first, boundary(times[j]));
        const end =
            j + 1 < times.length ? Math.min(last + 1, boundary(times[j + 1])) : last + 1;
        let and = -1;
        let or = 0;
        let min = Infinity;
        let max = -Infinity;
        let any = false;
        for (let number = begin; number < end; number++) {
            const value = samples.values[number - samples.first];
            if (value == value) {
                and &= value | 0;
                or |= value | 0;
                min = Math.min(min, value);
                max = Math.max(max, value);
                any = true;
            }
        }
        ands.push(any ? and : NaN);
        ors.push(any ? or : NaN);
        mins.push(any ? min : NaN);
        maxs.push(any ? max : NaN);
    }
    return { ands, ors, mins, maxs };
}

function assertColumns(buffer, tFrom, tTo, pixels) {
    const points = buffer.getWindowBits(tFrom, tTo, pixels);
    assert.equal(points.envelope, true);
    assert.equal(points.ands.length, points.times.length);
    assert.equal(points.ors.length, points.times.length);
    const expected = bruteForceColumns(buffer, tFrom, tTo, points.times);
    assert.deepEqual(points.ands, expected.ands);
    assert.deepEqual(points.ors, expected.ors);
    return points;
}

test("bit field: the bits of the pixel columns are the bits of their samples", () => {
    const values = makeValues(200000, 1);
    const buffer = makeBuffer(values);
    const tFrom = buffer.getOldestTime();
    const tTo = buffer.getNewestTime();
    // whole and fractional samples per column, columns from the smallest
    // blocks to many of the largest ones
    for (const pixels of [3, 7, 333, 1000, 4096, 40000]) {
        assertColumns(buffer, tFrom, tTo, pixels);
    }
    // a part of the samples (the columns start at fixed sample numbers)
    assertColumns(buffer, tFrom + 12.3456, tFrom + 98.7654, 517);
});

test("bit field: the pins in the columns: low, high, changing", () => {
    const buffer = makeBuffer(makeValues(100000, 2));
    const points = buffer.getWindowBits(buffer.getOldestTime(), buffer.getNewestTime(), 500);
    // (not the first and the last column: a part of a column, maybe a
    // single sample)
    for (let j = 1; j < points.times.length - 1; j++) {
        const and = points.ands[j];
        const or = points.ors[j];
        // pin 1 changes in each column, pin 5 is high, pin 6 low
        assert.equal((and >> 0) & 1, 0);
        assert.equal((or >> 0) & 1, 1);
        assert.equal((and >> 4) & 1, 1);
        assert.equal((or >> 5) & 1, 0);
        // a bit set in all the samples is set in one of them
        assert.equal(and & ~or, 0);
    }
});

test("bit field: a gap is a NaN column, its samples aren't in the bits", () => {
    const values = makeValues(100000, 3);
    const buffer = makeBuffer(values, { gapAt: 40000, gapCount: 20000 });
    const tFrom = buffer.getOldestTime();
    const tTo = buffer.getNewestTime();
    const points = assertColumns(buffer, tFrom, tTo, 600);
    const gaps = points.ands.filter(and => isNaN(and)).length;
    // 20000 of 120000 samples: about 100 of 600 columns
    assert.ok(gaps >= 98 && gaps <= 101, `${gaps} gap columns`);
    assert.equal(
        points.ors.filter(or => isNaN(or)).length,
        gaps,
        "the ands and the ors have the same gaps"
    );
});

test("bit field: the columns again come from the cache, the same", () => {
    const buffer = makeBuffer(makeValues(100000, 4));
    const tFrom = buffer.getOldestTime();
    const tTo = buffer.getNewestTime();
    const first = buffer.getWindowBits(tFrom, tTo, 777);
    const second = buffer.getWindowBits(tFrom, tTo, 777);
    assert.deepEqual(second, first);
    // the min and the max of the same buffer still right (the same cache)
    const envelope = buffer.getWindowPoints(tFrom, tTo, 777);
    assert.equal(envelope.envelope, true);
    assert.deepEqual(buffer.getWindowBits(tFrom, tTo, 777), first);
});

test("bit field: set after the samples came, the same columns", () => {
    const values = makeValues(100000, 5);
    const before = makeBuffer(values);
    const after = makeBuffer(values, { bitField: false });
    after.setBitField(true);
    const tFrom = before.getOldestTime();
    const tTo = before.getNewestTime();
    const { times, ...columns } = after.getWindowBits(tFrom, tTo, 900);
    const { times: expectedTimes, ...expected } = before.getWindowBits(tFrom, tTo, 900);
    assert.deepEqual(columns, expected);
    assert.equal(times.length, expectedTimes.length);
    assert.ok(times.every((time, i) => Math.abs(time - expectedTimes[i]) < 1e-9));
    assertColumns(after, tFrom, tTo, 900);
});

test("bit field: a capture of the trigger keeps the bits", () => {
    const buffer = makeBuffer(makeValues(100000, 6));
    const tFrom = buffer.getOldestTime() + 20;
    const tTo = tFrom + 50;
    const copy = buffer.copyWindow(tFrom, tTo);
    assertColumns(copy, tFrom, tTo, 400);
    assert.deepEqual(copy.getWindowBits(tFrom, tTo, 400), buffer.getWindowBits(tFrom, tTo, 400));
});

test("bit field: a buffer that wraps, chunks of any size, the same columns", () => {
    const values = makeValues(150000, 8);
    const next = random(9);
    const buffer = new SampleBuffer();
    // 30 s: the newest 30000 samples kept
    buffer.setSpan(30);
    buffer.setBitField(true);
    // chunks of 1 to 3000 samples, one longer than the whole buffer, a gap
    // of 5000 samples before the sample 140000
    const GAP_AT = 140000;
    const GAP = 5000;
    const numberOf = i => (i < GAP_AT ? i : i + GAP);
    let long = false;
    for (let i = 0; i < values.length; ) {
        let length = 1 + Math.floor(next() * 3000);
        if (!long && i >= 100000) {
            length = 40000;
            long = true;
        }
        length = Math.min(length, values.length - i, i < GAP_AT ? GAP_AT - i : Infinity);
        const seq = numberOf(i);
        buffer.add(1, seq, PERIOD, values.subarray(i, i + length), 10 + (seq + length) * PERIOD);
        i += length;
    }

    // the newest samples, NaN in the gap
    const samples = buffer.getSamples(buffer.getOldestTime(), buffer.getNewestTime());
    assert.ok(samples.values.length >= 30000, `${samples.values.length} samples`);
    const expected = [];
    for (let k = 0; k < samples.values.length; k++) {
        const number = samples.first + k;
        expected.push(
            number < GAP_AT ? values[number] : number < GAP_AT + GAP ? NaN : values[number - GAP]
        );
    }
    assert.equal(samples.first + samples.values.length, values.length + GAP);
    assert.deepEqual(Array.from(samples.values), expected);

    const tFrom = buffer.getOldestTime();
    const tTo = buffer.getNewestTime();
    for (const pixels of [3, 333, 1000, 4096]) {
        const { times } = assertColumns(buffer, tFrom, tTo, pixels);
        // the minimums and the maximums of the same columns, a gap is a
        // single NaN point
        const { mins, maxs } = bruteForceColumns(buffer, tFrom, tTo, times);
        const points = buffer.getWindowPoints(tFrom, tTo, pixels);
        assert.equal(points.envelope, true);
        assert.deepEqual(
            points.values,
            mins.flatMap((min, j) => (isNaN(min) ? [NaN] : [min, maxs[j]]))
        );
    }
});

test("bit field: few samples are the samples, not columns", () => {
    const values = makeValues(1000, 7);
    const buffer = makeBuffer(values);
    // the samples 100 - 199
    const tFrom = buffer.getTime(99.5);
    const tTo = buffer.getTime(199.5);
    const points = buffer.getWindowBits(tFrom, tTo, 500);
    assert.equal(points.envelope, false);
    // with the sample before and after the window
    assert.equal(points.values.length, 102);
    assert.deepEqual(points.values, Array.from(values.subarray(99, 201)));
    assert.deepEqual(points.ands, []);
});

test("measurements: pulses up and down from a noisy middle", () => {
    // as the current of a rectifier: 50 Hz, 200 samples in a period
    const next = random(3);
    const values = Float32Array.from({ length: 10000 }, (_, n) => {
        const sine = Math.sin((2 * Math.PI * n) / 200);
        return Math.sign(sine) * Math.max(Math.abs(sine) - 0.8, 0) + (next() - 0.5) * 0.002;
    });
    const buffer = new SampleBuffer();
    buffer.setSpan(10);
    buffer.add(1, 0, 1e-4, values, 1);
    const stats = buffer.getStats(-1e9, 1e9, { levels: true, edges: true });
    assert.equal(stats.top, stats.max);
    assert.equal(stats.base, stats.min);
    assert.ok(Math.abs(stats.frequency - 50) < 0.1, `${stats.frequency}`);
});

test("measurements: a sine with a few samples in each period has no flat top", () => {
    for (const samplesInPeriod of [8, 10, 16, 20, 32, 40, 64, 100]) {
        const values = Float32Array.from({ length: 4000 }, (_, n) =>
            Math.sin((2 * Math.PI * (n + 0.3)) / samplesInPeriod)
        );
        const buffer = new SampleBuffer();
        buffer.setSpan(10);
        buffer.add(1, 0, 1e-3, values, 1);
        const stats = buffer.getStats(-1e9, 1e9, { levels: true, edges: true });
        const text = `${samplesInPeriod}: ${stats.base} - ${stats.top}, ${stats.positiveDuty} %`;
        assert.ok(stats.max - stats.top < 0.06 && stats.base - stats.min < 0.06, text);
        assert.ok(Math.abs(stats.positiveDuty - 50) < 1.5, text);
    }
});

// 50 samples each, from the first sample of high on
const makeSquare = (count, low, high) => Float32Array.from({ length: count }, (_, i) => (Math.floor(i / 50) % 2 ? low : high));

function assertNear(value, expected, tolerance = 1e-9) {
    assert.ok(Math.abs(value - expected) <= tolerance, `${value} instead of ${expected}`);
}

test("measurements: of all parts, also over gaps and with other periods", () => {
    const load = (values, period) => {
        const buffer = new SampleBuffer();
        buffer.load(values, period, 0, false);
        return buffer.getMeasuredPart(-1, 1e9);
    };
    const options = { levels: true, edges: true };

    // The second part is as long, but has only a tenth of the samples (as in analysis_test.cpp of BB3+).
    let stats = measureParts([load(makeSquare(1000, 1, 3), 1e-4), load(new Float32Array(100).fill(5), 1e-3)], options);
    assert.deepEqual([stats.count, stats.min, stats.max, stats.top], [1100, 1, 5, 5]);
    assertNear(stats.mean, 3.5);
    assertNear(stats.integral, 3.5 * 0.2);
    assertNear(stats.rms, Math.sqrt((1 + 9 + 25 + 25) / 4));
    assertNear(stats.acRms, Math.sqrt((1 + 9 + 25 + 25) / 4 - 3.5 * 3.5));
    assertNear(stats.base, 1, 1e-2);

    // the edges of all the parts, but not over a gap
    const square = makeSquare(1000, 1, 3);
    stats = measureParts([load(square, 1e-4), load(square, 1e-4), load(Float32Array.from([1, 1, 3, 3, 1, 1]), 1e-4)], options);
    assert.equal(stats.count, 2006);
    assertNear(stats.period, 100e-4);
    assertNear(stats.positiveWidth, ((2 * 9 * 50 + 2) / 19) * 1e-4);
    square[525] = NaN;
    stats = measureParts([load(square, 1e-4)], options);
    assert.equal(stats.count, 999);
    assertNear(stats.period, 100e-4);
    assertNear(stats.positiveWidth, 50e-4);

    assert.equal(measureParts([], options), undefined);
    assert.equal(load(new Float32Array(10).fill(NaN), 1), undefined);
});

test("the longest part without a gap", () => {
    // 0 - 99, a gap of 10, 110 - 359, a gap of 40, 400 - 599 and 3 more parts as long as the longest one
    const values = Float32Array.from({ length: 1700 }, (_, i) => i);
    for (const [from, to] of [[100, 110], [360, 400], [600, 601], [851, 860], [1110, 1111], [1361, 1362]]) {
        values.fill(NaN, from, to);
    }
    const check = (buffer, tFrom, tTo, maxCount, first, count, partCount, windowCount) => {
        const samples = buffer.getLongestSamples(tFrom, tTo, maxCount);
        assert.deepEqual([samples.values[0], samples.values.length, samples.partCount, samples.windowCount], [first, count, partCount, windowCount]);
        assert.ok(samples.values.every((value, i) => value == first + i));
        assert.equal(samples.period, 0.5);
        assertNear(samples.firstTime, buffer.getOldestTime() + (first - firstKept) * 0.5, 1e-6);
    };
    let firstKept = 0;
    const buffer = new SampleBuffer();
    buffer.load(values, 0.5, 100, false);
    const at = number => 100 + number * 0.5;
    check(buffer, 0, at(598), 1000, 110, 250, 250, 100 + 250 + 199);
    check(buffer, 0, at(598), 100, 260, 100, 250, 549);
    // the first one of the same length
    check(buffer, 0, at(850), 1000, 110, 250, 250, 100 + 250 + 200 + 250);
    check(buffer, at(400), at(1360), 1000, 601, 250, 250, 200 + 3 * 250);
    // the window ends in a part
    check(buffer, at(50), at(150), 1000, 50, 50, 50, 50 + 41);
    check(buffer, at(1300), at(1699), 1000, 1362, 338, 338, 61 + 338);
    assert.equal(buffer.getLongestSamples(at(100), at(109), 10), undefined);
    assert.equal(buffer.getLongestSamples(0, at(-1), 10), undefined);

    // of a running scope: the ring of the samples has started again
    const ring = new SampleBuffer();
    ring.setSpan(400);
    for (let i = 0; i < 1700; i += 100) {
        ring.add(1, i, 0.5, values.subarray(i, i + 100), 100 + i * 0.5);
    }
    assert.ok(ring.size < 1000 && ring.size > 700, `${ring.size}`);
    firstKept = 1700 - ring.size;
    check(ring, -1e9, 1e9, 1000, 1362, 338, 338, values.slice(firstKept).filter(value => !isNaN(value)).length);
    check(ring, -1e9, 1e9, 10, 1690, 10, 338, values.slice(firstKept).filter(value => !isNaN(value)).length);
});
