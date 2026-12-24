import { IUnit, TIME_UNIT, UNKNOWN_UNIT } from "eez-studio-shared/units";
import {
    getUniqueNames,
    getThemeColor,
    DARK_THEME,
    LIGHT_THEME
} from "instrument/window/waveform/ui/labels";

export enum DataType {
    DATA_TYPE_BIT, // supported
    DATA_TYPE_INT8,
    DATA_TYPE_UINT8,
    DATA_TYPE_INT16,
    DATA_TYPE_INT16_BE, // supported
    DATA_TYPE_UINT16,
    DATA_TYPE_UINT16_BE,
    DATA_TYPE_INT24,
    DATA_TYPE_INT24_BE, // supported
    DATA_TYPE_UINT24,
    DATA_TYPE_UINT24_BE,
    DATA_TYPE_INT32,
    DATA_TYPE_INT32_BE,
    DATA_TYPE_UINT32,
    DATA_TYPE_UINT32_BE,
    DATA_TYPE_INT64,
    DATA_TYPE_INT64_BE,
    DATA_TYPE_UINT64,
    DATA_TYPE_UINT64_BE,
    DATA_TYPE_FLOAT, // supported
    DATA_TYPE_FLOAT_BE,
    DATA_TYPE_DOUBLE, // supported
    DATA_TYPE_DOUBLE_BE
}

export enum Unit {
    UNIT_UNKNOWN = 255,
    UNIT_NONE = 0,
    UNIT_VOLT,
    UNIT_MILLI_VOLT,
    UNIT_AMPER,
    UNIT_MILLI_AMPER,
    UNIT_MICRO_AMPER,
    UNIT_WATT,
    UNIT_MILLI_WATT,
    UNIT_SECOND,
    UNIT_MILLI_SECOND,
    UNIT_CELSIUS,
    UNIT_RPM,
    UNIT_OHM,
    UNIT_KOHM,
    UNIT_MOHM,
    UNIT_PERCENT,
    UNIT_HERTZ,
    UNIT_MILLI_HERTZ,
    UNIT_KHERTZ,
    UNIT_MHERTZ,
    UNIT_JOULE,
    UNIT_FARAD,
    UNIT_MILLI_FARAD,
    UNIT_MICRO_FARAD,
    UNIT_NANO_FARAD,
    UNIT_PICO_FARAD,
    UNIT_MINUTE,
    UNIT_VOLT_AMPERE,
    UNIT_VOLT_AMPERE_REACTIVE,
    UNIT_DEGREE,
    UNIT_VOLT_PP,
    UNIT_MILLI_VOLT_PP,
    UNIT_AMPER_PP,
    UNIT_MILLI_AMPER_PP,
    UNIT_MICRO_AMPER_PP,
    UNIT_MICRO_SECOND,
    UNIT_NANO_SECOND,
    UNIT_AMPER_HOUR,
    UNIT_MILLI_AMPER_HOUR,
    UNIT_WATT_HOUR,
    UNIT_MILLI_WATT_HOUR
}

// Special axis unit code in FIELD_ID_VIEW_Y_AXIS for the digital bits plot
export const DLOG_AXIS_UNIT_BITS = 254;

export enum Fields {
    FIELD_ID_COMMENT = 1,

    FIELD_ID_START_TIME = 2,
    FIELD_ID_DURATION = 3,

    // If this field is equal to 1 then the first bit of the each row data
    // tells us if that row contains valid sample data  (1 - valid, 0 - invalid).
    // Default is 0.
    FIELD_ID_DATA_CONTAINS_SAMPLE_VALIDITY_BIT = 4,

    FIELD_ID_DATA_SIZE = 5, // no. of data rows

    FIELD_ID_BOOKMARKS_SIZE = 6, // no. of bookmarks

    FIELD_ID_X_UNIT = 10,
    FIELD_ID_X_STEP = 11,
    FIELD_ID_X_RANGE_MIN = 12,
    FIELD_ID_X_RANGE_MAX = 13,
    FIELD_ID_X_LABEL = 14,
    FIELD_ID_X_SCALE_TYPE = 15, // 0 - linear, 1 - logarithmic

    FIELD_ID_Y_UNIT = 30,
    FIELD_ID_Y_DATA_TYPE = 31, // default is DATA_TYPE_FLOAT
    FIELD_ID_Y_RANGE_MIN = 32,
    FIELD_ID_Y_RANGE_MAX = 33,
    FIELD_ID_Y_LABEL = 34, // the item label: "U", "AIN1", "DIN3"
    FIELD_ID_Y_CHANNEL_INDEX = 35, // the old BB3 firmware: the channel, from 1
    FIELD_ID_Y_SCALE_TYPE = 36, // 0 - linear, 1 - logarithmic, without the Y axis index
    FIELD_ID_Y_TRANSFORM_OFFSET = 37, // default is 0.0
    FIELD_ID_Y_TRANSFORM_SCALE = 38, // default is 1.0
    FIELD_ID_Y_MODULE = 39, // string, the module name: "DCP405+"
    FIELD_ID_Y_SLOT = 40, // U8, the slot, from 1
    FIELD_ID_Y_CHANNEL = 41, // U8, the module channel, from 1
    FIELD_ID_Y_SLOT_LABEL = 42, // string, the user's slot label at the start
    FIELD_ID_Y_CHANNEL_LABEL = 43, // string, the user's channel label at the start
    FIELD_ID_Y_PIN_LABEL = 44, // string, the user's pin label of a bit column
    FIELD_ID_Y_COLOR = 45, // string, the color of the field per theme
    FIELD_ID_Y_CHANNEL_COLOR = 46, // string, the color of the channel per theme
    FIELD_ID_Y_HIDDEN = 47, // U8: 0 - visible, 1 - hidden
    FIELD_ID_Y_CUSTOM_COLOR = 48, // string: user-chosen color override ("#RRGGBB")
    FIELD_ID_Y_MEASUREMENTS = 49, // U32 bitmask of enabled measurements (see DLOG_MEASUREMENT_KINDS)
    FIELD_ID_Y_LAST_FIELD,

    FIELD_ID_CHANNEL_MODULE_TYPE = 50,
    FIELD_ID_CHANNEL_MODULE_REVISION = 51,

    // Scope view / analysis state (no Y axis index; unknown readers skip them)
    FIELD_ID_VIEW_X_SPAN = 60, // double: visible zoomed time span (s); <= 0 means full span
    FIELD_ID_VIEW_X_END = 61, // double: visible zoomed time window end (s)
    FIELD_ID_VIEW_OPTIONS = 62, // U8 flags (bit0=alignAxes, bit1=showOptions, bit2=channelColors), U8 readoutSize
    FIELD_ID_VIEW_Y_AXIS = 63, // repeatable per axis: U8 unit (or 254=bits), U8 flags, f64 min, f64 max [, f64 enteredMin, f64 enteredMax]
    FIELD_ID_MARKERS = 64, // U8 flags, U16 markerTraceColumn (1-based, 0=default), f64 x1, f64 x2, f64 y1, f64 y2
    FIELD_ID_SPECTRUM = 65 // spectrum / harmonics analysis configuration
}

// Canonical bit positions for FIELD_ID_Y_MEASUREMENTS (U32 bitmask)
export const DLOG_MEASUREMENT_KINDS = [
    "mean",
    "rms",
    "acrms",
    "max",
    "min",
    "pkpk",
    "top",
    "base",
    "amplitude",
    "overshoot",
    "undershoot",
    "freq",
    "period",
    "rise",
    "fall",
    "pwidth",
    "nwidth",
    "pduty",
    "nduty"
] as const;

export type DlogMeasurementKind = (typeof DLOG_MEASUREMENT_KINDS)[number];

export function measurementsToMask(
    measurements: readonly string[] | undefined
): number {
    if (!measurements || measurements.length === 0) {
        return 0;
    }
    let mask = 0;
    for (const m of measurements) {
        const bit = DLOG_MEASUREMENT_KINDS.indexOf(m as DlogMeasurementKind);
        if (bit >= 0) {
            mask |= 1 << bit;
        }
    }
    return mask >>> 0;
}

export function maskToMeasurements(mask: number): DlogMeasurementKind[] {
    const result: DlogMeasurementKind[] = [];
    for (let i = 0; i < DLOG_MEASUREMENT_KINDS.length; i++) {
        if ((mask & (1 << i)) !== 0) {
            result.push(DLOG_MEASUREMENT_KINDS[i]);
        }
    }
    return result;
}

export const DLOG_AXIS_MODES = ["full", "auto", "grow", "fixed"] as const;
export type DlogAxisMode = (typeof DLOG_AXIS_MODES)[number];

export const DLOG_SPECTRUM_WINDOWS = [
    "hann",
    "flat-top",
    "blackman-harris",
    "rectangular"
] as const;

export const DLOG_SPECTRUM_METHODS = ["fft", "sync", "iec"] as const;

export const DLOG_SPECTRUM_IEC_VALUES = [
    "subgroup",
    "group",
    "harmonic"
] as const;

export const DLOG_SPECTRUM_AVERAGES = [
    "off",
    "exp4",
    "exp16",
    "exp64",
    "linear4",
    "linear16",
    "linear64",
    "peak"
] as const;

export const DLOG_SPECTRUM_LIMIT_CLASSES = ["off", "A", "B", "C", "D"] as const;

export interface IDlogViewAxisState {
    // DLOG Unit enum value, or DLOG_AXIS_UNIT_BITS (254) for digital bits
    unit: number;
    mode: DlogAxisMode;
    includeZero: boolean;
    side: "left" | "right";
    min: number;
    max: number;
    enteredMin?: number;
    enteredMax?: number;
}

export interface IDlogMarkersState {
    markersX: boolean;
    markersY: boolean;
    // 1-based column index, 0 = default/unset
    markerTraceColumn: number;
    x1: number;
    x2: number;
    y1: number;
    y2: number;
}

export interface IDlogSpectrumState {
    shown: boolean;
    view: "spectrum" | "harmonics";
    scale: "db" | "linear";
    axis: "log" | "linear";
    range: "all" | "harmonics";
    iecSmoothing: boolean;
    thdOf: "fundamental" | "total";
    window: (typeof DLOG_SPECTRUM_WINDOWS)[number];
    method: (typeof DLOG_SPECTRUM_METHODS)[number];
    iecValue: (typeof DLOG_SPECTRUM_IEC_VALUES)[number];
    average: (typeof DLOG_SPECTRUM_AVERAGES)[number];
    limitClass: (typeof DLOG_SPECTRUM_LIMIT_CLASSES)[number];
    // 1-based column index, 0 = default/unset
    sourceColumn: number;
    limitVoltageColumn: number;
    harmonics: number;
    height: number;
    fundamental: number;
    limitPower: number;
    limitPowerFactor: number;
}

export interface IDlogViewState {
    xSpan?: number;
    xEnd?: number;
    alignAxes?: boolean;
    showOptions?: boolean;
    channelColors?: boolean;
    readoutSize?: number;
    yAxes?: IDlogViewAxisState[];
    markers?: IDlogMarkersState;
    spectrum?: IDlogSpectrumState;
}

export enum ScaleType {
    LINEAR,
    LOGARITHMIC
}

export interface IDlogXAxis<UnitType> {
    dlogUnit: Unit;
    unit: UnitType;
    step: number;
    scaleType: ScaleType;
    range: {
        min: number;
        max: number;
    };
    label: string;
}

export interface IDlogYAxis<UnitType> {
    dlogUnit: Unit;
    dataType: DataType;
    unit: UnitType;
    range?: {
        min: number;
        max: number;
    };
    label?: string;
    channelIndex: number;
    transformOffset: number;
    transformScale: number;
    // a column of a recording from the BB3+ modules: the module name, the
    // slot and the module channel (from 1), the user's slot, channel and pin
    // labels at the start, the color of the field and of the channel per BB3+
    // theme ("Dark=#F8B440;Light=#A05C00;Legacy=#F8C858")
    module?: string;
    slot?: number;
    channel?: number;
    slotLabel?: string;
    channelLabel?: string;
    pinLabel?: string;
    fieldColor?: string;
    channelColor?: string;
    // Studio / BB3+ view metadata per column (FIELD_ID_Y_HIDDEN .. FIELD_ID_Y_MEASUREMENTS)
    hidden?: boolean;
    customColor?: string;
    measurements?: DlogMeasurementKind[];
    // the name shown, as the BB3+ dlog view names its columns ("U", "Ch1 U",
    // "DCP405+ #2 U"); "Y<column number>" for a column without a label and
    // a channel; undefined for a column of the old BB3 firmware without a
    // label (the channel and the unit name it)
    name?: string;
    // the color on a dark background (the field color of the BB3+ "Dark"
    // theme) and on a light background ("Light")
    color?: string;
    colorInverse?: string;
}

export interface DlogBookmark {
    sampleIndex?: number;
    value: number;
    text: string;
}

export interface IDlog<UnitType> {
    version: number;
    comment?: string;
    xAxis: IDlogXAxis<UnitType>;
    yAxis: IDlogYAxis<UnitType>;
    yAxes: IDlogYAxis<UnitType>[];
    yAxisScaleType: ScaleType;
    dataOffset: number;

    bookmarks: DlogBookmark[];

    dataContainsSampleValidityBit: boolean;
    columnDataIndexes: number[];
    columnBitMask: number[];
    numBytesPerRow: number;

    length: number;

    // legacy, version 1
    startTime?: Date;
    duration: number;
    hasJitterColumn: boolean;

    // Extended Scope View / analysis state (fields 60..65)
    viewState?: IDlogViewState;

    getValue(rowIndex: number, columnIndex: number): number;
}

const NUM_BYTES_PER_BOOKMARK_IN_INDEX = 8;

const DLOG_MAGIC1 = 0x2d5a4545;
const DLOG_MAGIC2 = 0x474f4c44;
const DLOG_VERSION1 = 0x0001;
const DLOG_VERSION2 = 0x0002;

export function decodeDlog<UnitType>(
    data: Uint8Array,
    getUnit: (unit: Unit) => UnitType
): IDlog<UnitType> | undefined {
    if (!data || data.length < 16) {
        return undefined;
    }

    const buffer = Buffer.allocUnsafe(8);

    function readFloat(i: number) {
        buffer[0] = data[i];
        buffer[1] = data[i + 1];
        buffer[2] = data[i + 2];
        buffer[3] = data[i + 3];
        return buffer.readFloatLE(0);
    }

    function readDouble(i: number) {
        buffer[0] = data[i];
        buffer[1] = data[i + 1];
        buffer[2] = data[i + 2];
        buffer[3] = data[i + 3];
        buffer[4] = data[i + 4];
        buffer[5] = data[i + 5];
        buffer[6] = data[i + 6];
        buffer[7] = data[i + 7];
        return buffer.readDoubleLE(0);
    }

    function readUInt8(i: number) {
        return data[i];
    }

    function readString(start: number, end: number) {
        return Buffer.from(data.subarray(start, end)).toString("utf8");
    }

    function readUInt16(i: number) {
        buffer[0] = data[i];
        buffer[1] = data[i + 1];
        return buffer.readUInt16LE(0);
    }

    function readInt16BE(i: number) {
        buffer[0] = data[i];
        buffer[1] = data[i + 1];
        return buffer.readInt16BE(0);
    }

    function readInt24BE(i: number) {
        buffer[0] = data[i];
        buffer[1] = data[i + 1];
        buffer[2] = data[i + 2];
        buffer[3] = 0;
        return buffer.readInt32BE(0) >> 8;
    }

    function readUInt32(i: number) {
        buffer[0] = data[i];
        buffer[1] = data[i + 1];
        buffer[2] = data[i + 2];
        buffer[3] = data[i + 3];
        return buffer.readUInt32LE(0);
    }

    function readColumns() {
        const columns = readUInt32(12);
        for (let iChannel = 0; iChannel < 8; iChannel++) {
            if (columns & (1 << (4 * iChannel))) {
                yAxes.push({
                    dlogUnit: Unit.UNIT_VOLT,
                    dataType: DataType.DATA_TYPE_FLOAT,
                    unit: getUnit(Unit.UNIT_VOLT),
                    channelIndex: iChannel,
                    transformOffset: 0,
                    transformScale: 1.0
                });
            }

            if (columns & (2 << (4 * iChannel))) {
                yAxes.push({
                    dlogUnit: Unit.UNIT_AMPER,
                    dataType: DataType.DATA_TYPE_FLOAT,
                    unit: getUnit(Unit.UNIT_AMPER),
                    channelIndex: iChannel,
                    transformOffset: 0,
                    transformScale: 1.0
                });
            }

            if (columns & (4 << (4 * iChannel))) {
                yAxes.push({
                    dlogUnit: Unit.UNIT_WATT,
                    dataType: DataType.DATA_TYPE_FLOAT,
                    unit: getUnit(Unit.UNIT_WATT),
                    channelIndex: iChannel,
                    transformOffset: 0,
                    transformScale: 1.0
                });
            }
        }
    }

    let hasValidityBitField = false;
    let viewState: IDlogViewState | undefined = undefined;
    function ensureViewState() {
        if (!viewState) {
            viewState = {};
        }
        return viewState;
    }

    function readFields() {
        let offset = 16;
        while (offset + 2 <= dataOffset) {
            const fieldLength = readUInt16(offset);
            if (fieldLength == 0) {
                break;
            }

            const fieldEnd = offset + fieldLength;
            if (fieldLength < 3 || fieldEnd > dataOffset) {
                break;
            }

            offset += 2;

            const fieldId = readUInt8(offset);
            offset++;

            let fieldDataLength = fieldLength - 2 - 1;

            if (fieldId === Fields.FIELD_ID_COMMENT) {
                comment = readString(offset, offset + fieldDataLength);
            } else if (fieldId === Fields.FIELD_ID_START_TIME) {
                const startTimeSec = readUInt32(offset);
                startTime = new Date(startTimeSec * 1000);
            } else if (fieldId === Fields.FIELD_ID_DURATION) {
                duration = readDouble(offset);
            } else if (
                fieldId === Fields.FIELD_ID_DATA_CONTAINS_SAMPLE_VALIDITY_BIT
            ) {
                hasValidityBitField = true;
                dataContainsSampleValidityBit = !!readUInt8(offset);
            } else if (fieldId === Fields.FIELD_ID_DATA_SIZE) {
                dataSize = readUInt32(offset);
            } else if (fieldId === Fields.FIELD_ID_BOOKMARKS_SIZE) {
                bookmarksSize = readUInt32(offset);
            } else if (fieldId === Fields.FIELD_ID_X_UNIT) {
                xAxis.dlogUnit = readUInt8(offset);
                xAxis.unit = getUnit(xAxis.dlogUnit);
            } else if (fieldId === Fields.FIELD_ID_X_STEP) {
                xAxis.step = readFloat(offset);
            } else if (fieldId === Fields.FIELD_ID_X_SCALE_TYPE) {
                xAxis.scaleType = readUInt8(offset);
            } else if (fieldId === Fields.FIELD_ID_X_RANGE_MIN) {
                xAxis.range.min = readFloat(offset);
            } else if (fieldId === Fields.FIELD_ID_X_RANGE_MAX) {
                xAxis.range.max = readFloat(offset);
            } else if (fieldId === Fields.FIELD_ID_X_LABEL) {
                xAxis.label = readString(offset, offset + fieldDataLength);
            } else if (fieldId === Fields.FIELD_ID_Y_SCALE_TYPE) {
                yAxisScaleType = readUInt8(offset);
            } else if (
                fieldId >= Fields.FIELD_ID_Y_UNIT &&
                fieldId < Fields.FIELD_ID_Y_LAST_FIELD
            ) {
                let yAxisIndex = readUInt8(offset);
                offset++;

                yAxisIndex--;
                while (yAxisIndex >= yAxes.length) {
                    yAxes.push({
                        dlogUnit: yAxis.dlogUnit,
                        dataType: yAxis.dataType,
                        unit: yAxis.unit,
                        range: yAxis.range
                            ? {
                                  min: yAxis.range.min,
                                  max: yAxis.range.max
                              }
                            : undefined,
                        label: yAxis.label,
                        channelIndex: yAxis.channelIndex,
                        transformOffset: yAxis.transformOffset,
                        transformScale: yAxis.transformScale
                    });
                }

                fieldDataLength -= 1;

                let destYAxis;
                if (yAxisIndex >= 0) {
                    destYAxis = yAxes[yAxisIndex];
                } else {
                    yAxisDefined = true;
                    destYAxis = yAxis;
                }

                if (fieldId === Fields.FIELD_ID_Y_UNIT) {
                    destYAxis.dlogUnit = readUInt8(offset);
                    destYAxis.unit = getUnit(destYAxis.dlogUnit);
                } else if (fieldId === Fields.FIELD_ID_Y_DATA_TYPE) {
                    destYAxis.dataType = readUInt8(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_RANGE_MIN) {
                    if (!destYAxis.range) {
                        destYAxis.range = { min: 0, max: 1 };
                    }
                    destYAxis.range.min = readFloat(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_RANGE_MAX) {
                    if (!destYAxis.range) {
                        destYAxis.range = { min: 0, max: 1 };
                    }
                    destYAxis.range.max = readFloat(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_LABEL) {
                    destYAxis.label = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_CHANNEL_INDEX) {
                    destYAxis.channelIndex = readUInt8(offset) - 1;
                } else if (fieldId === Fields.FIELD_ID_Y_TRANSFORM_OFFSET) {
                    destYAxis.transformOffset = readDouble(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_TRANSFORM_SCALE) {
                    destYAxis.transformScale = readDouble(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_MODULE) {
                    destYAxis.module = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_SLOT) {
                    destYAxis.slot = readUInt8(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_CHANNEL) {
                    destYAxis.channel = readUInt8(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_SLOT_LABEL) {
                    destYAxis.slotLabel = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_CHANNEL_LABEL) {
                    destYAxis.channelLabel = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_PIN_LABEL) {
                    destYAxis.pinLabel = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_COLOR) {
                    destYAxis.fieldColor = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_CHANNEL_COLOR) {
                    destYAxis.channelColor = readString(
                        offset,
                        offset + fieldDataLength
                    );
                } else if (fieldId === Fields.FIELD_ID_Y_HIDDEN) {
                    destYAxis.hidden = !!readUInt8(offset);
                } else if (fieldId === Fields.FIELD_ID_Y_CUSTOM_COLOR) {
                    destYAxis.customColor =
                        readString(offset, offset + fieldDataLength) ||
                        undefined;
                } else if (fieldId === Fields.FIELD_ID_Y_MEASUREMENTS) {
                    if (fieldDataLength >= 4) {
                        destYAxis.measurements = maskToMeasurements(
                            readUInt32(offset)
                        );
                    }
                }
            } else if (fieldId === Fields.FIELD_ID_VIEW_X_SPAN) {
                if (fieldDataLength >= 8) {
                    const span = readDouble(offset);
                    if (span > 0 && isFinite(span)) {
                        ensureViewState().xSpan = span;
                    }
                }
            } else if (fieldId === Fields.FIELD_ID_VIEW_X_END) {
                if (fieldDataLength >= 8) {
                    const end = readDouble(offset);
                    if (isFinite(end)) {
                        ensureViewState().xEnd = end;
                    }
                }
            } else if (fieldId === Fields.FIELD_ID_VIEW_OPTIONS) {
                if (fieldDataLength >= 2) {
                    const flags = readUInt8(offset);
                    const readoutSize = readUInt8(offset + 1);
                    const vs = ensureViewState();
                    vs.alignAxes = (flags & 1) !== 0;
                    vs.showOptions = (flags & 2) !== 0;
                    vs.channelColors = (flags & 4) !== 0;
                    if (readoutSize > 0) {
                        vs.readoutSize = readoutSize;
                    }
                }
            } else if (fieldId === Fields.FIELD_ID_VIEW_Y_AXIS) {
                if (fieldDataLength >= 18) {
                    const unit = readUInt8(offset);
                    const flags = readUInt8(offset + 1);
                    const mode =
                        DLOG_AXIS_MODES[flags & 3] ?? DLOG_AXIS_MODES[0];
                    const includeZero = (flags & 4) !== 0;
                    const side = (flags & 8) !== 0 ? "right" : "left";
                    const hasEntered = (flags & 16) !== 0;
                    const min = readDouble(offset + 2);
                    const max = readDouble(offset + 10);
                    const axisState: IDlogViewAxisState = {
                        unit,
                        mode,
                        includeZero,
                        side,
                        min,
                        max
                    };
                    if (hasEntered && fieldDataLength >= 34) {
                        axisState.enteredMin = readDouble(offset + 18);
                        axisState.enteredMax = readDouble(offset + 26);
                    }
                    const vs = ensureViewState();
                    if (!vs.yAxes) {
                        vs.yAxes = [];
                    }
                    vs.yAxes.push(axisState);
                }
            } else if (fieldId === Fields.FIELD_ID_MARKERS) {
                if (fieldDataLength >= 35) {
                    const flags = readUInt8(offset);
                    const markerTraceColumn = readUInt16(offset + 1);
                    const x1 = readDouble(offset + 3);
                    const x2 = readDouble(offset + 11);
                    const y1 = readDouble(offset + 19);
                    const y2 = readDouble(offset + 27);
                    ensureViewState().markers = {
                        markersX: (flags & 1) !== 0,
                        markersY: (flags & 2) !== 0,
                        markerTraceColumn,
                        x1: (flags & 4) !== 0 ? x1 : NaN,
                        x2: (flags & 8) !== 0 ? x2 : NaN,
                        y1: (flags & 16) !== 0 ? y1 : NaN,
                        y2: (flags & 32) !== 0 ? y2 : NaN
                    };
                }
            } else if (fieldId === Fields.FIELD_ID_SPECTRUM) {
                if (fieldDataLength >= 40) {
                    const flags = readUInt8(offset);
                    const windowIdx = readUInt8(offset + 1);
                    const methodIdx = readUInt8(offset + 2);
                    const iecValueIdx = readUInt8(offset + 3);
                    const averageIdx = readUInt8(offset + 4);
                    const limitClassIdx = readUInt8(offset + 5);
                    const sourceColumn = readUInt16(offset + 6);
                    const limitVoltageColumn = readUInt16(offset + 8);
                    const harmonics = readUInt16(offset + 10);
                    const height = readFloat(offset + 12);
                    const fundamental = readDouble(offset + 16);
                    const limitPower = readDouble(offset + 24);
                    const limitPowerFactor = readDouble(offset + 32);
                    ensureViewState().spectrum = {
                        shown: (flags & 1) !== 0,
                        view: (flags & 2) !== 0 ? "harmonics" : "spectrum",
                        scale: (flags & 4) !== 0 ? "linear" : "db",
                        axis: (flags & 8) !== 0 ? "linear" : "log",
                        range: (flags & 16) !== 0 ? "harmonics" : "all",
                        iecSmoothing: (flags & 32) !== 0,
                        thdOf: (flags & 64) !== 0 ? "total" : "fundamental",
                        window:
                            DLOG_SPECTRUM_WINDOWS[windowIdx] ??
                            "blackman-harris",
                        method: DLOG_SPECTRUM_METHODS[methodIdx] ?? "sync",
                        iecValue:
                            DLOG_SPECTRUM_IEC_VALUES[iecValueIdx] ?? "group",
                        average: DLOG_SPECTRUM_AVERAGES[averageIdx] ?? "off",
                        limitClass:
                            DLOG_SPECTRUM_LIMIT_CLASSES[limitClassIdx] ?? "off",
                        sourceColumn,
                        limitVoltageColumn,
                        harmonics: harmonics > 0 ? harmonics : 40,
                        height:
                            isFinite(height) && height > 0 ? height : 0.45,
                        fundamental: isFinite(fundamental) ? fundamental : 0,
                        limitPower: isFinite(limitPower) ? limitPower : 0,
                        limitPowerFactor: isFinite(limitPowerFactor)
                            ? limitPowerFactor
                            : 0
                    };
                }
            }

            // advance to next field (handles known and unknown fields identically)
            offset = fieldEnd;
        }
    }

    if (readUInt32(0) !== DLOG_MAGIC1) {
        return undefined;
    }

    if (readUInt32(4) !== DLOG_MAGIC2) {
        return undefined;
    }

    const version = readUInt16(8);
    if (version !== DLOG_VERSION1 && version !== DLOG_VERSION2) {
        return undefined;
    }

    let dataOffset = version == 1 ? 28 : readUInt32(12);
    if (dataOffset > data.length) {
        return undefined;
    }

    let comment: string | undefined = undefined;

    let xAxis: IDlogXAxis<UnitType> = {
        dlogUnit: Unit.UNIT_SECOND,
        unit: getUnit(Unit.UNIT_SECOND),
        step: 1,
        range: {
            min: 0,
            max: 1
        },
        label: "",
        scaleType: ScaleType.LINEAR
    };

    let yAxisDefined = false;
    let yAxis: IDlogYAxis<UnitType> = {
        dlogUnit: Unit.UNIT_UNKNOWN,
        dataType: DataType.DATA_TYPE_FLOAT,
        unit: getUnit(Unit.UNIT_UNKNOWN),
        range: {
            min: 0,
            max: 1
        },
        label: "",
        channelIndex: -1,
        transformOffset: 0,
        transformScale: 1.0
    };

    let yAxisScaleType = ScaleType.LINEAR;

    let yAxes: IDlogYAxis<UnitType>[] = [];

    let startTime = undefined;
    let duration = 0;
    let dataContainsSampleValidityBit = false;
    let hasJitterColumn = false;

    let dataSize = 0;
    let bookmarksSize = 0;

    if (version == 1) {
        xAxis.step = readFloat(16);

        readColumns();

        startTime = new Date(readUInt32(24) * 1000);
        hasJitterColumn = version === 1 ? !!(readUInt16(10) & 0x0001) : false;
    } else {
        readFields();
        hasJitterColumn = false;
    }

    setNamesAndColors(yAxes);

    // Determine if rows start with a sample validity bit.
    // If FIELD_ID_DATA_CONTAINS_SAMPLE_VALIDITY_BIT was explicitly present, respect it;
    // otherwise keep legacy heuristic for older BB3 firmware files.
    let hasIsValidBit = false;
    if (hasValidityBitField) {
        hasIsValidBit = dataContainsSampleValidityBit;
    } else {
        for (let yAxisIndex = 0; yAxisIndex < yAxes.length; yAxisIndex++) {
            const col = yAxes[yAxisIndex];
            if (
                col.dataType != DataType.DATA_TYPE_FLOAT &&
                col.dataType != DataType.DATA_TYPE_DOUBLE
            ) {
                hasIsValidBit = true;
                break;
            }
        }
    }

    let columnDataIndexes: number[] = [];
    let columnBitMask: number[] = [];
    let numBytesPerRow: number = 0;

    let columnDataIndex = hasJitterColumn ? 1 : 0;
    let bitMask = 0;

    if (hasIsValidBit) {
        bitMask = 0x80;
    }

    for (let yAxisIndex = 0; yAxisIndex < yAxes.length; yAxisIndex++) {
        const col = yAxes[yAxisIndex];

        if (col.dataType == DataType.DATA_TYPE_BIT) {
            if (bitMask == 0) {
                bitMask = 0x80;
            } else {
                bitMask >>= 1;
            }

            columnDataIndexes[yAxisIndex] = columnDataIndex;
            columnBitMask[yAxisIndex] = bitMask;

            if (bitMask == 1) {
                columnDataIndex += 1;
                bitMask = 0;
            }
        } else {
            if (bitMask != 0) {
                columnDataIndex += 1;
                bitMask = 0;
            }

            columnDataIndexes[yAxisIndex] = columnDataIndex;

            if (col.dataType == DataType.DATA_TYPE_INT16_BE) {
                columnDataIndex += 2;
            } else if (col.dataType == DataType.DATA_TYPE_INT24_BE) {
                columnDataIndex += 3;
            } else if (col.dataType == DataType.DATA_TYPE_FLOAT) {
                columnDataIndex += 4;
            } else if (col.dataType == DataType.DATA_TYPE_DOUBLE) {
                columnDataIndex += 8;
            } else {
                console.error("Unknown data type", col.dataType);
            }
        }
    }

    if (bitMask != 0) {
        columnDataIndex += 1;
    }

    numBytesPerRow = columnDataIndex;

    const bookmarks: DlogBookmark[] = [];
    if (dataSize != 0 && bookmarksSize != 0) {
        let offset = dataOffset + dataSize * numBytesPerRow;
        let textOffset =
            offset + (bookmarksSize + 1) * NUM_BYTES_PER_BOOKMARK_IN_INDEX;
        if (textOffset <= data.length) {
            for (let i = 0; i < bookmarksSize; i++) {
                let sampleIndex = readUInt32(offset);
                offset += 4;

                let textIndexStart = readUInt32(offset);
                offset += 4;

                let textIndexEnd = readUInt32(offset + 4);

                let text = readString(
                    textOffset + textIndexStart,
                    textOffset + textIndexEnd
                );
                bookmarks.push({
                    sampleIndex,
                    value: sampleIndex * xAxis.step,
                    text
                });
            }
        }
    }

    let length =
        dataSize != 0
            ? dataSize
            : numBytesPerRow > 0
              ? Math.floor((data.length - dataOffset) / numBytesPerRow)
              : 0;

    if (!yAxisDefined && yAxes.length > 0) {
        yAxis = yAxes[0];
    }

    const getValue = (rowIndex: number, columnIndex: number) => {
        let offset = dataOffset + rowIndex * numBytesPerRow;
        if (offset + numBytesPerRow > data.length) {
            return NaN;
        }

        if (!hasIsValidBit || readUInt8(offset) & 0x80) {
            offset += columnDataIndexes[columnIndex];

            const column = yAxes[columnIndex];
            const dataType = column.dataType;

            if (dataType == DataType.DATA_TYPE_BIT) {
                return readUInt8(offset) & columnBitMask[columnIndex]
                    ? 1.0
                    : 0.0;
            }
            if (dataType == DataType.DATA_TYPE_INT16_BE) {
                return (
                    column.transformOffset +
                    column.transformScale * readInt16BE(offset)
                );
            }
            if (dataType == DataType.DATA_TYPE_INT24_BE) {
                return (
                    column.transformOffset +
                    column.transformScale * readInt24BE(offset)
                );
            }

            if (dataType == DataType.DATA_TYPE_FLOAT) {
                return readFloat(offset);
            }

            if (dataType == DataType.DATA_TYPE_DOUBLE) {
                return readDouble(offset);
            }

            console.error("Unknown data type", dataType);
        }

        return NaN;
    };

    return {
        version,
        comment,
        xAxis,
        yAxis,
        yAxisScaleType,
        yAxes,
        dataOffset,
        bookmarks,
        columnDataIndexes,
        columnBitMask,
        numBytesPerRow,
        length,
        startTime,
        duration,
        dataContainsSampleValidityBit: hasIsValidBit,
        hasJitterColumn,
        viewState,
        getValue
    };
}

// The names of the columns (IDlogYAxis.name) and their colors (the field
// colors of the BB3+ themes "Dark" and "Light").
function setNamesAndColors<UnitType>(yAxes: IDlogYAxis<UnitType>[]) {
    const labelled = yAxes.filter(yAxis => yAxis.label);
    const names = getUniqueNames(
        labelled.map(yAxis => ({
            label: yAxis.label!,
            channelLabel: yAxis.channelLabel ?? "",
            slotLabel: yAxis.slotLabel ?? ""
        }))
    );
    labelled.forEach((yAxis, i) => (yAxis.name = names[i]));

    yAxes.forEach((yAxis, i) => {
        if (!yAxis.label && yAxis.channelIndex < 0) {
            yAxis.name = `Y${i + 1}`;
        }
        yAxis.color = getThemeColor(yAxis.fieldColor, DARK_THEME);
        yAxis.colorInverse = getThemeColor(yAxis.fieldColor, LIGHT_THEME);
    });
}

export const EMPTY_DLOG: IDlog<IUnit> = {
    version: 2,
    xAxis: {
        dlogUnit: Unit.UNIT_SECOND,
        unit: TIME_UNIT,
        step: 1,
        scaleType: ScaleType.LINEAR,
        range: {
            min: 0,
            max: 1
        },
        label: ""
    },
    yAxis: {
        dataType: DataType.DATA_TYPE_FLOAT,
        dlogUnit: Unit.UNIT_UNKNOWN,
        unit: UNKNOWN_UNIT,
        range: {
            min: 0,
            max: 1
        },
        label: "",
        channelIndex: -1,
        transformOffset: 0,
        transformScale: 1.0
    },
    yAxisScaleType: ScaleType.LINEAR,
    yAxes: [],
    dataOffset: 0,
    bookmarks: [],
    dataContainsSampleValidityBit: false,
    columnDataIndexes: [0],
    columnBitMask: [0],
    numBytesPerRow: 1,
    length: 0,
    startTime: undefined,
    duration: 0,
    hasJitterColumn: false,
    getValue: (rowIndex: number, columnIndex: number) => 0
};
