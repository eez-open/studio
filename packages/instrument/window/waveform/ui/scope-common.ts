// Helpers of the scope view and its panels: formats, ticks, the Y axes.

import type {
    ScopeModel,
    ScopeTraceModel,
    ScopePin,
    ScopeAxisMode,
    ScopeXAxis
} from "instrument/window/waveform/ui/scope-model";
import { getUnitName, formatNumber } from "instrument/window/waveform/ui/format";
import {
    formatDigits,
    formatFrequency,
    formatSeconds
} from "instrument/window/waveform/ui/scope-measurements";

// the trigger point handle, the trigger level line and its tag, on a dark
// and on a light background
export const TRIGGER_COLOR_DARK = "#FFB020";
export const TRIGGER_COLOR_LIGHT = "#E08A00";

// the zoom factor of the zoom buttons
export const BUTTON_ZOOM = 2;

export const AXIS_MODES: {
    value: ScopeAxisMode;
    label: string;
    title: string;
}[] = [
    { value: "auto", label: "Auto", title: "Fits the values shown" },
    {
        value: "grow",
        label: "Grow",
        title: "Fits the values shown since it was set (or restarted), it only grows"
    },
    { value: "fixed", label: "Fixed", title: "From Min to Max" },
    {
        value: "full",
        label: "Full",
        title: "The full range of the fields (Auto until the instrument reports it)"
    }
];

export function formatRate(rate: number) {
    return rate >= 1000 ? `${rate / 1000} kSPS` : `${rate} SPS`;
}

export function formatTime(seconds: number) {
    const abs = Math.abs(seconds);
    if (abs == 0) {
        return "0";
    }
    if (abs < 1e-3) {
        return `${formatNumber(seconds * 1e6, 4)} us`;
    }
    if (abs < 1) {
        return `${formatNumber(seconds * 1e3, 4)} ms`;
    }
    return `${formatNumber(seconds, 4)} s`;
}

// with the typographic minus, a plus before a positive value if sign
export function withSign(text: string, value: number, sign: boolean) {
    if (value < 0) {
        return "−" + text.replace(/^-/, "");
    }
    return sign && value > 0 ? "+" + text : text;
}

// The time of a marker (seconds) with 4 significant digits, the typographic
// minus, a plus before a positive time if sign; "—" if it isn't a number.
export function formatMarkerTime(seconds: number, sign: boolean) {
    if (!isFinite(seconds)) {
        return "—";
    }
    return withSign(formatSeconds(seconds), seconds, sign);
}

// a value at a marker with 4 significant digits and the unit (see
// formatMarkerTime)
export function formatMarkerValue(value: number, unit: string, sign = false) {
    if (!isFinite(value)) {
        return "—";
    }
    return (
        withSign(formatDigits(value), value, sign) + (unit ? " " + unit : "")
    );
}

// A value on the horizontal axis with its unit and 4 significant digits, a
// plus before a positive one if sign.
export function formatXValue(axis: ScopeXAxis, value: number, sign = false) {
    if (axis.unit == "s") {
        return formatMarkerTime(value, sign);
    }
    if (axis.unit == "Hz" && isFinite(value)) {
        return withSign(formatFrequency(value), value, sign);
    }
    return formatMarkerValue(value, axis.unit, sign);
}

// of a position the value on the axis
export function getXValue(axis: ScopeXAxis, position: number) {
    return axis.isLogarithmic ? Math.pow(10, position) : position;
}

// The time and where 0 has a meaning (a trigger) have a sign.
export function formatXPosition(axis: ScopeXAxis, position: number) {
    return formatXValue(axis, getXValue(axis, position), axis.isTime);
}

// the change of the values per time: per second, per ms or per us, so the
// value has no more than 3 digits before the point; of another axis per its
// unit
export function formatSlope(slope: number, unit: string, axis: ScopeXAxis) {
    if (!isFinite(slope)) {
        return "—";
    }
    if (axis.unit != "s") {
        return `${withSign(formatDigits(slope), slope, false)} ${unit}${axis.unit ? "/" + axis.unit : ""}`;
    }
    const abs = Math.abs(slope);
    const [value, time] =
        abs >= 1e6
            ? [slope / 1e6, "us"]
            : abs >= 1e3
              ? [slope / 1e3, "ms"]
              : [slope, "s"];
    return `${withSign(formatDigits(value), value, false)} ${unit}/${time}`;
}

// the unit of the time labels for the largest of them (seconds)
export function getTimeUnit(largest: number) {
    return largest < 1e-3
        ? { scale: 1e6, name: "us" }
        : largest < 1
          ? { scale: 1e3, name: "ms" }
          : { scale: 1, name: "s" };
}

// the 1, 2, 5 step for about count values from min to max
export function getTickStep(min: number, max: number, count: number) {
    const rough = (max - min) / Math.max(1, count);
    const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
    const normalized = rough / magnitude;
    return (
        (normalized < 1.5 ? 1 : normalized < 3 ? 2 : normalized < 7 ? 5 : 10) *
        magnitude
    );
}

// the smallest 1, 2, 5 step at least as large as value
export function getStepAtLeast(value: number) {
    const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
    const normalized = value / magnitude;
    return (
        (normalized <= 1 + 1e-9
            ? 1
            : normalized <= 2 + 1e-9
              ? 2
              : normalized <= 5 + 1e-9
                ? 5
                : 10) * magnitude
    );
}

// the 1, 2, 5 step after step
export function getNextStep(step: number) {
    const magnitude = Math.pow(10, Math.floor(Math.log10(step) + 1e-9));
    const normalized = Math.round(step / magnitude);
    return (normalized == 1 ? 2 : normalized == 2 ? 5 : 10) * magnitude;
}

// the multiples of step from min to max
export function getTicksWithStep(min: number, max: number, step: number) {
    const ticks: number[] = [];
    if (!(max - min > 0) || !(step > 0)) {
        return ticks;
    }
    for (
        let value = Math.ceil(min / step - 1e-9) * step;
        value <= max + step * 1e-9;
        value += step
    ) {
        // no -0 and no 0.30000000000000004
        ticks.push(Math.abs(value) < step * 1e-9 ? 0 : +value.toPrecision(12));
    }
    return ticks;
}

export interface LogarithmicTick {
    // the decimal logarithm of the value
    position: number;
    value: number;
    hasLabel: boolean;
}

// The grid lines of a logarithmic scale from min to max (decimal logarithms):
// the decades and what of 2 to 9 times them has room, of a short part of a
// decade values at a 1, 2, 5 step. size: of the scale (px), labelSize: what
// a label needs.
export function getLogarithmicTicks(
    min: number,
    max: number,
    size: number,
    labelSize: number
): LogarithmicTick[] {
    const ticks: LogarithmicTick[] = [];
    if (!(max > min) || !(size > 0)) {
        return ticks;
    }
    if (max - min < 0.7) {
        const count = Math.max(2, size / (1.5 * labelSize));
        return getTicks(Math.pow(10, min), Math.pow(10, max), count).map(
            value => ({ position: Math.log10(value), value, hasLabel: true })
        );
    }
    const decadeSize = size / (max - min);
    // between 5 and 10 times and between 2 and 5 times: 0.3 of a decade
    const hasAll = decadeSize >= Math.max(3 * labelSize, 90);
    const hasTwoAndFive = decadeSize >= Math.max(labelSize, 30);
    const hasLabels = decadeSize * 0.3 >= labelSize;
    const decadesPerLabel = Math.ceil(labelSize / decadeSize);
    for (let decade = Math.floor(min); decade <= max; decade++) {
        for (let i = 1; i < 10; i++) {
            const isTwoOrFive = i == 2 || i == 5;
            const position = decade + Math.log10(i);
            if (
                (i == 1 || hasAll || (hasTwoAndFive && isTwoOrFive)) &&
                position >= min - 1e-9 &&
                position <= max + 1e-9
            ) {
                ticks.push({
                    position,
                    value: +(i * Math.pow(10, decade)).toPrecision(12),
                    hasLabel:
                        i == 1
                            ? decade % decadesPerLabel == 0
                            : hasLabels && isTwoOrFive
                });
            }
        }
    }
    return ticks;
}

// The range of an automatic logarithmic scale (decimal logarithms) out to 1,
// 2 or 5 times a decade.
export function getLogarithmicRange(min: number, max: number) {
    const STEPS = [0, Math.log10(2), Math.log10(5), 1];
    const round = (position: number, direction: -1 | 1) => {
        const decade = Math.floor(position);
        const part = position - decade;
        return (
            decade +
            (direction == 1
                ? STEPS.find(step => step >= part - 1e-9)!
                : [...STEPS].reverse().find(step => step <= part + 1e-9)!)
        );
    };
    const range = { min: round(min, -1), max: round(max, 1) };
    return range.min < range.max
        ? range
        : { min: range.min - STEPS[1], max: range.max + STEPS[1] };
}

// about count values from min to max at a 1, 2, 5 step
export function getTicks(min: number, max: number, count: number) {
    if (!(max - min > 0) || count < 1) {
        return [];
    }
    return getTicksWithStep(min, max, getTickStep(min, max, count));
}

export function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}

// the Y axis of a trace: one per unit of the float fields, one for the bit
// fields (their pins in the lanes of the lower plot, no scale)
export function getAxisKey(trace: ScopeTraceModel) {
    return trace.bits ? "bits" : "unit" + trace.unit;
}

// The states of the pins (bit 0 is the pin 1) of a bit field value in the
// order of the pins, 1 high and 0 low, in groups of four: "1011 0000";
// "—" if it isn't a number.
export function formatPinStates(value: number, pins: ScopePin[]) {
    if (!isFinite(value)) {
        return "—";
    }
    return pins
        .map(
            (pin, i) =>
                (i > 0 && i % 4 == 0 ? " " : "") + ((value >> pin.bit) & 1)
        )
        .join("");
}

export interface Range {
    min: number;
    max: number;
}

export interface Axis {
    key: string;
    label: string;
    traces: ScopeTraceModel[];
    min: number;
    max: number;
}

// The side of the axis, index: of the axes drawn. In a plot of its own it is
// on the left if none is chosen.
export function getAxisSide(model: ScopeModel, key: string, index: number) {
    return model.getScopeAxisSide(
        key,
        model.settings.scopeUnitLanes ? 0 : index
    );
}

// The axes of the traces, the bit fields last: of the traces drawn (not
// hidden), or of all of them. A trace whose field the module doesn't have
// has none.
export function getAxes(traces: ScopeTraceModel[], withHidden: boolean = false) {
    const axes: Axis[] = [];
    for (const trace of traces) {
        if (trace.fieldIndex < 0 || (trace.hidden && !withHidden)) {
            continue;
        }
        const key = getAxisKey(trace);
        let axis = axes.find(axis => axis.key == key);
        if (!axis) {
            axis = {
                key,
                label: trace.bits ? "" : getUnitName(trace.unit),
                traces: [],
                min: 0,
                max: 1
            };
            axes.push(axis);
        }
        axis.traces.push(trace);
    }
    return axes.sort((a, b) =>
        a.key == "bits" ? 1 : b.key == "bits" ? -1 : 0
    );
}

// the full range of the traces of the axis, undefined if it isn't known
// for all of them
export function getFullRange(axis: Axis): Range | undefined {
    let min = Infinity;
    let max = -Infinity;
    for (const trace of axis.traces) {
        if (!trace.fullRange) {
            return undefined;
        }
        min = Math.min(min, trace.fullRange.min);
        max = Math.max(max, trace.fullRange.max);
    }
    return min < max ? { min, max } : undefined;
}

// what the values of the unit are
const QUANTITIES: { [unit: string]: string } = {
    V: "Voltage",
    mV: "Voltage",
    Vpp: "Voltage",
    mVpp: "Voltage",
    A: "Current",
    mA: "Current",
    uA: "Current",
    App: "Current",
    mApp: "Current",
    uApp: "Current",
    W: "Power",
    mW: "Power",
    VA: "Apparent power",
    VAR: "Reactive power",
    s: "Time",
    ms: "Time",
    min: "Time",
    "°C": "Temperature",
    rpm: "Speed",
    Ω: "Resistance",
    kΩ: "Resistance",
    MΩ: "Resistance",
    Hz: "Frequency",
    mHz: "Frequency",
    kHz: "Frequency",
    MHz: "Frequency",
    J: "Energy",
    Wh: "Energy",
    mWh: "Energy",
    Ah: "Charge",
    mAh: "Charge",
    F: "Capacitance",
    mF: "Capacitance",
    uF: "Capacitance",
    nF: "Capacitance",
    pF: "Capacitance",
    "°": "Angle"
};

// the name of an axis of values in the scales panel: "Voltage axis (V)"
export function getAxisName(axis: Axis) {
    if (!axis.label) {
        return "Values without a unit";
    }
    const quantity = QUANTITIES[axis.label];
    return quantity ? `${quantity} axis (${axis.label})` : `Axis ${axis.label}`;
}

// the title above the axis: the traces and the unit, "U · V"
export function getAxisTitle(axis: Axis) {
    const names = axis.traces.map(trace => trace.name).join(", ");
    return axis.label ? `${names} · ${axis.label}` : names;
}
