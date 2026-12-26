// Tests of the edits at the end of a DLOG file and of the chart that shows and
// changes them. The fields are also made here byte by byte, as the
// description of the format has them.
// Run after build: node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import zlib from "node:zlib";

const require = createRequire(import.meta.url);
require("app-module-path").addPath(path.resolve(import.meta.dirname, "../../build"));

const { RowType, ScaleType, Unit, decodeDlog, getRowType } = require("instrument/window/waveform/dlog-file");
const { DLOG_MEASUREMENT_KINDS, cutEdits, decodeEditFields, encodeEditFields, readEditFields } = require("instrument/window/waveform/dlog-edits");
const { encodeDlog, updateDlogMeta } = require("instrument/window/waveform/ui/dlog-writer");
const { DlogChartModel } = require("instrument/window/waveform/ui/dlog-chart-model");
const { HistoryBuffer } = require("instrument/window/waveform/ui/history-buffer");
const { formatMeasurement, isMeasurable } = require("instrument/window/waveform/ui/scope-measurements");
const { getMeasuredWindow, getXAxis } = require("instrument/window/waveform/ui/scope-model");
const { getLogarithmicTicks } = require("instrument/window/waveform/ui/scope-common");
const { fitRange, moveRange, zoomRange } = require("instrument/window/waveform/ui/axis-range");

////////////////////////////////////////////////////////////////////////////////
// by the description of the format

const u8 = value => Buffer.from([value]);
const u16 = value => {
    const buffer = Buffer.alloc(2);
    buffer.writeUInt16LE(value);
    return buffer;
};
const u32 = value => {
    const buffer = Buffer.alloc(4);
    buffer.writeUInt32LE(value);
    return buffer;
};
const float = value => {
    const buffer = Buffer.alloc(4);
    buffer.writeFloatLE(value);
    return buffer;
};
const double = value => {
    const buffer = Buffer.alloc(8);
    buffer.writeDoubleLE(value);
    return buffer;
};

function field(id, ...parts) {
    const value = Buffer.concat(parts.map(part => (typeof part == "string" ? Buffer.from(part) : part)));
    return Buffer.concat([u16(3 + value.length), u8(id), value]);
}

function slot(number, fields, size) {
    const content = Buffer.concat([u32(number), u32(fields.length), fields]);
    return Buffer.concat([u32(zlib.crc32(content)), content, Buffer.alloc(size - 4 - content.length)]);
}

function edits(a, b, size = 4096) {
    return Buffer.concat([a, b, u32(size), u32(0), Buffer.from("EEZ-EDIT")]);
}

const comment = text => field(1, text);

function makeFile({ numRows = 100, columns = 2, ...others } = {}) {
    return encodeDlog({
        comment: "of the header",
        startTime: 1700000000,
        period: 0.1,
        numRows,
        columns: Array.from({ length: columns }, (_, column) => ({
            values: Float32Array.from({ length: numRows }, (_, row) => (column + 1) * (row + 1)),
            unit: column % 2 ? Unit.UNIT_AMPER : Unit.UNIT_VOLT,
            rangeMin: 0,
            rangeMax: 1000,
            label: `C${column + 1}`
        })),
        bookmarks: [{ sampleIndex: 3, text: "header" }],
        ...others
    });
}

const open = (file, dark = true) => new DlogChartModel(file, dark);
const decode = file => decodeDlog(file, unit => unit);

////////////////////////////////////////////////////////////////////////////////

test("the slot with the higher number counts, a damaged one doesn't", () => {
    const file = makeFile();
    const read = (a, b) => decode(Buffer.concat([file, edits(a, b)])).comment;
    const empty = Buffer.alloc(4096);
    const old = slot(4, comment("old"), 4096);
    const newer = slot(5, comment("new"), 4096);
    assert.equal(decode(file).comment, "of the header");
    assert.equal(read(old, empty), "old");
    assert.equal(read(empty, old), "old");
    assert.equal(read(old, newer), "new");
    assert.equal(read(newer, old), "new");
    const damaged = Buffer.from(newer);
    damaged[13] ^= 1;
    assert.equal(read(old, damaged), "old");
    assert.equal(read(damaged, damaged), "of the header");
    // a length that is not in the slot
    const tooLong = Buffer.from(newer);
    tooLong.writeUInt32LE(5000, 8);
    assert.equal(read(tooLong, old), "old");
    // another size of the slots
    assert.equal(decode(Buffer.concat([file, edits(slot(1, comment("large"), 9216), slot(0, comment(""), 9216), 9216)])).comment, "large");
    // cut off: no edits
    const cut = Buffer.concat([file, edits(old, newer)]).subarray(0, -1);
    assert.equal(decode(cut).comment, "of the header");
});

test("the end of the file as Studio writes it", () => {
    const file = makeFile();
    const saved = updateDlogMeta(file, { comment: "x".repeat(4000) });
    assert.ok(saved.subarray(0, file.length).equals(file));
    const footer = saved.subarray(-16);
    const size = footer.readUInt32LE(0);
    assert.equal(size, 6144);
    assert.equal(footer.readUInt32LE(4), 0);
    assert.equal(footer.toString("ascii", 8), "EEZ-EDIT");
    assert.equal(saved.length, file.length + 2 * size + 16);
    const a = saved.subarray(file.length, file.length + size);
    const length = a.readUInt32LE(8);
    assert.equal(a.readUInt32LE(4), 1);
    assert.equal(a.readUInt32LE(0), zlib.crc32(a.subarray(4, 12 + length)));
    assert.ok(a.subarray(12, 12 + length).equals(comment("x".repeat(4000))));
    assert.ok(saved.subarray(file.length + 12 + length, -16).every(byte => byte == 0));
    // the edits there before are replaced
    const again = updateDlogMeta(saved, { comment: "short" });
    assert.equal(again.length, file.length + 2 * 4096 + 16);
    assert.equal(decode(again).comment, "short");
    assert.ok(Buffer.from(cutEdits(again)).equals(file));
    const twice = Buffer.concat([saved, again.subarray(file.length)]);
    assert.ok(Buffer.from(cutEdits(twice)).equals(file));
});

test("every field, byte by byte", () => {
    const analysis = Buffer.concat([u8(1 | 2 | 4 | 8 | 16 | 32 | 64), ...[1, 2, 0.1, 0.2, 10, 100, 1.5, 9.5, 0.15, 50].map(double), u16(3)]);
    const fields = Buffer.concat([
        comment("The comment"),
        field(6, u32(2)),
        field(69, u32(5), "five"),
        field(69, u32(7), "šest"),
        field(47, u8(2), u8(1)),
        field(48, u8(1), "Dark=#112233;Light=#445566;Other=#778899"),
        field(49, u8(1), u32((1 << 19) | 3)),
        field(60, double(2.5)),
        field(61, double(4.5)),
        field(62, u8(1 | 2 | 4 | 8 | 16), u8(19)),
        field(63, u8(Unit.UNIT_VOLT), u8(3 | 4 | 8 | 16), double(1), double(2), double(3), double(4)),
        field(63, u8(254), u8(0), double(0), double(1)),
        field(64, u8(1 | 4 | 8 | 16), u16(2), double(1.5), double(3), double(20), double(0), u8(2)),
        field(65, Buffer.from([1 | 2 | 4 | 8 | 16 | 32 | 64, 1, 2, 0, 2, 3]), u16(2), u16(1), u16(50), float(0.5), double(50), double(120), double(0.9)),
        field(67, analysis),
        field(66, u16(2), u16(1)),
        field(68, u8(5)),
        field(200, u8(1), "anything")
    ]);
    const decoded = decodeEditFields(fields);
    assert.deepEqual(decoded, {
        comment: "The comment",
        bookmarks: [
            { sampleIndex: 5, text: "five" },
            { sampleIndex: 7, text: "šest" }
        ],
        columns: [{ customColor: "Dark=#112233;Light=#445566;Other=#778899", measurements: ["mean", "rms", "integral"] }, { hidden: true }],
        viewState: {
            xSpan: 2.5,
            xEnd: 4.5,
            alignAxes: true,
            showOptions: true,
            channelColors: true,
            unitLanes: true,
            measureMarkers: true,
            readoutSize: 19,
            yAxes: [
                { unit: Unit.UNIT_VOLT, mode: "fixed", includeZero: true, side: "right", min: 1, max: 2, enteredMin: 3, enteredMax: 4 },
                { unit: 254, mode: "full", includeZero: false, side: "left", min: 0, max: 1 }
            ],
            markers: { markersX: true, markersY: false, markerTraceColumn: 2, x1: 1.5, x2: 3, y1: 20, y2: NaN, selected: "x2" },
            spectrum: {
                shown: true, view: "harmonics", scale: "linear", axis: "linear", range: "harmonics", iecSmoothing: true, thdOf: "total",
                window: "flat-top", method: "iec", iecValue: "subgroup", average: "exp16", limitClass: "C", sourceColumn: 2,
                limitVoltageColumn: 1, harmonics: 50, height: 0.5, fundamental: 50, limitPower: 120, limitPowerFactor: 0.9
            },
            analysis: {
                analysed: { from: 1, to: 2 },
                signalZoom: { from: 0.1, to: 0.2 },
                spectrumZoom: { from: 10, to: 100 },
                harmonicsZoom: { from: 1.5, to: 9.5 },
                signalCursor: 0.15,
                spectrumCursor: 50,
                selectedHarmonic: 3
            },
            traces: [2, 1]
        },
        unknownFields: decoded.unknownFields
    });
    assert.deepEqual(decoded.unknownFields.map(bytes => Buffer.from(bytes)), [field(68, u8(5)), field(200, u8(1), "anything")]);
    // the same bytes, the order of the fields can be another one
    const encoded = encodeEditFields(decoded);
    assert.equal(encoded.length, fields.length);
    assert.deepEqual(decodeEditFields(encoded), decoded);
});

test("the last bit of the measurements is the total", () => {
    assert.equal(DLOG_MEASUREMENT_KINDS[19], "integral");
    assert.equal(DLOG_MEASUREMENT_KINDS.length, 20);
});

test("what is not known here stays in the file", () => {
    const drawer = field(68, u8(9));
    const file = Buffer.concat([makeFile(), edits(slot(7, Buffer.concat([drawer, comment("c")]), 4096), Buffer.alloc(4096))]);
    const model = open(file);
    model.setTraceHidden(model.traces[1], true);
    const saved = model.toDlogBuffer();
    assert.ok(Buffer.from(readEditFields(saved)).includes(drawer));
    assert.equal(decode(saved).comment, "c");
    assert.equal(decode(saved).yAxes[1].hidden, true);
});

test("the comment and the bookmarks of the edits count", () => {
    const model = open(makeFile());
    assert.equal(model.comment, "of the header");
    assert.deepEqual(model.bookmarks.map(({ text }) => text), ["header"]);
    model.setComment("Čitav\ntekst");
    // to the rows, in their order
    model.setBookmarks([{ value: 5.04, text: "b" }, ...model.bookmarks, { value: 1000, text: "end" }]);
    const saved = model.toDlogBuffer();
    const again = open(saved);
    assert.equal(again.comment, "Čitav\ntekst");
    assert.deepEqual(again.dlog.bookmarks.map(({ sampleIndex, text }) => [sampleIndex, text]), [[3, "header"], [50, "b"], [99, "end"]]);
    // all of them deleted
    again.setBookmarks([]);
    assert.deepEqual(open(again.toDlogBuffer()).bookmarks, []);
    // not touched: not in the edits
    const other = open(makeFile());
    other.setTraceHidden(other.traces[0], true);
    const fields = decodeEditFields(readEditFields(other.toDlogBuffer()));
    assert.deepEqual([fields.comment, fields.bookmarks], [undefined, undefined]);
});

test("a file without the number of its rows has no edits, it gets one with them", () => {
    const file = Buffer.from(makeFile({ bookmarks: [] }));
    // DATA_SIZE is the field 7
    const dataSize = file.indexOf(Buffer.concat([u16(7), u8(5), u32(100)]));
    assert.ok(dataSize > 0);
    file.writeUInt32LE(0, dataSize + 3);
    const decoded = decode(file);
    assert.equal(decoded.length, 100);
    const model = open(file);
    model.setTraceHidden(model.traces[0], true);
    const saved = decode(model.toDlogBuffer());
    assert.deepEqual([saved.length, saved.yAxes[0].hidden, saved.getValue(99, 0)], [100, true, 100]);
});

test("the colors of a file for each theme stay, a new one is for all", () => {
    const color = "Dark=#112233;Light=#445566;Other=#778899";
    const file = updateDlogMeta(makeFile(), { columns: [{ customColor: color }, { customColor: "#ABCDEF" }] });
    const dark = open(file, true);
    assert.deepEqual(dark.traces.map(({ color }) => color), ["#112233", "#abcdef"]);
    dark.setDarkTheme(false);
    assert.equal(dark.traces[0].color, "#445566");
    dark.setTraceColor(dark.traces[1], "#1c7ed6");
    const saved = decode(dark.toDlogBuffer());
    assert.deepEqual(saved.yAxes.map(({ customColor }) => customColor), [color, "#1c7ed6"]);
});

test("the order of the traces", () => {
    const model = open(makeFile({ columns: 4 }));
    const labels = () => model.traces.map(({ name }) => name);
    assert.deepEqual(labels(), ["C1", "C2", "C3", "C4"]);
    assert.equal(decode(model.toDlogBuffer()).viewState?.traces, undefined);
    model.setScopeMarkersShown("y", true, { y1: 1, y2: 2 });
    model.moveTrace(model.traces[0], 2);
    assert.deepEqual(labels(), ["C2", "C3", "C1", "C4"]);
    // the first one was the one of the Y markers
    assert.equal(model.scopeMarkerTrace.name, "C1");
    model.moveTrace(model.traces[3], 0);
    assert.deepEqual(labels(), ["C4", "C2", "C3", "C1"]);
    const saved = model.toDlogBuffer();
    assert.deepEqual(decode(saved).viewState.traces, [4, 2, 3, 1]);
    const again = open(saved);
    assert.deepEqual(again.traces.map(({ name }) => name), ["C4", "C2", "C3", "C1"]);
    assert.equal(again.scopeMarkerTrace.name, "C1");
    // the ones that are not in the list are after the ones that are
    const some = open(updateDlogMeta(makeFile({ columns: 4 }), { viewState: { traces: [3] } }));
    assert.deepEqual(some.traces.map(({ name }) => name), ["C3", "C1", "C2", "C4"]);
});

test("the options are written when the file has them or they are not the default ones", () => {
    const model = open(makeFile());
    model.setTraceHidden(model.traces[0], true);
    const { viewState } = decode(model.toDlogBuffer());
    assert.equal(viewState?.unitLanes, undefined);
    assert.equal(viewState?.spectrum, undefined);
    assert.equal(viewState?.yAxes, undefined);

    const lanes = open(updateDlogMeta(makeFile(), { viewState: { alignAxes: false, unitLanes: true, readoutSize: 15 } }));
    assert.equal(lanes.settings.scopeUnitLanes, true);
    lanes.setScopeUnitLanes(false);
    assert.equal(decode(lanes.toDlogBuffer()).viewState.unitLanes, false);
});

test("measured between the X markers", () => {
    const model = open(makeFile());
    const full = model.getFullTimeWindow();
    const window = { start: 0, end: 9.9, ref: full.ref };
    assert.deepEqual(getMeasuredWindow(model, window), { start: 0, end: 9.9, isMarkers: false });
    model.setScopeMeasureMarkers(true);
    assert.equal(getMeasuredWindow(model, window).isMarkers, false);
    model.setScopeMarkersShown("x", true, { x1: 4, x2: 2 });
    assert.deepEqual(getMeasuredWindow(model, window), { start: 2, end: 4, isMarkers: true });
    assert.equal(open(model.toDlogBuffer()).settings.scopeMeasureMarkers, true);
});

test("the zoom, the cursor and the harmonic of the spectrum are of the time analysed", () => {
    const model = open(makeFile());
    model.setScopeSpectrum({ shown: true, axis: "log" });
    model.setScopeView(5, 7);
    model.setScopeSpectrumView({ zoom: { from: 1, to: 100 }, cursor: 50, harmonicsZoom: { from: 1.5, to: 7.5 }, selectedHarmonic: 3 });
    const saved = model.toDlogBuffer();
    const { analysis } = decode(saved).viewState;
    assert.deepEqual(analysis.analysed, { from: 2, to: 7 });
    // logarithms of the frequencies
    assert.deepEqual(analysis.spectrumZoom, { from: 0, to: 2 });
    assert.deepEqual([analysis.spectrumCursor, analysis.selectedHarmonic], [50, 3]);
    const again = open(saved);
    assert.deepEqual(again.settings.scopeSpectrumView, { zoom: { from: 1, to: 100 }, cursor: 50, harmonicsZoom: { from: 1.5, to: 7.5 }, selectedHarmonic: 3 });

    // of another time: not shown, but it stays in the file
    const other = open(updateDlogMeta(saved, { viewState: { ...decode(saved).viewState, xEnd: 9 } }));
    assert.deepEqual(other.settings.scopeSpectrumView, { selectedHarmonic: 0 });
    other.setTraceHidden(other.traces[1], true);
    assert.deepEqual(decode(other.toDlogBuffer()).viewState.analysis, analysis);
    // until there is something else
    other.setScopeSpectrumView({ cursor: 60 });
    const changed = decode(other.toDlogBuffer()).viewState.analysis;
    assert.deepEqual([changed.analysed, changed.spectrumCursor, changed.spectrumZoom], [{ from: 4, to: 9 }, 60, undefined]);
});

test("what only BB3+ shows of the analysis stays", () => {
    const analysis = { analysed: { from: 0, to: 9.9 }, signalZoom: { from: 1, to: 2 }, signalCursor: 1.5, selectedHarmonic: 0 };
    const markers = { markersX: true, markersY: false, markerTraceColumn: 0, x1: 1, x2: 2, y1: NaN, y2: NaN, selected: "x1" };
    const model = open(updateDlogMeta(makeFile(), { viewState: { analysis, markers } }));
    model.setTraceHidden(model.traces[1], true);
    const saved = decode(model.toDlogBuffer()).viewState;
    assert.deepEqual([saved.analysis.signalZoom, saved.analysis.signalCursor], [{ from: 1, to: 2 }, 1.5]);
    assert.equal(saved.markers.selected, "x1");
});

test("logarithmic axes: the positions are the logarithms", () => {
    // 1 Hz to 10 kHz
    const file = makeFile({
        numRows: 401, period: 0.01, xUnit: Unit.UNIT_HERTZ, xScaleType: ScaleType.LOGARITHMIC, xRangeMin: 0, xRangeMax: 4,
        yScaleType: ScaleType.LOGARITHMIC
    });
    const model = open(file);
    assert.deepEqual(getXAxis(model), { unit: "Hz", isTime: false, isLogarithmic: true });
    assert.equal(model.isLogarithmicY, true);
    const { start, end } = model.getFullTimeWindow();
    assert.deepEqual([start, Math.round(end * 1e6) / 1e6], [0, 4]);
    model.setBookmarks([{ value: 3, text: "1 kHz" }]);
    model.setScopeMarkersShown("x", true, { x1: 1, x2: 2 });
    const saved = decode(model.toDlogBuffer());
    assert.equal(saved.bookmarks[0].sampleIndex, 300);
    assert.equal(saved.viewState.markers.x2, 2);

    const labels = getLogarithmicTicks(0, 4, 800, 50).filter(({ hasLabel }) => hasLabel).map(({ value }) => value);
    assert.deepEqual(labels.slice(0, 5), [1, 2, 5, 10, 20]);
    assert.equal(labels.at(-1), 10000);
    // a part of a decade has round values too
    const part = getLogarithmicTicks(Math.log10(230), Math.log10(270), 800, 50).map(({ value }) => Math.round(value * 1e6) / 1e6);
    assert.ok(part.length >= 3 && part.every(value => value % 5 == 0), part.join());
});

test("the total is of the time, in hours of a current and a power", () => {
    const { xAxis: time, traces } = (() => {
        const model = open(makeFile({ numRows: 101 }));
        return { xAxis: getXAxis(model), traces: model.traces };
    })();
    // 1, 2, .. 101 at 0.1 s
    const stats = traces[0].buffer.getStats(0, 10.1);
    assert.ok(Math.abs(stats.integral - 515.1) < 1e-3, stats.integral);
    assert.match(formatMeasurement({ integral: 3600 }, "integral", "A"), /^1(\.0+)? Ah$/);
    assert.match(formatMeasurement({ integral: 1.8 }, "integral", "W"), /^500(\.0+)? uWh$/);
    assert.equal(isMeasurable("integral", time), true);
    const frequency = { unit: "Hz", isTime: false, isLogarithmic: false };
    assert.deepEqual(["mean", "integral", "freq"].map(kind => isMeasurable(kind, frequency)), [true, false, false]);
});

test("what a row is: a point, or all of the step", () => {
    const rowTypeField = rowType => field(16, u8(rowType));
    const files = {};
    for (const rowType of [undefined, RowType.UNKNOWN, RowType.POINT, RowType.INTERVAL]) {
        const file = makeFile({ rowType });
        assert.equal(decode(file).xAxis.rowType, rowType ?? RowType.UNKNOWN);
        assert.equal(file.includes(rowTypeField(RowType.POINT)), rowType == RowType.POINT);
        assert.equal(file.includes(rowTypeField(RowType.INTERVAL)), rowType == RowType.INTERVAL);
        files[rowType] = file;
    }
    assert.deepEqual(files[undefined], files[RowType.UNKNOWN]);
    // it stays when all of the file is written again: without the number of its rows it can't have the edits
    const file = makeFile({ rowType: RowType.INTERVAL, bookmarks: [] });
    const size = field(5, u32(100));
    file[file.indexOf(size) + 2] = 200;
    const again = updateDlogMeta(file, { comment: "new" });
    assert.ok(again.includes(size));
    assert.deepEqual([decode(again).comment, decode(again).length, decode(again).xAxis.rowType], ["new", 100, RowType.INTERVAL]);
});

// the same cases as in tests/unit/recording_test.cpp of BB3+
test("what a row is of a file that doesn't say it: an interval if the axis is the time", () => {
    const { UNIT_SECOND, UNIT_HERTZ } = Unit;
    const { LINEAR, LOGARITHMIC } = ScaleType;
    const { UNKNOWN, POINT, INTERVAL } = RowType;
    for (const [rowType, xUnit, xScaleType, expected] of [
        [UNKNOWN, UNIT_SECOND, LINEAR, INTERVAL],
        [UNKNOWN, UNIT_SECOND, LOGARITHMIC, POINT],
        [UNKNOWN, UNIT_HERTZ, LINEAR, POINT],
        [POINT, UNIT_SECOND, LINEAR, POINT],
        [INTERVAL, UNIT_HERTZ, LINEAR, INTERVAL],
        [7, UNIT_SECOND, LINEAR, INTERVAL]
    ]) {
        const file = makeFile({ rowType, xUnit, xScaleType });
        assert.equal(getRowType(decode(file).xAxis), expected);
        const model = open(file);
        assert.equal(model.rowType, expected);
        const { start, end } = model.getFullTimeWindow();
        assert.ok(Math.abs(end - start - (expected == POINT ? 9.9 : 10)) < 1e-5);
    }
});

// the same positions as in tests/unit/recording_test.cpp of BB3+
test("the rows that are measured: the points in the range, the intervals with their middle in it", () => {
    const step = Math.fround(0.02);
    const count = (rowType, from, to) => {
        const { buffer } = open(makeFile({ rowType, period: 0.02, xRangeMin: -2 })).traces[0];
        // (the values are the numbers of the rows from 1)
        const stats = buffer.getStats(-2 + from * step, -2 + to * step);
        return stats && [stats.min - 1, stats.max];
    };
    assert.deepEqual(count(RowType.INTERVAL, 0, 100), [0, 100]);
    assert.deepEqual(count(RowType.INTERVAL, 10.3, 20.3), [10, 20]);
    assert.deepEqual(count(RowType.INTERVAL, 10.6, 20.6), [11, 21]);
    assert.deepEqual(count(RowType.INTERVAL, 10.5, 20.5), [10, 21]);
    assert.equal(count(RowType.INTERVAL, 10.6, 11.4), undefined);
    assert.deepEqual(count(RowType.POINT, 0, 99), [0, 100]);
    assert.deepEqual(count(RowType.POINT, 10.3, 20.3), [11, 21]);
    assert.deepEqual(count(RowType.POINT, 10, 20), [10, 21]);
});

test("the rows of points are at their positions", () => {
    for (const xUnit of [Unit.UNIT_SECOND, Unit.UNIT_HERTZ]) {
        const model = open(makeFile({ rowType: RowType.POINT, xUnit, xRangeMin: -2 }));
        const { start, end } = model.getFullTimeWindow();
        assert.ok(Math.abs(start + 2) < 1e-9 && Math.abs(end - 7.9) < 1e-5);
        const { buffer } = model.traces[0];
        // the nearest one
        assert.deepEqual([-2, -1.96, -1.94, 7.9].map(time => buffer.getSampleAt(time, false).value), [1, 1, 2, 100]);
        assert.ok(Math.abs(buffer.getSampleAt(-1.94, false).time + 1.9) < 1e-6);
        model.setBookmarks([{ value: -1.96, text: "a" }, { value: -1.94, text: "b" }]);
        assert.deepEqual(decode(model.toDlogBuffer()).bookmarks.map(({ sampleIndex }) => sampleIndex), [0, 1]);
    }
});

test("the rows of intervals are where the recording has them", () => {
    const numRows = 100;
    const step = Math.fround(0.02);
    // an edge between the rows 49 and 50, and a bit with the same one
    const values = Float32Array.from({ length: numRows }, (_, row) => (row < 50 ? 1 : 5));
    const bits = values.map(value => (value > 1 ? 1 : 0));
    const model = open(encodeDlog({
        comment: "",
        startTime: 1700000000,
        period: 0.02,
        rowType: RowType.INTERVAL,
        numRows,
        columns: [
            { values, unit: Unit.UNIT_VOLT, rangeMin: 0, rangeMax: 10, label: "U" },
            { values: bits, bitIndex: 0, unit: Unit.UNIT_NONE, rangeMin: 0, rangeMax: 1, label: "DIN1" }
        ]
    }));
    const end = numRows * step;
    assert.deepEqual(model.getFullTimeWindow(), { start: 0, end, ref: 0, oldest: 0 });

    const segment = values => ({ time: 0, period: step, count: numRows, samples: true, values });
    const recording = new HistoryBuffer([segment(values)]);
    const recordedBits = new HistoryBuffer([segment(Float32Array.from(bits))], true);
    const voltage = model.traces.find(trace => !trace.bits).buffer;
    const pins = model.traces.find(trace => trace.bits).buffer;
    for (const [from, to] of [[0, end], [0.5, 1.25], [0.93, 1.07]]) {
        assert.deepEqual(voltage.getWindowPoints(from, to, 1000), recording.getWindowPoints(from, to, 1000));
        assert.deepEqual(pins.getWindowBits(from, to, 1000), recordedBits.getWindowBits(from, to, 1000));
        assert.deepEqual(voltage.getStats(from, to, { edges: true }), recording.getStats(from, to, { edges: true }));
    }
    // the edge of the line is halfway between the middles of its rows, the bit changes there too
    const points = voltage.getWindowPoints(0, end, 1000);
    assert.ok(Math.abs((points.times[49] + points.times[50]) / 2 - 50 * step) < 1e-9);
    assert.equal(points.values[50], 5);
    assert.ok(Math.abs(pins.getWindowBits(0, end, 1000).times[50] - 50 * step) < 1e-9);

    // the last row goes on to the end of the axis
    assert.deepEqual(pins.getWindowBits(0, end, 1000).values.slice(-2), [1, NaN]);
    assert.ok(Math.abs(pins.getWindowBits(0, end, 1000).times.at(-1) - end) < 1e-9);

    // a marker reads the row it is in, as on BB3+: also at its ends and at the ends of the file
    const at = (buffer, row, steps) => buffer.getSampleAt(row * step, steps)?.value;
    for (const [buffer, steps, low, high] of [[voltage, false, 1, 5], [pins, true, 0, 1], [recording, false, 1, 5], [recordedBits, true, 0, 1]]) {
        assert.deepEqual([0, 49, 49.4, 49.6, 49.99, 50, 50.4, 99.9].map(row => at(buffer, row, steps)), [low, low, low, low, low, high, high, high]);
    }
    assert.equal(at(voltage, numRows, false), 5);
    assert.equal(at(voltage, -0.1, false), undefined);
    assert.equal(at(voltage, numRows + 0.1, false), undefined);

    // a bookmark goes to the row it is in and stays there
    model.setBookmarks([0, 49.5, 50, 99.7, numRows].map(row => ({ value: row * step, text: `${row}` })));
    const getRows = model => decode(model.toDlogBuffer()).bookmarks.map(({ sampleIndex }) => sampleIndex);
    assert.deepEqual(getRows(model), [0, 49, 50, 99, 99]);
    const again = open(model.toDlogBuffer());
    again.setBookmarks(again.bookmarks);
    assert.deepEqual(getRows(again), [0, 49, 50, 99, 99]);
});

test("the start time of the samples", () => {
    const model = open(makeFile({ xRangeMin: -2, xRangeMax: 8 }));
    assert.equal(model.getUtcTime(-2), 1700000000);
    assert.equal(model.getUtcTime(0), 1700000002);
});

test("the part of an axis that is shown", () => {
    const limits = { min: 0, max: 100, minSpan: 5 };
    assert.deepEqual(fitRange(limits, { from: -10, to: 10 }), { from: 0, to: 20 });
    assert.deepEqual(fitRange(limits, { from: 98, to: 99 }), { from: 95, to: 100 });
    assert.deepEqual(fitRange(limits, { from: -10, to: 500 }), { from: 0, to: 100 });
    assert.deepEqual(zoomRange(limits, { from: 0, to: 100 }, 0.5, 25), { from: 12.5, to: 62.5 });
    assert.deepEqual(zoomRange(limits, { from: 10, to: 20 }, 0.01, 20), { from: 15, to: 20 });
    assert.deepEqual(zoomRange(limits, { from: 10, to: 20 }, 1000, 12), { from: 0, to: 100 });
    assert.deepEqual(moveRange(limits, { from: 10, to: 20 }, 85), { from: 90, to: 100 });
    // an axis shorter than the closest zoom
    assert.deepEqual(fitRange({ min: 0.5, max: 3.5, minSpan: 5 }, { from: 1, to: 2 }), { from: 0.5, to: 3.5 });
});
