// Writes the results of the measurements, the spectrum, its averages and the limit check of
// the Scope for some test signals, for the unit tests of the same analysis in BB3+ (C++,
// src/bb3/analysis in eez-bb3plus-firmware):
//     node tests/bb3plus/make-analysis-vectors.mjs <firmware>/tests/unit/analysis_vectors.h
// Run it again after a change of spectrum.ts, spectrum-average.ts, spectrum-limits.ts or
// SampleBuffer.getStats, and make the same change in BB3+.

import fs from "node:fs";

const UI = "../../packages/instrument/window/waveform/ui/";
const { analyzeSpectrum } = await import(UI + "spectrum.ts");
const { SpectrumAverager } = await import(UI + "spectrum-average.ts");
const { checkLimits } = await import(UI + "spectrum-limits.ts");
const { SampleBuffer } = await import(UI + "sample-buffer.ts");

////////////////////////////////////////////////////////////////////////////////
// The signals. analysis_test.cpp makes the same ones from the same numbers.

// sines: [amplitude, frequency, phase (radians), first sample]; square: [amplitude,
// frequency, phase (periods)]; dead: what the sum of the sines is over it, 0 below it
// (the current of a rectifier); noise: RMS; gap: a sample without a value, -1: none
const signals = {
    onBin: { rate: 6400, count: 8192, dc: 1.5, sines: [[2, 50]] },
    betweenBins: { rate: 10000, count: 10300, sines: [[1, 50.37, 0.3]] },
    harmonics: {
        rate: 16000,
        count: 40000,
        dc: 0.2,
        noise: 0.001,
        sines: [
            [1, 49.83],
            [0.1, 3 * 49.83, 0.5],
            [0.05, 5 * 49.83, -1],
            [0.01, 7 * 49.83, 2],
            [0.002, 2 * 49.83, 1]
        ]
    },
    square: { rate: 10000, count: 10000, dc: 10, square: [1, 49.83, 0.13] },
    squareNoise: { rate: 16000, count: 40000, dc: -2, noise: 0.05, square: [3, 50.02, 0.4] },
    nyquist: { rate: 16000, count: 16000, sines: [[1, 1000]] },
    weakFundamental: {
        rate: 10000,
        count: 10000,
        sines: [
            [0.2, 50],
            [1, 150]
        ]
    },
    noise: { rate: 10000, count: 10000, dc: 1, noise: 0.1 },
    gap: { rate: 10000, count: 20000, gap: 5000, noise: 0.01, sines: [[1, 50]] },
    short: { rate: 10000, count: 1060, sines: [[1, 50]] },
    veryShort: { rate: 1000, count: 20, sines: [[1, 110]] },
    halfPeriod: { rate: 10000, count: 150, sines: [[1, 50]] },
    interharmonics: {
        rate: 10000,
        count: 30000,
        sines: [
            [1, 50],
            [0.1, 150, 0.5],
            [0.05, 155],
            [0.05, 165]
        ]
    },
    mains60: {
        rate: 12000,
        count: 36000,
        sines: [
            [1, 60],
            [0.1, 180],
            [0.05, 210]
        ]
    },
    step: {
        rate: 10000,
        count: 50000,
        sines: [
            [1, 50],
            [0.1, 150, 0, 21999]
        ]
    },
    long: {
        rate: 64000,
        count: 300000,
        noise: 0.0001,
        sines: [
            [1, 50.02],
            [0.001, 2 * 50.02],
            [0.0003, 39 * 50.02]
        ]
    },
    current: {
        rate: 16000,
        count: 80000,
        sines: [
            [2, 50.01, -0.5],
            [1.5, 3 * 50.01, 2.6],
            [0.8, 5 * 50.01, -0.4],
            [0.3, 7 * 50.01, 2.7],
            [0.12, 9 * 50.01],
            [0.09, 11 * 50.01, 1],
            [0.05, 15 * 50.01, 1],
            [0.12, 23 * 50.01, 1],
            [0.02, 2 * 50.01]
        ]
    },
    voltage: { rate: 16000, count: 80000, noise: 0.5, sines: [[325, 50.01]] },
    rectifier: { rate: 10000, count: 40000, noise: 0.0006, dead: 0.8, sines: [[1, 50.02]] },
    ramp: { rate: 1000, count: 1000, sines: [[1, 0.25]] },
    fewValues: { rate: 1000, count: 1000, dc: 10, sines: [[5, 50, 0.1]] },
    constant: { rate: 1000, count: 100, dc: 5 }
};
for (const signal of Object.values(signals)) {
    signal.dc ??= 0;
    signal.noise ??= 0;
    signal.sines ??= [];
    signal.square ??= [0, 0, 0];
    signal.gap ??= -1;
    signal.dead ??= 0;
}

function makeValues(name) {
    const { rate, count, dc, noise, sines, square, gap, dead } = signals[name];
    const values = new Float32Array(count);
    let seed = 1;
    for (let i = 0; i < count; i++) {
        let value = 0;
        for (const [amplitude, frequency, phase = 0, first = 0] of sines) {
            if (i >= first) {
                value += amplitude * Math.sin((2 * Math.PI * frequency * i) / rate + phase);
            }
        }
        value = dc + Math.sign(value) * Math.max(Math.abs(value) - dead, 0);
        if (square[0] > 0) {
            value += ((i * square[1]) / rate + square[2]) % 1 < 0.5 ? square[0] : -square[0];
        }
        if (noise > 0) {
            seed = (seed * 16807) % 2147483647;
            value += (seed / 2147483647 - 0.5) * noise * Math.sqrt(12);
        }
        values[i] = i == gap ? NaN : value;
    }
    return values;
}

////////////////////////////////////////////////////////////////////////////////
// The C++ text

const number = value =>
    value == undefined || Number.isNaN(value) ? "NAN" : value == Infinity ? "INFINITY" : String(Number(value.toPrecision(13)));
const list = values => `{ ${values.map(number).join(", ")} }`;
const text = value => JSON.stringify(value ?? "");
const signalIndex = name => Object.keys(signals).indexOf(name);

const WINDOWS = {
    rectangular: "WINDOW_RECTANGULAR",
    hann: "WINDOW_HANN",
    "blackman-harris": "WINDOW_BLACKMAN_HARRIS",
    "flat-top": "WINDOW_FLAT_TOP"
};
const METHODS = { fft: "HARMONICS_FFT", sync: "HARMONICS_SYNCHRONOUS", iec: "HARMONICS_IEC" };
const IEC_VALUES = { harmonic: "IEC_HARMONIC", subgroup: "IEC_SUBGROUP", group: "IEC_GROUP" };

const DEFAULTS = { window: "blackman-harris", method: "sync", harmonics: 40, fundamental: 0, iecValue: "group", iecSmoothing: false };

function optionsText(options) {
    const o = { ...DEFAULTS, ...options };
    return `{ ${WINDOWS[o.window]}, ${METHODS[o.method]}, ${o.harmonics}, ${number(o.fundamental)}, ${IEC_VALUES[o.iecValue]}, ${o.iecSmoothing} }`;
}

// The highest bin, and the RMS of all the bins.
function binsText(rms) {
    let highest = 0;
    let sum = 0;
    for (let k = 1; k < rms.length; k++) {
        highest = rms[k] > rms[highest] || highest == 0 ? k : highest;
        sum += rms[k] * rms[k];
    }
    return `${highest}, ${list([rms[0], rms[highest], Math.sqrt(sum)])}`;
}

function resultText(result) {
    if (!result) {
        return "{ 0 }";
    }
    const harmonics = result.harmonics.map(h => `            ${list([h.rms, h.phase, h.smoothedMax, h.smoothedMean])}`);
    return `{
        ${result.samplesUsed}, ${result.fftSize}, ${binsText(result.rms)},
        ${list([result.dc, result.acRms, result.totalRms, result.fundamental, result.periods, result.windows, result.thd, result.thdN])},
        ${list(result.power ? [result.power.active, result.power.voltageRms, result.power.currentRms, result.power.powerFactor] : [NaN, NaN, NaN, NaN])},
        ${text(result.warning && result.warning.replace(": show a longer time", ": a longer time is needed"))},
        {
${harmonics.join(",\n")}
        }
    }`;
}

function analyze(name, options, voltage) {
    return analyzeSpectrum(
        makeValues(name),
        1 / signals[name].rate,
        { ...DEFAULTS, ...options },
        voltage && makeValues(voltage)
    );
}

////////////////////////////////////////////////////////////////////////////////
// The cases

const measurements = [
    "onBin", "harmonics", "square", "squareNoise", "noise", "gap", "current", "rectifier", "ramp", "constant", "halfPeriod", "fewValues"
].map(name => {
    const { rate, count } = signals[name];
    const values = makeValues(name);
    const buffer = new SampleBuffer();
    buffer.setSpan((2 * count) / rate);
    const CHUNK = 1000;
    for (let i = 0; i < count; i += CHUNK) {
        buffer.add(1, i, 1 / rate, values.subarray(i, i + CHUNK), i / rate);
    }
    const s = buffer.getStats(-1e9, 1e9, { levels: true, edges: true });
    return `    { ${signalIndex(name)}, ${s.count}, ${list([
        s.mean, s.rms, s.acRms, s.min, s.max, s.top, s.base, s.amplitude, s.overshoot, s.undershoot, s.period, s.frequency,
        s.riseTime, s.fallTime, s.positiveWidth, s.negativeWidth, s.positiveDuty, s.negativeDuty
    ])} }`;
});

const WINDOW_NAMES = Object.keys(WINDOWS);
const spectrums = [
    ...WINDOW_NAMES.map(window => ["onBin", { window, method: "fft", harmonics: 10 }]),
    ...WINDOW_NAMES.map(window => ["betweenBins", { window, method: "fft", harmonics: 10 }]),
    ["betweenBins", { harmonics: 10 }],
    ...WINDOW_NAMES.map(window => ["harmonics", { window, method: "fft" }]),
    ["harmonics", {}],
    ["harmonics", { method: "iec", iecValue: "subgroup" }],
    ["square", {}],
    ["square", { method: "fft", window: "flat-top" }],
    ["squareNoise", {}],
    ["nyquist", { method: "fft" }],
    ["nyquist", {}],
    ["nyquist", { method: "iec" }],
    ["weakFundamental", {}],
    ["weakFundamental", { fundamental: 52 }],
    ["weakFundamental", { fundamental: 300 }],
    ["weakFundamental", { fundamental: 2 }],
    ["weakFundamental", { fundamental: 6000 }],
    ["noise", {}],
    ["gap", {}],
    ["short", { method: "fft", harmonics: 10 }],
    ["short", { harmonics: 10 }],
    ["short", { method: "iec" }],
    ["veryShort", { harmonics: 5 }],
    ["halfPeriod", { window: "rectangular", harmonics: 5 }],
    ["interharmonics", { method: "iec", iecValue: "harmonic" }],
    ["interharmonics", { method: "iec", iecValue: "subgroup" }],
    ["interharmonics", { method: "iec", iecValue: "group" }],
    ["mains60", { method: "iec", iecSmoothing: true }],
    ["step", { method: "iec", iecValue: "harmonic", iecSmoothing: true }],
    ["long", { method: "fft" }],
    ["long", { harmonics: 100 }],
    ["current", {}, "voltage"],
    ["current", { method: "iec", iecSmoothing: true }, "voltage"],
    ["current", { harmonics: 20 }],
    ["noise", {}, "voltage"]
];
const spectrumTexts = spectrums.map(
    ([name, options, voltage]) =>
        `    { ${signalIndex(name)}, ${voltage ? signalIndex(voltage) : -1}, ${optionsText(options)}, ${resultText(analyze(name, options, voltage))} }`
);

// the results one after another, the average after the last one
const averages = [
    ["exp", 4, ["weakFundamental", "square", "square", "noise", "weakFundamental", "square"]],
    ["linear", 2, ["weakFundamental", "square", "square", "noise", "weakFundamental"]],
    ["linear", 3, ["weakFundamental", "square", "square", "noise", "weakFundamental", "square", "weakFundamental"]],
    ["peak", 0, ["weakFundamental", "square", "noise", "weakFundamental"]],
    // other bins: only the last two
    ["exp", 16, ["gap", "square", "weakFundamental"]]
];
const MODES = { exp: "AVERAGE_EXPONENTIAL", linear: "AVERAGE_LINEAR", peak: "AVERAGE_PEAK_HOLD" };
const averageTexts = averages.map(([mode, count, names]) => {
    const averager = new SpectrumAverager();
    let average;
    for (const name of names) {
        average = averager.add(analyze(name, {}), mode, count);
    }
    return `    { ${MODES[mode]}, ${count}, { ${names.map(signalIndex).join(", ")} }, ${averager.count}, ${resultText(average)} }`;
});

const STATUSES = {
    none: "LIMIT_STATUS_NONE",
    pass: "LIMIT_STATUS_PASS",
    allowed: "LIMIT_STATUS_ALLOWED",
    fail: "LIMIT_STATUS_FAIL",
    ignored: "LIMIT_STATUS_DISREGARDED",
    unmeasured: "LIMIT_STATUS_NOT_MEASURED"
};
const smoothed = { method: "iec", iecSmoothing: true };
const limits = [
    [smoothed, { limitClass: "A" }],
    [smoothed, { limitClass: "B" }],
    [smoothed, { limitClass: "C", power: 20 }],
    [smoothed, { limitClass: "C", power: 200, powerFactor: 0.6 }],
    [smoothed, { limitClass: "D", power: 285 }],
    [smoothed, { limitClass: "D", power: 700 }],
    [smoothed, { limitClass: "D", power: 60 }],
    [smoothed, { limitClass: "D" }],
    [smoothed, { limitClass: "C", power: 200 }],
    [smoothed, { limitClass: "A", currentScale: 0.6 }],
    [{ harmonics: 20 }, { limitClass: "A" }],
    [{}, { limitClass: "B", currentScale: 10, power: 60 }]
].map(([options, limitOptions]) => {
    const all = { currentScale: 1, power: NaN, powerFactor: NaN, asStandard: options == smoothed, ...limitOptions };
    const check = checkLimits(analyze("current", options), all);
    const items = check.harmonics.filter(item => item);
    return `    {
        ${optionsText(options)}, { LIMIT_CLASS_${all.limitClass}, ${number(all.currentScale)}, ${number(all.power)}, ${number(all.powerFactor)} },
        LIMIT_VERDICT_${check.verdict.toUpperCase()}, ${check.worst?.number ?? 0}, ${check.notes.length}, ${list([
            check.threshold, check.pohc?.measured, check.pohc?.limit
        ])},
        {
${items.map(item => `            { ${STATUSES[item.status]}, ${list([item.limit, item.mean, item.max, item.percent, item.maxPercent])} }`).join(",\n")}
        }
    }`;
});

const signalTexts = Object.entries(signals).map(
    ([name, s]) =>
        `    // ${signalIndex(name)}: ${name}\n    { ${s.rate}, ${s.count}, ${s.dc}, ${s.noise}, ${s.gap}, ${s.dead}, ${list(s.square)}, { ${s.sines
            .map(([amplitude, frequency, phase = 0, first = 0]) => `{ ${number(amplitude)}, ${number(frequency)}, ${phase}, ${first} }`)
            .join(", ")} } }`
);

const [output] = process.argv.slice(2);
if (!output) {
    console.error("usage: node make-analysis-vectors.mjs <analysis_vectors.h>");
    process.exit(1);
}
fs.writeFileSync(
    output,
    `// Made by tests/bb3plus/make-analysis-vectors.mjs of EEZ Studio, don't edit: test signals and
// the results of the analysis of the Studio Scope for them. The types are in
// analysis_test.cpp.

static const std::vector<Signal> SIGNALS = {
${signalTexts.join(",\n")}
};

static const std::vector<MeasurementsCase> MEASUREMENTS = {
${measurements.join(",\n")}
};

static const std::vector<SpectrumCase> SPECTRUMS = {
${spectrumTexts.join(",\n")}
};

static const std::vector<AverageCase> AVERAGES = {
${averageTexts.join(",\n")}
};

static const std::vector<LimitCase> LIMITS = {
${limits.join(",\n")}
};
`
);
