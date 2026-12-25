// The edits of a DLOG file: what the user changed while looking at it (the
// view, the markers, the measurements, the spectrum, the bookmarks, the
// comment). BB3+ and Studio both write and read them. They are at the end of
// the file, after the bookmarks, so the header and the rows never change:
//
//   slot A, slot B   of the same size S
//   U32              S
//   U32              0
//   8 bytes          "EEZ-EDIT"
//
// A slot:
//
//   U32   CRC-32 of the next 8 + L bytes
//   U32   number, 0: the slot is empty
//   U32   L
//   L     fields: U16 length (with itself and the ID), U8 ID, value
//   ...   0 up to the end of the slot
//
// The slot with a right CRC and the higher number counts. A position is a value on
// the horizontal axis of the file (its minimum + row * step), on a
// logarithmic axis the decimal logarithm of the value.

const EditFields = {
    COMMENT: 1, // string, replaces the one of the header
    BOOKMARKS_SIZE: 6, // U32, the bookmarks are the fields EDIT_BOOKMARK

    // of a column: U8 index of the column, from 1, before the value
    Y_HIDDEN: 47, // U8
    Y_CUSTOM_COLOR: 48, // string: "#RRGGBB" or "Dark=#RRGGBB;Light=#RRGGBB"
    Y_MEASUREMENTS: 49, // U32, a bit for each of DLOG_MEASUREMENT_KINDS

    VIEW_X_SPAN: 60, // double, not there: all of the axis
    VIEW_X_END: 61, // double, position
    VIEW_OPTIONS: 62, // U8 flags, U8 size of the readout (px)
    VIEW_Y_AXIS: 63, // one for each unit
    MARKERS: 64,
    SPECTRUM: 65,
    VIEW_TRACES: 66, // U16 for each column, from 1, in the order drawn
    ANALYSIS: 67,
    EDIT_BOOKMARK: 69 // U32 row, string
} as const;

const COLUMN_FIELDS: number[] = [
    EditFields.Y_HIDDEN,
    EditFields.Y_CUSTOM_COLOR,
    EditFields.Y_MEASUREMENTS
];

// Special axis unit code in VIEW_Y_AXIS for the digital bits plot
export const DLOG_AXIS_UNIT_BITS = 254;

// the bits of Y_MEASUREMENTS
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
    "nduty",
    "integral"
] as const;

export type DlogMeasurementKind = (typeof DLOG_MEASUREMENT_KINDS)[number];

export function measurementsToMask(measurements: readonly string[]): number {
    let mask = 0;
    for (const measurement of measurements) {
        const bit = DLOG_MEASUREMENT_KINDS.indexOf(
            measurement as DlogMeasurementKind
        );
        if (bit >= 0) {
            mask |= 1 << bit;
        }
    }
    return mask >>> 0;
}

export function maskToMeasurements(mask: number): DlogMeasurementKind[] {
    return DLOG_MEASUREMENT_KINDS.filter((_, i) => (mask & (1 << i)) != 0);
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

export const DLOG_MARKER_IDS = ["x1", "x2", "y1", "y2"] as const;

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
    // positions, NaN: not set
    x1: number;
    x2: number;
    // values, NaN: not set
    y1: number;
    y2: number;
    selected?: (typeof DLOG_MARKER_IDS)[number];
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

export interface IDlogRange {
    from: number;
    to: number;
}

// The zooms and the cursors count only while the same time of the same column
// is analysed.
export interface IDlogAnalysisState {
    // positions
    analysed?: IDlogRange;
    // seconds from the first sample analysed
    signalZoom?: IDlogRange;
    // Hz, on a logarithmic axis their decimal logarithms
    spectrumZoom?: IDlogRange;
    // the numbers of the harmonics
    harmonicsZoom?: IDlogRange;
    // seconds from the first sample analysed
    signalCursor?: number;
    // Hz
    spectrumCursor?: number;
    // 0: none
    selectedHarmonic: number;
}

export interface IDlogViewState {
    xSpan?: number;
    // position
    xEnd?: number;
    alignAxes?: boolean;
    showOptions?: boolean;
    channelColors?: boolean;
    // a lane for each unit, else all of them in one plot
    unitLanes?: boolean;
    // the measurements and the analysis are of the time between the X markers
    measureMarkers?: boolean;
    readoutSize?: number;
    yAxes?: IDlogViewAxisState[];
    markers?: IDlogMarkersState;
    spectrum?: IDlogSpectrumState;
    analysis?: IDlogAnalysisState;
    // 1-based column indexes in the order they are drawn, the ones that are
    // not here come after them
    traces?: number[];
}

export interface IDlogColumnEdits {
    hidden?: boolean;
    customColor?: string;
    // undefined: nothing is chosen, what the program shows then
    measurements?: readonly DlogMeasurementKind[];
}

export interface DlogBookmarkInput {
    sampleIndex: number;
    text: string;
}

export interface IDlogEdits {
    comment?: string;
    // undefined: the ones after the rows
    bookmarks?: DlogBookmarkInput[];
    // by the index of the column, from 0
    columns: IDlogColumnEdits[];
    viewState?: IDlogViewState;
    // the fields with the IDs that are not known here
    unknownFields: Uint8Array[];
}

////////////////////////////////////////////////////////////////////////////////
// CRC-32 (IEEE 802.3)

const CRC_TABLE = new Uint32Array(256).map((_, i) => {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) {
        crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    return crc;
});

function crc32(data: Uint8Array) {
    let crc = 0xffffffff;
    for (const byte of data) {
        crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
    }
    return (crc ^ 0xffffffff) >>> 0;
}

////////////////////////////////////////////////////////////////////////////////
// The slots

const FOOTER_MAGIC = Buffer.from("EEZ-EDIT", "ascii");
const FOOTER_SIZE = 16;
const SLOT_HEADER_SIZE = 12;
const SLOT_SIZE_UNIT = 1024;
const MIN_SLOT_SIZE = 4096;
// room for later changes
const SLOT_RESERVE = 1.5;

function asBuffer(data: Uint8Array) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

// where the slots at the end of the first size bytes start, undefined: there
// are none
function findSlots(buffer: Buffer, size: number) {
    const footer = size - FOOTER_SIZE;
    if (
        footer < 0 ||
        !buffer.subarray(footer + 8, size).equals(FOOTER_MAGIC)
    ) {
        return undefined;
    }
    const slotSize = buffer.readUInt32LE(footer);
    const start = footer - 2 * slotSize;
    return slotSize >= SLOT_HEADER_SIZE && start >= 0
        ? { start, slotSize }
        : undefined;
}

// the fields of the edits of a file, undefined: it has none
export function readEditFields(file: Uint8Array): Uint8Array | undefined {
    const buffer = asBuffer(file);
    const slots = findSlots(buffer, buffer.length);
    if (!slots) {
        return undefined;
    }
    let newest = 0;
    let fields: Uint8Array | undefined;
    for (let i = 0; i < 2; i++) {
        const slot = buffer.subarray(
            slots.start + i * slots.slotSize,
            slots.start + (i + 1) * slots.slotSize
        );
        const number = slot.readUInt32LE(4);
        const end = SLOT_HEADER_SIZE + slot.readUInt32LE(8);
        if (
            number > newest &&
            end <= slot.length &&
            crc32(slot.subarray(4, end)) == slot.readUInt32LE(0)
        ) {
            newest = number;
            fields = slot.subarray(SLOT_HEADER_SIZE, end);
        }
    }
    return fields;
}

// the file up to its edits (also the ones before that are not used any more)
export function cutEdits(file: Uint8Array): Uint8Array {
    const buffer = asBuffer(file);
    let size = buffer.length;
    for (;;) {
        const slots = findSlots(buffer, size);
        if (!slots) {
            return file.subarray(0, size);
        }
        size = slots.start;
    }
}

// what is after the bookmarks of a file with the fields
export function makeEdits(fields: Uint8Array): Buffer {
    const slotSize = Math.max(
        MIN_SLOT_SIZE,
        Math.ceil((fields.length * SLOT_RESERVE) / SLOT_SIZE_UNIT) *
            SLOT_SIZE_UNIT
    );
    const edits = Buffer.alloc(2 * slotSize + FOOTER_SIZE);
    edits.writeUInt32LE(1, 4);
    edits.writeUInt32LE(fields.length, 8);
    edits.set(fields, SLOT_HEADER_SIZE);
    edits.writeUInt32LE(
        crc32(edits.subarray(4, SLOT_HEADER_SIZE + fields.length)),
        0
    );
    edits.writeUInt32LE(slotSize, 2 * slotSize);
    edits.set(FOOTER_MAGIC, 2 * slotSize + 8);
    return edits;
}

////////////////////////////////////////////////////////////////////////////////
// Decoding

function decodeViewAxis(value: Buffer): IDlogViewAxisState | undefined {
    if (value.length < 18) {
        return undefined;
    }
    const flags = value[1];
    const axis: IDlogViewAxisState = {
        unit: value[0],
        mode: DLOG_AXIS_MODES[flags & 3],
        includeZero: (flags & 4) != 0,
        side: (flags & 8) != 0 ? "right" : "left",
        min: value.readDoubleLE(2),
        max: value.readDoubleLE(10)
    };
    if ((flags & 16) != 0 && value.length >= 34) {
        axis.enteredMin = value.readDoubleLE(18);
        axis.enteredMax = value.readDoubleLE(26);
    }
    return axis;
}

function decodeMarkers(value: Buffer): IDlogMarkersState | undefined {
    if (value.length < 35) {
        return undefined;
    }
    const flags = value[0];
    const position = (i: number) =>
        (flags & (4 << i)) != 0 ? value.readDoubleLE(3 + 8 * i) : NaN;
    return {
        markersX: (flags & 1) != 0,
        markersY: (flags & 2) != 0,
        markerTraceColumn: value.readUInt16LE(1),
        x1: position(0),
        x2: position(1),
        y1: position(2),
        y2: position(3),
        selected: DLOG_MARKER_IDS[(value[35] ?? 0) - 1]
    };
}

function decodeSpectrum(value: Buffer): IDlogSpectrumState | undefined {
    if (value.length < 40) {
        return undefined;
    }
    const flags = value[0];
    const harmonics = value.readUInt16LE(10);
    const height = value.readFloatLE(12);
    const number = (offset: number) => {
        const number = value.readDoubleLE(offset);
        return isFinite(number) ? number : 0;
    };
    return {
        shown: (flags & 1) != 0,
        view: (flags & 2) != 0 ? "harmonics" : "spectrum",
        scale: (flags & 4) != 0 ? "linear" : "db",
        axis: (flags & 8) != 0 ? "linear" : "log",
        range: (flags & 16) != 0 ? "harmonics" : "all",
        iecSmoothing: (flags & 32) != 0,
        thdOf: (flags & 64) != 0 ? "total" : "fundamental",
        window: DLOG_SPECTRUM_WINDOWS[value[1]] ?? "blackman-harris",
        method: DLOG_SPECTRUM_METHODS[value[2]] ?? "sync",
        iecValue: DLOG_SPECTRUM_IEC_VALUES[value[3]] ?? "group",
        average: DLOG_SPECTRUM_AVERAGES[value[4]] ?? "off",
        limitClass: DLOG_SPECTRUM_LIMIT_CLASSES[value[5]] ?? "off",
        sourceColumn: value.readUInt16LE(6),
        limitVoltageColumn: value.readUInt16LE(8),
        harmonics: harmonics > 0 ? harmonics : 40,
        height: isFinite(height) && height > 0 ? height : 0.45,
        fundamental: number(16),
        limitPower: number(24),
        limitPowerFactor: number(32)
    };
}

const ANALYSIS_SIZE = 83;

function decodeAnalysis(value: Buffer): IDlogAnalysisState | undefined {
    if (value.length < ANALYSIS_SIZE) {
        return undefined;
    }
    const flags = value[0];
    const range = (i: number): IDlogRange | undefined =>
        (flags & (1 << i)) != 0
            ? {
                  from: value.readDoubleLE(1 + 16 * i),
                  to: value.readDoubleLE(9 + 16 * i)
              }
            : undefined;
    return {
        analysed: range(0),
        signalZoom: range(1),
        spectrumZoom: range(2),
        harmonicsZoom: range(3),
        signalCursor: (flags & 16) != 0 ? value.readDoubleLE(65) : undefined,
        spectrumCursor: (flags & 32) != 0 ? value.readDoubleLE(73) : undefined,
        selectedHarmonic: value.readUInt16LE(81)
    };
}

export function decodeEditFields(fields: Uint8Array): IDlogEdits {
    const buffer = asBuffer(fields);
    const edits: IDlogEdits = { columns: [], unknownFields: [] };
    let viewState: IDlogViewState | undefined;
    const setView = (changes: IDlogViewState) => {
        viewState = { ...viewState, ...changes };
    };

    let offset = 0;
    while (offset + 3 <= buffer.length) {
        const end = offset + buffer.readUInt16LE(offset);
        if (end < offset + 3 || end > buffer.length) {
            break;
        }
        const id = buffer[offset + 2];
        const field = buffer.subarray(offset, end);
        const value = field.subarray(3);
        offset = end;

        if (COLUMN_FIELDS.includes(id)) {
            const index = (value[0] ?? 0) - 1;
            const columnValue = value.subarray(1);
            if (index < 0) {
                continue;
            }
            const column = (edits.columns[index] ??= {});
            if (id == EditFields.Y_HIDDEN) {
                column.hidden = (columnValue[0] ?? 0) != 0;
            } else if (id == EditFields.Y_CUSTOM_COLOR) {
                column.customColor = columnValue.toString("utf8") || undefined;
            } else if (columnValue.length >= 4) {
                column.measurements = maskToMeasurements(
                    columnValue.readUInt32LE(0)
                );
            }
        } else if (id == EditFields.COMMENT) {
            edits.comment = value.toString("utf8");
        } else if (id == EditFields.BOOKMARKS_SIZE) {
            edits.bookmarks ??= [];
        } else if (id == EditFields.EDIT_BOOKMARK) {
            if (value.length >= 4) {
                (edits.bookmarks ??= []).push({
                    sampleIndex: value.readUInt32LE(0),
                    text: value.toString("utf8", 4)
                });
            }
        } else if (id == EditFields.VIEW_X_SPAN) {
            const xSpan = value.length >= 8 ? value.readDoubleLE(0) : 0;
            if (xSpan > 0 && isFinite(xSpan)) {
                setView({ xSpan });
            }
        } else if (id == EditFields.VIEW_X_END) {
            const xEnd = value.length >= 8 ? value.readDoubleLE(0) : NaN;
            if (isFinite(xEnd)) {
                setView({ xEnd });
            }
        } else if (id == EditFields.VIEW_OPTIONS) {
            if (value.length >= 2) {
                const flags = value[0];
                setView({
                    alignAxes: (flags & 1) != 0,
                    showOptions: (flags & 2) != 0,
                    channelColors: (flags & 4) != 0,
                    unitLanes: (flags & 8) != 0,
                    measureMarkers: (flags & 16) != 0,
                    readoutSize: value[1] || undefined
                });
            }
        } else if (id == EditFields.VIEW_Y_AXIS) {
            const axis = decodeViewAxis(value);
            if (axis) {
                setView({ yAxes: [...(viewState?.yAxes ?? []), axis] });
            }
        } else if (id == EditFields.MARKERS) {
            setView({ markers: decodeMarkers(value) });
        } else if (id == EditFields.SPECTRUM) {
            setView({ spectrum: decodeSpectrum(value) });
        } else if (id == EditFields.ANALYSIS) {
            setView({ analysis: decodeAnalysis(value) });
        } else if (id == EditFields.VIEW_TRACES) {
            const traces: number[] = [];
            for (let i = 0; i + 2 <= value.length; i += 2) {
                traces.push(value.readUInt16LE(i));
            }
            setView({ traces });
        } else {
            edits.unknownFields.push(field);
        }
    }
    edits.viewState = viewState;
    return edits;
}

////////////////////////////////////////////////////////////////////////////////
// Encoding

const MAX_FIELD_LENGTH = 0xffff;

// the text in UTF-8, cut to the length between two characters
export function encodeText(text: string, maxLength: number) {
    const buffer = Buffer.from(text, "utf8");
    if (buffer.length <= maxLength) {
        return buffer;
    }
    let length = maxLength;
    while (length > 0 && (buffer[length] & 0xc0) == 0x80) {
        length--;
    }
    return buffer.subarray(0, length);
}

// the fields one after another, also the meta fields of the header
export class FieldWriter {
    parts: Uint8Array[] = [];

    field(id: number, index: number | undefined, value: Uint8Array) {
        const header = Buffer.alloc(index == undefined ? 3 : 4);
        header.writeUInt16LE(header.length + value.length, 0);
        header.writeUInt8(id, 2);
        if (index != undefined) {
            header.writeUInt8(index, 3);
        }
        this.parts.push(header, value);
    }

    u8(id: number, value: number, index?: number) {
        this.field(id, index, Buffer.from([value & 0xff]));
    }

    u32(id: number, value: number, index?: number) {
        const buffer = Buffer.alloc(4);
        buffer.writeUInt32LE(value >>> 0, 0);
        this.field(id, index, buffer);
    }

    float(id: number, value: number, index?: number) {
        const buffer = Buffer.alloc(4);
        buffer.writeFloatLE(value, 0);
        this.field(id, index, buffer);
    }

    double(id: number, value: number, index?: number) {
        const buffer = Buffer.alloc(8);
        buffer.writeDoubleLE(value, 0);
        this.field(id, index, buffer);
    }

    string(id: number, value: string, index?: number) {
        this.field(id, index, encodeText(value, MAX_FIELD_LENGTH - 4));
    }

    get size() {
        return this.parts.reduce((size, part) => size + part.length, 0);
    }
}

function indexIn(values: readonly string[], value: string) {
    return Math.max(0, values.indexOf(value));
}

function makeFlags(...flags: (boolean | undefined)[]) {
    return flags.reduce((all, flag, i) => (flag ? all | (1 << i) : all), 0);
}

function encodeViewAxis(axis: IDlogViewAxisState) {
    const { enteredMin, enteredMax } = axis;
    const hasEntered =
        enteredMin != undefined &&
        enteredMax != undefined &&
        isFinite(enteredMin) &&
        isFinite(enteredMax);
    const value = Buffer.alloc(hasEntered ? 34 : 18);
    value[0] = axis.unit;
    value[1] =
        indexIn(DLOG_AXIS_MODES, axis.mode) |
        (makeFlags(axis.includeZero, axis.side == "right", hasEntered) << 2);
    value.writeDoubleLE(axis.min, 2);
    value.writeDoubleLE(axis.max, 10);
    if (hasEntered) {
        value.writeDoubleLE(enteredMin, 18);
        value.writeDoubleLE(enteredMax, 26);
    }
    return value;
}

function encodeMarkers(markers: IDlogMarkersState) {
    const positions = DLOG_MARKER_IDS.map(id => markers[id]);
    const value = Buffer.alloc(36);
    value[0] = makeFlags(
        markers.markersX,
        markers.markersY,
        ...positions.map(isFinite)
    );
    value.writeUInt16LE(markers.markerTraceColumn, 1);
    positions.forEach((position, i) =>
        value.writeDoubleLE(isFinite(position) ? position : NaN, 3 + 8 * i)
    );
    value[35] = markers.selected
        ? DLOG_MARKER_IDS.indexOf(markers.selected) + 1
        : 0;
    return value;
}

function encodeSpectrum(spectrum: IDlogSpectrumState) {
    const value = Buffer.alloc(40);
    value[0] = makeFlags(
        spectrum.shown,
        spectrum.view == "harmonics",
        spectrum.scale == "linear",
        spectrum.axis == "linear",
        spectrum.range == "harmonics",
        spectrum.iecSmoothing,
        spectrum.thdOf == "total"
    );
    value[1] = indexIn(DLOG_SPECTRUM_WINDOWS, spectrum.window);
    value[2] = indexIn(DLOG_SPECTRUM_METHODS, spectrum.method);
    value[3] = indexIn(DLOG_SPECTRUM_IEC_VALUES, spectrum.iecValue);
    value[4] = indexIn(DLOG_SPECTRUM_AVERAGES, spectrum.average);
    value[5] = indexIn(DLOG_SPECTRUM_LIMIT_CLASSES, spectrum.limitClass);
    value.writeUInt16LE(spectrum.sourceColumn, 6);
    value.writeUInt16LE(spectrum.limitVoltageColumn, 8);
    value.writeUInt16LE(spectrum.harmonics, 10);
    value.writeFloatLE(spectrum.height, 12);
    value.writeDoubleLE(spectrum.fundamental, 16);
    value.writeDoubleLE(spectrum.limitPower, 24);
    value.writeDoubleLE(spectrum.limitPowerFactor, 32);
    return value;
}

function encodeAnalysis(analysis: IDlogAnalysisState) {
    const value = Buffer.alloc(ANALYSIS_SIZE);
    const ranges = [
        analysis.analysed,
        analysis.signalZoom,
        analysis.spectrumZoom,
        analysis.harmonicsZoom
    ];
    const cursors = [analysis.signalCursor, analysis.spectrumCursor];
    value[0] = makeFlags(
        ...ranges.map(range => range != undefined),
        ...cursors.map(cursor => cursor != undefined)
    );
    ranges.forEach((range, i) => {
        value.writeDoubleLE(range?.from ?? 0, 1 + 16 * i);
        value.writeDoubleLE(range?.to ?? 0, 9 + 16 * i);
    });
    cursors.forEach((cursor, i) =>
        value.writeDoubleLE(cursor ?? NaN, 65 + 8 * i)
    );
    value.writeUInt16LE(analysis.selectedHarmonic, 81);
    return value;
}

function writeViewState(writer: FieldWriter, viewState: IDlogViewState) {
    const { xSpan, xEnd, markers, spectrum, analysis, traces } = viewState;
    if (xSpan != undefined && xSpan > 0 && isFinite(xSpan)) {
        writer.double(EditFields.VIEW_X_SPAN, xSpan);
        if (xEnd != undefined && isFinite(xEnd)) {
            writer.double(EditFields.VIEW_X_END, xEnd);
        }
    }
    const options = [
        viewState.alignAxes,
        viewState.showOptions,
        viewState.channelColors,
        viewState.unitLanes,
        viewState.measureMarkers
    ];
    if (
        viewState.readoutSize != undefined ||
        options.some(option => option != undefined)
    ) {
        writer.field(
            EditFields.VIEW_OPTIONS,
            undefined,
            Buffer.from([makeFlags(...options), viewState.readoutSize ?? 0])
        );
    }
    for (const axis of viewState.yAxes ?? []) {
        writer.field(EditFields.VIEW_Y_AXIS, undefined, encodeViewAxis(axis));
    }
    if (markers) {
        writer.field(EditFields.MARKERS, undefined, encodeMarkers(markers));
    }
    if (spectrum) {
        writer.field(EditFields.SPECTRUM, undefined, encodeSpectrum(spectrum));
    }
    if (analysis) {
        writer.field(EditFields.ANALYSIS, undefined, encodeAnalysis(analysis));
    }
    if (traces && traces.length > 0) {
        const value = Buffer.alloc(2 * traces.length);
        traces.forEach((column, i) => value.writeUInt16LE(column, 2 * i));
        writer.field(EditFields.VIEW_TRACES, undefined, value);
    }
}

// the number of columns the U8 index can have
const MAX_COLUMNS = 255;

export function encodeEditFields(edits: IDlogEdits): Buffer {
    const writer = new FieldWriter();
    if (edits.comment != undefined) {
        writer.string(EditFields.COMMENT, edits.comment);
    }
    if (edits.bookmarks) {
        writer.u32(EditFields.BOOKMARKS_SIZE, edits.bookmarks.length);
        const bookmarks = [...edits.bookmarks].sort(
            (a, b) => a.sampleIndex - b.sampleIndex
        );
        for (const { sampleIndex, text } of bookmarks) {
            const row = Buffer.alloc(4);
            row.writeUInt32LE(sampleIndex >>> 0, 0);
            writer.field(
                EditFields.EDIT_BOOKMARK,
                undefined,
                Buffer.concat([
                    row,
                    encodeText(text, MAX_FIELD_LENGTH - 3 - row.length)
                ])
            );
        }
    }
    edits.columns.slice(0, MAX_COLUMNS).forEach((column, i) => {
        const index = i + 1;
        if (column.hidden) {
            writer.u8(EditFields.Y_HIDDEN, 1, index);
        }
        if (column.customColor) {
            writer.string(EditFields.Y_CUSTOM_COLOR, column.customColor, index);
        }
        if (column.measurements) {
            writer.u32(
                EditFields.Y_MEASUREMENTS,
                measurementsToMask(column.measurements),
                index
            );
        }
    });
    if (edits.viewState) {
        writeViewState(writer, edits.viewState);
    }
    return Buffer.concat([...writer.parts, ...edits.unknownFields]);
}
