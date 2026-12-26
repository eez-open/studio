// Offline DLOG chart model implementing ScopeModel so the New Chart Component
// (ScopeView) and offscreen thumbnail renderer can display and edit any DLOG
// recording using the exact same code path as live Scope View.

import {
    DataType,
    RowType,
    ScaleType,
    Unit,
    getRowType,
    type IDlog,
    decodeDlog
} from "instrument/window/waveform/dlog-file";
import type {
    IDlogColumnEdits,
    IDlogViewState
} from "instrument/window/waveform/dlog-edits";
import {
    updateDlogMeta,
    type DlogMetaPatch
} from "instrument/window/waveform/ui/dlog-writer";
import {
    getAxisKeyOfUnit,
    type DlogViewColumn
} from "instrument/window/waveform/ui/dlog-view";
import { SampleBuffer } from "instrument/window/waveform/ui/sample-buffer";
import { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import {
    getCustomColor,
    getThemeColor,
    DARK_THEME,
    LIGHT_THEME
} from "instrument/window/waveform/ui/labels";
import { getUnitName } from "instrument/window/waveform/ui/format";
import {
    HOST_SLOT,
    ScopePin,
    ScopeTraceColumn,
    ScopeFullTimeWindow,
    ScopeBookmark,
    ScopeXAxis,
    DEFAULT_READOUT_SIZE,
    DEFAULT_SPECTRUM_SETTINGS
} from "instrument/window/waveform/ui/scope-model";
import {
    StoredScopeModel,
    StoredTrace,
    getPaletteColor
} from "instrument/window/waveform/ui/stored-scope-model";

export interface DlogPinRef extends ScopePin {
    columnIndex: number;
}

export class DlogTrace implements StoredTrace {
    readonly key: string;
    name: string;
    subtitle?: string;
    details: string;
    color: string;
    fieldColor: string;
    customColor: string | undefined;
    customColorSpec: string | undefined;
    unit: number;
    bits: boolean;
    pins: DlogPinRef[] = [];
    fullRange: { min: number; max: number } | undefined;
    buffer = new SampleBuffer();
    hidden = false;
    hiddenPins = 0;
    measurements: MeasurementKind[] = [];
    hasMeasurements = false;
    fieldIndex: number;

    // 0-based column index in IDlog.yAxes (first column for bit groups)
    readonly columnIndex: number;
    readonly dlogColumn: ScopeTraceColumn | undefined;
    readonly fieldColorSpec: string | undefined;
    readonly channelColorSpec: string | undefined;
    readonly paletteIndex: number;

    constructor(params: {
        key: string;
        columnIndex: number;
        name: string;
        subtitle?: string;
        details: string;
        unit: number;
        bits: boolean;
        pins?: DlogPinRef[];
        fullRange?: { min: number; max: number };
        dlogColumn?: ScopeTraceColumn;
        fieldColorSpec?: string;
        channelColorSpec?: string;
        paletteIndex: number;
    }) {
        this.key = params.key;
        this.columnIndex = params.columnIndex;
        this.fieldIndex = params.columnIndex;
        this.name = params.name;
        this.subtitle = params.subtitle;
        this.details = params.details;
        this.unit = params.unit;
        this.bits = params.bits;
        this.pins = params.pins ?? [];
        this.fullRange = params.fullRange;
        this.dlogColumn = params.dlogColumn;
        this.fieldColorSpec = params.fieldColorSpec;
        this.channelColorSpec = params.channelColorSpec;
        this.paletteIndex = params.paletteIndex;
        this.fieldColor = "";
        this.color = "";
    }

    get shownPins(): ScopePin[] {
        return this.pins.filter(pin => !(this.hiddenPins & (1 << pin.bit)));
    }

    updateColors(darkTheme: boolean, channelColors: boolean) {
        const theme = darkTheme ? DARK_THEME : LIGHT_THEME;
        const spec = channelColors
            ? this.channelColorSpec || this.fieldColorSpec
            : this.fieldColorSpec || this.channelColorSpec;
        const parsed = getThemeColor(spec, theme);
        this.fieldColor =
            parsed || getPaletteColor(this.paletteIndex, darkTheme);
        this.customColor = getCustomColor(this.customColorSpec, theme);
        this.color = this.customColor || this.fieldColor;
    }
}

export class DlogChartModel extends StoredScopeModel<DlogTrace> {
    readonly dlog: IDlog<Unit>;
    readonly rawData: Uint8Array;
    readonly supportsChannelColors: boolean;
    readonly xAxis: ScopeXAxis;
    readonly isLogarithmicY: boolean;
    readonly rowType: RowType;
    readonly instrument: { id: string } | undefined;

    // of the file, or as they were changed
    bookmarks: ScopeBookmark[];
    comment: string;
    private changed: Pick<DlogMetaPatch, "comment" | "bookmarks"> = {};

    scopeSpan: number;
    private xStart: number;
    private xStep: number;

    constructor(
        rawData: Uint8Array,
        darkTheme: boolean,
        decoded?: IDlog<Unit>,
        instrumentId?: string
    ) {
        super(darkTheme);
        this.rawData = rawData;
        this.instrument =
            instrumentId != undefined ? { id: instrumentId } : undefined;
        const dlog = decoded ?? decodeDlog(rawData, u => u);
        if (!dlog) {
            throw new Error("Invalid DLOG data");
        }
        this.dlog = dlog;

        this.xStart =
            dlog.xAxis.range && isFinite(dlog.xAxis.range.min)
                ? dlog.xAxis.range.min
                : 0;
        const { dlogUnit, scaleType } = dlog.xAxis;
        const isTime = dlogUnit == Unit.UNIT_SECOND;
        this.xAxis = {
            unit: isTime ? "s" : getUnitName(dlogUnit),
            isTime: isTime && scaleType == ScaleType.LINEAR,
            isLogarithmic: scaleType == ScaleType.LOGARITHMIC
        };
        this.isLogarithmicY = dlog.yAxisScaleType == ScaleType.LOGARITHMIC;
        this.comment = dlog.comment ?? "";

        this.supportsChannelColors = dlog.yAxes.some(y => !!y.channelColor);

        const step = dlog.xAxis.step > 0 && isFinite(dlog.xAxis.step)
            ? dlog.xAxis.step
            : 1;
        this.rowType = getRowType(dlog.xAxis);
        const isInterval = this.rowType == RowType.INTERVAL;
        const computedDuration =
            dlog.length > 1
                ? (isInterval ? dlog.length : dlog.length - 1) * step
                : dlog.duration > 0 && isFinite(dlog.duration)
                  ? dlog.duration
                  : step;
        this.scopeSpan = Math.max(computedDuration, step, 1e-9);
        this.xStep = step;

        this.bookmarks = dlog.bookmarks.map(b => ({
            value: this.xStart + b.value,
            text: b.text
        }));

        // Build traces: group bit columns from the same module/slot/channel/label
        // into one digital bitfield trace, and create one trace per analog column.
        const bitGroups = new Map<
            string,
            { colIndexes: number[]; traceIndex: number }
        >();
        let paletteIndex = 0;

        for (let colIdx = 0; colIdx < dlog.yAxes.length; colIdx++) {
            const yAxis = dlog.yAxes[colIdx];
            if (yAxis.dataType === DataType.DATA_TYPE_BIT) {
                const groupKey = [
                    yAxis.slot ?? "",
                    yAxis.channel ?? "",
                    yAxis.module ?? "",
                    yAxis.slotLabel ?? "",
                    yAxis.channelLabel ?? ""
                ].join("|");
                let group = bitGroups.get(groupKey);
                if (!group || group.colIndexes.length >= 32) {
                    group = {
                        colIndexes: [],
                        traceIndex: this.traces.length
                    };
                    bitGroups.set(groupKey, group);
                    // Placeholder; populated after collecting all pins in group
                    this.traces.push(null as any);
                }
                group.colIndexes.push(colIdx);
            } else {
                const unit =
                    yAxis.dlogUnit === Unit.UNIT_UNKNOWN
                        ? Unit.UNIT_NONE
                        : yAxis.dlogUnit;
                const unitName = getUnitName(unit);
                const fallbackName =
                    yAxis.channelIndex >= 0
                        ? `Ch${yAxis.channelIndex + 1}${unitName ? " " + unitName : ""}`
                        : `Y${colIdx + 1}`;
                const name = yAxis.name || yAxis.label || fallbackName;
                const subtitleParts: string[] = [];
                if (yAxis.slotLabel) {
                    subtitleParts.push(yAxis.slotLabel);
                }
                if (yAxis.channelLabel) {
                    subtitleParts.push(yAxis.channelLabel);
                }
                const subtitle =
                    subtitleParts.length > 0
                        ? subtitleParts.join(" · ")
                        : yAxis.module || undefined;

                const detailParts = [yAxis.module, yAxis.slotLabel, yAxis.channelLabel, yAxis.label]
                    .filter(Boolean);
                const details = detailParts.join(" · ") || name;

                // Load analog sample values
                const samples = new Float32Array(dlog.length);
                let dataMin = Infinity;
                let dataMax = -Infinity;
                for (let r = 0; r < dlog.length; r++) {
                    const v = dlog.getValue(r, colIdx);
                    samples[r] = v;
                    if (isFinite(v)) {
                        if (v < dataMin) dataMin = v;
                        if (v > dataMax) dataMax = v;
                    }
                }

                let fullRange: { min: number; max: number } | undefined;
                if (
                    yAxis.range &&
                    isFinite(yAxis.range.min) &&
                    isFinite(yAxis.range.max) &&
                    yAxis.range.max > yAxis.range.min
                ) {
                    fullRange = { min: yAxis.range.min, max: yAxis.range.max };
                } else if (isFinite(dataMin) && isFinite(dataMax)) {
                    fullRange = { min: dataMin, max: dataMax };
                }

                const trace = new DlogTrace({
                    key: `col:${colIdx}`,
                    columnIndex: colIdx,
                    name,
                    subtitle,
                    details,
                    unit,
                    bits: false,
                    fullRange,
                    dlogColumn: {
                        label: yAxis.label || name,
                        module: yAxis.module,
                        slot:
                            yAxis.slot ??
                            (yAxis.module != undefined
                                ? HOST_SLOT
                                : undefined),
                        channel: yAxis.channel,
                        slotLabel: yAxis.slotLabel,
                        channelLabel: yAxis.channelLabel,
                        color: yAxis.fieldColor,
                        channelColor: yAxis.channelColor
                    },
                    fieldColorSpec: yAxis.fieldColor,
                    channelColorSpec: yAxis.channelColor,
                    paletteIndex: paletteIndex++
                });
                // the value of an interval is at its middle, as in the
                // recordings (HistoryBuffer)
                trace.buffer.load(
                    samples,
                    step,
                    isInterval ? this.xStart + step / 2 : this.xStart,
                    false
                );
                this.traces.push(trace);
            }
        }

        // Materialize grouped bitfield traces
        for (const group of bitGroups.values()) {
            const firstColIdx = group.colIndexes[0];
            const first = dlog.yAxes[firstColIdx];
            const pins: DlogPinRef[] = group.colIndexes.map((colIdx, bit) => {
                const col = dlog.yAxes[colIdx];
                const label = col.pinLabel || col.label || `D${bit + 1}`;
                return {
                    bit,
                    columnIndex: colIdx,
                    label,
                    name: col.pinLabel || col.name || col.label || `D${bit + 1}`
                };
            });

            const packed = new Float32Array(dlog.length);
            for (let r = 0; r < dlog.length; r++) {
                let word = 0;
                let anyValid = false;
                for (const pin of pins) {
                    const v = dlog.getValue(r, pin.columnIndex);
                    if (!isNaN(v)) {
                        anyValid = true;
                        if (v !== 0) {
                            word |= 1 << pin.bit;
                        }
                    }
                }
                packed[r] = anyValid ? word : NaN;
            }

            const name =
                first.channelLabel ||
                first.slotLabel ||
                first.module ||
                (pins.length === 1 ? pins[0].name : "Digital");
            const subtitle =
                first.slotLabel && first.slotLabel !== name
                    ? first.slotLabel
                    : first.module || undefined;

            const trace = new DlogTrace({
                key: `col:${firstColIdx}`,
                columnIndex: firstColIdx,
                name,
                subtitle,
                details: [first.module, first.slotLabel, first.channelLabel]
                    .filter(Boolean)
                    .join(" · ") || name,
                unit: Unit.UNIT_NONE,
                bits: true,
                pins,
                fullRange: { min: 0, max: 1 },
                fieldColorSpec: first.fieldColor,
                channelColorSpec: first.channelColor,
                paletteIndex: paletteIndex++
            });
            // (a bit holds its value from the start of the row to the next one)
            trace.buffer.load(packed, step, this.xStart, true);
            this.traces[group.traceIndex] = trace;
        }

        this.columns = dlog.yAxes.map((_, columnIndex) => {
            for (const trace of this.traces) {
                const pin = trace.pins.find(
                    pin => pin.columnIndex == columnIndex
                );
                if (pin) {
                    return { trace, bit: pin.bit };
                }
            }
            return {
                trace: this.traces.find(
                    trace => trace.columnIndex == columnIndex
                )!
            };
        });
        this.setDlogView(
            dlog.edits ?? { columns: [], unknownFields: [] },
            this.columns
        );
    }

    // of the file
    private columns: DlogViewColumn[];

    protected getStep() {
        return this.xStep;
    }

    // The time labels as in the file: of a recording with samples before its
    // trigger from the trigger.
    getFullTimeWindow(): ScopeFullTimeWindow {
        const start = this.xStart;
        const end = start + this.scopeSpan;
        return { start, end, ref: 0, oldest: start };
    }

    // (the start time of the file is the one of its first row)
    getUtcTime(time: number) {
        const start = (this.dlog.startTime?.getTime() ?? 0) / 1000;
        return start + time - this.xStart;
    }

    setBookmarks(bookmarks: ScopeBookmark[]) {
        const lastRow = Math.max(0, this.dlog.length - 1);
        // the row whose values a marker there shows
        const getRow = (value: number) => {
            const row = (value - this.xStart) / this.xStep;
            return Math.max(
                0,
                Math.min(
                    this.rowType == RowType.INTERVAL
                        ? Math.floor(row + 1e-6)
                        : Math.floor(row + 0.5 + 1e-6),
                    lastRow
                )
            );
        };
        const inFile = bookmarks
            .map(({ value, text }) => ({ sampleIndex: getRow(value), text }))
            .sort((a, b) => a.sampleIndex - b.sampleIndex);
        this.changed.bookmarks = inFile;
        this.bookmarks = inFile.map(({ sampleIndex, text }) => ({
            value: this.xStart + sampleIndex * this.xStep,
            text
        }));
        this.emit(true);
    }

    setComment(comment: string) {
        this.comment = comment;
        this.changed.comment = comment;
        this.emit(true);
    }

    // What is as it is without the edits is written only if the file has it
    // already: BB3+ can show it in another way then.
    private getEdits(): {
        columns: IDlogColumnEdits[];
        viewState: IDlogViewState;
    } {
        const { columns, viewState } = this.getDlogView(this.columns);
        const inFile = this.dlog.viewState ?? {};
        const { settings } = this;

        const chosenAxes = new Set([
            ...Object.keys(settings.scopeAxes),
            ...Object.keys(this.axisSides)
        ]);
        const hasOptions =
            settings.scopeAlignAxes ||
            settings.scopeShowOptions ||
            settings.scopeChannelColors ||
            settings.scopeUnitLanes ||
            settings.scopeMeasureMarkers ||
            settings.scopeReadoutSize != DEFAULT_READOUT_SIZE ||
            inFile.alignAxes != undefined;
        const hasSpectrum =
            inFile.spectrum != undefined ||
            JSON.stringify(settings.scopeSpectrum) !=
                JSON.stringify(DEFAULT_SPECTRUM_SETTINGS);
        return {
            columns,
            viewState: {
                ...viewState,
                ...(hasOptions
                    ? {}
                    : {
                          alignAxes: undefined,
                          showOptions: undefined,
                          channelColors: undefined,
                          unitLanes: undefined,
                          measureMarkers: undefined,
                          readoutSize: undefined
                      }),
                yAxes: viewState.yAxes?.filter(({ unit }) =>
                    chosenAxes.has(getAxisKeyOfUnit(unit))
                ),
                spectrum: hasSpectrum ? viewState.spectrum : undefined
            }
        };
    }

    // the file with what was changed
    toDlogBuffer(): Buffer {
        return updateDlogMeta(this.rawData, {
            ...this.changed,
            ...this.getEdits()
        });
    }
}
