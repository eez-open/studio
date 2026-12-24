// The part of a ScopeModel that is the same for all the recorded values
// (DlogChartModel, HistoryModel): the traces shown, the scales, the markers
// and the spectrum, changed by the user.

import type { MeasurementKind } from "instrument/window/waveform/ui/scope-measurements";
import {
    type ScopeModel,
    type ScopeTraceModel,
    type ScopeAxisSide,
    type ScopeAxisSettings,
    type ScopeMarkerKind,
    type ScopeMarkerPositions,
    type ScopeSpectrumSettings,
    type ScopeSettingsModel,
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
    updateColors(darkTheme: boolean, channelColors: boolean): void;
}

export abstract class StoredScopeModel<T extends StoredTrace>
    implements ScopeModel
{
    readonly isLive = false as const;
    readonly traces: T[] = [];

    darkTheme: boolean;
    abstract readonly scopeSpan: number;
    scopeViewSpan: number | undefined;
    scopeViewEnd: number | undefined;

    settings: ScopeSettingsModel = {
        scopeAxes: {},
        scopeAlignAxes: false,
        scopeReadoutSize: DEFAULT_READOUT_SIZE,
        scopeShowOptions: false,
        scopeChannelColors: false,
        scopeMarkersX: false,
        scopeMarkersY: false,
        scopeMarkerPositions: { ...DEFAULT_MARKER_POSITIONS },
        scopeSpectrum: { ...DEFAULT_SPECTRUM_SETTINGS }
    };
    protected axisSides: { [key: string]: ScopeAxisSide } = {};
    protected markerTraceKey = "";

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
