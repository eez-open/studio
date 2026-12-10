// Shared data model interfaces for the waveform chart component:
// implemented by both live instrument scope models (LiveScopeModel) and
// offline DLOG recordings (DlogChartModel).

import type { SampleBuffer } from "instrument/window/waveform/ui/sample-buffer";
import type { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import type {
    SpectrumWindow,
    HarmonicsMethod,
    IecValue
} from "instrument/window/waveform/ui/spectrum";
import type { SpectrumAverage } from "instrument/window/waveform/ui/spectrum-average";
import type { LimitClass } from "instrument/window/waveform/ui/spectrum-limits";
import type {
    SampledFieldInfo,
    SampledSlotFields
} from "instrument/window/waveform/ui/format";

// Slot index for instrument-level (host) channels vs module slots 1..N
export const HOST_SLOT = 0;

export const SCOPE_RATES = [100, 1000, 10000, 16000, 32000, 64000, 128000];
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

export interface ScopeTraceModel {
    readonly key: string;
    name: string;
    subtitle?: string;
    details: string;
    color: string;
    fieldColor: string;
    customColor: string | undefined;
    unit: number;
    bits: boolean;
    pins: ScopePin[];
    readonly shownPins: ScopePin[];
    fullRange: { min: number; max: number } | undefined;
    buffer: SampleBuffer;
    hidden: boolean;
    measurements: MeasurementKind[];
    // >= 0 when data is available; < 0 for disconnected live fields
    fieldIndex: number;
}

export interface ScopeCaptureModel {
    time: number;
    pre: number;
    post: number;
    capturedAt: number;
    buffers: Map<ScopeTraceModel, SampleBuffer>;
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
    scopeReadoutSize: number;
    scopeShowOptions: boolean;
    scopeChannelColors: boolean;
    scopeMarkersX: boolean;
    scopeMarkersY: boolean;
    scopeMarkerPositions: ScopeMarkerPositions;
    scopeSpectrum: ScopeSpectrumSettings;
}

export interface ScopeModel {
    readonly isLive: boolean;
    readonly traces: ScopeTraceModel[];
    readonly darkTheme: boolean;
    readonly supportsChannelColors?: boolean;
    readonly bookmarks?: ScopeBookmark[];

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
    setScopeReadoutSize(size: number): void;
    setScopeShowOptions(show: boolean): void;
    setScopeChannelColors(channelColors: boolean): void;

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

    readonly scopeMarkerTrace: ScopeTraceModel | undefined;
    setScopeMarkersShown(
        kind: ScopeMarkerKind,
        shown: boolean,
        positions?: Partial<ScopeMarkerPositions>
    ): void;
    setScopeMarkerPositions(positions: Partial<ScopeMarkerPositions>): void;
    setScopeMarkerTrace(key: string): void;

    readonly scopeSpectrumSource: ScopeTraceModel | undefined;
    setScopeSpectrum(changes: Partial<ScopeSpectrumSettings>): void;
    setScopeSpectrumHeight(height: number): void;

    onScopeChange(listener: () => void): () => void;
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
    onStatusChange(listener: () => void): () => void;
}

export function isLiveScopeModel(model: ScopeModel): model is LiveScopeModel {
    return model.isLive;
}
