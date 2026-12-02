// Tests of the times of the scope samples (FRAME_SAMPLES_TIME of the BB3+
// push port; packages/instrument/bb3plus/sample-buffer.ts SampleClock and
// SampleBuffer.addTime, run as TypeScript by Node 23.6+):
//     node --test "tests/bb3plus/*.test.mjs"
//
// A made up instrument: the true time of the events, the BB3+ clock (true
// time + BB3_OFFSET), the arrival of the chunks on the PC (true time +
// PC_OFFSET + the latency of the source). Source A samples at 1 kSPS with a
// short latency, source B at a nominal 10 kSPS on a clock 2000 ppm fast
// with a longer latency. A sync pulse every second gives where each stream
// was (its sample position) and the BB3+ time.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    SampleBuffer,
    SampleClock
} from "../../packages/instrument/bb3plus/sample-buffer.ts";

const BB3_OFFSET = 1000;
const PC_OFFSET = 50;

// a source: nominal and true seconds per sample, the true time of sample 0
// (its start), the latency of the chunks, samples per chunk
const A = { period: 1e-3, truePeriod: 1e-3, start: 0.3, latency: 0.001, chunk: 20 };
const B = { period: 1e-4, truePeriod: 1e-4 / 1.002, start: 0.7, latency: 0.005, chunk: 100 };

// the true time of the middle of sample n
function trueTime(source, n) {
    return source.start + (n + 0.5) * source.truePeriod;
}

function makeBuffer(clock) {
    const buffer = new SampleBuffer();
    buffer.clock = clock;
    buffer.setSpan(100);
    return buffer;
}

// The chunks of the source up to the true time "until", and the times of the
// sync pulses at 1 s, 2 s, ... of true time up to it (if withTimes), in the
// order they arrive. The latency of a chunk varies (up to 3 ms more).
function feed(buffer, source, from, until, { withTimes = true, generation = 1 } = {}) {
    const events = [];
    let n = from.sample;
    for (;;) {
        const end = n + source.chunk;
        const ready = source.start + end * source.truePeriod;
        if (ready > until) {
            break;
        }
        const jitter = (Math.sin(n * 0.37) + 1) * 0.0015;
        const values = new Float32Array(source.chunk).map((_, i) => n + i);
        events.push({ at: ready + PC_OFFSET + source.latency + jitter, chunk: { seq: n, values } });
        n = end;
    }
    if (withTimes) {
        // the pulses after the start of the source
        for (let pulse = Math.max(1, Math.ceil(from.time)); pulse <= until; pulse++) {
            const sample = (pulse - source.start) / source.truePeriod;
            // the time comes a little after the pulse
            events.push({ at: pulse + PC_OFFSET + 0.003, time: { sample, time: pulse + BB3_OFFSET } });
        }
    }
    events.sort((a, b) => a.at - b.at);
    for (const event of events) {
        if (event.chunk) {
            buffer.add(generation, event.chunk.seq, source.period, event.chunk.values, event.at);
        } else {
            buffer.addTime(generation, event.time.sample, event.time.time);
        }
    }
    return { sample: n, time: until };
}

test("sample times: two sources on their own clocks line up", () => {
    const clock = new SampleClock();
    const a = makeBuffer(clock);
    const b = makeBuffer(clock);
    feed(a, A, { sample: 0, time: 0 }, 5.5);
    feed(b, B, { sample: 0, time: 0 }, 5.5);
    assert.ok(a.timed && b.timed);

    // the same offset from the true time for every sample of both
    const offsetA = a.getTime(1000) - trueTime(A, 1000);
    for (const [buffer, source] of [
        [a, A],
        [b, B]
    ]) {
        for (const n of [10, 1000, 2500, Math.floor(5 / source.truePeriod) - 10]) {
            const offset = buffer.getTime(n) - trueTime(source, n);
            assert.ok(Math.abs(offset - offsetA) < 1e-9, `sample ${n}: ${offset - offsetA} s off`);
        }
    }
    // the axis is the PC time: the true time + PC_OFFSET + the shortest
    // latency of the chunks (A, the jitter adds up to 3 ms)
    assert.ok(offsetA >= PC_OFFSET + A.latency && offsetA < PC_OFFSET + A.latency + 1e-3, `offset ${offsetA}`);
});

test("sample times: placed by the arrival they don't line up", () => {
    const a = makeBuffer(new SampleClock());
    const b = makeBuffer(new SampleClock());
    feed(a, A, { sample: 0, time: 0 }, 5.5, { withTimes: false });
    feed(b, B, { sample: 0, time: 0 }, 5.5, { withTimes: false });
    assert.ok(!a.timed && !b.timed);
    const n = 1000;
    const m = Math.floor(5 / B.truePeriod) - 10;
    // the latencies differ and B drifts with its clock
    const offsetA = a.getTime(n) - trueTime(A, n);
    const offsetB = b.getTime(m) - trueTime(B, m);
    assert.ok(Math.abs(offsetB - offsetA) > 3e-3, `${offsetB - offsetA}`);
});

test("sample times: a capture keeps the times it had", () => {
    const clock = new SampleClock();
    const a = makeBuffer(clock);
    const from = feed(a, A, { sample: 0, time: 0 }, 3.5);
    const copy = a.copyWindow(a.getTime(1000), a.getTime(2000));
    const before = copy.getTime(1500);
    assert.equal(before, a.getTime(1500));
    // the clock moves on with the next chunks, the copy doesn't
    clock.addBound(clock.offset - 0.002, 1e9);
    feed(a, A, from, 4.5);
    assert.equal(copy.getTime(1500), before);
    assert.notEqual(a.getTime(1500), before);
});

test("sample times: one time is the line at the period", () => {
    const clock = new SampleClock();
    const b = makeBuffer(clock);
    feed(b, B, { sample: 0, time: 0 }, 1.5);
    assert.ok(b.timed);
    const n = Math.floor(1.2 / B.truePeriod);
    assert.ok(Math.abs(b.getTime(n + 1000) - b.getTime(n) - 1000 * B.period) < 1e-12);
});

test("sample times: a new generation needs its own times, one can come first", () => {
    const clock = new SampleClock();
    const a = makeBuffer(clock);
    feed(a, A, { sample: 0, time: 0 }, 2.5);
    assert.ok(a.timed);

    // the next generation (from 0 again at 3 s): the old times are of no use
    a.add(2, 0, A.period, new Float32Array(20), 3.02 + PC_OFFSET + A.latency);
    assert.ok(!a.timed);

    // the time of generation 3 before its first chunk
    const next = { ...A, start: 6 };
    a.addTime(3, (7 - next.start) / next.truePeriod, 7 + BB3_OFFSET);
    assert.ok(!a.timed);
    feed(a, next, { sample: 0, time: 6.5 }, 6.9, { withTimes: false, generation: 3 });
    assert.ok(a.timed);
    const n = 100;
    assert.ok(
        Math.abs(a.getTime(n) - trueTime(next, n) - (a.getTime(1500) - trueTime(next, 1500))) < 1e-9,
        "placed by the time that came first"
    );
});

test("sample times: cleared, the samples are placed by their arrival again", () => {
    const clock = new SampleClock();
    const a = makeBuffer(clock);
    feed(a, A, { sample: 0, time: 0 }, 2.5);
    assert.ok(a.timed);
    a.clearTimes();
    assert.ok(!a.timed);
    // t0 from the arrival: the newest sample at most at its arrival
    const newest = a.getNewestTime();
    assert.ok(Number.isFinite(newest));
});
