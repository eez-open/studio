// On-demand conversion of all legacy EEZ Studio chart formats into DLOG v2:
// - Generic Waveform (raw float32, float64, rigol-byte, rigol-word, CSV)
// - MultiWaveform ("instrument/chart" referencing Waveform rows)
// - Plotter ("instrument/plotter" raw Float64LE [timestamp, v0, v1, ...])
// - Existing DLOG v1/v2 (passthrough, optionally migrating legacy message.rulers)

import { lighten, darken } from "eez-studio-shared/color";

import { UNITS } from "eez-studio-shared/units";
import { capitalize } from "eez-studio-shared/string";
import type { IStore } from "eez-studio-shared/store";

import {
    Unit,
    DataType,
    RowType,
    decodeDlog,
    getRowType
} from "instrument/window/waveform/dlog-file";
import type { IDlogViewState } from "instrument/window/waveform/dlog-edits";
import { WaveformFormat } from "instrument/window/waveform/waveform-format";
import { encodeDlog, DlogColumn } from "instrument/window/waveform/ui/dlog-writer";
import { studioUnitToDlogUnit } from "instrument/connection/file-type-utils";
import type * as ActivityLogModule from "instrument/window/history/activity-log";

export interface ILegacyWaveformDefinition {
    samplingRate: number;
    format: WaveformFormat;
    unitName: keyof typeof UNITS;
    color?: string;
    colorInverse?: string;
    label?: string;
    offset: number;
    scale: number;
    cachedMinValue?: number;
    cachedMaxValue?: number;
}

export interface ILegacyWaveformLink {
    id: string;
    label?: string;
    color?: string;
    colorInverse?: string;
}

export interface ILegacyRulersModel {
    xAxisRulersEnabled?: boolean;
    x1?: number;
    x2?: number;
    yAxisRulersEnabled?: boolean[];
    y1?: number[];
    y2?: number[];
}

const PLOTTER_COLORS = [
    "#004CA3",
    "#FF5200",
    "#007D00",
    "#D40000",
    "#7E3DB1",
    "#782700",
    "#DD4CB4",
    "#525252",
    "#AFB000",
    "#00B2C6",
    "#004CA2",
    "#FF5200",
    "#007D00"
];

export function formatThemeColor(
    darkColor: string | undefined,
    lightColor: string | undefined
): string | undefined {
    if (!darkColor && !lightColor) {
        return undefined;
    }
    const dark = darkColor || lighten(lightColor!);
    const light = lightColor || darken(darkColor!);
    return `Dark=${dark};Light=${light}`;
}

export function isDlogBytes(data: Uint8Array | Buffer | undefined): boolean {
    if (!data || data.length < 16) {
        return false;
    }
    return (
        data[0] === 0x45 &&
        data[1] === 0x45 &&
        data[2] === 0x5a &&
        data[3] === 0x2d &&
        data[4] === 0x44 &&
        data[5] === 0x4c &&
        data[6] === 0x4f &&
        data[7] === 0x47
    );
}

function toBuffer(data: any): Buffer | undefined {
    if (!data) {
        return undefined;
    }
    if (Buffer.isBuffer(data)) {
        return data;
    }
    if (data instanceof Uint8Array) {
        return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    }
    if (typeof data === "string") {
        return Buffer.from(data, "binary");
    }
    if (Array.isArray(data)) {
        const buf = Buffer.alloc(data.length * 8);
        for (let i = 0; i < data.length; i++) {
            buf.writeDoubleLE(Number(data[i]), i * 8);
        }
        return buf;
    }
    return undefined;
}

export function decodeLegacyWaveformSamples(
    rawData: Uint8Array | Buffer | string,
    format: WaveformFormat,
    offset: number = 0,
    scale: number = 1,
    mime?: string
): { values: Float32Array | Float64Array; dataType: DataType } {
    const effectiveFormat =
        format === WaveformFormat.UNKNOWN
            ? mime === "text/csv"
                ? WaveformFormat.CSV_STRING
                : WaveformFormat.RIGOL_BYTE
            : format;

    const buf = toBuffer(rawData);
    if (!buf || buf.length === 0) {
        return { values: new Float32Array(0), dataType: DataType.DATA_TYPE_FLOAT };
    }

    if (
        effectiveFormat === WaveformFormat.FLOATS_64BIT ||
        effectiveFormat === WaveformFormat.JS_NUMBERS
    ) {
        const len = Math.floor(buf.length / 8);
        const out = new Float64Array(len);
        for (let i = 0; i < len; i++) {
            out[i] = offset + buf.readDoubleLE(i * 8) * scale;
        }
        return { values: out, dataType: DataType.DATA_TYPE_DOUBLE };
    }

    if (effectiveFormat === WaveformFormat.FLOATS_32BIT) {
        const len = Math.floor(buf.length / 4);
        const out = new Float32Array(len);
        for (let i = 0; i < len; i++) {
            out[i] = offset + buf.readFloatLE(i * 4) * scale;
        }
        return { values: out, dataType: DataType.DATA_TYPE_FLOAT };
    }

    if (effectiveFormat === WaveformFormat.RIGOL_WORD) {
        const len = Math.floor(buf.length / 2);
        const out = new Float32Array(len);
        for (let i = 0; i < len; i++) {
            out[i] = offset + buf.readUInt16LE(i * 2) * scale;
        }
        return { values: out, dataType: DataType.DATA_TYPE_FLOAT };
    }

    if (effectiveFormat === WaveformFormat.CSV_STRING) {
        const text =
            typeof rawData === "string" ? rawData : buf.toString("utf8");
        const rawLines = text
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(l => l.length > 0);
        const nums: number[] = [];
        if (rawLines.length === 1) {
            for (const part of rawLines[0].split(/[,;]/)) {
                const v = parseFloat(part.trim());
                if (!isNaN(v)) {
                    nums.push(offset + v * scale);
                }
            }
        } else {
            for (const line of rawLines) {
                const first = line.split(/[,;]/)[0];
                const v = parseFloat(first.trim());
                if (!isNaN(v)) {
                    nums.push(offset + v * scale);
                }
            }
        }
        return {
            values: Float32Array.from(nums),
            dataType: DataType.DATA_TYPE_FLOAT
        };
    }

    // RIGOL_BYTE (and fallback)
    const len = buf.length;
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
        out[i] = offset + buf[i] * scale;
    }
    return { values: out, dataType: DataType.DATA_TYPE_FLOAT };
}

function computeMinMax(values: Float32Array | Float64Array): {
    min: number;
    max: number;
} {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (isFinite(v)) {
            if (v < min) min = v;
            if (v > max) max = v;
        }
    }
    if (!isFinite(min) || !isFinite(max)) {
        return { min: 0, max: 1 };
    }
    if (min === max) {
        return { min: min - 1, max: max + 1 };
    }
    return { min, max };
}

function rulersToViewState(
    rulers: ILegacyRulersModel | undefined
): IDlogViewState | undefined {
    if (!rulers) {
        return undefined;
    }
    const markersX = !!rulers.xAxisRulersEnabled;
    const yIdx = (rulers.yAxisRulersEnabled ?? []).findIndex(Boolean);
    const markersY = yIdx >= 0;
    if (!markersX && !markersY) {
        return undefined;
    }
    return {
        markers: {
            markersX,
            markersY,
            markerTraceColumn: markersY ? yIdx + 1 : 0,
            x1: markersX && rulers.x1 != undefined ? rulers.x1 : NaN,
            x2: markersX && rulers.x2 != undefined ? rulers.x2 : NaN,
            y1:
                markersY && rulers.y1?.[yIdx] != undefined
                    ? rulers.y1[yIdx]
                    : NaN,
            y2:
                markersY && rulers.y2?.[yIdx] != undefined
                    ? rulers.y2[yIdx]
                    : NaN
        }
    };
}

function getFileMime(messageObj: any): string | undefined {
    const ft = messageObj?.fileType;
    if (!ft) {
        return undefined;
    }
    return typeof ft === "string" ? ft : ft.mime;
}

// Convert a single generic Waveform history item (raw binary or CSV) to DLOG v2
export function convertWaveformToDlog(
    messageObj: any,
    rawData: Uint8Array | Buffer | string | undefined,
    date?: Date
): Buffer | undefined {
    if (!rawData) {
        return undefined;
    }
    const buf = toBuffer(rawData);
    if (buf && isDlogBytes(buf)) {
        return buf;
    }

    const wfDef: Partial<ILegacyWaveformDefinition> =
        messageObj?.waveformDefinition ?? {};
    const mime = getFileMime(messageObj);
    const samplingRate =
        wfDef.samplingRate && wfDef.samplingRate > 0 ? wfDef.samplingRate : 1;
    const period = 1 / samplingRate;
    const format = wfDef.format ?? WaveformFormat.UNKNOWN;
    const offset = wfDef.offset ?? 0;
    const scale = wfDef.scale ?? 1;

    const { values, dataType } = decodeLegacyWaveformSamples(
        rawData,
        format,
        offset,
        scale,
        mime
    );
    if (values.length === 0) {
        return undefined;
    }

    const { min, max } = computeMinMax(values);
    const unitName = wfDef.unitName || "unknown";
    const studioUnit = UNITS[unitName] ?? UNITS.unknown;
    const dlogUnit = studioUnitToDlogUnit(unitName);
    const label = wfDef.label || capitalize(studioUnit.name);
    const color = formatThemeColor(
        wfDef.color || studioUnit.color,
        wfDef.colorInverse || studioUnit.colorInverse
    );

    const column: DlogColumn = {
        values,
        dataType,
        unit: dlogUnit,
        rangeMin: min,
        rangeMax: max,
        label,
        color
    };

    const startTime = date ? Math.floor(date.getTime() / 1000) : 0;
    return encodeDlog({
        comment: messageObj?.description || "",
        startTime,
        period,
        rowType: RowType.POINT,
        numRows: values.length,
        columns: [column],
        viewState: rulersToViewState(messageObj?.rulers)
    });
}

// Convert a MultiWaveform ("instrument/chart") history item to DLOG v2
export function convertMultiWaveformToDlog(
    store: IStore,
    messageObj: any,
    date?: Date
): Buffer | undefined {
    const links: ILegacyWaveformLink[] = Array.isArray(messageObj)
        ? messageObj
        : (messageObj?.waveformLinks ?? []);
    if (links.length === 0) {
        return undefined;
    }

    interface DecodedChannel {
        values: Float32Array | Float64Array;
        dataType: DataType;
        samplingRate: number;
        rowType: RowType;
        unit: Unit;
        label: string;
        color?: string;
    }

    const channels: DecodedChannel[] = [];
    for (const link of links) {
        const entry = store.findById(link.id);
        if (!entry) {
            continue;
        }
        let entryData = entry.data;
        if (entryData == undefined) {
            const { loadData } =
                require("instrument/window/history/activity-log") as typeof ActivityLogModule;
            entryData = loadData(store, link.id);
        }
        if (!entryData) {
            continue;
        }
        let childMsg: any = {};
        try {
            childMsg = JSON.parse(entry.message);
        } catch {}

        const buf = toBuffer(entryData);
        if (buf && isDlogBytes(buf)) {
            const decoded = decodeDlog(buf, u => u);
            if (decoded && decoded.yAxes.length > 0 && decoded.length > 0) {
                const samplingRate =
                    decoded.xAxis.step > 0 ? 1 / decoded.xAxis.step : 1;
                decoded.yAxes.forEach((yAxis, colIdx) => {
                    const vals = new Float32Array(decoded.length);
                    for (let r = 0; r < decoded.length; r++) {
                        vals[r] = decoded.getValue(r, colIdx);
                    }
                    channels.push({
                        values: vals,
                        dataType: DataType.DATA_TYPE_FLOAT,
                        samplingRate,
                        rowType: getRowType(decoded.xAxis),
                        unit: yAxis.dlogUnit,
                        label:
                            link.label ||
                            yAxis.name ||
                            yAxis.label ||
                            `Y${channels.length + 1}`,
                        color:
                            formatThemeColor(link.color, link.colorInverse) ??
                            yAxis.fieldColor
                    });
                });
            }
            continue;
        }

        const wfDef: Partial<ILegacyWaveformDefinition> =
            childMsg?.waveformDefinition ?? {};
        const mime = getFileMime(childMsg);
        const samplingRate =
            wfDef.samplingRate && wfDef.samplingRate > 0
                ? wfDef.samplingRate
                : 1;
        const { values, dataType } = decodeLegacyWaveformSamples(
            entryData,
            wfDef.format ?? WaveformFormat.UNKNOWN,
            wfDef.offset ?? 0,
            wfDef.scale ?? 1,
            mime
        );
        if (values.length === 0) {
            continue;
        }

        const unitName = wfDef.unitName || "unknown";
        const studioUnit = UNITS[unitName] ?? UNITS.unknown;
        channels.push({
            values,
            dataType,
            samplingRate,
            rowType: RowType.POINT,
            unit: studioUnitToDlogUnit(unitName),
            label: link.label || wfDef.label || capitalize(studioUnit.name),
            color: formatThemeColor(
                link.color || wfDef.color || studioUnit.color,
                link.colorInverse || wfDef.colorInverse || studioUnit.colorInverse
            )
        });
    }

    if (channels.length === 0) {
        return undefined;
    }

    const maxRate = Math.max(...channels.map(c => c.samplingRate));
    const maxDuration = Math.max(
        ...channels.map(c => c.values.length / c.samplingRate)
    );
    const numRows = Math.max(
        1,
        Math.min(
            8 * 1024 * 1024,
            Math.round(maxDuration * maxRate)
        )
    );
    const period = 1 / maxRate;

    const columns: DlogColumn[] = channels.map(ch => {
        let aligned: Float32Array | Float64Array;
        if (
            ch.samplingRate === maxRate &&
            ch.values.length === numRows
        ) {
            aligned = ch.values;
        } else {
            const useDouble = ch.dataType === DataType.DATA_TYPE_DOUBLE;
            aligned = useDouble
                ? new Float64Array(numRows)
                : new Float32Array(numRows);
            const ratio = ch.samplingRate / maxRate;
            for (let r = 0; r < numRows; r++) {
                const srcIdx = Math.floor(r * ratio);
                aligned[r] = srcIdx < ch.values.length ? ch.values[srcIdx] : NaN;
            }
        }
        const { min, max } = computeMinMax(aligned);
        return {
            values: aligned,
            dataType: ch.dataType,
            unit: ch.unit,
            rangeMin: min,
            rangeMax: max,
            label: ch.label,
            color: ch.color
        };
    });

    const startTime = date ? Math.floor(date.getTime() / 1000) : 0;
    return encodeDlog({
        comment: "",
        startTime,
        period,
        // of the one with the longest rows
        rowType: channels.reduce((slowest, channel) =>
            channel.samplingRate < slowest.samplingRate ? channel : slowest
        ).rowType,
        numRows,
        columns,
        viewState: !Array.isArray(messageObj)
            ? rulersToViewState(messageObj?.rulers)
            : undefined
    });
}

// Convert a Plotter ("instrument/plotter") raw Float64LE blob to DLOG v2
export function convertPlotterToDlog(
    messageObj: any,
    rawData: Uint8Array | Buffer | undefined,
    date?: Date
): Buffer | undefined {
    const buf = toBuffer(rawData);
    if (!buf || buf.length === 0) {
        return undefined;
    }
    if (isDlogBytes(buf)) {
        return buf;
    }

    const variableNames: string[] = messageObj?.variableNames ?? [];
    if (variableNames.length === 0) {
        return undefined;
    }

    const numCols = variableNames.length;
    const rowSize = (1 + numCols) * 8;
    const availableRows = Math.floor(buf.length / rowSize);
    const numRows =
        messageObj?.numPoints > 0
            ? Math.min(messageObj.numPoints, availableRows)
            : availableRows;
    if (numRows <= 0) {
        return undefined;
    }

    const startMs = buf.readDoubleLE(0);
    const endMs = buf.readDoubleLE((numRows - 1) * rowSize);
    const durationSec =
        numRows > 1 && isFinite(startMs) && isFinite(endMs) && endMs > startMs
            ? (endMs - startMs) / 1000
            : numRows > 1
              ? numRows
              : 1;
    const period = numRows > 1 ? durationSec / (numRows - 1) : 1;

    const columns: DlogColumn[] = variableNames.map((name, colIdx) => {
        const values = new Float64Array(numRows);
        for (let r = 0; r < numRows; r++) {
            values[r] = buf.readDoubleLE(r * rowSize + (1 + colIdx) * 8);
        }
        const { min, max } = computeMinMax(values);
        const lightColor = PLOTTER_COLORS[colIdx % PLOTTER_COLORS.length];
        const darkColor = lighten(lightColor);
        return {
            values,
            dataType: DataType.DATA_TYPE_DOUBLE,
            unit: Unit.UNIT_NONE,
            rangeMin: min,
            rangeMax: max,
            label: name || `Value ${colIdx + 1}`,
            color: formatThemeColor(darkColor, lightColor)
        };
    });

    const startTime =
        isFinite(startMs) && startMs > 0
            ? Math.floor(startMs / 1000)
            : date
              ? Math.floor(date.getTime() / 1000)
              : 0;

    return encodeDlog({
        comment: "",
        startTime,
        period,
        rowType: RowType.POINT,
        numRows,
        columns,
        viewState: rulersToViewState(messageObj?.rulers)
    });
}
