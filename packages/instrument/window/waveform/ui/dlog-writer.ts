// DLOG file (version 2) encoder and metadata updater: supports live scope
// recordings, converted Studio charts, bookmarks, and extended chart view /
// analysis state.

import {
    DataType,
    Unit,
    Fields,
    ScaleType,
    IDlogViewState,
    DlogMeasurementKind,
    measurementsToMask,
    DLOG_AXIS_MODES,
    DLOG_SPECTRUM_WINDOWS,
    DLOG_SPECTRUM_METHODS,
    DLOG_SPECTRUM_IEC_VALUES,
    DLOG_SPECTRUM_AVERAGES,
    DLOG_SPECTRUM_LIMIT_CLASSES,
    decodeDlog
} from "instrument/window/waveform/dlog-file";
import { HOST_SLOT } from "instrument/window/waveform/ui/scope-model";

const MAGIC1 = 0x2d5a4545; // "EEZ-"
const MAGIC2 = 0x474f4c44; // "DLOG"
const VERSION = 2;
const HEADER_SIZE = 16;

export interface DlogColumn {
    // the samples of the trace, NaN where missing; a bit column is the bit
    // bitIndex of the values (a missing one is 0)
    values: Float32Array | Float64Array;
    bitIndex?: number;
    dataType?: DataType;
    unit: Unit;
    // the full range of the values (a bit column 0 - 1)
    rangeMin: number;
    rangeMax: number;
    // the item label: "U", "AIN1", "DIN3"
    label: string;
    // the parts of the name and the colors (FIELD_ID_Y_MODULE ..), none
    // without a slot; HOST_SLOT (instrument-level field) has all but
    // FIELD_ID_Y_SLOT (from 1)
    module?: string;
    slot?: number;
    // the module channel, from 1
    channel?: number;
    slotLabel?: string;
    channelLabel?: string;
    pinLabel?: string;
    // theme color string: "Dark=#...;Light=#..."
    color?: string;
    channelColor?: string;
    // extended Scope View per-column state
    hidden?: boolean;
    customColor?: string;
    measurements?: readonly (DlogMeasurementKind | string)[];
}

export interface DlogBookmarkInput {
    sampleIndex: number;
    text: string;
}

export interface DlogParameters {
    comment: string;
    // UTC, seconds since 1970
    startTime: number;
    // seconds per row
    period: number;
    numRows: number;
    columns: DlogColumn[];
    xUnit?: Unit;
    xScaleType?: ScaleType;
    xLabel?: string;
    xRangeMin?: number;
    xRangeMax?: number;
    yScaleType?: ScaleType;
    bookmarks?: DlogBookmarkInput[];
    viewState?: IDlogViewState;
}

// the meta fields, as dlog_file::Writer writes them
class MetaWriter {
    parts: Buffer[] = [];

    field(id: number, index: number | undefined, value: Buffer) {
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
        this.field(id, index, Buffer.from(value, "utf8"));
    }
}

function writeViewStateFields(meta: MetaWriter, viewState: IDlogViewState) {
    if (
        viewState.xSpan != undefined &&
        viewState.xSpan > 0 &&
        isFinite(viewState.xSpan)
    ) {
        meta.double(Fields.FIELD_ID_VIEW_X_SPAN, viewState.xSpan);
    }
    if (viewState.xEnd != undefined && isFinite(viewState.xEnd)) {
        meta.double(Fields.FIELD_ID_VIEW_X_END, viewState.xEnd);
    }

    if (
        viewState.alignAxes != undefined ||
        viewState.showOptions != undefined ||
        viewState.channelColors != undefined ||
        viewState.readoutSize != undefined
    ) {
        const flags =
            (viewState.alignAxes ? 1 : 0) |
            (viewState.showOptions ? 2 : 0) |
            (viewState.channelColors ? 4 : 0);
        const buf = Buffer.alloc(2);
        buf.writeUInt8(flags, 0);
        buf.writeUInt8(viewState.readoutSize ?? 15, 1);
        meta.field(Fields.FIELD_ID_VIEW_OPTIONS, undefined, buf);
    }

    if (viewState.yAxes) {
        for (const axis of viewState.yAxes) {
            const modeIdx = Math.max(0, DLOG_AXIS_MODES.indexOf(axis.mode));
            const hasEntered =
                axis.enteredMin != undefined &&
                axis.enteredMax != undefined &&
                isFinite(axis.enteredMin) &&
                isFinite(axis.enteredMax);
            const flags =
                (modeIdx & 3) |
                (axis.includeZero ? 4 : 0) |
                (axis.side == "right" ? 8 : 0) |
                (hasEntered ? 16 : 0);
            const buf = Buffer.alloc(hasEntered ? 34 : 18);
            buf.writeUInt8(axis.unit & 0xff, 0);
            buf.writeUInt8(flags, 1);
            buf.writeDoubleLE(axis.min, 2);
            buf.writeDoubleLE(axis.max, 10);
            if (hasEntered) {
                buf.writeDoubleLE(axis.enteredMin!, 18);
                buf.writeDoubleLE(axis.enteredMax!, 26);
            }
            meta.field(Fields.FIELD_ID_VIEW_Y_AXIS, undefined, buf);
        }
    }

    if (viewState.markers) {
        const m = viewState.markers;
        const hasX1 = isFinite(m.x1);
        const hasX2 = isFinite(m.x2);
        const hasY1 = isFinite(m.y1);
        const hasY2 = isFinite(m.y2);
        const flags =
            (m.markersX ? 1 : 0) |
            (m.markersY ? 2 : 0) |
            (hasX1 ? 4 : 0) |
            (hasX2 ? 8 : 0) |
            (hasY1 ? 16 : 0) |
            (hasY2 ? 32 : 0);
        const buf = Buffer.alloc(35);
        buf.writeUInt8(flags, 0);
        buf.writeUInt16LE(m.markerTraceColumn & 0xffff, 1);
        buf.writeDoubleLE(hasX1 ? m.x1 : NaN, 3);
        buf.writeDoubleLE(hasX2 ? m.x2 : NaN, 11);
        buf.writeDoubleLE(hasY1 ? m.y1 : NaN, 19);
        buf.writeDoubleLE(hasY2 ? m.y2 : NaN, 27);
        meta.field(Fields.FIELD_ID_MARKERS, undefined, buf);
    }

    if (viewState.spectrum) {
        const s = viewState.spectrum;
        const flags =
            (s.shown ? 1 : 0) |
            (s.view == "harmonics" ? 2 : 0) |
            (s.scale == "linear" ? 4 : 0) |
            (s.axis == "linear" ? 8 : 0) |
            (s.range == "harmonics" ? 16 : 0) |
            (s.iecSmoothing ? 32 : 0) |
            (s.thdOf == "total" ? 64 : 0);
        const buf = Buffer.alloc(40);
        buf.writeUInt8(flags, 0);
        buf.writeUInt8(
            Math.max(0, DLOG_SPECTRUM_WINDOWS.indexOf(s.window)),
            1
        );
        buf.writeUInt8(
            Math.max(0, DLOG_SPECTRUM_METHODS.indexOf(s.method)),
            2
        );
        buf.writeUInt8(
            Math.max(0, DLOG_SPECTRUM_IEC_VALUES.indexOf(s.iecValue)),
            3
        );
        buf.writeUInt8(
            Math.max(0, DLOG_SPECTRUM_AVERAGES.indexOf(s.average)),
            4
        );
        buf.writeUInt8(
            Math.max(0, DLOG_SPECTRUM_LIMIT_CLASSES.indexOf(s.limitClass)),
            5
        );
        buf.writeUInt16LE(s.sourceColumn & 0xffff, 6);
        buf.writeUInt16LE(s.limitVoltageColumn & 0xffff, 8);
        buf.writeUInt16LE(s.harmonics & 0xffff, 10);
        buf.writeFloatLE(s.height, 12);
        buf.writeDoubleLE(s.fundamental, 16);
        buf.writeDoubleLE(s.limitPower, 24);
        buf.writeDoubleLE(s.limitPowerFactor, 32);
        meta.field(Fields.FIELD_ID_SPECTRUM, undefined, buf);
    }
}

function encodeBookmarks(bookmarks: DlogBookmarkInput[] | undefined): Buffer {
    if (!bookmarks || bookmarks.length === 0) {
        return Buffer.alloc(0);
    }
    const textBuffers = bookmarks.map(b => Buffer.from(b.text, "utf8"));
    const indexSize = (bookmarks.length + 1) * 8;
    const totalTextSize = textBuffers.reduce((sum, b) => sum + b.length, 0);
    const out = Buffer.alloc(indexSize + totalTextSize);

    let textOffset = 0;
    for (let i = 0; i < bookmarks.length; i++) {
        out.writeUInt32LE(bookmarks[i].sampleIndex >>> 0, i * 8);
        out.writeUInt32LE(textOffset >>> 0, i * 8 + 4);
        textBuffers[i].copy(out, indexSize + textOffset);
        textOffset += textBuffers[i].length;
    }
    // final sentinel entry: row 0, total text length
    out.writeUInt32LE(0, bookmarks.length * 8);
    out.writeUInt32LE(totalTextSize >>> 0, bookmarks.length * 8 + 4);

    return out;
}

const isBitColumn = (column: DlogColumn) =>
    column.bitIndex != undefined || column.dataType === DataType.DATA_TYPE_BIT;

const getColumnDataType = (column: DlogColumn): DataType => {
    if (isBitColumn(column)) {
        return DataType.DATA_TYPE_BIT;
    }
    if (column.dataType != undefined) {
        return column.dataType;
    }
    return column.values instanceof Float64Array
        ? DataType.DATA_TYPE_DOUBLE
        : DataType.DATA_TYPE_FLOAT;
};

export function encodeDlog(parameters: DlogParameters): Buffer {
    const { columns, numRows, period } = parameters;
    const validityBit = columns.some(isBitColumn);
    const duration = numRows * period;
    const bookmarks = parameters.bookmarks ?? [];

    const meta = new MetaWriter();
    meta.string(Fields.FIELD_ID_COMMENT, parameters.comment);
    meta.u32(Fields.FIELD_ID_START_TIME, parameters.startTime);
    meta.double(Fields.FIELD_ID_DURATION, duration);
    meta.u8(
        Fields.FIELD_ID_DATA_CONTAINS_SAMPLE_VALIDITY_BIT,
        validityBit ? 1 : 0
    );
    meta.u32(Fields.FIELD_ID_DATA_SIZE, numRows);
    meta.u32(Fields.FIELD_ID_BOOKMARKS_SIZE, bookmarks.length);
    meta.u8(Fields.FIELD_ID_X_UNIT, parameters.xUnit ?? Unit.UNIT_SECOND);
    meta.float(Fields.FIELD_ID_X_STEP, period);
    meta.u8(
        Fields.FIELD_ID_X_SCALE_TYPE,
        parameters.xScaleType ?? ScaleType.LINEAR
    );
    meta.float(Fields.FIELD_ID_X_RANGE_MIN, parameters.xRangeMin ?? 0);
    meta.float(Fields.FIELD_ID_X_RANGE_MAX, parameters.xRangeMax ?? duration);
    meta.string(Fields.FIELD_ID_X_LABEL, parameters.xLabel ?? "");

    // no default Y axis (its unit is unknown), so every column has all its
    // fields, index 1 .. number of columns
    columns.forEach((column, i) => {
        const index = i + 1;
        const dataType = getColumnDataType(column);
        meta.u8(Fields.FIELD_ID_Y_UNIT, column.unit, index);
        meta.u8(Fields.FIELD_ID_Y_DATA_TYPE, dataType, index);
        meta.float(Fields.FIELD_ID_Y_RANGE_MIN, column.rangeMin, index);
        meta.float(Fields.FIELD_ID_Y_RANGE_MAX, column.rangeMax, index);
        meta.string(Fields.FIELD_ID_Y_LABEL, column.label, index);
        meta.double(Fields.FIELD_ID_Y_TRANSFORM_OFFSET, 0, index);
        meta.double(Fields.FIELD_ID_Y_TRANSFORM_SCALE, 1, index);
        if (column.slot != undefined) {
            meta.string(Fields.FIELD_ID_Y_MODULE, column.module ?? "", index);
            if (column.slot != HOST_SLOT) {
                meta.u8(Fields.FIELD_ID_Y_SLOT, column.slot, index);
            }
            meta.u8(Fields.FIELD_ID_Y_CHANNEL, column.channel ?? 0, index);
            meta.string(
                Fields.FIELD_ID_Y_SLOT_LABEL,
                column.slotLabel ?? "",
                index
            );
            meta.string(
                Fields.FIELD_ID_Y_CHANNEL_LABEL,
                column.channelLabel ?? "",
                index
            );
            if (column.pinLabel) {
                meta.string(
                    Fields.FIELD_ID_Y_PIN_LABEL,
                    column.pinLabel,
                    index
                );
            }
            meta.string(Fields.FIELD_ID_Y_COLOR, column.color ?? "", index);
            meta.string(
                Fields.FIELD_ID_Y_CHANNEL_COLOR,
                column.channelColor ?? "",
                index
            );
        } else if (column.color) {
            meta.string(Fields.FIELD_ID_Y_COLOR, column.color, index);
        }

        if (column.hidden) {
            meta.u8(Fields.FIELD_ID_Y_HIDDEN, 1, index);
        }
        if (column.customColor) {
            meta.string(
                Fields.FIELD_ID_Y_CUSTOM_COLOR,
                column.customColor,
                index
            );
        }
        const measMask = measurementsToMask(column.measurements);
        if (measMask !== 0) {
            meta.u32(Fields.FIELD_ID_Y_MEASUREMENTS, measMask, index);
        }
    });
    meta.u8(
        Fields.FIELD_ID_Y_SCALE_TYPE,
        parameters.yScaleType ?? ScaleType.LINEAR
    );

    if (parameters.viewState) {
        writeViewStateFields(meta, parameters.viewState);
    }

    // the end of the meta fields, the rows start at a multiple of 4
    const metaSize = meta.parts.reduce((size, part) => size + part.length, 0);
    const metaEnd = HEADER_SIZE + metaSize + 2;
    const dataOffset = Math.ceil(metaEnd / 4) * 4;

    // A row: the validity bit, the bit columns from the most significant bit
    // of a byte down, non-bit columns at the next byte, row ends on byte boundary.
    let rowSize = 0;
    {
        let mask = 0;
        const bit = () => {
            mask = mask == 0 ? 0x80 : mask >> 1;
            if (mask == 1) {
                rowSize++;
                mask = 0;
            }
        };
        const flush = () => {
            if (mask != 0) {
                rowSize++;
                mask = 0;
            }
        };
        if (validityBit) {
            bit();
        }
        for (const column of columns) {
            const dt = getColumnDataType(column);
            if (dt === DataType.DATA_TYPE_BIT) {
                bit();
            } else {
                flush();
                rowSize += dt === DataType.DATA_TYPE_DOUBLE ? 8 : 4;
            }
        }
        flush();
    }

    const bookmarkBuf = encodeBookmarks(bookmarks);
    const file = Buffer.alloc(dataOffset + numRows * rowSize + bookmarkBuf.length);
    file.writeUInt32LE(MAGIC1, 0);
    file.writeUInt32LE(MAGIC2, 4);
    file.writeUInt16LE(VERSION, 8);
    file.writeUInt16LE(columns.length, 10);
    file.writeUInt32LE(dataOffset, 12);
    let offset = HEADER_SIZE;
    for (const part of meta.parts) {
        part.copy(file, offset);
        offset += part.length;
    }
    // the U16 0 and the padding are already 0

    offset = dataOffset;
    let bits = 0;
    let mask = 0;
    const writeBit = (on: boolean) => {
        mask = mask == 0 ? 0x80 : mask >> 1;
        if (on) {
            bits |= mask;
        }
        if (mask == 1) {
            flushBits();
        }
    };
    const flushBits = () => {
        if (mask != 0) {
            file[offset++] = bits;
            bits = 0;
            mask = 0;
        }
    };
    for (let row = 0; row < numRows; row++) {
        if (validityBit) {
            // a row without any sample is not valid
            let valid = false;
            for (let i = 0; i < columns.length && !valid; i++) {
                valid = !isNaN(columns[i].values[row]);
            }
            writeBit(valid);
        }
        for (const column of columns) {
            const value = column.values[row];
            const dt = getColumnDataType(column);
            if (dt === DataType.DATA_TYPE_BIT) {
                const on =
                    column.bitIndex != undefined
                        ? !isNaN(value) && ((value >> column.bitIndex) & 1) != 0
                        : !isNaN(value) && value !== 0;
                writeBit(on);
            } else if (dt === DataType.DATA_TYPE_DOUBLE) {
                flushBits();
                file.writeDoubleLE(value, offset);
                offset += 8;
            } else {
                flushBits();
                file.writeFloatLE(value, offset);
                offset += 4;
            }
        }
        flushBits();
    }

    if (bookmarkBuf.length > 0) {
        bookmarkBuf.copy(file, offset);
    }

    return file;
}

export interface DlogMetaPatch {
    comment?: string;
    columns?: {
        hidden?: boolean;
        customColor?: string;
        measurements?: readonly (DlogMeasurementKind | string)[];
    }[];
    viewState?: IDlogViewState;
}

const REPLACED_GLOBAL_FIELDS = new Set<number>([
    Fields.FIELD_ID_VIEW_X_SPAN,
    Fields.FIELD_ID_VIEW_X_END,
    Fields.FIELD_ID_VIEW_OPTIONS,
    Fields.FIELD_ID_VIEW_Y_AXIS,
    Fields.FIELD_ID_MARKERS,
    Fields.FIELD_ID_SPECTRUM
]);

const REPLACED_Y_FIELDS = new Set<number>([
    Fields.FIELD_ID_Y_HIDDEN,
    Fields.FIELD_ID_Y_CUSTOM_COLOR,
    Fields.FIELD_ID_Y_MEASUREMENTS
]);

// Fast metadata-only update for DLOG v2 files: rewrites header + meta fields
// while copying row data and bookmarks verbatim (preserves INT16_BE, INT24_BE,
// BIT, FLOAT, DOUBLE, and bookmarks without unpacking rows). For DLOG v1 files,
// upgrades cleanly to DLOG v2.
export function updateDlogMeta(
    originalData: Uint8Array,
    patch: DlogMetaPatch
): Buffer {
    const buf = Buffer.isBuffer(originalData)
        ? originalData
        : Buffer.from(originalData);

    if (buf.length < HEADER_SIZE) {
        return buf;
    }

    const magic1 = buf.readUInt32LE(0);
    const magic2 = buf.readUInt32LE(4);
    const version = buf.readUInt16LE(8);
    if (magic1 !== MAGIC1 || magic2 !== MAGIC2) {
        return buf;
    }

    if (version === 1) {
        // Upgrade v1 -> v2 via full decode + encode
        const decoded = decodeDlog(buf, u => u);
        if (!decoded) {
            return buf;
        }
        const columns: DlogColumn[] = decoded.yAxes.map((y, idx) => {
            const values = new Float32Array(decoded.length);
            let min = Infinity;
            let max = -Infinity;
            for (let r = 0; r < decoded.length; r++) {
                const v = decoded.getValue(r, idx);
                values[r] = v;
                if (isFinite(v)) {
                    if (v < min) min = v;
                    if (v > max) max = v;
                }
            }
            const colPatch = patch.columns?.[idx];
            return {
                values,
                unit: y.dlogUnit,
                rangeMin: y.range?.min ?? (isFinite(min) ? min : 0),
                rangeMax: y.range?.max ?? (isFinite(max) ? max : 1),
                label: y.label || (y.channelIndex >= 0 ? `Ch${y.channelIndex + 1}` : `Y${idx + 1}`),
                color: y.fieldColor,
                hidden: colPatch?.hidden ?? y.hidden,
                customColor: colPatch?.customColor ?? y.customColor,
                measurements: colPatch?.measurements ?? y.measurements
            };
        });
        return encodeDlog({
            comment: patch.comment ?? decoded.comment ?? "",
            startTime: decoded.startTime
                ? Math.floor(decoded.startTime.getTime() / 1000)
                : 0,
            period: decoded.xAxis.step || 1,
            numRows: decoded.length,
            columns,
            xUnit: decoded.xAxis.dlogUnit,
            xScaleType: decoded.xAxis.scaleType,
            xLabel: decoded.xAxis.label,
            xRangeMin: decoded.xAxis.range.min,
            xRangeMax: decoded.xAxis.range.max,
            yScaleType: decoded.yAxisScaleType,
            bookmarks: decoded.bookmarks.map(b => ({
                sampleIndex:
                    b.sampleIndex ??
                    (decoded.xAxis.step > 0
                        ? Math.round(b.value / decoded.xAxis.step)
                        : 0),
                text: b.text
            })),
            viewState: patch.viewState ?? decoded.viewState
        });
    }

    if (version !== VERSION) {
        return buf;
    }

    const numColumns = buf.readUInt16LE(10);
    const oldDataOffset = buf.readUInt32LE(12);
    if (oldDataOffset < HEADER_SIZE || oldDataOffset > buf.length) {
        return buf;
    }

    // Copy all existing meta fields except the ones being replaced
    const preservedParts: Buffer[] = [];
    let offset = HEADER_SIZE;
    while (offset + 2 <= oldDataOffset) {
        const fieldLength = buf.readUInt16LE(offset);
        if (fieldLength === 0) {
            break;
        }
        const fieldEnd = offset + fieldLength;
        if (fieldLength < 3 || fieldEnd > oldDataOffset) {
            break;
        }
        const fieldId = buf.readUInt8(offset + 2);
        const drop =
            (patch.comment !== undefined &&
                fieldId === Fields.FIELD_ID_COMMENT) ||
            (patch.columns !== undefined && REPLACED_Y_FIELDS.has(fieldId)) ||
            (patch.viewState !== undefined &&
                REPLACED_GLOBAL_FIELDS.has(fieldId));
        if (!drop) {
            preservedParts.push(buf.subarray(offset, fieldEnd));
        }
        offset = fieldEnd;
    }

    const added = new MetaWriter();
    if (patch.comment !== undefined) {
        added.string(Fields.FIELD_ID_COMMENT, patch.comment);
    }
    if (patch.columns) {
        patch.columns.forEach((col, i) => {
            const index = i + 1;
            if (col.hidden) {
                added.u8(Fields.FIELD_ID_Y_HIDDEN, 1, index);
            }
            if (col.customColor) {
                added.string(
                    Fields.FIELD_ID_Y_CUSTOM_COLOR,
                    col.customColor,
                    index
                );
            }
            const mask = measurementsToMask(col.measurements);
            if (mask !== 0) {
                added.u32(Fields.FIELD_ID_Y_MEASUREMENTS, mask, index);
            }
        });
    }
    if (patch.viewState) {
        writeViewStateFields(added, patch.viewState);
    }

    const allMeta = [...preservedParts, ...added.parts];
    const metaSize = allMeta.reduce((sum, p) => sum + p.length, 0);
    const metaEnd = HEADER_SIZE + metaSize + 2;
    const newDataOffset = Math.ceil(metaEnd / 4) * 4;

    const headerAndMeta = Buffer.alloc(newDataOffset);
    headerAndMeta.writeUInt32LE(MAGIC1, 0);
    headerAndMeta.writeUInt32LE(MAGIC2, 4);
    headerAndMeta.writeUInt16LE(VERSION, 8);
    headerAndMeta.writeUInt16LE(numColumns, 10);
    headerAndMeta.writeUInt32LE(newDataOffset, 12);

    let writePos = HEADER_SIZE;
    for (const part of allMeta) {
        part.copy(headerAndMeta, writePos);
        writePos += part.length;
    }
    // U16 0 terminator + padding bytes are already zeroed

    const tail = buf.subarray(oldDataOffset);
    return Buffer.concat([headerAndMeta, tail]);
}
