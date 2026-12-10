// Tests of the spectrum and the harmonics of the BB3+ scope
// (packages/instrument/window/waveform/ui/spectrum.ts, spectrum-average.ts,
// spectrum-limits.ts, run as TypeScript by Node 23.6+):
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    analyzeSpectrum,
    thdOfTotal,
    MAX_SPECTRUM_SAMPLES
} from "../../packages/instrument/window/waveform/ui/spectrum.ts";
import { SpectrumAverager } from "../../packages/instrument/window/waveform/ui/spectrum-average.ts";
import {
    getClassALimit,
    getClassLimits,
    checkLimits
} from "../../packages/instrument/window/waveform/ui/spectrum-limits.ts";

const WINDOWS = ["rectangular", "hann", "blackman-harris", "flat-top"];

// count samples at rate of the sum of the components (amplitude, frequency,
// phase of the sine in radians) and dc, the RMS of the noise (another seed:
// other noise)
function signal(rate, count, components, dc = 0, noise = 0, seed = 1) {
    const values = new Float32Array(count);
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

// IEC 61000-4-7 at 50 Hz: windows of 10 periods, bins 5 Hz apart. 155 Hz is
// in the subgroup and in the group of H3, 165 Hz only in its group.
test("IEC 61000-4-7: harmonic, subgroup, group at 50 Hz", () => {
    const values = signal(10000, 30000, [
        [1, 50],
        [0.1, 150, 0.5],
        [0.05, 155],
        [0.05, 165]
    ]);
    for (const [iecValue, h3] of [
        ["harmonic", 10],
        ["subgroup", Math.hypot(10, 5)],
        ["group", Math.hypot(10, 5, 5)]
    ]) {
        const result = analyze(values, 10000, { method: "iec", iecValue });
        assert.equal(result.periods, 10, iecValue);
        assert.equal(result.windows, 14, iecValue);
        near(result.harmonics[0].rms, Math.SQRT1_2, 1e-5, `${iecValue} H1`);
        near(result.harmonics[2].percent, h3, 1e-3, `${iecValue} H3`);
        near(result.thd, h3, 1e-3, `${iecValue} THD`);
        // the interharmonics are distortion and noise
        near(result.thdN, Math.hypot(10, 5, 5), 1e-3, `${iecValue} THD+N`);
        phaseNear(
            result.harmonics[2].phase,
            relativePhase(0.5, 3, 0),
            0.05,
            `${iecValue} H3 phase`
        );
    }
});

// At 60 Hz windows of 12 periods: a group goes 6 bins (30 Hz) each way, the
// bins at 6 count half (in both groups next to them).
test("IEC 61000-4-7: groups at 60 Hz share the bin half way", () => {
    const values = signal(12000, 36000, [
        [1, 60],
        [0.1, 180],
        [0.05, 210]
    ]);
    const result = analyze(values, 12000, { method: "iec", iecValue: "group" });
    assert.equal(result.periods, 12);
    near(result.harmonics[2].percent, Math.sqrt(100 + 25 / 2), 1e-3, "H3");
    near(result.harmonics[3].percent, Math.sqrt(25 / 2), 1e-3, "H4");
});

test("IEC 61000-4-7: less than one window", () => {
    // 150 ms of 50 Hz
    const result = analyze(signal(10000, 1500, [[1, 50]]), 10000, {
        method: "iec"
    });
    assert.equal(result.harmonics.length, 0);
    assert.match(result.warning, /one IEC window/);
});

test("THD relative to the total (THD-R)", () => {
    near(thdOfTotal(10), 100 / Math.sqrt(101), 1e-9, "10 %");
    near(thdOfTotal(100), 100 / Math.SQRT2, 1e-9, "100 %");
    near(thdOfTotal(0), 0, 1e-12, "0 %");
});

// the power of the bins from the bin to the end, away from the sine
function noiseFloor(result, from) {
    const levels = [];
    for (let k = from; k < result.rms.length; k++) {
        levels.push(20 * Math.log10(result.rms[k]));
    }
    const mean = levels.reduce((sum, level) => sum + level, 0) / levels.length;
    const sd = Math.sqrt(
        levels.reduce((sum, level) => sum + (level - mean) ** 2, 0) /
            levels.length
    );
    return { mean, sd };
}

test("averaging the noise: a smooth floor at the same level", () => {
    const averager = new SpectrumAverager();
    let single;
    let averaged;
    for (let seed = 1; seed <= 16; seed++) {
        const result = analyze(
            signal(10000, 8192, [[1, 50]], 0, 0.01, seed),
            10000
        );
        single ??= result;
        averaged = averager.add(result, "exp", 16);
    }
    assert.equal(averager.count, 16);
    // from 500 Hz: away from the sine
    const from = Math.ceil(500 / single.binWidth);
    const one = noiseFloor(single, from);
    const many = noiseFloor(averaged, from);
    // 16 averages: about 4 times less spread; the power the same (the mean
    // of the dB of one is 2.5 dB under the dB of the mean power)
    assert.ok(many.sd < one.sd / 3, `spread ${many.sd} vs ${one.sd}`);
    near(many.mean - one.mean, 2.5, 1, "level");
    near(averaged.harmonics[0].rms, Math.SQRT1_2, 1e-3, "H1");
});

test("exponential and linear averages, peak hold", () => {
    const one = analyze(signal(10000, 10000, [[1, 50]]), 10000);
    const two = analyze(signal(10000, 10000, [[2, 50]]), 10000);
    // the first ones weigh the same: the RMS of 0.707 and 1.414
    for (const mode of ["exp", "linear"]) {
        const averager = new SpectrumAverager();
        averager.add(one, mode, 4);
        const result = averager.add(two, mode, 4);
        near(result.harmonics[0].rms, Math.sqrt(1.25), 1e-6, mode);
        near(result.totalRms, Math.sqrt(1.25), 1e-4, `${mode} RMS`);
    }
    // count 2: linear forgets one after two more, exponential not
    const linear = new SpectrumAverager();
    const exp = new SpectrumAverager();
    let linearResult;
    let expResult;
    for (const result of [one, two, two]) {
        linearResult = linear.add(result, "linear", 2);
        expResult = exp.add(result, "exp", 2);
    }
    near(linearResult.harmonics[0].rms, Math.SQRT2, 1e-6, "linear");
    near(expResult.harmonics[0].rms, Math.sqrt(1.625), 1e-6, "exp");
    // peak hold: the highest bins, the harmonics of the newest
    const peak = new SpectrumAverager();
    peak.add(one, "peak", 0);
    peak.add(two, "peak", 0);
    const held = peak.add(one, "peak", 0);
    assert.equal(peak.count, 3);
    near(Math.max(...held.rms), Math.max(...two.rms), 1e-6, "peak");
    near(held.harmonics[0].rms, Math.SQRT1_2, 1e-6, "peak harmonics");
});

test("averaging starts again when the bins change, keeps the harmonics", () => {
    const averager = new SpectrumAverager();
    averager.add(analyze(signal(10000, 10000, [[1, 50]]), 10000), "exp", 16);
    averager.add(analyze(signal(10000, 10000, [[1, 50]]), 10000), "exp", 16);
    assert.equal(averager.count, 2);
    // another FFT size
    averager.add(analyze(signal(10000, 20000, [[1, 50]]), 10000), "exp", 16);
    assert.equal(averager.count, 1);
    // no fundamental in the newest: the averaged harmonics stay
    const result = averager.add(
        analyze(signal(10000, 20000, [], 0, 0.1, 7), 10000),
        "exp",
        16
    );
    assert.equal(result.harmonics.length, 40);
    near(result.fundamental, 50, 1e-6, "fundamental");
});

// The 1.5 s smoothing of IEC 61000-4-7: y += (x - y) / alpha per window of
// 200 ms, alpha = 1 / (1 - e^(-0.2 / 1.5)) = 8.01, from the first window.
test("IEC 61000-4-7 smoothing: steady values stay", () => {
    const values = signal(10000, 30000, [
        [1, 50],
        [0.1, 150]
    ]);
    const result = analyze(values, 10000, {
        method: "iec",
        iecValue: "harmonic",
        iecSmoothing: true
    });
    assert.equal(result.smoothed, true);
    const h3 = result.harmonics[2];
    near(h3.percent, 10, 1e-3, "H3");
    near(h3.smoothedMax, 0.1 * Math.SQRT1_2, 1e-6, "max");
    near(h3.smoothedMean, 0.1 * Math.SQRT1_2, 1e-6, "mean");
    // without: no smoothed values
    const plain = analyze(values, 10000, { method: "iec" });
    assert.equal(plain.smoothed, false);
    assert.equal(plain.harmonics[2].smoothedMax, undefined);
});

test("IEC 61000-4-7 smoothing: a step rises with the time constant", () => {
    // 5 s at 10 kSPS: 24 windows of 2000 samples to the newest sample, from
    // sample 1999; H3 of 10 % from the start of window 10 (sample 21999)
    const count = 50000;
    const stepAt = 21999;
    const values = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const t = i / 10000;
        values[i] =
            Math.sin(2 * Math.PI * 50 * t) +
            (i >= stepAt ? 0.1 * Math.sin(2 * Math.PI * 150 * t) : 0);
    }
    const result = analyze(values, 10000, {
        method: "iec",
        iecValue: "harmonic",
        iecSmoothing: true
    });
    assert.equal(result.windows, 24);
    const alpha = 1 / (1 - Math.exp(-0.2 / 1.5));
    near(alpha, 8.012, 0.001, "alpha");
    // the expected smoothed values of the windows
    const step = 0.1 * Math.SQRT1_2;
    const smoothed = [];
    let y = 0;
    for (let window = 0; window < 24; window++) {
        const x = window >= 10 ? step : 0;
        y = window == 0 ? x : y + (x - y) / alpha;
        smoothed.push(y);
    }
    const h3 = result.harmonics[2];
    near(h3.rms, smoothed[23], 1e-5, "newest");
    near(h3.smoothedMax, smoothed[23], 1e-5, "max");
    near(
        h3.smoothedMean,
        smoothed.reduce((sum, value) => sum + value, 0) / 24,
        1e-5,
        "mean"
    );
    // after 14 windows (2.8 s) 85 % of the step
    near(h3.rms / step, 1 - Math.pow(1 - 1 / alpha, 14), 1e-4, "rise");
});

// IEC 61000-3-2: the limits of the classes
test("IEC 61000-3-2: the limits of the classes", () => {
    // class A
    near(getClassALimit(3), 2.3, 1e-12, "A H3");
    near(getClassALimit(5), 1.14, 1e-12, "A H5");
    near(getClassALimit(15), 0.15, 1e-12, "A H15");
    near(getClassALimit(21), (0.15 * 15) / 21, 1e-12, "A H21");
    near(getClassALimit(8), 0.23, 1e-12, "A H8");
    near(getClassALimit(40), 0.046, 1e-12, "A H40");
    assert.equal(getClassALimit(1), undefined);
    assert.equal(getClassALimit(41), undefined);
    // class B: 1.5 x class A
    near(getClassLimits("B", NaN, NaN, NaN).limits[5], 1.71, 1e-12, "B H5");
    // class D: per watt, at most class A; none up to 75 W, class A above 600 W
    const d200 = getClassLimits("D", 200, NaN, NaN);
    near(d200.limits[3], 0.68, 1e-12, "D 200 W H3");
    near(d200.limits[13], (3.85 / 13) * 0.2, 1e-12, "D 200 W H13");
    assert.equal(d200.limits[2], undefined);
    near(getClassLimits("D", 600, NaN, NaN).limits[5], 1.14, 1e-12, "D H5");
    assert.match(getClassLimits("D", 70, NaN, NaN).reason, /up to 75 W/);
    const d700 = getClassLimits("D", 700, NaN, NaN);
    near(d700.limits[3], 2.3, 1e-12, "D 700 W H3");
    assert.match(d700.basis, /class A/);
    assert.match(getClassLimits("D", NaN, NaN, NaN).reason, /active power/);
    // class C above 25 W: % of the fundamental, H3 30 x the power factor
    const c100 = getClassLimits("C", 100, 0.9, 0.5);
    near(c100.limits[2], 0.01, 1e-12, "C H2");
    near(c100.limits[3], 0.135, 1e-12, "C H3");
    near(c100.limits[11], 0.015, 1e-12, "C H11");
    assert.equal(c100.limits[4], undefined);
    assert.match(getClassLimits("C", 100, NaN, 0.5).reason, /power factor/);
    // class C up to 25 W: the power-related limits of class D
    near(getClassLimits("C", 20, NaN, NaN).limits[3], 0.068, 1e-12, "C 20 W");
});

// A result with the harmonics (number: the mean, A), the highest smoothed
// values (number: A, the mean if not given) if smoothed, harmonics up to
// count, the RMS of the current.
function limitResult(means, { smoothed = true, max = {}, count = 40 } = {}) {
    const harmonics = [];
    for (let number = 1; number <= count; number++) {
        const mean = means[number] ?? 0;
        harmonics.push({
            number,
            frequency: number * 50,
            rms: mean,
            percent: NaN,
            phase: NaN,
            smoothedMean: smoothed ? mean : undefined,
            smoothedMax: smoothed ? (max[number] ?? mean) : undefined
        });
    }
    return {
        harmonics,
        totalRms: means[1] ?? 1,
        smoothed,
        warning: undefined
    };
}

function check(means, options = {}, limitOptions = {}) {
    return checkLimits(limitResult(means, options), {
        limitClass: "A",
        currentScale: 1,
        power: NaN,
        powerFactor: NaN,
        asStandard: true,
        ...limitOptions
    });
}

test("IEC 61000-3-2 check: the mean and the highest smoothed value", () => {
    // H3 at 43 %, its highest smoothed value at 52 %
    let result = check({ 1: 5, 3: 1 }, { max: { 3: 1.2 } });
    assert.equal(result.verdict, "pass");
    assert.equal(result.harmonics[3].status, "pass");
    assert.equal(result.worst.number, 3);
    near(result.harmonics[3].percent, 100 / 2.3, 1e-9, "H3 %");
    // H5 above its limit (1.14 A)
    result = check({ 1: 5, 5: 1.2 });
    assert.equal(result.verdict, "fail");
    assert.equal(result.harmonics[5].status, "fail");
    // the mean within, the highest smoothed value above 150 %
    result = check({ 1: 5, 5: 1 }, { max: { 5: 1.8 } });
    assert.equal(result.harmonics[5].status, "fail");
    // not smoothed: no 150 % check, a note
    result = check({ 1: 5, 5: 1 }, { smoothed: false }, { asStandard: false });
    assert.equal(result.verdict, "pass");
    assert.match(result.notes.join(" "), /no 150 % check/);
});

test("IEC 61000-3-2 check: H21 to H39 up to 150 % with the POHC", () => {
    const h23 = (0.15 * 15) / 23;
    // H23 at 123 %, the POHC within its limit
    let result = check({ 1: 5, 23: h23 * 1.23 });
    assert.equal(result.harmonics[23].status, "allowed");
    assert.equal(result.verdict, "pass");
    assert.ok(result.pohc.ok);
    // all of H21 to H39 at 110 %: the POHC above its limit
    const means = { 1: 5 };
    for (let number = 21; number <= 39; number += 2) {
        means[number] = getClassALimit(number) * 1.1;
    }
    result = check(means);
    assert.equal(result.pohc.ok, false);
    assert.equal(result.harmonics[23].status, "fail");
    assert.equal(result.verdict, "fail");
    // above 150 %: never allowed
    result = check({ 1: 5, 23: h23 * 1.6 });
    assert.equal(result.harmonics[23].status, "fail");
});

test("IEC 61000-3-2 check: disregarded, incomplete, mA", () => {
    // class C (100 W, 0.1 A): H2 at 200 % of its 2 mA limit, but below 5 mA
    let result = check(
        { 1: 0.1, 2: 0.004 },
        {},
        { limitClass: "C", power: 100, powerFactor: 1 }
    );
    assert.equal(result.harmonics[2].status, "ignored");
    near(result.threshold, 0.005, 1e-12, "threshold");
    assert.equal(result.verdict, "pass");
    // up to H20 only: the limits from H21 are not checked
    result = check({ 1: 5, 3: 1 }, { count: 20 });
    assert.equal(result.verdict, "incomplete");
    assert.equal(result.harmonics[21].status, "unmeasured");
    assert.match(result.notes.join(" "), /from H21/);
    // a trace in mA
    result = check({ 1: 5000, 3: 1000 }, {}, { currentScale: 1e-3 });
    near(result.harmonics[3].percent, 100 / 2.3, 1e-9, "mA");
    // no fundamental, no harmonics
    result = checkLimits(
        {
            harmonics: [],
            totalRms: 1,
            smoothed: false,
            warning: "No fundamental"
        },
        {
            limitClass: "A",
            currentScale: 1,
            power: NaN,
            powerFactor: NaN,
            asStandard: false
        }
    );
    assert.equal(result.verdict, "none");
    assert.equal(result.reason, "No fundamental");
});

test("the power of a voltage and the current", () => {
    // 230 V, 1 A RMS, 60 degrees behind at 49.7 Hz: 115 W, power factor 0.5
    const rate = 10000;
    const count = 20000;
    const current = signal(rate, count, [[Math.SQRT2, 49.7, -Math.PI / 3]]);
    const voltage = signal(rate, count, [[230 * Math.SQRT2, 49.7]]);
    const result = analyzeSpectrum(
        current,
        1 / rate,
        {
            window: "blackman-harris",
            method: "sync",
            harmonics: 40,
            fundamental: 0
        },
        voltage
    );
    near(result.power.active, 115, 0.1, "P");
    near(result.power.powerFactor, 0.5, 1e-3, "power factor");
    near(result.power.voltageRms, 230, 0.05, "U");
    near(result.power.currentRms, 1, 1e-3, "I");
    // without a voltage: none
    assert.equal(
        analyzeSpectrum(current, 1 / rate, {
            window: "blackman-harris",
            method: "sync",
            harmonics: 40,
            fundamental: 0
        }).power,
        undefined
    );
});
