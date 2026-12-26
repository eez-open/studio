import { clipboard, nativeImage } from "electron";

import * as notification from "eez-studio-ui/notification";
import { DlogChartModel } from "instrument/window/waveform/ui/dlog-chart-model";
import { MIME_EEZ_DLOG } from "instrument/connection/file-type";
import {
    activityLogStore,
    log
} from "instrument/window/history/activity-log";
import {
    RowType,
    Unit as DlogUnit,
    decodeDlog
} from "instrument/window/waveform/dlog-file";
import {
    getDlogView,
    getTraceColumn,
    type DlogView,
    type DlogViewColumn
} from "instrument/window/waveform/ui/dlog-view";

import {
    ScopeModel,
    ScopeTraceModel as ScopeTrace,
    ScopePin,
    ScopeAxisSettings,
    ScopeCaptureModel as ScopeCapture,
    ScopeMarkerId,
    ScopeMarkerKind,
    ScopeMarkerPositions,
    ScopeBookmark,
    ScopeBuffer,
    ScopeEvent,
    ScopeXAxis,
    HistoryScopeModel,
    HistoryDlog,
    getMeasuredWindow,
    getXAxis,
    hasDateAxis,
    isLiveScopeModel,
    isHistoryScopeModel
} from "instrument/window/waveform/ui/scope-model";
import {
    SampleBuffer,
    SampleStats,
    BitPoints
} from "instrument/window/waveform/ui/sample-buffer";
import { getUnitName, formatNumber } from "instrument/window/waveform/ui/format";
import {
    encodeDlog,
    updateDlogMeta,
    DlogColumn,
    DlogMetaPatch,
    DlogParameters
} from "instrument/window/waveform/ui/dlog-writer";
import { getStatsOptions } from "instrument/window/waveform/ui/scope-measurements";
import {
    h,
    setVisible,
    svgIcon,
    ICONS
} from "instrument/window/waveform/ui/dom";
import {
    Axis,
    Range,
    getFullRange,
    TRIGGER_COLOR_DARK,
    TRIGGER_COLOR_LIGHT,
    formatRate,
    formatTime,
    withSign,
    getTimeUnit,
    getTickStep,
    getStepAtLeast,
    getNextStep,
    getTicksWithStep,
    clamp,
    getAxes,
    getAxisKey,
    getAxisSide,
    getAxisTitle,
    getLogarithmicRange,
    getLogarithmicTicks,
    getXValue,
    formatMarkerTime,
    formatMarkerValue,
    formatXPosition,
    formatXValue
} from "instrument/window/waveform/ui/scope-common";
import {
    formatDateTime,
    formatDuration,
    getDateTicks
} from "instrument/window/waveform/ui/date-axis";
import {
    ScopeToolbar,
    ScopeChannels,
    ScopeSidePanel,
    ScopeMarkerBar,
    ScopeMeasureBar,
    formatStep
} from "instrument/window/waveform/ui/scope-panels";
import {
    addBookmark,
    chooseRange,
    runAction,
    showManageMenu
} from "instrument/window/waveform/ui/history-actions";
import {
    isEditableScopeModel,
    showPlotMenu
} from "instrument/window/waveform/ui/dlog-actions";
import { ScopeSpectrum } from "instrument/window/waveform/ui/spectrum-view";
import {
    composeScreenshot,
    loadScreenshotLogo
} from "instrument/window/waveform/ui/scope-screenshot";

const AXIS_WIDTH = 58;
// the time labels and their unit under them
const TIME_AXIS_HEIGHT = 34;
// The lane of the events of the history between the plots and the time
// labels: its height, the radius of an event, the events selected by a click
// (px); the details show at most this many of them.
const EVENT_LANE_HEIGHT = 20;
const EVENT_RADIUS = 4;
const EVENT_HIT_DISTANCE = 6;
const EVENT_DETAILS_MAX = 6;
// the band of a protected time range in the lane, and its opacity
const PROTECTED_COLOR = "#1c7ed6";
const PROTECTED_ALPHA = 0.22;

// A stopped live view moved this much of the window past its oldest sample
// goes on in the history.
const HISTORY_PULL = 0.1;
// above each plot: the titles of its axes
const PLOT_GAP = 20;
const TOP_MARGIN = 20;
// without an axis on that side
const LEFT_MARGIN = 12;
const RIGHT_MARGIN = 12;
const FONT = "11px Roboto, sans-serif";
// the room of a label of a logarithmic scale (px)
const LOGARITHMIC_LABEL_WIDTH = 60;
const LOGARITHMIC_LABEL_HEIGHT = 15;
const TITLE_FONT = "600 11px Roboto, sans-serif";

const TRACE_LINE_WIDTH = 1.5;

// The frames of the scope take at most this part of the time of the window's
// thread: the cost of a frame (its drawing, the paint of the canvas and the
// tasks that waited for them) is the median of the last frames, this many, so
// one long frame (a resize, a garbage collection) doesn't hold the next ones
// back. A computer too slow for a frame at each refresh of the screen draws
// the scope less often, so the rest of the window (the display, the samples
// that come, the input) still gets its time.
const MAX_FRAME_LOAD = 0.5;
const FRAME_COSTS = 5;

// The samples are drawn as points when they are at least this far apart
// (px); closer they are a line (points would merge into a thick line
// anyway). The radius of a point. Between the points a thin faint line (the
// steps of a bit field), the width and the opacity.
const POINTS_MIN_SPACING = 6;
const POINT_RADIUS = 2.5;
const POINTS_LINE_WIDTH = 1;
const POINTS_LINE_ALPHA = 0.4;

// The pins of the bit fields (the digital inputs): each in its own lane of
// the lower plot, this high (px) if there is room (with plots of values the
// lower plot takes at most this part of the height); low and high are this
// part of the lane height (at least and at most px) inside its bottom and
// top; the parts where a pin is high are filled this opaque. The names of
// the lanes are left of the plot, at most this wide (px), in a font at most
// this large and at least this large (else none).
const LANE_HEIGHT = 24;
const DIGITAL_PLOT_MAX_PART = 0.5;
const LANE_PADDING_PART = 0.2;
const LANE_PADDING_MIN = 2;
const LANE_PADDING_MAX = 8;
const LANE_HIGH_ALPHA = 0.15;
const LANE_NAMES_MAX_WIDTH = 120;
const LANE_NAME_FONT_SIZE = 11;
const LANE_NAME_MIN_FONT_SIZE = 7;

// the trigger level line and the trigger point line are dragged within this
// distance (px); the tag "T" of the level line (px)
const LEVEL_HIT_DISTANCE = 4;
const LEVEL_TAG_SIZE = 14;
// out of the plot: the tag T a bit wider (with the arrow), the handle of the
// trigger point at the side of the plot (px)
const LEVEL_OUTSIDE_TAG_WIDTH = 24;
const POSITION_OUTSIDE_SIZE = 12;

// the samples of a trace that is not in the capture shown (added after it)
const EMPTY_BUFFER = new SampleBuffer();

// The readout box at the cursor is at least as wide as these (in its
// monospace font), so it doesn't jump as the digits change: a value with 6
// significant digits and a sign (formatNumber: all from 0.1 to 999999), the
// state of a pin, a time with 4 significant digits (formatTime).
const READOUT_VALUE_TEMPLATE = "-0.000000";
const READOUT_PIN_TEMPLATE = "0";
const READOUT_TIME_TEMPLATE = "t = -000.0 ms";
// the readout box: dark on the light theme, raised on the dark theme
const READOUT_BACKGROUND_LIGHT = "rgba(28, 32, 38, 0.94)";
const READOUT_BACKGROUND_DARK = "rgba(62, 68, 76, 0.96)";
const READOUT_TEXT = "#f1f3f5";
const READOUT_MUTED_TEXT = "rgba(241, 243, 245, 0.7)";

// The markers: the X markers neutral (they belong to no trace), their line
// and tag on the light and on the dark theme, the text of the tag; the area
// between them shaded (the opacity of the text color). The Y markers dotted
// in the color of their trace. A marker line is dragged within this
// distance (px). The tags in the plot have the font of the marker readout
// size times this.
const MARKER_X_COLOR_LIGHT = "#3d4552";
const MARKER_X_COLOR_DARK = "#b4bcc6";
const MARKER_X_TEXT_LIGHT = "#ffffff";
const MARKER_X_TEXT_DARK = "#16191c";
const MARKER_SHADE_ALPHA = 0.05;
// the border of the time tags of the X markers (on the plot background)
const MARKER_BORDER = "rgba(128, 128, 128, 0.5)";
const MARKER_Y_DASH = [2, 3];
const MARKER_HIT_DISTANCE = 5;
const MARKER_TAG_FONT_SCALE = 0.75;
// a marker out of the plot: only its tag at the edge, this opaque
const MARKER_OUTSIDE_ALPHA = 0.55;
// a new marker is at these parts of the time window or of the axis
const MARKER_NEW_POSITIONS = [0.3, 0.7];
// an arrow key moves the marker clicked last by this many pixels, with
// Shift by more
const MARKER_NUDGE = 1;
const MARKER_NUDGE_SHIFT = 10;

// zoom factor per wheel notch and per zoom button
const WHEEL_ZOOM = 1.25;

// the shortest time window: this many samples of the fastest trace
const MIN_VIEW_SAMPLES = 10;
const MIN_VIEW_SPAN = 1e-5;
// of the history: its times are UTC, a double has them to 0.2 us
const MIN_HISTORY_VIEW_SPAN = 1e-4;

// a mouse move shorter than this (px) is not a drag
const DRAG_THRESHOLD = 4;

// a right click this far from the line of a bookmark is on it (px)
const BOOKMARK_HIT_DISTANCE = 6;

// the ranges shown in the scales panel are updated this often (ms)
const OPTIONS_UPDATE_INTERVAL = 500;
// the trigger status is updated this often (ms)
const TRIGGER_STATUS_INTERVAL = 100;
// the measurements are made again this often (ms), less often if they take
// longer than this part of the time (many samples in the window)
const MEASURE_INTERVAL = 250;
const MEASURE_MAX_LOAD = 0.1;

interface TracePoints {
    times: number[];
    values: number[];
    // the minimum and the maximum of each pixel column (or a NaN gap)
    envelope: boolean;
}

// the lower end of a column with values that a logarithmic scale can't show
const BELOW_SCALE = -400;

// The decimal logarithms of the values for a logarithmic scale, a value that
// is not positive has none: a gap.
function toLogarithmicPoints({
    times,
    values,
    envelope
}: TracePoints): TracePoints {
    const log = (value: number) => (value > 0 ? Math.log10(value) : NaN);
    if (!envelope) {
        return { times, values: values.map(log), envelope };
    }
    const points: TracePoints = { times: [], values: [], envelope };
    let i = 0;
    while (i < values.length) {
        const isGap = isNaN(values[i]);
        if (!isGap && values[i + 1] > 0) {
            points.times.push(times[i], times[i + 1]);
            points.values.push(
                values[i] > 0 ? log(values[i]) : BELOW_SCALE,
                log(values[i + 1])
            );
        } else {
            points.times.push(times[i]);
            points.values.push(NaN);
        }
        i += isGap ? 1 : 2;
    }
    return points;
}

// a point at each sample (not at the NaN gaps)
function fillPoints(
    ctx: CanvasRenderingContext2D,
    points: TracePoints,
    timeToX: (time: number) => number,
    valueToY: (value: number) => number
) {
    ctx.beginPath();
    for (let i = 0; i < points.times.length; i++) {
        const value = points.values[i];
        if (isNaN(value)) {
            continue;
        }
        const x = timeToX(points.times[i]);
        const y = valueToY(value);
        ctx.moveTo(x + POINT_RADIUS, y);
        ctx.arc(x, y, POINT_RADIUS, 0, Math.PI * 2);
    }
    ctx.fill();
}

// The envelope of a trace (SampleBuffer.getWindowPoints): a rectangle per
// pixel column from its minimum to its maximum. Rectangles are the cheapest
// to rasterize (a line or a polygon through the columns of a fast signal has
// thousands of steep antialiased edges, too slow for a large canvas). The
// columns are on whole device pixels (no seams between them), their tops and
// bottoms exact (antialiased) and a column at least as high as the trace
// line is wide, so the envelope looks as the line drawn when the samples are
// fewer (no jump in the thickness when the zoom crosses between them). Next
// columns that don't overlap (a steep signal, a step between them) both
// reach the middle of the gap between them, as a line through the samples
// would. The columns of the same height are one rectangle.
function fillEnvelope(
    ctx: CanvasRenderingContext2D,
    points: TracePoints,
    timeToX: (time: number) => number,
    valueToY: (value: number) => number,
    ratio: number
) {
    const { times, values } = points;
    const toPixel = (value: number) => Math.round(value * ratio) / ratio;
    const minHeight = TRACE_LINE_WIDTH;

    // the columns: x, top and bottom (NaN: a gap)
    const xs: number[] = [];
    const columnTops: number[] = [];
    const columnBottoms: number[] = [];
    let i = 0;
    while (i < values.length) {
        xs.push(toPixel(timeToX(times[i])));
        if (isNaN(values[i])) {
            columnTops.push(NaN);
            columnBottoms.push(NaN);
            i++;
            continue;
        }
        let top = valueToY(values[i + 1]);
        let bottom = valueToY(values[i]);
        if (bottom - top < minHeight) {
            const middle = (top + bottom) / 2;
            top = middle - minHeight / 2;
            bottom = middle + minHeight / 2;
        }
        columnTops.push(top);
        columnBottoms.push(bottom);
        i += 2;
    }

    const n = xs.length;

    // joined to the next columns (not across a NaN gap)
    const tops: number[] = [];
    const bottoms: number[] = [];
    for (let j = 0; j < n; j++) {
        let top = columnTops[j];
        let bottom = columnBottoms[j];
        for (let k = j - 1; k <= j + 1; k += 2) {
            if (k < 0 || k >= n || isNaN(columnTops[k])) {
                continue;
            }
            if (columnBottoms[k] < columnTops[j]) {
                // the next column is above
                top = Math.min(top, (columnBottoms[k] + columnTops[j]) / 2);
            } else if (columnTops[k] > columnBottoms[j]) {
                // below
                bottom = Math.max(
                    bottom,
                    (columnTops[k] + columnBottoms[j]) / 2
                );
            }
        }
        tops.push(top);
        bottoms.push(bottom);
    }

    let left = 0;
    let right = 0;
    let top = NaN;
    let bottom = NaN;
    for (let j = 0; j <= n; j++) {
        let columnRight = 0;
        if (j < n) {
            // to the next column, the last one as wide as the one before
            columnRight =
                j + 1 < n
                    ? xs[j + 1]
                    : xs[j] + (n > 1 ? xs[j] - xs[j - 1] : 1 / ratio);
            columnRight = Math.max(columnRight, xs[j] + 1 / ratio);
            if (tops[j] === top && bottoms[j] === bottom) {
                right = columnRight;
                continue;
            }
        }
        if (!isNaN(top)) {
            ctx.fillRect(left, top, right - left, bottom - top);
        }
        if (j < n) {
            left = xs[j];
            right = columnRight;
            top = tops[j];
            bottom = bottoms[j];
        }
    }
}

// A pin of a bit field drawn in a lane of the lower plot: the bit of its
// trace, the lane from top to bottom, the y of high and of low.
interface Lane {
    trace: ScopeTrace;
    pin: ScopePin;
    top: number;
    bottom: number;
    high: number;
    low: number;
}

// a plot drawn: the axes of its values (the upper plot), or the lanes of the
// pins (the lower plot)
interface DrawnPlot {
    axes: Axis[];
    lanes: Lane[];
    top: number;
    bottom: number;
}

// 1 if the bit of the value (a sample, the ands or the ors of a column) is
// set, else 0 (also NaN)
function bitOf(value: number, bit: number) {
    return (value >> bit) & 1;
}

// The pin of the lane from the samples (BitPoints, not an envelope): steps,
// a sample holds its state until the next sample (a NaN sample is a gap), the
// high parts filled faintly; as points, the samples on a thin faint line.
function drawPinSamples(
    ctx: CanvasRenderingContext2D,
    points: BitPoints,
    lane: Lane,
    timeToX: (time: number) => number,
    asPoints: boolean
) {
    const { times, values } = points;
    const { high, low } = lane;
    const bit = lane.pin.bit;
    const n = times.length;

    // the high parts: from a high sample to the next sample that isn't
    ctx.globalAlpha = LANE_HIGH_ALPHA;
    let runStart = NaN;
    for (let i = 0; i <= n; i++) {
        const value = i < n ? values[i] : NaN;
        const isHigh = value == value && bitOf(value, bit) == 1;
        if (isHigh) {
            if (isNaN(runStart)) {
                runStart = times[i];
            }
        } else if (!isNaN(runStart)) {
            const x0 = timeToX(runStart);
            const x1 = timeToX(times[Math.min(i, n - 1)]);
            ctx.fillRect(x0, high, x1 - x0, low - high);
            runStart = NaN;
        }
    }

    // the steps
    ctx.globalAlpha = asPoints ? POINTS_LINE_ALPHA : 1;
    ctx.lineWidth = asPoints ? POINTS_LINE_WIDTH : TRACE_LINE_WIDTH;
    ctx.beginPath();
    // the y of the sample before, NaN at the start and after a gap
    let lastY = NaN;
    for (let i = 0; i < n; i++) {
        const x = timeToX(times[i]);
        if (!isNaN(lastY)) {
            ctx.lineTo(x, lastY);
        }
        const value = values[i];
        if (value != value) {
            lastY = NaN;
            continue;
        }
        const y = bitOf(value, bit) ? high : low;
        if (isNaN(lastY)) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }
        lastY = y;
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (asPoints) {
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
            const value = values[i];
            if (value != value) {
                continue;
            }
            const x = timeToX(times[i]);
            const y = bitOf(value, bit) ? high : low;
            ctx.moveTo(x + POINT_RADIUS, y);
            ctx.arc(x, y, POINT_RADIUS, 0, Math.PI * 2);
        }
        ctx.fill();
    }
}

// The pin of the lane from the pixel columns (BitPoints, an envelope), on
// whole device pixels as fillEnvelope: a column is low or high (a line as
// thick as the trace line, high filled faintly) or changes (a column from
// high to low, many edges in a pixel look as one block); an edge between a
// low and a high column. The columns of the same state are one rectangle.
function fillPinColumns(
    ctx: CanvasRenderingContext2D,
    points: BitPoints,
    lane: Lane,
    timeToX: (time: number) => number,
    ratio: number
) {
    const { times, ands, ors } = points;
    const { high, low } = lane;
    const bit = lane.pin.bit;
    const n = times.length;
    const toPixel = (value: number) => Math.round(value * ratio) / ratio;
    const half = TRACE_LINE_WIDTH / 2;

    // the state of a column: 0 low, 1 high, 2 changes, -1 a gap
    const stateOf = (j: number) =>
        isNaN(ands[j])
            ? -1
            : bitOf(ands[j], bit)
              ? 1
              : bitOf(ors[j], bit)
                ? 2
                : 0;
    const fill = (state: number, left: number, right: number) => {
        const width = right - left;
        if (state == 0) {
            ctx.fillRect(left, low - half, width, 2 * half);
        } else if (state == 1) {
            ctx.fillRect(left, high - half, width, 2 * half);
            ctx.globalAlpha = LANE_HIGH_ALPHA;
            ctx.fillRect(left, high + half, width, low - high - 2 * half);
            ctx.globalAlpha = 1;
        } else if (state == 2) {
            ctx.fillRect(left, high - half, width, low - high + 2 * half);
        }
    };

    let left = 0;
    let state = -1;
    let x = 0;
    for (let j = 0; j <= n; j++) {
        let columnState = -1;
        if (j < n) {
            x = toPixel(timeToX(times[j]));
            columnState = stateOf(j);
            if (columnState == state) {
                continue;
            }
        } else if (n > 0) {
            // the last column as wide as the one before
            const lastX = toPixel(timeToX(times[n - 1]));
            const previousX =
                n > 1 ? toPixel(timeToX(times[n - 2])) : lastX - 1 / ratio;
            x = Math.max(lastX + (lastX - previousX), lastX + 1 / ratio);
        }
        fill(state, left, x);
        if (
            (state == 0 && columnState == 1) ||
            (state == 1 && columnState == 0)
        ) {
            ctx.fillRect(x, high - half, 1 / ratio, low - high + 2 * half);
        }
        left = x;
        state = columnState;
    }
}

// where the plots and the axes were drawn, for the mouse
interface PlotLayout {
    top: number;
    bottom: number;
    axes: AxisLayout[];
}

interface AxisLayout {
    key: string;
    plot: PlotLayout;
    // the area of its tick labels
    x0: number;
    x1: number;
    // of a logarithmic scale the decimal logarithms of the values
    min: number;
    max: number;
}

interface Layout {
    plotLeft: number;
    plotRight: number;
    plotsBottom: number;
    // the lane of the events under it, undefined if there is none
    eventLane: { top: number; bottom: number } | undefined;
    window: TimeWindow;
    plots: PlotLayout[];
    axes: AxisLayout[];
    // the trigger level line (on the axis of the source): in the plot,
    // else only its tag at the top or the bottom edge; undefined if not
    // drawn
    triggerLevel:
        | { axis: AxisLayout; y: number; inside: boolean; tag: Rect }
        | undefined;
    // the trigger point line (the pre-trigger): in the plot, else only its
    // handle at the side of the plot it is (tag); undefined if not drawn
    triggerPosition:
        | { x: number; inside: boolean; side: "left" | "right"; tag: Rect }
        | undefined;
    // the markers drawn
    markers: MarkerLayout[];
    // the bottom of the names of the X markers and the time between them
    // at the top of the first plot, undefined without X markers
    markerTagsBottom?: number;
}

interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

// Where a marker was drawn: an X marker at x through the plots, a Y marker
// at y in the plot of its axis; inside the plot (else only its tag at the
// edge); its tags (dragged as the line).
interface MarkerLayout {
    id: ScopeMarkerId;
    kind: ScopeMarkerKind;
    position: number;
    inside: boolean;
    plots: PlotLayout[];
    // a Y marker: the axis of its trace
    axis: AxisLayout | undefined;
    tags: Rect[];
}

interface TimeWindow {
    start: number;
    end: number;
    span: number;
    // the time labels are relative to it: the newest sample, the stop time
    // or the trigger of the capture shown
    ref: number;
}

// in the plots (not an axis): the plot under the mouse
type Hit =
    | { kind: "axis"; axis: AxisLayout }
    | { kind: "level"; axis: AxisLayout; plot: PlotLayout }
    | { kind: "position"; plot: PlotLayout; outside: boolean }
    | { kind: "marker"; marker: MarkerLayout; plot: PlotLayout }
    | { kind: "plot"; plot: PlotLayout }
    // the lane of the events, none if there is none at the mouse
    | { kind: "events"; events: ScopeEvent[] }
    | undefined;

type Drag =
    | {
          kind: "box";
          plot: PlotLayout;
          x0: number;
          y0: number;
          x1: number;
          y1: number;
      }
    | {
          kind: "move";
          button: number;
          plot: PlotLayout;
          x0: number;
          y0: number;
          window: TimeWindow;
          ranges: Range[];
          movedTime: boolean;
          movedValues: boolean;
          before: ZoomState;
          // the window wanted, before the oldest sample
          older?: { start: number; end: number };
          // the scope was running, the drag stopped it (Esc runs it again)
          stopped: boolean;
      }
    | {
          kind: "axis";
          axis: AxisLayout;
          y0: number;
          range: Range;
          before: ZoomState;
      }
    | {
          // the trigger level line, Esc goes back to the level before
          kind: "level";
          axis: AxisLayout;
          before: number;
      }
    | {
          // the trigger point line: the seconds before the trigger at the
          // start (of the window of full seconds), Esc goes back to the
          // pre-trigger and the end of the time window before; its handle
          // out of the plot (outside): a click goes back to the trigger, a
          // drag puts the trigger at the mouse
          kind: "position";
          x0: number;
          pre0: number;
          full: number;
          before: number;
          viewEnd: number | undefined;
          outside: boolean;
          moved: boolean;
      }
    | {
          // a marker: the mouse this far from its line (px, a tag can be
          // grabbed off the line), Esc goes back to the position before
          kind: "marker";
          marker: MarkerLayout;
          offset: number;
          before: number;
      };

// the zoom before a drag, Esc goes back to it
interface ZoomState {
    axes: { [key: string]: ScopeAxisSettings };
    viewSpan: number | undefined;
    viewEnd: number | undefined;
}

// the min and the max of the values of the traces of the axis (more than
// above), undefined if there are none
function getDataRange(
    axis: Axis,
    points: Map<ScopeTrace, TracePoints>,
    above: number
) {
    let min = Infinity;
    let max = -Infinity;
    for (const trace of axis.traces) {
        const tracePoints = points.get(trace);
        if (!tracePoints) {
            continue;
        }
        for (const value of tracePoints.values) {
            if (value < min && value > above) {
                min = value;
            }
            if (value > max) {
                max = value;
            }
        }
    }
    return min > max ? undefined : { min, max };
}

// padded a bit and out to whole tick steps, so an auto range doesn't change
// at every small change of the values
function getNiceRange(min: number, max: number, ticks: number) {
    if (min == max) {
        const delta = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 0.5;
        min -= delta;
        max += delta;
    } else {
        const padding = (max - min) * 0.05;
        min -= padding;
        max += padding;
    }
    const step = getTickStep(min, max, ticks);
    return {
        min: Math.floor(min / step) * step,
        max: Math.ceil(max / step) * step
    };
}

// The range of an axis to fit to (getTargetRange): fixed or full as they are,
// auto and grow (nice) padded and out to whole steps.
interface TargetRange extends Range {
    nice: boolean;
}

// A range for the target on the grid of the primary axis of the plot: its
// ticks (a 1, 2, 5 step) on the lines of the grid, the smallest step with
// which the target fits, the target as near the middle as the ticks allow.
function alignRange(
    target: TargetRange,
    primary: Range & { step: number }
): Range & { step: number } {
    let { min, max } = target;
    if (target.nice) {
        if (min == max) {
            const delta = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 0.5;
            min -= delta;
            max += delta;
        } else {
            const padding = (max - min) * 0.05;
            min -= padding;
            max += padding;
        }
    }
    const primarySpan = primary.max - primary.min;
    // the parts of the height: a step of the grid, to its first line
    const stepPart = primary.step / primarySpan;
    const firstPart =
        (Math.ceil(primary.min / primary.step - 1e-9) * primary.step -
            primary.min) /
        primarySpan;
    let step = getStepAtLeast((max - min) * stepPart);
    for (let i = 0; i < 20; i++) {
        const span = step / stepPart;
        // the tick k * step on the first line of the grid: the range from
        // k * step - firstPart * span, the k with which the target fits
        // (from the highest k the bottom fits to the lowest the top fits),
        // the one nearest the middle
        const kHigh = Math.floor((min + firstPart * span) / step + 1e-9);
        const kLow = Math.ceil((max - span + firstPart * span) / step - 1e-9);
        if (kLow <= kHigh) {
            const kMiddle = Math.round(
                ((min + max) / 2 + firstPart * span - span / 2) / step
            );
            const k = clamp(kMiddle, kLow, kHigh);
            const alignedMin = k * step - firstPart * span;
            return { min: alignedMin, max: alignedMin + span, step };
        }
        step = getNextStep(step);
    }
    return { min, max, step: getTickStep(min, max, 1 / stepPart) };
}

// a small padlock (8 x 10 px) at x, y with the fill color
function drawLock(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x + 4, y + 4, 2.5, Math.PI, 0);
    ctx.lineTo(x + 6.5, y + 5);
    ctx.moveTo(x + 1.5, y + 5);
    ctx.lineTo(x + 1.5, y + 4);
    ctx.stroke();
    ctx.fillRect(x, y + 5, 8, 5);
    ctx.restore();
}

// the traces drawn on a canvas, again at each animation frame while the
// scope runs, and the zoom with the mouse
export class ScopeCanvas {
    container: HTMLDivElement;
    canvas: HTMLCanvasElement;
    private animationFrame: number | undefined;
    private resizeObserver: ResizeObserver;
    // drawn again at the next frame while stopped
    private needsDraw = true;
    // the cost of a frame (ms, see MAX_FRAME_LOAD) from the costs of the last
    // frames, the start of the frame drawn last
    private frameCost = 0;
    private frameCosts: number[] = [];
    private frameStart = -Infinity;
    // the mouse in the canvas (CSS pixels), undefined if outside
    private mouse: { x: number; y: number } | undefined;
    private drag: Drag | undefined;
    // the marker dragged last, the arrow keys move it (drawn
    // thicker), undefined if none
    private selectedMarker: ScopeMarkerId | undefined;
    // the markers not placed yet are placed after this draw
    private placingMarkers = false;
    private dragPointerId: number | undefined;
    // the end of the time window drawn last and the seconds of a pixel,
    // undefined if nothing was drawn
    private lastDraw: { end: number; secondsPerPixel: number } | undefined;
    // the capture of the trigger drawn last, undefined if none
    private lastDrawCapture: ScopeCapture | undefined;
    private layout: Layout | undefined;
    // the widths of the time and of the values in the readout box while it
    // is shown (they only grow), for the traces and the size of key
    private readoutWidths:
        | { key: string; header: number; value: number }
        | undefined;
    // the ranges of the "grow" axes
    private growRanges = new Map<string, Range>();

    // The steps of the grid drawn last (the seconds and the values of a
    // division): of the time, of each Y axis drawn (by its key);
    // onScaleChange is called after a draw that changed them.
    scale: { time: number; axes: Map<string, number> } = {
        time: 0,
        axes: new Map()
    };
    private scaleKey = "";
    // of the event selected in the lane
    private eventDetails: EventDetails | undefined;
    onScaleChange: (() => void) | undefined;
    // a click between the events of the history
    onEventLaneClick: ((time: number) => void) | undefined;
    // the time moved to before the oldest sample of the live view
    onContinueInHistory: ((start: number, end: number) => void) | undefined;
    private historyHint = h(
        "div",
        { className: "EezStudio_Scope_HistoryHint" },
        svgIcon(ICONS.history, 15),
        "Release to go on in the history"
    );

    constructor(
        private model: ScopeModel,
        options?: { offscreen?: boolean }
    ) {
        this.canvas = h("canvas");
        this.container = h(
            "div",
            {
                className: "EezStudio_Scope_ScopeCanvas"
            },
            this.canvas
        );
        if (!options?.offscreen) {
            if (isHistoryScopeModel(model)) {
                this.eventDetails = new EventDetails(model);
                this.container.append(this.eventDetails.element);
            } else {
                setVisible(this.historyHint, false);
                this.container.append(this.historyHint);
            }
            this.container.onpointerdown = (event: PointerEvent) =>
                this.onPointerDown(event);
            this.container.onpointermove = (event: PointerEvent) =>
                this.onPointerMove(event);
            this.container.onpointerup = (event: PointerEvent) =>
                this.onPointerUp(event);
            this.container.onpointercancel = () => this.endDrag();
            this.container.onpointerleave = () => {
                this.mouse = undefined;
                this.invalidate();
            };
            this.container.ondblclick = (event: MouseEvent) =>
                this.onDoubleClick(event);
            this.container.oncontextmenu = (event: MouseEvent) =>
                event.preventDefault();
            this.container.addEventListener(
                "wheel",
                event => this.onWheel(event),
                {
                    passive: false
                }
            );
            this.resizeObserver = new ResizeObserver(() => this.invalidate());
            this.resizeObserver.observe(this.container);
            this.animationFrame = requestAnimationFrame(this.tick);
        } else {
            this.resizeObserver = new ResizeObserver(() => {});
        }
    }

    destroy() {
        if (this.animationFrame != undefined) {
            cancelAnimationFrame(this.animationFrame);
            this.animationFrame = undefined;
        }
        this.resizeObserver.disconnect();
        document.removeEventListener("keydown", this.onKeyDown, true);
    }

    invalidate() {
        this.needsDraw = true;
    }

    private tick = () => {
        this.animationFrame = requestAnimationFrame(this.tick);
        if (this.container.clientWidth == 0) {
            // hidden
            this.needsDraw = true;
            return;
        }
        if (!this.needsDraw) {
            if (
                !isLiveScopeModel(this.model) ||
                !this.model.scopeRunning
            ) {
                return;
            }
            const capture = this.model.scopeShownCapture;
            if (capture != this.lastDrawCapture) {
                // another capture or back to the samples as they come (Auto)
            } else if (capture) {
                // the capture stays
                return;
            } else {
                // running: again when the window moved by a pixel (a long
                // span moves less than a pixel per frame)
                const lastDraw = this.lastDraw;
                if (
                    lastDraw &&
                    Math.abs(
                        this.model.getNewestSampleTime() -
                            lastDraw.end
                    ) < lastDraw.secondsPerPixel
                ) {
                    return;
                }
            }
        }
        const now = performance.now();
        if (now - this.frameStart < this.frameCost / MAX_FRAME_LOAD) {
            // too soon after the frame before: at a later frame
            return;
        }
        this.frameStart = now;
        this.needsDraw = false;
        this.draw();
        // after the tasks that waited for the frame
        scheduler.postTask(() => this.addFrameCost(performance.now() - now), {
            priority: "user-visible"
        });
    };

    private addFrameCost(cost: number) {
        const costs = this.frameCosts;
        costs.push(cost);
        if (costs.length > FRAME_COSTS) {
            costs.shift();
        }
        // the median, of an even count the smaller one
        const sorted = [...costs].sort((a, b) => a - b);
        this.frameCost = sorted[(sorted.length - 1) >> 1];
    }

    ////////////////////////////////////////////////////////////////////////////
    // zoom

    private getShownCapture(): ScopeCapture | undefined {
        return isLiveScopeModel(this.model)
            ? this.model.scopeShownCapture
            : undefined;
    }

    // the samples of the trace shown: of the capture of the trigger shown,
    // else as they come
    bufferOf(
        trace: ScopeTrace,
        capture: ScopeCapture | undefined = this.getShownCapture()
    ): ScopeBuffer {
        return capture
            ? (capture.buffers.get(trace) ?? EMPTY_BUFFER)
            : trace.buffer;
    }

    // The whole window that can be shown: the window of the capture shown
    // (the time labels from the trigger), else the span up to the newest
    // sample (running) or up to the stop time. While stopped the window can
    // be moved back to the oldest sample kept (oldest; the capture keeps a
    // whole span before its trigger, the buffers a bit more than the span).
    private getFullWindow(capture: ScopeCapture | undefined) {
        const model = this.model;
        if (model.getFullTimeWindow) {
            return model.getFullTimeWindow();
        }
        if (capture) {
            const start = capture.time - capture.pre;
            return {
                start,
                end: capture.time + capture.post,
                ref: capture.time,
                oldest: Math.min(start, this.getOldestSampleTime(capture))
            };
        }
        if (!isLiveScopeModel(model)) {
            return {
                start: 0,
                end: model.scopeSpan,
                ref: 0,
                oldest: 0
            };
        }
        const ref = model.scopeRunning
            ? model.getNewestSampleTime()
            : model.scopeStopTime;
        const start = ref - model.scopeSpan;
        return {
            start,
            end: ref,
            ref,
            oldest: model.scopeRunning
                ? start
                : Math.min(start, this.getOldestSampleTime(undefined))
        };
    }

    // the time of the oldest sample of the traces shown, Infinity if none
    private getOldestSampleTime(capture: ScopeCapture | undefined) {
        let oldest = Infinity;
        for (const trace of this.model.traces) {
            const buffer = this.bufferOf(trace, capture);
            if (!trace.hidden && buffer.size > 0) {
                oldest = Math.min(oldest, buffer.getOldestTime());
            }
        }
        return oldest;
    }

    // The time window shown: the whole window or its zoom. The zoom ends at
    // the end set while stopped, else at the newest sample (running) or the
    // stop time; in a capture it keeps the trigger at its place.
    getTimeWindow(
        capture: ScopeCapture | undefined = this.getShownCapture()
    ): TimeWindow {
        const model = this.model;
        const window = this.getFullWindow(capture);
        const full = window.end - window.start;
        const span = Math.min(model.scopeViewSpan ?? full, full);
        let end = window.end;
        if (model.scopeViewEnd != undefined) {
            end = model.scopeViewEnd;
        } else if (capture) {
            end = capture.time + span * (capture.post / full);
        }
        end = clamp(end, window.oldest + span, window.end);
        return { start: end - span, end, span, ref: window.ref };
    }

    private getMinViewSpan() {
        if (isHistoryScopeModel(this.model)) {
            // the shorter it is, the more detail is loaded
            return MIN_HISTORY_VIEW_SPAN;
        }
        let period = 0;
        for (const trace of this.model.traces) {
            const tracePeriod = this.bufferOf(trace).period;
            if (tracePeriod > 0 && (period == 0 || tracePeriod < period)) {
                period = tracePeriod;
            }
        }
        const span = period * MIN_VIEW_SAMPLES;
        return getXAxis(this.model).isTime
            ? Math.max(MIN_VIEW_SPAN, span)
            : span;
    }

    // A time window of span seconds ending at end (while stopped), no
    // zoom if it is the whole window at its place. The whole span moved to
    // older samples keeps its end.
    private setTimeWindow(span: number, end: number | undefined) {
        const model = this.model;
        const window = this.getFullWindow(this.getShownCapture());
        const full = window.end - window.start;
        span = clamp(span, this.getMinViewSpan(), full);
        if (span >= full * 0.999) {
            span = full;
        }
        if (end != undefined) {
            end = clamp(end, window.oldest + span, window.end);
        }
        if (
            span == full &&
            (end == undefined || end >= window.end - full * 1e-6)
        ) {
            model.setScopeView(undefined, undefined);
            return;
        }
        model.setScopeView(span, end);
    }

    // factor < 1 zooms in; the time at the anchor stays where it is (while
    // running the window ends at the newest sample)
    zoomTime(factor: number, anchor?: number) {
        const timeWindow = this.getTimeWindow();
        const span = timeWindow.span * factor;
        const full = this.getFullWindow(this.getShownCapture());
        const running =
            isLiveScopeModel(this.model) &&
            this.model.scopeRunning;
        if (running || span >= (full.end - full.start) * 0.999) {
            // (zoomed out to the whole span: at its place)
            this.setTimeWindow(span, undefined);
            return;
        }
        if (anchor == undefined) {
            anchor = (timeWindow.start + timeWindow.end) / 2;
        }
        const position = (anchor - timeWindow.start) / timeWindow.span;
        this.setTimeWindow(span, anchor - position * span + span);
    }

    // on a logarithmic scale the places of the values are their logarithms
    private toScale(value: number) {
        return this.model.isLogarithmicY
            ? value > 0
                ? Math.log10(value)
                : NaN
            : value;
    }

    private fromScale(place: number) {
        return this.model.isLogarithmicY ? Math.pow(10, place) : place;
    }

    // a fixed scale (of places)
    private setAxisRange(axis: AxisLayout, min: number, max: number) {
        this.model.setScopeAxis(axis.key, {
            mode: "fixed",
            min: this.fromScale(min),
            max: this.fromScale(max)
        });
    }

    private zoomAxis(axis: AxisLayout, factor: number, anchor: number) {
        this.setAxisRange(
            axis,
            anchor - (anchor - axis.min) * factor,
            anchor + (axis.max - anchor) * factor
        );
    }

    resetZoom() {
        this.model.setScopeView(undefined, undefined);
        this.model.resetScopeAxes();
        this.growRanges.clear();
    }

    restartGrow(key: string) {
        this.growRanges.delete(key);
        this.invalidate();
    }

    // the range drawn last, undefined if the axis is not drawn
    getAxisRange(key: string): Range | undefined {
        const axis = this.layout?.axes.find(axis => axis.key == key);
        return axis
            ? { min: this.fromScale(axis.min), max: this.fromScale(axis.max) }
            : undefined;
    }

    ////////////////////////////////////////////////////////////////////////////
    // mouse

    private getMousePosition(event: MouseEvent) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    // The thing under the mouse: a tag of a marker, an axis, a marker line,
    // the trigger level line, the trigger point line or a plot.
    private hitTest(x: number, y: number): Hit {
        const layout = this.layout;
        if (!layout) {
            return undefined;
        }
        const lane = layout.eventLane;
        if (lane && y >= lane.top && y < lane.bottom) {
            const events = this.getEventsAt(x, EVENT_HIT_DISTANCE);
            return x >= layout.plotLeft && x <= layout.plotRight
                ? { kind: "events", events }
                : undefined;
        }
        // the plot under the mouse
        const plot =
            x >= layout.plotLeft && x <= layout.plotRight
                ? layout.plots.find(plot => y >= plot.top && y <= plot.bottom)
                : undefined;
        // the tags drawn last are on top
        for (let i = layout.markers.length - 1; i >= 0; i--) {
            const marker = layout.markers[i];
            const tag = marker.tags.find(tag => inRect(tag, x, y));
            if (tag) {
                return {
                    kind: "marker",
                    marker,
                    plot: plot ?? marker.plots[0]
                };
            }
        }
        // the tag T of the trigger level, the handle of the trigger point
        // out of the plot
        const level = layout.triggerLevel;
        if (level && inRect(level.tag, x, y)) {
            return { kind: "level", axis: level.axis, plot: level.axis.plot };
        }
        const position = layout.triggerPosition;
        if (position && !position.inside && inRect(position.tag, x, y)) {
            return {
                kind: "position",
                plot: plot ?? layout.plots[0],
                outside: true
            };
        }
        for (const axis of layout.axes) {
            if (
                x >= axis.x0 &&
                x < axis.x1 &&
                y >= axis.plot.top &&
                y <= axis.plot.bottom
            ) {
                return { kind: "axis", axis };
            }
        }
        if (!plot) {
            return undefined;
        }
        // the nearest marker line
        let nearest: MarkerLayout | undefined;
        let nearestDistance = MARKER_HIT_DISTANCE;
        for (const marker of layout.markers) {
            if (!marker.inside || !marker.plots.includes(plot)) {
                continue;
            }
            const distance = Math.abs(
                (marker.kind == "x" ? x : y) - marker.position
            );
            if (distance <= nearestDistance) {
                nearest = marker;
                nearestDistance = distance;
            }
        }
        if (nearest) {
            return { kind: "marker", marker: nearest, plot };
        }
        if (
            level &&
            level.inside &&
            level.axis.plot == plot &&
            Math.abs(y - level.y) <= LEVEL_HIT_DISTANCE
        ) {
            return { kind: "level", axis: level.axis, plot };
        }
        if (
            position &&
            position.inside &&
            Math.abs(x - position.x) <= LEVEL_HIT_DISTANCE
        ) {
            return { kind: "position", plot, outside: false };
        }
        return { kind: "plot", plot };
    }

    private xToTime(x: number) {
        const layout = this.layout!;
        const { start, span } = layout.window;
        return (
            start +
            ((x - layout.plotLeft) / (layout.plotRight - layout.plotLeft)) *
                span
        );
    }

    // the place on the scale of the axis
    private yToScale(
        axis: { min: number; max: number },
        plot: PlotLayout,
        y: number
    ) {
        return (
            axis.min +
            ((plot.bottom - y) / (plot.bottom - plot.top)) *
                (axis.max - axis.min)
        );
    }

    private yToValue(axis: Range, plot: PlotLayout, y: number) {
        return this.fromScale(this.yToScale(axis, plot, y));
    }

    private onPointerDown(event: PointerEvent) {
        const { x, y } = this.getMousePosition(event);
        const hit = this.hitTest(x, y);
        if (!hit) {
            return;
        }
        if (hit.kind == "events") {
            if (isHistoryScopeModel(this.model) && event.button == 0) {
                const selected = this.model.selectedEvent;
                if (hit.events.length == 0 && !selected) {
                    this.onEventLaneClick?.(this.xToTime(x));
                } else {
                    this.model.selectEvent(
                        selected && hit.events.includes(selected)
                            ? undefined
                            : hit.events[0]
                    );
                }
                event.preventDefault();
            }
            return;
        }
        if (hit.kind == "axis") {
            this.drag = {
                kind: "axis",
                axis: hit.axis,
                y0: y,
                range: { min: hit.axis.min, max: hit.axis.max },
                before: this.getZoomState()
            };
            // a marker with the left button, else as the plot; a marker out
            // of the plot goes to the mouse at the first move
        } else if (
            hit.kind == "marker" &&
            event.button == 0 &&
            !event.shiftKey
        ) {
            const marker = hit.marker;
            this.drag = {
                kind: "marker",
                marker,
                offset: marker.inside
                    ? (marker.kind == "x" ? x : y) - marker.position
                    : 0,
                before: this.model.settings.scopeMarkerPositions[
                    marker.id
                ]
            };
            this.selectedMarker = marker.id;
            // the level line with the left button, else as the plot
        } else if (
            hit.kind == "level" &&
            event.button == 0 &&
            !event.shiftKey &&
            isLiveScopeModel(this.model)
        ) {
            this.drag = {
                kind: "level",
                axis: hit.axis,
                before: this.model.settings.scopeTriggerLevel
            };
        } else if (
            hit.kind == "position" &&
            event.button == 0 &&
            !event.shiftKey &&
            isLiveScopeModel(this.model)
        ) {
            const model = this.model;
            const position = model.settings.scopeTriggerPosition;
            const capture = model.scopeShownCapture;
            const full = capture
                ? capture.pre + capture.post
                : model.scopeSpan;
            this.drag = {
                kind: "position",
                x0: x,
                pre0: capture ? capture.pre : full * position,
                full,
                before: position,
                viewEnd: model.scopeViewEnd,
                outside: hit.outside,
                moved: false
            };
            // the window follows the trigger (not a place moved to while
            // stopped), so the line follows the mouse; out of the plot at
            // the first move (or the release)
            if (!hit.outside && model.scopeViewEnd != undefined) {
                model.setScopeView(
                    model.scopeViewSpan,
                    undefined
                );
            }
        } else if (event.shiftKey || event.button == 1 || event.button == 2) {
            const plot = hit.plot;
            this.drag = {
                // (a hit on a line moves the plot too)
                kind: "move",
                button: event.button,
                plot,
                x0: x,
                y0: y,
                window: this.getTimeWindow(),
                ranges: plot.axes.map(axis => ({
                    min: axis.min,
                    max: axis.max
                })),
                movedTime: false,
                movedValues: false,
                before: this.getZoomState(),
                stopped: false
            };
        } else if (event.button == 0 && hit.kind == "plot") {
            this.drag = {
                kind: "box",
                plot: hit.plot,
                x0: x,
                y0: y,
                x1: x,
                y1: y
            };
        } else {
            return;
        }
        // the drag continues outside the canvas
        this.dragPointerId = event.pointerId;
        try {
            this.container.setPointerCapture(event.pointerId);
        } catch (err) {
            // not an active pointer
        }
        document.addEventListener("keydown", this.onKeyDown, true);
        event.preventDefault();
        this.invalidate();
    }

    private getZoomState(): ZoomState {
        const model = this.model;
        return {
            axes: model.settings.scopeAxes,
            viewSpan: model.scopeViewSpan,
            viewEnd: model.scopeViewEnd
        };
    }

    // the drag ended or was canceled
    private endDrag() {
        this.drag = undefined;
        document.removeEventListener("keydown", this.onKeyDown, true);
        if (
            this.dragPointerId != undefined &&
            this.container.hasPointerCapture(this.dragPointerId)
        ) {
            this.container.releasePointerCapture(this.dragPointerId);
        }
        this.dragPointerId = undefined;
        this.container.style.cursor = "";
        setVisible(this.historyHint, false);
        this.invalidate();
    }

    // Esc cancels the drag: no box zoom, the moves go back
    private onKeyDown = (event: KeyboardEvent) => {
        const drag = this.drag;
        if (event.key != "Escape" || !drag) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.endDrag();
        if (drag.kind == "level") {
            if (isLiveScopeModel(this.model)) {
                this.model.setScopeTriggerLevel(drag.before);
            }
        } else if (drag.kind == "marker") {
            this.model.setScopeMarkerPositions({
                [drag.marker.id]: drag.before
            });
        } else if (drag.kind == "position") {
            if (isLiveScopeModel(this.model)) {
                this.model.setScopeTriggerPosition(drag.before);
            }
            this.model.setScopeView(
                this.model.scopeViewSpan,
                drag.viewEnd
            );
        } else if (drag.kind != "box") {
            this.model.setScopeAxes(drag.before.axes);
            if (
                drag.kind == "move" &&
                drag.stopped &&
                isLiveScopeModel(this.model)
            ) {
                this.model.setScopeRunning(true);
            }
            this.model.setScopeView(
                drag.before.viewSpan,
                drag.before.viewEnd
            );
        }
    };

    private onPointerMove(event: PointerEvent) {
        const { x, y } = this.getMousePosition(event);
        this.mouse = { x, y };
        // the readout follows the mouse
        this.invalidate();

        const drag = this.drag;
        if (!drag) {
            const hit = this.hitTest(x, y);
            this.container.style.cursor =
                hit?.kind == "axis" || hit?.kind == "level"
                    ? "ns-resize"
                    : hit?.kind == "position"
                      ? "ew-resize"
                      : hit?.kind == "marker"
                        ? hit.marker.kind == "x"
                            ? "ew-resize"
                            : "ns-resize"
                        : hit?.kind == "plot"
                          ? "crosshair"
                          : hit?.kind == "events"
                            ? hit.events.length > 0
                                ? "pointer"
                                : "copy"
                            : "";
            const title =
                hit?.kind == "events" && hit.events.length == 0
                    ? "Click to add a bookmark here"
                    : "";
            if (this.container.title != title) {
                this.container.title = title;
            }
            return;
        }
        this.invalidate();

        if (drag.kind == "marker") {
            this.moveMarker(
                drag.marker,
                (drag.marker.kind == "x" ? x : y) - drag.offset
            );
        } else if (drag.kind == "box") {
            drag.x1 = x;
            drag.y1 = y;
        } else if (drag.kind == "position") {
            // the trigger is at pre / full of the plot width (also zoomed,
            // see getTimeWindow)
            const layout = this.layout!;
            const width = layout.plotRight - layout.plotLeft;
            const model = this.model;
            if (isLiveScopeModel(model)) {
                if (!drag.outside) {
                    const pre =
                        drag.pre0 + ((x - drag.x0) / width) * drag.full;
                    model.setScopeTriggerPosition(pre / drag.full);
                } else if (
                    drag.moved ||
                    Math.abs(x - drag.x0) > DRAG_THRESHOLD
                ) {
                    // the handle out of the plot: the window goes to the
                    // trigger, the trigger to the mouse
                    if (!drag.moved) {
                        drag.moved = true;
                        model.setScopeView(
                            model.scopeViewSpan,
                            undefined
                        );
                    }
                    model.setScopeTriggerPosition(
                        (x - layout.plotLeft) / width
                    );
                }
            }
        } else if (drag.kind == "level") {
            // in the plot (a tag out of it comes to the mouse)
            const plot = drag.axis.plot;
            if (isLiveScopeModel(this.model)) {
                this.model.setScopeTriggerLevel(
                    this.yToValue(
                        drag.axis,
                        plot,
                        clamp(y, plot.top, plot.bottom)
                    )
                );
            }
        } else if (drag.kind == "axis") {
            const height = drag.axis.plot.bottom - drag.axis.plot.top;
            const delta =
                ((y - drag.y0) / height) * (drag.range.max - drag.range.min);
            this.setAxisRange(
                drag.axis,
                drag.range.min + delta,
                drag.range.max + delta
            );
        } else {
            this.container.style.cursor = "grabbing";
            const layout = this.layout!;
            // The time; while running (the window ends at the newest
            // sample) a drag mostly to the side stops the scope first, as
            // the box zoom does, not one that moved the values first.
            const model = this.model;
            const live = isLiveScopeModel(model)
                ? model
                : undefined;
            const dx = Math.abs(x - drag.x0);
            if (
                !drag.movedTime &&
                dx > DRAG_THRESHOLD &&
                (!live?.scopeRunning ||
                    (!drag.movedValues && dx > Math.abs(y - drag.y0)))
            ) {
                drag.movedTime = true;
                if (live?.scopeRunning) {
                    live.setScopeRunning(false);
                    drag.stopped = true;
                    // from the window as stopped
                    drag.window = this.getTimeWindow();
                    drag.x0 = x;
                }
            }
            if (drag.movedTime) {
                const dt =
                    ((drag.x0 - x) / (layout.plotRight - layout.plotLeft)) *
                    drag.window.span;
                const end = drag.window.end + dt;
                this.setTimeWindow(drag.window.span, end);
                const start = end - drag.window.span;
                const { oldest } = this.getFullWindow(this.getShownCapture());
                drag.older =
                    this.onContinueInHistory &&
                    start < oldest - HISTORY_PULL * drag.window.span
                        ? { start, end }
                        : undefined;
                setVisible(this.historyHint, drag.older != undefined);
            }
            if (drag.movedValues || Math.abs(y - drag.y0) > DRAG_THRESHOLD) {
                drag.movedValues = true;
                const height = drag.plot.bottom - drag.plot.top;
                drag.plot.axes.forEach((axis, i) => {
                    const range = drag.ranges[i];
                    const delta =
                        ((y - drag.y0) / height) * (range.max - range.min);
                    this.setAxisRange(
                        axis,
                        range.min + delta,
                        range.max + delta
                    );
                });
            }
        }
    }

    private onPointerUp(event: PointerEvent) {
        const drag = this.drag;
        if (!drag) {
            return;
        }
        this.endDrag();
        if (drag.kind == "position" && drag.outside && !drag.moved) {
            // a click on the handle out of the plot: back to the trigger
            this.model.setScopeView(
                this.model.scopeViewSpan,
                undefined
            );
        }
        if (drag.kind == "move" && drag.older) {
            this.onContinueInHistory?.(drag.older.start, drag.older.end);
        }
        if (
            drag.kind == "move" &&
            drag.button == 2 &&
            !drag.movedTime &&
            !drag.movedValues
        ) {
            this.onRightClick(event);
        }
        if (drag.kind != "box") {
            return;
        }

        const layout = this.layout!;
        const plot = drag.plot;
        const dx = Math.abs(drag.x1 - drag.x0);
        const dy = Math.abs(drag.y1 - drag.y0);

        if (dx > DRAG_THRESHOLD) {
            const x0 = clamp(
                Math.min(drag.x0, drag.x1),
                layout.plotLeft,
                layout.plotRight
            );
            const x1 = clamp(
                Math.max(drag.x0, drag.x1),
                layout.plotLeft,
                layout.plotRight
            );
            const t0 = this.xToTime(x0);
            const t1 = this.xToTime(x1);
            // a part of the past: the scope stops
            if (
                isLiveScopeModel(this.model) &&
                this.model.scopeRunning
            ) {
                this.model.setScopeRunning(false);
            }
            this.setTimeWindow(t1 - t0, t1);
        }

        if (dy > DRAG_THRESHOLD) {
            const y0 = clamp(Math.min(drag.y0, drag.y1), plot.top, plot.bottom);
            const y1 = clamp(Math.max(drag.y0, drag.y1), plot.top, plot.bottom);
            for (const axis of plot.axes) {
                const max = this.yToScale(axis, plot, y0);
                const min = this.yToScale(axis, plot, y1);
                if (max > min) {
                    this.setAxisRange(axis, min, max);
                }
            }
        }
    }

    // of a DLOG file: what can be done at the mouse, or with the bookmark there
    private onRightClick(event: PointerEvent) {
        const { layout, model } = this;
        if (!layout || !isEditableScopeModel(model)) {
            return;
        }
        const { ref } = layout.window;
        const { x } = this.getMousePosition(event);
        const value = this.xToTime(x) - ref;
        const tolerance = Math.abs(
            this.xToTime(x + BOOKMARK_HIT_DISTANCE) - this.xToTime(x)
        );
        const getDistance = (bookmark: ScopeBookmark) =>
            Math.abs(bookmark.value - value);
        const near = model.bookmarks
            .filter(bookmark => getDistance(bookmark) <= tolerance)
            .sort((a, b) => getDistance(a) - getDistance(b))[0];
        showPlotMenu(model, { x: event.clientX, y: event.clientY }, value, near);
    }

    // On an axis its default scale, in a plot (also on a marker) the zoom is
    // reset; the markers stay.
    private onDoubleClick(event: MouseEvent) {
        const { x, y } = this.getMousePosition(event);
        const hit = this.hitTest(x, y);
        if (hit?.kind == "axis") {
            this.model.resetScopeAxes([hit.axis.key]);
            this.growRanges.delete(hit.axis.key);
        } else if (hit && hit.kind != "events") {
            this.resetZoom();
        }
    }

    // The marker to the position in the plot (x of an X marker, y of a Y
    // marker), inside the plot. An X marker goes to the sample of the trace
    // of the Y markers there if its samples are drawn as points.
    private moveMarker(marker: MarkerLayout, position: number) {
        const layout = this.layout;
        if (!layout) {
            return;
        }
        const model = this.model;
        if (marker.kind == "x") {
            let time = this.xToTime(
                clamp(position, layout.plotLeft, layout.plotRight)
            );
            const snap = this.getMarkerSnap();
            const sample = snap?.buffer.getSampleAt(time, false);
            if (
                sample &&
                sample.time >= layout.window.start &&
                sample.time <= layout.window.end
            ) {
                time = sample.time;
            }
            model.setScopeMarkerPositions({
                [marker.id]: time - layout.window.ref
            });
        } else if (marker.axis) {
            const plot = marker.axis.plot;
            model.setScopeMarkerPositions({
                [marker.id]: this.yToValue(
                    marker.axis,
                    plot,
                    clamp(position, plot.top, plot.bottom)
                )
            });
        }
    }

    // The X markers go to the samples of the trace of the Y markers when
    // they are drawn as points: its samples and their spacing (px);
    // undefined if they don't.
    private getMarkerSnap() {
        const layout = this.layout;
        const trace = this.model.scopeMarkerTrace;
        if (!layout || !trace || trace.hidden) {
            return undefined;
        }
        const buffer = this.bufferOf(trace, this.lastDrawCapture);
        const spacing =
            (buffer.period / layout.window.span) *
            (layout.plotRight - layout.plotLeft);
        return spacing >= POINTS_MIN_SPACING ? { buffer, spacing } : undefined;
    }

    // The X or the Y markers shown or not. Shown, the markers out of the
    // plot (or not placed yet) come into it, see getMarkerPlacement.
    setMarkersShown(kind: ScopeMarkerKind, shown: boolean) {
        const ids: ScopeMarkerId[] = kind == "x" ? ["x1", "x2"] : ["y1", "y2"];
        if (
            !shown &&
            this.selectedMarker &&
            ids.includes(this.selectedMarker)
        ) {
            this.selectedMarker = undefined;
        }
        this.model.setScopeMarkersShown(
            kind,
            shown,
            shown ? this.getMarkerPlacement(kind) : {}
        );
    }

    // New positions of the X or the Y markers if one of them is out of the
    // plot or not placed yet (NaN): at MARKER_NEW_POSITIONS of the time
    // window or of the axis of their trace (as drawn last, else the range of
    // the trace), rounded to a tenth of a division; none if they are in the
    // plot or there is no range for them. One in the plot stays where it is
    // when the other one is not placed yet.
    private getMarkerPlacement(
        kind: ScopeMarkerKind
    ): Partial<ScopeMarkerPositions> {
        const model = this.model;
        const current = model.settings.scopeMarkerPositions;
        const ids: ScopeMarkerId[] = kind == "x" ? ["x1", "x2"] : ["y1", "y2"];
        // the range of the positions in the plot (an X marker relative to
        // the time labels), the step of the grid
        let range: (Range & { step: number }) | undefined;
        const window = this.getTimeWindow();
        if (kind == "x") {
            range = {
                min: window.start - window.ref,
                max: window.end - window.ref,
                step: this.scale.time
            };
        } else {
            const trace = model.scopeMarkerTrace;
            if (trace) {
                const key = getAxisKey(trace);
                const axisRange = this.getAxisRange(key);
                const traceRange =
                    trace.fullRange ??
                    this.bufferOf(trace).getRange(window.start, window.end);
                if (axisRange) {
                    range = {
                        ...axisRange,
                        step: this.scale.axes.get(key) ?? 0
                    };
                } else if (traceRange && traceRange.max > traceRange.min) {
                    range = {
                        ...traceRange,
                        step: getTickStep(traceRange.min, traceRange.max, 5)
                    };
                }
            }
        }
        const positions: Partial<ScopeMarkerPositions> = {};
        if (!range) {
            return positions;
        }
        const { min: rangeMin, max: rangeMax } = range;
        const isInside = (id: ScopeMarkerId) =>
            current[id] >= rangeMin && current[id] <= rangeMax;
        if (ids.every(isInside)) {
            return positions;
        }
        const isKept = (id: ScopeMarkerId, i: number) =>
            isInside(id) && !isFinite(current[ids[1 - i]]);
        const round = range.step > 0 ? range.step / 10 : 0;
        const isLogarithmic = kind == "y" && this.model.isLogarithmicY;
        const toPlace = (value: number) =>
            isLogarithmic ? this.toScale(value) : value;
        const min = toPlace(range.min);
        const max = toPlace(range.max);
        ids.forEach((id, i) => {
            if (isKept(id, i)) {
                return;
            }
            const place = min + (max - min) * MARKER_NEW_POSITIONS[i];
            const value = isLogarithmic ? this.fromScale(place) : place;
            positions[id] = isLogarithmic
                ? +value.toPrecision(3)
                : round > 0
                  ? +(Math.round(value / round) * round).toPrecision(15)
                  : value;
        });
        return positions;
    }

    // The markers shown but not placed yet (the Y markers shown before
    // there was a trace for them) are placed after the draw that has a
    // place for them. Not when one of the two is placed: a DLOG file of BB3+
    // can have only one.
    private placeUnplacedMarkers() {
        if (this.placingMarkers) {
            return;
        }
        const settings = this.model.settings;
        const positions = settings.scopeMarkerPositions;
        const kinds = (["x", "y"] as const).filter(
            kind =>
                (kind == "x"
                    ? settings.scopeMarkersX
                    : settings.scopeMarkersY) &&
                (kind == "x"
                    ? !isFinite(positions.x1) && !isFinite(positions.x2)
                    : !isFinite(positions.y1) && !isFinite(positions.y2))
        );
        if (kinds.length == 0) {
            return;
        }
        this.placingMarkers = true;
        setTimeout(() => {
            this.placingMarkers = false;
            const placement: Partial<ScopeMarkerPositions> = {};
            for (const kind of kinds) {
                Object.assign(placement, this.getMarkerPlacement(kind));
            }
            if (Object.keys(placement).length > 0) {
                this.model.setScopeMarkerPositions(placement);
            }
        });
    }

    // An arrow key moves the marker dragged last by a pixel (with
    // Shift by more), an X marker on the samples by a sample: left and right
    // an X marker, up and down a Y marker. True if it did.
    nudgeMarker(event: KeyboardEvent) {
        const layout = this.layout;
        const marker = layout?.markers.find(
            marker => marker.id == this.selectedMarker
        );
        if (!layout || !marker || !marker.inside) {
            return false;
        }
        const pixels =
            (marker.kind == "x" ? this.getMarkerSnap()?.spacing : undefined) ??
            1;
        const step =
            (event.shiftKey ? MARKER_NUDGE_SHIFT : MARKER_NUDGE) * pixels;
        const delta =
            marker.kind == "x"
                ? event.key == "ArrowLeft"
                    ? -step
                    : event.key == "ArrowRight"
                      ? step
                      : 0
                : event.key == "ArrowUp"
                  ? -step
                  : event.key == "ArrowDown"
                    ? step
                    : 0;
        if (delta == 0) {
            return false;
        }
        this.moveMarker(marker, marker.position + delta);
        return true;
    }

    private onWheel(event: WheelEvent) {
        const { x, y } = this.getMousePosition(event);
        const hit = this.hitTest(x, y);
        if (!hit) {
            return;
        }
        event.preventDefault();

        // lines or pages to pixels
        const delta =
            event.deltaY *
            (event.deltaMode == 1 ? 33 : event.deltaMode == 2 ? 300 : 1);
        const factor = Math.pow(WHEEL_ZOOM, delta / 100);

        if (hit.kind == "axis") {
            this.zoomAxis(
                hit.axis,
                factor,
                this.yToScale(hit.axis, hit.axis.plot, y)
            );
        } else if (
            (event.ctrlKey || event.metaKey) &&
            hit.kind != "events"
        ) {
            const plot = hit.plot;
            for (const axis of plot.axes) {
                this.zoomAxis(axis, factor, this.yToScale(axis, plot, y));
            }
        } else {
            this.zoomTime(factor, this.xToTime(x));
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // drawing

    // The range of the axis by its settings and its step of the ticks for
    // about ticks of them; on the grid of the primary axis of the plot if
    // it is given (see alignRange), not a fixed scale.
    private computeAxisRange(
        axis: Axis,
        points: Map<ScopeTrace, TracePoints>,
        ticks: number,
        primary: (Range & { step: number }) | undefined
    ): Range & { step: number } {
        const target = this.getTargetRange(axis, points);
        if (this.model.isLogarithmicY) {
            const { min, max } = target.nice
                ? getLogarithmicRange(target.min, target.max)
                : target;
            // (its divisions are not of the same values)
            return { min, max, step: 0 };
        }
        if (
            primary &&
            this.model.getScopeAxis(axis.key).mode != "fixed"
        ) {
            return alignRange(target, primary);
        }
        const range = target.nice
            ? getNiceRange(target.min, target.max, ticks)
            : target;
        return {
            min: range.min,
            max: range.max,
            step: getTickStep(range.min, range.max, ticks)
        };
    }

    // the range the axis fits to by its settings (see TargetRange)
    private getTargetRange(
        axis: Axis,
        points: Map<ScopeTrace, TracePoints>
    ): TargetRange {
        const settings = this.model.getScopeAxis(axis.key);
        const { isLogarithmicY } = this.model;
        if (settings.mode == "fixed") {
            const min = this.toScale(settings.min);
            const max = this.toScale(settings.max);
            if (min < max) {
                return { min, max, nice: false };
            }
            // (nothing is at 0 on a logarithmic scale: auto)
        }

        if (settings.mode == "full") {
            const fullValues = getFullRange(axis);
            const full = fullValues && {
                min: this.toScale(fullValues.min),
                max: this.toScale(fullValues.max)
            };
            if (full && full.min < full.max) {
                // a bit more, the values at the ends are not on the frame
                const padding = (full.max - full.min) * 0.03;
                return {
                    min: full.min - padding,
                    max: full.max + padding,
                    nice: false
                };
            }
            // not known: auto
        }

        let range = getDataRange(
            axis,
            points,
            isLogarithmicY ? BELOW_SCALE : -Infinity
        );
        if (settings.mode == "grow") {
            const grown = this.growRanges.get(axis.key);
            if (grown) {
                range = range
                    ? {
                          min: Math.min(range.min, grown.min),
                          max: Math.max(range.max, grown.max)
                      }
                    : grown;
            }
            if (range) {
                this.growRanges.set(axis.key, range);
            }
        }

        let { min, max } = range ?? { min: 0, max: 1 };
        if (settings.includeZero && !isLogarithmicY) {
            min = Math.min(min, 0);
            max = Math.max(max, 0);
        }
        return { min, max, nice: true };
    }

    draw() {
        const container = this.container;
        const canvas = this.canvas;

        const width = container.clientWidth;
        const height = container.clientHeight;
        const ratio = window.devicePixelRatio || 1;
        if (
            canvas.width != Math.round(width * ratio) ||
            canvas.height != Math.round(height * ratio)
        ) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            canvas.style.width = width + "px";
            canvas.style.height = height + "px";
        }

        const ctx = canvas.getContext("2d")!;
        const style = getComputedStyle(container);
        const textColor = style.color;
        const mutedColor =
            style.getPropertyValue("--scope-muted").trim() || textColor;
        const gridColor = style.getPropertyValue("--scope-grid") || "#8884";

        this.renderToContext(
            ctx,
            width,
            height,
            ratio,
            { textColor, mutedColor, gridColor },
            { showOverlays: true }
        );
    }

    renderToContext(
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        ratio: number,
        colors: {
            backgroundColor?: string;
            textColor: string;
            mutedColor: string;
            gridColor: string;
        },
        options?: { showOverlays?: boolean }
    ) {
        const showOverlays = options?.showOverlays !== false;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        if (colors.backgroundColor) {
            ctx.fillStyle = colors.backgroundColor;
            ctx.fillRect(0, 0, width, height);
        } else {
            ctx.clearRect(0, 0, width, height);
        }

        const { textColor, mutedColor, gridColor } = colors;
        ctx.font = FONT;

        const model = this.model;
        const live = isLiveScopeModel(model)
            ? model
            : undefined;
        const history = isHistoryScopeModel(model)
            ? model
            : undefined;
        // the capture of the trigger shown in this frame
        const capture = live?.scopeShownCapture;
        if (showOverlays) {
            this.lastDrawCapture = capture;
        }
        const timeWindow = this.getTimeWindow(capture);
        const { start, end, span } = timeWindow;

        const allAxes = getAxes(model.traces);
        const axes = allAxes.filter(axis => axis.key != "bits");
        const bitsAxis = allAxes.find(axis => axis.key == "bits");
        const traces = allAxes.flatMap(axis => axis.traces);
        // the pins drawn of the bit fields, a lane each
        const lanePins = (bitsAxis?.traces ?? []).flatMap(trace =>
            trace.shownPins.map(pin => ({ trace, pin }))
        );

        // the sides of the Y axes (chosen, else alternating); the names of
        // the lanes left of the plot
        const sides = new Map(
            axes.map((axis, i) => [axis, getAxisSide(model, axis.key, i)])
        );
        // the axes of each upper plot
        const plotAxes =
            model.settings.scopeUnitLanes && axes.length > 0
                ? axes.map(axis => [axis])
                : [axes];
        const countOnSide = (side: string) =>
            Math.max(
                ...plotAxes.map(
                    axes => axes.filter(axis => sides.get(axis) == side).length
                )
            );
        const leftAxes = countOnSide("left");
        const rightAxes = countOnSide("right");
        const laneNamesWidth =
            lanePins.length > 0
                ? clamp(
                      Math.ceil(
                          Math.max(
                              ...lanePins.map(
                                  ({ pin }) => ctx.measureText(pin.name).width
                              )
                          )
                      ) + 14,
                      AXIS_WIDTH,
                      LANE_NAMES_MAX_WIDTH
                  )
                : 0;
        const plotLeft = Math.max(
            leftAxes > 0 || axes.length == 0
                ? Math.max(1, leftAxes) * AXIS_WIDTH
                : LEFT_MARGIN,
            laneNamesWidth
        );
        const plotRight =
            width - (rightAxes > 0 ? rightAxes * AXIS_WIDTH : RIGHT_MARGIN);
        const plotWidth = plotRight - plotLeft;
        if (plotWidth < 20 || height < 60) {
            this.layout = undefined;
            this.lastDraw = undefined;
            return;
        }

        // the lower plot: the lanes, as high as they want with plots of
        // values (up to a part of the height), else all of it
        const plotsBottom =
            height - TIME_AXIS_HEIGHT - (history ? EVENT_LANE_HEIGHT : 0);
        let analogBottom = plotsBottom;
        const lanes: Lane[] = [];
        if (lanePins.length > 0) {
            const available = plotsBottom - TOP_MARGIN;
            const digitalHeight =
                axes.length > 0
                    ? Math.min(
                          lanePins.length * LANE_HEIGHT,
                          available * DIGITAL_PLOT_MAX_PART
                      )
                    : available;
            const digitalTop = plotsBottom - digitalHeight;
            analogBottom = digitalTop - PLOT_GAP;
            const laneHeight = digitalHeight / lanePins.length;
            const padding = clamp(
                laneHeight * LANE_PADDING_PART,
                LANE_PADDING_MIN,
                LANE_PADDING_MAX
            );
            lanePins.forEach(({ trace, pin }, i) => {
                const top = digitalTop + i * laneHeight;
                const bottom = top + laneHeight;
                lanes.push({
                    trace,
                    pin,
                    top,
                    bottom,
                    high: top + padding,
                    low: bottom - padding
                });
            });
        }

        const timeToX = (time: number) =>
            plotLeft + ((time - start) / span) * plotWidth;

        if (showOverlays) {
            history?.setDrawnWindow(start, end, plotWidth * ratio);
        }

        // the points of the window, the envelope columns on device pixels
        // (a column of the envelope is a pixel wide, see fillEnvelope); of
        // the bit fields with pins drawn the bits
        const points = new Map<ScopeTrace, TracePoints>();
        const bitPoints = new Map<ScopeTrace, BitPoints>();
        for (const trace of traces) {
            const buffer = this.bufferOf(trace, capture);
            if (!trace.bits) {
                const tracePoints = buffer.getWindowPoints(
                    start,
                    end,
                    plotWidth * ratio
                );
                points.set(
                    trace,
                    model.isLogarithmicY
                        ? toLogarithmicPoints(tracePoints)
                        : tracePoints
                );
            } else if (lanes.some(lane => lane.trace == trace)) {
                bitPoints.set(
                    trace,
                    buffer.getWindowBits(start, end, plotWidth * ratio)
                );
            }
        }

        const plots: DrawnPlot[] = [];
        if (axes.length > 0 || lanes.length == 0) {
            const count = plotAxes.length;
            const height =
                (analogBottom - TOP_MARGIN - (count - 1) * PLOT_GAP) / count;
            plotAxes.forEach((axes, i) => {
                const top = TOP_MARGIN + i * (height + PLOT_GAP);
                plots.push({ axes, lanes: [], top, bottom: top + height });
            });
        }
        if (lanes.length > 0) {
            plots.push({
                axes: [],
                lanes,
                top: lanes[0].top,
                bottom: plotsBottom
            });
        }

        const layout: Layout = {
            plotLeft,
            plotRight,
            plotsBottom,
            eventLane: history
                ? { top: plotsBottom, bottom: plotsBottom + EVENT_LANE_HEIGHT }
                : undefined,
            window: timeWindow,
            plots: [],
            axes: [],
            triggerLevel: undefined,
            triggerPosition: undefined,
            markers: []
        };
        const scale = { time: 0, axes: new Map<string, number>() };

        // the trigger: its level line on the axis of an analog source, the
        // trigger point of the capture shown
        const triggerColor = model.darkTheme
            ? TRIGGER_COLOR_DARK
            : TRIGGER_COLOR_LIGHT;
        const triggerSource =
            showOverlays && live && live.settings.scopeTriggerMode != "off"
                ? live.scopeTriggerSource
                : undefined;
        // the trigger point: of the capture shown, else where the next
        // trigger will be in the window (the pre-trigger); dragged, see
        // hitTest
        const triggerX =
            showOverlays && capture
                ? timeToX(capture.time)
                : showOverlays && live && triggerSource
                  ? plotLeft +
                    live.settings.scopeTriggerPosition * plotWidth
                  : undefined;

        const markerTagsBottom =
            plots.length > 0
                ? this.getMarkerTagsBottom(plots[0].top)
                : undefined;

        const xTicks = this.getXTicks(timeWindow, plotWidth);
        scale.time = xTicks.step;

        for (const plot of plots) {
            const plotHeight = plot.bottom - plot.top;
            const plotLayout: PlotLayout = {
                top: plot.top,
                bottom: plot.bottom,
                axes: []
            };
            layout.plots.push(plotLayout);
            if (plotHeight < 10) {
                continue;
            }

            // frame and time grid
            ctx.strokeStyle = gridColor;
            ctx.lineWidth = 1;
            ctx.strokeRect(
                plotLeft + 0.5,
                plot.top + 0.5,
                plotWidth - 1,
                plotHeight - 1
            );
            ctx.beginPath();
            for (const { position } of xTicks.ticks) {
                const x = Math.round(timeToX(timeWindow.ref + position)) + 0.5;
                ctx.moveTo(x, plot.top);
                ctx.lineTo(x, plot.bottom);
            }
            ctx.stroke();

            const ticksCount = Math.max(2, plotHeight / 40);
            // the grid of the first axis, the others on it (the option)
            let primary: (Range & { step: number }) | undefined;
            const align = model.settings.scopeAlignAxes;

            plot.axes.forEach((axis, axisIndex) => {
                const range = this.computeAxisRange(
                    axis,
                    points,
                    ticksCount,
                    align ? primary : undefined
                );
                if (axisIndex == 0) {
                    primary = range;
                }
                axis.min = range.min;
                axis.max = range.max;
                scale.axes.set(axis.key, range.step);
                // of a place on the scale (toScale)
                const valueToY = (place: number) =>
                    plot.bottom -
                    ((place - axis.min) / (axis.max - axis.min)) * plotHeight;

                // the axis: on its side next to the axes before it
                const onLeft = sides.get(axis) != "right";
                const slot = plot.axes
                    .slice(0, axisIndex)
                    .filter(
                        other => (sides.get(other) != "right") == onLeft
                    ).length;
                const axisX = onLeft
                    ? plotLeft - slot * AXIS_WIDTH
                    : plotRight + slot * AXIS_WIDTH;

                const axisLayout: AxisLayout = {
                    key: axis.key,
                    plot: plotLayout,
                    x0: onLeft ? axisX - AXIS_WIDTH : axisX,
                    x1: onLeft ? axisX : axisX + AXIS_WIDTH,
                    min: axis.min,
                    max: axis.max
                };
                plotLayout.axes.push(axisLayout);
                layout.axes.push(axisLayout);

                // the ticks: of the first axis muted (its grid is drawn),
                // of the others in the color of their trace
                const axisColor =
                    axis.traces.length == 1 ? axis.traces[0].color : textColor;
                const ticks = model.isLogarithmicY
                    ? getLogarithmicTicks(
                          axis.min,
                          axis.max,
                          plotHeight,
                          LOGARITHMIC_LABEL_HEIGHT
                      )
                    : getTicksWithStep(axis.min, axis.max, range.step).map(
                          value => ({ position: value, value, hasLabel: true })
                      );
                ctx.fillStyle = axisIndex == 0 ? mutedColor : axisColor;
                ctx.textAlign = onLeft ? "right" : "left";
                ctx.textBaseline = "middle";
                ctx.beginPath();
                for (const { position, value, hasLabel } of ticks) {
                    const y = Math.round(valueToY(position)) + 0.5;
                    if (axisIndex == 0) {
                        ctx.moveTo(plotLeft, y);
                        ctx.lineTo(plotRight, y);
                    }
                    if (!hasLabel) {
                        continue;
                    }
                    // inside the height of the plot
                    ctx.fillText(
                        withSign(formatNumber(value, 4), value, false),
                        axisX + (onLeft ? -6 : 6),
                        clamp(y, plot.top + 6, plot.bottom - 6)
                    );
                }
                ctx.strokeStyle = gridColor;
                ctx.stroke();

                // above the plot: the title (the traces and the unit) from
                // the outer edge of the axis, a lock when the scale is
                // fixed; the title of the inner axis may go over the plot
                const title = getAxisTitle(axis);
                const fixed =
                    model.getScopeAxis(axis.key).mode == "fixed";
                ctx.font = TITLE_FONT;
                ctx.fillStyle = axisColor;
                ctx.textBaseline = "bottom";
                const maxTitleWidth =
                    slot == 0 ? AXIS_WIDTH + plotWidth / 3 : AXIS_WIDTH - 8;
                const titleText = fitText(ctx, title, maxTitleWidth - 12);
                const titleWidth = ctx.measureText(titleText).width;
                const titleX = onLeft ? axisLayout.x0 + 4 : axisLayout.x1 - 4;
                ctx.textAlign = onLeft ? "left" : "right";
                ctx.fillText(titleText, titleX, plot.top - 5);
                if (showOverlays && fixed) {
                    drawLock(
                        ctx,
                        onLeft
                            ? titleX + titleWidth + 4
                            : titleX - titleWidth - 12,
                        plot.top - 16
                    );
                }
                ctx.font = FONT;

                // the traces
                ctx.save();
                ctx.beginPath();
                ctx.rect(plotLeft, plot.top, plotWidth, plotHeight);
                ctx.clip();
                for (const trace of axis.traces) {
                    const tracePoints = points.get(trace);
                    if (!tracePoints) {
                        continue;
                    }
                    if (tracePoints.envelope) {
                        ctx.fillStyle = trace.color;
                        fillEnvelope(
                            ctx,
                            tracePoints,
                            timeToX,
                            valueToY,
                            ratio
                        );
                        continue;
                    }
                    const buffer = this.bufferOf(trace, capture);
                    const asPoints =
                        (buffer.period / span) * plotWidth >=
                        POINTS_MIN_SPACING;
                    ctx.strokeStyle = trace.color;
                    ctx.lineWidth = asPoints
                        ? POINTS_LINE_WIDTH
                        : TRACE_LINE_WIDTH;
                    ctx.globalAlpha = asPoints ? POINTS_LINE_ALPHA : 1;
                    ctx.beginPath();
                    let drawing = false;
                    for (let i = 0; i < tracePoints.times.length; i++) {
                        const value = tracePoints.values[i];
                        if (isNaN(value)) {
                            drawing = false;
                            continue;
                        }
                        const x = timeToX(tracePoints.times[i]);
                        const y = valueToY(value);
                        if (!drawing) {
                            ctx.moveTo(x, y);
                            drawing = true;
                        } else {
                            ctx.lineTo(x, y);
                        }
                    }
                    ctx.stroke();
                    ctx.globalAlpha = 1;
                    if (asPoints) {
                        // the samples on the thin line
                        ctx.fillStyle = trace.color;
                        fillPoints(ctx, tracePoints, timeToX, valueToY);
                    }
                }

                // the trigger level on the axis of an analog source: a
                // dashed line in the trigger color (as the trigger point, not
                // a Y marker of the trace), the tag "T" at the left edge (the
                // tags of the Y markers are at the right edge); out of the
                // plot only the tag at the top or the bottom edge, faded,
                // with an arrow (in the first plot under the handle of the
                // trigger point out of the plot and the tags of the X
                // markers); dragged, see hitTest
                if (
                    showOverlays &&
                    live &&
                    triggerSource &&
                    !triggerSource.bits &&
                    axis.traces.includes(triggerSource)
                ) {
                    const levelY = valueToY(live.settings.scopeTriggerLevel);
                    const y = Math.round(levelY) + 0.5;
                    const inside = y >= plot.top && y <= plot.bottom;
                    if (inside) {
                        ctx.strokeStyle = triggerColor;
                        ctx.globalAlpha = 0.85;
                        ctx.lineWidth = 1;
                        ctx.setLineDash([5, 4]);
                        ctx.beginPath();
                        ctx.moveTo(plotLeft, y);
                        ctx.lineTo(plotRight, y);
                        ctx.stroke();
                        ctx.setLineDash([]);
                        ctx.globalAlpha = 1;
                    }
                    const minTop =
                        plot == plots[0]
                            ? Math.max(
                                  plot.top + POSITION_OUTSIDE_SIZE + 2,
                                  (markerTagsBottom ?? 0) + 3
                              )
                            : plot.top + 1;
                    const tag = inside
                        ? {
                              x: plotLeft + 1,
                              y: y - LEVEL_TAG_SIZE / 2,
                              width: LEVEL_TAG_SIZE,
                              height: LEVEL_TAG_SIZE
                          }
                        : {
                              x: plotLeft + 1,
                              y: Math.round(
                                  clamp(
                                      levelY - LEVEL_TAG_SIZE / 2,
                                      minTop,
                                      plot.bottom - 1 - LEVEL_TAG_SIZE
                                  )
                              ),
                              width: LEVEL_OUTSIDE_TAG_WIDTH,
                              height: LEVEL_TAG_SIZE
                          };
                    ctx.globalAlpha = inside ? 1 : MARKER_OUTSIDE_ALPHA;
                    ctx.fillStyle = triggerColor;
                    ctx.beginPath();
                    ctx.roundRect(tag.x, tag.y, tag.width, tag.height, 3);
                    ctx.fill();
                    ctx.fillStyle = getContrastText(triggerColor);
                    ctx.font = "bold 10px Roboto, sans-serif";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(
                        inside ? "T" : levelY < plot.top ? "▴T" : "▾T",
                        tag.x + tag.width / 2,
                        tag.y + tag.height / 2 + 0.5
                    );
                    ctx.font = FONT;
                    ctx.globalAlpha = 1;
                    layout.triggerLevel = {
                        axis: axisLayout,
                        y,
                        inside,
                        tag
                    };
                }
                ctx.restore();
            });

            if (plot.lanes.length > 0) {
                this.drawLanes(ctx, plot, bitPoints, {
                    plotLeft,
                    plotRight,
                    timeToX,
                    span,
                    ratio,
                    gridColor,
                    textColor,
                    capture,
                    triggerColor,
                    triggerLane:
                        showOverlays && live
                            ? plot.lanes.find(
                                  lane =>
                                      lane.trace == triggerSource &&
                                      lane.pin.bit ==
                                          live.settings.scopeTriggerBit
                              )
                            : undefined
                });
            }

            // the trigger point: a dashed line, a handle at the top of the
            // first plot; out of the plot only the handle at the top corner
            // of its side, faded, pointing to it
            if (triggerX != undefined) {
                const x = Math.round(triggerX) + 0.5;
                if (plot == plots[0] && (x < plotLeft || x > plotRight)) {
                    const left = x < plotLeft;
                    const edge = left ? plotLeft + 1 : plotRight - 1;
                    const base = left
                        ? edge + POSITION_OUTSIDE_SIZE
                        : edge - POSITION_OUTSIDE_SIZE;
                    ctx.globalAlpha = MARKER_OUTSIDE_ALPHA;
                    ctx.fillStyle = triggerColor;
                    ctx.beginPath();
                    ctx.moveTo(edge, plot.top + 5);
                    ctx.lineTo(base, plot.top - 1);
                    ctx.lineTo(base, plot.top + 11);
                    ctx.closePath();
                    ctx.fill();
                    ctx.globalAlpha = 1;
                    layout.triggerPosition = {
                        x,
                        inside: false,
                        side: left ? "left" : "right",
                        tag: {
                            x: Math.min(edge, base) - 1,
                            y: plot.top - 2,
                            width: POSITION_OUTSIDE_SIZE + 2,
                            height: POSITION_OUTSIDE_SIZE + 3
                        }
                    };
                }
                if (x >= plotLeft && x <= plotRight) {
                    ctx.strokeStyle = textColor;
                    ctx.globalAlpha = 0.45;
                    ctx.lineWidth = 1;
                    ctx.setLineDash([4, 4]);
                    ctx.beginPath();
                    ctx.moveTo(x, plot.top);
                    ctx.lineTo(x, plot.bottom);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.globalAlpha = 1;
                    if (plot == plots[0]) {
                        ctx.fillStyle = triggerColor;
                        ctx.beginPath();
                        ctx.moveTo(x - 6, plot.top - 1);
                        ctx.lineTo(x + 6, plot.top - 1);
                        ctx.lineTo(x, plot.top + 8);
                        ctx.closePath();
                        ctx.fill();
                    }
                    layout.triggerPosition = {
                        x,
                        inside: true,
                        side: "left",
                        tag: { x: x - 6, y: plot.top - 1, width: 12, height: 9 }
                    };
                }
            }
        }

        if (
            showOverlays &&
            model.bookmarks &&
            model.bookmarks.length > 0 &&
            plots.length > 0
        ) {
            const top = plots[0].top;
            const bottom = plots[plots.length - 1].bottom;
            ctx.save();
            ctx.strokeStyle = triggerColor;
            ctx.fillStyle = triggerColor;
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 3]);
            ctx.font = "10px Roboto, sans-serif";
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            for (const bookmark of model.bookmarks) {
                const bx = timeToX(bookmark.value);
                if (bx < plotLeft || bx > plotRight) {
                    continue;
                }
                const x = Math.round(bx) + 0.5;
                ctx.globalAlpha = 0.65;
                ctx.beginPath();
                ctx.moveTo(x, top);
                ctx.lineTo(x, bottom);
                ctx.stroke();
                if (bookmark.text) {
                    ctx.globalAlpha = 0.9;
                    ctx.fillText(
                        fitText(ctx, bookmark.text, 100),
                        x + 3,
                        top + 3
                    );
                }
            }
            ctx.restore();
        }

        if (showOverlays) {
            if (history) {
                this.drawEvents(ctx, layout, history, timeToX, colors);
            }
            this.drawMarkers(ctx, layout, capture, textColor);

            this.layout = layout;
            this.lastDraw = { end, secondsPerPixel: span / plotWidth };
        }

        // time axis: the values in the unit under them, from the trigger
        // with a sign
        const labelsTop =
            plotsBottom + (layout.eventLane ? EVENT_LANE_HEIGHT : 0) + 5;
        ctx.fillStyle = mutedColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (const { position, label } of xTicks.ticks) {
            // inside the canvas
            const half = ctx.measureText(label).width / 2;
            const x = Math.min(
                Math.max(timeToX(timeWindow.ref + position), half + 2),
                width - half - 2
            );
            ctx.fillText(label, x, labelsTop);
        }
        ctx.fillText(
            xTicks.unit,
            (plotLeft + plotRight) / 2,
            labelsTop + 14
        );

        if (!showOverlays) {
            return;
        }

        this.setScale(scale);

        const drag = this.drag;
        if (drag?.kind == "box") {
            // the box to zoom to
            const x0 = clamp(Math.min(drag.x0, drag.x1), plotLeft, plotRight);
            const x1 = clamp(Math.max(drag.x0, drag.x1), plotLeft, plotRight);
            const y0 = clamp(
                Math.min(drag.y0, drag.y1),
                drag.plot.top,
                drag.plot.bottom
            );
            const y1 = clamp(
                Math.max(drag.y0, drag.y1),
                drag.plot.top,
                drag.plot.bottom
            );
            ctx.fillStyle = textColor;
            ctx.globalAlpha = 0.12;
            ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
            ctx.globalAlpha = 0.8;
            ctx.strokeStyle = textColor;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
        } else if (
            !drag &&
            this.mouse &&
            this.mouse.x >= plotLeft &&
            this.mouse.x <= plotRight &&
            !(history && this.mouse.y >= plotsBottom) &&
            traces.length > 0
        ) {
            // the values at the mouse (also with the markers)
            this.drawReadout(ctx, layout, plots, points, textColor);
        } else {
            // the next readout starts from the templates
            this.readoutWidths = undefined;
        }
    }

    // the lines of the time grid (at positions relative to ref), a label can be
    // empty; the unit of the labels; the step, 0 of a logarithmic axis
    private getXTicks(
        { start, end, ref }: TimeWindow,
        plotWidth: number
    ): {
        ticks: { position: number; label: string }[];
        unit: string;
        step: number;
    } {
        const model = this.model;
        const count = Math.max(2, plotWidth / 100);
        if (hasDateAxis(model)) {
            // the history: dates and times
            const { ticks, context, step } = getDateTicks(start, end, count);
            return {
                ticks: ticks.map(({ time, label }) => ({
                    position: time - ref,
                    label
                })),
                unit: context,
                step
            };
        }
        const xAxis = getXAxis(model);
        const from = start - ref;
        const to = end - ref;
        if (xAxis.isLogarithmic) {
            return {
                ticks: getLogarithmicTicks(
                    from,
                    to,
                    plotWidth,
                    LOGARITHMIC_LABEL_WIDTH
                ).map(({ position, value, hasLabel }) => ({
                    position,
                    label: hasLabel ? formatNumber(value, 4) : ""
                })),
                unit: xAxis.unit,
                step: 0
            };
        }
        const step = getTickStep(from, to, count);
        const positions = getTicksWithStep(from, to, step);
        if (!xAxis.isTime) {
            return {
                ticks: positions.map(position => ({
                    position,
                    label: withSign(formatNumber(position, 10), position, false)
                })),
                unit: xAxis.unit,
                step
            };
        }
        // in the unit under them, from the trigger with a sign
        const unit = getTimeUnit(Math.max(Math.abs(from), Math.abs(to)));
        const signed = positions.some(position => position < 0);
        return {
            ticks: positions.map(position => ({
                position,
                label: withSign(
                    formatNumber(+(position * unit.scale).toPrecision(10), 4),
                    position,
                    signed
                )
            })),
            unit: unit.name,
            step
        };
    }

    // The pins of the bit fields in the lanes of the lower plot (the frame
    // and the time grid are drawn): the lines between the lanes, the pins
    // in the colors of their traces (see drawPinSamples, fillPinColumns),
    // the names of the lanes left of the plot, the names of the traces above
    // it, the tag T on the lane of the pin of the trigger.
    private drawLanes(
        ctx: CanvasRenderingContext2D,
        plot: DrawnPlot,
        bitPoints: Map<ScopeTrace, BitPoints>,
        view: {
            plotLeft: number;
            plotRight: number;
            timeToX: (time: number) => number;
            span: number;
            ratio: number;
            gridColor: string;
            textColor: string;
            capture: ScopeCapture | undefined;
            triggerColor: string;
            triggerLane: Lane | undefined;
        }
    ) {
        const { plotLeft, plotRight, timeToX, ratio } = view;
        const plotWidth = plotRight - plotLeft;
        const lanes = plot.lanes;
        const laneHeight = lanes[0].bottom - lanes[0].top;

        ctx.strokeStyle = view.gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const lane of lanes.slice(1)) {
            const y = Math.round(lane.top) + 0.5;
            ctx.moveTo(plotLeft, y);
            ctx.lineTo(plotRight, y);
        }
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.rect(plotLeft, plot.top, plotWidth, plot.bottom - plot.top);
        ctx.clip();
        for (const lane of lanes) {
            const points = bitPoints.get(lane.trace);
            if (!points) {
                continue;
            }
            ctx.fillStyle = lane.trace.color;
            ctx.strokeStyle = lane.trace.color;
            if (points.envelope) {
                fillPinColumns(ctx, points, lane, timeToX, ratio);
            } else {
                const buffer = this.bufferOf(lane.trace, view.capture);
                drawPinSamples(
                    ctx,
                    points,
                    lane,
                    timeToX,
                    (buffer.period / view.span) * plotWidth >=
                        POINTS_MIN_SPACING
                );
            }
        }

        // the pin of the trigger: rising or falling edges, no level to drag
        const triggerLane = view.triggerLane;
        if (triggerLane) {
            const size = Math.min(LEVEL_TAG_SIZE, laneHeight - 2);
            const x = plotLeft + 1;
            const y = (triggerLane.top + triggerLane.bottom - size) / 2;
            ctx.fillStyle = view.triggerColor;
            ctx.beginPath();
            ctx.roundRect(x, y, size, size, 3);
            ctx.fill();
            ctx.fillStyle = getContrastText(view.triggerColor);
            ctx.font = `bold ${Math.round(size * 0.72)}px Roboto, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("T", x + size / 2, y + size / 2 + 0.5);
        }
        ctx.restore();

        // the names of the lanes, at the right of the area left of the plot
        const fontSize = Math.min(
            LANE_NAME_FONT_SIZE,
            Math.floor(laneHeight - 3)
        );
        if (fontSize >= LANE_NAME_MIN_FONT_SIZE) {
            ctx.font = `${fontSize}px Roboto, sans-serif`;
            ctx.textAlign = "right";
            ctx.textBaseline = "middle";
            for (const lane of lanes) {
                ctx.fillStyle = lane.trace.color;
                ctx.fillText(
                    fitText(ctx, lane.pin.name, plotLeft - 10),
                    plotLeft - 6,
                    (lane.top + lane.bottom) / 2
                );
            }
        }

        // above the plot: the names of the traces
        const traces = lanes
            .map(lane => lane.trace)
            .filter((trace, i, all) => all.indexOf(trace) == i);
        ctx.font = TITLE_FONT;
        ctx.fillStyle = traces.length == 1 ? traces[0].color : view.textColor;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText(
            fitText(
                ctx,
                traces.map(trace => trace.name).join(", "),
                plotLeft + plotWidth / 3 - 8
            ),
            4,
            plot.top - 5
        );
        ctx.font = FONT;
    }

    // the steps of the grid drawn (see scale), onScaleChange if they changed
    private setScale(scale: { time: number; axes: Map<string, number> }) {
        const key = JSON.stringify([scale.time, Array.from(scale.axes)]);
        if (key == this.scaleKey) {
            return;
        }
        this.scaleKey = key;
        this.scale = scale;
        this.onScaleChange?.();
    }

    // the values at the mouse: a line, a dot on each trace and a box with the
    // time and the values
    private drawReadout(
        ctx: CanvasRenderingContext2D,
        layout: Layout,
        plots: DrawnPlot[],
        points: Map<ScopeTrace, TracePoints>,
        textColor: string
    ) {
        const {
            plotLeft,
            plotRight,
            plotsBottom,
            window: timeWindow
        } = layout;
        const mouseX = this.mouse!.x;
        const x = Math.round(mouseX) + 0.5;
        const time = this.xToTime(mouseX);

        ctx.strokeStyle = textColor;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, TOP_MARGIN);
        ctx.lineTo(x, plotsBottom);
        ctx.stroke();
        ctx.globalAlpha = 1;

        const rows: {
            trace: ScopeTrace;
            name: string;
            value: string;
            // a value at least as wide as most (see READOUT_VALUE_TEMPLATE)
            template: string;
        }[] = [];
        // the dot of a value: a ring in the background color
        const drawDot = (color: string, dotX: number, y: number) => {
            ctx.fillStyle = color;
            ctx.strokeStyle = this.getBackgroundColor();
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(dotX, y, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        };
        for (const plot of plots) {
            for (const axis of plot.axes) {
                for (const trace of axis.traces) {
                    if (!points.has(trace)) {
                        continue;
                    }
                    // the sample, not interpolated: the nearest one
                    const sample = this.bufferOf(
                        trace,
                        this.lastDrawCapture
                    ).getSampleAt(time, false);
                    const value = sample ? sample.value : NaN;
                    const unit = getUnitName(trace.unit);
                    rows.push({
                        trace,
                        name: trace.name,
                        value: isNaN(value)
                            ? "-"
                            : (sample!.min != undefined
                                  ? `${formatNumber(sample!.min, 5)} … ${formatNumber(sample!.max!, 5)}  avg ${formatNumber(value, 5)}`
                                  : formatNumber(value, 6)) +
                              (unit ? " " + unit : ""),
                        template:
                            READOUT_VALUE_TEMPLATE + (unit ? " " + unit : "")
                    });
                    if (sample && !isNaN(value)) {
                        // on the sample
                        const y =
                            plot.bottom -
                            ((this.toScale(value) - axis.min) /
                                (axis.max - axis.min)) *
                                (plot.bottom - plot.top);
                        if (y >= plot.top && y <= plot.bottom) {
                            drawDot(
                                trace.color,
                                plotLeft +
                                    ((sample.time - timeWindow.start) /
                                        timeWindow.span) *
                                        (plotRight - plotLeft),
                                y
                            );
                        }
                    }
                }
            }
            for (const lane of plot.lanes) {
                // the sample before (it holds its state until the next
                // one), the dot on its step at the mouse
                const sample = this.bufferOf(
                    lane.trace,
                    this.lastDrawCapture
                ).getSampleAt(time, true);
                const value = sample ? sample.value : NaN;
                const state = isNaN(value) ? NaN : bitOf(value, lane.pin.bit);
                // both in the time of the sample
                const changes =
                    sample?.min != undefined &&
                    bitOf(sample.min, lane.pin.bit) != state;
                rows.push({
                    trace: lane.trace,
                    name: lane.pin.name,
                    value: isNaN(state)
                        ? "-"
                        : changes
                          ? "0, 1"
                          : String(state),
                    template: READOUT_PIN_TEMPLATE
                });
                if (!isNaN(state)) {
                    drawDot(
                        lane.trace.color,
                        mouseX,
                        state ? lane.high : lane.low
                    );
                }
            }
        }

        const size = this.model.settings.scopeReadoutSize;
        const lineHeight = Math.round(size * 1.45);
        const padding = Math.round(size * 0.6);
        const bar = Math.max(3, Math.round(size * 0.2));
        const nameFont = `${size}px Roboto, sans-serif`;
        const valueFont = `600 ${size}px "Roboto Mono", monospace`;

        // (the rounding errors at the reference are 0)
        let relative = time - timeWindow.ref;
        if (Math.abs(relative) < timeWindow.span * 1e-9) {
            relative = 0;
        }
        const header = hasDateAxis(this.model)
            ? formatDateTime(
                  time,
                  timeWindow.span / Math.max(1, plotRight - plotLeft)
              )
            : formatReadoutPosition(getXAxis(this.model), relative);
        ctx.font = valueFont;
        let headerWidth = Math.max(
            ctx.measureText(header).width,
            ctx.measureText(READOUT_TIME_TEMPLATE).width
        );
        let valueWidth = Math.max(
            ...rows.map(row =>
                Math.max(
                    ctx.measureText(row.value).width,
                    ctx.measureText(row.template).width
                )
            )
        );
        ctx.font = nameFont;
        const nameWidth = Math.max(
            ...rows.map(row => ctx.measureText(row.name).width)
        );

        // the box doesn't jump: its widths only grow while the cursor stays
        // in the plot with the same traces and size
        const key = [
            size,
            ...rows.map(row => row.name + "\t" + row.template)
        ].join("\n");
        const kept = this.readoutWidths;
        if (kept && kept.key == key) {
            headerWidth = Math.max(headerWidth, kept.header);
            valueWidth = Math.max(valueWidth, kept.value);
        }
        this.readoutWidths = { key, header: headerWidth, value: valueWidth };

        const gap = size;
        const boxWidth =
            padding * 2 +
            Math.max(headerWidth, bar + padding + nameWidth + gap + valueWidth);
        const boxHeight = padding * 2 + lineHeight * (rows.length + 1) - 2;
        const boxX =
            x + 12 + boxWidth < plotRight
                ? x + 12
                : Math.max(plotLeft, x - 12 - boxWidth);
        // under the tags of the X markers at the top
        const boxY = Math.max(
            TOP_MARGIN + 8,
            (layout.markerTagsBottom ?? 0) + 6
        );

        ctx.fillStyle = this.model.darkTheme
            ? READOUT_BACKGROUND_DARK
            : READOUT_BACKGROUND_LIGHT;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 6);
        ctx.fill();

        ctx.textBaseline = "middle";
        let y = boxY + padding + lineHeight / 2 - 1;
        ctx.fillStyle = READOUT_MUTED_TEXT;
        ctx.font = valueFont;
        ctx.textAlign = "left";
        ctx.fillText(header, boxX + padding, y);

        for (const row of rows) {
            y += lineHeight;
            ctx.fillStyle = row.trace.color;
            ctx.beginPath();
            ctx.roundRect(
                boxX + padding,
                y - size * 0.45,
                bar,
                size * 0.9,
                bar / 2
            );
            ctx.fill();
            ctx.fillStyle = READOUT_TEXT;
            ctx.font = nameFont;
            ctx.textAlign = "left";
            ctx.fillText(row.name, boxX + padding + bar + padding, y);
            ctx.font = valueFont;
            ctx.textAlign = "right";
            ctx.fillText(row.value, boxX + boxWidth - padding, y);
        }
        ctx.font = FONT;
    }

    // the time of an X marker: of the history the date and time
    formatTimePosition(position: number) {
        const timeWindow = this.getTimeWindow();
        return hasDateAxis(this.model) && isFinite(position)
            ? formatDateTime(
                  timeWindow.ref + position,
                  timeWindow.span / 1000
              )
            : isFinite(position)
              ? formatXPosition(getXAxis(this.model), position)
              : "—";
    }

    // from one X marker to the other
    formatMarkerDistance(from: number, to: number) {
        const xAxis = getXAxis(this.model);
        return formatXValue(
            xAxis,
            getXValue(xAxis, to) - getXValue(xAxis, from)
        );
    }

    // the events drawn at most this far (px) from x, the nearest one first
    private getEventsAt(x: number, distance: number) {
        const layout = this.layout;
        if (!layout || !isHistoryScopeModel(this.model)) {
            return [];
        }
        const time = this.xToTime(x);
        const maxTime =
            (distance / (layout.plotRight - layout.plotLeft)) *
            layout.window.span;
        return this.model.events
            .filter(event => Math.abs(event.time - time) <= maxTime)
            .sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time));
    }

    // The events of the history in their lane, one on another where they are
    // close; the selected one with a line through the plots and its details.
    private drawEvents(
        ctx: CanvasRenderingContext2D,
        layout: Layout,
        history: HistoryScopeModel,
        timeToX: (time: number) => number,
        colors: { mutedColor: string; gridColor: string }
    ) {
        const { plotLeft, plotRight, eventLane } = layout;
        if (!eventLane) {
            return;
        }
        const y = Math.round((eventLane.top + eventLane.bottom) / 2) + 0.5;
        ctx.save();
        ctx.strokeStyle = colors.gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotLeft, y);
        ctx.lineTo(plotRight, y);
        ctx.stroke();
        ctx.fillStyle = PROTECTED_COLOR;
        ctx.globalAlpha = PROTECTED_ALPHA;
        for (const range of history.protectedRanges) {
            const x0 = clamp(timeToX(range.start), plotLeft, plotRight);
            const x1 = clamp(timeToX(range.end), plotLeft, plotRight);
            if (x1 > plotLeft && x0 < plotRight) {
                ctx.fillRect(
                    x0,
                    eventLane.top + 2,
                    Math.max(1, x1 - x0),
                    eventLane.bottom - eventLane.top - 4
                );
            }
        }
        ctx.globalAlpha = 1;
        ctx.font = FONT;
        ctx.fillStyle = colors.mutedColor;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(
            fitText(ctx, "Events", plotLeft - 10),
            plotLeft - EVENT_RADIUS - 4,
            y
        );

        const drawEvent = (event: ScopeEvent, radius: number) => {
            ctx.fillStyle = event.color;
            ctx.beginPath();
            ctx.arc(timeToX(event.time), y, radius, 0, Math.PI * 2);
            ctx.fill();
        };
        // one of a color at a pixel
        const drawn = new Set<string>();
        for (const event of history.events) {
            const x = Math.round(timeToX(event.time));
            const key = `${x} ${event.color}`;
            if (x >= plotLeft && x <= plotRight && !drawn.has(key)) {
                drawn.add(key);
                drawEvent(event, EVENT_RADIUS);
            }
        }

        const selected = history.selectedEvent;
        const selectedX = selected ? timeToX(selected.time) : NaN;
        if (selected && selectedX >= plotLeft && selectedX <= plotRight) {
            const x = Math.round(selectedX) + 0.5;
            ctx.strokeStyle = selected.color;
            ctx.globalAlpha = 0.8;
            ctx.beginPath();
            ctx.moveTo(x, layout.plots[0]?.top ?? eventLane.top);
            ctx.lineTo(x, y);
            ctx.stroke();
            ctx.globalAlpha = 1;
            drawEvent(selected, EVENT_RADIUS + 2);
            // with the ones that can't be clicked apart from it
            const close =
                (EVENT_RADIUS / (plotRight - plotLeft)) * layout.window.span;
            this.eventDetails?.show(
                history.events.filter(
                    event => Math.abs(event.time - selected.time) <= close
                ),
                selected,
                selectedX
            );
        } else {
            this.eventDetails?.hide();
        }
        ctx.restore();
    }

    // the bottom of the names of the X markers and of the time between them
    // at the top of the first plot (at top), undefined without X markers
    private getMarkerTagsBottom(top: number) {
        const settings = this.model.settings;
        const positions = settings.scopeMarkerPositions;
        if (
            !settings.scopeMarkersX ||
            !(isFinite(positions.x1) || isFinite(positions.x2))
        ) {
            return undefined;
        }
        const tagHeight = getMarkerTagFontSize(settings.scopeReadoutSize) + 7;
        return top + 6 + 2 * tagHeight + 6;
    }

    // The markers (see MarkerLayout): the X markers through all the plots
    // (the area between them shaded, their tags at the top, their times at
    // the bottom, the time between them under the tags), the Y markers in
    // the plot of the axis of their trace (dotted in its color, their tags
    // with the values at the right edge), a dot where that trace crosses an
    // X marker. A marker out of the plot has only its tag, at the edge.
    private drawMarkers(
        ctx: CanvasRenderingContext2D,
        layout: Layout,
        capture: ScopeCapture | undefined,
        textColor: string
    ) {
        const model = this.model;
        const settings = model.settings;
        const plots = layout.plots.filter(plot => plot.bottom - plot.top >= 10);
        if (
            plots.length == 0 ||
            (!settings.scopeMarkersX && !settings.scopeMarkersY)
        ) {
            return;
        }
        const { plotLeft, plotRight, window: timeWindow } = layout;
        const plotWidth = plotRight - plotLeft;
        const positions = settings.scopeMarkerPositions;
        const dark = model.darkTheme;
        const xColor = dark ? MARKER_X_COLOR_DARK : MARKER_X_COLOR_LIGHT;
        const xTextColor = dark ? MARKER_X_TEXT_DARK : MARKER_X_TEXT_LIGHT;
        const background = this.getBackgroundColor();

        // the tags: a bit smaller than the values of the markers strip
        const fontSize = getMarkerTagFontSize(settings.scopeReadoutSize);
        const tagHeight = fontSize + 7;
        const tagPadding = Math.round(fontSize * 0.55);
        ctx.font = `600 ${fontSize}px Roboto, sans-serif`;
        const tagWidth = (text: string) =>
            Math.ceil(ctx.measureText(text).width) + 2 * tagPadding;

        const trace = model.scopeMarkerTrace;
        const axis = trace
            ? layout.axes.find(axis => axis.key == getAxisKey(trace))
            : undefined;
        const valueToY = (axis: AxisLayout, value: number) =>
            axis.plot.bottom -
            ((this.toScale(value) - axis.min) / (axis.max - axis.min)) *
                (axis.plot.bottom - axis.plot.top);

        // (not the ones not placed yet)
        this.placeUnplacedMarkers();
        const placed = (id: ScopeMarkerId) => isFinite(positions[id]);
        const xMarkers: MarkerLayout[] = settings.scopeMarkersX
            ? (["x1", "x2"] as const).filter(placed).map(id => {
                  const x =
                      plotLeft +
                      ((timeWindow.ref + positions[id] - timeWindow.start) /
                          timeWindow.span) *
                          plotWidth;
                  return {
                      id,
                      kind: "x",
                      position: x,
                      inside: x >= plotLeft - 0.5 && x <= plotRight + 0.5,
                      plots,
                      axis: undefined,
                      tags: []
                  };
              })
            : [];
        const yMarkers: MarkerLayout[] =
            settings.scopeMarkersY && axis && axis.max > axis.min
                ? (["y1", "y2"] as const).filter(placed).map(id => {
                      const place = valueToY(axis, positions[id]);
                      // (0 is below a logarithmic scale)
                      const y = isNaN(place) ? axis.plot.bottom * 2 : place;
                      return {
                          id,
                          kind: "y",
                          position: y,
                          inside:
                              y >= axis.plot.top - 0.5 &&
                              y <= axis.plot.bottom + 0.5,
                          plots: [axis.plot],
                          axis,
                          tags: []
                      };
                  })
                : [];
        layout.markers = [...xMarkers, ...yMarkers];

        // a line on the pixel grid: 1 px, the selected marker 2 px
        const selected = (marker: MarkerLayout) =>
            marker.id == this.selectedMarker;
        const lineAt = (marker: MarkerLayout) =>
            Math.round(marker.position) + (selected(marker) ? 0 : 0.5);

        // the area between the X markers
        if (xMarkers.length == 2) {
            const left = clamp(
                Math.min(xMarkers[0].position, xMarkers[1].position),
                plotLeft,
                plotRight
            );
            const right = clamp(
                Math.max(xMarkers[0].position, xMarkers[1].position),
                plotLeft,
                plotRight
            );
            if (right > left) {
                ctx.fillStyle = textColor;
                ctx.globalAlpha = MARKER_SHADE_ALPHA;
                for (const plot of plots) {
                    ctx.fillRect(
                        left,
                        plot.top,
                        right - left,
                        plot.bottom - plot.top
                    );
                }
                ctx.globalAlpha = 1;
            }
        }

        // the lines
        for (const marker of yMarkers) {
            if (!marker.inside) {
                continue;
            }
            const y = Math.round(marker.position) + 0.5;
            ctx.strokeStyle = trace!.color;
            ctx.lineWidth = selected(marker) ? 2.5 : 1.5;
            ctx.setLineDash(MARKER_Y_DASH);
            ctx.beginPath();
            ctx.moveTo(plotLeft, y);
            ctx.lineTo(plotRight, y);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        for (const marker of xMarkers) {
            if (!marker.inside) {
                continue;
            }
            const x = lineAt(marker);
            ctx.strokeStyle = xColor;
            ctx.lineWidth = selected(marker) ? 2 : 1;
            ctx.beginPath();
            for (const plot of plots) {
                ctx.moveTo(x, plot.top);
                ctx.lineTo(x, plot.bottom);
            }
            ctx.stroke();
        }

        // the dots: the samples of the trace of the Y markers at the X
        // markers (the nearest ones, as the values in the markers strip)
        if (trace && axis && !trace.hidden && axis.max > axis.min) {
            const buffer = this.bufferOf(trace, capture);
            for (const marker of xMarkers) {
                if (!marker.inside) {
                    continue;
                }
                const sample = buffer.getSampleAt(
                    timeWindow.ref + positions[marker.id],
                    false
                );
                if (!sample || isNaN(sample.value)) {
                    continue;
                }
                const y = valueToY(axis, sample.value);
                if (!(y >= axis.plot.top && y <= axis.plot.bottom)) {
                    continue;
                }
                ctx.fillStyle = background;
                ctx.strokeStyle = trace.color;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(lineAt(marker), y, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
        }

        const drawTag = (
            rect: Rect,
            text: string,
            fill: string,
            color: string,
            alpha: number,
            border?: string
        ) => {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 3);
            ctx.fill();
            if (border) {
                ctx.strokeStyle = border;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.roundRect(
                    rect.x + 0.5,
                    rect.y + 0.5,
                    rect.width - 1,
                    rect.height - 1,
                    3
                );
                ctx.stroke();
            }
            ctx.fillStyle = color;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(
                text,
                rect.x + rect.width / 2,
                rect.y + rect.height / 2 + 0.5
            );
            ctx.globalAlpha = 1;
        };

        const first = plots[0];
        const last = plots[plots.length - 1];

        // the X markers: the names at the top (out of the plot with an
        // arrow at the edge), the times at the bottom, the time between them
        const topY = first.top + 6;
        if (xMarkers.length > 0) {
            layout.markerTagsBottom = this.getMarkerTagsBottom(first.top);
        }
        const nameTags = xMarkers.map(marker => {
            const name = marker.id.toUpperCase();
            const text =
                marker.position < plotLeft
                    ? "◂ " + name
                    : marker.position > plotRight
                      ? name + " ▸"
                      : name;
            return {
                marker,
                text,
                size: tagWidth(text),
                center: marker.position
            };
        });
        // beside the handle of the trigger point out of the plot
        const position = layout.triggerPosition;
        const handle =
            position && !position.inside ? POSITION_OUTSIDE_SIZE + 3 : 0;
        placeApart(
            nameTags,
            plotLeft + 1 + (position?.side == "left" ? handle : 0),
            plotRight - 1 - (position?.side == "right" ? handle : 0)
        );
        for (const tag of nameTags) {
            const rect = {
                x: Math.round(tag.center - tag.size / 2),
                y: topY,
                width: tag.size,
                height: tagHeight
            };
            drawTag(
                rect,
                tag.text,
                xColor,
                xTextColor,
                tag.marker.inside ? 1 : MARKER_OUTSIDE_ALPHA
            );
            tag.marker.tags.push(rect);
        }

        const timeTags = xMarkers
            .filter(marker => marker.inside)
            .map(marker => {
                const text = this.formatTimePosition(positions[marker.id]);
                return {
                    marker,
                    text,
                    size: tagWidth(text),
                    center: marker.position
                };
            });
        placeApart(timeTags, plotLeft + 1, plotRight - 1);
        for (const tag of timeTags) {
            const rect = {
                x: Math.round(tag.center - tag.size / 2),
                y: last.bottom - 6 - tagHeight,
                width: tag.size,
                height: tagHeight
            };
            drawTag(rect, tag.text, background, textColor, 1, MARKER_BORDER);
            tag.marker.tags.push(rect);
        }

        if (xMarkers.length == 2 && xMarkers.every(marker => marker.inside)) {
            const left = Math.min(xMarkers[0].position, xMarkers[1].position);
            const right = Math.max(xMarkers[0].position, xMarkers[1].position);
            const text =
                "Δ " +
                this.formatMarkerDistance(
                    Math.min(positions.x1, positions.x2),
                    Math.max(positions.x1, positions.x2)
                );
            const textWidth = ctx.measureText(text).width;
            const y = Math.round(topY + tagHeight + 6 + tagHeight / 2) + 0.5;
            ctx.fillStyle = textColor;
            ctx.textBaseline = "middle";
            if (right - left >= textWidth + 16) {
                // on the line between the markers
                const middle = (left + right) / 2;
                ctx.strokeStyle = xColor;
                ctx.globalAlpha = 0.7;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(left, y);
                ctx.lineTo(middle - textWidth / 2 - 6, y);
                ctx.moveTo(middle + textWidth / 2 + 6, y);
                ctx.lineTo(right, y);
                ctx.stroke();
                ctx.globalAlpha = 1;
                ctx.textAlign = "center";
                ctx.fillText(text, middle, y);
            } else if (right + 6 + textWidth <= plotRight - 2) {
                // beside them
                ctx.textAlign = "left";
                ctx.fillText(text, right + 6, y);
            } else {
                ctx.textAlign = "right";
                ctx.fillText(text, left - 6, y);
            }
        }

        // the Y markers: the names and the values at the right edge (out of
        // the plot with an arrow at the top or the bottom edge)
        if (trace && axis) {
            const unit = getUnitName(trace.unit);
            const tagColor = getContrastText(trace.color);
            const valueTags = yMarkers.map(marker => {
                const value = formatMarkerValue(positions[marker.id], unit);
                const name = marker.id.toUpperCase();
                const text =
                    marker.position < axis.plot.top
                        ? `▴ ${name} ${value}`
                        : marker.position > axis.plot.bottom
                          ? `▾ ${name} ${value}`
                          : `${name} ${value}`;
                return {
                    marker,
                    text,
                    size: tagHeight,
                    center: marker.position
                };
            });
            // under the names of the X markers (at the top of the first
            // plot)
            placeApart(
                valueTags,
                xMarkers.length > 0 && axis.plot == first
                    ? topY + tagHeight + 3
                    : axis.plot.top + 1,
                axis.plot.bottom - 1
            );
            for (const tag of valueTags) {
                const width = tagWidth(tag.text);
                const rect = {
                    x: plotRight - 2 - width,
                    y: Math.round(tag.center - tagHeight / 2),
                    width,
                    height: tagHeight
                };
                drawTag(
                    rect,
                    tag.text,
                    trace.color,
                    tagColor,
                    tag.marker.inside ? 1 : MARKER_OUTSIDE_ALPHA
                );
                tag.marker.tags.push(rect);
            }
        }

        ctx.font = FONT;
    }

    // The plot drawn again for a screenshot (with the markers, without the
    // readout at the mouse): the canvas, to be used right away (the next
    // frame draws it again); undefined if nothing is drawn.
    drawForCapture() {
        this.mouse = undefined;
        this.readoutWidths = undefined;
        this.draw();
        this.needsDraw = true;
        const canvas = this.canvas;
        if (!this.layout || canvas.width == 0 || canvas.height == 0) {
            return undefined;
        }
        return canvas;
    }

    // the background of the plot (of its card): the rings of the readout
    // dots, the marker dots and time tags
    private getBackgroundColor() {
        return getComputedStyle(this.container.parentElement ?? this.container)
            .backgroundColor;
    }
}

// the position at the mouse: "t = +12.5 ms", "1.250 V"
function formatReadoutPosition(axis: ScopeXAxis, position: number) {
    return axis.isTime
        ? "t = " + withSign(formatTime(position), position, true)
        : formatXPosition(axis, position);
}

// the font size of the tags of the markers in the plot (px)
function getMarkerTagFontSize(readoutSize: number) {
    return Math.round(readoutSize * MARKER_TAG_FONT_SCALE);
}

function inRect(rect: Rect, x: number, y: number) {
    return (
        x >= rect.x &&
        x <= rect.x + rect.width &&
        y >= rect.y &&
        y <= rect.y + rect.height
    );
}

// Tags along a line (their centers and sizes) inside min .. max, two of
// them apart: they move away from each other by the same amount, from an
// end the other one moves on.
function placeApart(
    tags: { center: number; size: number }[],
    min: number,
    max: number,
    gap: number = 4
) {
    // in the order of their places (also when both are at an end)
    const [a, b] =
        tags.length == 2 && tags[1].center < tags[0].center
            ? [tags[1], tags[0]]
            : [tags[0], tags[1]];
    for (const tag of tags) {
        tag.center = clamp(tag.center, min + tag.size / 2, max - tag.size / 2);
    }
    if (tags.length != 2) {
        return;
    }
    const needed = (a.size + b.size) / 2 + gap;
    const overlap = needed - (b.center - a.center);
    if (overlap <= 0) {
        return;
    }
    a.center -= overlap / 2;
    b.center += overlap / 2;
    if (a.center < min + a.size / 2) {
        a.center = min + a.size / 2;
        b.center = a.center + needed;
    } else if (b.center > max - b.size / 2) {
        b.center = max - b.size / 2;
        a.center = b.center - needed;
    }
}

// "100 SPS", from a second on "1 min per point"
function formatPeriodRate(period: number) {
    return period < 1
        ? formatRate(+(1 / period).toPrecision(3))
        : `${formatDuration(period)} per point`;
}

// the text color on the color (#rgb or #rrggbb): dark on a light color,
// else white
function getContrastText(color: string) {
    let hex = color.trim().replace(/^#/, "");
    if (hex.length == 3) {
        hex = hex.replace(/./g, digit => digit + digit);
    }
    if (!/^[0-9a-f]{6}/i.test(hex)) {
        return "#fff";
    }
    const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.62 ? "#16191c" : "#fff";
}

// the text cut with an ellipsis to the width (px) in the font of ctx
function fitText(ctx: CanvasRenderingContext2D, text: string, width: number) {
    if (ctx.measureText(text).width <= width) {
        return text;
    }
    let cut = text;
    while (cut.length > 1 && ctx.measureText(cut + "…").width > width) {
        cut = cut.slice(0, -1);
    }
    return cut + "…";
}

// Render an offscreen PNG thumbnail showing ONLY scales and chart content
// (no measurements, markers, triggers, readout, or toolbars).
export function renderScopeThumbnail(
    model: ScopeModel,
    width: number = 800,
    height: number = 480
): Buffer {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;

    const dark = model.darkTheme;
    const colors = dark
        ? {
              backgroundColor: "#212529",
              textColor: "#dee2e6",
              mutedColor: "rgba(222, 226, 230, 0.75)",
              gridColor: "rgba(160, 160, 160, 0.22)"
          }
        : {
              backgroundColor: "#ffffff",
              textColor: "#212529",
              mutedColor: "rgba(33, 37, 41, 0.75)",
              gridColor: "rgba(128, 128, 128, 0.25)"
          };

    const scopeCanvas = new ScopeCanvas(model, { offscreen: true });
    scopeCanvas.renderToContext(ctx, width, height, 1, colors, {
        showOverlays: false
    });
    scopeCanvas.destroy();

    const url = canvas.toDataURL("image/png");
    return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
}

// The scope: the toolbar (run, acquisition, trigger, markers, zoom), a card
// per trace, the plot with the scales panel next to it, the markers strip,
// the measure bar, the spectrum.
// The details of the event selected in the lane of the events, and of the
// ones at the same place, over the plot at it.
class EventDetails {
    element = h("div", { className: "EezStudio_Scope_EventDetails" });
    private key = "";

    constructor(private history: HistoryScopeModel) {
        this.close = () => history.selectEvent(undefined);
        // not a drag in the plot
        for (const type of ["pointerdown", "wheel", "dblclick"]) {
            this.element.addEventListener(type, event =>
                event.stopPropagation()
            );
        }
        this.hide();
    }

    private close: () => void;

    // in a recording also as its time axis has it
    private formatTime(time: number) {
        const text = formatDateTime(time, 1e-3);
        const { recording } = this.history;
        const { ref } = this.history.getFullTimeWindow();
        return recording
            ? `${formatMarkerTime(time - ref, true)} · ${text}`
            : text;
    }

    hide() {
        setVisible(this.element, false);
    }

    show(events: ScopeEvent[], selected: ScopeEvent, x: number) {
        const shown = events.includes(selected)
            ? events
            : [selected, ...events];
        const key = JSON.stringify(
            shown.map(event => [event.time, event.title, event.lines])
        );
        if (key != this.key) {
            this.key = key;
            // the selected one is always there
            const first = clamp(
                shown.indexOf(selected) - (EVENT_DETAILS_MAX >> 1),
                0,
                Math.max(0, shown.length - EVENT_DETAILS_MAX)
            );
            const listed = shown.slice(first, first + EVENT_DETAILS_MAX);
            this.element.replaceChildren(
                h(
                    "button",
                    {
                        type: "button",
                        className: "EezStudio_Scope_GhostButton close",
                        title: "Close",
                        onclick: () => this.close()
                    },
                    svgIcon(ICONS.close, 14)
                ),
                ...listed.map(event =>
                    h(
                        "div",
                        {
                            className:
                                "event" + (event == selected ? " selected" : "")
                        },
                        h("span", {
                            className: "dot",
                            style: { backgroundColor: event.color }
                        }),
                        h(
                            "div",
                            null,
                            h("div", { className: "title" }, event.title),
                            ...event.lines.map(line => h("div", null, line)),
                            event.action
                                ? h(
                                      "button",
                                      {
                                          type: "button",
                                          className: "EezStudio_Scope_LinkButton",
                                          onclick: () =>
                                              void runAction(event.action!.run)
                                      },
                                      event.action.label
                                  )
                                : null,
                            h(
                                "div",
                                { className: "time" },
                                this.formatTime(event.time)
                            )
                        )
                    )
                ),
                shown.length > listed.length
                    ? h(
                          "div",
                          { className: "time" },
                          `${shown.length - listed.length} more here, zoom in to see them`
                      )
                    : ""
            );
        }
        setVisible(this.element, true);
        const parent = this.element.parentElement;
        if (parent) {
            const width = this.element.offsetWidth;
            const left =
                x + 10 + width <= parent.clientWidth ? x + 10 : x - 10 - width;
            this.element.style.left = `${Math.max(0, left)}px`;
        }
    }
}

// the DLOG file with its picture in the history of the instrument
function logDlog(
    instrumentId: string,
    data: Buffer,
    comment: string,
    darkTheme: boolean
) {
    let thumbnail: Buffer | undefined;
    try {
        const thumbModel = new DlogChartModel(data, darkTheme);
        thumbnail = renderScopeThumbnail(thumbModel, 800, 480);
    } catch (err) {
        console.error("Failed to render DLOG thumbnail:", err);
    }

    log(
        activityLogStore,
        {
            oid: instrumentId,
            type: "instrument/file-attachment",
            message: JSON.stringify({
                state: "success",
                fileType: { ext: "dlog", mime: MIME_EEZ_DLOG },
                dataLength: data.length,
                note: JSON.stringify([{ insert: comment }]),
                thumbnailTheme: darkTheme ? "dark" : "light"
            }),
            data,
            thumbnail
        },
        { undoable: false }
    );
    notification.success("DLOG chart added to the history of the instrument");
}

// A part of the field history or a recording, patch: how the chart looks. A
// recording keeps its own comment (or its name) in the file.
export function logHistoryDlog(
    instrumentId: string,
    { data, recording, start, end, period, isReduced }: HistoryDlog,
    patch: DlogMetaPatch,
    darkTheme: boolean
) {
    const rate = formatPeriodRate(period);
    const comment = `${recording ?? "Field history"}, ${formatDateTime(start, (end - start) / 1000)}, ${formatDuration(end - start)}, ${rate}`;
    logDlog(
        instrumentId,
        updateDlogMeta(
            data,
            recording == undefined ? { ...patch, comment } : patch
        ),
        comment,
        darkTheme
    );
    if (isReduced) {
        notification.info(
            `There are too many samples for a DLOG chart, it has their averages (${rate})`
        );
    }
}

export class ScopeView {
    element: HTMLElement;
    private disposers: (() => void)[] = [];
    private visible = false;
    private pendingListeners = new Set<() => void>();

    private scopeCanvas: ScopeCanvas;
    private toolbar: ScopeToolbar;
    private channels: ScopeChannels;
    private sidePanel: ScopeSidePanel;
    private markerBar: ScopeMarkerBar;
    private measureBar: ScopeMeasureBar;
    private spectrum: ScopeSpectrum;
    private plotCard: HTMLDivElement;
    // the measurements of the analog traces (by updateStats), for the
    // window of measureKey
    private stats = new Map<ScopeTrace, SampleStats | undefined>();
    private measureKey = "";
    // performance.now() of the next measurements (see MEASURE_MAX_LOAD)
    private nextMeasureTime = 0;

    // toolbarStart: an element in front of the toolbar
    constructor(
        public model: ScopeModel,
        options?: { toolbarStart?: HTMLElement }
    ) {
        this.element = h("div", {
            className:
                "EezStudio_Scope_View EezStudio_Scope_Page EezStudio_Scope_Scope"
        });
        // focused by a click in the plot, for Ctrl+C (see onCopy)
        this.element.tabIndex = -1;

        const resizeObserver = new ResizeObserver(() => this.checkVisible());
        resizeObserver.observe(this.element);
        this.addDisposer(() => resizeObserver.disconnect());

        this.scopeCanvas = new ScopeCanvas(model);
        this.addDisposer(() => this.scopeCanvas.destroy());

        this.sidePanel = new ScopeSidePanel(
            model,
            this.scopeCanvas
        );
        const live = isLiveScopeModel(model)
            ? model
            : undefined;
        const history = isHistoryScopeModel(model)
            ? model
            : undefined;
        this.toolbar = new ScopeToolbar(
            model,
            this.scopeCanvas,
            {
                addToHistory: live
                    ? () => this.addDlogToHistory()
                    : history
                      ? button => this.exportHistory(history, button)
                      : undefined,
                addScreenshot:
                    live || history
                        ? () => this.addScreenshotToHistory()
                        : undefined,
                copyScreenshot: () => this.copyScreenshot(),
                addBookmark: model.addBookmark
                    ? () => addBookmark(model)
                    : undefined,
                manageHistory: history && !history.recording
                    ? button => showManageMenu(history, button)
                    : undefined
            },
            options?.toolbarStart
        );
        this.channels = new ScopeChannels(
            model,
            this.scopeCanvas,
            this.sidePanel
        );
        this.markerBar = new ScopeMarkerBar(
            model,
            this.scopeCanvas
        );
        this.measureBar = new ScopeMeasureBar(
            model,
            this.scopeCanvas
        );

        this.plotCard = h(
            "div",
            { className: "EezStudio_Scope_Card EezStudio_Scope_PlotCard" },
            this.scopeCanvas.container
        );

        const scopeMain = h(
            "div",
            { className: "EezStudio_Scope_ScopeMain" },
            this.plotCard,
            this.sidePanel.element
        );
        // under the measure bar, it shares the height with scopeMain
        this.spectrum = new ScopeSpectrum(
            model,
            this.scopeCanvas,
            scopeMain,
            model.instrument
                ? parameters => this.saveDlog(parameters)
                : undefined
        );
        this.addDisposer(() => this.spectrum.destroy());

        this.element.append(
            this.toolbar.element,
            this.channels.element,
            scopeMain,
            this.markerBar.element,
            this.measureBar.element,
            this.spectrum.element
        );

        if (history) {
            this.scopeCanvas.onEventLaneClick = time =>
                addBookmark(history, time);
        }
        if (live?.continueInHistory) {
            this.scopeCanvas.onContinueInHistory = (start, end) =>
                runAction(() => live.continueInHistory!(start, end));
        }

        // the steps of the grid: the time per division, the values per
        // division of the cards
        this.scopeCanvas.onScaleChange = () => {
            this.toolbar.updateScale();
            this.channels.updateScale();
        };

        // the canvas prevents the default of a press (the drags), so it
        // doesn't move the focus by itself
        this.scopeCanvas.container.addEventListener("pointerdown", () =>
            this.element.focus({ preventScroll: true })
        );
        document.addEventListener("copy", this.onCopy);
        this.addDisposer(() =>
            document.removeEventListener("copy", this.onCopy)
        );
        // the arrow keys move the marker dragged last
        this.element.addEventListener("keydown", event => {
            const target = event.target;
            if (
                event.ctrlKey ||
                event.altKey ||
                event.metaKey ||
                target instanceof HTMLInputElement ||
                target instanceof HTMLSelectElement ||
                target instanceof HTMLTextAreaElement ||
                (target instanceof HTMLElement && target.isContentEditable)
            ) {
                return;
            }
            if (this.scopeCanvas.nudgeMarker(event)) {
                event.preventDefault();
            }
        });

        this.listenModel(
            () => model.onScopeChange(() => this.scheduleUpdate())
        );
        if (live) {
            this.listenModel(
                () => live.onFieldsChange(() => this.scheduleUpdate())
            );
            this.listenModel(
                () => live.onStatusChange(() => this.scheduleStatusUpdate())
            );
        }
        if (history) {
            this.listenModel(
                () => history.onStatusChange(() => this.scheduleStatusUpdate())
            );
        }
        this.update();
        if (live || history) {
            this.toolbar.updateStatus();
        }

        // the auto ranges in the scales panel
        const timer = setInterval(() => {
            if (
                model.settings.scopeShowOptions &&
                this.element.clientWidth > 0
            ) {
                this.sidePanel.updateAxisRows();
            }
        }, OPTIONS_UPDATE_INTERVAL);
        this.addDisposer(() => clearInterval(timer));

        // the trigger status goes by the time too ("triggered", "auto")
        // and the values at the markers (the samples move under them)
        const statusTimer = setInterval(() => {
            if (this.element.clientWidth > 0) {
                if (live) {
                    this.toolbar.updateTriggerStatus();
                }
                this.markerBar.updateValues();
            }
        }, TRIGGER_STATUS_INTERVAL);
        this.addDisposer(() => clearInterval(statusTimer));

        // the measurements and the spectrum of the window shown
        const measureTimer = setInterval(() => {
            if (this.element.clientWidth > 0) {
                this.updateStats();
                this.spectrum.updateAnalysis();
            }
        }, MEASURE_INTERVAL);
        this.addDisposer(() => clearInterval(measureTimer));
    }

    mounted() {
        this.checkVisible();
    }

    private checkVisible() {
        const visible =
            this.element.clientWidth > 0 || this.element.clientHeight > 0;
        if (visible == this.visible) {
            return;
        }
        this.visible = visible;
        if (isHistoryScopeModel(this.model)) {
            this.model.setShown(visible);
        }
        if (visible) {
            const listeners = Array.from(this.pendingListeners);
            this.pendingListeners.clear();
            for (const listener of listeners) {
                listener();
            }
            this.updateStats(true);
            this.spectrum.updateAnalysis(true);
        }
    }

    private scheduleUpdate() {
        if (this.visible) {
            this.update();
        } else {
            this.pendingListeners.add(() => this.update());
        }
    }

    private scheduleStatusUpdate() {
        if (this.visible) {
            this.toolbar.updateStatus();
        } else {
            this.pendingListeners.add(() => this.toolbar.updateStatus());
        }
    }

    private listenModel(subscribe: () => () => void) {
        this.disposers.push(subscribe());
    }

    private addDisposer(disposer: () => void) {
        this.disposers.push(disposer);
    }

    destroy() {
        for (const disposer of this.disposers) {
            disposer();
        }
        this.disposers = [];
        if (this.visible && isHistoryScopeModel(this.model)) {
            this.model.setShown(false);
        }
    }

    // The measurements of the analog traces in the time window shown, again
    // only if the window or the samples changed (not while stopped), and
    // after a pause at least MEASURE_MAX_LOAD times longer than they took
    // (forced: without the pause, for a screenshot).
    private updateStats(force: boolean = false) {
        if (!force && performance.now() < this.nextMeasureTime) {
            return;
        }
        const model = this.model;
        const capture = isLiveScopeModel(model)
            ? model.scopeShownCapture
            : undefined;
        const { start, end } = getMeasuredWindow(
            model,
            this.scopeCanvas.getTimeWindow(capture)
        );
        const traces = model.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
        const key = JSON.stringify([
            start,
            end,
            capture?.capturedAt,
            traces.map(trace => [
                trace.key,
                this.scopeCanvas.bufferOf(trace, capture).getNewestTime(),
                this.scopeCanvas.bufferOf(trace, capture).size,
                this.scopeCanvas.bufferOf(trace, capture).revision,
                this.scopeCanvas.bufferOf(trace, capture).statsRevision,
                getStatsOptions(trace.measurements)
            ])
        ]);
        if (key == this.measureKey) {
            return;
        }
        this.measureKey = key;
        const startTime = performance.now();
        this.stats = new Map(
            traces.map(trace => [
                trace,
                this.scopeCanvas
                    .bufferOf(trace, capture)
                    .getStats(start, end, getStatsOptions(trace.measurements))
            ])
        );
        // with the texts shown, they can take a layout of the window
        this.channels.updateStats(this.stats);
        this.measureBar.updateStats(this.stats);
        const endTime = performance.now();
        this.nextMeasureTime =
            endTime + (endTime - startTime) * (1 / MEASURE_MAX_LOAD - 1);
    }

    // The samples of the traces shown in the time window shown (of the
    // capture of the trigger shown): of the fastest trace at its rate, a
    // slower trace has the sample shown at each of those times (held, not
    // interpolated). Undefined (with a warning) if there are none.
    private getWindowSamples() {
        const model = this.model;
        if (!isLiveScopeModel(model)) {
            return undefined;
        }
        const capture = model.scopeShownCapture;
        const { start, end } = this.scopeCanvas.getTimeWindow(capture);
        const bufferOf = (trace: ScopeTrace) =>
            this.scopeCanvas.bufferOf(trace, capture);

        // the traces shown
        const traces = model.traces.filter(
            trace => !trace.hidden && bufferOf(trace).period > 0
        );
        let reference: ScopeTrace | undefined;
        for (const trace of traces) {
            if (
                !reference ||
                bufferOf(trace).period < bufferOf(reference).period
            ) {
                reference = trace;
            }
        }
        const referenceBuffer = reference ? bufferOf(reference) : undefined;
        if (!reference || !(referenceBuffer instanceof SampleBuffer)) {
            notification.warn("No samples in the time shown");
            return undefined;
        }
        const samples = referenceBuffer.getSamples(start, end);
        if (!samples) {
            notification.warn("No samples in the time shown");
            return undefined;
        }

        const period = referenceBuffer.period;
        const count = samples.values.length;
        // the middle of the first sample (the time of a sample of a bit field
        // is its start)
        const firstTime =
            referenceBuffer.getTime(samples.first) +
            (reference.bits ? period / 2 : 0);
        const channels = traces.map(trace =>
            trace == reference
                ? samples.values
                : bufferOf(trace).getValuesAt(
                      firstTime,
                      period,
                      count,
                      trace.bits
                  )
        );
        return { traces, period, count, firstTime, channels };
    }

    // The traces in the time window shown as a DLOG chart in the history of
    // the instrument (see dlog-writer.ts and getWindowSamples), as the device
    // records them: a float column per analog trace, a bit column per pin
    // drawn of a bit field, the names and the colors from the catalogs.
    private addDlogToHistory() {
        const model = this.model;
        if (!isLiveScopeModel(model)) {
            return;
        }
        const samples = this.getWindowSamples();
        if (!samples) {
            return;
        }
        const { traces, period, count, firstTime, channels } = samples;
        const startTime = firstTime - period / 2;

        const columns: DlogColumn[] = [];
        const viewColumns: DlogViewColumn[] = [];
        traces.forEach((trace, i) => {
            const catalog = model.getTraceCatalog(trace);
            const field = catalog?.field;
            const { label, ...nameAndColors } = getTraceColumn(model, trace);
            if (trace.bits) {
                for (const pin of trace.shownPins) {
                    viewColumns.push({ trace, bit: pin.bit });
                    columns.push({
                        values: channels[i],
                        bitIndex: pin.bit,
                        unit: DlogUnit.UNIT_NONE,
                        rangeMin: 0,
                        rangeMax: 1,
                        label: `${label}${pin.bit + 1}`,
                        pinLabel: field?.pinLabels[pin.bit],
                        ...nameAndColors
                    });
                }
            } else {
                const range = trace.fullRange;
                const hasRange = range != undefined && range.min < range.max;
                viewColumns.push({ trace });
                columns.push({
                    values: channels[i],
                    unit:
                        field && field.unit != 255
                            ? field.unit
                            : DlogUnit.UNIT_NONE,
                    rangeMin: hasRange ? range.min : 0,
                    rangeMax: hasRange ? range.max : 1,
                    label,
                    ...nameAndColors
                });
            }
        });

        const view = getDlogView(model, viewColumns, {
            window: this.scopeCanvas.getTimeWindow(model.scopeShownCapture),
            toPosition: time => time - startTime
        });

        const comment = `Scope, ${formatRate(
            Math.max(1, Math.round(1 / period))
        )}, ${formatTime(count * period)}`;
        this.saveDlog({
            comment,
            startTime,
            period,
            rowType: RowType.INTERVAL,
            numRows: count,
            columns: columns.map((column, i) => ({
                ...column,
                ...view.columns[i]
            })),
            viewState: view.viewState
        });
    }

    // Into the history of the instrument. The start time is the one of a
    // sample of the model.
    private saveDlog(parameters: DlogParameters) {
        const { model } = this;
        logDlog(
            model.instrument!.id,
            encodeDlog({
                ...parameters,
                startTime: Math.max(
                    0,
                    Math.floor(model.getUtcTime(parameters.startTime))
                )
            }),
            parameters.comment,
            model.darkTheme
        );
    }

    // of a recording all of it
    private exportHistory(history: HistoryScopeModel, button: HTMLElement) {
        const save = (start: number, end: number) =>
            void runAction(() => this.exportToHistory(history, start, end));
        if (history.recording) {
            const { start, end } = history.getFullTimeWindow();
            save(start, end);
        } else {
            chooseRange(history, button, save);
        }
    }

    // The traces of the field history in the time range as a DLOG chart in
    // the history of the instrument: BB3+ makes the file, with all samples.
    private async exportToHistory(
        history: HistoryScopeModel,
        start: number,
        end: number
    ) {
        const dlog = await history.exportDlog(start, end);
        if (!dlog) {
            return;
        }
        let view: DlogView;
        if (history.recording) {
            // the 0 of its file and of its markers is its trigger
            view = history.getDlogView(dlog.columns);
        } else {
            const file = decodeDlog(dlog.data, unit => unit);
            const xStart = file?.xAxis.range.min ?? 0;
            view = getDlogView(history, dlog.columns, {
                window: this.scopeCanvas.getTimeWindow(),
                toPosition: time => xStart + time - dlog.start
            });
        }
        logHistoryDlog(
            history.instrument.id,
            dlog,
            view,
            this.model.darkTheme
        );
    }

    // Ctrl+C (Edit > Copy fires the "copy" event on the focused element, or
    // on the body if none) copies the screenshot while the scope is shown:
    // not with text selected, in an input or in a dialog. Ctrl+Shift+C is
    // Connect/Disconnect of the instrument window.
    private onCopy = (event: ClipboardEvent) => {
        if (event.defaultPrevented || this.element.clientWidth == 0) {
            return;
        }
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed) {
            return;
        }
        const target = event.target;
        if (
            !(target instanceof HTMLElement) ||
            !(this.element.contains(target) || target == document.body) ||
            target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target.isContentEditable ||
            document.querySelector(".modal.show")
        ) {
            return;
        }
        event.preventDefault();
        this.copyScreenshot();
    };

    // The plot as drawn now as a PNG image (see composeScreenshot), under it
    // the time and the values per division of the traces drawn and the
    // measurements of the measure bar, made again for the window drawn;
    // undefined (with a warning) if nothing is drawn.
    private async captureScreenshot() {
        const logo = await loadScreenshotLogo(this.model.darkTheme);
        const plot = this.scopeCanvas.drawForCapture();
        if (!plot) {
            notification.warn("Nothing is drawn");
            return undefined;
        }
        this.updateStats(true);
        const time = this.scopeCanvas.scale.time;
        const timeItems =
            time > 0
                ? [
                      {
                          label: getXAxis(this.model).isTime ? "Time" : "X",
                          value: `${isHistoryScopeModel(this.model) ? formatDuration(time) : formatStep(this.model, time)}/div`
                      }
                  ]
                : [];
        return composeScreenshot(
            plot,
            this.plotCard,
            [
                {
                    title: "Scale",
                    items: [...timeItems, ...this.channels.getScaleItems()]
                },
                {
                    title: "Measure",
                    items: this.measureBar.getScreenshotItems(this.stats)
                }
            ],
            logo
        );
    }

    // the screenshot to the clipboard, not saved
    private async copyScreenshot() {
        const data = await this.captureScreenshot();
        if (!data) {
            return;
        }
        clipboard.writeImage(nativeImage.createFromBuffer(data));
        notification.success("Screenshot copied to the clipboard");
    }

    // The screenshot in the history of the instrument (it can be saved or
    // copied to the clipboard there), with the rate and the time shown in
    // its note.
    private async addScreenshotToHistory() {
        const model = this.model;
        const history = isHistoryScopeModel(model);
        if (!isLiveScopeModel(model) && !history) {
            return;
        }
        const data = await this.captureScreenshot();
        if (!data) {
            return;
        }
        const { start, span } = this.scopeCanvas.getTimeWindow();
        const comment = history
            ? `${model.recording?.name ?? "Field history"}, ${formatDateTime(start, span / 1000)}, ${formatDuration(span)}`
            : `Scope screenshot, ${formatRate(
                  model.settings.scopeRate
              )}, ${formatTime(span)}`;
        log(
            activityLogStore,
            {
                oid: model.instrument.id,
                type: "instrument/file-attachment",
                message: JSON.stringify({
                    state: "success",
                    fileType: { ext: "png", mime: "image/png" },
                    dataLength: data.length,
                    note: JSON.stringify([{ insert: comment }])
                }),
                data
            },
            { undoable: false }
        );
        notification.success("Screenshot added to the history of the instrument");
    }

    private update() {
        this.scopeCanvas.invalidate();
        this.toolbar.update();
        this.channels.update();
        this.sidePanel.update();
        this.markerBar.update();
        this.measureBar.update();
        this.spectrum.update();
        // the cards and the measurements made again have the values (a new
        // trace gets them with the next measurements)
        this.channels.updateStats(this.stats);
        this.measureBar.updateStats(this.stats);
    }
}
