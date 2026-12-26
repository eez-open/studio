import net from "net";
// mobx only to follow the state of the Studio instrument (its connection)
import { autorun, IReactionDisposer } from "mobx";

import { settingsController } from "home/settings";

import type { InstrumentObject } from "instrument/instrument-object";
import {
    LiveScopeModel,
    type ScopeSpectrumView,
    DEFAULT_SPECTRUM_VIEW,
    SCOPE_RATES,
    SCOPE_SPANS,
    SCOPE_TRIGGER_MODES,
    TRACE_CUSTOM_COLORS
} from "instrument/window/waveform/ui/scope-model";

export { SCOPE_RATES, SCOPE_SPANS, SCOPE_TRIGGER_MODES, TRACE_CUSTOM_COLORS };

import {
    PushFrameParser,
    FRAME_HEADER_SIZE,
    FRAME_SCPI_OUTPUT,
    FRAME_SCPI_DONE,
    FRAME_LOG,
    FRAME_DROPPED,
    FRAME_FIELD_CATALOG,
    FRAME_FIELD_VALUES,
    FRAME_SAMPLES,
    FRAME_SAMPLES_RANGE,
    FRAME_DISPLAY,
    FRAME_SAMPLES_TIME,
    FRAME_HISTORY_DATA,
    FRAME_HISTORY_STATISTICS,
    parseScpiDone,
    parseDropped,
    parseSamples,
    parseSamplesRange,
    parseSamplesTime,
    formatScpiErrors,
    MAX_SAMPLE_SUBSCRIPTIONS,
    BB3_SLOT,
    getSlotName
} from "instrument/bb3plus/push-protocol";
import {
    ModuleFields,
    FieldInfo,
    SlotFields,
    isFieldFloat,
    isFieldSampled,
    getFieldNameParts
} from "instrument/bb3plus/fields-model";
import {
    NameParts,
    getUniqueNames,
    getThemeColor,
    DARK_THEME,
    LIGHT_THEME
} from "instrument/window/waveform/ui/labels";
import {
    LogRecord,
    LogFilter,
    DEFAULT_LOG_FILTER,
    DEFAULT_LOG_LEVEL,
    MAX_LOG_RECORDS,
    parseLogRecord
} from "instrument/bb3plus/log-model";
import { SampleBuffer, SampleClock } from "instrument/window/waveform/ui/sample-buffer";
import { DisplayImage } from "instrument/bb3plus/display-model";
import {
    MeasurementKind,
    isMeasurementKind
} from "instrument/window/waveform/ui/scope-measurements";
import {
    SpectrumWindow,
    HarmonicsMethod,
    SPECTRUM_WINDOWS,
    HARMONICS_METHODS,
    IecValue,
    IEC_VALUES
} from "instrument/window/waveform/ui/spectrum";
import {
    SpectrumAverage,
    SPECTRUM_AVERAGES
} from "instrument/window/waveform/ui/spectrum-average";
import { LimitClass, LIMIT_CLASSES } from "instrument/window/waveform/ui/spectrum-limits";
import { BB3PlusFiles } from "instrument/bb3plus/files";
import {
    HistoryModel,
    HistorySettings,
    getFieldKey
} from "instrument/bb3plus/HistoryModel";
import { RecordingModel } from "instrument/bb3plus/RecordingModel";
import { RecordingsModel } from "instrument/bb3plus/RecordingsModel";
import {
    parseHistoryData,
    parseHistoryStatistics
} from "instrument/bb3plus/history-data";
import { FileSortColumn, countLineFeeds } from "instrument/bb3plus/files-model";

const DEFAULT_RATE = 10000;
const DEFAULT_SPAN = 1;

export const FIELDS_INTERVALS = [50, 100, 250, 1000];
const DEFAULT_FIELDS_INTERVAL = 250;

// the most display frames per second asked for (SUBScribe:DISPlay)
export const DISPLAY_FPS_CHOICES = [5, 10, 20, 30, 60];
const DEFAULT_DISPLAY_FPS = 30;

// the size of the display in the view: as big as fits, 1 or 2 view pixels
// for a pixel of BB3+
export type DisplayZoom = "fit" | "1" | "2";
export const DISPLAY_ZOOMS: { value: DisplayZoom; label: string }[] = [
    { value: "fit", label: "Fit" },
    { value: "1", label: "1×" },
    { value: "2", label: "2×" }
];

// the colors of the traces of the fields without a color
const TRACE_COLORS = [
    "#f5c211",
    "#2ec27e",
    "#3584e4",
    "#e66100",
    "#c061cb",
    "#33c7de",
    "#e01b24",
    "#98c379"
];

// a new connection to the push port after this long, if it failed or was
// closed while the instrument is connected
const RECONNECT_DELAY = 3000;

// the "fields" change is sent at most this often (ms); the "log" change is
// sent after each data received with log records, the view draws them in
// the next frame
const UPDATE_INTERVAL = 100;

// the settings are saved this long after the last change (ms)
const SAVE_SETTINGS_DELAY = 500;

// the oldest log records go in batches of this many, not one by one from
// the start of a long array
const LOG_TRIM_BATCH = 10000;

export type PushState = "idle" | "connecting" | "connected" | "error";

// what changed, the views listen for them:
//     status  the instrument and push port connection, the errors, the
//             dropped counts
//     fields  the catalogs, the values, the fields settings
//     log     the records, the log settings
//     scope   the traces, run/stop, the scope settings
//     display a display frame, the display settings and errors
//     files   the files of the storage (BB3PlusFiles), the transfers
export type BB3PlusChange =
    | "status"
    | "fields"
    | "log"
    | "scope"
    | "display"
    | "files";

export type ScopeMode = "live" | "history" | "recordings";

// the output and the errors of the input sent with sendData; closed: the
// connection closed before all of it was executed
export interface ScpiDataResult {
    output: Buffer;
    errors: number[];
    closed: boolean;
}

interface PendingCommand {
    // the FRAME_SCPI_DONE frames still to come: BB3+ executes the input line
    // by line, one frame for each line feed sent
    lines: number;
    output: Buffer[];
    errors: number[];
    // the output goes here instead of into output
    onOutput: ((chunk: Buffer) => void) | undefined;
    resolve: (result: ScpiDataResult) => void;
}

// a trace of the scope: its field, hidden (not drawn, it still gets the
// samples), the color the user chose instead of the color of the field, the
// measurements of the measure bar, of a bit field the bits of the pins not
// drawn
interface TraceSettings {
    slot: number;
    fieldName: string;
    hidden?: boolean;
    color?: string;
    measurements?: MeasurementKind[];
    hiddenPins?: number;
}

// A pin of a bit field (a digital input): its bit (0 is the pin 1), the
// user's label (or its default, "DIN1"), the name shown, as the BB3+ dlog
// view names its bit columns ("DIN1", "MIO168+ #3 DIN1").
export interface ScopePin {
    bit: number;
    label: string;
    name: string;
}

// the side of a Y axis of the scope, by default the axes alternate (the
// first one on the left)
export type ScopeAxisSide = "left" | "right";

// the scale of a Y axis of the scope:
//     full   the full range of the fields (ScopeTrace.fullRange), auto if
//            it isn't known
//     auto   fits the values shown
//     grow   fits the values shown since it was set (or restarted), it only
//            grows
//     fixed  from min to max
export type ScopeAxisMode = "full" | "auto" | "grow" | "fixed";

export interface ScopeAxisSettings {
    mode: ScopeAxisMode;
    // fixed: the range shown (set by the mouse zoom too)
    min: number;
    max: number;
    // the range typed in last, Fixed starts from it, undefined if none
    enteredMin?: number;
    enteredMax?: number;
    // auto and grow: 0 is always in the range
    includeZero: boolean;
}

export const DEFAULT_AXIS_SETTINGS: ScopeAxisSettings = {
    mode: "full",
    min: 0,
    max: 1,
    includeZero: false
};

// The trigger of the scope, found in the samples received, on an edge of one
// trace (the source):
//     off     the samples scroll as they come
//     auto    as normal, but without a trigger for a while
//             (AUTO_TIMEOUT, at least twice the span) the samples scroll
//             again
//     normal  each trigger shows its window (the span), it stays until the
//             next trigger
//     single  the first trigger shows its window and stops (Run arms it
//             again)
export type ScopeTriggerMode = "off" | "auto" | "normal" | "single";
export type ScopeTriggerEdge = "rising" | "falling";

// Auto: the samples scroll again after this long without a trigger (s), at
// least twice the span
const AUTO_TIMEOUT = 0.5;
// a trace without the samples to the end of the window of a trigger doesn't
// hold its capture back longer than this after the window (s)
const CAPTURE_TIMEOUT = 2.0;
// the status is "triggered" this long after a capture (s)
const TRIGGERED_STATUS_TIME = 0.3;

// The window of a trigger: a copy of the samples of each trace (the buffers
// go on), the time of the trigger (time 0 of the window) and the seconds of
// the window before and after it (as they were at the capture).
export interface ScopeCapture {
    time: number;
    pre: number;
    post: number;
    // performance.now() of the capture, seconds
    capturedAt: number;
    buffers: Map<ScopeTrace, SampleBuffer>;
}

// the sizes of the marker readouts: the values of the markers strip (px),
// the tags in the plot a bit smaller, the values at the mouse
export const READOUT_SIZES = [
    { value: 12, label: "Small" },
    { value: 15, label: "Medium" },
    { value: 19, label: "Large" },
    { value: 25, label: "Extra large" }
];
const DEFAULT_READOUT_SIZE = 15;

// The markers of the scope: two X markers (times, through all the traces)
// and two Y markers (values of one trace, see scopeMarkerTrace), the X or
// the Y pair shown or not.
export type ScopeMarkerKind = "x" | "y";
export type ScopeMarkerId = "x1" | "x2" | "y1" | "y2";
export const SCOPE_MARKER_IDS: ScopeMarkerId[] = ["x1", "x2", "y1", "y2"];
// the times of the X markers relative to the time labels (the trigger, the
// newest sample or the stop time), so they stay where they are in the plot
// while the samples move; the values of the Y markers; NaN until they are
// shown the first time (see ScopeCanvas.setMarkersShown)
export type ScopeMarkerPositions = { [id in ScopeMarkerId]: number };
const DEFAULT_MARKER_POSITIONS: ScopeMarkerPositions = {
    x1: NaN,
    x2: NaN,
    y1: NaN,
    y2: NaN
};

// The spectrum of a trace under the plot (see spectrum.ts):
//     view    the spectrum, or the harmonics as bars
//     scale   dB (of 1 unit RMS; the harmonics of the fundamental), or the
//             values (the harmonics in % of the fundamental)
//     axis    the frequencies on a log or on a linear axis
//     range   the frequencies up to half the sample rate, or up to the
//             last harmonic measured
//     average the analyses one after another averaged or the peaks held
//             (see spectrum-average.ts)
//     thdOf   THD and THD+N relative to the fundamental (THD-F) or to the
//             total of the fundamental and the rest (THD-R)
//     limit*  the check of the IEC 61000-3-2 limits (see spectrum-limits.ts):
//             the class; the key of the voltage trace for the power ("": the
//             power and the power factor typed, 0 if not)
//     height  the part of the height of the plot and of the spectrum the
//             spectrum has
export type SpectrumView = "spectrum" | "harmonics";
export type SpectrumScale = "db" | "linear";
export type SpectrumAxis = "log" | "linear";
export type SpectrumRange = "all" | "harmonics";
export type SpectrumThdOf = "fundamental" | "total";

export interface ScopeSpectrumSettings {
    shown: boolean;
    // the key of the trace (the first analog trace if it isn't one)
    source: string;
    view: SpectrumView;
    window: SpectrumWindow;
    method: HarmonicsMethod;
    // the method IEC 61000-4-7: harmonics, subgroups or groups; the values
    // smoothed (1.5 s)
    iecValue: IecValue;
    iecSmoothing: boolean;
    harmonics: number;
    // look for the fundamental near this frequency (Hz), 0: the strongest
    // peak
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

interface Settings {
    logLevel: number;
    logFilter: LogFilter;
    fieldsInterval: number;
    fieldsFilter: string;
    scopeRate: number;
    scopeSpan: number;
    scopeTraces: TraceSettings[];
    // the scales of the Y axes: "unit<unit>" of the float fields (the pins
    // of the bit fields have no scale)
    scopeAxes: { [key: string]: ScopeAxisSettings };
    // the side of each Y axis the user chose (the keys of scopeAxes)
    scopeAxisSides: { [key: string]: ScopeAxisSide };
    // the ticks of the other Y axes of a plot on the grid of its first axis
    // (their scale fits it), not on their own
    scopeAlignAxes: boolean;
    // a plot for each unit, else one with all of them
    scopeUnitLanes: boolean;
    scopeReadoutSize: number;
    scopeShowOptions: boolean;
    // the traces in the channel colors, not in the field colors
    scopeChannelColors: boolean;
    // the trigger (ScopeTriggerMode): the key of the source trace (the first
    // trace if it isn't one), the edge, the level of an analog source, the
    // bit of a bit field source, the part of the span before the trigger
    // (0 - 1)
    scopeTriggerMode: ScopeTriggerMode;
    scopeTriggerSource: string;
    scopeTriggerEdge: ScopeTriggerEdge;
    scopeTriggerLevel: number;
    scopeTriggerBit: number;
    scopeTriggerPosition: number;
    // the markers (ScopeMarkerId): the X and the Y pair shown, their
    // positions, the key of the trace of the Y markers (the first analog
    // trace if it isn't one)
    scopeMarkersX: boolean;
    scopeMarkersY: boolean;
    scopeMarkerPositions: ScopeMarkerPositions;
    scopeMarkerTrace: string;
    // the measurements and the spectrum are of the time between the X markers
    scopeMeasureMarkers: boolean;
    scopeSpectrum: ScopeSpectrumSettings;
    scopeSpectrumView: ScopeSpectrumView;
    // the history of the Scope view, undefined until something is changed
    scopeHistory: HistorySettings | undefined;
    displayFps: number;
    displayZoom: DisplayZoom;
    // the Display view doesn't send the input to BB3+
    displayViewOnly: boolean;
    // the display docked on the right of the window, beside the other
    // sections, and the width of it there
    displayDocked: boolean;
    displayDockWidth: number;
    // the Files view: the folder shown, the order of the list, the width of
    // the folder tree (0: hidden)
    filesFolder: string;
    filesSortColumn: FileSortColumn;
    filesSortDescending: boolean;
    filesTreeWidth: number;
}

export const DISPLAY_DOCK_DEFAULT_WIDTH = 440;
export const DISPLAY_DOCK_MIN_WIDTH = 260;
export const DISPLAY_DOCK_MAX_WIDTH = 1200;

export const FILES_TREE_DEFAULT_WIDTH = 240;
export const FILES_TREE_MIN_WIDTH = 140;
export const FILES_TREE_MAX_WIDTH = 600;

// the name of a trace without a field in the catalog: "1: u.mon", "BB3+: din"
function getTraceFallbackName(slot: number, fieldName: string) {
    return `${slot == BB3_SLOT ? "BB3+" : slot}: ${fieldName}`;
}

export class ScopeTrace {
    // the field index in the catalog of the slot, -1 if the module in the
    // slot doesn't have the field (now)
    fieldIndex = -1;
    unit = 255;
    // a bit field (the states of the pins of a digital input), each pin
    // drawn in its own lane of the lower plot
    bits = false;
    // of a bit field (set by BB3PlusInstrument.updateTraceLooks)
    pins: ScopePin[] = [];
    // the full range of the values (FRAME_SAMPLES_RANGE, it comes with
    // the samples), undefined if not known
    fullRange: { min: number; max: number } | undefined;
    buffer = new SampleBuffer();
    // period of the subscription sent, 0 if not subscribed
    subscribedPeriod = 0;

    // see TraceSettings
    hidden = false;
    customColor: string | undefined;
    measurements: MeasurementKind[] = [];
    hiddenPins = 0;

    // the name shown, as the BB3+ dlog view names its columns ("U",
    // "Ch1 U", "DCP405+ #2 U"), the color drawn (customColor or
    // fieldColor), the color of the field (or of its channel); set by
    // BB3PlusInstrument.updateTraceLooks
    name: string;
    color: string;
    fieldColor: string;
    // the module, the slot and the field name, for the tooltips
    details = "";

    constructor(
        public slot: number,
        public fieldName: string,
        // the color without a field color
        public paletteColor: string
    ) {
        this.name = getTraceFallbackName(slot, fieldName);
        this.color = paletteColor;
        this.fieldColor = paletteColor;
    }

    get key() {
        return `${this.slot}:${this.fieldName}`;
    }

    // the pins drawn of a bit field, none of another field
    get shownPins() {
        return this.pins.filter(pin => !(this.hiddenPins & (1 << pin.bit)));
    }
}

export class BB3PlusInstrument implements LiveScopeModel {
    readonly isLive = true as const;
    readonly maxTraces = MAX_SAMPLE_SUBSCRIPTIONS;

    getSlotName(slot: number) {
        return getSlotName(slot);
    }

    getConnectionStatus() {
        let text = "";
        let error = false;
        if (!this.instrumentConnected) {
            text = "Not connected.";
        } else if (!this.pushAddress) {
            text = "Connect over Ethernet (SCPI port 5025) to use the push port.";
        } else if (this.pushState == "connecting") {
            text = `Connecting to the push port ${this.pushAddress.port}...`;
        } else if (this.pushState == "error") {
            text = `${this.pushError}, trying again...`;
            error = true;
        }
        return { text, error };
    }
    readonly supportsChannelColors = true;
    pushState: PushState = "idle";
    pushError: string | undefined;

    fieldsError: string | undefined;
    logError: string | undefined;
    samplesError: string | undefined;
    setFieldError: string | undefined;
    // SUBScribe:DISPlay failed (e.g. an older BB3+ firmware), the last
    // input command failed
    displayError: string | undefined;
    displayInputError: string | undefined;

    // dropped by BB3+ since the subscriptions started
    droppedLogRecords = 0;
    droppedSamples = 0;

    settings: Settings;

    fields = new ModuleFields();

    logRecords: LogRecord[] = [];
    // the categories of the records received
    logCategories = new Set<string>();
    private nextLogRecordId = 1;
    // the log records and their frame bytes received, never reset
    // (the rates are the differences)
    logRecordsReceived = 0;
    logBytesReceived = 0;

    traces: ScopeTrace[] = [];
    scopeRunning = true;

    // the display of BB3+ while a Display view is shown
    display = new DisplayImage();
    // the end of the time window shown while the scope is stopped
    scopeStopTime = 0;
    // the zoom of the time: the seconds shown, undefined for the whole span;
    // the end of the window while stopped, undefined for the stop time
    // (while running the window ends at the newest sample)
    scopeViewSpan: number | undefined;
    scopeViewEnd: number | undefined;

    // The trigger: the last capture, the scan of the source (its generation
    // and the number to go on from), a trigger found that waits for the
    // samples of its window (its time, performance.now() seconds when found).
    scopeCapture: ScopeCapture | undefined;
    private triggerScanGeneration = -1;
    private triggerScanNumber = 0;
    private triggerWaiting: { time: number; foundAt: number } | undefined;

    // the state of the Studio instrument, set by the autorun
    instrumentConnected = false;
    // the Studio theme, the colors of the BB3+ theme of the same name are
    // drawn
    darkTheme = settingsController.isDarkTheme;
    // the push port while the instrument is connected over Ethernet
    pushAddress: { host: string; port: number } | undefined;

    private listeners = new Map<BB3PlusChange, Set<() => void>>();

    private socket: net.Socket | undefined;
    private parser = new PushFrameParser();
    // the BB3+ time on the time axis of the traces (FRAME_SAMPLES_TIME), of
    // the connection
    private sampleClock = new SampleClock();
    private pending: PendingCommand[] = [];
    private reconnectTimer: any;
    private updateTimer: any;
    private saveTimer: any;
    private fieldsChanged = false;
    private logChanged = false;

    // the subscriptions sent on this connection
    private subscribedLogLevel = 0;
    private subscribedFieldsInterval = 0;
    private subscribedDisplayFps = 0;

    // the Display views shown, the display is subscribed while there is one
    private displayViewers = 0;

    // what the Scope view shows (the models are made when they are shown the
    // first time)
    scopeMode: ScopeMode = "live";
    private historyModel: HistoryModel | undefined;
    private recordingsModel: RecordingsModel | undefined;
    // the recording shown in the mode "recordings", undefined: their list
    openedRecording: RecordingModel | undefined;

    // the files of the storage, for the Files view
    files: BB3PlusFiles;

    private disposers: IReactionDisposer[] = [];
    private terminated = false;

    constructor(public instrument: InstrumentObject) {
        this.settings = this.loadSettings();
        this.files = new BB3PlusFiles(this, () => this.emit("files"));

        for (const traceSettings of this.settings.scopeTraces) {
            this.createTrace(traceSettings);
        }
        this.updateTraceLooks();

        // the push port connection while the instrument is connected over
        // Ethernet
        this.disposers.push(
            autorun(() => {
                this.instrumentConnected = this.instrument.isConnected;
                const address = getPushAddress(this.instrument);
                if (
                    address?.host != this.pushAddress?.host ||
                    address?.port != this.pushAddress?.port
                ) {
                    this.pushAddress = address;
                    if (address) {
                        this.connectPush(address.host, address.port);
                    } else {
                        this.disconnectPush();
                    }
                }
                this.emit("status");
            })
        );

        this.disposers.push(
            autorun(() => {
                const darkTheme = settingsController.isDarkTheme;
                if (darkTheme != this.darkTheme) {
                    this.darkTheme = darkTheme;
                    this.updateTraceLooks();
                    this.forEachHistory(model => model.setDarkTheme(darkTheme));
                    this.emit("scope");
                    // the slot colors
                    this.emit("fields");
                }
            })
        );
    }

    onScopeChange(listener: () => void) {
        return this.on("scope", listener);
    }

    onFieldsChange(listener: () => void) {
        return this.on("fields", listener);
    }

    onStatusChange(listener: () => void) {
        return this.on("status", listener);
    }

    terminate() {
        this.terminated = true;
        for (const disposer of this.disposers) {
            disposer();
        }
        this.disposers = [];
        this.files.terminate();
        this.forEachHistory(model => model.terminate());
        this.recordingsModel?.terminate();
        this.disconnectPush();
        if (this.updateTimer) {
            clearTimeout(this.updateTimer);
            this.updateTimer = undefined;
        }
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = undefined;
            this.saveSettings();
        }
        this.listeners.clear();
    }

    ////////////////////////////////////////////////////////////////////////////
    // changes

    // the listener is called after each change, the returned function
    // removes it
    on(change: BB3PlusChange, listener: () => void) {
        let listeners = this.listeners.get(change);
        if (!listeners) {
            listeners = new Set();
            this.listeners.set(change, listeners);
        }
        listeners.add(listener);
        return () => {
            listeners!.delete(listener);
        };
    }

    private emit(change: BB3PlusChange) {
        const listeners = this.listeners.get(change);
        if (listeners) {
            for (const listener of Array.from(listeners)) {
                try {
                    listener();
                } catch (err) {
                    console.error(err);
                }
            }
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // settings

    private get settingsKey() {
        return `instrument/${this.instrument.id}/bb3plus`;
    }

    private loadSettings(): Settings {
        let saved: any = {};
        try {
            saved = JSON.parse(localStorage.getItem(this.settingsKey) || "{}");
        } catch (err) {}
        return {
            logLevel:
                typeof saved.logLevel == "number"
                    ? saved.logLevel
                    : DEFAULT_LOG_LEVEL,
            logFilter: Object.assign(
                {},
                DEFAULT_LOG_FILTER,
                saved.logFilter ?? {}
            ),
            fieldsInterval:
                FIELDS_INTERVALS.indexOf(saved.fieldsInterval) != -1
                    ? saved.fieldsInterval
                    : DEFAULT_FIELDS_INTERVAL,
            fieldsFilter:
                typeof saved.fieldsFilter == "string" ? saved.fieldsFilter : "",
            scopeRate:
                SCOPE_RATES.indexOf(saved.scopeRate) != -1
                    ? saved.scopeRate
                    : DEFAULT_RATE,
            scopeSpan:
                SCOPE_SPANS.indexOf(saved.scopeSpan) != -1
                    ? saved.scopeSpan
                    : DEFAULT_SPAN,
            scopeTraces: Array.isArray(saved.scopeTraces)
                ? saved.scopeTraces
                      .filter(
                          (trace: any) =>
                              typeof trace?.slot == "number" &&
                              typeof trace?.fieldName == "string"
                      )
                      .map(loadTrace)
                : [],
            scopeAxes: loadAxes(saved.scopeAxes),
            scopeAxisSides: loadAxisSides(saved.scopeAxisSides),
            scopeAlignAxes: saved.scopeAlignAxes !== false,
            scopeUnitLanes: saved.scopeUnitLanes === true,
            scopeReadoutSize: READOUT_SIZES.find(
                size => size.value == saved.scopeReadoutSize
            )
                ? saved.scopeReadoutSize
                : DEFAULT_READOUT_SIZE,
            scopeShowOptions: saved.scopeShowOptions !== false,
            scopeChannelColors: saved.scopeChannelColors === true,
            scopeTriggerMode: SCOPE_TRIGGER_MODES.find(
                mode => mode.value == saved.scopeTriggerMode
            )
                ? saved.scopeTriggerMode
                : "off",
            scopeTriggerSource:
                typeof saved.scopeTriggerSource == "string"
                    ? saved.scopeTriggerSource
                    : "",
            scopeTriggerEdge:
                saved.scopeTriggerEdge == "falling" ? "falling" : "rising",
            scopeTriggerLevel:
                typeof saved.scopeTriggerLevel == "number" &&
                isFinite(saved.scopeTriggerLevel)
                    ? saved.scopeTriggerLevel
                    : 0,
            scopeTriggerBit:
                Number.isInteger(saved.scopeTriggerBit) &&
                saved.scopeTriggerBit >= 0 &&
                saved.scopeTriggerBit < 32
                    ? saved.scopeTriggerBit
                    : 0,
            scopeTriggerPosition:
                saved.scopeTriggerPosition >= 0 &&
                saved.scopeTriggerPosition <= 1
                    ? saved.scopeTriggerPosition
                    : 0.5,
            scopeMarkersX: saved.scopeMarkersX === true,
            scopeMarkersY: saved.scopeMarkersY === true,
            scopeMarkerPositions: loadMarkerPositions(
                saved.scopeMarkerPositions
            ),
            scopeMarkerTrace:
                typeof saved.scopeMarkerTrace == "string"
                    ? saved.scopeMarkerTrace
                    : "",
            scopeMeasureMarkers: saved.scopeMeasureMarkers === true,
            scopeSpectrum: loadSpectrum(saved.scopeSpectrum),
            // (of the signal then)
            scopeSpectrumView: DEFAULT_SPECTRUM_VIEW,
            displayFps:
                DISPLAY_FPS_CHOICES.indexOf(saved.displayFps) != -1
                    ? saved.displayFps
                    : DEFAULT_DISPLAY_FPS,
            displayZoom: DISPLAY_ZOOMS.find(
                zoom => zoom.value == saved.displayZoom
            )
                ? saved.displayZoom
                : "fit",
            displayViewOnly: saved.displayViewOnly === true,
            scopeHistory:
                saved.scopeHistory && typeof saved.scopeHistory == "object"
                    ? saved.scopeHistory
                    : undefined,
            displayDocked: saved.displayDocked === true,
            displayDockWidth:
                saved.displayDockWidth >= DISPLAY_DOCK_MIN_WIDTH &&
                saved.displayDockWidth <= DISPLAY_DOCK_MAX_WIDTH
                    ? saved.displayDockWidth
                    : DISPLAY_DOCK_DEFAULT_WIDTH,
            filesFolder:
                typeof saved.filesFolder == "string" &&
                saved.filesFolder.startsWith("/")
                    ? saved.filesFolder
                    : "/",
            filesSortColumn: ["name", "size", "type", "modified"].includes(
                saved.filesSortColumn
            )
                ? saved.filesSortColumn
                : "name",
            filesSortDescending: saved.filesSortDescending === true,
            filesTreeWidth:
                saved.filesTreeWidth === 0 ||
                (saved.filesTreeWidth >= FILES_TREE_MIN_WIDTH &&
                    saved.filesTreeWidth <= FILES_TREE_MAX_WIDTH)
                    ? saved.filesTreeWidth
                    : FILES_TREE_DEFAULT_WIDTH
        };
    }

    private saveSettings() {
        try {
            localStorage.setItem(
                this.settingsKey,
                JSON.stringify(this.settings)
            );
        } catch (err) {}
    }

    private settingsChanged() {
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
        }
        this.saveTimer = setTimeout(() => {
            this.saveTimer = undefined;
            this.saveSettings();
        }, SAVE_SETTINGS_DELAY);
    }

    get history() {
        if (!this.historyModel) {
            const model = new HistoryModel(this, this.settings.scopeHistory);
            model.onEdit(() => {
                this.settings.scopeHistory = model.getSettings();
                this.settingsChanged();
            });
            this.on("status", () => model.onHostStatusChange());
            this.historyModel = model;
        }
        return this.historyModel;
    }

    get recordings() {
        if (!this.recordingsModel) {
            const model = new RecordingsModel(this);
            this.on("status", () => model.onHostStatusChange());
            this.recordingsModel = model;
        }
        return this.recordingsModel;
    }

    // the history and the opened recording
    private forEachHistory(callback: (model: HistoryModel) => void) {
        for (const model of [this.historyModel, this.openedRecording]) {
            if (model) {
                callback(model);
            }
        }
    }

    setScopeMode(mode: ScopeMode) {
        this.scopeMode = mode;
        this.emit("scope");
    }

    async openRecording(id: number) {
        const { recording, columns } = await this.recordings.load(id);
        const view = await this.recordings.loadView(id);
        this.setOpenedRecording(
            new RecordingModel(
                this,
                this.history.getSettings(),
                recording,
                columns,
                view
            )
        );
        this.setScopeMode("recordings");
    }

    closeRecording() {
        this.setOpenedRecording(undefined);
        this.emit("scope");
    }

    private setOpenedRecording(model: RecordingModel | undefined) {
        this.removeRecordingListener?.();
        this.openedRecording?.terminate();
        this.openedRecording = model;
        this.removeRecordingListener =
            model && this.on("status", () => model.onHostStatusChange());
    }

    private removeRecordingListener: (() => void) | undefined;

    // the time of the recording, with some more on both sides, in the history
    async showRecordingInHistory(id: number) {
        const { recording, columns } = await this.recordings.load(id);
        const { from, to } = recording;
        const margin = (to - from) / 4;
        await this.history.showFields(
            from - margin,
            to + margin,
            columns.map(({ source, name }) => getFieldKey(source, name))
        );
        this.setScopeMode("history");
    }

    getHistoryTime() {
        return this.history.getHistoryTime();
    }

    addBookmark(text: string, time: number) {
        return this.history.addBookmark(text, time);
    }

    // the times of the samples are performance.now(), in seconds
    async continueInHistory(start: number, end: number) {
        const sentTime = performance.now();
        const historyTime = await this.getHistoryTime();
        const offset =
            historyTime - (sentTime + performance.now()) / 2 / 1000;
        await this.history.showLiveWindow(start + offset, end + offset);
        this.setScopeMode("history");
    }

    setLogLevel(level: number) {
        this.settings.logLevel = level;
        this.settingsChanged();
        this.syncSubscriptions();
        this.emit("log");
    }

    setLogFilter(filter: LogFilter) {
        this.settings.logFilter = filter;
        this.settingsChanged();
        this.emit("log");
    }

    setFieldsInterval(interval: number) {
        this.settings.fieldsInterval = interval;
        this.settingsChanged();
        this.syncSubscriptions();
        this.emit("fields");
    }

    setFieldsFilter(filter: string) {
        this.settings.fieldsFilter = filter;
        this.settingsChanged();
        this.emit("fields");
    }

    // the settings of the Files view, it shows the change itself
    setFilesSettings(
        settings: Partial<
            Pick<
                Settings,
                | "filesFolder"
                | "filesSortColumn"
                | "filesSortDescending"
                | "filesTreeWidth"
            >
        >
    ) {
        Object.assign(this.settings, settings);
        this.settingsChanged();
    }

    ////////////////////////////////////////////////////////////////////////////
    // push port connection

    get isPushConnected() {
        return this.pushState == "connected";
    }

    private setPushState(state: PushState, error: string | undefined) {
        this.pushState = state;
        this.pushError = error;
        this.emit("status");
    }

    private connectPush(host: string, port: number) {
        this.disconnectPush();

        const socket = new net.Socket();
        this.socket = socket;

        socket.on("data", (data: Buffer) => {
            if (socket == this.socket) {
                this.onData(data);
            }
        });

        socket.on("error", (err: any) => {
            if (socket == this.socket) {
                // shown when it closes, right after
                this.pushError =
                    err.code == "ECONNREFUSED"
                        ? `Push port ${port} refused the connection`
                        : err.toString();
            }
        });

        socket.on("close", () => {
            if (socket == this.socket) {
                this.onPushClosed();
            }
        });

        this.setPushState("connecting", undefined);

        socket.connect(port, host, () => {
            if (socket == this.socket) {
                socket.setNoDelay(true);
                // the files can be different after a reconnect
                this.files.allChanged();
                this.setPushState("connected", undefined);
                this.syncSubscriptions();
            }
        });
    }

    private onPushClosed() {
        this.socket?.removeAllListeners();
        this.socket?.destroy();
        this.socket = undefined;
        this.resetConnectionState();

        // again while the instrument is connected
        if (!this.reconnectTimer && !this.terminated) {
            this.reconnectTimer = setTimeout(() => {
                this.reconnectTimer = undefined;
                const address = this.pushAddress;
                if (address && !this.socket && !this.terminated) {
                    this.connectPush(address.host, address.port);
                }
            }, RECONNECT_DELAY);
        }

        this.setPushState(
            "error",
            this.pushError || "Push port connection closed"
        );
    }

    private disconnectPush() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = undefined;
        }
        if (this.socket) {
            this.socket.removeAllListeners();
            this.socket.destroy();
            this.socket = undefined;
        }
        this.resetConnectionState();
        if (this.pushState != "idle") {
            this.setPushState("idle", undefined);
        }
    }

    private resetConnectionState() {
        this.parser.clear();
        for (const command of this.pending) {
            command.resolve({
                output: Buffer.concat(command.output),
                errors: command.errors,
                closed: true
            });
        }
        this.pending = [];
        this.forEachHistory(model => model.onDisconnected());
        this.subscribedLogLevel = 0;
        this.subscribedFieldsInterval = 0;
        this.subscribedDisplayFps = 0;
        // the next connection can be to BB3+ started again, another clock
        this.sampleClock.clear();
        for (const trace of this.traces) {
            trace.subscribedPeriod = 0;
            trace.buffer.clearTimes();
        }
    }

    // a SCPI command line over the push port, its output and errors
    async sendCommand(command: string) {
        if (!this.socket || this.pushState != "connected") {
            return { output: "", errors: [-1] };
        }
        const result = await this.sendData(Buffer.from(command + "\n"));
        return {
            output: result.output.toString("utf8"),
            errors: result.errors
        };
    }

    // The input (SCPI command lines, ending with a line feed; a binary block
    // can have line feeds too) over the push port: its output (or each chunk
    // of it to onOutput) and the errors of all its lines. Not connected: the
    // result is closed with the error -1.
    sendData(data: Buffer, onOutput?: (chunk: Buffer) => void) {
        return new Promise<ScpiDataResult>(resolve => {
            if (!this.socket || this.pushState != "connected") {
                resolve({
                    output: Buffer.alloc(0),
                    errors: [-1],
                    closed: true
                });
                return;
            }
            this.pending.push({
                lines: countLineFeeds(data),
                output: [],
                errors: [],
                onOutput,
                resolve
            });
            this.socket.write(data);
        });
    }

    private onData(data: Buffer) {
        this.parser.append(data);
        for (;;) {
            const frame = this.parser.next();
            if (!frame) {
                break;
            }
            this.onFrame(frame.type, frame.payload);
        }
        if (this.logChanged) {
            this.logChanged = false;
            this.emit("log");
        }
    }

    private onFrame(type: number, payload: Buffer) {
        if (type == FRAME_SCPI_OUTPUT) {
            const command = this.pending[0];
            if (command) {
                if (command.onOutput) {
                    command.onOutput(payload);
                } else {
                    command.output.push(payload);
                }
            }
        } else if (type == FRAME_SCPI_DONE) {
            const done = parseScpiDone(payload);
            const command = this.pending[0];
            if (command) {
                if (done) {
                    command.errors.push(...done.errors);
                }
                if (--command.lines <= 0) {
                    this.pending.shift();
                    command.resolve({
                        output: Buffer.concat(command.output),
                        errors: command.errors,
                        closed: false
                    });
                }
            }
        } else if (type == FRAME_LOG) {
            const record = parseLogRecord(
                this.nextLogRecordId++,
                payload.toString("utf8")
            );
            this.logRecords.push(record);
            this.logCategories.add(record.cat);
            this.logRecordsReceived++;
            this.logBytesReceived += FRAME_HEADER_SIZE + payload.length;
            if (this.logRecords.length > MAX_LOG_RECORDS + LOG_TRIM_BATCH) {
                this.logRecords.splice(
                    0,
                    this.logRecords.length - MAX_LOG_RECORDS
                );
            }
            this.logChanged = true;
        } else if (type == FRAME_DROPPED) {
            const dropped = parseDropped(payload);
            this.droppedLogRecords += dropped.logRecords;
            this.droppedSamples += dropped.samples;
            this.emit("status");
        } else if (type == FRAME_FIELD_CATALOG) {
            const slot = this.fields.applyCatalog(payload.toString("utf8"));
            if (slot != -1) {
                this.onCatalog(slot);
                this.forEachHistory(model => model.onHostCatalogChange());
            }
            this.fieldsChanged = true;
            this.scheduleUpdate();
        } else if (type == FRAME_FIELD_VALUES) {
            this.fields.applyValues(payload, performance.now());
            this.fieldsChanged = true;
            this.scheduleUpdate();
        } else if (type == FRAME_SAMPLES_RANGE) {
            this.onSamplesRange(payload);
        } else if (type == FRAME_SAMPLES) {
            this.onSamples(payload);
        } else if (type == FRAME_SAMPLES_TIME) {
            this.onSamplesTime(payload);
        } else if (type == FRAME_HISTORY_DATA) {
            const data = parseHistoryData(payload);
            if (data) {
                this.forEachHistory(model => model.onHistoryData(data));
            }
        } else if (type == FRAME_HISTORY_STATISTICS) {
            const statistics = parseHistoryStatistics(payload);
            if (statistics) {
                this.forEachHistory(model =>
                    model.onHistoryStatistics(statistics)
                );
            }
        } else if (type == FRAME_DISPLAY) {
            this.display.apply(payload);
            this.emit("display");
        }
    }

    private scheduleUpdate() {
        if (this.updateTimer) {
            return;
        }
        this.updateTimer = setTimeout(() => {
            this.updateTimer = undefined;
            if (this.fieldsChanged) {
                this.fieldsChanged = false;
                this.emit("fields");
            }
        }, UPDATE_INTERVAL);
    }

    // the subscriptions of the connection as the settings and the scope
    // want them
    private async syncSubscriptions() {
        if (!this.isPushConnected) {
            return;
        }

        const logLevel = this.settings.logLevel;
        if (this.subscribedLogLevel != logLevel) {
            this.subscribedLogLevel = logLevel;
            const result = await this.sendCommand(`SUBScribe:LOG ${logLevel}`);
            this.logError =
                result.errors.length > 0
                    ? `SUBScribe:LOG failed: ${formatScpiErrors(result.errors)}`
                    : undefined;
            this.emit("status");
        }

        const fieldsInterval = this.settings.fieldsInterval;
        if (this.subscribedFieldsInterval != fieldsInterval) {
            this.subscribedFieldsInterval = fieldsInterval;
            const result = await this.sendCommand(
                `SUBScribe:FIELds ${fieldsInterval}`
            );
            this.fieldsError =
                result.errors.length > 0
                    ? `SUBScribe:FIELds failed: ${formatScpiErrors(
                          result.errors
                      )}`
                    : undefined;
            this.emit("status");
        }

        this.syncSampleSubscriptions();
        this.syncDisplaySubscription();
    }

    // DEBUg:MODule:FIELd, the value as SCPI parameter
    async setModuleField(slot: number, field: FieldInfo, value: string) {
        const result = await this.sendCommand(
            `DEBUg:MODule:FIELd ${slot},"${field.name}",${value}`
        );
        this.setFieldError =
            result.errors.length > 0
                ? `Setting ${field.name} failed: ${formatScpiErrors(
                      result.errors
                  )}`
                : undefined;
        this.emit("status");
    }

    ////////////////////////////////////////////////////////////////////////////
    // display

    // a Display view is shown or hidden
    setDisplayViewer(shown: boolean) {
        this.displayViewers = Math.max(
            this.displayViewers + (shown ? 1 : -1),
            0
        );
        this.syncDisplaySubscription();
    }

    setDisplayFps(fps: number) {
        this.settings.displayFps = fps;
        this.settingsChanged();
        this.syncDisplaySubscription();
        this.emit("display");
    }

    setDisplayZoom(zoom: DisplayZoom) {
        this.settings.displayZoom = zoom;
        this.settingsChanged();
        this.emit("display");
    }

    setDisplayViewOnly(viewOnly: boolean) {
        this.settings.displayViewOnly = viewOnly;
        this.settingsChanged();
        this.emit("display");
    }

    // the settings of the docked display (index.tsx, DockedDisplayView),
    // they show the change themselves
    setDisplayDock(
        settings: Partial<Pick<Settings, "displayDocked" | "displayDockWidth">>
    ) {
        Object.assign(this.settings, settings);
        this.settingsChanged();
    }

    // SUBScribe:DISPlay with the fps of the settings while a Display view is
    // shown, 0 otherwise
    private async syncDisplaySubscription() {
        if (!this.isPushConnected) {
            return;
        }
        const fps = this.displayViewers > 0 ? this.settings.displayFps : 0;
        if (this.subscribedDisplayFps == fps) {
            return;
        }
        this.subscribedDisplayFps = fps;
        const result = await this.sendCommand(`SUBScribe:DISPlay ${fps}`);
        this.displayError =
            result.errors.length > 0
                ? `SUBScribe:DISPlay failed: ${formatScpiErrors(result.errors)}`
                : undefined;
        this.emit("display");
    }

    // The input of the Display view, as the front panel of BB3+: x, y in
    // display pixels; positive steps turn clockwise; the user switch n is
    // 1 - 4. Not sent without the push port.
    displayTouch(x: number, y: number, pressed: boolean) {
        this.sendDisplayInput(`DISPlay:TOUCh ${x},${y},${pressed ? 1 : 0}`);
    }

    displayEncoder(steps: number) {
        this.sendDisplayInput(`DISPlay:ENCoder ${steps}`);
    }

    displayEncoderSwitch(pressed: boolean) {
        this.sendDisplayInput(`DISPlay:ENCoder:SWITch ${pressed ? 1 : 0}`);
    }

    displayUserSwitch(n: number, pressed: boolean) {
        this.sendDisplayInput(`DISPlay:SWITch ${n},${pressed ? 1 : 0}`);
    }

    private async sendDisplayInput(command: string) {
        if (!this.isPushConnected) {
            return;
        }
        const result = await this.sendCommand(command);
        const error =
            result.errors.length > 0
                ? `${command} failed: ${formatScpiErrors(result.errors)}`
                : undefined;
        if (error != this.displayInputError) {
            this.displayInputError = error;
            this.emit("display");
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // log

    clearLog() {
        this.logRecords = [];
        this.logCategories = new Set();
        this.droppedLogRecords = 0;
        this.emit("log");
        this.emit("status");
    }

    ////////////////////////////////////////////////////////////////////////////
    // scope

    setScopeRate(rate: number) {
        this.settings.scopeRate = rate;
        this.settingsChanged();
        this.syncSampleSubscriptions();
        this.emit("scope");
    }

    get scopeSpan() {
        return this.settings.scopeSpan;
    }

    setScopeSpan(span: number) {
        this.settings.scopeSpan = span;
        this.settingsChanged();
        this.scopeViewSpan = undefined;
        this.scopeViewEnd = undefined;
        // while stopped the samples (and the capture) stay, the buffers are
        // made again by Run
        if (this.scopeRunning) {
            for (const trace of this.traces) {
                trace.buffer.setSpan(this.getBufferSpan());
            }
            this.resetTrigger();
        }
        this.emit("scope");
    }

    setScopeRunning(running: boolean) {
        if (!running) {
            this.scopeStopTime = this.getNewestSampleTime();
        } else {
            for (const trace of this.traces) {
                trace.buffer.setSpan(this.getBufferSpan());
            }
            // Run arms the trigger again
            this.resetTrigger();
        }
        // the time zoom stays, the window ends at the stop time or at the
        // newest sample (the whole span moved back is the whole span again)
        this.scopeViewEnd = undefined;
        if (
            this.scopeViewSpan != undefined &&
            this.scopeViewSpan >= this.settings.scopeSpan * 0.999
        ) {
            this.scopeViewSpan = undefined;
        }
        this.scopeRunning = running;
        this.syncSampleSubscriptions();
        this.emit("scope");
    }

    // the time window shown: undefined span for the whole span, end only
    // while stopped
    setScopeView(span: number | undefined, end: number | undefined) {
        this.scopeViewSpan = span;
        this.scopeViewEnd = this.scopeRunning ? undefined : end;
        this.emit("scope");
    }

    getScopeAxis(key: string): ScopeAxisSettings {
        return this.settings.scopeAxes[key] ?? DEFAULT_AXIS_SETTINGS;
    }

    setScopeAxis(key: string, changes: Partial<ScopeAxisSettings>) {
        this.settings.scopeAxes = {
            ...this.settings.scopeAxes,
            [key]: { ...this.getScopeAxis(key), ...changes }
        };
        this.settingsChanged();
        this.emit("scope");
    }

    // the axes back to the default scale (the values typed in stay), all of
    // them if keys is undefined
    resetScopeAxes(keys?: string[]) {
        const axes = { ...this.settings.scopeAxes };
        for (const key of keys ?? Object.keys(axes)) {
            if (axes[key]) {
                axes[key] = { ...axes[key], mode: DEFAULT_AXIS_SETTINGS.mode };
            }
        }
        this.setScopeAxes(axes);
    }

    // all the axis settings, e.g. as they were before a drag
    setScopeAxes(axes: { [key: string]: ScopeAxisSettings }) {
        this.settings.scopeAxes = axes;
        this.settingsChanged();
        this.emit("scope");
    }

    // the side of the axis: chosen by the user, else by its index in the
    // analog axes drawn (alternating, the first one on the left)
    getScopeAxisSide(key: string, index: number): ScopeAxisSide {
        return (
            this.settings.scopeAxisSides[key] ??
            (index % 2 == 0 ? "left" : "right")
        );
    }

    setScopeAxisSide(key: string, side: ScopeAxisSide) {
        this.settings.scopeAxisSides = {
            ...this.settings.scopeAxisSides,
            [key]: side
        };
        this.settingsChanged();
        this.emit("scope");
    }

    setScopeAlignAxes(align: boolean) {
        this.settings.scopeAlignAxes = align;
        this.settingsChanged();
        this.emit("scope");
    }

    setScopeUnitLanes(unitLanes: boolean) {
        this.settings.scopeUnitLanes = unitLanes;
        this.settingsChanged();
        this.emit("scope");
    }

    setScopeReadoutSize(size: number) {
        this.settings.scopeReadoutSize = size;
        this.settingsChanged();
        this.emit("scope");
    }

    setScopeShowOptions(show: boolean) {
        this.settings.scopeShowOptions = show;
        this.settingsChanged();
        this.emit("scope");
    }

    setScopeChannelColors(channelColors: boolean) {
        this.settings.scopeChannelColors = channelColors;
        this.settingsChanged();
        this.updateTraceLooks();
        this.emit("scope");
    }

    ////////////////////////////////////////////////////////////////////////////
    // markers

    get scopeMarkerTraceKey() {
        return this.settings.scopeMarkerTrace;
    }

    // the trace of the Y markers (and of the slope between the X markers):
    // of the settings, else the first analog trace
    get scopeMarkerTrace(): ScopeTrace | undefined {
        const traces = this.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
        return (
            traces.find(trace => trace.key == this.settings.scopeMarkerTrace) ??
            traces[0]
        );
    }

    // the X or the Y markers shown or not, with new positions
    setScopeMarkersShown(
        kind: ScopeMarkerKind,
        shown: boolean,
        positions: Partial<ScopeMarkerPositions> = {}
    ) {
        if (kind == "x") {
            this.settings.scopeMarkersX = shown;
        } else {
            this.settings.scopeMarkersY = shown;
        }
        this.setScopeMarkerPositions(positions);
    }

    setScopeMarkerPositions(positions: Partial<ScopeMarkerPositions>) {
        this.settings.scopeMarkerPositions = {
            ...this.settings.scopeMarkerPositions,
            ...positions
        };
        this.settingsChanged();
        this.emit("scope");
    }

    // the Y markers keep their values (in the unit of the new trace)
    setScopeMarkerTrace(key: string) {
        this.settings.scopeMarkerTrace = key;
        this.settingsChanged();
        this.emit("scope");
    }

    setScopeMeasureMarkers(measureMarkers: boolean) {
        this.settings.scopeMeasureMarkers = measureMarkers;
        this.settingsChanged();
        this.emit("scope");
    }

    ////////////////////////////////////////////////////////////////////////////
    // spectrum

    setScopeSpectrumView(changes: Partial<ScopeSpectrumView>) {
        this.settings.scopeSpectrumView = {
            ...this.settings.scopeSpectrumView,
            ...changes
        };
        this.emit("scope");
    }

    // the trace of the spectrum: of the settings, else the first analog
    // trace
    get scopeSpectrumSource(): ScopeTrace | undefined {
        const traces = this.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
        return (
            traces.find(
                trace => trace.key == this.settings.scopeSpectrum.source
            ) ?? traces[0]
        );
    }

    setScopeSpectrum(changes: Partial<ScopeSpectrumSettings>) {
        this.settings.scopeSpectrum = {
            ...this.settings.scopeSpectrum,
            ...changes
        };
        this.settingsChanged();
        this.emit("scope");
    }

    // while it is dragged: the view sets the heights itself
    setScopeSpectrumHeight(height: number) {
        this.settings.scopeSpectrum = {
            ...this.settings.scopeSpectrum,
            height: Math.min(
                Math.max(height, SPECTRUM_MIN_HEIGHT),
                SPECTRUM_MAX_HEIGHT
            )
        };
        this.settingsChanged();
    }

    // the samples kept: a bit more than the span, they arrive late; with the
    // trigger also the time to find it and to wait for the end of its window
    private getBufferSpan() {
        return this.settings.scopeTriggerMode == "off"
            ? this.settings.scopeSpan * 1.2 + 0.5
            : this.settings.scopeSpan * 2 + 1;
    }

    ////////////////////////////////////////////////////////////////////////////
    // trigger

    // the trace of the trigger: of the settings, else the first one
    get scopeTriggerSource(): ScopeTrace | undefined {
        return (
            this.traces.find(
                trace => trace.key == this.settings.scopeTriggerSource
            ) ?? this.traces[0]
        );
    }

    setScopeTriggerMode(mode: ScopeTriggerMode) {
        const wasOff = this.settings.scopeTriggerMode == "off";
        const isOff = mode == "off";
        if (wasOff && !isOff) {
            // a level the source doesn't reach now goes to its middle (before
            // the buffers are made again)
            const range = this.getSourceRange();
            const level = this.settings.scopeTriggerLevel;
            if (range && !(level > range.min && level < range.max)) {
                this.settings.scopeTriggerLevel = (range.min + range.max) / 2;
            }
        }
        this.settings.scopeTriggerMode = mode;
        this.settingsChanged();
        if (!isOff && !this.scopeRunning) {
            // a trigger mode runs the scope (Run makes the buffers again)
            this.setScopeRunning(true);
        } else if (wasOff != isOff && this.scopeRunning) {
            // the buffers keep more samples with the trigger
            for (const trace of this.traces) {
                trace.buffer.setSpan(this.getBufferSpan());
            }
        }
        this.resetTrigger();
        this.emit("scope");
    }

    setScopeTriggerSource(key: string) {
        this.settings.scopeTriggerSource = key;
        this.settingsChanged();
        this.setLevelToMiddle();
        this.triggerSettingChanged();
        this.emit("scope");
    }

    setScopeTriggerEdge(edge: ScopeTriggerEdge) {
        this.settings.scopeTriggerEdge = edge;
        this.settingsChanged();
        this.triggerSettingChanged();
        this.emit("scope");
    }

    setScopeTriggerLevel(level: number) {
        this.settings.scopeTriggerLevel = level;
        this.settingsChanged();
        this.triggerSettingChanged();
        this.emit("scope");
    }

    setScopeTriggerBit(bit: number) {
        this.settings.scopeTriggerBit = bit;
        this.settingsChanged();
        this.triggerSettingChanged();
        this.emit("scope");
    }

    // The source, the edge, the level or the pin changed: while running the
    // trigger starts again, while stopped the capture shown stays (the scan
    // doesn't run, Run arms the trigger again with the new settings).
    private triggerSettingChanged() {
        if (this.scopeRunning) {
            this.resetTrigger();
        }
    }

    // The next capture has it, the capture shown moves its window around its
    // trigger (it has the samples of a whole span before the trigger, after
    // it only those of its window).
    setScopeTriggerPosition(position: number) {
        position = Math.min(Math.max(position, 0), 1);
        this.settings.scopeTriggerPosition = position;
        this.settingsChanged();
        const capture = this.scopeCapture;
        if (capture) {
            const full = capture.pre + capture.post;
            capture.pre = full * position;
            capture.post = full - capture.pre;
        }
        this.emit("scope");
    }

    // the range of the samples of the source in the span up to the newest
    // sample, undefined for a bit field or without samples
    private getSourceRange() {
        const source = this.scopeTriggerSource;
        if (!source || source.bits) {
            return undefined;
        }
        const end = source.buffer.getNewestTime();
        return source.buffer.getRange(end - this.settings.scopeSpan, end);
    }

    private setLevelToMiddle() {
        const range = this.getSourceRange();
        if (range) {
            this.settings.scopeTriggerLevel = (range.min + range.max) / 2;
            this.settingsChanged();
        }
    }

    // no capture, the scan starts again
    private resetTrigger() {
        this.scopeCapture = undefined;
        this.triggerScanGeneration = -1;
        this.triggerScanNumber = 0;
        this.triggerWaiting = undefined;
    }

    // the capture shown instead of the samples as they come, undefined if
    // none (Auto: none after the timeout while running)
    get scopeShownCapture(): ScopeCapture | undefined {
        const capture = this.scopeCapture;
        const mode = this.settings.scopeTriggerMode;
        if (!capture || mode == "off") {
            return undefined;
        }
        if (mode == "auto" && this.scopeRunning) {
            const timeout = Math.max(AUTO_TIMEOUT, this.settings.scopeSpan * 2);
            if (performance.now() / 1000 - capture.capturedAt >= timeout) {
                return undefined;
            }
        }
        return capture;
    }

    get scopeTriggerStatus() {
        const mode = this.settings.scopeTriggerMode;
        if (mode == "off") {
            return "";
        }
        if (!this.scopeTriggerSource) {
            return "no source";
        }
        if (!this.scopeRunning) {
            return this.scopeCapture ? "stopped" : "stopped, not triggered";
        }
        if (
            this.triggerWaiting ||
            (this.scopeCapture &&
                performance.now() / 1000 - this.scopeCapture.capturedAt <
                    TRIGGERED_STATUS_TIME)
        ) {
            return "triggered";
        }
        if (mode == "auto" && !this.scopeShownCapture) {
            return "auto";
        }
        return "armed";
    }

    // Finds the trigger in the new samples of the source and captures its
    // window when all the traces have it (or after CAPTURE_TIMEOUT), then
    // goes on after the window. Single stops the scope at the capture.
    private updateTrigger() {
        const mode = this.settings.scopeTriggerMode;
        const source = this.scopeTriggerSource;
        if (!this.scopeRunning || mode == "off" || !source) {
            return;
        }
        const buffer = source.buffer;
        if (buffer.streamGeneration != this.triggerScanGeneration) {
            // the stream started again
            this.triggerScanGeneration = buffer.streamGeneration;
            this.triggerScanNumber = 0;
            this.triggerWaiting = undefined;
        }

        const now = performance.now() / 1000;
        const span = this.settings.scopeSpan;
        const pre = span * this.settings.scopeTriggerPosition;
        const post = span - pre;

        if (!this.triggerWaiting) {
            const found = buffer.findCrossing(
                this.triggerScanNumber,
                this.settings.scopeTriggerEdge == "rising",
                source.bits ? 0.5 : this.settings.scopeTriggerLevel,
                source.bits ? this.settings.scopeTriggerBit : -1
            );
            this.triggerScanNumber = found.next;
            if (found.time != undefined) {
                this.triggerWaiting = { time: found.time, foundAt: now };
            }
        }

        const waiting = this.triggerWaiting;
        if (!waiting) {
            return;
        }
        const ready = this.traces.every(
            trace =>
                trace.buffer.size == 0 ||
                trace.buffer.getNewestTime() >= waiting.time + post
        );
        if (!ready && now - waiting.foundAt < post + CAPTURE_TIMEOUT) {
            return;
        }

        // a whole span before the trigger: the pre-trigger can grow later
        // (setScopeTriggerPosition)
        const buffers = new Map<ScopeTrace, SampleBuffer>();
        for (const trace of this.traces) {
            buffers.set(
                trace,
                trace.buffer.copyWindow(waiting.time - span, waiting.time + post)
            );
        }
        this.scopeCapture = {
            time: waiting.time,
            pre,
            post,
            capturedAt: now,
            buffers
        };
        this.triggerWaiting = undefined;
        // the next trigger after this window
        this.triggerScanNumber = Math.max(
            this.triggerScanNumber,
            buffer.getFirstNumberAt(waiting.time + post)
        );
        if (mode == "single") {
            this.setScopeRunning(false);
        } else {
            this.emit("scope");
        }
    }

    // the time of the newest sample of all the traces, 0 if none
    getNewestSampleTime() {
        let newest = 0;
        for (const trace of this.traces) {
            newest = Math.max(newest, trace.buffer.getNewestTime());
        }
        return newest;
    }

    // the sampled fields that can be added to the scope
    get sampledFields() {
        const result: {
            slot: number;
            slotFields: SlotFields;
            field: FieldInfo;
        }[] = [];
        this.fields.slots.forEach((slotFields, i) => {
            if (slotFields && slotFields.state == "ok") {
                for (const field of slotFields.fields) {
                    if (isFieldSampled(field)) {
                        result.push({ slot: i, slotFields, field });
                    }
                }
            }
        });
        return result;
    }

    private createTrace(traceSettings: TraceSettings) {
        const used = new Set(this.traces.map(trace => trace.paletteColor));
        const color =
            TRACE_COLORS.find(color => !used.has(color)) ??
            TRACE_COLORS[this.traces.length % TRACE_COLORS.length];
        const trace = new ScopeTrace(
            traceSettings.slot,
            traceSettings.fieldName,
            color
        );
        trace.hidden = traceSettings.hidden ?? false;
        trace.customColor = traceSettings.color;
        trace.measurements = traceSettings.measurements ?? [];
        trace.hiddenPins = traceSettings.hiddenPins ?? 0;
        trace.buffer.clock = this.sampleClock;
        trace.buffer.setSpan(this.getBufferSpan());
        this.resolveTraceField(trace);
        this.traces.push(trace);
        return trace;
    }

    addTrace(slot: number, fieldName: string) {
        if (
            this.traces.find(
                trace => trace.slot == slot && trace.fieldName == fieldName
            ) ||
            this.traces.length >= MAX_SAMPLE_SUBSCRIPTIONS
        ) {
            return;
        }
        this.createTrace({ slot, fieldName });
        this.updateTraceLooks();
        this.saveTraces();
        this.syncSampleSubscriptions();
        this.emit("scope");
    }

    // (the first one is used where none is chosen, that stays the same)
    moveTrace(trace: ScopeTrace, index: number) {
        const { traces } = this;
        const from = traces.indexOf(trace);
        if (from == -1 || index < 0 || index >= traces.length) {
            return;
        }
        const { scopeTriggerSource, scopeMarkerTrace, scopeSpectrumSource } =
            this;
        traces.splice(index, 0, ...traces.splice(from, 1));
        if (scopeTriggerSource != this.scopeTriggerSource) {
            this.settings.scopeTriggerSource = scopeTriggerSource!.key;
        }
        if (scopeMarkerTrace != this.scopeMarkerTrace) {
            this.settings.scopeMarkerTrace = scopeMarkerTrace!.key;
        }
        if (scopeSpectrumSource != this.scopeSpectrumSource) {
            this.settings.scopeSpectrum = {
                ...this.settings.scopeSpectrum,
                source: scopeSpectrumSource!.key
            };
        }
        this.updateTraceLooks();
        this.saveTraces();
        this.emit("scope");
    }

    // not drawn (the samples still come, it is shown again at once)
    setTraceHidden(trace: ScopeTrace, hidden: boolean) {
        trace.hidden = hidden;
        this.saveTraces();
        this.emit("scope");
    }

    // undefined: the color of the field
    setTraceColor(trace: ScopeTrace, color: string | undefined) {
        trace.customColor = color;
        this.updateTraceLooks();
        this.saveTraces();
        this.emit("scope");
    }

    setTraceMeasurements(trace: ScopeTrace, measurements: MeasurementKind[]) {
        trace.measurements = measurements;
        this.saveTraces();
        this.emit("scope");
    }

    // a pin of a bit field drawn or not
    setTracePinHidden(trace: ScopeTrace, bit: number, hidden: boolean) {
        trace.hiddenPins = hidden
            ? trace.hiddenPins | (1 << bit)
            : trace.hiddenPins & ~(1 << bit);
        this.saveTraces();
        this.emit("scope");
    }

    // all the pins of a bit field drawn
    showAllTracePins(trace: ScopeTrace) {
        trace.hiddenPins = 0;
        this.saveTraces();
        this.emit("scope");
    }

    removeTrace(trace: ScopeTrace) {
        const index = this.traces.indexOf(trace);
        if (index == -1) {
            return;
        }
        const wasSource = trace == this.scopeTriggerSource;
        this.traces.splice(index, 1);
        if (wasSource) {
            // another trace is the source now
            this.resetTrigger();
        }
        if (trace.subscribedPeriod > 0 && this.isPushConnected) {
            this.sendCommand(
                `SUBScribe:SAMPles ${trace.slot},"${trace.fieldName}",0`
            );
        }
        // the names of the others can be shorter now
        this.updateTraceLooks();
        this.saveTraces();
        this.emit("scope");
    }

    private saveTraces() {
        this.settings.scopeTraces = this.traces.map(trace => ({
            slot: trace.slot,
            fieldName: trace.fieldName,
            hidden: trace.hidden || undefined,
            color: trace.customColor,
            measurements:
                trace.measurements.length > 0 ? trace.measurements : undefined,
            hiddenPins: trace.hiddenPins || undefined
        }));
        this.settingsChanged();
    }

    private findTraceField(trace: ScopeTrace) {
        const slotFields = this.fields.slots[trace.slot];
        return slotFields && slotFields.state == "ok"
            ? slotFields.fields.find(field => field.name == trace.fieldName)
            : undefined;
    }

    // the catalog of the slot of the trace and its field, undefined if the
    // module in the slot doesn't have the field (now)
    // the times of the samples are of performance.now()
    getUtcTime(time: number) {
        return (Date.now() - performance.now()) / 1000 + time;
    }

    getTraceCatalog(trace: ScopeTrace) {
        const slotFields = this.fields.slots[trace.slot];
        const field = this.findTraceField(trace);
        return slotFields && field ? { slotFields, field } : undefined;
    }

    private resolveTraceField(trace: ScopeTrace) {
        const field = this.findTraceField(trace);
        trace.fieldIndex = field ? field.index : -1;
        if (field) {
            trace.unit = field.unit;
            trace.bits = !isFieldFloat(field);
            trace.buffer.setBitField(trace.bits);
        }
    }

    // The names and the colors of the traces and the names of the pins of
    // the bit fields, from the catalogs (BB3+ sends the catalog of a slot
    // again when the user changes a label or a color), the option of the
    // channel colors and the Studio theme. A name depends on the names of
    // the other traces and pins.
    private updateTraceLooks() {
        const themeName = this.darkTheme ? DARK_THEME : LIGHT_THEME;
        const named: (ScopeTrace | ScopePin)[] = [];
        const parts: NameParts[] = [];
        for (const trace of this.traces) {
            const slotFields = this.fields.slots[trace.slot];
            const field = this.findTraceField(trace);
            if (!slotFields || !field) {
                trace.name = getTraceFallbackName(trace.slot, trace.fieldName);
                trace.fieldColor = trace.paletteColor;
                trace.color = trace.customColor ?? trace.fieldColor;
                trace.details = "";
                trace.pins = [];
                continue;
            }
            const traceParts = getFieldNameParts(slotFields, field);
            named.push(trace);
            parts.push(traceParts);
            trace.pins = trace.bits
                ? Array.from({ length: field.bits || 8 }, (_, bit) => {
                      const label =
                          field.pinLabels[bit] ||
                          `${traceParts.label}${bit + 1}`;
                      return { bit, label, name: label };
                  })
                : [];
            for (const pin of trace.pins) {
                named.push(pin);
                parts.push({ ...traceParts, label: pin.label });
            }
            trace.fieldColor =
                getThemeColor(
                    this.settings.scopeChannelColors
                        ? field.channelColor
                        : field.color,
                    themeName
                ) ?? trace.paletteColor;
            trace.color = trace.customColor ?? trace.fieldColor;
            trace.details =
                trace.slot == BB3_SLOT
                    ? `${slotFields.moduleName}, ${field.name}`
                    : `${slotFields.moduleName}, slot ${trace.slot}, ` +
                      field.name;
        }
        const names = getUniqueNames(parts);
        named.forEach((item, i) => (item.name = names[i]));
    }

    // a new catalog of a slot: its sample subscriptions ended
    private onCatalog(slot: number) {
        let changed = false;
        for (const trace of this.traces) {
            if (trace.slot == slot) {
                trace.subscribedPeriod = 0;
                trace.buffer.clear();
                // it comes again with the samples
                trace.fullRange = undefined;
                this.resolveTraceField(trace);
                changed = true;
            }
        }
        if (changed) {
            this.updateTraceLooks();
        }
        this.syncSampleSubscriptions();
        if (changed) {
            this.emit("scope");
        }
    }

    private syncSampleSubscriptions() {
        if (!this.isPushConnected) {
            return;
        }
        const period = 1 / this.settings.scopeRate;
        for (const trace of this.traces) {
            const wanted =
                this.scopeRunning && trace.fieldIndex >= 0 ? period : 0;
            if (trace.subscribedPeriod != wanted) {
                trace.subscribedPeriod = wanted;
                this.sendCommand(
                    `SUBScribe:SAMPles ${trace.slot},"${trace.fieldName}",${wanted}`
                ).then(result => {
                    this.samplesError =
                        result.errors.length > 0
                            ? `SUBScribe:SAMPles ${
                                  trace.name
                              } failed: ${formatScpiErrors(result.errors)}`
                            : undefined;
                    this.emit("status");
                });
            }
        }
    }

    // the full range of a sampled field, before its samples
    private onSamplesRange(payload: Buffer) {
        const range = parseSamplesRange(payload);
        if (!range) {
            return;
        }
        let changed = false;
        for (const trace of this.traces) {
            if (
                trace.slot == range.slot &&
                trace.fieldIndex == range.fieldIndex &&
                (trace.fullRange?.min != range.min ||
                    trace.fullRange?.max != range.max)
            ) {
                trace.fullRange = { min: range.min, max: range.max };
                changed = true;
            }
        }
        if (changed) {
            this.emit("scope");
        }
    }

    private onSamples(payload: Buffer) {
        const frame = parseSamples(payload);
        if (!frame || !this.scopeRunning) {
            return;
        }
        const arrivalTime = performance.now() / 1000;
        for (const trace of this.traces) {
            if (
                trace.slot == frame.slot &&
                trace.fieldIndex == frame.fieldIndex
            ) {
                trace.buffer.add(
                    frame.generation,
                    frame.seq,
                    frame.period,
                    frame.values,
                    arrivalTime
                );
            }
        }
        this.updateTrigger();
    }

    // where the samples of a trace were at a sync pulse, the samples of all
    // the traces are placed by these times
    private onSamplesTime(payload: Buffer) {
        const time = parseSamplesTime(payload);
        if (!time || !this.scopeRunning) {
            return;
        }
        for (const trace of this.traces) {
            if (
                trace.slot == time.slot &&
                trace.fieldIndex == time.fieldIndex
            ) {
                trace.buffer.addTime(time.generation, time.sample, time.time);
            }
        }
    }
}

function loadTrace(saved: any): TraceSettings {
    return {
        slot: saved.slot,
        fieldName: saved.fieldName,
        hidden: saved.hidden === true || undefined,
        color:
            typeof saved.color == "string" &&
            /^#[0-9a-f]{6}$/i.test(saved.color)
                ? saved.color
                : undefined,
        measurements: Array.isArray(saved.measurements)
            ? saved.measurements.filter(isMeasurementKind)
            : undefined,
        hiddenPins:
            Number.isInteger(saved.hiddenPins) && saved.hiddenPins > 0
                ? saved.hiddenPins
                : undefined
    };
}

function loadSpectrum(saved: any): ScopeSpectrumSettings {
    const defaults = DEFAULT_SPECTRUM_SETTINGS;
    if (!saved || typeof saved != "object") {
        return { ...defaults };
    }
    const oneOf = <T>(value: any, values: T[], defaultValue: T): T =>
        values.includes(value) ? value : defaultValue;
    return {
        shown: saved.shown === true,
        source: typeof saved.source == "string" ? saved.source : "",
        view: oneOf(saved.view, ["spectrum", "harmonics"], defaults.view),
        window: oneOf(
            saved.window,
            SPECTRUM_WINDOWS.map(window => window.value),
            defaults.window
        ),
        method: oneOf(
            saved.method,
            HARMONICS_METHODS.map(method => method.value),
            defaults.method
        ),
        iecValue: oneOf(
            saved.iecValue,
            IEC_VALUES.map(value => value.value),
            defaults.iecValue
        ),
        iecSmoothing: saved.iecSmoothing === true,
        harmonics: oneOf(
            saved.harmonics,
            SPECTRUM_HARMONIC_COUNTS,
            defaults.harmonics
        ),
        fundamental:
            typeof saved.fundamental == "number" &&
            isFinite(saved.fundamental) &&
            saved.fundamental > 0
                ? saved.fundamental
                : 0,
        scale: oneOf(saved.scale, ["db", "linear"], defaults.scale),
        axis: oneOf(saved.axis, ["log", "linear"], defaults.axis),
        range: oneOf(saved.range, ["all", "harmonics"], defaults.range),
        average: oneOf(
            saved.average,
            SPECTRUM_AVERAGES.map(average => average.value),
            defaults.average
        ),
        thdOf: oneOf(saved.thdOf, ["fundamental", "total"], defaults.thdOf),
        limitClass: oneOf(
            saved.limitClass,
            LIMIT_CLASSES.map(limitClass => limitClass.value),
            defaults.limitClass
        ),
        limitVoltage:
            typeof saved.limitVoltage == "string" ? saved.limitVoltage : "",
        limitPower:
            typeof saved.limitPower == "number" && saved.limitPower > 0
                ? saved.limitPower
                : 0,
        limitPowerFactor:
            typeof saved.limitPowerFactor == "number" &&
            saved.limitPowerFactor > 0 &&
            saved.limitPowerFactor <= 1
                ? saved.limitPowerFactor
                : 0,
        height:
            typeof saved.height == "number" &&
            saved.height >= SPECTRUM_MIN_HEIGHT &&
            saved.height <= SPECTRUM_MAX_HEIGHT
                ? saved.height
                : defaults.height
    };
}

function loadMarkerPositions(saved: any) {
    const positions = { ...DEFAULT_MARKER_POSITIONS };
    if (saved && typeof saved == "object") {
        for (const id of SCOPE_MARKER_IDS) {
            if (typeof saved[id] == "number" && isFinite(saved[id])) {
                positions[id] = saved[id];
            }
        }
    }
    return positions;
}

function loadAxisSides(saved: any) {
    const sides: { [key: string]: ScopeAxisSide } = {};
    if (saved && typeof saved == "object") {
        for (const key of Object.keys(saved)) {
            if (saved[key] == "left" || saved[key] == "right") {
                sides[key] = saved[key];
            }
        }
    }
    return sides;
}

function loadAxes(saved: any) {
    const axes: { [key: string]: ScopeAxisSettings } = {};
    if (saved && typeof saved == "object") {
        for (const key of Object.keys(saved)) {
            const axis = saved[key];
            if (
                (axis?.mode == "full" ||
                    axis?.mode == "auto" ||
                    axis?.mode == "grow" ||
                    axis?.mode == "fixed") &&
                isFinite(axis.min) &&
                isFinite(axis.max) &&
                axis.min < axis.max
            ) {
                const entered =
                    isFinite(axis.enteredMin) &&
                    isFinite(axis.enteredMax) &&
                    axis.enteredMin < axis.enteredMax;
                axes[key] = {
                    mode: axis.mode,
                    min: axis.min,
                    max: axis.max,
                    enteredMin: entered ? axis.enteredMin : undefined,
                    enteredMax: entered ? axis.enteredMax : undefined,
                    includeZero: axis.includeZero === true
                };
            }
        }
    }
    return axes;
}

// the push port of the instrument while it is connected over Ethernet: the
// port after its SCPI port (5025 -> 5026)
function getPushAddress(instrument: InstrumentObject) {
    if (!instrument.isConnected) {
        return undefined;
    }
    const connection = instrument.lastConnection;
    if (!connection || connection.type != "ethernet") {
        return undefined;
    }
    const { address, port } = connection.ethernetParameters;
    return { host: address, port: port + 1 };
}
