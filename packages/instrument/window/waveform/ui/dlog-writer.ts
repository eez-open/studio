// DLOG file (version 2) encoder (live scope recordings, converted Studio
// charts), and the changes of what the user edits in a file (dlog-edits.ts).

import {
    DataType,
    Unit,
    Fields,
    RowType,
    ScaleType,
    decodeDlog,
    type IDlog
} from "instrument/window/waveform/dlog-file";
import {
    type DlogBookmarkInput,
    type DlogMeasurementKind,
    type IDlogColumnEdits,
    type IDlogEdits,
    type IDlogViewState,
    FieldWriter,
    cutEdits,
    encodeEditFields,
    makeEdits
} from "instrument/window/waveform/dlog-edits";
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
    // of the edits
    hidden?: boolean;
    customColor?: string;
    measurements?: readonly DlogMeasurementKind[];
}

export interface DlogParameters {
    comment: string;
    // UTC, seconds since 1970, of the start of the first row
    startTime: number;
    // seconds per row
    period: number;
    rowType: RowType;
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

    const meta = new FieldWriter();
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
    if (parameters.rowType) {
        meta.u8(Fields.FIELD_ID_X_ROW_TYPE, parameters.rowType);
    }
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
    });
    meta.u8(
        Fields.FIELD_ID_Y_SCALE_TYPE,
        parameters.yScaleType ?? ScaleType.LINEAR
    );

    // the end of the meta fields, the rows start at a multiple of 4
    const metaEnd = HEADER_SIZE + meta.size + 2;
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
        file.set(part, offset);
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

    return addEdits(file, {
        columns: columns.map(({ hidden, customColor, measurements }) => ({
            hidden,
            customColor,
            measurements
        })),
        viewState: parameters.viewState,
        unknownFields: []
    });
}

function addEdits(file: Uint8Array, edits: IDlogEdits): Buffer {
    const fields = encodeEditFields(edits);
    return Buffer.concat(
        // (a file without rows can't have edits)
        fields.length > 0 && isFinished(file)
            ? [file, makeEdits(fields)]
            : [file]
    );
}

// the value of a field of the header, undefined: it has none
function findHeaderField(file: Uint8Array, id: number): Buffer | undefined {
    const buffer = asBuffer(file);
    const dataOffset = buffer.readUInt32LE(12);
    let offset = HEADER_SIZE;
    while (offset + 3 <= dataOffset) {
        const end = offset + buffer.readUInt16LE(offset);
        if (end < offset + 3 || end > dataOffset) {
            break;
        }
        if (buffer[offset + 2] == id) {
            return buffer.subarray(offset + 3, end);
        }
        offset = end;
    }
    return undefined;
}

// the number of its rows is known
function isFinished(file: Uint8Array) {
    return !!findHeaderField(file, Fields.FIELD_ID_DATA_SIZE)?.readUInt32LE(0);
}

function asBuffer(data: Uint8Array) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

// the same rows in a new file of version 2
function encodeAgain(dlog: IDlog<Unit>, comment: string) {
    const step = dlog.xAxis.step || 1;
    return encodeDlog({
        comment,
        startTime: dlog.startTime
            ? Math.floor(dlog.startTime.getTime() / 1000)
            : 0,
        period: step,
        rowType: dlog.xAxis.rowType,
        numRows: dlog.length,
        columns: dlog.yAxes.map((yAxis, column) => {
            const values = new Float32Array(dlog.length);
            let min = Infinity;
            let max = -Infinity;
            for (let row = 0; row < dlog.length; row++) {
                const value = dlog.getValue(row, column);
                values[row] = value;
                if (isFinite(value)) {
                    min = Math.min(min, value);
                    max = Math.max(max, value);
                }
            }
            return {
                values,
                dataType:
                    yAxis.dataType == DataType.DATA_TYPE_BIT
                        ? DataType.DATA_TYPE_BIT
                        : undefined,
                unit: yAxis.dlogUnit,
                rangeMin: yAxis.range?.min ?? (isFinite(min) ? min : 0),
                rangeMax: yAxis.range?.max ?? (isFinite(max) ? max : 1),
                label:
                    yAxis.label ||
                    (yAxis.channelIndex >= 0
                        ? `Ch${yAxis.channelIndex + 1}`
                        : `Y${column + 1}`),
                color: yAxis.fieldColor
            };
        }),
        xUnit: dlog.xAxis.dlogUnit,
        xScaleType: dlog.xAxis.scaleType,
        xLabel: dlog.xAxis.label,
        xRangeMin: dlog.xAxis.range.min,
        xRangeMax: dlog.xAxis.range.max,
        yScaleType: dlog.yAxisScaleType,
        bookmarks: dlog.bookmarks.map(({ sampleIndex, value, text }) => ({
            sampleIndex: sampleIndex ?? Math.round(value / step),
            text
        }))
    });
}

// what is there replaces what the file has
export interface DlogMetaPatch {
    comment?: string;
    bookmarks?: DlogBookmarkInput[];
    columns?: IDlogColumnEdits[];
    viewState?: IDlogViewState;
}

// The file with other edits, all the bytes before them stay as they are. BB3+
// reads only the version 2 with the number of the rows, so another file
// becomes one.
export function updateDlogMeta(
    originalData: Uint8Array,
    patch: DlogMetaPatch
): Buffer {
    const dlog = decodeDlog(originalData, unit => unit);
    if (!dlog) {
        return asBuffer(originalData);
    }

    let file = cutEdits(originalData);
    if (!isFinished(file)) {
        const dataSize = findHeaderField(file, Fields.FIELD_ID_DATA_SIZE);
        if (dlog.version == VERSION && dataSize) {
            file = Buffer.from(file);
            findHeaderField(file, Fields.FIELD_ID_DATA_SIZE)!.writeUInt32LE(
                dlog.length,
                0
            );
        } else {
            file = encodeAgain(dlog, dlog.comment ?? "");
        }
    }

    const edits: IDlogEdits = dlog.edits ?? { columns: [], unknownFields: [] };
    return addEdits(file, { ...edits, ...patch });
}
