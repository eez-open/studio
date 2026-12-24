// Tests for extended DLOG v2 binary format, fast metadata patching,
// DlogChartModel round-trip, and legacy chart-to-DLOG converters.
// Run after build: node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.resolve(__dirname, "../../build");
const require = createRequire(import.meta.url);
require("app-module-path").addPath(buildDir);

const {
    DataType,
    Unit,
    ScaleType,
    DLOG_AXIS_UNIT_BITS,
    DLOG_MEASUREMENT_KINDS,
    decodeDlog
} = require("instrument/window/waveform/dlog-file");
const { encodeDlog, updateDlogMeta } = require("instrument/window/waveform/ui/dlog-writer");
const { DlogChartModel } = require("instrument/window/waveform/ui/dlog-chart-model");
const { WaveformFormat } = require("instrument/window/waveform/waveform-format");
const {
    convertWaveformToDlog,
    convertPlotterToDlog,
    isDlogBytes
} = require("instrument/window/waveform/convert-to-dlog");
const {
    isUncompressedDlog,
    isCompressedDlog,
    compressDlogData,
    decompressDlogData,
    compressExistingDlogRows
} = require("instrument/window/waveform/dlog-compression");
const {
    migrateChartsInDatabase
} = require("instrument/window/waveform/migrate-charts-db");

test("extended DLOG v2 round-trip preserves all view, marker, measurement, spectrum, and bookmark fields", () => {
    const n = 200;
    const period = 1e-4;
    const vSamples = new Float32Array(n);
    const iSamples = new Float64Array(n);
    const bitsSamples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        vSamples[i] = 5 + Math.sin((2 * Math.PI * i) / 20);
        iSamples[i] = 0.25 + 0.05 * Math.cos((2 * Math.PI * i) / 20);
        bitsSamples[i] = i % 4;
    }

    const encoded = encodeDlog({
        comment: "Test extended DLOG",
        startTime: 1700000000,
        period,
        numRows: n,
        columns: [
            {
                values: vSamples,
                unit: Unit.UNIT_VOLT,
                rangeMin: 0,
                rangeMax: 40,
                label: "U",
                module: "DCP405+",
                slot: 1,
                channel: 1,
                slotLabel: "Slot 1",
                channelLabel: "Ch1",
                color: "Dark=#F8B440;Light=#A05C00",
                channelColor: "Dark=#60B4FF;Light=#0060B8",
                hidden: false,
                customColor: "#FF5500",
                measurements: [...DLOG_MEASUREMENT_KINDS]
            },
            {
                values: iSamples,
                dataType: DataType.DATA_TYPE_DOUBLE,
                unit: Unit.UNIT_AMPER,
                rangeMin: 0,
                rangeMax: 5,
                label: "I",
                hidden: true,
                measurements: ["mean", "rms", "freq"]
            },
            {
                values: bitsSamples,
                bitIndex: 0,
                unit: Unit.UNIT_NONE,
                rangeMin: 0,
                rangeMax: 1,
                label: "DIN1",
                module: "BB3+",
                slot: 0,
                channel: 1,
                slotLabel: "BB3+",
                channelLabel: "DIN",
                pinLabel: "Trigger In",
                hidden: false
            },
            {
                values: bitsSamples,
                bitIndex: 1,
                unit: Unit.UNIT_NONE,
                rangeMin: 0,
                rangeMax: 1,
                label: "DIN2",
                module: "BB3+",
                slot: 0,
                channel: 1,
                slotLabel: "BB3+",
                channelLabel: "DIN",
                pinLabel: "Fault",
                hidden: true
            }
        ],
        bookmarks: [
            { sampleIndex: 10, text: "Start pulse" },
            { sampleIndex: 150, text: "Steady state" }
        ],
        viewState: {
            xSpan: 0.01,
            xEnd: 0.015,
            alignAxes: true,
            showOptions: true,
            channelColors: true,
            readoutSize: 19,
            yAxes: [
                {
                    unit: Unit.UNIT_VOLT,
                    mode: "fixed",
                    includeZero: true,
                    side: "right",
                    min: 2.5,
                    max: 7.5,
                    enteredMin: 0,
                    enteredMax: 10
                },
                {
                    unit: DLOG_AXIS_UNIT_BITS,
                    mode: "full",
                    includeZero: false,
                    side: "left",
                    min: 0,
                    max: 1
                }
            ],
            markers: {
                markersX: true,
                markersY: true,
                markerTraceColumn: 1,
                x1: 0.002,
                x2: 0.008,
                y1: 4.0,
                y2: 6.0
            },
            spectrum: {
                shown: true,
                view: "harmonics",
                scale: "linear",
                axis: "log",
                range: "all",
                iecSmoothing: true,
                thdOf: "total",
                window: "flat-top",
                method: "iec",
                iecValue: "subgroup",
                average: "exp16",
                limitClass: "C",
                sourceColumn: 2,
                limitVoltageColumn: 1,
                harmonics: 50,
                height: 0.5,
                fundamental: 50,
                limitPower: 120,
                limitPowerFactor: 0.95
            }
        }
    });

    assert.ok(isDlogBytes(encoded));
    const decoded = decodeDlog(encoded, u => u);
    assert.ok(decoded);
    assert.equal(decoded.version, 2);
    assert.equal(decoded.comment, "Test extended DLOG");
    assert.equal(decoded.length, n);
    assert.equal(decoded.yAxes.length, 4);
    assert.equal(decoded.yAxes[0].customColor, "#FF5500");
    assert.deepEqual(decoded.yAxes[0].measurements, [...DLOG_MEASUREMENT_KINDS]);
    assert.equal(decoded.yAxes[1].dataType, DataType.DATA_TYPE_DOUBLE);
    assert.equal(decoded.yAxes[1].hidden, true);
    assert.deepEqual(decoded.yAxes[1].measurements, ["mean", "rms", "freq"]);
    assert.equal(decoded.yAxes[2].hidden, undefined);
    assert.equal(decoded.yAxes[3].hidden, true);

    // Check sample fidelity
    assert.ok(Math.abs(decoded.getValue(5, 0) - vSamples[5]) < 1e-5);
    assert.ok(Math.abs(decoded.getValue(5, 1) - iSamples[5]) < 1e-12);
    assert.equal(decoded.getValue(5, 2), (5 & 1) ? 1 : 0);
    assert.equal(decoded.getValue(5, 3), (5 & 2) ? 1 : 0);

    // Check bookmarks
    assert.equal(decoded.bookmarks.length, 2);
    assert.equal(decoded.bookmarks[0].text, "Start pulse");
    assert.equal(decoded.bookmarks[1].sampleIndex, 150);

    // Check extended viewState
    const vs = decoded.viewState;
    assert.ok(vs);
    assert.equal(vs.xSpan, 0.01);
    assert.equal(vs.xEnd, 0.015);
    assert.equal(vs.alignAxes, true);
    assert.equal(vs.showOptions, true);
    assert.equal(vs.channelColors, true);
    assert.equal(vs.readoutSize, 19);
    assert.equal(vs.yAxes.length, 2);
    assert.equal(vs.yAxes[0].mode, "fixed");
    assert.equal(vs.yAxes[0].side, "right");
    assert.equal(vs.yAxes[0].enteredMax, 10);
    assert.equal(vs.markers.markersX, true);
    assert.equal(vs.markers.markersY, true);
    assert.equal(vs.markers.markerTraceColumn, 1);
    assert.equal(vs.markers.x1, 0.002);
    assert.equal(vs.markers.y2, 6.0);
    assert.equal(vs.spectrum.shown, true);
    assert.equal(vs.spectrum.view, "harmonics");
    assert.equal(vs.spectrum.method, "iec");
    assert.equal(vs.spectrum.limitClass, "C");
    assert.equal(vs.spectrum.sourceColumn, 2);
    assert.equal(vs.spectrum.limitVoltageColumn, 1);
    assert.ok(Math.abs(vs.spectrum.height - 0.5) < 1e-6);
});

test("updateDlogMeta preserves raw rows and bookmarks bit-for-bit", () => {
    const n = 50;
    const orig = encodeDlog({
        comment: "Original",
        startTime: 1700000100,
        period: 0.01,
        numRows: n,
        columns: [
            {
                values: Float32Array.from({ length: n }, (_, i) => i * 0.5),
                unit: Unit.UNIT_VOLT,
                rangeMin: 0,
                rangeMax: 30,
                label: "U"
            }
        ],
        bookmarks: [{ sampleIndex: 25, text: "Mid" }]
    });

    const origDecoded = decodeDlog(orig, u => u);
    const origTail = orig.subarray(origDecoded.dataOffset);

    const updated = updateDlogMeta(orig, {
        columns: [
            {
                hidden: false,
                customColor: "#00FF88",
                measurements: ["pkpk", "rms"]
            }
        ],
        viewState: {
            markers: {
                markersX: true,
                markersY: false,
                markerTraceColumn: 1,
                x1: 0.1,
                x2: 0.4,
                y1: NaN,
                y2: NaN
            }
        }
    });

    const updDecoded = decodeDlog(updated, u => u);
    assert.ok(updDecoded);
    const updTail = updated.subarray(updDecoded.dataOffset);
    assert.ok(origTail.equals(updTail), "Raw row + bookmark bytes must match bit-for-bit");
    assert.equal(updDecoded.yAxes[0].customColor, "#00FF88");
    assert.deepEqual(updDecoded.yAxes[0].measurements, ["rms", "pkpk"]);
    assert.equal(updDecoded.viewState.markers.markersX, true);
    assert.equal(updDecoded.viewState.markers.x1, 0.1);
    assert.ok(Number.isNaN(updDecoded.viewState.markers.y1));
    assert.equal(updDecoded.bookmarks.length, 1);
    assert.equal(updDecoded.bookmarks[0].text, "Mid");
});

test("DlogChartModel groups bit pins, mutates state, and round-trips through toDlogBuffer", () => {
    const n = 64;
    const dlogBuf = encodeDlog({
        comment: "Model test",
        startTime: 1700000200,
        period: 1e-3,
        numRows: n,
        columns: [
            {
                values: Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.2)),
                unit: Unit.UNIT_VOLT,
                rangeMin: -2,
                rangeMax: 2,
                label: "Vout"
            },
            {
                values: Float32Array.from({ length: n }, (_, i) => i % 2),
                bitIndex: 0,
                unit: Unit.UNIT_NONE,
                rangeMin: 0,
                rangeMax: 1,
                label: "DIN1",
                module: "BB3+",
                slot: 0,
                channel: 1,
                slotLabel: "BB3+",
                channelLabel: "DIN",
                pinLabel: "Pin A"
            },
            {
                values: Float32Array.from({ length: n }, (_, i) => (i >> 1) & 1),
                bitIndex: 1,
                unit: Unit.UNIT_NONE,
                rangeMin: 0,
                rangeMax: 1,
                label: "DIN2",
                module: "BB3+",
                slot: 0,
                channel: 1,
                slotLabel: "BB3+",
                channelLabel: "DIN",
                pinLabel: "Pin B"
            }
        ]
    });

    const model = new DlogChartModel(dlogBuf, true);
    // 1 analog trace + 1 grouped digital trace with 2 pins
    assert.equal(model.traces.length, 2);
    assert.equal(model.traces[0].bits, false);
    assert.equal(model.traces[1].bits, true);
    assert.equal(model.traces[1].pins.length, 2);

    model.setTraceMeasurements(model.traces[0], ["mean", "pkpk"]);
    model.setTraceColor(model.traces[0], "#123456");
    model.setTracePinHidden(model.traces[1], 1, true);
    model.setScopeMarkersShown("x", true, { x1: 0.01, x2: 0.05 });
    model.setScopeSpectrum({ shown: true, method: "fft" });
    assert.equal(model.dirty, true);

    const saved = model.toDlogBuffer();
    const reloaded = new DlogChartModel(saved, true);
    assert.deepEqual(reloaded.traces[0].measurements, ["mean", "pkpk"]);
    assert.equal(reloaded.traces[0].customColor, "#123456");
    assert.equal(reloaded.traces[1].shownPins.length, 1);
    assert.equal(reloaded.traces[1].shownPins[0].name, "Pin A");
    assert.equal(reloaded.settings.scopeMarkersX, true);
    assert.equal(reloaded.settings.scopeMarkerPositions.x1, 0.01);
    assert.equal(reloaded.settings.scopeSpectrum.shown, true);
    assert.equal(reloaded.settings.scopeSpectrum.method, "fft");
});

test("the times of a chart with samples before its trigger are from the trigger, its markers in the file from the first sample", () => {
    const numRows = 60;
    const dlogBuf = encodeDlog({
        comment: "Recording 2",
        startTime: 1700000000,
        period: 0.1,
        numRows,
        xRangeMin: -2,
        xRangeMax: 4,
        columns: [
            {
                unit: Unit.UNIT_VOLT,
                bits: false,
                rangeMin: 0,
                rangeMax: 60,
                label: "U",
                values: Float32Array.from({ length: numRows }, (_, i) => i)
            }
        ],
        viewState: {
            markers: {
                markersX: true,
                markersY: false,
                markerTraceColumn: 1,
                x1: 1.5,
                x2: 3,
                y1: NaN,
                y2: NaN
            }
        }
    });
    const model = new DlogChartModel(dlogBuf, true);
    const { start, end, ref } = model.getFullTimeWindow();
    assert.equal(start, -2);
    assert.ok(Math.abs(end - 3.9) < 1e-5);
    assert.equal(ref, 0);
    assert.equal(model.settings.scopeMarkerPositions.x1, -0.5);
    assert.equal(model.settings.scopeMarkerPositions.x2, 1);

    model.setTraceColor(model.traces[0], "#123456");
    const reloaded = new DlogChartModel(model.toDlogBuffer(), true);
    assert.equal(reloaded.getFullTimeWindow().start, -2);
    assert.equal(reloaded.settings.scopeMarkerPositions.x1, -0.5);
    assert.equal(reloaded.settings.scopeMarkerPositions.x2, 1);
});

test("legacy Waveform and Plotter conversion to DLOG v2", () => {
    // 64-bit double waveform with celsius unit
    const rawDoubles = Buffer.alloc(4 * 8);
    [22.5, 23.0, 24.5, 25.0].forEach((v, i) => rawDoubles.writeDoubleLE(v, i * 8));
    const wfDlog = convertWaveformToDlog(
        {
            waveformDefinition: {
                samplingRate: 2,
                format: WaveformFormat.FLOATS_64BIT,
                unitName: "celsius",
                offset: 0,
                scale: 1,
                label: "Temp"
            }
        },
        rawDoubles
    );
    assert.ok(wfDlog);
    const decodedWf = decodeDlog(wfDlog, u => u);
    assert.equal(decodedWf.length, 4);
    assert.equal(decodedWf.xAxis.step, 0.5);
    assert.equal(decodedWf.yAxes[0].dlogUnit, Unit.UNIT_CELSIUS);
    assert.equal(decodedWf.getValue(2, 0), 24.5);

    // CSV waveform
    const csvDlog = convertWaveformToDlog(
        {
            fileType: { mime: "text/csv" },
            waveformDefinition: {
                samplingRate: 100,
                format: WaveformFormat.CSV_STRING,
                unitName: "ohm",
                offset: 0,
                scale: 1
            }
        },
        Buffer.from("1000.5\n1001.0\n999.5\n")
    );
    const decodedCsv = decodeDlog(csvDlog, u => u);
    assert.equal(decodedCsv.length, 3);
    assert.equal(decodedCsv.yAxes[0].dlogUnit, Unit.UNIT_OHM);
    assert.ok(Math.abs(decodedCsv.getValue(1, 0) - 1001.0) < 1e-4);

    // Plotter raw [timestamp_ms, v0, v1]
    const numPts = 10;
    const plotterBuf = Buffer.alloc(numPts * 3 * 8);
    for (let i = 0; i < numPts; i++) {
        plotterBuf.writeDoubleLE(1700000000000 + i * 100, i * 24);
        plotterBuf.writeDoubleLE(i * 1.5, i * 24 + 8);
        plotterBuf.writeDoubleLE(-i * 0.5, i * 24 + 16);
    }
    const plotterDlog = convertPlotterToDlog(
        { variableNames: ["Sine", "Cos"], numPoints: numPts },
        plotterBuf
    );
    const decodedPlotter = decodeDlog(plotterDlog, u => u);
    assert.equal(decodedPlotter.length, numPts);
    assert.equal(decodedPlotter.yAxes.length, 2);
    assert.ok(Math.abs(decodedPlotter.xAxis.step - 0.1) < 1e-5);
    assert.equal(decodedPlotter.getValue(4, 0), 6.0);
    assert.equal(decodedPlotter.getValue(4, 1), -2.0);
});

test("DLOG database compression round-trip, idempotency, passthrough, and SQLite migration", async () => {
    const n = 2000;
    const raw = encodeDlog({
        comment: "Compression test",
        startTime: 1700000300,
        period: 1e-4,
        numRows: n,
        columns: [
            {
                values: Float32Array.from({ length: n }, (_, i) => Math.round(Math.sin(i * 0.05) * 100) / 100),
                unit: Unit.UNIT_VOLT,
                rangeMin: -2,
                rangeMax: 2,
                label: "CH1"
            }
        ]
    });

    assert.equal(isUncompressedDlog(raw), true);
    assert.equal(isCompressedDlog(raw), false);

    const compressed = compressDlogData(raw);
    assert.equal(isCompressedDlog(compressed), true);
    assert.equal(isUncompressedDlog(compressed), false);
    assert.ok(compressed.length < raw.length, "Compressed DLOG should be smaller than raw");

    // Idempotent compress & exact round-trip decompress
    assert.strictEqual(compressDlogData(compressed), compressed);
    const restored = decompressDlogData(compressed);
    assert.ok(Buffer.isBuffer(restored));
    assert.ok(restored.equals(raw), "Decompressed DLOG must match original bit-for-bit");
    assert.strictEqual(decompressDlogData(raw), raw);

    // Non-DLOG payloads (PNG, gzip, JSON, null) pass through untouched
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.strictEqual(compressDlogData(pngBytes), pngBytes);
    assert.strictEqual(decompressDlogData(pngBytes), pngBytes);
    const gzBytes = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6]);
    assert.strictEqual(compressDlogData(gzBytes), gzBytes);
    assert.strictEqual(decompressDlogData(gzBytes), gzBytes);
    assert.strictEqual(compressDlogData("plain text"), "plain text");
    assert.strictEqual(compressDlogData(null), null);
    assert.strictEqual(decompressDlogData(undefined), undefined);

    // Row-by-row SQLite migration helper
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE "activityLog"(id INTEGER PRIMARY KEY, type TEXT, message TEXT, data BLOB)`);
    db.prepare(`INSERT INTO "activityLog"(id, type, message, data) VALUES (?, ?, ?, ?)`).run(
        1,
        "instrument/file-download",
        JSON.stringify({ state: "success", fileType: { ext: "dlog", mime: "application/eez-dlog" } }),
        raw
    );
    db.prepare(`INSERT INTO "activityLog"(id, type, message, data) VALUES (?, ?, ?, ?)`).run(
        2,
        "instrument/file-download",
        JSON.stringify({ state: "success", fileType: { ext: "png", mime: "image/png" } }),
        pngBytes
    );

    compressExistingDlogRows(db, "activityLog");

    const row1 = db.prepare(`SELECT data FROM "activityLog" WHERE id = 1`).get();
    const row2 = db.prepare(`SELECT data FROM "activityLog" WHERE id = 2`).get();
    assert.equal(isCompressedDlog(row1.data), true);
    assert.ok(decompressDlogData(row1.data).equals(raw));
    assert.ok(Buffer.from(row2.data).equals(pngBytes));
});

test("migrateChartsInDatabase converts all legacy charts, compresses DLOGs, leaves non-charts untouched, and is idempotent", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(":memory:");

    for (const table of ["activityLog", "notebook/items"]) {
        db.exec(`CREATE TABLE "${table}"(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date INTEGER,
            sid INTEGER,
            oid INTEGER,
            type TEXT,
            message TEXT,
            data BLOB,
            deleted BOOLEAN
        )`);
    }

    const now = Date.now();

    // 1. Legacy Rigol byte waveform (id=1)
    const rawByteWf = Buffer.from({ length: 500 }, (_, i) => (i * 3) & 0xff);
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/file-download",
        JSON.stringify({
            state: "success",
            fileType: { mime: "application/eez-raw" },
            waveformDefinition: {
                samplingRate: 1000,
                format: WaveformFormat.RIGOL_BYTE,
                unitName: "volt",
                offset: -1,
                scale: 0.01,
                label: "CH1"
            }
        }),
        rawByteWf
    );

    // 2. Legacy CSV waveform (id=2)
    const csvWf = Buffer.from(
        Array.from({ length: 200 }, (_, i) => (i * 0.25).toFixed(2)).join("\n")
    );
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/file-attachment",
        JSON.stringify({
            state: "success",
            fileType: { ext: "csv", mime: "text/csv" },
            waveformDefinition: {
                samplingRate: 100,
                format: WaveformFormat.CSV_STRING,
                unitName: "ampere",
                offset: 0,
                scale: 1,
                label: "I_load"
            }
        }),
        csvWf
    );

    // 3. Legacy MultiWaveform linking id=1 and id=2 (id=3)
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, NULL, 0)`).run(
        now,
        "instrument/chart",
        JSON.stringify({
            waveformLinks: [
                { id: "1", label: "Voltage", color: "#FFFF00" },
                { id: "2", label: "Current", color: "#00FFFF" }
            ]
        })
    );

    // 4. Legacy Plotter (id=4)
    const pts = 500;
    const plotterRaw = Buffer.alloc(pts * 2 * 8);
    for (let i = 0; i < pts; i++) {
        plotterRaw.writeDoubleLE(now + i * 50, i * 16);
        plotterRaw.writeDoubleLE(Math.round(Math.sin(i * 0.1) * 100) / 100, i * 16 + 8);
    }
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/plotter",
        JSON.stringify({ variableNames: ["Sine"], numPoints: pts, rate: 20 }),
        plotterRaw
    );

    // 5. Uncompressed DLOG (id=5)
    const rawDlog = encodeDlog({
        comment: "Existing DLOG",
        startTime: 1700000400,
        period: 0.001,
        numRows: 1000,
        columns: [
            {
                values: Float32Array.from({ length: 1000 }, (_, i) => Math.round(Math.cos(i * 0.02) * 50) / 50),
                unit: Unit.UNIT_VOLT,
                rangeMin: -2,
                rangeMax: 2,
                label: "V"
            }
        ]
    });
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/file-download",
        JSON.stringify({ state: "success", fileType: { ext: "dlog", mime: "application/eez-dlog" }, dataLength: rawDlog.length }),
        rawDlog
    );

    // 6. Untouched rows: PNG image (id=6), Plotly chart (id=7), Table List (id=8)
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6]);
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/file-download",
        JSON.stringify({ state: "success", fileType: { ext: "png", mime: "image/png" } }),
        pngBytes
    );
    const plotlyMsg = JSON.stringify({ data: [{ x: [1, 2], y: [3, 4] }], layout: {} });
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, NULL, 0)`).run(
        now,
        "instrument/plotly",
        plotlyMsg
    );
    const listBytes = Buffer.from("0.1,1.0,2.0\n");
    db.prepare(`INSERT INTO "activityLog"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/file-download",
        JSON.stringify({ state: "success", fileType: { ext: "list", mime: "application/eez-list" } }),
        listBytes
    );

    // 7. Already-compressed DLOG in notebook/items (id=1)
    const compDlog = compressDlogData(rawDlog);
    db.prepare(`INSERT INTO "notebook/items"(date, oid, type, message, data, deleted) VALUES (?, 1, ?, ?, ?, 0)`).run(
        now,
        "instrument/file-download",
        JSON.stringify({ state: "success", fileType: { ext: "dlog", mime: "application/eez-dlog" }, dataLength: rawDlog.length }),
        compDlog
    );

    const res1 = await migrateChartsInDatabase(db, { yieldToEventLoop: false });
    assert.equal(res1.phase, "done");
    assert.equal(res1.errors, 0);
    assert.equal(res1.convertedToDlog, 4); // rawByteWf, csvWf, multiChart, plotter
    assert.equal(res1.compressedDlog, 1);  // rawDlog
    assert.equal(res1.alreadyUpToDate, 1); // compDlog in notebook/items

    // Verify converted rows decode cleanly after decompression
    for (const id of [1, 2, 3, 4, 5]) {
        const r = db.prepare(`SELECT message, data FROM "activityLog" WHERE id = ?`).get(id);
        const msg = JSON.parse(r.message);
        assert.equal(msg.fileType.mime, "application/eez-dlog");
        assert.equal(isCompressedDlog(r.data), true, `activityLog#${id} should be compressed DLOG`);
        const dec = decodeDlog(decompressDlogData(r.data), u => u);
        assert.ok(dec && dec.length > 0, `activityLog#${id} should decode cleanly`);
    }
    // MultiWaveform must contain both Voltage and Current channels
    const multiRow = db.prepare(`SELECT data FROM "activityLog" WHERE id = 3`).get();
    const multiDec = decodeDlog(decompressDlogData(multiRow.data), u => u);
    assert.equal(multiDec.yAxes.length, 2);

    // Verify untouched rows
    assert.ok(Buffer.from(db.prepare(`SELECT data FROM "activityLog" WHERE id = 6`).get().data).equals(pngBytes));
    assert.equal(db.prepare(`SELECT message FROM "activityLog" WHERE id = 7`).get().message, plotlyMsg);
    assert.ok(Buffer.from(db.prepare(`SELECT data FROM "activityLog" WHERE id = 8`).get().data).equals(listBytes));

    // Re-running migration must be completely idempotent
    const res2 = await migrateChartsInDatabase(db, { yieldToEventLoop: false });
    assert.equal(res2.phase, "done");
    assert.equal(res2.convertedToDlog, 0);
    assert.equal(res2.compressedDlog, 0);
    assert.equal(res2.alreadyUpToDate, 6);
    assert.equal(res2.errors, 0);
});
