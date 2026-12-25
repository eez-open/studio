// The part of a ScopeModel that is the same for all the recorded values
// (DlogChartModel, HistoryModel): the traces shown, the scales, the markers
// and the spectrum, changed by the user.

import type {
    IDlogAnalysisState,
    IDlogEdits,
    IDlogMarkersState
} from "instrument/window/waveform/dlog-edits";
import {
    getAxisKeyOfUnit,
    getDlogView,
    getSpectrumView,
    isSameRange,
    type DlogView,
    type DlogViewColumn
} from "instrument/window/waveform/ui/dlog-view";
import type { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import {
    type ScopeFullTimeWindow,
    type ScopeModel,
    type ScopeTraceModel,
    type ScopeAxisSide,
    type ScopeAxisSettings,
    type ScopeMarkerKind,
    type ScopeMarkerPositions,
    type ScopeSpectrumSettings,
    type ScopeSpectrumView,
    type ScopeSettingsModel,
    DEFAULT_READOUT_SIZE,
    DEFAULT_MARKER_POSITIONS,
    DEFAULT_SPECTRUM_SETTINGS,
    DEFAULT_SPECTRUM_VIEW,
    SPECTRUM_MIN_HEIGHT,
    SPECTRUM_MAX_HEIGHT,
    getMeasuredWindow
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

// the color of a trace whose field has none
export function getPaletteColor(index: number, darkTheme: boolean) {
    const palette = darkTheme ? PALETTE_DARK : PALETTE_LIGHT;
    return palette[index % palette.length];
}

const DEFAULT_STORED_AXIS_SETTINGS: ScopeAxisSettings = {
    mode: "auto",
    min: 0,
    max: 1,
    includeZero: false
};

export interface StoredTrace extends ScopeTraceModel {
    // the bits of the pins not drawn
    hiddenPins: number;
    // the color chosen by the user, for all the themes or one for each
    customColorSpec: string | undefined;
    hasMeasurements: boolean;
    // color, fieldColor and customColor of the theme
    updateColors(darkTheme: boolean, channelColors: boolean): void;
}

// what of a view was read from a file
interface FileView {
    markers: IDlogMarkersState | undefined;
    analysis: IDlogAnalysisState | undefined;
    // scopeSpectrumView made of it
    spectrumView: ScopeSpectrumView;
}

export abstract class StoredScopeModel<T extends StoredTrace>
    implements ScopeModel
{
    readonly isLive = false as const;
    readonly traces: T[] = [];

    darkTheme: boolean;
    abstract readonly scopeSpan: number;
    abstract getFullTimeWindow(): ScopeFullTimeWindow;
    abstract getUtcTime(time: number): number;
    scopeViewSpan: number | undefined;
    scopeViewEnd: number | undefined;

    settings: ScopeSettingsModel = {
        scopeAxes: {},
        scopeAlignAxes: false,
        scopeUnitLanes: false,
        scopeReadoutSize: DEFAULT_READOUT_SIZE,
        scopeShowOptions: false,
        scopeChannelColors: false,
        scopeMarkersX: false,
        scopeMarkersY: false,
        scopeMarkerPositions: { ...DEFAULT_MARKER_POSITIONS },
        scopeMeasureMarkers: false,
        scopeSpectrum: { ...DEFAULT_SPECTRUM_SETTINGS },
        scopeSpectrumView: DEFAULT_SPECTRUM_VIEW
    };
    protected axisSides: { [key: string]: ScopeAxisSide } = {};
    scopeMarkerTraceKey = "";
    private fileView: FileView | undefined;

    private listeners = new Set<() => void>();
    private editListeners = new Set<() => void>();
    // changed by the user since it was saved
    dirty = false;

    constructor(darkTheme: boolean) {
        this.darkTheme = darkTheme;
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

    setScopeView(span: number | undefined, end: number | undefined) {
        this.scopeViewSpan = span;
        this.scopeViewEnd = end;
        this.emit(true);
    }

    getScopeAxis(key: string): ScopeAxisSettings {
        return this.settings.scopeAxes[key] ?? DEFAULT_STORED_AXIS_SETTINGS;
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

    setScopeUnitLanes(unitLanes: boolean) {
        this.settings.scopeUnitLanes = unitLanes;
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

    // (the first one is used where none is chosen, that stays the same)
    moveTrace(trace: ScopeTraceModel, index: number) {
        const { traces } = this;
        const from = traces.indexOf(trace as T);
        if (from == -1 || index < 0 || index >= traces.length) {
            return;
        }
        const { scopeMarkerTrace, scopeSpectrumSource } = this;
        traces.splice(index, 0, ...traces.splice(from, 1));
        if (scopeMarkerTrace != this.scopeMarkerTrace) {
            this.scopeMarkerTraceKey = scopeMarkerTrace!.key;
        }
        if (scopeSpectrumSource != this.scopeSpectrumSource) {
            this.settings.scopeSpectrum = {
                ...this.settings.scopeSpectrum,
                source: scopeSpectrumSource!.key
            };
        }
        this.emit(true);
    }

    setTraceHidden(trace: ScopeTraceModel, hidden: boolean) {
        trace.hidden = hidden;
        this.emit(true);
    }

    setTraceColor(trace: ScopeTraceModel, color: string | undefined) {
        const stored = trace as T;
        stored.customColorSpec = color;
        stored.updateColors(this.darkTheme, this.settings.scopeChannelColors);
        this.emit(true);
    }

    setTraceMeasurements(
        trace: ScopeTraceModel,
        measurements: MeasurementKind[]
    ) {
        const stored = trace as T;
        stored.measurements = [...measurements];
        stored.hasMeasurements = true;
        this.emit(true);
    }

    setTracePinHidden(trace: ScopeTraceModel, bit: number, hidden: boolean) {
        const stored = trace as T;
        if (hidden) {
            stored.hiddenPins |= 1 << bit;
        } else {
            stored.hiddenPins &= ~(1 << bit);
        }
        this.emit(true);
    }

    showAllTracePins(trace: ScopeTraceModel) {
        const stored = trace as T;
        stored.hiddenPins = 0;
        this.emit(true);
    }

    get scopeMarkerTrace(): ScopeTraceModel | undefined {
        const analog = this.traces.filter(t => !t.bits && !t.hidden);
        if (analog.length === 0) {
            return this.traces.find(t => !t.bits);
        }
        return (
            analog.find(t => t.key === this.scopeMarkerTraceKey) ?? analog[0]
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
        this.scopeMarkerTraceKey = key;
        this.emit(true);
    }

    setScopeMeasureMarkers(measureMarkers: boolean) {
        this.settings.scopeMeasureMarkers = measureMarkers;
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

    setScopeSpectrumView(changes: Partial<ScopeSpectrumView>) {
        this.settings.scopeSpectrumView = {
            ...this.settings.scopeSpectrumView,
            ...changes
        };
        this.emit(true);
    }

    ////////////////////////////////////////////////////////////////////////////
    // the view in a DLOG file, the 0 of its positions is the one of the markers

    // the seconds between two samples
    protected abstract getStep(): number;

    // the time shown
    getTimeWindow() {
        const { start, end } = this.getFullTimeWindow();
        const span = Math.min(this.scopeViewSpan ?? end - start, end - start);
        const viewEnd = Math.max(
            start + span,
            Math.min(end, this.scopeViewEnd ?? end)
        );
        return { start: viewEnd - span, end: viewEnd };
    }

    private getTimeWindowWithRef() {
        return { ...this.getTimeWindow(), ref: this.getFullTimeWindow().ref };
    }

    // The view of the file with the columns. What it doesn't have stays as it
    // is.
    protected setDlogView(
        { columns: columnEdits, viewState = {} }: IDlogEdits,
        columns: DlogViewColumn[]
    ) {
        const getKey = (column: number) => columns[column - 1]?.trace.key ?? "";
        for (const trace of this.traces) {
            const own = columns.flatMap((column, i) =>
                column.trace == trace
                    ? [{ bit: column.bit, edits: columnEdits[i] ?? {} }]
                    : []
            );
            if (own.length == 0) {
                continue;
            }
            // a bit field without a pin shown is hidden, with all its pins
            trace.hidden = own.every(({ edits }) => edits.hidden);
            trace.hiddenPins = own.reduce(
                (pins, { bit, edits }) =>
                    bit != undefined && edits.hidden && !trace.hidden
                        ? pins | (1 << bit)
                        : pins,
                0
            );
            const { customColor, measurements } = own[0].edits;
            trace.customColorSpec = customColor;
            trace.hasMeasurements = measurements != undefined;
            trace.measurements = [...(measurements ?? [])];
        }

        const { settings } = this;
        settings.scopeAlignAxes = viewState.alignAxes ?? settings.scopeAlignAxes;
        settings.scopeShowOptions =
            viewState.showOptions ?? settings.scopeShowOptions;
        settings.scopeChannelColors =
            viewState.channelColors ?? settings.scopeChannelColors;
        settings.scopeUnitLanes = viewState.unitLanes ?? settings.scopeUnitLanes;
        settings.scopeMeasureMarkers =
            viewState.measureMarkers ?? settings.scopeMeasureMarkers;
        settings.scopeReadoutSize =
            viewState.readoutSize ?? settings.scopeReadoutSize;
        for (const { unit, side, ...axis } of viewState.yAxes ?? []) {
            const key = getAxisKeyOfUnit(unit);
            settings.scopeAxes[key] = axis;
            this.axisSides[key] = side;
        }

        const { markers, spectrum, analysis, traces, xSpan, xEnd } = viewState;
        if (markers) {
            const { x1, x2, y1, y2 } = markers;
            settings.scopeMarkersX = markers.markersX;
            settings.scopeMarkersY = markers.markersY;
            settings.scopeMarkerPositions = { x1, x2, y1, y2 };
            this.scopeMarkerTraceKey = getKey(markers.markerTraceColumn);
        }
        if (traces) {
            const getPlace = (trace: T) => {
                const places = columns.flatMap((column, i) => {
                    const place = traces.indexOf(i + 1);
                    return column.trace == trace && place != -1 ? [place] : [];
                });
                return places.length > 0 ? Math.min(...places) : traces.length;
            };
            this.traces.sort((a, b) => getPlace(a) - getPlace(b));
        }

        const { start, end, ref } = this.getFullTimeWindow();
        if (xSpan != undefined && xSpan < end - start) {
            this.scopeViewSpan = xSpan;
            this.scopeViewEnd = xEnd != undefined ? ref + xEnd : undefined;
        }

        if (spectrum) {
            const { sourceColumn, limitVoltageColumn, height, ...others } =
                spectrum;
            settings.scopeSpectrum = {
                ...others,
                source: getKey(sourceColumn),
                limitVoltage: getKey(limitVoltageColumn),
                height: Math.max(
                    SPECTRUM_MIN_HEIGHT,
                    Math.min(SPECTRUM_MAX_HEIGHT, height)
                )
            };
        }
        if (
            analysis?.analysed &&
            isSameRange(analysis.analysed, this.getMeasured(), this.getStep())
        ) {
            settings.scopeSpectrumView = getSpectrumView(
                analysis,
                settings.scopeSpectrum.axis
            );
        }
        this.fileView = {
            markers,
            analysis,
            spectrumView: settings.scopeSpectrumView
        };
        for (const trace of this.traces) {
            trace.updateColors(this.darkTheme, settings.scopeChannelColors);
        }
    }

    // the positions that are measured and analysed
    private getMeasured() {
        const window = this.getTimeWindowWithRef();
        const { start, end } = getMeasuredWindow(this, window);
        return { from: start - window.ref, to: end - window.ref };
    }

    // the view as it is now for the file with the columns
    getDlogView(columns: DlogViewColumn[]): DlogView {
        const window = this.getTimeWindowWithRef();
        const view = getDlogView(this, columns, {
            window,
            toPosition: time => time - window.ref
        });
        const { viewState } = view;
        if (viewState.markers) {
            viewState.markers.selected = this.fileView?.markers?.selected;
        }
        viewState.analysis = this.getAnalysis(viewState.analysis);
        if (this.scopeViewSpan != undefined) {
            viewState.xSpan = window.end - window.start;
            viewState.xEnd = window.end - window.ref;
        }
        return view;
    }

    // with what only BB3+ shows, while it is of the same time
    private getAnalysis(
        analysis: IDlogAnalysisState | undefined
    ): IDlogAnalysisState | undefined {
        const inFile = this.fileView?.analysis;
        if (!inFile?.analysed) {
            return analysis;
        }
        const isSame = isSameRange(
            inFile.analysed,
            this.getMeasured(),
            this.getStep()
        );
        if (
            !isSame &&
            this.fileView!.spectrumView == this.settings.scopeSpectrumView
        ) {
            // of another time, nothing of it is shown here
            return analysis ?? inFile;
        }
        const { signalZoom, signalCursor } = inFile;
        if (
            !analysis &&
            !(isSame && (signalZoom || signalCursor != undefined))
        ) {
            return undefined;
        }
        return {
            selectedHarmonic: 0,
            analysed: this.getMeasured(),
            ...analysis,
            ...(isSame ? { signalZoom, signalCursor } : {})
        };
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

    protected emit(edited: boolean) {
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
}
