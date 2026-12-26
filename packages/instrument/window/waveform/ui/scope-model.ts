// Shared data model interfaces for the waveform chart component:
// implemented by live instrument scope models (LiveScopeModel), DLOG
// recordings (DlogChartModel) and the history of BB3+ (HistoryModel).

import type { RowType } from "instrument/window/waveform/dlog-file";
import type {
    BitPoints,
    LongestSamples,
    SampleStats,
    StatsOptions
} from "instrument/window/waveform/ui/sample-buffer";
import type { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import type {
    SpectrumWindow,
    HarmonicsMethod,
    IecValue
} from "instrument/window/waveform/ui/spectrum";
import type {
    DlogView,
    DlogViewColumn
} from "instrument/window/waveform/ui/dlog-view";
import type { SpectrumAverage } from "instrument/window/waveform/ui/spectrum-average";
import type { LimitClass } from "instrument/window/waveform/ui/spectrum-limits";
import type {
    SampledFieldInfo,
    SampledSlotFields
} from "instrument/window/waveform/ui/format";

// Slot index for instrument-level (host) channels vs module slots 1..N
export const HOST_SLOT = 0;

export const SCOPE_RATES = [
    100, 1000, 10000, 16000, 32000, 64000, 128000, 250000, 500000
];
export const SCOPE_SPANS = [0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10, 30, 60];

export const TRACE_CUSTOM_COLORS = [
    "#e8590c",
    "#1c7ed6",
    "#2f9e44",
    "#9c36b5",
    "#d6336c",
    "#0c8599",
    "#6b7785"
];

export interface ScopePin {
    bit: number;
    label: string;
    name: string;
}

export type ScopeAxisSide = "left" | "right";
export type ScopeAxisMode = "full" | "auto" | "grow" | "fixed";

export interface ScopeAxisSettings {
    mode: ScopeAxisMode;
    min: number;
    max: number;
    enteredMin?: number;
    enteredMax?: number;
    includeZero: boolean;
}

export const DEFAULT_AXIS_SETTINGS: ScopeAxisSettings = {
    mode: "full",
    min: 0,
    max: 1,
    includeZero: false
};

export type ScopeTriggerMode = "off" | "auto" | "normal" | "single";
export const SCOPE_TRIGGER_MODES: { value: ScopeTriggerMode; label: string }[] = [
    { value: "off", label: "Off" },
    { value: "auto", label: "Auto" },
    { value: "normal", label: "Normal" },
    { value: "single", label: "Single" }
];
export type ScopeTriggerEdge = "rising" | "falling";

export const READOUT_SIZES = [
    { value: 12, label: "Small" },
    { value: 15, label: "Medium" },
    { value: 19, label: "Large" },
    { value: 25, label: "Extra large" }
];
export const DEFAULT_READOUT_SIZE = 15;

export type ScopeMarkerKind = "x" | "y";
export type ScopeMarkerId = "x1" | "x2" | "y1" | "y2";
export const SCOPE_MARKER_IDS: ScopeMarkerId[] = ["x1", "x2", "y1", "y2"];
export type ScopeMarkerPositions = { [id in ScopeMarkerId]: number };

export const DEFAULT_MARKER_POSITIONS: ScopeMarkerPositions = {
    x1: NaN,
    x2: NaN,
    y1: NaN,
    y2: NaN
};

// The horizontal axis of a DLOG file: the times (seconds) of the samples, of
// the window and of the markers are the positions on it.
export interface ScopeXAxis {
    // "s", "V"
    unit: string;
    isTime: boolean;
    // a position is the decimal logarithm of the value
    isLogarithmic: boolean;
}

export type SpectrumView = "spectrum" | "harmonics";
export type SpectrumScale = "db" | "linear";
export type SpectrumAxis = "log" | "linear";
export type SpectrumRange = "all" | "harmonics";
export type SpectrumThdOf = "fundamental" | "total";

export interface ScopeSpectrumSettings {
    shown: boolean;
    source: string;
    view: SpectrumView;
    window: SpectrumWindow;
    method: HarmonicsMethod;
    iecValue: IecValue;
    iecSmoothing: boolean;
    harmonics: number;
    fundamental: number;
    scale: SpectrumScale;
    axis: SpectrumAxis;
    range: SpectrumRange;
    average: SpectrumAverage;
    thdOf: SpectrumThdOf;
    limitClass: LimitClass;
    limitVoltage: string;
    limitPower: number;
    limitPowerFactor: number;
    height: number;
}

// what of the spectrum is looked at now
export interface ScopeSpectrumView {
    // Hz, all of its range if undefined
    zoom?: { from: number; to: number };
    // Hz
    cursor?: number;
    // the numbers of the harmonics, all if undefined
    harmonicsZoom?: { from: number; to: number };
    // 0: none
    selectedHarmonic: number;
}

export const DEFAULT_SPECTRUM_VIEW: ScopeSpectrumView = { selectedHarmonic: 0 };

export const SPECTRUM_HARMONIC_COUNTS = [10, 20, 40, 50, 100];
export const SPECTRUM_MIN_HEIGHT = 0.15;
export const SPECTRUM_MAX_HEIGHT = 0.85;

export const DEFAULT_SPECTRUM_SETTINGS: ScopeSpectrumSettings = {
    shown: false,
    source: "",
    view: "spectrum",
    window: "blackman-harris",
    method: "sync",
    iecValue: "group",
    iecSmoothing: false,
    harmonics: 40,
    fundamental: 0,
    scale: "db",
    axis: "linear",
    range: "harmonics",
    average: "off",
    thdOf: "fundamental",
    limitClass: "off",
    limitVoltage: "",
    limitPower: 0,
    limitPowerFactor: 0,
    height: 0.45
};

export interface ScopeSample {
    time: number;
    value: number;
    // the value is of several samples: their minimum and maximum (of a bit
    // field the AND and the OR)
    min?: number;
    max?: number;
}

// The values of a trace, what the chart needs of them: SampleBuffer, or
// HistoryBuffer of the history.
export interface ScopeBuffer {
    readonly size: number;
    // seconds per sample, 0 if there are none
    readonly period: number;
    // another number: other values, also with the same times
    readonly revision?: number;
    // another number: other measurements (getStats) of the same values
    readonly statsRevision?: number;
    getOldestTime(): number;
    getNewestTime(): number;
    getWindowPoints(
        tFrom: number,
        tTo: number,
        pixels: number
    ): { times: number[]; values: number[]; envelope: boolean };
    getWindowBits(tFrom: number, tTo: number, pixels: number): BitPoints;
    getSampleAt(time: number, steps: boolean): ScopeSample | undefined;
    getRange(
        tFrom: number,
        tTo: number
    ): { min: number; max: number } | undefined;
    getStats(
        tFrom: number,
        tTo: number,
        options?: StatsOptions
    ): SampleStats | undefined;
    // for the spectrum
    getLongestSamples(
        tFrom: number,
        tTo: number,
        maxCount: number
    ): LongestSamples | undefined;
    // of a live trace: they can have a gap (NaN)
    getNewestSamples?(
        tFrom: number,
        tTo: number,
        maxCount: number
    ):
        | {
              values: Float32Array;
              firstTime: number;
              // of these samples, others in the buffer can have another one
              period: number;
              windowCount: number;
          }
        | undefined;
    getValuesAt(
        start: number,
        step: number,
        count: number,
        steps: boolean
    ): Float32Array;
    // some values in the time range are not samples, but the minimum, the
    // maximum and the average of several samples or readings
    isSummary?(tFrom: number, tTo: number): boolean;
}

// The name and the colors of a trace in a DLOG file (of DlogColumn).
export interface ScopeTraceColumn {
    label: string;
    module?: string;
    slot?: number;
    // from 1
    channel?: number;
    slotLabel?: string;
    channelLabel?: string;
    color?: string;
    channelColor?: string;
}

export interface ScopeTraceModel {
    readonly key: string;
    name: string;
    subtitle?: string;
    details: string;
    color: string;
    fieldColor: string;
    customColor: string | undefined;
    // with a color for each theme, as a DLOG file can have it
    customColorSpec?: string;
    unit: number;
    bits: boolean;
    pins: ScopePin[];
    readonly shownPins: ScopePin[];
    fullRange: { min: number; max: number } | undefined;
    buffer: ScopeBuffer;
    hidden: boolean;
    measurements: MeasurementKind[];
    // they were chosen, also if there are none
    hasMeasurements?: boolean;
    // the ones of a live trace are in its catalog
    readonly dlogColumn?: ScopeTraceColumn;
    // >= 0 when data is available; < 0 for disconnected live fields
    fieldIndex: number;
}

export interface ScopeCaptureModel {
    time: number;
    pre: number;
    post: number;
    capturedAt: number;
    buffers: Map<ScopeTraceModel, ScopeBuffer>;
}

export interface ScopeBookmark {
    value: number;
    text: string;
}

export interface ScopeFullTimeWindow {
    start: number;
    end: number;
    ref: number;
    oldest: number;
}

export interface ScopeSettingsModel {
    scopeAxes: { [key: string]: ScopeAxisSettings };
    scopeAlignAxes: boolean;
    // a plot for each unit, else one with all of them
    scopeUnitLanes: boolean;
    scopeReadoutSize: number;
    scopeShowOptions: boolean;
    scopeChannelColors: boolean;
    scopeMarkersX: boolean;
    scopeMarkersY: boolean;
    scopeMarkerPositions: ScopeMarkerPositions;
    // the measurements and the spectrum are of the time between the X markers
    // while they are shown, else of the time shown
    scopeMeasureMarkers: boolean;
    scopeSpectrum: ScopeSpectrumSettings;
    scopeSpectrumView: ScopeSpectrumView;
}

export interface ScopeModel {
    readonly isLive: boolean;
    readonly traces: ScopeTraceModel[];
    readonly darkTheme: boolean;
    readonly supportsChannelColors?: boolean;
    readonly bookmarks?: ScopeBookmark[];
    // the time if undefined
    readonly xAxis?: ScopeXAxis;
    // the scales of the values are logarithmic
    readonly isLogarithmicY?: boolean;
    // Of a DLOG file, else a sample is over its period (RowType.INTERVAL): its
    // value is at the middle of it, a bit from its start to its end.
    readonly rowType?: RowType;
    // what is saved goes to its history
    readonly instrument?: { id: string };

    readonly scopeSpan: number;
    readonly scopeViewSpan: number | undefined;
    readonly scopeViewEnd: number | undefined;
    getFullTimeWindow?(): ScopeFullTimeWindow;
    setScopeView(span: number | undefined, end: number | undefined): void;

    readonly settings: ScopeSettingsModel;
    getScopeAxis(key: string): ScopeAxisSettings;
    setScopeAxis(key: string, changes: Partial<ScopeAxisSettings>): void;
    setScopeAxes(axes: { [key: string]: ScopeAxisSettings }): void;
    resetScopeAxes(keys?: string[]): void;
    getScopeAxisSide(key: string, index: number): ScopeAxisSide;
    setScopeAxisSide(key: string, side: ScopeAxisSide): void;
    setScopeAlignAxes(align: boolean): void;
    setScopeUnitLanes(unitLanes: boolean): void;
    setScopeReadoutSize(size: number): void;
    setScopeShowOptions(show: boolean): void;
    setScopeChannelColors(channelColors: boolean): void;

    // the traces are drawn in their order, to the place it has then
    moveTrace(trace: ScopeTraceModel, index: number): void;
    setTraceHidden(trace: ScopeTraceModel, hidden: boolean): void;
    setTraceColor(trace: ScopeTraceModel, color: string | undefined): void;
    setTraceMeasurements(
        trace: ScopeTraceModel,
        measurements: MeasurementKind[]
    ): void;
    setTracePinHidden(
        trace: ScopeTraceModel,
        bit: number,
        hidden: boolean
    ): void;
    showAllTracePins(trace: ScopeTraceModel): void;

    // the one that was chosen, the first one if there is none with the key
    readonly scopeMarkerTraceKey: string;
    readonly scopeMarkerTrace: ScopeTraceModel | undefined;
    setScopeMarkersShown(
        kind: ScopeMarkerKind,
        shown: boolean,
        positions?: Partial<ScopeMarkerPositions>
    ): void;
    setScopeMarkerPositions(positions: Partial<ScopeMarkerPositions>): void;
    setScopeMarkerTrace(key: string): void;
    setScopeMeasureMarkers(measureMarkers: boolean): void;

    readonly scopeSpectrumSource: ScopeTraceModel | undefined;
    setScopeSpectrum(changes: Partial<ScopeSpectrumSettings>): void;
    setScopeSpectrumHeight(height: number): void;
    setScopeSpectrumView(changes: Partial<ScopeSpectrumView>): void;

    onScopeChange(listener: () => void): () => void;

    // UTC (seconds since 1970) of the time of a sample
    getUtcTime(time: number): number;

    // Bookmarks in the history of the instrument, its time (UTC, seconds
    // since 1970) now.
    getHistoryTime?(): Promise<number>;
    addBookmark?(text: string, time: number): Promise<void>;

    // The bookmarks and the comment of a DLOG file, the values are positions.
    setBookmarks?(bookmarks: ScopeBookmark[]): void;
    readonly comment?: string;
    setComment?(comment: string): void;
}

export interface LiveScopeModel extends ScopeModel {
    readonly isLive: true;
    readonly scopeRunning: boolean;
    readonly scopeStopTime: number;
    readonly scopeShownCapture: ScopeCaptureModel | undefined;
    readonly scopeTriggerSource: ScopeTraceModel | undefined;
    readonly scopeTriggerStatus: string;
    readonly sampledFields: {
        slot: number;
        slotFields: SampledSlotFields;
        field: SampledFieldInfo;
    }[];
    readonly maxTraces: number;
    getSlotName(slot: number): string;
    readonly instrumentConnected: boolean;
    getConnectionStatus(): { text: string; error: boolean };
    readonly samplesError: string | undefined;
    readonly droppedSamples: number;
    readonly instrument: { id: string };
    readonly settings: ScopeSettingsModel & {
        scopeRate: number;
        scopeSpan: number;
        scopeTriggerMode: ScopeTriggerMode;
        scopeTriggerEdge: ScopeTriggerEdge;
        scopeTriggerLevel: number;
        scopeTriggerBit: number;
        scopeTriggerPosition: number;
    };
    setScopeRunning(running: boolean): void;
    getNewestSampleTime(): number;
    setScopeRate(rate: number): void;
    setScopeSpan(span: number): void;
    setScopeTriggerMode(mode: ScopeTriggerMode): void;
    setScopeTriggerSource(key: string): void;
    setScopeTriggerEdge(edge: ScopeTriggerEdge): void;
    setScopeTriggerLevel(level: number): void;
    setScopeTriggerBit(bit: number): void;
    setScopeTriggerPosition(position: number): void;
    addTrace(slot: number, fieldName: string): void;
    removeTrace(trace: ScopeTraceModel): void;
    getTraceCatalog(
        trace: ScopeTraceModel
    ): { slotFields: SampledSlotFields; field: SampledFieldInfo } | undefined;
    onFieldsChange(listener: () => void): () => void;
    // The window (times of the samples) starts before the oldest sample kept:
    // shown in the history of the instrument.
    continueInHistory?(start: number, end: number): Promise<void>;
    onStatusChange(listener: () => void): () => void;
}

// an event of the history in its lane under the plots
export interface ScopeEvent {
    time: number;
    type: string;
    // what the details show
    title: string;
    lines: string[];
    color: string;
    // a button in the details
    action?: { label: string; run: () => Promise<void> };
}

// a time range of the history that is not deleted
export interface ProtectedRange {
    start: number;
    end: number;
    text: string;
}

// a time range of the history, or a recording, as a DLOG file
export interface HistoryDlog {
    data: Buffer;
    // the name of the recording, undefined of the history
    recording?: string;
    start: number;
    end: number;
    // seconds per row
    period: number;
    // longer than the ones of the samples, there were too many
    isReduced: boolean;
    // its columns, a bit field has one for each bit
    columns: { trace: ScopeTraceModel; bit?: number }[];
}

export interface ScopeRecording {
    readonly name: string;
    // samples are added to it now
    readonly isRunning: boolean;
}

// The recorded values of BB3+: the time axis is UTC (seconds since 1970),
// shown as the local date and time. The values and the events of the time
// shown are loaded as it changes, the ones before stay until they come.
export interface HistoryScopeModel extends ScopeModel {
    readonly isLive: false;
    readonly isHistory: true;
    // One recording of the history: its time and its fields can't be changed, the
    // times are shown relative to its trigger (the ref of the time window).
    readonly recording?: ScopeRecording;
    readonly instrument: { id: string };
    readonly maxTraces: number;
    getFullTimeWindow(): ScopeFullTimeWindow;
    // the time window shown
    getTimeWindow(): { start: number; end: number };

    // while it is shown it follows the values recorded
    setShown(shown: boolean): void;
    // the time window drawn and its pixels
    setDrawnWindow(start: number, end: number, pixels: number): void;
    getConnectionStatus(): { text: string; error: boolean };
    // The longest and the shortest period drawn in the time window and if all
    // of it are samples, undefined if nothing is drawn.
    getResolution():
        | { period: number; shortest: number; samples: boolean }
        | undefined;

    // the window ends at the newest value and moves with it
    readonly isFollowing: boolean;
    follow(): void;
    // the window from the time, as long as it is
    showFrom(time: number): void;
    // the window this long, all of the history if undefined
    setRange(span: number | undefined): void;

    // of the time shown, the types not hidden
    readonly events: ScopeEvent[];
    readonly selectedEvent: ScopeEvent | undefined;
    selectEvent(event: ScopeEvent | undefined): void;
    // the event before (-1) or after (1) the selected one, or the first one
    // outside of the start or the end of the window: selected and shown
    goToEvent(direction: -1 | 1): Promise<void>;
    readonly eventTypes: { type: string; label: string; color: string }[];
    isEventTypeHidden(type: string): boolean;
    setEventTypeHidden(type: string, hidden: boolean): void;

    // the recorded fields not shown yet, by their module
    getAvailableFields(): {
        title: string;
        fields: { key: string; label: string; name: string }[];
    }[];
    addTrace(key: string): void;
    removeTrace(trace: ScopeTraceModel): void;
    onStatusChange(listener: () => void): () => void;

    getHistoryTime(): Promise<number>;
    addBookmark(text: string, time: number): Promise<void>;

    readonly protectedRanges: ProtectedRange[];
    protect(range: ProtectedRange): Promise<void>;
    unprotect(range: ProtectedRange): Promise<void>;
    // everything recorded in the time range
    deleteRange(start: number, end: number): Promise<void>;

    // BB3+ makes a recording of the traces shown in the time range
    saveRecording(name: string, start: number, end: number): Promise<void>;

    // The traces shown in the time range (of a recording: all of it), undefined
    // if it was canceled; its progress, undefined while there is none.
    exportDlog(start: number, end: number): Promise<HistoryDlog | undefined>;
    cancelExport(): void;
    readonly exportProgress: string | undefined;
    // as it is shown, for a file with the columns and the 0 of the positions
    // at the one of the markers
    getDlogView(columns: DlogViewColumn[]): DlogView;
}

export function isHistoryScopeModel(
    model: ScopeModel
): model is HistoryScopeModel {
    return "isHistory" in model;
}

// the time axis is the date and time, else seconds
export function hasDateAxis(model: ScopeModel) {
    return isHistoryScopeModel(model) && !model.recording;
}

export function getXAxis(model: ScopeModel): ScopeXAxis {
    return model.xAxis ?? { unit: "s", isTime: true, isLogarithmic: false };
}

// the time between the X markers is measured
export function isMeasuringMarkers({ settings }: ScopeModel) {
    const { x1, x2 } = settings.scopeMarkerPositions;
    return (
        settings.scopeMeasureMarkers &&
        settings.scopeMarkersX &&
        isFinite(x1) &&
        isFinite(x2) &&
        x1 != x2
    );
}

// The part of the time window (its times are of the samples, ref is the 0 of the
// markers) that is measured and analysed.
export function getMeasuredWindow(
    model: ScopeModel,
    window: { start: number; end: number; ref: number }
) {
    const { x1, x2 } = model.settings.scopeMarkerPositions;
    return isMeasuringMarkers(model)
        ? {
              start: window.ref + Math.min(x1, x2),
              end: window.ref + Math.max(x1, x2),
              isMarkers: true
          }
        : { start: window.start, end: window.end, isMarkers: false };
}

export function isLiveScopeModel(model: ScopeModel): model is LiveScopeModel {
    return model.isLive;
}
