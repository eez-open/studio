// Tests of the times of the scope samples (FRAME_SAMPLES_TIME of the BB3+
// push port; packages/instrument/window/waveform/ui/sample-buffer.ts SampleClock and
// SampleBuffer.addTime, run as TypeScript by Node 23.6+):
//     node --test "tests/bb3plus/*.test.mjs"
//
// A made up instrument: the true time of the events, the BB3+ clock (true
// time + BB3_OFFSET), the arrival of the chunks on the PC (true time +
// PC_OFFSET + the latency of the source). Source A samples at 1 kSPS with a
// short latency, source B at a nominal 10 kSPS on a clock 2000 ppm fast
// with a longer latency, source C on a clock that wanders. A sync pulse every
// second gives where each stream was (its sample position) and the BB3+ time.

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    SampleBuffer,
    SampleClock
} from "../../packages/instrument/window/waveform/ui/sample-buffer.ts";

const BB3_OFFSET = 1000;
const PC_OFFSET = 50;

// a source: nominal and true seconds per sample, the true time of sample 0
// (its start), the latency of the chunks, samples per chunk
const A = { period: 1e-3, truePeriod: 1e-3, start: 0.3, latency: 0.001, chunk: 20 };
const B = { period: 1e-4, truePeriod: 1e-4 / 1.002, start: 0.7, latency: 0.005, chunk: 100 };

// Source C: 1 kSPS on a clock that wanders (as the ADC of the MIO168+): its
// samples are up to WANDER seconds early or late, over WANDER_PERIOD seconds.
const WANDER = 100e-6;
const WANDER_PERIOD = 10;
const C = {
    period: 1e-3,
    truePeriod: 1e-3,
    start: 0.3,
    latency: 0.002,
    chunk: 20,
    wander: p => WANDER * Math.sin((2 * Math.PI * p * 1e-3) / WANDER_PERIOD)
};

// the true time of the position p (sample n spans n to n + 1)
function positionTime(source, p) {
    return source.start + p * source.truePeriod + (source.wander ? source.wander(p) : 0);
}

// the position at the true time t
function timePosition(source, t) {
    let p = (t - source.start) / source.truePeriod;
    if (source.wander) {
        for (let i = 0; i < 5; i++) {
            const slope = (positionTime(source, p + 1) - positionTime(source, p - 1)) / 2;
            p -= (positionTime(source, p) - t) / slope;
        }
    }
    return p;
}

// the true time of the middle of sample n
function trueTime(source, n) {
    return positionTime(source, n + 0.5);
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
        const ready = positionTime(source, end);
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
            const sample = timePosition(source, pulse);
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

// the spread of the offsets of the samples first to last from their true
// times, the samples placed by getTime(n) or by place(n)
function offsetSpread(source, first, last, place) {
    let min = Infinity;
    let max = -Infinity;
    for (let n = first; n <= last; n++) {
        const offset = place(n) - trueTime(source, n);
        min = Math.min(min, offset);
        max = Math.max(max, offset);
    }
    return max - min;
}

test("sample times: a clock that wanders is followed from pulse to pulse", () => {
    for (const span of [100, 3]) {
        const c = makeBuffer(new SampleClock());
        c.setSpan(span);
        feed(c, C, { sample: 0, time: 0 }, 12.5);
        assert.ok(c.timed);
        // the samples kept from the first time to the last (at 12 s)
        const first = Math.max(Math.ceil(timePosition(C, 1)), Math.ceil(timePosition(C, 12.5 - span)));
        const last = Math.floor(timePosition(C, 12));
        const spread = offsetSpread(C, first, last, n => c.getTime(n));
        // a line between two times 1 s apart is at most W (2 pi / P)^2 / 8
        // off the wander (4.9 us), above it or below it
        assert.ok(spread < 1.1e-5, `span ${span}: ${spread * 1e6} us`);

        // one line through the first and the last time would be off by up to
        // the wander
        const a = c.getTime(first);
        const step = (c.getTime(last) - a) / (last - first);
        const lineSpread = offsetSpread(C, first, last, n => a + (n - first) * step);
        if (span == 100) {
            assert.ok(lineSpread > 5e-5, `one line: ${lineSpread * 1e6} us`);
        }
    }
});

test("sample times: the samples between two times stay as more times come", () => {
    const clock = new SampleClock();
    const c = makeBuffer(clock);
    const from = feed(c, C, { sample: 0, time: 0 }, 5.5);
    const numbers = [Math.ceil(timePosition(C, 1.2)), Math.floor(timePosition(C, 4.8))];
    const before = numbers.map(n => c.getTime(n) - clock.offset);
    feed(c, C, from, 9.5);
    numbers.forEach((n, i) => assert.ok(Math.abs(c.getTime(n) - clock.offset - before[i]) < 1e-12, `sample ${n}`));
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

// The numbers of source A as the pins (pin 9: high for 256 samples, low for 256), beside the same samples as values.
test("sample times: a pin has the state of a sample from its start to its end", () => {
    for (const withTimes of [true, false]) {
        const clock = new SampleClock();
        const a = makeBuffer(clock);
        const pins = makeBuffer(clock);
        pins.setBitField(true);
        for (const buffer of [a, pins]) {
            feed(buffer, A, { sample: 0, time: 0 }, 2.5, { withTimes });
            assert.equal(buffer.timed, withTimes);
        }
        const isNear = (time, expected) => assert.ok(Math.abs(time - expected) < 1e-9, `${time} ${expected}`);
        const n = 1280; // the pin rises
        isNear(pins.getTime(n), (a.getTime(n - 1) + a.getTime(n)) / 2);

        // where the pin changes a marker reads the new state, as the nearest value does
        const valueAt = (buffer, time, steps) => buffer.getSampleAt(time, steps).value;
        for (const [part, sample] of [[0.01, n], [0.49, n], [0.99, n], [-0.01, n - 1], [-0.99, n - 1]]) {
            const time = pins.getTime(n) + part * A.period;
            assert.deepEqual([valueAt(pins, time, true), valueAt(a, time, false)], [sample, sample], `${part}`);
        }

        // the line of a trigger on the pin is on its edge, on the values it is between the two samples
        const edge = pins.findCrossing(n - 100, true, 0.5, 8);
        isNear(edge.time, pins.getTime(n));
        assert.equal(edge.next, n + 1);
        isNear(a.findCrossing(n - 100, true, n - 0.5, -1).time, edge.time);
        const { times, values } = pins.getWindowBits(edge.time - 0.005, edge.time + 0.005, 1000);
        isNear(times[values.indexOf(n)], edge.time);

        // the newest sample goes on to its end
        const newest = pins.getNewestTime();
        const last = pins.getWindowBits(newest - 0.005, newest + 1, 1000);
        isNear(last.times.at(-1), newest + A.period);
        assert.ok(isNaN(last.values.at(-1)) && !isNaN(last.values.at(-2)));
    }
});
