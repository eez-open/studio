// The field history of BB3+ in the Scope view (HistoryScopeModel): the
// recorded fields as traces, over the push port. Only the time shown (and
// some more on both sides) is loaded, at the points that fit in the plot. A
// longer or another time is loaded when it is drawn, the values before stay
// until it comes. The measurements and the values at the cursors are read by
// BB3+ (HistoryReader).

import type { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import { isMeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import type {
    HistoryDlog,
    HistoryScopeModel,
    ProtectedRange,
    ScopeAxisSettings,
    ScopeAxisSide,
    ScopeBookmark,
    ScopeEvent,
    ScopeFullTimeWindow,
    ScopePin,
    ScopeSpectrumSettings,
    ScopeTraceColumn,
    ScopeTraceModel
} from "instrument/window/waveform/ui/scope-model";
import { isMeasuringMarkers } from "instrument/window/waveform/ui/scope-model";
import {
    StoredScopeModel,
    getPaletteColor,
    type StoredTrace
} from "instrument/window/waveform/ui/stored-scope-model";
import {
    HistoryBuffer,
    cutSegments,
    type HistorySegment
} from "instrument/window/waveform/ui/history-buffer";
import {
    getCustomColor,
    getThemeColor,
    getUniqueNames,
    getListName,
    DARK_THEME,
    LIGHT_THEME,
    type NameParts
} from "instrument/window/waveform/ui/labels";
import {
    getUnitByName,
    formatNumber
} from "instrument/window/waveform/ui/format";
import {
    MAX_HISTORY_EVENTS,
    MAX_HISTORY_POINTS,
    formatHistoryTime,
    parseHistoryCatalog,
    parseHistoryEvents,
    parseProtectedRanges,
    type HistoryData,
    type HistoryEvent,
    type HistoryField,
    type HistoryStatistics
} from "instrument/bb3plus/history-data";
import { HistoryReader } from "instrument/bb3plus/history-reader";
import { quoteParameter } from "instrument/bb3plus/files-model";
import { getSlotName, formatScpiErrors } from "instrument/bb3plus/push-protocol";
import type { ModuleFields } from "instrument/bb3plus/fields-model";
import type {
    HistoryExportRequest,
    HistoryExportResult
} from "instrument/bb3plus/files";

const MAX_TRACES = 32;

// the time shown when nothing is saved (seconds)
const DEFAULT_RANGE = 600;

// what is new in BB3+ is asked for this often (ms), while the window follows
// the newest values and while it doesn't
const FOLLOW_INTERVAL = 2000;
const IDLE_INTERVAL = 10000;
// a request that failed is not made again before this long (ms)
const RETRY_DELAY = 5000;

// The points loaded per pixel of the window (two samples per pixel are still
// a line), and how much coarser than that the loaded ones can be before they
// are loaded again.
const POINTS_PER_PIXEL = 2;
const MAX_COARSER = 1.6;
// The time loaded on each side of the window, parts of the window; with less
// than the second one left on a side it is loaded again.
const MARGIN = 1;
const MIN_MARGIN = 0.3;
// the same when all the samples are wanted (the spectrum)
const SAMPLES_MARGIN = 0.25;
const SAMPLES_MIN_MARGIN = 0;
// the newest values are added to the loaded ones this many times, then all
// are loaded again
const MAX_ADDED = 100;

// the pages of events loaded for a window, and searched for the next event
const MAX_EVENT_PAGES = 5;
const MAX_SEARCH_PAGES = 50;
// the field history can be behind its events by this long (seconds)
const EVENTS_AHEAD = 60;

const MAX_TIME = 253402300799;

const GREEN = "#2f9e44";
const GRAY = "#868e96";
const RED = "#e03131";
const AMBER = "#f08c00";
const BLUE = "#1c7ed6";
const VIOLET = "#9c36b5";
const TEAL = "#0c8599";

// the types of EVENT_... in history.h of eez-bb3plus-firmware
const EVENT_TYPES = [
    { type: "BOOKMARK", label: "Bookmarks", title: "Bookmark", color: VIOLET },
    { type: "OUTPUT_ON", label: "Output on", title: "Output on", color: GREEN },
    { type: "OUTPUT_OFF", label: "Output off", title: "Output off", color: GRAY },
    { type: "TRIP", label: "Protections", title: "Protection", color: RED },
    { type: "SET_VALUE", label: "Set values", title: "Set value", color: BLUE },
    { type: "ERROR", label: "Errors", title: "Error", color: RED },
    { type: "WARNING", label: "Warnings", title: "Warning", color: AMBER },
    { type: "SAMPLES_LOST", label: "Missing readings", title: "Readings missing", color: AMBER },
    { type: "DETAIL_STARTED", label: "Detail started", title: "Detail recording started", color: BLUE },
    { type: "DETAIL_STOPPED", label: "Detail stopped", title: "Detail recording stopped", color: GRAY },
    { type: "RECORDING_STARTED", label: "Recording started", title: "Recording started", color: TEAL },
    { type: "RECORDING_STOPPED", label: "Recording stopped", title: "Recording stopped", color: GRAY },
    { type: "MODULE_STARTED", label: "Module started", title: "Module started", color: GREEN },
    { type: "MODULE_STOPPED", label: "Module stopped", title: "Module stopped", color: GRAY },
    { type: "STARTED", label: "BB3+ started", title: "BB3+ started", color: GREEN },
    { type: "STOPPED", label: "BB3+ stopped", title: "BB3+ stopped", color: GRAY },
    { type: "CLOCK", label: "Clock changes", title: "Clock changed", color: AMBER }
];

// the events of a recording: its id is the value
export const RECORDING_EVENT_TYPES = ["RECORDING_STARTED", "RECORDING_STOPPED"];

// BB3+, what the history needs of it (BB3PlusInstrument)
export interface HistoryHost {
    readonly instrument: { id: string };
    readonly darkTheme: boolean;
    readonly isPushConnected: boolean;
    readonly fields: ModuleFields;
    // the sampled fields the live view shows
    readonly traces: { slot: number; fieldName: string; hidden: boolean }[];
    getConnectionStatus(): { text: string; error: boolean };
    sendCommand(
        command: string
    ): Promise<{ output: string; errors: number[] }>;
    // shows the recording in the Scope view
    openRecording(id: number): Promise<void>;
    readonly files: {
        exportHistory(
            request: HistoryExportRequest,
            onProgress: (stage: "export" | "read", progress: number) => void
        ): HistoryExport;
    };
}

export interface HistoryExport {
    result: Promise<HistoryExportResult | undefined>;
    cancel: () => void;
}

// the SCPI errors of the SENSe:HISTory commands as the user reads them
const ERROR_TEXTS: { [code: number]: string } = {
    [-1]: "BB3+ is not connected",
    [-113]: "This firmware of BB3+ can't do it",
    [-222]: "The time is not valid",
    [-250]: "The field history is off (no storage)"
};

// Sends the command and returns its answer. It fails with a text for the user:
// texts are the ones of the command for its SCPI errors.
export async function sendHistoryCommand(
    host: Pick<HistoryHost, "sendCommand">,
    command: string,
    texts?: { [code: number]: string }
) {
    const { output, errors } = await host.sendCommand(command);
    if (errors.length > 0) {
        throw new Error(
            texts?.[errors[0]] ??
                ERROR_TEXTS[errors[0]] ??
                `The field history failed: ${formatScpiErrors(errors)}`
        );
    }
    return output;
}

// as BB3+ calls one without a name
export function getRecordingName(id: number, name: string) {
    return name || `Recording ${id}`;
}

// The numbers of the requests, of all the models: each model gets all the
// answers and takes its own.
let nextRequestId = 1;

interface HistoryTraceSettings {
    source: string;
    name: string;
    hidden?: boolean;
    color?: string;
    measurements?: MeasurementKind[];
    hiddenPins?: number;
}

export function formatExportProgress(
    stage: "export" | "read",
    progress: number
) {
    return `${stage == "export" ? "Exporting" : "Loading"} ${Math.floor(progress * 100)} %`;
}

// saved with the settings of the instrument
export interface HistorySettings {
    traces?: HistoryTraceSettings[];
    axes?: { [key: string]: ScopeAxisSettings };
    axisSides?: { [key: string]: ScopeAxisSide };
    alignAxes?: boolean;
    unitLanes?: boolean;
    measureMarkers?: boolean;
    readoutSize?: number;
    showOptions?: boolean;
    channelColors?: boolean;
    spectrum?: ScopeSpectrumSettings;
    range?: number;
    hiddenEventTypes?: string[];
}

export function getFieldKey(source: string, name: string) {
    return `${source}|${name}`;
}

// what a trace has loaded, or loads
interface Loaded {
    from: number;
    to: number;
    // the seconds per point asked for
    period: number;
    // the newest values were added this many times
    added: number;
}

export class HistoryTrace implements StoredTrace {
    readonly source: string;
    readonly fieldName: string;
    readonly key: string;
    name: string;
    subtitle = "";
    details = "";
    color = "";
    fieldColor = "";
    customColor: string | undefined;
    customColorSpec: string | undefined;
    unit = 255;
    bits = false;
    pins: ScopePin[] = [];
    // the bits of the pins that are recorded, all if undefined
    recordedPins: number | undefined;
    fullRange = undefined;
    buffer = new HistoryBuffer();
    hidden = false;
    hiddenPins = 0;
    measurements: MeasurementKind[] = [];
    hasMeasurements = false;
    // -1: the history doesn't have the field
    fieldIndex = -1;

    // in the catalog of the history
    field: HistoryField | undefined;
    dlogColumn: ScopeTraceColumn | undefined;
    // of the field, and of its channel while the module is in BB3+
    fieldColorSpec = "";
    channelColorSpec = "";
    paletteIndex: number;

    readonly reader: HistoryReader;
    loaded: Loaded | undefined;
    loading = false;
    // performance.now() before which it is not loaded again
    retryTime = 0;

    constructor(
        settings: HistoryTraceSettings,
        paletteIndex: number,
        reader: HistoryReader
    ) {
        this.reader = reader;
        this.source = settings.source;
        this.fieldName = settings.name;
        this.key = getFieldKey(settings.source, settings.name);
        this.name = settings.name;
        this.paletteIndex = paletteIndex;
        this.hidden = settings.hidden ?? false;
        this.customColorSpec = settings.color;
        this.measurements = (settings.measurements ?? []).filter(
            isMeasurementKind
        );
        this.hiddenPins = settings.hiddenPins ?? 0;
    }

    get shownPins(): ScopePin[] {
        return this.pins.filter(pin => !(this.hiddenPins & (1 << pin.bit)));
    }

    updateColors(darkTheme: boolean, channelColors: boolean) {
        const theme = darkTheme ? DARK_THEME : LIGHT_THEME;
        this.fieldColor =
            getThemeColor(
                channelColors
                    ? this.channelColorSpec || this.fieldColorSpec
                    : this.fieldColorSpec,
                theme
            ) ?? getPaletteColor(this.paletteIndex, darkTheme);
        this.customColor = getCustomColor(this.customColorSpec, theme);
        this.color = this.customColor ?? this.fieldColor;
    }
}

interface HistoryScopeEvent extends ScopeEvent {
    event: HistoryEvent;
}

export class HistoryModel
    extends StoredScopeModel<HistoryTrace>
    implements HistoryScopeModel
{
    readonly isHistory = true as const;
    readonly maxTraces = MAX_TRACES;
    readonly supportsChannelColors = true;
    readonly eventTypes = EVENT_TYPES;

    protected host: HistoryHost;
    private statusListeners = new Set<() => void>();

    // SENSe:HISTory:CATalog?, undefined until it comes
    protected catalog: HistoryField[] | undefined;
    private error: string | undefined;
    protected oldest: number;
    protected newest: number;
    // the marker positions are relative to it
    protected ref: number;

    private wasConnected = false;
    private shown = false;
    private refreshTimer: any;
    private refreshing = false;
    private drawn: { start: number; end: number; pixels: number } | undefined;

    private requests = new Map<
        number,
        (data: HistoryData | undefined) => void
    >();

    // All the events loaded, from <= time < to; the ones shown.
    private loadedEvents: HistoryEvent[] = [];
    private eventsLoaded: { from: number; to: number } | undefined;
    private eventsLoading = false;
    private eventsRetryTime = 0;
    // of reloadEvents: the ones loading now are not the last ones
    private eventsChanged = false;
    protected hiddenEventTypes: Set<string>;
    events: HistoryScopeEvent[] = [];
    selectedEvent: HistoryScopeEvent | undefined;

    protectedRanges: ProtectedRange[] = [];
    protected cancelRunningExport: (() => void) | undefined;
    exportProgress: string | undefined;

    constructor(host: HistoryHost, settings: HistorySettings | undefined) {
        super(host.darkTheme);
        this.host = host;
        const now = Date.now() / 1000;
        this.newest = now;
        this.oldest = now;
        this.ref = Math.floor(now);

        this.settings.scopeAxes = settings?.axes ?? {};
        this.axisSides = settings?.axisSides ?? {};
        this.settings.scopeAlignAxes = settings?.alignAxes ?? true;
        this.settings.scopeUnitLanes = settings?.unitLanes ?? false;
        this.settings.scopeMeasureMarkers = settings?.measureMarkers ?? false;
        this.settings.scopeReadoutSize =
            settings?.readoutSize ?? this.settings.scopeReadoutSize;
        this.settings.scopeShowOptions = settings?.showOptions ?? false;
        this.settings.scopeChannelColors = settings?.channelColors ?? false;
        Object.assign(this.settings.scopeSpectrum, settings?.spectrum);
        this.scopeViewSpan = settings?.range ?? DEFAULT_RANGE;
        this.hiddenEventTypes = new Set(settings?.hiddenEventTypes);
        for (const trace of settings?.traces ?? []) {
            this.createTrace(trace);
        }
        this.useLiveTraces = !settings?.traces;
        this.updateTraceLooks();
    }

    // nothing was chosen yet: the fields of the live view
    private useLiveTraces: boolean;

    getSettings(): HistorySettings {
        return {
            traces: this.useLiveTraces
                ? undefined
                : this.traces.map(trace => ({
                      source: trace.source,
                      name: trace.fieldName,
                      hidden: trace.hidden || undefined,
                      color: trace.customColorSpec,
                      measurements: trace.measurements.length
                          ? trace.measurements
                          : undefined,
                      hiddenPins: trace.hiddenPins || undefined
                  })),
            axes: this.settings.scopeAxes,
            axisSides: this.axisSides,
            alignAxes: this.settings.scopeAlignAxes,
            unitLanes: this.settings.scopeUnitLanes,
            measureMarkers: this.settings.scopeMeasureMarkers,
            readoutSize: this.settings.scopeReadoutSize,
            showOptions: this.settings.scopeShowOptions,
            channelColors: this.settings.scopeChannelColors,
            spectrum: this.settings.scopeSpectrum,
            range: this.scopeViewSpan,
            hiddenEventTypes: Array.from(this.hiddenEventTypes)
        };
    }

    get instrument() {
        return this.host.instrument;
    }

    terminate() {
        this.setShown(false);
        this.onDisconnected();
    }

    ////////////////////////////////////////////////////////////////////////////
    // status

    onStatusChange(listener: () => void) {
        this.statusListeners.add(listener);
        return () => {
            this.statusListeners.delete(listener);
        };
    }

    protected emitStatus() {
        for (const listener of this.statusListeners) {
            listener();
        }
    }

    protected setError(error: string | undefined) {
        if (error != this.error) {
            this.error = error;
            this.emitStatus();
        }
    }

    getConnectionStatus() {
        if (!this.host.isPushConnected) {
            return this.host.getConnectionStatus();
        }
        if (this.error) {
            return { text: this.error, error: true };
        }
        return {
            text: this.catalog
                ? this.catalog.length > 0
                    ? ""
                    : "Nothing is recorded yet"
                : "Loading...",
            error: false
        };
    }

    // the state of the connection changed
    onHostStatusChange() {
        if (this.host.isPushConnected && !this.wasConnected) {
            for (const trace of this.traces) {
                trace.reader.onConnected();
            }
            this.refresh();
        }
        this.wasConnected = this.host.isPushConnected;
        this.emitStatus();
    }

    // the catalog of a slot changed: its module, the labels, the colors
    onHostCatalogChange() {
        this.updateTraceLooks();
        this.emit(false);
    }

    onDisconnected() {
        for (const resolve of Array.from(this.requests.values())) {
            resolve(undefined);
        }
        this.requests.clear();
    }

    ////////////////////////////////////////////////////////////////////////////
    // catalog

    setShown(shown: boolean) {
        this.shown = shown;
        clearTimeout(this.refreshTimer);
        this.refreshTimer = undefined;
        if (shown) {
            this.refresh();
        } else {
            for (const trace of this.traces) {
                trace.reader.abortRequest();
            }
        }
    }

    // What is new in BB3+, again after some time while it is shown.
    protected async refresh() {
        if (this.refreshing || !this.shown) {
            return;
        }
        clearTimeout(this.refreshTimer);
        if (this.host.isPushConnected) {
            this.refreshing = true;
            await Promise.all([
                this.loadCatalog(),
                this.loadProtectedRanges()
            ]);
            this.refreshing = false;
        }
        if (this.shown) {
            this.refreshTimer = setTimeout(
                () => this.refresh(),
                this.isFollowing ? FOLLOW_INTERVAL : IDLE_INTERVAL
            );
        }
    }

    protected async loadCatalog() {
        const result = await this.host.sendCommand("SENSe:HISTory:CATalog?");
        if (result.errors.length == 0) {
            this.setCatalog(parseHistoryCatalog(result.output));
            this.setError(undefined);
        } else {
            this.setCommandError(result.errors);
        }
        return result.errors.length == 0;
    }

    protected setCommandError(errors: number[]) {
        if (this.host.isPushConnected) {
            this.setError(
                errors.includes(-113)
                    ? "This firmware of BB3+ has no field history"
                    : errors.includes(-250)
                      ? "The field history is off (no storage)"
                      : `The field history failed: ${formatScpiErrors(errors)}`
            );
        }
    }

    protected setCatalog(catalog: HistoryField[]) {
        const known = this.catalog != undefined;
        this.catalog = catalog;
        if (catalog.length > 0) {
            this.oldest = Math.min(...catalog.map(field => field.first));
            this.newest = Math.max(...catalog.map(field => field.last));
        }
        if (this.useLiveTraces && catalog.length > 0) {
            for (const { slot, fieldName } of this.host.traces) {
                const source = this.getSlotSource(slot);
                if (
                    catalog.find(
                        field =>
                            field.source == source && field.name == fieldName
                    )
                ) {
                    this.createTrace({ source: source!, name: fieldName });
                }
            }
            this.useLiveTraces = this.traces.length == 0;
        }
        this.updateTraceLooks();
        if (!known) {
            this.emitStatus();
        }
        this.emit(false);
    }

    // The key of the module in the slot in the history (getSourceKey of
    // history.cpp), undefined if there is none.
    private getSlotSource(slot: number) {
        if (slot == 0) {
            return "bb3";
        }
        const { moduleName, serialNumber } = this.host.fields.slots[slot] ?? {};
        if (!moduleName) {
            return undefined;
        }
        const clean = (key: string) => key.replace(/[^0-9A-Za-z+-]/g, "_");
        const key = clean(`${moduleName}-${serialNumber}`);
        const slotKey = clean(`${moduleName}-slot${slot}`);
        return serialNumber &&
            !this.catalog?.find(field => field.source == slotKey)
            ? key
            : slotKey;
    }

    // the slot the module is in now, undefined if it is in none
    private findSlot(source: string) {
        for (let slot = 0; slot < this.host.fields.slots.length; slot++) {
            if (this.getSlotSource(slot) == source) {
                return slot;
            }
        }
        return undefined;
    }

    // "Slot 1 · DCP405+ #1", of a module that is not in BB3+ now its name and
    // serial number
    private getSourceTitle(source: string) {
        const slot = this.findSlot(source);
        if (slot != undefined) {
            const label = this.host.fields.slots[slot]?.slotLabel;
            return slot > 0 && label
                ? `${getSlotName(slot)} · ${label}`
                : getSlotName(slot);
        }
        const dash = source.lastIndexOf("-");
        return dash > 0
            ? `${source.substring(0, dash)} (${source.substring(dash + 1)}), not in BB3+ now`
            : source;
    }

    // The parts of the name of the field, with the labels of the user while
    // its module is in BB3+.
    private getNameParts(field: HistoryField): NameParts & {
        pinLabels: string[];
        channelColor: string;
        module: string | undefined;
        slot: number | undefined;
    } {
        const slot = this.findSlot(field.source);
        const slotFields =
            slot != undefined ? this.host.fields.slots[slot] : undefined;
        const live = slotFields?.fields.find(
            other => other.name == field.name
        );
        // (a field that BB3+ computes, as the power, has no labels itself)
        const channel = slotFields?.fields.find(
            other =>
                other.channelLabel != "" && other.channel == field.channel - 1
        );
        return {
            label: field.label || field.name,
            channelLabel:
                live?.channelLabel ||
                channel?.channelLabel ||
                (field.channel > 0 ? `Ch${field.channel}` : ""),
            slotLabel: slotFields?.slotLabel || field.source,
            pinLabels: live?.pinLabels ?? [],
            channelColor: live?.channelColor || channel?.channelColor || "",
            module: slotFields?.moduleName,
            slot
        };
    }

    protected updateTraceLooks() {
        const named: { name: string }[] = [];
        const parts: NameParts[] = [];
        for (const trace of this.traces) {
            const index =
                this.catalog?.findIndex(
                    field =>
                        field.source == trace.source &&
                        field.name == trace.fieldName
                ) ?? -1;
            const field = this.catalog?.[index];
            trace.fieldIndex = index;
            trace.field = field;
            trace.subtitle = this.getSourceTitle(trace.source);
            if (field) {
                const fieldParts = this.getNameParts(field);
                trace.unit = getUnitByName(field.unit);
                trace.bits = field.bits > 0;
                trace.details = `${field.source}: ${field.name}`;
                trace.fieldColorSpec = field.color;
                trace.channelColorSpec = fieldParts.channelColor;
                trace.dlogColumn = {
                    label: fieldParts.label,
                    module: fieldParts.module,
                    slot: fieldParts.slot,
                    channel: field.channel,
                    slotLabel: fieldParts.slotLabel,
                    channelLabel: fieldParts.channelLabel,
                    color: field.color,
                    channelColor: fieldParts.channelColor
                };
                named.push(trace);
                parts.push(fieldParts);
                trace.pins = Array.from({ length: field.bits }, (_, bit) => {
                    const label =
                        fieldParts.pinLabels[bit] ||
                        `${fieldParts.label}${bit + 1}`;
                    return { bit, label, name: label };
                }).filter(
                    ({ bit }) =>
                        trace.recordedPins == undefined ||
                        trace.recordedPins & (1 << bit)
                );
                for (const pin of trace.pins) {
                    named.push(pin);
                    parts.push({ ...fieldParts, label: pin.label });
                }
            } else {
                trace.name = trace.fieldName;
            }
            trace.updateColors(
                this.darkTheme,
                this.settings.scopeChannelColors
            );
        }
        getUniqueNames(parts).forEach((name, i) => {
            named[i].name = name;
        });
    }

    ////////////////////////////////////////////////////////////////////////////
    // traces

    getAvailableFields() {
        const groups = new Map<
            string,
            {
                title: string;
                present: boolean;
                fields: { key: string; label: string; name: string }[];
            }
        >();
        const keys = new Set(this.traces.map(trace => trace.key));
        for (const field of this.catalog ?? []) {
            const key = getFieldKey(field.source, field.name);
            if (keys.has(key)) {
                continue;
            }
            // (the same name again: recorded with another unit before)
            keys.add(key);
            let group = groups.get(field.source);
            if (!group) {
                group = {
                    title: this.getSourceTitle(field.source),
                    present: this.findSlot(field.source) != undefined,
                    fields: []
                };
                groups.set(field.source, group);
            }
            group.fields.push({
                key,
                label: getListName(this.getNameParts(field)),
                name: field.name
            });
        }
        // the modules in BB3+ first
        return Array.from(groups.values()).sort(
            (a, b) =>
                Number(b.present) - Number(a.present) ||
                a.title.localeCompare(b.title)
        );
    }

    protected createTrace(settings: HistoryTraceSettings) {
        const used = new Set(this.traces.map(trace => trace.paletteIndex));
        let paletteIndex = 0;
        while (used.has(paletteIndex)) {
            paletteIndex++;
        }
        const field = `${quoteParameter(settings.source)},${quoteParameter(settings.name)}`;
        const reader = new HistoryReader(this.host, {
            getSampleCommand: () => this.getSampleCommand() + field,
            getStatisticsCommand: id => this.getStatisticsCommand(id) + field,
            getNewestTime: () => this.newest,
            isFollowing: () => this.isFollowing && !isMeasuringMarkers(this),
            onSample: () => this.emit(false)
        });
        const trace = new HistoryTrace(settings, paletteIndex, reader);
        this.traces.push(trace);
        return trace;
    }

    getUtcTime(time: number) {
        return time;
    }

    moveTrace(trace: ScopeTraceModel, index: number) {
        this.useLiveTraces = false;
        super.moveTrace(trace, index);
    }

    addTrace(key: string) {
        const field = this.catalog?.find(
            field => getFieldKey(field.source, field.name) == key
        );
        if (
            !field ||
            this.traces.length >= MAX_TRACES ||
            this.traces.find(trace => trace.key == key)
        ) {
            return;
        }
        this.useLiveTraces = false;
        this.createTrace({ source: field.source, name: field.name });
        this.updateTraceLooks();
        this.emit(true);
    }

    // The window of the live view (UTC, seconds) with its traces that are
    // recorded.
    async showLiveWindow(start: number, end: number) {
        await this.checkCatalog();
        for (const { slot, fieldName, hidden } of this.host.traces) {
            const source = this.getSlotSource(slot);
            if (!hidden && source) {
                this.showTrace(getFieldKey(source, fieldName));
            }
        }
        this.setScopeView(end - start, end);
    }

    // the window (UTC, seconds) with the traces of the fields (getFieldKey)
    async showFields(start: number, end: number, keys: string[]) {
        await this.checkCatalog();
        keys.forEach(key => this.showTrace(key));
        this.setScopeView(end - start, end);
    }

    private async checkCatalog() {
        if (!(await this.loadCatalog())) {
            throw new Error(this.getConnectionStatus().text);
        }
    }

    private showTrace(key: string) {
        const trace = this.traces.find(trace => trace.key == key);
        if (trace) {
            trace.hidden = false;
        } else {
            this.addTrace(key);
        }
    }

    removeTrace(trace: ScopeTraceModel) {
        const index = this.traces.indexOf(trace as HistoryTrace);
        if (index != -1) {
            this.useLiveTraces = false;
            this.traces.splice(index, 1);
            (trace as HistoryTrace).reader.abortRequest();
            this.updateTraceLooks();
            this.emit(true);
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // time window

    get scopeSpan() {
        const { start, end } = this.getFullTimeWindow();
        return end - start;
    }

    // All of the history, at least as long as the window shown.
    getFullTimeWindow(): ScopeFullTimeWindow {
        const start = Math.min(
            this.oldest,
            this.newest - (this.scopeViewSpan ?? 1)
        );
        return { start, end: this.newest, ref: this.ref, oldest: start };
    }

    protected getStep() {
        return 0;
    }

    get isFollowing() {
        return this.scopeViewEnd == undefined;
    }

    // a window that ends at the newest value follows it
    setScopeView(span: number | undefined, end: number | undefined) {
        const atEnd =
            end == undefined ||
            end >= this.newest - (span ?? this.scopeSpan) * 1e-6;
        super.setScopeView(span, atEnd ? undefined : end);
    }

    follow() {
        this.setScopeView(this.scopeViewSpan, undefined);
        this.refresh();
    }

    showFrom(time: number) {
        const span = this.scopeViewSpan ?? DEFAULT_RANGE;
        this.setScopeView(
            span,
            Math.max(this.oldest, Math.min(time, this.newest)) + span
        );
    }

    // a window that doesn't follow the newest values keeps its middle
    setRange(span: number | undefined) {
        const { start, end } = this.getTimeWindow();
        this.setScopeView(
            span,
            span == undefined || this.isFollowing
                ? undefined
                : (start + end + span) / 2
        );
    }

    private showTime(time: number) {
        const { start, end } = this.getTimeWindow();
        const span = end - start;
        if (time < start + span * 0.05 || time > end - span * 0.05) {
            this.setScopeView(span, time + span / 2);
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // values

    setDrawnWindow(start: number, end: number, pixels: number) {
        this.drawn = { start, end, pixels: Math.max(1, pixels) };
        this.load();
    }

    getResolution() {
        const { start, end } = this.getTimeWindow();
        let result: ReturnType<HistoryBuffer["getResolution"]>;
        for (const trace of this.traces) {
            const resolution = trace.hidden
                ? undefined
                : trace.buffer.getResolution(start, end);
            if (resolution) {
                result = {
                    period: Math.max(result?.period ?? 0, resolution.period),
                    shortest: Math.min(
                        result?.shortest ?? Infinity,
                        resolution.shortest
                    ),
                    samples: resolution.samples && result?.samples !== false
                };
            }
        }
        return result;
    }

    // what is missing of the window drawn
    private load() {
        if (!this.shown || !this.drawn || !this.host.isPushConnected) {
            return;
        }
        for (const trace of this.traces) {
            this.loadTrace(trace);
        }
        this.loadEvents();
    }

    private wantsSamples(trace: HistoryTrace) {
        const spectrum = this.settings.scopeSpectrum;
        return (
            spectrum.shown &&
            (trace == this.scopeSpectrumSource ||
                trace.key == spectrum.limitVoltage)
        );
    }

    private async loadTrace(trace: HistoryTrace) {
        const { field, loaded } = trace;
        if (
            !field ||
            trace.hidden ||
            trace.loading ||
            performance.now() < trace.retryTime
        ) {
            return;
        }
        const { start, end, pixels } = this.drawn!;
        const span = end - start;
        const newest = field.last;
        // the part of a window that can have values
        const inField = (margin: number) => ({
            from: Math.max(field.first, start - margin * span),
            to: Math.min(newest, end + margin * span)
        });
        const needed = inField(0);
        if (needed.to <= needed.from) {
            return;
        }

        const wantsSamples = this.wantsSamples(trace);
        const margin = wantsSamples ? SAMPLES_MARGIN : MARGIN;
        const wanted = inField(margin);
        const period = wantsSamples
            ? (wanted.to - wanted.from) / MAX_HISTORY_POINTS
            : span / (pixels * POINTS_PER_PIXEL);
        const load = (from: number, to: number, kept: HistorySegment[]) =>
            this.requestValues(trace, field, {
                from,
                to,
                period,
                kept,
                loaded: {
                    from: kept.length > 0 ? loaded!.from : from,
                    to,
                    period: kept.length > 0 ? loaded!.period : period,
                    added: kept.length > 0 ? loaded!.added + 1 : 0
                }
            });

        const prefetched = inField(
            wantsSamples ? SAMPLES_MIN_MARGIN : MIN_MARGIN
        );
        if (
            !loaded ||
            loaded.from > prefetched.from + 1e-6 ||
            (loaded.period > period * MAX_COARSER &&
                trace.buffer.isSummary(needed.from, needed.to))
        ) {
            await load(wanted.from, wanted.to, []);
        } else if (loaded.to < prefetched.to - 1e-6) {
            const segments = trace.buffer.segments;
            const last = segments[segments.length - 1];
            if (
                last &&
                loaded.added < MAX_ADDED &&
                loaded.to >= needed.to - span &&
                prefetched.to == newest
            ) {
                // Only newer values, if they would move something by a pixel;
                // the last point can have more readings now.
                if (newest - loaded.to >= span / pixels) {
                    const from =
                        last.time + (last.count - 1) * last.period;
                    await load(from, wanted.to, cutSegments(segments, from));
                }
            } else {
                await load(wanted.from, wanted.to, []);
            }
        }
    }

    private async requestValues(
        trace: HistoryTrace,
        field: HistoryField,
        request: {
            from: number;
            to: number;
            period: number;
            kept: HistorySegment[];
            loaded: Loaded;
        }
    ) {
        const { from, to, period, kept, loaded } = request;
        trace.loading = true;
        const buffer = trace.buffer;
        const points = Math.min(
            MAX_HISTORY_POINTS,
            Math.max(1, Math.ceil((to - from) / period))
        );
        const data = await this.request(
            `${quoteParameter(field.source)},${quoteParameter(field.name)},${formatHistoryTime(from)},${formatHistoryTime(to)},${points}`
        );
        trace.loading = false;
        if (trace.buffer != buffer) {
            // deleted meanwhile (deleteRange): loaded again
            this.emit(false);
            return;
        }
        if (!data || data.error) {
            trace.retryTime = performance.now() + RETRY_DELAY;
            if (data?.error) {
                this.setError(`Loading failed: ${data.error}`);
            }
            return;
        }
        this.setError(undefined);
        trace.loaded = loaded;
        trace.buffer = new HistoryBuffer(
            kept.length > 0
                ? [
                      ...kept,
                      ...data.segments.filter(
                          segment => segment.time >= from - segment.period / 2
                      )
                  ]
                : data.segments,
            trace.bits,
            trace.reader
        );
        trace.reader.onNewValues();
        // drawn now, the draw loads what is missing of the window it draws
        this.emit(false);
    }

    // the command that asks for values, before the source
    protected getRequestCommand(id: number) {
        return `SENSe:HISTory:REQuest ${id}`;
    }

    // the command that reads the value at a time, before the source
    protected getSampleCommand() {
        return "SENSe:HISTory:SAMPle? ";
    }

    // the command that asks for the measurements, before the source
    protected getStatisticsCommand(id: number) {
        return `SENSe:HISTory:REQuest:STATistics ${id},`;
    }

    // undefined if there is no connection (any more)
    private request(parameters: string) {
        const id = nextRequestId++;
        return new Promise<HistoryData | undefined>(resolve => {
            this.requests.set(id, resolve);
            this.host
                .sendCommand(`${this.getRequestCommand(id)},${parameters}`)
                .then(({ errors }) => {
                    if (errors.length > 0) {
                        this.onHistoryData({
                            id,
                            error: errors[0],
                            segments: []
                        });
                    }
                });
        });
    }

    // FRAME_HISTORY_DATA
    onHistoryData(data: HistoryData) {
        const resolve = this.requests.get(data.id);
        this.requests.delete(data.id);
        resolve?.(data);
    }

    // FRAME_HISTORY_STATISTICS
    onHistoryStatistics(statistics: HistoryStatistics) {
        for (const trace of this.traces) {
            trace.reader.onStatistics(statistics);
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // events

    get bookmarks(): ScopeBookmark[] {
        return this.events
            .filter(({ type }) => type == "BOOKMARK")
            .map(({ event }) => ({ value: event.time, text: event.text }));
    }

    // up to count events from the time (from later than to: the newest first)
    protected async getEvents(
        from: number,
        to: number,
        count: number,
        offset: number
    ) {
        const { output, errors } = await this.host.sendCommand(
            `SENSe:HISTory:EVENts? ${formatHistoryTime(from)},${formatHistoryTime(to)},${count},${offset}`
        );
        return errors.length == 0 ? parseHistoryEvents(output) : undefined;
    }

    private async loadEvents() {
        if (this.eventsLoading || performance.now() < this.eventsRetryTime) {
            return;
        }
        const { start, end } = this.drawn!;
        const span = end - start;
        const loaded = this.eventsLoaded;
        let from = start - span * MARGIN;
        const newest = this.newest;
        const to = Math.min(end + span * MARGIN, newest + EVENTS_AHEAD);
        let kept: HistoryEvent[] = [];
        if (loaded && loaded.from <= start && loaded.to >= Math.min(end, newest)) {
            return;
        }
        if (loaded && loaded.from <= start && loaded.to >= start) {
            // only the ones after the loaded ones
            kept = this.loadedEvents;
            from = loaded.to;
        }

        this.eventsLoading = true;
        this.eventsChanged = false;
        const events: HistoryEvent[] = [];
        let failed = false;
        for (let page = 0; page < MAX_EVENT_PAGES; page++) {
            const pageEvents = await this.getEvents(
                from,
                to,
                MAX_HISTORY_EVENTS,
                events.length
            );
            if (!pageEvents) {
                failed = true;
                break;
            }
            events.push(...pageEvents);
            if (pageEvents.length < MAX_HISTORY_EVENTS) {
                break;
            }
        }
        this.eventsLoading = false;
        if (this.eventsChanged) {
            this.loadEvents();
            return;
        }
        if (failed) {
            this.eventsRetryTime = performance.now() + RETRY_DELAY;
            return;
        }
        this.eventsLoaded = {
            from: kept.length > 0 || from == loaded?.to ? loaded!.from : from,
            // later ones can still come
            to: Math.min(to, newest)
        };
        this.loadedEvents = [
            ...kept.filter(event => event.time < from),
            ...events
        ];
        this.updateEvents();
        this.emit(false);
    }

    protected isEventShown(event: HistoryEvent) {
        return !this.hiddenEventTypes.has(event.type);
    }

    private updateEvents() {
        this.events = this.loadedEvents
            .filter(event => this.isEventShown(event))
            .map(event => this.createScopeEvent(event));
        this.selectedEvent = this.findSame(this.selectedEvent);
    }

    // the event in the ones shown, itself if it isn't (loaded)
    private findSame(selected: HistoryScopeEvent | undefined) {
        const key = JSON.stringify(selected?.event);
        return (
            selected &&
            (this.events.find(
                ({ event }) =>
                    event.time == selected.time && JSON.stringify(event) == key
            ) ??
                selected)
        );
    }

    private createScopeEvent(event: HistoryEvent): HistoryScopeEvent {
        const type = EVENT_TYPES.find(({ type }) => type == event.type);
        const lines: string[] = [];
        const place: string[] = [];
        if (event.source) {
            place.push(this.getSourceTitle(event.source));
        } else if (event.slot > 0) {
            place.push(getSlotName(event.slot));
        }
        if (event.channel > 0) {
            place.push(`Ch${event.channel}`);
        }
        if (place.length > 0) {
            lines.push(place.join(" · "));
        }
        const hasValue = Math.abs(event.value) < 1e37;
        if (event.type == "SAMPLES_LOST") {
            lines.push(
                `${event.field}: ${hasValue ? formatNumber(event.value, 4) + " s" : ""}`
            );
        } else if (event.field) {
            lines.push(
                hasValue
                    ? `${event.field} = ${formatNumber(event.value, 6)}`
                    : event.field
            );
        }
        let action: ScopeEvent["action"];
        if (RECORDING_EVENT_TYPES.includes(event.type)) {
            const id = event.value;
            lines.push(getRecordingName(id, event.text));
            action = {
                label: "Open recording",
                run: () => this.host.openRecording(id)
            };
        } else if (event.text) {
            lines.push(event.text);
        }
        return {
            event,
            time: event.time,
            type: event.type,
            title: type?.title ?? event.type,
            color: type?.color ?? GRAY,
            lines,
            action
        };
    }

    selectEvent(event: ScopeEvent | undefined) {
        this.selectedEvent = event as HistoryScopeEvent | undefined;
        this.emit(false);
    }

    isEventTypeHidden(type: string) {
        return this.hiddenEventTypes.has(type);
    }

    setEventTypeHidden(type: string, hidden: boolean) {
        if (hidden) {
            this.hiddenEventTypes.add(type);
            if (this.selectedEvent?.type == type) {
                this.selectedEvent = undefined;
            }
        } else {
            this.hiddenEventTypes.delete(type);
        }
        this.updateEvents();
        this.emit(true);
    }

    async goToEvent(direction: -1 | 1) {
        const { start, end } = this.getTimeWindow();
        const selected = this.selectedEvent;
        const inWindow =
            selected && selected.time >= start && selected.time <= end;
        // from: not the selected one again
        let from = direction == 1 ? start : end;
        if (inWindow) {
            from = direction == 1 ? selected.time + 1e-3 : selected.time;
        }
        const count = 100;
        for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
            const events = await this.getEvents(
                from,
                direction == 1 ? MAX_TIME : 0,
                count,
                page * count
            );
            const event = events?.find(event => this.isEventShown(event));
            if (event) {
                this.selectedEvent = this.findSame(
                    this.createScopeEvent(event)
                );
                this.showTime(event.time);
                this.emit(false);
                return;
            }
            if (!events || events.length < count) {
                return;
            }
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // commands

    private command(command: string, texts?: { [code: number]: string }) {
        return sendHistoryCommand(this.host, command, texts);
    }

    async getHistoryTime() {
        return parseFloat(await this.command("SENSe:HISTory:TIME?"));
    }

    async addBookmark(text: string, time: number) {
        await this.command(
            `SENSe:HISTory:BOOKmark ${quoteParameter(text)},${formatHistoryTime(time)}`
        );
        this.reloadEvents();
    }

    // an event was added or deleted before the end of the loaded ones
    private reloadEvents() {
        this.eventsLoaded = undefined;
        this.eventsChanged = true;
        this.load();
    }

    protected async loadProtectedRanges() {
        const { output, errors } = await this.host.sendCommand(
            "SENSe:HISTory:PROTect?"
        );
        if (errors.length == 0) {
            const ranges = parseProtectedRanges(output);
            if (JSON.stringify(ranges) != JSON.stringify(this.protectedRanges)) {
                this.protectedRanges = ranges;
                this.emit(false);
            }
        }
    }

    async protect({ start, end, text }: ProtectedRange) {
        await this.command(
            `SENSe:HISTory:PROTect ${formatHistoryTime(start)},${formatHistoryTime(end)},${quoteParameter(text)}`
        );
        await this.loadProtectedRanges();
    }

    async unprotect({ start, end }: ProtectedRange) {
        await this.command(
            `SENSe:HISTory:PROTect:DELete ${formatHistoryTime(start)},${formatHistoryTime(end)}`
        );
        await this.loadProtectedRanges();
    }

    async deleteRange(start: number, end: number) {
        if (
            this.protectedRanges.some(
                // whole seconds are deleted
                range =>
                    range.start < Math.ceil(end) &&
                    range.end > Math.floor(start)
            )
        ) {
            throw new Error("A part of this time is protected");
        }
        await this.command(
            `SENSe:HISTory:DELete ${formatHistoryTime(start)},${formatHistoryTime(end)},""`
        );
        for (const trace of this.traces) {
            trace.loaded = undefined;
            trace.buffer = new HistoryBuffer();
            trace.reader.clear();
        }
        this.selectedEvent = undefined;
        this.reloadEvents();
        await this.loadCatalog();
    }

    async saveRecording(name: string, start: number, end: number) {
        const fields = this.traces
            .filter(trace => !trace.hidden && trace.field)
            .map(
                trace =>
                    `${quoteParameter(trace.source)},${quoteParameter(trace.fieldName)}`
            );
        if (fields.length == 0) {
            throw new Error("No channel is shown");
        }
        await this.command(
            `SENSe:HISTory:RECording:SAVE ${quoteParameter(name)},${formatHistoryTime(start)},${formatHistoryTime(end)},${fields.join(",")}`,
            {
                [-144]: "The name is too long",
                [-200]: "BB3+ saves another recording now",
                [-224]: "Nothing of the channels shown is recorded in this time",
                [-254]: "The storage of BB3+ is full"
            }
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // export

    async exportDlog(
        start: number,
        end: number
    ): Promise<HistoryDlog | undefined> {
        const traces = this.traces.filter(
            trace => !trace.hidden && trace.field
        );
        if (traces.length == 0) {
            throw new Error("No channel is shown");
        }
        const dlog = await this.runExport({
            from: start,
            to: end,
            fields: traces.map(trace => ({
                source: trace.source,
                name: trace.fieldName
            })),
            // a float, or the bits
            rowSize: traces.reduce(
                (size, { field }) =>
                    size + (field!.bits > 0 ? field!.bits / 8 : 4),
                1
            )
        });
        return (
            dlog && {
                ...dlog,
                start,
                end,
                columns: traces.flatMap(trace =>
                    trace.bits
                        ? trace.pins.map(({ bit }) => ({ trace, bit }))
                        : [{ trace }]
                )
            }
        );
    }

    // the file, with its progress shown
    protected async runExport(request: HistoryExportRequest) {
        if (this.cancelRunningExport) {
            throw new Error("Another time range is exported now");
        }
        const setProgress = (progress: string | undefined) => {
            if (progress != this.exportProgress) {
                this.exportProgress = progress;
                this.emit(false);
            }
        };
        const { result, cancel } = this.host.files.exportHistory(
            request,
            (stage, progress) => setProgress(formatExportProgress(stage, progress))
        );
        this.cancelRunningExport = cancel;
        setProgress("Exporting");
        try {
            return await result;
        } finally {
            this.cancelRunningExport = undefined;
            setProgress(undefined);
        }
    }

    cancelExport() {
        this.cancelRunningExport?.();
    }
}
