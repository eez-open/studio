// Shared unit names, number formatting, and sampled-field descriptors for
// the waveform chart UI.

import type { NameParts } from "instrument/window/waveform/ui/labels";

// eez Unit (eez-framework core/unit.h), the order is fixed
const UNIT_NAMES = [
    "",
    "V",
    "mV",
    "A",
    "mA",
    "uA",
    "W",
    "mW",
    "s",
    "ms",
    "°C",
    "rpm",
    "Ω",
    "kΩ",
    "MΩ",
    "%",
    "Hz",
    "mHz",
    "kHz",
    "MHz",
    "J",
    "F",
    "mF",
    "uF",
    "nF",
    "pF",
    "min",
    "VA",
    "VAR",
    "°",
    "Vpp",
    "mVpp",
    "App",
    "mApp",
    "uApp",
    "us",
    "ns",
    "Ah",
    "mAh",
    "Wh",
    "mWh"
];

export function getUnitName(unit: number) {
    return UNIT_NAMES[unit] ?? "";
}

// the unit with the name, 255 (none) if there is no such unit
export function getUnitByName(name: string) {
    const unit = name ? UNIT_NAMES.indexOf(name) : 0;
    return unit == -1 ? 255 : unit;
}

export function formatNumber(value: number, digits: number = 6) {
    if (isNaN(value)) {
        return "NaN";
    }
    if (!isFinite(value)) {
        return value > 0 ? "Infinity" : "-Infinity";
    }
    if (value == Math.floor(value) && Math.abs(value) < 1e15) {
        return value.toFixed(0);
    }
    // like %g
    let text = value.toPrecision(digits);
    if (text.indexOf("e") == -1 && text.indexOf(".") != -1) {
        text = text.replace(/0+$/, "").replace(/\.$/, "");
    }
    return text;
}

export interface SampledFieldInfo {
    index: number;
    name: string;
    type: number;
    flags: number;
    size: number;
    unit: number;
    maxSampleRate: number;
    channel: number;
    label: string;
    bits: number;
    color: string;
    channelLabel: string;
    channelColor: string;
    pinLabels: string[];
}

export interface SampledSlotFields {
    state: string;
    moduleType: number;
    moduleName: string;
    moduleBrand: string;
    firmwareVersion: string;
    serialNumber: string;
    slotLabel: string;
    slotColor: string;
    fields: SampledFieldInfo[];
}

export function getFieldNameParts(
    slotFields: SampledSlotFields,
    field: SampledFieldInfo
): NameParts {
    return {
        label: field.label || field.name,
        channelLabel: field.channelLabel,
        slotLabel: slotFields.slotLabel
    };
}
