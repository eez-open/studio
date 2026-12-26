// The spectrum and the harmonics of a scope trace: of the samples of the time
// window shown (the newest MAX_SPECTRUM_SAMPLES of them, after the last gap).
//
// The spectrum is the FFT of the samples minus their mean, times a window
// (SPECTRUM_WINDOWS), zero padded to a power of 2. A bin shows the RMS of a
// sine at its frequency (a sine between two bins shows lower with the
// windows other than the flat top).
//
// The fundamental is the strongest peak (or the strongest near the frequency
// given), its frequency made exact from the phases of the two halves of the
// samples. The harmonics are measured at the whole multiples of it, by one of
// the methods (HarmonicsMethod):
//     fft   the power of the bins of the main lobe of the window around each
//           harmonic (with the window chosen)
//     sync  the Fourier integral over the newest whole periods of the
//           fundamental (no window: exact when the fundamental is)
//     iec   as IEC 61000-4-7: windows of about 200 ms (10 periods at 50 Hz,
//           12 at 60 Hz) one after another, the harmonics, their subgroups
//           or their groups (IecValue) of each, aggregated over the windows
//           (RMS)
//
// BB3+ has the same analysis in C++. After a change here run
// tests/bb3plus/make-analysis-vectors.mjs, the unit tests of BB3+ compare the results.
//
// No imports: spectrum.test.mjs runs this file in Node.

export type SpectrumWindow =
    | "rectangular"
    | "hann"
    | "blackman-harris"
    | "flat-top";

export type HarmonicsMethod = "fft" | "sync" | "iec";

// IEC 61000-4-7: the harmonic component alone, its subgroup (with the bins
// next to it) or its group (with the bins half way to the next harmonics)
export type IecValue = "harmonic" | "subgroup" | "group";

interface WindowInfo {
    value: SpectrumWindow;
    label: string;
    title: string;
    // w[n] = a0 - a1 cos(2 pi n / M) + a2 cos(4 pi n / M) - ... (periodic)
    coefficients: number[];
    // the half width of the main lobe (bins of the samples used): the power
    // of a harmonic is summed over it, the harmonics need at least twice
    // this many periods not to overlap
    halfWidth: number;
}

export const SPECTRUM_WINDOWS: WindowInfo[] = [
    {
        value: "rectangular",
        label: "Rectangular",
        title: "No window: the narrowest peaks, but a frequency that doesn't fit whole periods into the samples leaks far into the other bins",
        coefficients: [1],
        halfWidth: 1
    },
    {
        value: "hann",
        label: "Hann",
        title: "Narrow peaks, the leakage falls off fast; a peak between two bins shows up to 1.4 dB lower",
        coefficients: [0.5, 0.5],
        halfWidth: 2
    },
    {
        value: "blackman-harris",
        label: "Blackman-Harris",
        title: "Leakage below -92 dB: small harmonics next to a large fundamental; a peak between two bins shows up to 0.8 dB lower",
        coefficients: [0.35875, 0.48829, 0.14128, 0.01168],
        halfWidth: 4
    },
    {
        value: "flat-top",
        label: "Flat top",
        title: "The peak height is exact (within 0.01 dB) wherever the frequency is, the widest peaks",
        coefficients: [
            0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368
        ],
        halfWidth: 5
    }
];

export const HARMONICS_METHODS: {
    value: HarmonicsMethod;
    label: string;
    title: string;
}[] = [
    {
        value: "fft",
        label: "FFT",
        title: "Each harmonic from the power of the FFT bins around it (the window chosen)"
    },
    {
        value: "sync",
        label: "Synchronous",
        title: "Each harmonic from the Fourier integral over the newest whole periods of the fundamental, no window (as a power analyzer)"
    },
    {
        value: "iec",
        label: "IEC 61000-4-7",
        title: "Windows of about 200 ms (10 periods at 50 Hz, 12 at 60 Hz) one after another over the time shown, each without a window function in 5 Hz bins (at 50 Hz); the harmonics, subgroups or groups of the windows aggregated (RMS)"
    }
];

export const IEC_VALUES: { value: IecValue; label: string; title: string }[] = [
    {
        value: "group",
        label: "Group",
        title: "The harmonic with the bins between it and half way to the next harmonics (IEC 61000-3-2, 61000-3-12)"
    },
    {
        value: "subgroup",
        label: "Subgroup",
        title: "The harmonic with the bin on each side of it (IEC 61000-4-30)"
    },
    {
        value: "harmonic",
        label: "Harmonic",
        title: "The bin of the harmonic alone"
    }
];

// IEC 61000-4-7: the windows, the whole periods nearest to this (s); the
// time constant of the smoothing (s)
const IEC_WINDOW_TIME = 0.2;
const IEC_SMOOTHING_TIME = 1.5;

export function getSpectrumWindow(value: SpectrumWindow) {
    return (
        SPECTRUM_WINDOWS.find(window => window.value == value) ??
        SPECTRUM_WINDOWS[0]
    );
}

// the most samples analysed (the newest ones): an FFT of them takes ~10 ms
export const MAX_SPECTRUM_SAMPLES = 1 << 18;
const MIN_SAMPLES = 16;

// the fundamental: the peak at least this many times the average power of
// the other bins (13 dB), else it is noise; the frequency given is looked
// for within this part of it
const FUNDAMENTAL_MIN_RATIO = 20;
const FUNDAMENTAL_SEARCH = 0.1;
// the phase of a harmonic this much below the fundamental (-80 dB) is noise
const PHASE_MIN_RATIO = 1e-4;
// Synchronous: at least this part of the whole periods that fit (see
// measureSynchronous)
const SYNC_MIN_PERIODS = 0.75;
// a start this near a sample (samples) is as good as at it
const SYNC_OFFSET_SAME = 0.01;

export interface SpectrumOptions {
    window: SpectrumWindow;
    method: HarmonicsMethod;
    // the harmonics measured (the fundamental is the first)
    harmonics: number;
    // the fundamental is looked for near this frequency (Hz), 0: the
    // strongest peak
    fundamental: number;
    // iec: group if not given; the smoothing of IEC 61000-4-7 (1.5 s)
    iecValue?: IecValue;
    iecSmoothing?: boolean;
}

export interface Harmonic {
    // 1 is the fundamental
    number: number;
    // Hz
    frequency: number;
    // in the unit of the trace, NaN at or above the Nyquist frequency
    rms: number;
    // of the fundamental
    percent: number;
    // degrees from -180 to 180, of the cosine, relative to the fundamental
    // (phase - number * phase of the fundamental, so it doesn't depend on
    // the time); NaN if too small to have one
    phase: number;
    // iec with smoothing (rms is the smoothed value of the newest window):
    // the highest and the mean of the smoothed values of the windows
    smoothedMax?: number;
    smoothedMean?: number;
}

export interface SpectrumResult {
    sampleRate: number;
    // the samples of the window, the ones analysed (the newest ones: at most
    // MAX_SPECTRUM_SAMPLES, after the last gap)
    samplesInWindow: number;
    samplesUsed: number;
    gap: boolean;
    // If they are not of a running scope: the samples of the longest part of
    // the window without a gap, the ones analysed are the newest of them.
    samplesInPart?: number;
    fftSize: number;
    // Hz of a bin of the FFT, of a bin of the samples used (the resolution,
    // without the zero padding)
    binWidth: number;
    resolution: number;
    // the RMS of a sine at the frequency of each bin (bin 0: the absolute
    // mean), fftSize / 2 + 1 bins
    rms: Float32Array;
    // of the samples used (sync: of the whole periods)
    dc: number;
    acRms: number;
    totalRms: number;
    // Hz, NaN if no fundamental was found
    fundamental: number;
    harmonics: Harmonic[];
    // % of the fundamental: the harmonics measured below the Nyquist
    // frequency; all but the DC and the fundamental (harmonics and noise)
    thd: number;
    thdN: number;
    method: HarmonicsMethod;
    // the periods of the fundamental in the samples (sync: the whole
    // periods measured; iec: in a window)
    periods: number;
    // iec: the windows measured, else 0; the values smoothed (1.5 s)
    windows: number;
    smoothed: boolean;
    // with a voltage: the power of the voltage and the values (a current),
    // in the units of the traces, over the newest whole periods of the
    // fundamental (all the samples analysed without one)
    power?: SpectrumPower;
    // why the harmonics are not there or not exact
    warning: string | undefined;
}

export interface SpectrumPower {
    // the mean of voltage * current
    active: number;
    voltageRms: number;
    currentRms: number;
    // active / (voltageRms * currentRms)
    powerFactor: number;
}

////////////////////////////////////////////////////////////////////////////////
// FFT

interface FftTables {
    size: number;
    reverse: Uint32Array;
    cos: Float64Array;
    sin: Float64Array;
}

let fftTables: FftTables | undefined;

function getFftTables(size: number) {
    if (fftTables?.size != size) {
        const bits = Math.round(Math.log2(size));
        const reverse = new Uint32Array(size);
        for (let i = 0; i < size; i++) {
            let r = 0;
            for (let b = 0; b < bits; b++) {
                r |= ((i >> b) & 1) << (bits - 1 - b);
            }
            reverse[i] = r;
        }
        const cos = new Float64Array(size / 2);
        const sin = new Float64Array(size / 2);
        for (let i = 0; i < size / 2; i++) {
            cos[i] = Math.cos((2 * Math.PI * i) / size);
            sin[i] = -Math.sin((2 * Math.PI * i) / size);
        }
        fftTables = { size, reverse, cos, sin };
    }
    return fftTables;
}

// in place, size a power of 2 (radix 2)
function fft(re: Float64Array, im: Float64Array) {
    const size = re.length;
    const { reverse, cos, sin } = getFftTables(size);
    for (let i = 0; i < size; i++) {
        const j = reverse[i];
        if (j > i) {
            let t = re[i];
            re[i] = re[j];
            re[j] = t;
            t = im[i];
            im[i] = im[j];
            im[j] = t;
        }
    }
    for (let length = 2; length <= size; length <<= 1) {
        const half = length >> 1;
        const step = size / length;
        for (let start = 0; start < size; start += length) {
            for (let k = 0, t = 0; k < half; k++, t += step) {
                const a = start + k;
                const b = a + half;
                const wr = cos[t];
                const wi = sin[t];
                const xr = re[b] * wr - im[b] * wi;
                const xi = re[b] * wi + im[b] * wr;
                re[b] = re[a] - xr;
                im[b] = im[a] - xi;
                re[a] += xr;
                im[a] += xi;
            }
        }
    }
}

// The DFT of the real values (size a power of 2) from bin 0 to size / 2, by
// an FFT of size / 2 complex values (the even and the odd values).
function realFft(values: Float64Array) {
    const size = values.length;
    const half = size / 2;
    const re = new Float64Array(half);
    const im = new Float64Array(half);
    for (let i = 0; i < half; i++) {
        re[i] = values[2 * i];
        im[i] = values[2 * i + 1];
    }
    fft(re, im);
    const outRe = new Float64Array(half + 1);
    const outIm = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) {
        const k1 = k % half;
        const k2 = (half - k) % half;
        // the transforms of the even and of the odd values
        const er = (re[k1] + re[k2]) / 2;
        const ei = (im[k1] - im[k2]) / 2;
        const or = (im[k1] + im[k2]) / 2;
        const oi = -(re[k1] - re[k2]) / 2;
        const angle = (2 * Math.PI * k) / size;
        const wr = Math.cos(angle);
        const wi = -Math.sin(angle);
        outRe[k] = er + or * wr - oi * wi;
        outIm[k] = ei + or * wi + oi * wr;
    }
    return { re: outRe, im: outIm };
}

////////////////////////////////////////////////////////////////////////////////
// windows

interface WindowValues {
    key: string;
    values: Float64Array;
    // the sum of the values and of their squares
    sum: number;
    sumSquares: number;
}

// the last ones (of the spectrum and of the refinement of the fundamental;
// the samples of a window moving with the time change by one)
const windowCache: WindowValues[] = [];
const WINDOW_CACHE_SIZE = 4;

function getWindowValues(window: SpectrumWindow, length: number) {
    const key = `${window}:${length}`;
    let cached = windowCache.find(item => item.key == key);
    if (!cached) {
        const coefficients = getSpectrumWindow(window).coefficients;
        const cos = new Float64Array(length);
        for (let i = 0; i < length; i++) {
            cos[i] = Math.cos((2 * Math.PI * i) / length);
        }
        const values = new Float64Array(length);
        let sum = 0;
        let sumSquares = 0;
        for (let n = 0; n < length; n++) {
            let value = coefficients[0];
            for (let i = 1; i < coefficients.length; i++) {
                const term = coefficients[i] * cos[(i * n) % length];
                value += i % 2 == 1 ? -term : term;
            }
            values[n] = value;
            sum += value;
            sumSquares += value * value;
        }
        cached = { key, values, sum, sumSquares };
        windowCache.unshift(cached);
        windowCache.length = Math.min(windowCache.length, WINDOW_CACHE_SIZE);
    }
    return cached;
}

////////////////////////////////////////////////////////////////////////////////
// single frequencies

// the angle 2 pi * cycles, cycles reduced to [0, 1) first (exact for many
// cycles)
function turn(cycles: number) {
    return 2 * Math.PI * (cycles - Math.floor(cycles));
}

// The sum of values[start + n] * weights[n] * e^(-j 2 pi frequency n), n from
// 0 to weights.length - 1, frequency in cycles per sample.
function windowedDft(
    values: Float64Array,
    start: number,
    weights: Float64Array,
    frequency: number
) {
    const stepRe = Math.cos(2 * Math.PI * frequency);
    const stepIm = -Math.sin(2 * Math.PI * frequency);
    let re = 0;
    let im = 0;
    let zr = 1;
    let zi = 0;
    for (let n = 0; n < weights.length; n++) {
        if ((n & 1023) == 0) {
            // without the rounding errors of the rotations
            const angle = turn(frequency * n);
            zr = Math.cos(angle);
            zi = -Math.sin(angle);
        }
        const value = values[start + n] * weights[n];
        re += value * zr;
        im += value * zi;
        const t = zr * stepRe - zi * stepIm;
        zi = zr * stepIm + zi * stepRe;
        zr = t;
    }
    return { re, im };
}

// The sum of values[start + n] * e^(-j 2 pi frequency n), n from 0 to
// count - 1 (Goertzel), frequency in cycles per sample.
function goertzel(
    values: Float64Array,
    start: number,
    count: number,
    frequency: number
) {
    const omega = 2 * Math.PI * frequency;
    const coefficient = 2 * Math.cos(omega);
    let s1 = 0;
    let s2 = 0;
    const end = start + count;
    for (let i = start; i < end; i++) {
        const s = values[i] + coefficient * s1 - s2;
        s2 = s1;
        s1 = s;
    }
    // y = s1 - e^(-j omega) s2 is the sum times e^(j omega (count - 1))
    const yRe = s1 - Math.cos(omega) * s2;
    const yIm = Math.sin(omega) * s2;
    const angle = -turn(frequency * (count - 1));
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return { re: yRe * c - yIm * s, im: yRe * s + yIm * c };
}

////////////////////////////////////////////////////////////////////////////////
// analysis

// the newest values without a NaN (a gap), at most maxCount
function getNewestRun(values: Float32Array, maxCount: number) {
    let start = values.length;
    while (start > 0 && values.length - start < maxCount) {
        if (isNaN(values[start - 1])) {
            break;
        }
        start--;
    }
    return start;
}

function wrapPhase(radians: number) {
    let phase = radians % (2 * Math.PI);
    if (phase <= -Math.PI) {
        phase += 2 * Math.PI;
    } else if (phase > Math.PI) {
        phase -= 2 * Math.PI;
    }
    return phase;
}

// The power of the voltage and the current from the sample from to the
// sample to - 1 (the samples where the voltage is NaN left out), undefined
// without any.
function measurePower(
    current: Float64Array,
    voltage: Float32Array,
    voltageStart: number,
    from: number,
    to: number
): SpectrumPower | undefined {
    let count = 0;
    let sumVi = 0;
    let sumV2 = 0;
    let sumI2 = 0;
    for (let i = from; i < to; i++) {
        const v = voltage[voltageStart + i];
        if (!isNaN(v)) {
            const c = current[i];
            sumVi += v * c;
            sumV2 += v * v;
            sumI2 += c * c;
            count++;
        }
    }
    if (count == 0) {
        return undefined;
    }
    const active = sumVi / count;
    const voltageRms = Math.sqrt(sumV2 / count);
    const currentRms = Math.sqrt(sumI2 / count);
    return {
        active,
        voltageRms,
        currentRms,
        powerFactor: active / (voltageRms * currentRms)
    };
}

// The spectrum and the harmonics of the values (period seconds apart, NaN
// for a gap), undefined if there are too few of them. voltage: the values
// of a voltage at the same times (NaN where there is none), for the power
// (SpectrumResult.power).
export function analyzeSpectrum(
    windowValues: Float32Array,
    period: number,
    options: SpectrumOptions,
    voltage?: Float32Array
): SpectrumResult | undefined {
    const runStart = getNewestRun(windowValues, MAX_SPECTRUM_SAMPLES);
    const count = windowValues.length - runStart;
    if (count < MIN_SAMPLES || !(period > 0)) {
        return undefined;
    }
    const sampleRate = 1 / period;
    const gap = runStart > 0 && isNaN(windowValues[runStart - 1]);

    const values = new Float64Array(count);
    let sum = 0;
    for (let i = 0; i < count; i++) {
        values[i] = windowValues[runStart + i];
        sum += values[i];
    }
    const mean = sum / count;
    let sumSquares = 0;
    for (let i = 0; i < count; i++) {
        const value = values[i] - mean;
        sumSquares += value * value;
    }
    const acRms = Math.sqrt(sumSquares / count);

    // the spectrum
    const fftSize = Math.max(MIN_SAMPLES, 1 << Math.ceil(Math.log2(count)));
    const half = fftSize / 2;
    const windowInfo = getSpectrumWindow(options.window);
    const window = getWindowValues(options.window, count);
    const input = new Float64Array(fftSize);
    for (let i = 0; i < count; i++) {
        input[i] = (values[i] - mean) * window.values[i];
    }
    const spectrum = realFft(input);
    const power = new Float64Array(half + 1);
    const rms = new Float32Array(half + 1);
    for (let k = 0; k <= half; k++) {
        power[k] = spectrum.re[k] ** 2 + spectrum.im[k] ** 2;
        rms[k] = (Math.SQRT2 * Math.sqrt(power[k])) / window.sum;
    }
    rms[0] = Math.abs(mean);

    const result: SpectrumResult = {
        sampleRate,
        samplesInWindow: windowValues.length,
        samplesUsed: count,
        gap,
        fftSize,
        binWidth: sampleRate / fftSize,
        resolution: sampleRate / count,
        rms,
        dc: mean,
        acRms,
        totalRms: Math.sqrt(mean * mean + acRms * acRms),
        fundamental: NaN,
        harmonics: [],
        thd: NaN,
        thdN: NaN,
        method: options.method,
        periods: NaN,
        windows: 0,
        smoothed: false,
        warning: undefined
    };
    // over all the samples (over whole periods when the fundamental is
    // found)
    if (voltage) {
        result.power = measurePower(values, voltage, runStart, 0, count);
    }

    // the bins of the FFT per bin of the samples (the zero padding)
    const padding = fftSize / count;
    const lobe = windowInfo.halfWidth * padding;

    // the fundamental: the strongest peak above the bins of the DC (of the
    // frequency given)
    let from = Math.max(1, Math.ceil((windowInfo.halfWidth + 1) * padding));
    let to = half - 1;
    if (options.fundamental > 0) {
        const bin = (options.fundamental / sampleRate) * fftSize;
        from = Math.max(from, Math.floor(bin * (1 - FUNDAMENTAL_SEARCH)));
        to = Math.min(to, Math.ceil(bin * (1 + FUNDAMENTAL_SEARCH)));
    }
    if (from > to) {
        result.warning =
            options.fundamental > 0 && options.fundamental < sampleRate / 2
                ? "The fundamental given is too low for the samples analysed"
                : options.fundamental > 0
                  ? "The fundamental given is above half the sample rate"
                  : "Too few samples";
        return result;
    }
    let peak = from;
    for (let k = from + 1; k <= to; k++) {
        if (power[k] > power[peak]) {
            peak = k;
        }
    }
    const lobeFrom = Math.max(1, Math.ceil(peak - lobe));
    const lobeTo = Math.min(half, Math.floor(peak + lobe));
    let lobePower = 0;
    let lobeMoment = 0;
    for (let k = lobeFrom; k <= lobeTo; k++) {
        lobePower += power[k];
        lobeMoment += k * power[k];
    }
    // the average power of the bins searched outside the lobe
    let otherPower = 0;
    let otherBins = 0;
    for (let k = from; k <= to; k++) {
        if (k < lobeFrom || k > lobeTo) {
            otherPower += power[k];
            otherBins++;
        }
    }
    if (
        !(power[peak] > 0) ||
        (otherBins > 0 &&
            power[peak] < (FUNDAMENTAL_MIN_RATIO * otherPower) / otherBins)
    ) {
        result.warning =
            options.fundamental > 0
                ? "No peak near the fundamental given"
                : "No fundamental: no peak above the noise";
        return result;
    }

    // cycles per sample: the centroid of the lobe, then from the phases
    const centroid = lobeMoment / lobePower / fftSize;
    const frequency = refineFrequency(values, mean, centroid);
    result.fundamental = frequency * sampleRate;
    result.periods = count * frequency;
    // the newest whole periods (to the nearest sample)
    const wholePeriods = Math.floor((count - 1) * frequency);
    if (voltage && wholePeriods >= 1) {
        result.power = measurePower(
            values,
            voltage,
            runStart,
            count - Math.round(wholePeriods / frequency),
            count
        );
    }

    const harmonicCount = Math.max(1, Math.round(options.harmonics));
    if (options.method == "sync") {
        measureSynchronous(result, values, frequency, harmonicCount);
    } else if (options.method == "iec") {
        measureIec(
            result,
            values,
            frequency,
            harmonicCount,
            options.iecValue ?? "group",
            options.iecSmoothing ?? false
        );
    } else {
        measureFromBins(
            result,
            spectrum,
            power,
            window,
            // the center of the window (samples): it is symmetric around it
            options.window == "rectangular" ? (count - 1) / 2 : count / 2,
            frequency,
            harmonicCount,
            lobe
        );
        const needed = 2 * windowInfo.halfWidth;
        if (result.periods < needed) {
            result.warning = `${windowInfo.label} needs at least ${needed} periods of the fundamental to separate the harmonics`;
        }
    }

    // THD of the harmonics measured, THD+N of all but the DC and the
    // fundamental: sync and iec over the whole periods, fft from the bins
    // outside their lobes (the RMS of the samples is exact only over whole
    // periods)
    const h1 = result.harmonics[0]?.rms ?? NaN;
    let harmonicsPower = 0;
    for (const harmonic of result.harmonics.slice(1)) {
        if (isFinite(harmonic.rms)) {
            harmonicsPower += harmonic.rms * harmonic.rms;
        }
    }
    let distortionAndNoise: number;
    if (options.method == "sync" || options.method == "iec") {
        distortionAndNoise = Math.sqrt(
            Math.max(0, result.acRms * result.acRms - h1 * h1)
        );
    } else {
        const bin = frequency * fftSize;
        let sum = 0;
        for (let k = Math.floor(lobe) + 1; k <= half; k++) {
            if (k < bin - lobe || k > bin + lobe) {
                sum += power[k];
            }
        }
        distortionAndNoise = Math.sqrt(
            (2 * sum) / (fftSize * window.sumSquares)
        );
    }
    if (h1 > 0) {
        result.thd = (Math.sqrt(harmonicsPower) / h1) * 100;
        result.thdN = (distortionAndNoise / h1) * 100;
        const phase1 = result.harmonics[0].phase;
        for (const harmonic of result.harmonics) {
            harmonic.percent = (harmonic.rms / h1) * 100;
            harmonic.phase =
                harmonic.rms >= h1 * PHASE_MIN_RATIO
                    ? (wrapPhase(harmonic.phase - harmonic.number * phase1) *
                          180) /
                      Math.PI
                    : NaN;
        }
    }
    return result;
}

// The frequency of the fundamental (cycles per sample) from its estimate:
// the change of its phase from the first to the second half of the values
// (the same window on both, so its effect cancels). Without enough periods
// in a half for the window, or if it moves more than a bin, the estimate.
function refineFrequency(values: Float64Array, mean: number, estimate: number) {
    const half = Math.floor(values.length / 2);
    const periods = half * estimate;
    const window: SpectrumWindow | undefined =
        periods >= 8 ? "blackman-harris" : periods >= 3 ? "hann" : undefined;
    if (!window) {
        return estimate;
    }
    const centered = new Float64Array(half * 2);
    for (let i = 0; i < centered.length; i++) {
        centered[i] = values[i] - mean;
    }
    const weights = getWindowValues(window, half).values;
    let frequency = estimate;
    for (let iteration = 0; iteration < 2; iteration++) {
        const a = windowedDft(centered, 0, weights, frequency);
        const b = windowedDft(centered, half, weights, frequency);
        // the phase of b relative to a, minus what the frequency explains
        const change = Math.atan2(
            b.im * a.re - b.re * a.im,
            b.re * a.re + b.im * a.im
        );
        const error = wrapPhase(change - turn(frequency * half));
        frequency += error / (2 * Math.PI * half);
    }
    return Math.abs(frequency - estimate) <= 1 / values.length
        ? frequency
        : estimate;
}

function newHarmonic(number: number, frequency: number): Harmonic {
    return { number, frequency, rms: NaN, percent: NaN, phase: NaN };
}

// The harmonics from the bins of the main lobe around each one: the RMS
// from their power (2 sum |X|^2 / (fftSize sum w^2), Parseval), the phase
// from the strongest bin, moved to the exact frequency (the window is
// symmetric around its center).
function measureFromBins(
    result: SpectrumResult,
    spectrum: { re: Float64Array; im: Float64Array },
    power: Float64Array,
    window: WindowValues,
    center: number,
    frequency: number,
    harmonicCount: number,
    lobe: number
) {
    const fftSize = result.fftSize;
    const half = fftSize / 2;
    for (let number = 1; number <= harmonicCount; number++) {
        const harmonicFrequency = number * frequency;
        const harmonic = newHarmonic(
            number,
            harmonicFrequency * result.sampleRate
        );
        result.harmonics.push(harmonic);
        if (harmonicFrequency >= 0.5) {
            continue;
        }
        const bin = harmonicFrequency * fftSize;
        const from = Math.max(1, Math.ceil(bin - lobe));
        const to = Math.min(half, Math.floor(bin + lobe));
        let sum = 0;
        let strongest = Math.min(Math.max(Math.round(bin), from), to);
        for (let k = from; k <= to; k++) {
            sum += power[k];
            if (power[k] > power[strongest]) {
                strongest = k;
            }
        }
        harmonic.rms = Math.sqrt((2 * sum) / (fftSize * window.sumSquares));
        harmonic.phase =
            Math.atan2(spectrum.im[strongest], spectrum.re[strongest]) +
            turn((strongest / fftSize - harmonicFrequency) * center);
    }
}

// The value at the time t (samples), linear between the samples.
function valueAt(values: Float64Array, time: number) {
    const i = Math.min(Math.floor(time), values.length - 2);
    return values[i] + (values[i + 1] - values[i]) * (time - i);
}

// The integral of the values (linear between the samples) times
// e^(-j 2 pi frequency t) from the time from to the time to (samples, also
// between two samples): the trapezoidal rule, the sum of the samples between
// by Goertzel. Frequency in cycles per sample, the times from the first
// value.
function integrate(
    values: Float64Array,
    from: number,
    to: number,
    frequency: number
) {
    const at = (time: number) => {
        const value = valueAt(values, time);
        const angle = -turn(frequency * time);
        return { re: value * Math.cos(angle), im: value * Math.sin(angle) };
    };
    const a = at(from);
    const b = at(to);
    const first = Math.ceil(from);
    const last = Math.floor(to);
    if (first > last) {
        // both between the same two samples
        return {
            re: ((to - from) * (a.re + b.re)) / 2,
            im: ((to - from) * (a.im + b.im)) / 2
        };
    }
    const sum = goertzel(values, first, last - first + 1, frequency);
    // at the times from the first value
    const shift = -turn(frequency * first);
    let re = sum.re * Math.cos(shift) - sum.im * Math.sin(shift);
    let im = sum.re * Math.sin(shift) + sum.im * Math.cos(shift);
    const f = at(first);
    const l = at(last);
    re +=
        -(f.re + l.re) / 2 +
        ((first - from) * (a.re + f.re)) / 2 +
        ((to - last) * (l.re + b.re)) / 2;
    im +=
        -(f.im + l.im) / 2 +
        ((first - from) * (a.im + f.im)) / 2 +
        ((to - last) * (l.im + b.im)) / 2;
    return { re, im };
}

// the integral of the values (or of their squares) from to (as integrate)
function integrateValues(
    values: Float64Array,
    from: number,
    to: number,
    square: boolean
) {
    const at = (time: number) => {
        const value = valueAt(values, time);
        return square ? value * value : value;
    };
    const first = Math.ceil(from);
    const last = Math.floor(to);
    if (first > last) {
        return ((to - from) * (at(from) + at(to))) / 2;
    }
    let sum = 0;
    for (let i = first; i <= last; i++) {
        sum += square ? values[i] * values[i] : values[i];
    }
    return (
        sum -
        (at(first) + at(last)) / 2 +
        ((first - from) * (at(from) + at(first))) / 2 +
        ((to - last) * (at(last) + at(to))) / 2
    );
}

// the DC and the RMS of the values from to
function measureDcRms(
    result: SpectrumResult,
    values: Float64Array,
    from: number,
    to: number
) {
    const length = to - from;
    const dc = integrateValues(values, from, to, false) / length;
    const meanSquare = integrateValues(values, from, to, true) / length;
    result.dc = dc;
    result.acRms = Math.sqrt(Math.max(0, meanSquare - dc * dc));
    result.totalRms = Math.sqrt(Math.max(0, meanSquare));
}

// The RMS of the sine of the frequency (cycles per sample) in the values
// from to and its phase (radians, of the cosine, at the first value): the
// coefficient of e^(j 2 pi f t) is the integral / length, the cosine has
// twice its size.
function measureSine(
    values: Float64Array,
    from: number,
    to: number,
    frequency: number
) {
    const { re, im } = integrate(values, from, to, frequency);
    return {
        rms: (Math.SQRT2 * Math.hypot(re, im)) / (to - from),
        phase: Math.atan2(im, re)
    };
}

// The harmonics over the newest whole periods of the fundamental: the
// Fourier integral of the values (see integrate), no window. The phases at
// the first value.
//
// Linear between two samples is wrong across an edge (a square wave): of the
// whole periods that fit, from SYNC_MIN_PERIODS of the most, the number whose
// samples are closest to a whole number (e.g. 45 periods of 204.8 samples
// are 9216 samples), so the start is (nearly) at a sample.
function measureSynchronous(
    result: SpectrumResult,
    values: Float64Array,
    frequency: number,
    harmonicCount: number
) {
    const last = values.length - 1;
    const mostPeriods = Math.floor(last * frequency);
    if (mostPeriods < 1) {
        result.warning =
            "Less than one period of the fundamental: no synchronous harmonics";
        return;
    }
    let periods = mostPeriods;
    let bestOffset = Infinity;
    for (
        let p = mostPeriods;
        p >= Math.max(1, Math.ceil(mostPeriods * SYNC_MIN_PERIODS));
        p--
    ) {
        const samples = p / frequency;
        const offset = Math.abs(samples - Math.round(samples));
        // the most periods of those within SYNC_OFFSET_SAME of the best
        if (offset < bestOffset - SYNC_OFFSET_SAME) {
            bestOffset = offset;
            periods = p;
        }
    }
    result.periods = periods;
    const from = last - periods / frequency;
    measureDcRms(result, values, from, last);

    for (let number = 1; number <= harmonicCount; number++) {
        const harmonicFrequency = number * frequency;
        const harmonic = newHarmonic(
            number,
            harmonicFrequency * result.sampleRate
        );
        result.harmonics.push(harmonic);
        if (harmonicFrequency < 0.5) {
            const sine = measureSine(values, from, last, harmonicFrequency);
            harmonic.rms = sine.rms;
            harmonic.phase = sine.phase;
        }
    }
}

// The bins of a harmonic in IEC 61000-4-7 (bins 1 / window apart, 5 Hz at
// 50 Hz): their offsets from the bin of the harmonic and their weights in the
// sum of the squares. A group goes half way to the next harmonics, the bins
// there count half.
function getIecBins(value: IecValue, periods: number) {
    if (value == "harmonic") {
        return [{ offset: 0, weight: 1 }];
    }
    if (value == "subgroup") {
        return [-1, 0, 1].map(offset => ({ offset, weight: 1 }));
    }
    const bins: { offset: number; weight: number }[] = [];
    const half = periods / 2;
    for (let offset = -Math.floor(half); offset <= Math.floor(half); offset++) {
        bins.push({ offset, weight: Math.abs(offset) == half ? 0.5 : 1 });
    }
    return bins;
}

// The harmonics as IEC 61000-4-7 measures them: windows of IEC_WINDOW_TIME
// (10 periods at 50 Hz, 12 at 60 Hz) one after another to the newest sample,
// each measured without a window function in bins 1 / window apart; the
// harmonic, its subgroup or its group (IecValue) of each window, their RMS
// over the windows. The phases from the bins of the harmonics, relative to
// the fundamental in each window, averaged as vectors.
//
// smoothing: the values of the windows one after another through the
// first-order low pass of IEC 61000-4-7 (time constant IEC_SMOOTHING_TIME,
// y += (x - y) / alpha, alpha = 1 / (1 - e^(-window / 1.5 s)), 8.01 for
// 200 ms), from the value of the first window: the smoothed value of the
// newest window, the highest and the mean of the smoothed values.
function measureIec(
    result: SpectrumResult,
    values: Float64Array,
    frequency: number,
    harmonicCount: number,
    value: IecValue,
    smoothing: boolean
) {
    const periods = Math.max(
        1,
        Math.round(IEC_WINDOW_TIME * frequency * result.sampleRate)
    );
    const length = periods / frequency;
    const last = values.length - 1;
    const windows = Math.floor(last / length);
    if (windows < 1) {
        result.warning = `Less than one IEC window (${periods} periods of the fundamental): show a longer time`;
        return;
    }
    result.periods = periods;
    result.windows = windows;
    result.smoothed = smoothing;
    const from = last - windows * length;
    measureDcRms(result, values, from, last);

    const bins = getIecBins(value, periods);
    // the sum of the squares of the values of the windows; with smoothing
    // the smoothed value, its highest and its sum over the windows
    const power = new Float64Array(harmonicCount);
    const smoothed = new Float64Array(harmonicCount);
    const smoothedMax = new Float64Array(harmonicCount);
    const smoothedSum = new Float64Array(harmonicCount);
    const alpha =
        1 / (1 - Math.exp(-length / result.sampleRate / IEC_SMOOTHING_TIME));
    const phaseRe = new Float64Array(harmonicCount);
    const phaseIm = new Float64Array(harmonicCount);
    // the square of the value of each harmonic in a window
    const windowPower = new Float64Array(harmonicCount);
    for (let window = 0; window < windows; window++) {
        const start = from + window * length;
        const end = start + length;
        let phase1 = 0;
        windowPower.fill(0);
        for (let number = 1; number <= harmonicCount; number++) {
            if (number * frequency >= 0.5) {
                break;
            }
            for (const bin of bins) {
                // cycles per sample
                const binFrequency =
                    ((number * periods + bin.offset) * frequency) / periods;
                if (binFrequency >= 0.5) {
                    continue;
                }
                const sine = measureSine(values, start, end, binFrequency);
                windowPower[number - 1] += bin.weight * sine.rms * sine.rms;
                if (bin.offset == 0) {
                    if (number == 1) {
                        phase1 = sine.phase;
                    }
                    const phase = sine.phase - number * phase1;
                    phaseRe[number - 1] += sine.rms * Math.cos(phase);
                    phaseIm[number - 1] += sine.rms * Math.sin(phase);
                }
            }
        }
        for (let i = 0; i < harmonicCount; i++) {
            power[i] += windowPower[i];
            if (smoothing) {
                const windowValue = Math.sqrt(windowPower[i]);
                smoothed[i] =
                    window == 0
                        ? windowValue
                        : smoothed[i] + (windowValue - smoothed[i]) / alpha;
                smoothedMax[i] = Math.max(smoothedMax[i], smoothed[i]);
                smoothedSum[i] += smoothed[i];
            }
        }
    }

    for (let number = 1; number <= harmonicCount; number++) {
        const harmonicFrequency = number * frequency;
        const harmonic = newHarmonic(
            number,
            harmonicFrequency * result.sampleRate
        );
        result.harmonics.push(harmonic);
        if (harmonicFrequency < 0.5) {
            const i = number - 1;
            if (smoothing) {
                harmonic.rms = smoothed[i];
                harmonic.smoothedMax = smoothedMax[i];
                harmonic.smoothedMean = smoothedSum[i] / windows;
            } else {
                harmonic.rms = Math.sqrt(power[i] / windows);
            }
            // already relative to the fundamental (its phase is 0)
            harmonic.phase =
                number == 1 ? 0 : Math.atan2(phaseIm[i], phaseRe[i]);
        }
    }
}

// THD relative to the total of the fundamental and the harmonics (THD-R)
// from THD relative to the fundamental (THD-F), both in %; also THD+N.
export function thdOfTotal(thdOfFundamental: number) {
    const ratio = thdOfFundamental / 100;
    return (ratio / Math.sqrt(1 + ratio * ratio)) * 100;
}
