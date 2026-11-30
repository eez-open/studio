// Tests of the spectrum and the harmonics of the BB3+ scope
// (packages/instrument/bb3plus/spectrum.ts, run as TypeScript by Node 23.6+):
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    analyzeSpectrum,
    MAX_SPECTRUM_SAMPLES
} from "../../packages/instrument/bb3plus/spectrum.ts";

const WINDOWS = ["rectangular", "hann", "blackman-harris", "flat-top"];

// count samples at rate of the sum of the components (amplitude, frequency,
// phase of the sine in radians) and dc
function signal(rate, count, components, dc = 0, noise = 0) {
    const values = new Float32Array(count);
    let seed = 1;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    for (let i = 0; i < count; i++) {
        const t = i / rate;
        let value = dc;
        for (const [amplitude, frequency, phase = 0] of components) {
            value += amplitude * Math.sin(2 * Math.PI * frequency * t + phase);
        }
        if (noise) {
            // uniform, the RMS noise
            value += (random() - 0.5) * noise * Math.sqrt(12);
        }
        values[i] = value;
    }
    return values;
}

function analyze(values, rate, options = {}) {
    return analyzeSpectrum(values, 1 / rate, {
        window: "blackman-harris",
        method: "fft",
        harmonics: 40,
        fundamental: 0,
        ...options
    });
}

function near(actual, expected, tolerance, what) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `${what}: ${actual} instead of ${expected} (± ${tolerance})`
    );
}

// the phase of a sine relative to the fundamental sine, as the result
// shows it (of the cosines, degrees from -180 to 180)
function relativePhase(phase, number, phase1) {
    const cos = p => p - Math.PI / 2;
    let degrees = ((cos(phase) - number * cos(phase1)) * 180) / Math.PI;
    degrees = ((((degrees + 180) % 360) + 360) % 360) - 180;
    return degrees;
}

function phaseNear(actual, expected, tolerance, what) {
    let difference = Math.abs(actual - expected) % 360;
    difference = Math.min(difference, 360 - difference);
    assert.ok(
        difference <= tolerance,
        `${what}: ${actual}° instead of ${expected}° (± ${tolerance})`
    );
}

test("a sine on a bin: RMS, frequency, DC with every window", () => {
    // 50 Hz at 6400 SPS, 8192 samples: 64 whole periods
    const values = signal(6400, 8192, [[2, 50]], 1.5);
    for (const window of WINDOWS) {
        for (const method of ["fft", "sync"]) {
            const result = analyze(values, 6400, { window, method });
            const what = `${window} ${method}`;
            near(result.fundamental, 50, 1e-6, `${what} fundamental`);
            near(result.harmonics[0].rms, Math.SQRT1_2 * 2, 1e-4, what);
            near(result.dc, 1.5, 1e-4, `${what} DC`);
            near(result.thd, 0, 0.01, `${what} THD`);
        }
    }
});

test("a sine between the bins: exact RMS and frequency", () => {
    // 50.37 Hz at 10 kSPS, 10300 samples: 51.88 periods
    const values = signal(10000, 10300, [[1, 50.37, 0.3]]);
    for (const window of ["hann", "blackman-harris", "flat-top"]) {
        for (const method of ["fft", "sync"]) {
            const result = analyze(values, 10000, { window, method });
            const what = `${window} ${method}`;
            near(result.fundamental, 50.37, 1e-5, `${what} fundamental`);
            near(result.harmonics[0].rms, Math.SQRT1_2, 2e-4, what);
        }
    }
    // the peak of the spectrum: exact only with the flat top
    const flatTop = analyze(values, 10000, { window: "flat-top" });
    let peak = 0;
    for (const rms of flatTop.rms) {
        peak = Math.max(peak, rms);
    }
    near(peak, Math.SQRT1_2, Math.SQRT1_2 * 0.002, "flat top peak");
});

test("harmonics: percent, phase, THD with both methods", () => {
    const f = 49.83;
    const components = [
        [1, f],
        [0.1, 3 * f, 0.5],
        [0.05, 5 * f, -1],
        [0.01, 7 * f, 2],
        [0.002, 2 * f, 1]
    ];
    const values = signal(16000, 40000, components, 0.2);
    const thd = Math.sqrt(0.1 ** 2 + 0.05 ** 2 + 0.01 ** 2 + 0.002 ** 2) * 100;
    // THD+N with Hann: the leakage of the fundamental out of its lobe adds
    // ~2 % (Blackman-Harris and the flat top have none)
    for (const [window, method, tolerance, thdNTolerance] of [
        ["blackman-harris", "fft", 0.01, 0.02],
        ["flat-top", "fft", 0.01, 0.02],
        ["hann", "fft", 0.02, 0.3],
        ["blackman-harris", "sync", 0.002, 0.004]
    ]) {
        const result = analyze(values, 16000, { window, method });
        const what = `${window} ${method}`;
        near(result.fundamental, f, 1e-5, `${what} fundamental`);
        const percent = number => result.harmonics[number - 1].percent;
        near(percent(1), 100, 1e-9, `${what} H1`);
        near(percent(2), 0.2, tolerance, `${what} H2`);
        near(percent(3), 10, tolerance, `${what} H3`);
        near(percent(4), 0, tolerance, `${what} H4`);
        near(percent(5), 5, tolerance, `${what} H5`);
        near(percent(7), 1, tolerance, `${what} H7`);
        near(result.thd, thd, tolerance, `${what} THD`);
        near(result.thdN, thd, thdNTolerance, `${what} THD+N`);
        for (const [amplitude, frequency, phase = 0] of components.slice(1)) {
            const number = Math.round(frequency / f);
            phaseNear(
                result.harmonics[number - 1].phase,
                relativePhase(phase, number, 0),
                method == "sync" ? 0.2 : 1,
                `${what} H${number} phase (${amplitude})`
            );
        }
        phaseNear(result.harmonics[0].phase, 0, 1e-9, `${what} H1 phase`);
    }
});

test("a square wave: the odd harmonics 1/n", () => {
    // band limited: the odd harmonics below the Nyquist frequency
    const f = 100.3;
    const components = [];
    for (let n = 1; n * f < 32000 / 2; n += 2) {
        components.push([4 / Math.PI / n, n * f]);
    }
    const values = signal(32000, 32000, components);
    for (const method of ["fft", "sync"]) {
        const result = analyze(values, 32000, {
            method,
            window: "flat-top"
        });
        for (let n = 1; n <= 39; n++) {
            near(
                result.harmonics[n - 1].percent,
                n % 2 == 1 ? 100 / n : 0,
                0.02,
                `${method} H${n}`
            );
        }
    }
});

test("harmonics at or above half the sample rate are not measured", () => {
    // 1 kHz at 16 kSPS: H8 is at 8 kHz
    const values = signal(16000, 16000, [[1, 1000]]);
    for (const method of ["fft", "sync"]) {
        const result = analyze(values, 16000, { method });
        assert.equal(result.harmonics.length, 40);
        assert.ok(isFinite(result.harmonics[6].rms), `${method} H7`);
        for (const harmonic of result.harmonics.slice(7)) {
            assert.ok(isNaN(harmonic.rms), `${method} H${harmonic.number}`);
        }
        assert.ok(isFinite(result.thd));
    }
});

test("the fundamental given: the peak near it, not the strongest one", () => {
    const values = signal(10000, 10000, [
        [0.2, 50],
        [1, 150]
    ]);
    near(analyze(values, 10000).fundamental, 150, 1e-6, "auto");
    const result = analyze(values, 10000, { fundamental: 52 });
    near(result.fundamental, 50, 1e-6, "given");
    near(result.harmonics[2].percent, 500, 0.1, "H3");
    // nothing near it
    const none = analyze(values, 10000, { fundamental: 300 });
    assert.ok(isNaN(none.fundamental));
    assert.match(none.warning, /No peak/);
});

test("noise has no fundamental", () => {
    const values = signal(10000, 10000, [], 1, 0.1);
    const result = analyze(values, 10000);
    assert.ok(isNaN(result.fundamental));
    assert.equal(result.harmonics.length, 0);
    assert.match(result.warning, /No fundamental/);
    near(result.acRms, 0.1, 0.005, "AC RMS");
});

// The noise in the bins of the harmonics adds to them: with FFT a lobe of 13
// bins around each of the 39 harmonics (~3 % more THD here), with
// Synchronous much less.
test("noise: THD+N above THD", () => {
    const values = signal(
        10000,
        20000,
        [
            [1, 50],
            [0.01, 100]
        ],
        0,
        0.01
    );
    for (const [method, tolerance] of [
        ["fft", 0.05],
        ["sync", 0.01]
    ]) {
        const result = analyze(values, 10000, { method });
        near(result.thd, 1, tolerance, `${method} THD`);
        // the noise is 0.01 / 0.707 = 1.41 % of the fundamental
        near(result.thdN, Math.hypot(1, 1.414), 0.05, `${method} THD+N`);
    }
});

test("a gap: only the samples after it", () => {
    const values = signal(10000, 20000, [[1, 50]]);
    values[5000] = NaN;
    const result = analyze(values, 10000);
    assert.equal(result.samplesInWindow, 20000);
    assert.equal(result.samplesUsed, 20000 - 5001);
    assert.equal(result.gap, true);
    near(result.harmonics[0].rms, Math.SQRT1_2, 1e-4, "H1");
    // a gap as the newest sample: too few
    values[19995] = NaN;
    assert.equal(analyze(values, 10000), undefined);
});

test("too few periods for the window: a warning", () => {
    // 5.3 periods, Blackman-Harris needs 8
    const values = signal(10000, 1060, [[1, 50]]);
    const result = analyze(values, 10000);
    assert.match(result.warning, /at least 8 periods/);
    const sync = analyze(values, 10000, { method: "sync" });
    assert.equal(sync.warning, undefined);
    // the whole periods: 5 fit, 4 can start nearer to a sample
    assert.ok(
        sync.periods == 4 || sync.periods == 5,
        `${sync.periods} periods`
    );
    near(sync.harmonics[0].rms, Math.SQRT1_2, 0.002, "sync H1");
});

test("the newest MAX_SPECTRUM_SAMPLES samples, small harmonics", () => {
    const f = 50.02;
    const values = signal(64000, 300000, [
        [1, f],
        [0.001, 2 * f],
        [0.0003, 39 * f]
    ]);
    for (const method of ["fft", "sync"]) {
        analyze(values, 64000, { method });
        // again: as while the scope runs (the window values are kept)
        const start = performance.now();
        const result = analyze(values, 64000, { method });
        const time = performance.now() - start;
        assert.equal(result.samplesUsed, MAX_SPECTRUM_SAMPLES);
        assert.equal(result.fftSize, MAX_SPECTRUM_SAMPLES);
        near(result.harmonics[1].percent, 0.1, 0.002, `${method} H2`);
        near(result.harmonics[38].percent, 0.03, 0.002, `${method} H39`);
        near(result.harmonics[2].percent, 0, 0.002, `${method} H3`);
        console.log(
            `${method}: ${result.samplesUsed} samples in ${time.toFixed(1)} ms`
        );
    }
});

// Sharp edges (a sampled square wave, not band limited): Synchronous starts
// its whole periods (nearly) at a sample, else the line between the two
// samples across an edge shows as even harmonics.
test("a sampled square wave: no even harmonics with Synchronous", () => {
    for (const [rate, f, count] of [
        [10240, 50, 10240],
        [10000, 49.83, 10000],
        [16000, 50.02, 40000]
    ]) {
        const values = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            values[i] = 10 + (((i * f) / rate + 0.13) % 1 < 0.5 ? 1 : -1);
        }
        const result = analyze(values, rate, { method: "sync" });
        const what = `${f} Hz at ${rate} SPS`;
        near(result.harmonics[0].rms, (4 / Math.PI) * Math.SQRT1_2, 1e-4, what);
        near(result.harmonics[2].percent, 100 / 3, 0.01, `${what} H3`);
        for (const number of [2, 4, 6]) {
            near(
                result.harmonics[number - 1].percent,
                0,
                0.001,
                `${what} H${number}`
            );
        }
    }
});
