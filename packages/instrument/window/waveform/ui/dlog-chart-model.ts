// Offline DLOG chart model implementing ScopeModel so the New Chart Component
// (ScopeView) and offscreen thumbnail renderer can display and edit any DLOG
// recording using the exact same code path as live Scope View.

import {
    DataType,
    Unit,
    IDlog,
    IDlogViewState,
    IDlogViewAxisState,
    DLOG_AXIS_UNIT_BITS,
    decodeDlog
} from "instrument/window/waveform/dlog-file";
import { updateDlogMeta } from "instrument/window/waveform/ui/dlog-writer";
import { SampleBuffer } from "instrument/window/waveform/ui/sample-buffer";
import { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import {
    getThemeColor,
    DARK_THEME,
    LIGHT_THEME
} from "instrument/window/waveform/ui/labels";
import { getUnitName } from "instrument/window/waveform/ui/format";
import {
    ScopeModel,
    ScopeTraceModel,
    ScopePin,
    ScopeAxisSide,
    ScopeAxisSettings,
    ScopeMarkerKind,
    ScopeMarkerPositions,
    ScopeSpectrumSettings,
    ScopeSettingsModel,
    ScopeFullTimeWindow,
    ScopeBookmark,
    DEFAULT_READOUT_SIZE,
    DEFAULT_MARKER_POSITIONS,
    DEFAULT_SPECTRUM_SETTINGS,
    SPECTRUM_MIN_HEIGHT,
    SPECTRUM_MAX_HEIGHT
} from "instrument/window/waveform/ui/scope-model";

const PALETTE_DARK = [
    "#f0c050",
    "#60b4ff",
    "#58d078",
    "#ff7868",
    "#c088ff",
    "#48d8d0",
    "#ffa848",
    "#f078c8"
];

const PALETTE_LIGHT = [
    "#b07800",
    "#0060b8",
    "#187c38",
    "#c42c1c",
    "#6e38b8",
    "#007c78",
    "#b85800",
    "#a8287c"
];

const DEFAULT_DLOG_AXIS_SETTINGS: ScopeAxisSettings = {
    mode: "auto",
    min: 0,
    max: 1,
    includeZero: false
};

export interface DlogPinRef extends ScopePin {
    columnIndex: number;
}

export class DlogTrace implements ScopeTraceModel {
    readonly key: string;
    name: string;
    subtitle?: string;
    details: string;
    color: string;
    fieldColor: string;
    customColor: string | undefined;
    unit: number;
    bits: boolean;
    pins: DlogPinRef[] = [];
    fullRange: { min: number; max: number } | undefined;
    buffer = new SampleBuffer();
    hidden = false;
    hiddenPins = 0;
    measurements: MeasurementKind[] = [];
    fieldIndex: number;

    // 0-based column index in IDlog.yAxes (first column for bit groups)
    readonly columnIndex: number;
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
        fieldColorSpec?: string;
        channelColorSpec?: string;
        paletteIndex: number;
        hidden?: boolean;
        hiddenPins?: number;
        customColor?: string;
        measurements?: MeasurementKind[];
        darkTheme: boolean;
        channelColors: boolean;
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
        this.fieldColorSpec = params.fieldColorSpec;
        this.channelColorSpec = params.channelColorSpec;
        this.paletteIndex = params.paletteIndex;
        this.hidden = !!params.hidden;
        this.hiddenPins = params.hiddenPins ?? 0;
        this.customColor = params.customColor;
        this.measurements = params.measurements ? [...params.measurements] : [];
        this.fieldColor = "";
        this.color = "";
        this.updateColors(params.darkTheme, params.channelColors);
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
        const palette = darkTheme ? PALETTE_DARK : PALETTE_LIGHT;
        this.fieldColor = parsed || palette[this.paletteIndex % palette.length];
        this.color = this.customColor || this.fieldColor;
    }
}

export class DlogChartModel implements ScopeModel {
    readonly isLive = false as const;
    readonly dlog: IDlog<Unit>;
    readonly rawData: Uint8Array;
    readonly traces: DlogTrace[] = [];
    readonly bookmarks: ScopeBookmark[];
    readonly supportsChannelColors: boolean;

    darkTheme: boolean;
    scopeSpan: number;
    scopeViewSpan: number | undefined;
    scopeViewEnd: number | undefined;
    private xStart: number;

    settings: ScopeSettingsModel;
    private axisSides: { [key: string]: ScopeAxisSide } = {};
    private markerTraceKey = "";

    private listeners = new Set<() => void>();
    private editListeners = new Set<() => void>();
    dirty = false;

    constructor(
        rawData: Uint8Array,
        darkTheme: boolean,
        decoded?: IDlog<Unit>
    ) {
        this.rawData = rawData;
        this.darkTheme = darkTheme;
        const dlog = decoded ?? decodeDlog(rawData, u => u);
        if (!dlog) {
            throw new Error("Invalid DLOG data");
        }
        this.dlog = dlog;

        const vs = dlog.viewState;
        const channelColors = vs?.channelColors ?? false;

        this.settings = {
            scopeAxes: {},
            scopeAlignAxes: vs?.alignAxes ?? false,
            scopeReadoutSize: vs?.readoutSize ?? DEFAULT_READOUT_SIZE,
            scopeShowOptions: vs?.showOptions ?? false,
            scopeChannelColors: channelColors,
            scopeMarkersX: vs?.markers?.markersX ?? false,
            scopeMarkersY: vs?.markers?.markersY ?? false,
            scopeMarkerPositions: vs?.markers
                ? {
                      x1: vs.markers.x1,
                      x2: vs.markers.x2,
                      y1: vs.markers.y1,
                      y2: vs.markers.y2
                  }
                : { ...DEFAULT_MARKER_POSITIONS },
            scopeSpectrum: { ...DEFAULT_SPECTRUM_SETTINGS }
        };

        this.supportsChannelColors = dlog.yAxes.some(y => !!y.channelColor);

        const step = dlog.xAxis.step > 0 && isFinite(dlog.xAxis.step)
            ? dlog.xAxis.step
            : 1;
        this.xStart =
            dlog.xAxis.range && isFinite(dlog.xAxis.range.min)
                ? dlog.xAxis.range.min
                : 0;
        const computedDuration =
            dlog.length > 1
                ? (dlog.length - 1) * step
                : dlog.duration > 0 && isFinite(dlog.duration)
                  ? dlog.duration
                  : step;
        this.scopeSpan = Math.max(computedDuration, step, 1e-9);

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
                    fieldColorSpec: yAxis.fieldColor,
                    channelColorSpec: yAxis.channelColor,
                    paletteIndex: paletteIndex++,
                    hidden: yAxis.hidden,
                    customColor: yAxis.customColor,
                    measurements: yAxis.measurements as MeasurementKind[] | undefined,
                    darkTheme,
                    channelColors
                });
                trace.buffer.load(samples, step, this.xStart, false);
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

            let hiddenPins = 0;
            let allHidden = true;
            for (const pin of pins) {
                if (dlog.yAxes[pin.columnIndex].hidden) {
                    hiddenPins |= 1 << pin.bit;
                } else {
                    allHidden = false;
                }
            }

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
                paletteIndex: paletteIndex++,
                hidden: allHidden && pins.length > 0,
                hiddenPins: allHidden ? 0 : hiddenPins,
                customColor: first.customColor,
                darkTheme,
                channelColors
            });
            trace.buffer.load(packed, step, this.xStart, true);
            this.traces[group.traceIndex] = trace;
        }

        // Restore view state (zoom, axes, markers, spectrum)
        if (vs) {
            if (vs.xSpan != undefined && vs.xSpan > 0 && vs.xSpan < this.scopeSpan) {
                this.scopeViewSpan = vs.xSpan;
                this.scopeViewEnd = vs.xEnd ?? this.xStart + this.scopeSpan;
            }
            if (vs.yAxes) {
                for (const ax of vs.yAxes) {
                    const key =
                        ax.unit === DLOG_AXIS_UNIT_BITS
                            ? "bits"
                            : `unit${ax.unit}`;
                    this.settings.scopeAxes[key] = {
                        mode: ax.mode,
                        min: ax.min,
                        max: ax.max,
                        enteredMin: ax.enteredMin,
                        enteredMax: ax.enteredMax,
                        includeZero: ax.includeZero
                    };
                    this.axisSides[key] = ax.side;
                }
            }
            if (vs.markers && vs.markers.markerTraceColumn > 0) {
                const t = this.findTraceByColumn(vs.markers.markerTraceColumn - 1);
                if (t) {
                    this.markerTraceKey = t.key;
                }
            }
            if (vs.spectrum) {
                const s = vs.spectrum;
                const sourceTrace =
                    s.sourceColumn > 0
                        ? this.findTraceByColumn(s.sourceColumn - 1)
                        : undefined;
                const voltageTrace =
                    s.limitVoltageColumn > 0
                        ? this.findTraceByColumn(s.limitVoltageColumn - 1)
                        : undefined;
                this.settings.scopeSpectrum = {
                    shown: s.shown,
                    source: sourceTrace?.key ?? "",
                    view: s.view,
                    window: s.window,
                    method: s.method,
                    iecValue: s.iecValue,
                    iecSmoothing: s.iecSmoothing,
                    harmonics: s.harmonics,
                    fundamental: s.fundamental,
                    scale: s.scale,
                    axis: s.axis,
                    range: s.range,
                    average: s.average,
                    thdOf: s.thdOf,
                    limitClass: s.limitClass,
                    limitVoltage: voltageTrace?.key ?? "",
                    limitPower: s.limitPower,
                    limitPowerFactor: s.limitPowerFactor,
                    height: Math.max(
                        SPECTRUM_MIN_HEIGHT,
                        Math.min(SPECTRUM_MAX_HEIGHT, s.height)
                    )
                };
            }
        }
    }

    private findTraceByColumn(colIndex: number): DlogTrace | undefined {
        return this.traces.find(
            t =>
                t.columnIndex === colIndex ||
                t.pins.some(p => p.columnIndex === colIndex)
        );
    }

    private columnNumberOfKey(key: string): number {
        if (!key) {
            return 0;
        }
        const t = this.traces.find(tr => tr.key === key);
        return t ? t.columnIndex + 1 : 0;
    }

    setDarkTheme(darkTheme: boolean) {
        if (darkTheme === this.darkTheme) {
            return;
        }
        this.darkTheme = darkTheme;
        for (const trace of this.traces) {
            trace.updateColors(darkTheme, this.settings.scopeChannelColors);
        }
        this.emit(false);
    }

    getFullTimeWindow(): ScopeFullTimeWindow {
        const start = this.xStart;
        const end = start + this.scopeSpan;
        return { start, end, ref: start, oldest: start };
    }

    setScopeView(span: number | undefined, end: number | undefined) {
        this.scopeViewSpan = span;
        this.scopeViewEnd = end;
        this.emit(true);
    }

    getScopeAxis(key: string): ScopeAxisSettings {
        return this.settings.scopeAxes[key] ?? DEFAULT_DLOG_AXIS_SETTINGS;
    }

    setScopeAxis(key: string, changes: Partial<ScopeAxisSettings>) {
        const current = this.getScopeAxis(key);
        this.settings.scopeAxes = {
            ...this.settings.scopeAxes,
            [key]: { ...current, ...changes }
        };
        this.emit(true);
    }

    setScopeAxes(axes: { [key: string]: ScopeAxisSettings }) {
        this.settings.scopeAxes = { ...axes };
        this.emit(true);
    }

    resetScopeAxes(keys?: string[]) {
        if (!keys) {
            this.settings.scopeAxes = {};
        } else {
            const next = { ...this.settings.scopeAxes };
            for (const key of keys) {
                delete next[key];
            }
            this.settings.scopeAxes = next;
        }
        this.emit(true);
    }

    getScopeAxisSide(key: string, index: number): ScopeAxisSide {
        return this.axisSides[key] ?? (index % 2 === 0 ? "left" : "right");
    }

    setScopeAxisSide(key: string, side: ScopeAxisSide) {
        this.axisSides[key] = side;
        this.emit(true);
    }

    setScopeAlignAxes(align: boolean) {
        this.settings.scopeAlignAxes = align;
        this.emit(true);
    }

    setScopeReadoutSize(size: number) {
        this.settings.scopeReadoutSize = size;
        this.emit(true);
    }

    setScopeShowOptions(show: boolean) {
        this.settings.scopeShowOptions = show;
        this.emit(true);
    }

    setScopeChannelColors(channelColors: boolean) {
        this.settings.scopeChannelColors = channelColors;
        for (const trace of this.traces) {
            trace.updateColors(this.darkTheme, channelColors);
        }
        this.emit(true);
    }

    setTraceHidden(trace: ScopeTraceModel, hidden: boolean) {
        trace.hidden = hidden;
        this.emit(true);
    }

    setTraceColor(trace: ScopeTraceModel, color: string | undefined) {
        trace.customColor = color;
        trace.color = color || trace.fieldColor;
        this.emit(true);
    }

    setTraceMeasurements(
        trace: ScopeTraceModel,
        measurements: MeasurementKind[]
    ) {
        trace.measurements = [...measurements];
        this.emit(true);
    }

    setTracePinHidden(trace: ScopeTraceModel, bit: number, hidden: boolean) {
        const dt = trace as DlogTrace;
        if (hidden) {
            dt.hiddenPins |= 1 << bit;
        } else {
            dt.hiddenPins &= ~(1 << bit);
        }
        this.emit(true);
    }

    showAllTracePins(trace: ScopeTraceModel) {
        const dt = trace as DlogTrace;
        dt.hiddenPins = 0;
        this.emit(true);
    }

    get scopeMarkerTrace(): ScopeTraceModel | undefined {
        const analog = this.traces.filter(t => !t.bits && !t.hidden);
        if (analog.length === 0) {
            return this.traces.find(t => !t.bits);
        }
        return (
            analog.find(t => t.key === this.markerTraceKey) ?? analog[0]
        );
    }

    setScopeMarkersShown(
        kind: ScopeMarkerKind,
        shown: boolean,
        positions?: Partial<ScopeMarkerPositions>
    ) {
        if (kind === "x") {
            this.settings.scopeMarkersX = shown;
        } else {
            this.settings.scopeMarkersY = shown;
        }
        if (positions) {
            this.settings.scopeMarkerPositions = {
                ...this.settings.scopeMarkerPositions,
                ...positions
            };
        }
        this.emit(true);
    }

    setScopeMarkerPositions(positions: Partial<ScopeMarkerPositions>) {
        this.settings.scopeMarkerPositions = {
            ...this.settings.scopeMarkerPositions,
            ...positions
        };
        this.emit(true);
    }

    setScopeMarkerTrace(key: string) {
        this.markerTraceKey = key;
        this.emit(true);
    }

    get scopeSpectrumSource(): ScopeTraceModel | undefined {
        const analog = this.traces.filter(t => !t.bits && !t.hidden);
        if (analog.length === 0) {
            return this.traces.find(t => !t.bits);
        }
        return (
            analog.find(t => t.key === this.settings.scopeSpectrum.source) ??
            analog[0]
        );
    }

    setScopeSpectrum(changes: Partial<ScopeSpectrumSettings>) {
        this.settings.scopeSpectrum = {
            ...this.settings.scopeSpectrum,
            ...changes
        };
        this.emit(true);
    }

    setScopeSpectrumHeight(height: number) {
        this.settings.scopeSpectrum = {
            ...this.settings.scopeSpectrum,
            height: Math.max(
                SPECTRUM_MIN_HEIGHT,
                Math.min(SPECTRUM_MAX_HEIGHT, height)
            )
        };
        this.dirty = true;
        for (const l of this.editListeners) {
            l();
        }
    }

    onScopeChange(listener: () => void) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    onEdit(listener: () => void) {
        this.editListeners.add(listener);
        return () => {
            this.editListeners.delete(listener);
        };
    }

    private emit(edited: boolean) {
        if (edited) {
            this.dirty = true;
        }
        for (const l of this.listeners) {
            l();
        }
        if (edited) {
            for (const l of this.editListeners) {
                l();
            }
        }
    }

    // Export current view/analysis state into IDlogViewState
    buildViewState(): IDlogViewState {
        const yAxes: IDlogViewAxisState[] = [];
        const axisKeys = new Set<string>([
            ...Object.keys(this.settings.scopeAxes),
            ...Object.keys(this.axisSides)
        ]);
        for (const key of axisKeys) {
            const unit =
                key === "bits"
                    ? DLOG_AXIS_UNIT_BITS
                    : key.startsWith("unit")
                      ? parseInt(key.slice(4), 10)
                      : NaN;
            if (isNaN(unit)) {
                continue;
            }
            const ax = this.getScopeAxis(key);
            const side = this.axisSides[key] ?? "left";
            yAxes.push({
                unit,
                mode: ax.mode,
                includeZero: ax.includeZero,
                side,
                min: ax.min,
                max: ax.max,
                enteredMin: ax.enteredMin,
                enteredMax: ax.enteredMax
            });
        }

        const mp = this.settings.scopeMarkerPositions;
        const sp = this.settings.scopeSpectrum;

        return {
            xSpan: this.scopeViewSpan,
            xEnd: this.scopeViewEnd,
            alignAxes: this.settings.scopeAlignAxes,
            showOptions: this.settings.scopeShowOptions,
            channelColors: this.settings.scopeChannelColors,
            readoutSize: this.settings.scopeReadoutSize,
            yAxes: yAxes.length > 0 ? yAxes : undefined,
            markers:
                this.settings.scopeMarkersX ||
                this.settings.scopeMarkersY ||
                isFinite(mp.x1) ||
                isFinite(mp.x2) ||
                isFinite(mp.y1) ||
                isFinite(mp.y2)
                    ? {
                          markersX: this.settings.scopeMarkersX,
                          markersY: this.settings.scopeMarkersY,
                          markerTraceColumn: this.columnNumberOfKey(
                              this.markerTraceKey
                          ),
                          x1: mp.x1,
                          x2: mp.x2,
                          y1: mp.y1,
                          y2: mp.y2
                      }
                    : undefined,
            spectrum: {
                shown: sp.shown,
                view: sp.view,
                scale: sp.scale,
                axis: sp.axis,
                range: sp.range,
                iecSmoothing: sp.iecSmoothing,
                thdOf: sp.thdOf,
                window: sp.window,
                method: sp.method,
                iecValue: sp.iecValue,
                average: sp.average,
                limitClass: sp.limitClass,
                sourceColumn: this.columnNumberOfKey(sp.source),
                limitVoltageColumn: this.columnNumberOfKey(sp.limitVoltage),
                harmonics: sp.harmonics,
                height: sp.height,
                fundamental: sp.fundamental,
                limitPower: sp.limitPower,
                limitPowerFactor: sp.limitPowerFactor
            }
        };
    }

    // Serialize current chart + edited metadata back into DLOG v2 binary Buffer
    toDlogBuffer(): Buffer {
        const columns: {
            hidden?: boolean;
            customColor?: string;
            measurements?: MeasurementKind[];
        }[] = this.dlog.yAxes.map(() => ({}));

        for (const trace of this.traces) {
            if (trace.bits) {
                for (const pin of trace.pins) {
                    columns[pin.columnIndex] = {
                        hidden:
                            trace.hidden ||
                            (trace.hiddenPins & (1 << pin.bit)) !== 0,
                        customColor: trace.customColor
                    };
                }
            } else {
                columns[trace.columnIndex] = {
                    hidden: trace.hidden,
                    customColor: trace.customColor,
                    measurements: trace.measurements
                };
            }
        }

        return updateDlogMeta(this.rawData, {
            columns,
            viewState: this.buildViewState()
        });
    }
}
