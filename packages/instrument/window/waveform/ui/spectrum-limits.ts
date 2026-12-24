// IEC 61000-3-2: the limits of the harmonic currents of equipment up to 16 A
// per phase (classes A, B, C, D) and the check of the harmonics of a
// spectrum (spectrum.ts) against them:
//     - each harmonic from H2 to H40 with a limit: the mean of its smoothed
//       values at most the limit and its highest smoothed value at most
//       150 % of it (as the standard measures: the groups of IEC 61000-4-7
//       with the 1.5 s smoothing; without the smoothing its value against
//       the limit only)
//     - the odd harmonics from H21 to H39 may be up to 150 % of their limits
//       when their partial odd harmonic current (POHC: the RMS of them) is
//       at most the POHC of their limits
//     - a harmonic below 0.6 % of the input current or below 5 mA, whichever
//       is greater, is disregarded
// Class C: above 25 W in % of the fundamental current (H3: 30 x the power
// factor), up to 25 W the power-related limits of class D (the other ways
// the standard allows are not checked). Class D: above 75 W up to 600 W per
// watt, at most the limits of class A; above 600 W the limits of class A;
// none up to 75 W.
//
// BB3+ has the same analysis in C++. After a change here run
// tests/bb3plus/make-analysis-vectors.mjs, the unit tests of BB3+ compare the results.
//
// Only type imports: spectrum.test.mjs runs this file in Node.

import type { SpectrumResult } from "instrument/window/waveform/ui/spectrum";

export type LimitClass = "off" | "A" | "B" | "C" | "D";

export const LIMIT_CLASSES: {
    value: LimitClass;
    label: string;
    title: string;
}[] = [
    { value: "off", label: "Off", title: "No limit check" },
    {
        value: "A",
        label: "Class A",
        title: "Balanced three-phase equipment, household appliances, tools that are not portable, dimmers for incandescent lamps, audio equipment and all equipment not in another class: fixed limits in A"
    },
    {
        value: "B",
        label: "Class B",
        title: "Portable tools, arc welding equipment that is not professional: 1.5 × the limits of class A"
    },
    {
        value: "C",
        label: "Class C",
        title: "Lighting equipment: above 25 W in % of the fundamental current (H3: 30 × the power factor %), up to 25 W the power-related limits of class D"
    },
    {
        value: "D",
        label: "Class D",
        title: "Personal computers and monitors, television receivers, refrigerators and freezers with variable-speed drives, above 75 W up to 600 W: limits per watt, at most those of class A"
    }
];

// the limits are of the harmonics up to this one
export const LIMIT_LAST_HARMONIC = 40;

// class A (A)
const CLASS_A: { [number: number]: number } = {
    2: 1.08,
    3: 2.3,
    4: 0.43,
    5: 1.14,
    6: 0.3,
    7: 0.77,
    9: 0.4,
    11: 0.33,
    13: 0.21
};

export function getClassALimit(number: number): number | undefined {
    if (CLASS_A[number] != undefined) {
        return CLASS_A[number];
    }
    if (number % 2 == 1 && number >= 15 && number <= 39) {
        return (0.15 * 15) / number;
    }
    if (number % 2 == 0 && number >= 8 && number <= 40) {
        return (0.23 * 8) / number;
    }
    return undefined;
}

// class D per watt (mA/W)
const CLASS_D: { [number: number]: number } = {
    3: 3.4,
    5: 1.9,
    7: 1.0,
    9: 0.5,
    11: 0.35
};

// A per W
function getClassDPerWatt(number: number): number | undefined {
    if (CLASS_D[number] != undefined) {
        return CLASS_D[number] / 1000;
    }
    if (number % 2 == 1 && number >= 13 && number <= 39) {
        return 3.85 / number / 1000;
    }
    return undefined;
}

// class C above 25 W: % of the fundamental current
function getClassCPercent(number: number, powerFactor: number) {
    switch (number) {
        case 2:
            return 2;
        case 3:
            return 30 * powerFactor;
        case 5:
            return 10;
        case 7:
            return 7;
        case 9:
            return 5;
    }
    return number % 2 == 1 && number >= 11 && number <= 39 ? 3 : undefined;
}

export interface ClassLimits {
    // the limit of each harmonic by its number (A), undefined: none
    limits: (number | undefined)[];
    // how they are made
    basis: string;
    // without limits: why
    reason?: string;
}

// The limits of the harmonics for the class: power (W) and power factor of
// classes C and D (NaN if not known), the fundamental current (A) of class C
// above 25 W.
export function getClassLimits(
    limitClass: LimitClass,
    power: number,
    powerFactor: number,
    fundamental: number
): ClassLimits {
    const limits: (number | undefined)[] = [];
    const fill = (limit: (number: number) => number | undefined) => {
        for (let number = 2; number <= LIMIT_LAST_HARMONIC; number++) {
            limits[number] = limit(number);
        }
    };
    const perWatt = (number: number, max: boolean) => {
        const limit = getClassDPerWatt(number);
        if (limit == undefined) {
            return undefined;
        }
        return max
            ? Math.min(limit * power, getClassALimit(number) ?? Infinity)
            : limit * power;
    };
    switch (limitClass) {
        case "A":
            fill(getClassALimit);
            return { limits, basis: "Class A" };
        case "B":
            fill(number => {
                const limit = getClassALimit(number);
                return limit != undefined ? 1.5 * limit : undefined;
            });
            return { limits, basis: "Class B: 1.5 × class A" };
        case "C":
            if (!(power > 0)) {
                return {
                    limits,
                    basis: "Class C",
                    reason: "Class C needs the active power: choose the voltage channel or type it"
                };
            }
            if (power <= 25) {
                fill(number => perWatt(number, false));
                return {
                    limits,
                    basis: "Class C up to 25 W: the power-related limits of class D"
                };
            }
            if (!(powerFactor > 0)) {
                return {
                    limits,
                    basis: "Class C",
                    reason: "Class C above 25 W needs the power factor: choose the voltage channel or type it"
                };
            }
            if (!(fundamental > 0)) {
                return {
                    limits,
                    basis: "Class C",
                    reason: "Class C needs the fundamental current"
                };
            }
            fill(number => {
                const percent = getClassCPercent(number, powerFactor);
                return percent != undefined
                    ? (percent / 100) * fundamental
                    : undefined;
            });
            return {
                limits,
                basis: `Class C above 25 W: % of the fundamental, H3 ${(
                    30 * powerFactor
                ).toFixed(1)} %`
            };
        case "D":
            if (!(power > 0)) {
                return {
                    limits,
                    basis: "Class D",
                    reason: "Class D needs the active power: choose the voltage channel or type it"
                };
            }
            if (power <= 75) {
                return {
                    limits,
                    basis: "Class D",
                    reason: "Class D has no limits up to 75 W"
                };
            }
            if (power > 600) {
                fill(getClassALimit);
                return {
                    limits,
                    basis: "Class D above 600 W: the limits of class A"
                };
            }
            fill(number => perWatt(number, true));
            return {
                limits,
                basis: "Class D: per watt, at most class A"
            };
    }
    return { limits, basis: "", reason: "No class" };
}

export type LimitStatus =
    // within the limit
    | "pass"
    // H21 to H39 above the limit, allowed by the POHC
    | "allowed"
    | "fail"
    // below the threshold, disregarded
    | "ignored"
    // with a limit but not measured (above half the sample rate, not up to
    // H40)
    | "unmeasured"
    // no limit
    | "none";

export interface HarmonicLimit {
    number: number;
    // A
    limit: number | undefined;
    // the mean of the smoothed values (or the value), the highest smoothed
    // value (A)
    mean: number;
    max: number | undefined;
    // of the limit
    percent: number;
    maxPercent: number;
    status: LimitStatus;
}

export interface LimitCheck {
    limitClass: LimitClass;
    verdict: "pass" | "fail" | "incomplete" | "none";
    basis: string;
    // verdict none: why
    reason?: string;
    // by the number of the harmonic (H2 to H40)
    harmonics: HarmonicLimit[];
    // the nearest to its limit (percent, or maxPercent / 1.5)
    worst: HarmonicLimit | undefined;
    // H21 to H39 (A)
    pohc: { measured: number; limit: number; ok: boolean } | undefined;
    // the harmonics below it are disregarded (A)
    threshold: number;
    notes: string[];
}

export interface LimitOptions {
    limitClass: LimitClass;
    // A per unit of the values of the result (its trace)
    currentScale: number;
    // W, the power factor; NaN if not known
    power: number;
    powerFactor: number;
    // measured as the standard measures (IEC 61000-4-7 groups, 1.5 s
    // smoothing)
    asStandard: boolean;
}

const MAX_PERCENT = 150;
const THRESHOLD_PART = 0.006;
const THRESHOLD_MIN = 0.005;
const MAX_CURRENT = 16;
const NO_LIMITS_POWER = 75;

export function checkLimits(
    result: SpectrumResult,
    options: LimitOptions
): LimitCheck {
    const scale = options.currentScale;
    const harmonics = result.harmonics;
    const valueOf = (number: number) => {
        const harmonic = harmonics[number - 1];
        return harmonic ? (harmonic.smoothedMean ?? harmonic.rms) * scale : NaN;
    };
    const classLimits = getClassLimits(
        options.limitClass,
        options.power,
        options.powerFactor,
        valueOf(1)
    );
    const check: LimitCheck = {
        limitClass: options.limitClass,
        verdict: "none",
        basis: classLimits.basis,
        reason: classLimits.reason,
        harmonics: [],
        worst: undefined,
        pohc: undefined,
        threshold: Math.max(
            THRESHOLD_PART * result.totalRms * scale,
            THRESHOLD_MIN
        ),
        notes: []
    };
    if (check.reason) {
        return check;
    }
    if (harmonics.length == 0) {
        check.reason = result.warning ?? "No harmonics";
        return check;
    }

    // the partial odd harmonic current, measured and of the limits
    let pohcMeasured = 0;
    let pohcLimit = 0;
    for (let number = 21; number <= 39; number += 2) {
        const limit = classLimits.limits[number];
        const value = valueOf(number);
        if (limit != undefined && isFinite(value)) {
            pohcMeasured += value * value;
            pohcLimit += limit * limit;
        }
    }
    if (pohcLimit > 0) {
        check.pohc = {
            measured: Math.sqrt(pohcMeasured),
            limit: Math.sqrt(pohcLimit),
            ok: pohcMeasured <= pohcLimit
        };
    }

    let unmeasured: number | undefined;
    let worstScore = -Infinity;
    for (let number = 2; number <= LIMIT_LAST_HARMONIC; number++) {
        const limit = classLimits.limits[number];
        const harmonic = harmonics[number - 1];
        const mean = valueOf(number);
        const max =
            harmonic?.smoothedMax != undefined
                ? harmonic.smoothedMax * scale
                : undefined;
        const percent = limit != undefined ? (mean / limit) * 100 : NaN;
        const maxPercent =
            limit != undefined && max != undefined ? (max / limit) * 100 : NaN;
        let status: LimitStatus;
        if (limit == undefined) {
            status = "none";
        } else if (!isFinite(mean)) {
            status = "unmeasured";
            unmeasured ??= number;
        } else if (mean < check.threshold) {
            status = "ignored";
        } else {
            const maxFails = maxPercent > MAX_PERCENT;
            if (percent > 100) {
                status =
                    number % 2 == 1 &&
                    number >= 21 &&
                    percent <= MAX_PERCENT &&
                    check.pohc?.ok &&
                    !maxFails
                        ? "allowed"
                        : "fail";
            } else {
                status = maxFails ? "fail" : "pass";
            }
        }
        const item: HarmonicLimit = {
            number,
            limit,
            mean,
            max,
            percent,
            maxPercent,
            status
        };
        check.harmonics[number] = item;
        if (status == "pass" || status == "allowed" || status == "fail") {
            const score = Math.max(
                percent,
                isFinite(maxPercent) ? (maxPercent / MAX_PERCENT) * 100 : 0
            );
            if (score > worstScore) {
                worstScore = score;
                check.worst = item;
            }
        }
    }

    const items = check.harmonics.filter(item => item);
    check.verdict = items.some(item => item.status == "fail")
        ? "fail"
        : unmeasured != undefined
          ? "incomplete"
          : "pass";

    if (unmeasured != undefined) {
        check.notes.push(
            `Not checked from H${unmeasured} on: above half the sample rate or not measured (Up to H${LIMIT_LAST_HARMONIC} and a Rate high enough are needed).`
        );
    }
    if (!options.asStandard) {
        check.notes.push(
            "The standard measures the harmonic groups of IEC 61000-4-7 with the 1.5 s smoothing: Method IEC 61000-4-7, Value Group, Smoothing 1.5 s" +
                (result.smoothed ? "." : " (without it no 150 % check).")
        );
    }
    if (result.totalRms * scale > MAX_CURRENT) {
        check.notes.push(
            `The limits are for equipment up to ${MAX_CURRENT} A per phase.`
        );
    }
    if (
        (options.limitClass == "A" || options.limitClass == "B") &&
        options.power <= NO_LIMITS_POWER
    ) {
        check.notes.push(
            `No limits apply to equipment with a rated power of ${NO_LIMITS_POWER} W or less (other than lighting).`
        );
    }
    return check;
}
