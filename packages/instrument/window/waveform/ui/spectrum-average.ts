// Spectrum averaging (the Average option of the scope spectrum): the
// analyses one after another combined, so the noise floor and the small
// values settle (SpectrumAverager.add). The averages are of the power of each
// bin and of each harmonic (the noise floor gets smooth, not lower), THD,
// THD+N, DC and RMS from the averages, the fundamental averaged, the phases
// averaged as vectors:
//     exp     exponential, as power analyzers: each new analysis weighs
//             1 / count (the first ones equally until count are there), the
//             older ones fade out
//     linear  the last count analyses equally (a moving average: an old one
//             is out after count new ones)
//     peak    the highest value of each bin so far (peak hold); the
//             harmonics of the newest analysis
// The average starts again when the bins change (the sample rate, the
// samples analysed) and by reset (an option, Run).
//
// BB3+ has the same analysis in C++. After a change here run
// tests/bb3plus/make-analysis-vectors.mjs, the unit tests of BB3+ compare the results.
//
// Only type imports: spectrum.test.mjs runs this file in Node.

import type { SpectrumResult, Harmonic } from "instrument/window/waveform/ui/spectrum";

export type SpectrumAverageMode = "exp" | "linear" | "peak";

export type SpectrumAverage =
    | "off"
    | "exp4"
    | "exp16"
    | "exp64"
    | "linear4"
    | "linear16"
    | "linear64"
    | "peak";

export const SPECTRUM_AVERAGES: {
    value: SpectrumAverage;
    label: string;
    mode: SpectrumAverageMode | undefined;
    count: number;
}[] = [
    { value: "off", label: "Off", mode: undefined, count: 1 },
    { value: "exp4", label: "Exp ×4", mode: "exp", count: 4 },
    { value: "exp16", label: "Exp ×16", mode: "exp", count: 16 },
    { value: "exp64", label: "Exp ×64", mode: "exp", count: 64 },
    { value: "linear4", label: "Linear ×4", mode: "linear", count: 4 },
    { value: "linear16", label: "Linear ×16", mode: "linear", count: 16 },
    { value: "linear64", label: "Linear ×64", mode: "linear", count: 64 },
    { value: "peak", label: "Peak hold", mode: "peak", count: 0 }
];

export function getSpectrumAverage(value: SpectrumAverage) {
    return (
        SPECTRUM_AVERAGES.find(average => average.value == value) ??
        SPECTRUM_AVERAGES[0]
    );
}

// the phase of an averaged harmonic this much below the fundamental (-80
// dB) is noise (as in spectrum.ts)
const PHASE_MIN_RATIO = 1e-4;

// The averages of arrays of values added one after another, exponential or
// linear (see the modes). Linear keeps the last count arrays in a ring and
// their sum (made again from the ring every count adds, without the rounding
// errors and a NaN that went out); compact: the ring in 32-bit floats (the
// bins of the spectrum, up to 64 x 131073 of them).
class ArrayAverage {
    values: Float64Array;
    added = 0;
    private mode: "exp" | "linear";
    private count: number;
    private compact: boolean;
    private sum: Float64Array | undefined;
    private ring: (Float32Array | Float64Array)[] = [];
    private next = 0;

    // (no parameter properties: Node runs this file without them)
    constructor(
        length: number,
        mode: "exp" | "linear",
        count: number,
        compact: boolean
    ) {
        this.values = new Float64Array(length);
        this.mode = mode;
        this.count = count;
        this.compact = compact;
        if (mode == "linear") {
            this.sum = new Float64Array(length);
        }
    }

    add(input: ArrayLike<number>) {
        const values = this.values;
        const length = values.length;
        this.added++;
        const filled = Math.min(this.added, this.count);

        if (this.mode == "exp") {
            const weight = 1 / filled;
            for (let i = 0; i < length; i++) {
                values[i] += (input[i] - values[i]) * weight;
            }
            return values;
        }

        const sum = this.sum!;
        let slot = this.ring[this.next];
        if (slot) {
            for (let i = 0; i < length; i++) {
                sum[i] -= slot[i];
            }
        } else {
            slot = this.ring[this.next] = this.compact
                ? new Float32Array(length)
                : new Float64Array(length);
        }
        for (let i = 0; i < length; i++) {
            slot[i] = input[i];
            sum[i] += slot[i];
        }
        this.next = (this.next + 1) % this.count;
        if (this.added % this.count == 0) {
            sum.fill(0);
            for (const array of this.ring) {
                for (let i = 0; i < length; i++) {
                    sum[i] += array[i];
                }
            }
        }
        for (let i = 0; i < length; i++) {
            values[i] = sum[i] / filled;
        }
        return values;
    }
}

export class SpectrumAverager {
    // the bins of the analyses averaged and the mode
    private key = "";
    // exp, linear: the power of the bins; peak: the highest value of each
    private bins: ArrayAverage | undefined;
    private peak: Float32Array | undefined;
    private peakCount = 0;
    // the RMS shown (one array, filled again by each add)
    private shown: Float32Array | undefined;
    // DC, AC power
    private values: ArrayAverage | undefined;
    // the harmonics of the analyses with harmonics in them: the power, the
    // vector of the phase relative to the fundamental (re, im), of each;
    // the fundamental and the power of all but the DC and the fundamental
    // (THD+N)
    private harmonics:
        | {
              power: ArrayAverage;
              re: ArrayAverage;
              im: ArrayAverage;
              values: ArrayAverage;
          }
        | undefined;

    // the analyses in the average (at most its count) or in the hold
    get count() {
        return this.peak ? this.peakCount : (this.bins?.added ?? 0);
    }

    reset() {
        this.key = "";
        this.bins = undefined;
        this.peak = undefined;
        this.peakCount = 0;
        this.shown = undefined;
        this.values = undefined;
        this.harmonics = undefined;
    }

    // The average with the newest result (a new result: the newest one
    // isn't changed; its spectrum array is filled again by the next add).
    add(
        result: SpectrumResult,
        mode: SpectrumAverageMode,
        count: number
    ): SpectrumResult {
        const key = JSON.stringify([
            mode,
            count,
            result.fftSize,
            result.binWidth.toPrecision(9)
        ]);
        if (key != this.key) {
            this.reset();
            this.key = key;
        }
        const rms = result.rms;
        if (!this.shown) {
            this.shown = new Float32Array(rms.length);
        }
        const shown = this.shown;

        if (mode == "peak") {
            if (!this.peak) {
                this.peak = new Float32Array(rms);
            } else {
                for (let k = 0; k < rms.length; k++) {
                    if (rms[k] > this.peak[k]) {
                        this.peak[k] = rms[k];
                    }
                }
            }
            this.peakCount++;
            shown.set(this.peak);
            return { ...result, rms: shown };
        }

        if (!this.bins || !this.values) {
            this.bins = new ArrayAverage(rms.length, mode, count, true);
            this.values = new ArrayAverage(2, mode, count, false);
        }
        const power = new Float64Array(rms.length);
        for (let k = 0; k < rms.length; k++) {
            power[k] = rms[k] * rms[k];
        }
        const binPower = this.bins.add(power);
        for (let k = 0; k < rms.length; k++) {
            shown[k] = Math.sqrt(binPower[k]);
        }
        const [dc, acPower] = this.values.add([
            result.dc,
            result.acRms * result.acRms
        ]);

        const averaged: SpectrumResult = {
            ...result,
            rms: shown,
            dc,
            acRms: Math.sqrt(acPower),
            totalRms: Math.sqrt(dc * dc + acPower)
        };
        this.addHarmonics(result, mode, count);
        this.setHarmonics(averaged);
        return averaged;
    }

    // the harmonics of the result into their averages; a result without
    // them (no fundamental) leaves them as they are
    private addHarmonics(
        result: SpectrumResult,
        mode: "exp" | "linear",
        count: number
    ) {
        const harmonics = result.harmonics;
        const h1 = harmonics[0]?.rms;
        if (!(h1 > 0)) {
            return;
        }
        let average = this.harmonics;
        if (!average || average.power.values.length != harmonics.length) {
            const make = (length: number) =>
                new ArrayAverage(length, mode, count, false);
            average = this.harmonics = {
                power: make(harmonics.length),
                re: make(harmonics.length),
                im: make(harmonics.length),
                values: make(2)
            };
        }
        // NaN above the Nyquist frequency (the same for all of them); the
        // phase as a vector of the RMS (0 without a phase)
        const phases = harmonics.map(
            harmonic => (harmonic.phase * Math.PI) / 180
        );
        average.power.add(harmonics.map(harmonic => harmonic.rms ** 2));
        average.re.add(
            harmonics.map((harmonic, i) =>
                isFinite(phases[i]) ? harmonic.rms * Math.cos(phases[i]) : 0
            )
        );
        average.im.add(
            harmonics.map((harmonic, i) =>
                isFinite(phases[i]) ? harmonic.rms * Math.sin(phases[i]) : 0
            )
        );
        const distortion = (result.thdN / 100) * h1;
        average.values.add([
            result.fundamental,
            isFinite(distortion) ? distortion * distortion : 0
        ]);
    }

    private setHarmonics(averaged: SpectrumResult) {
        const average = this.harmonics;
        if (!average) {
            return;
        }
        const power = average.power.values;
        const re = average.re.values;
        const im = average.im.values;
        const [fundamental, distortionPower] = average.values.values;
        const h1 = Math.sqrt(power[0]);
        let harmonicsPower = 0;
        // the IEC smoothing: the highest and the mean of the newest (they are
        // over the time shown already)
        const newest = averaged.harmonics;
        const harmonics: Harmonic[] = [];
        for (let i = 0; i < power.length; i++) {
            const rms = Math.sqrt(power[i]);
            if (i > 0 && isFinite(rms)) {
                harmonicsPower += power[i];
            }
            harmonics.push({
                number: i + 1,
                frequency: (i + 1) * fundamental,
                rms,
                percent: (rms / h1) * 100,
                phase:
                    Math.hypot(re[i], im[i]) >= h1 * PHASE_MIN_RATIO
                        ? (Math.atan2(im[i], re[i]) * 180) / Math.PI
                        : NaN,
                smoothedMax: newest[i]?.smoothedMax,
                smoothedMean: newest[i]?.smoothedMean
            });
        }
        averaged.harmonics = harmonics;
        averaged.fundamental = fundamental;
        averaged.thd = (Math.sqrt(harmonicsPower) / h1) * 100;
        averaged.thdN = (Math.sqrt(distortionPower) / h1) * 100;
    }
}
