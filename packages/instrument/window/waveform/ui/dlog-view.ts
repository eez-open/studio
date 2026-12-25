// How a chart looks (its traces, scales, markers, measurements, spectrum) as
// the edits of a DLOG file, see dlog-edits.ts.

import {
    DLOG_AXIS_UNIT_BITS,
    type IDlogAnalysisState,
    type IDlogColumnEdits,
    type IDlogRange,
    type IDlogViewAxisState,
    type IDlogViewState
} from "instrument/window/waveform/dlog-edits";
import {
    type ScopeModel,
    type ScopeSpectrumSettings,
    type ScopeSpectrumView,
    type ScopeTraceColumn,
    type ScopeTraceModel,
    SCOPE_MARKER_IDS,
    getMeasuredWindow,
    isLiveScopeModel
} from "instrument/window/waveform/ui/scope-model";
import { getAxes, getAxisSide } from "instrument/window/waveform/ui/scope-common";

// a column of the file: the trace that has it, of a bit field one for each bit
export interface DlogViewColumn {
    trace: ScopeTraceModel;
    bit?: number;
}

export interface DlogView {
    columns: IDlogColumnEdits[];
    viewState: IDlogViewState;
}

// The times are the ones of the samples of the model: the window shown, ref
// is the 0 of its markers.
export interface DlogViewTimes {
    window: { start: number; end: number; ref: number };
    toPosition: (time: number) => number;
}

export function getTraceColumn(
    model: ScopeModel,
    trace: ScopeTraceModel
): ScopeTraceColumn {
    const catalog = isLiveScopeModel(model)
        ? model.getTraceCatalog(trace)
        : undefined;
    if (!catalog) {
        return trace.dlogColumn ?? { label: trace.name };
    }
    const { slotFields, field } = catalog;
    return {
        label: field.label || field.name,
        module: slotFields.moduleName,
        slot: (trace as { slot?: number }).slot,
        channel: field.channel + 1,
        slotLabel: slotFields.slotLabel,
        channelLabel: field.channelLabel,
        color: field.color,
        channelColor: field.channelColor
    };
}

export function getAxisKeyOfUnit(unit: number) {
    return unit == DLOG_AXIS_UNIT_BITS ? "bits" : `unit${unit}`;
}

function getUnitOfAxisKey(key: string) {
    return key == "bits" ? DLOG_AXIS_UNIT_BITS : parseInt(key.slice(4), 10);
}

// the scale of each unit of the traces
export function getDlogViewAxes(
    model: ScopeModel,
    traces: ScopeTraceModel[]
): IDlogViewAxisState[] {
    return getAxes(traces, true).map(({ key }, i) => {
        const { mode, includeZero, min, max, enteredMin, enteredMax } =
            model.getScopeAxis(key);
        return {
            unit: getUnitOfAxisKey(key),
            mode,
            includeZero,
            side: getAxisSide(model, key, i),
            min,
            max,
            enteredMin,
            enteredMax
        };
    });
}

// Everything of the view for a file with the columns. All of the horizontal
// axis is shown.
export function getDlogView(
    model: ScopeModel,
    columns: DlogViewColumn[],
    { window, toPosition }: DlogViewTimes
): DlogView {
    const { settings } = model;
    const getColumnNumber = (key: string) =>
        columns.findIndex(({ trace }) => trace.key == key) + 1;

    // the columns in the order of the traces
    const traces = model.traces.flatMap(trace =>
        columns.flatMap((column, i) => (column.trace == trace ? [i + 1] : []))
    );
    const isInOrder = traces.every((column, i) => column == i + 1);

    const positions = settings.scopeMarkerPositions;
    const toMarkerPosition = (position: number) =>
        isFinite(position) ? toPosition(window.ref + position) : NaN;
    const hasMarkers =
        settings.scopeMarkersX ||
        settings.scopeMarkersY ||
        SCOPE_MARKER_IDS.some(id => isFinite(positions[id]));

    const { source, limitVoltage, ...spectrum } = settings.scopeSpectrum;
    const measured = getMeasuredWindow(model, window);

    return {
        columns: columns.map(({ trace, bit }) => ({
            hidden:
                trace.hidden ||
                (bit != undefined &&
                    !trace.shownPins.some(pin => pin.bit == bit)),
            customColor: trace.customColorSpec ?? trace.customColor,
            measurements:
                bit == undefined &&
                (trace.measurements.length > 0 || trace.hasMeasurements)
                    ? trace.measurements
                    : undefined
        })),
        viewState: {
            alignAxes: settings.scopeAlignAxes,
            showOptions: settings.scopeShowOptions,
            channelColors: settings.scopeChannelColors,
            unitLanes: settings.scopeUnitLanes,
            measureMarkers: settings.scopeMeasureMarkers,
            readoutSize: settings.scopeReadoutSize,
            yAxes: getDlogViewAxes(
                model,
                columns.map(({ trace }) => trace)
            ),
            markers: hasMarkers
                ? {
                      markersX: settings.scopeMarkersX,
                      markersY: settings.scopeMarkersY,
                      markerTraceColumn: getColumnNumber(
                          model.scopeMarkerTraceKey
                      ),
                      x1: toMarkerPosition(positions.x1),
                      x2: toMarkerPosition(positions.x2),
                      y1: positions.y1,
                      y2: positions.y2
                  }
                : undefined,
            spectrum: {
                ...spectrum,
                sourceColumn: getColumnNumber(source),
                limitVoltageColumn: getColumnNumber(limitVoltage)
            },
            analysis: getAnalysis(
                settings.scopeSpectrumView,
                settings.scopeSpectrum,
                {
                    from: toPosition(measured.start),
                    to: toPosition(measured.end)
                }
            ),
            traces: isInOrder ? undefined : traces
        }
    };
}

function mapRange(
    range: IDlogRange | undefined,
    convert: (value: number) => number
) {
    return (
        range && { from: convert(range.from), to: convert(range.to) }
    );
}

// undefined: nothing is chosen
function getAnalysis(
    view: ScopeSpectrumView,
    { axis }: ScopeSpectrumSettings,
    analysed: IDlogRange
): IDlogAnalysisState | undefined {
    const { zoom, cursor, harmonicsZoom, selectedHarmonic } = view;
    if (
        !zoom &&
        cursor == undefined &&
        !harmonicsZoom &&
        selectedHarmonic == 0
    ) {
        return undefined;
    }
    return {
        analysed,
        // (a linear zoom can start at 0)
        spectrumZoom:
            zoom && axis == "log"
                ? mapRange(zoom, value =>
                      Math.log10(Math.max(value, 1e-6 * zoom.to))
                  )
                : zoom,
        spectrumCursor: cursor,
        harmonicsZoom,
        selectedHarmonic
    };
}

// of the axis of the same file
export function getSpectrumView(
    analysis: IDlogAnalysisState,
    axis: ScopeSpectrumSettings["axis"]
): ScopeSpectrumView {
    const { spectrumZoom, spectrumCursor, harmonicsZoom, selectedHarmonic } =
        analysis;
    return {
        zoom:
            axis == "log"
                ? mapRange(spectrumZoom, value => Math.pow(10, value))
                : spectrumZoom,
        cursor: spectrumCursor,
        harmonicsZoom,
        selectedHarmonic
    };
}

// the same time is analysed, the ends can be the ones of the samples
export function isSameRange(a: IDlogRange, b: IDlogRange, step: number) {
    const tolerance = 1.5 * step + 1e-6 * Math.abs(a.to - a.from);
    return (
        Math.abs(a.from - b.from) <= tolerance &&
        Math.abs(a.to - b.to) <= tolerance
    );
}
