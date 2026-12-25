// Tests of the field history of BB3+ in the Scope view: what BB3+ answers
// (packages/instrument/bb3plus/history-data.ts), the values of a trace
// (packages/instrument/window/waveform/ui/history-buffer.ts), the date axis
// (date-axis.ts) and the model with a BB3+ made here (HistoryModel.ts), run
// as TypeScript by Node 23.6+:
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

// a zone with a daylight saving change
process.env.TZ = "Europe/Zagreb";

const PACKAGES = path.resolve(import.meta.dirname, "..", "..", "packages");
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("instrument/")) {
            return nextResolve(pathToFileURL(path.join(PACKAGES, specifier + ".ts")).href, context);
        }
        return nextResolve(specifier, context);
    }
});

const UI = "../../packages/instrument/window/waveform/ui/";
const { HistoryBuffer, cutSegments } = await import(UI + "history-buffer.ts");
const { getDateTicks, formatDateTime, formatDuration } = await import(UI + "date-axis.ts");
const { parseHistoryData, parseHistoryCatalog, parseHistoryEvents, parseRecordingColumns, parseRecordings, parseScpiValues } = await import(
    "../../packages/instrument/bb3plus/history-data.ts"
);
const { HistoryModel } = await import("../../packages/instrument/bb3plus/HistoryModel.ts");
const { RecordingModel } = await import("../../packages/instrument/bb3plus/RecordingModel.ts");
const { RecordingsModel, canOpen, canSave } = await import("../../packages/instrument/bb3plus/RecordingsModel.ts");
const { encodeEditFields } = await import("../../packages/instrument/window/waveform/dlog-edits.ts");

const T0 = 1790000000;

function samples(time, period, values) {
    return { time, period, count: values.length, samples: true, values: Float32Array.from(values) };
}

// [min, max, avg, valid] each
function records(time, period, list) {
    return { time, period, count: list.length, samples: false, values: Float32Array.from(list.flat()) };
}

////////////////////////////////////////////////////////////////////////////////

test("history data: the frame", () => {
    const frame = Buffer.alloc(10 + 21 + 8 + 21 + 16);
    frame.writeUInt32LE(7, 0);
    frame.writeInt16LE(0, 4);
    frame.writeUInt32LE(2, 6);
    frame.writeDoubleLE(T0, 10);
    frame.writeDoubleLE(0.5, 18);
    frame.writeUInt32LE(2, 26);
    frame[30] = 0;
    frame.writeFloatLE(1.5, 31);
    frame.writeFloatLE(2.5, 35);
    frame.writeDoubleLE(T0 + 1, 39);
    frame.writeDoubleLE(1, 47);
    frame.writeUInt32LE(1, 55);
    frame[59] = 1;
    [1, 3, 2, 1].forEach((value, i) => frame.writeFloatLE(value, 60 + i * 4));

    assert.deepEqual(parseHistoryData(frame), {
        id: 7,
        error: 0,
        segments: [samples(T0, 0.5, [1.5, 2.5]), records(T0 + 1, 1, [[1, 3, 2, 1]])]
    });
    for (let length = 0; length < frame.length; length++) {
        assert.equal(parseHistoryData(frame.subarray(0, length)), undefined);
    }
});

test("history data: the catalog and the events", () => {
    assert.deepEqual(parseScpiValues('1,"a ""b"", c",, NAN\r\n'), ["1", 'a "b", c', "", "NAN"]);
    assert.deepEqual(parseHistoryCatalog('""\n'), []);
    assert.deepEqual(parseHistoryCatalog('"DCP405+-1","u.mon","U","Dark=#F8B440;Light=#A05C00",1,"V",0,1790000000,1790000100.5\n'), [
        { source: "DCP405+-1", name: "u.mon", label: "U", color: "Dark=#F8B440;Light=#A05C00", channel: 1, unit: "V", bits: 0, first: T0, last: T0 + 100.5 }
    ]);
    assert.deepEqual(parseHistoryEvents("0\n"), []);
    assert.deepEqual(parseHistoryEvents('1,1790000000.25,"BOOKMARK","",0,0,"",NAN,"one, two"\n'), [
        { time: T0 + 0.25, type: "BOOKMARK", source: "", slot: 0, channel: 0, field: "", value: NaN, text: "one, two" }
    ]);
});

test("history data: the recordings and their columns", () => {
    assert.deepEqual(parseRecordings("0\n"), []);
    assert.deepEqual(parseRecordings('1,12,"a ""b"" c",1790000000.25,1790000010.25,1790000005,0.02,3,4096,"DONE","/Recordings/a.dlog"\n'), [
        {
            id: 12, name: 'a "b" c', from: T0 + 0.25, to: T0 + 10.25, trigger: T0 + 5, period: 0.02, columns: 3, size: 4096,
            state: "DONE", file: "/Recordings/a.dlog"
        }
    ]);
    assert.deepEqual(parseRecordingColumns('2,"DCP405+-1","u.mon",0,"U","V","Dark=#F8B440",1,0,"bb3","din",2,"DIN","","",1,3\n'), [
        { source: "DCP405+-1", name: "u.mon", bit: undefined, label: "U", unit: "V", color: "Dark=#F8B440", channel: 1, bits: 0 },
        { source: "bb3", name: "din", bit: 1, label: "DIN", unit: "", color: "", channel: 1, bits: 3 }
    ]);
});

////////////////////////////////////////////////////////////////////////////////

test("history buffer: segments of samples without a gap are one", () => {
    // 3 segments of a 10 Hz sine at 1 kSPS, a clock that is 20 ppm off
    const period = 1e-3 * (1 + 20e-6);
    const sine = (first, count) => Array.from({ length: count }, (_, i) => Math.sin(2 * Math.PI * 10 * (first + i) * 1e-3));
    const buffer = new HistoryBuffer([
        samples(T0, 1e-3, sine(0, 1000)),
        samples(T0 + 1000 * period, 1e-3, sine(1000, 1000)),
        samples(T0 + 2000 * period, 1e-3, sine(2000, 1000))
    ]);
    const stats = buffer.getStats(T0, T0 + 3.1, { levels: true, edges: true });
    assert.equal(stats.count, 3000);
    assert.ok(Math.abs(stats.frequency - 10) < 0.01, `${stats.frequency}`);
    assert.ok(Math.abs(stats.rms - Math.SQRT1_2) < 1e-3);
    assert.equal(buffer.isSummary(T0, T0 + 3), false);
    assert.equal(buffer.getNewestSamples(T0, T0 + 4, 1e6).values.length, 3000);

    // with a gap: no edges, the rest is right
    const gap = new HistoryBuffer([samples(T0, 1e-3, sine(0, 1000)), samples(T0 + 2, 1e-3, sine(0, 1000))]);
    const gapStats = gap.getStats(T0, T0 + 4, { levels: true, edges: true });
    assert.equal(gapStats.count, 2000);
    assert.ok(isNaN(gapStats.frequency));
    assert.ok(Math.abs(gapStats.rms - Math.SQRT1_2) < 1e-3);
    const line = gap.getWindowPoints(T0, T0 + 4, 5000);
    assert.equal(line.envelope, false);
    assert.equal(line.values.filter(value => isNaN(value)).length, 1);
    assert.equal(line.values.length, 2001);
});

test("history buffer: the period of the newest samples, with another rate before them", () => {
    const buffer = new HistoryBuffer([samples(T0, 1e-3, new Array(1000).fill(1)), samples(T0 + 1, 1e-2, new Array(50).fill(2))]);
    assert.equal(buffer.period, 1e-3);
    const newest = buffer.getNewestSamples(T0, T0 + 2, 1e6);
    assert.deepEqual([newest.values.length, newest.firstTime, newest.period], [50, T0 + 1.005, 1e-2]);
    assert.equal(buffer.getNewestSamples(T0, T0 + 0.5, 1e6).period, 1e-3);
});

test("history buffer: records", () => {
    const buffer = new HistoryBuffer([
        records(T0, 1, [[1, 3, 2, 1], [0, 8, 5, 0.5]]),
        // 1 s is missing
        records(T0 + 3, 1, [[-1, 1, 0, 1]])
    ]);
    assert.deepEqual(buffer.getWindowPoints(T0, T0 + 10, 1000), {
        times: [T0, T0, T0 + 1, T0 + 1, T0 + 2, T0 + 3, T0 + 3, T0 + 4],
        values: [1, 3, 0, 8, NaN, -1, 1, NaN],
        envelope: true
    });
    const stats = buffer.getStats(T0, T0 + 10, { levels: true, edges: true });
    // by the time with readings
    assert.equal(stats.mean, (2 * 1 + 5 * 0.5 + 0 * 1) / 2.5);
    assert.deepEqual([stats.min, stats.max], [-1, 8]);
    assert.ok(isNaN(stats.rms) && isNaN(stats.acRms) && isNaN(stats.frequency));
    assert.deepEqual(buffer.getSampleAt(T0 + 1.2, false), { time: T0 + 1.5, value: 5, min: 0, max: 8 });
    assert.equal(buffer.getSampleAt(T0 + 2.5, false), undefined);
    assert.equal(buffer.isSummary(T0, T0 + 4), true);
    assert.equal(buffer.getNewestSamples(T0, T0 + 4, 100), undefined);
    assert.deepEqual(buffer.getResolution(T0, T0 + 4), { period: 1, shortest: 1, samples: false });
});

test("history buffer: more records than pixels", () => {
    const list = Array.from({ length: 1000 }, (_, i) => [i, i + 0.5, i, 1]);
    const buffer = new HistoryBuffer([records(T0, 1, list)]);
    for (const start of [T0, T0 + 0.4, T0 + 33]) {
        const { times, values, envelope } = buffer.getWindowPoints(start, start + 700, 100);
        assert.equal(envelope, true);
        const columns = [];
        for (let i = 0; i < times.length; i++) {
            if (!isNaN(values[i])) {
                columns.push([times[i], values[i], values[i + 1]]);
                i++;
            }
        }
        assert.ok(columns.length >= 100 && columns.length <= 102, `${columns.length}`);
        // the columns are at the same records in each window
        for (const [time, min, max] of columns.slice(1, -1)) {
            assert.equal((time - T0) % 7, 0);
            assert.deepEqual([min, max], [time - T0, time - T0 + 6.5]);
        }
    }
});

test("history buffer: samples and records together, a bit field", () => {
    const buffer = new HistoryBuffer([samples(T0, 0.5, [1, 2]), records(T0 + 1, 1, [[5, 7, 6, 1]])]);
    assert.deepEqual(buffer.getWindowPoints(T0, T0 + 2, 100), {
        times: [T0, T0, T0 + 0.5, T0 + 0.5, T0 + 1, T0 + 1, T0 + 2],
        values: [1, 1, 2, 2, 5, 7, NaN],
        envelope: true
    });

    // the pin 1 changes in the second record, the pin 2 is high
    const bits = new HistoryBuffer([records(T0, 1, [[2, 2, NaN, 1], [2, 3, NaN, 1]])], true);
    const points = bits.getWindowBits(T0, T0 + 2, 100);
    assert.deepEqual([points.ands, points.ors, points.envelope], [[2, 2, NaN], [2, 3, NaN], true]);
    assert.deepEqual(bits.getSampleAt(T0 + 1.5, true), { time: T0 + 1.5, value: 3, min: 2, max: 3 });
});

test("history buffer: cut", () => {
    const segments = [samples(T0, 0.5, [1, 2, 3, 4]), records(T0 + 2, 1, [[1, 1, 1, 1], [2, 2, 2, 1]])];
    assert.deepEqual(cutSegments(segments, T0 + 3), [segments[0], records(T0 + 2, 1, [[1, 1, 1, 1]])]);
    assert.deepEqual(cutSegments(segments, T0 + 1), [samples(T0, 0.5, [1, 2])]);
    assert.deepEqual(cutSegments(segments, T0), []);
});

////////////////////////////////////////////////////////////////////////////////

const local = (...args) => new Date(...args).getTime() / 1000;

test("date axis: the formats", () => {
    const time = local(2026, 11, 22, 14, 3, 5) + 0.12345;
    assert.equal(formatDateTime(time), "2026-12-22 14:03:05");
    assert.equal(formatDateTime(time, 0.001), "2026-12-22 14:03:05.123");
    assert.equal(formatDateTime(local(2026, 11, 22, 23, 59, 59) + 0.9999, 0.01), "2026-12-23 00:00:00.00");
    assert.deepEqual([0.25, 30, 90, 5400, 86400, 7.5 * 86400].map(formatDuration), ["250 ms", "30 s", "1.5 min", "1.5 h", "1 d", "7.5 d"]);
});

test("date axis: the ticks are at whole local times, about as many as asked for", () => {
    const start = local(2026, 11, 22, 13, 58, 3) + 0.3;
    for (let span = 1e-3; span < 20 * 365 * 86400; span *= 1.7) {
        const { ticks, step } = getDateTicks(start, start + span, 10);
        assert.ok(ticks.length >= 3 && ticks.length <= 16, `${span}: ${ticks.length}`);
        ticks.forEach((tick, i) => {
            assert.ok(tick.time >= start - span * 1e-6 && tick.time <= start + span * (1 + 1e-6));
            assert.ok(i == 0 || tick.time > ticks[i - 1].time);
        });
        assert.ok(step > 0);
    }
    assert.deepEqual(getDateTicks(local(2026, 11, 22, 23, 0), local(2026, 11, 23, 2, 30), 4).ticks.map(tick => tick.label), ["23:00", "23 Dec", "01:00", "02:00"]);
    assert.deepEqual(getDateTicks(local(2026, 11, 22, 12, 0, 59) + 0.8, local(2026, 11, 22, 12, 1, 0) + 0.3, 5).ticks.map(tick => tick.label), ["59.8 s", "59.9 s", "00.0 s", "00.1 s", "00.2 s", "00.3 s"]);
});

test("date axis: the daylight saving changes", () => {
    // 2026-03-29 02:00 is 03:00, 2026-10-25 03:00 is 02:00 again
    for (const day of [local(2026, 2, 29), local(2026, 9, 25)]) {
        const { ticks } = getDateTicks(day - 3600, day + 26 * 3600, 12);
        for (const tick of ticks) {
            assert.equal(new Date(tick.time * 1000).getMinutes(), 0);
            assert.ok(tick.label.includes(" ") || parseInt(tick.label) % 3 == 0 || parseInt(tick.label) % 2 == 0, tick.label);
        }
        const days = getDateTicks(day - 5 * 86400, day + 5 * 86400, 10).ticks;
        assert.ok(days.every(tick => new Date(tick.time * 1000).getHours() == 0));
    }
});

////////////////////////////////////////////////////////////////////////////////

// A BB3+ with a field of 1 s records from T0 to newest: the value of a record
// is its second.
class FakeBB3Plus {
    instrument = { id: "1" };
    darkTheme = true;
    isPushConnected = true;
    fields = { slots: [undefined, { moduleName: "DCP405+", serialNumber: "1", slotLabel: "Supply", fields: [] }] };
    traces = [{ slot: 1, fieldName: "u.mon", hidden: false }];
    newest = T0 + 100000;
    requests = [];
    eventQueries = [];
    events = [];
    protectedRanges = [];
    commands = [];
    exports = [];
    files = {
        exportHistory: (request, onProgress) => {
            const job = { request, onProgress };
            const result = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
            this.exports.push(job);
            return { result, cancel: () => job.resolve(undefined) };
        },
        readDlogFile: (filePath, title, onProgress) => {
            this.readFiles.push(filePath);
            onProgress("read", 0.5);
            return { result: Promise.resolve(Buffer.from("file")), cancel: () => {} };
        }
    };
    readFiles = [];
    // as in the answers of BB3+
    recordings = [];
    columns = [];
    opened = [];

    async openRecording(id) {
        this.opened.push(id);
    }

    getConnectionStatus() {
        return { text: "", error: false };
    }

    // of the recordings by their id
    views = {};

    async sendData(data) {
        const [, id] = data.toString().match(/^SENSe:HISTory:RECording:VIEW\? (\d+)\n$/);
        const view = this.views[id];
        return view == undefined ? { output: Buffer.alloc(0), errors: [-113] } : { output: view, errors: [] };
    }

    async sendCommand(command) {
        const [name, ...rest] = command.split(" ");
        const params = parseScpiValues(rest.join(" "));
        if (name == "SENSe:HISTory:CATalog?") {
            return {
                output: ["DCP405+-1", "DCP405+-2"].map(source => `"${source}","u.mon","U","",1,"V",0,${T0},${this.newest}`).join(","),
                errors: []
            };
        }
        if (name == "SENSe:HISTory:EVENts?") {
            const [from, to, count, offset] = params.map(Number);
            this.eventQueries.push([from, to]);
            const found = this.events.filter(event => event.time >= Math.min(from, to) && event.time < Math.max(from, to));
            if (from > to) {
                found.reverse();
            }
            const page = found.slice(offset, offset + count);
            return { output: [page.length, ...page.map(e => `${e.time},"${e.type}","",1,1,"",${e.value ?? "NAN"},"${e.text}"`)].join(","), errors: [] };
        }
        if (name == "SENSe:HISTory:PROTect?") {
            return { output: [this.protectedRanges.length, ...this.protectedRanges].join(","), errors: [] };
        }
        if (name == "SENSe:HISTory:RECording:CATalog?") {
            return { output: [this.recordings.length, ...this.recordings.map(r => Object.values(r).map(v => typeof v == "string" ? `"${v}"` : v))].join(","), errors: [] };
        }
        if (name == "SENSe:HISTory:RECording:FIELds?") {
            return { output: [this.columns.length, ...this.columns].join(","), errors: [] };
        }
        if (name == "SENSe:HISTory:RECording:REQuest") {
            // the id of the recording
            params.splice(1, 1);
        } else if (name != "SENSe:HISTory:REQuest") {
            this.commands.push(command);
            if (name == "SENSe:HISTory:BOOKmark") {
                this.events.push({ time: Number(params[1]), type: "BOOKMARK", text: params[0] });
                this.events.sort((a, b) => a.time - b.time);
            } else if (name == "SENSe:HISTory:PROTect") {
                this.protectedRanges.push(`${params[0]},${params[1]},"${params[2]}"`);
            } else if (name == "SENSe:HISTory:PROTect:DELete") {
                this.protectedRanges = this.protectedRanges.filter(range => !range.startsWith(`${params[0]},${params[1]},`));
            }
            return { output: name == "SENSe:HISTory:TIME?" ? String(this.newest) : "", errors: this.failWith ? [this.failWith] : [] };
        }
        const [id, , , from, to, points] = params.map(Number);
        this.requests.push({ from, to, points, command });
        const period = Math.max(1, Math.ceil((to - from) / points));
        const first = T0 + Math.floor((from - T0) / period) * period;
        const list = [];
        for (let time = first; time < to; time += period) {
            list.push([time - T0, time - T0 + period - 1, time - T0, period]);
        }
        setTimeout(() => this.model.onHistoryData({ id, error: 0, segments: [records(first, period, list)] }));
        return { output: "", errors: [] };
    }

    // the view: a draw after each change
    connect(settings, pixels = 1000) {
        return this.show(new HistoryModel(this, settings), pixels);
    }

    show(model, pixels = 1000) {
        this.model = model;
        const draw = () => {
            const { start, end } = this.model.getTimeWindow();
            this.model.setDrawnWindow(start, end, pixels);
        };
        this.model.onScopeChange(draw);
        this.model.setShown(true);
        return this.model;
    }
}

const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

test("history model: the fields of the live view, loaded once per window", async () => {
    const bb3 = new FakeBB3Plus();
    const model = bb3.connect();
    await wait();
    assert.deepEqual(model.traces.map(trace => [trace.key, trace.name, trace.subtitle]), [["DCP405+-1|u.mon", "U", "Slot 1 · Supply"]]);
    assert.deepEqual(model.getAvailableFields().map(group => group.title), ["DCP405+ (2), not in BB3+ now"]);
    assert.equal(bb3.requests.length, 1);
    assert.equal(bb3.eventQueries.length, 1);
    assert.equal(model.isFollowing, true);

    // moved a bit: nothing to load; far: once
    const { end } = model.getTimeWindow();
    model.setScopeView(600, end - 100);
    await wait();
    assert.equal(bb3.requests.length, 1);
    model.showFrom(T0 + 5000);
    await wait();
    assert.equal(bb3.requests.length, 2);
    assert.deepEqual(model.getTimeWindow(), { start: T0 + 5000, end: T0 + 5600 });
    const stats = model.traces[0].buffer.getStats(T0 + 5000, T0 + 5599.5);
    assert.deepEqual([stats.min, stats.max], [5000, 5599]);

    // all of the history, then zoomed in: finer
    model.setRange(undefined);
    await wait();
    assert.ok(model.getResolution().period > 1);
    model.setScopeView(1000, T0 + 50000);
    await wait();
    assert.deepEqual(model.getResolution(), { period: 1, shortest: 1, samples: false });
    assert.equal(bb3.requests.length, 4);
    model.setShown(false);
});

test("history model: follows the newest values, only they are loaded", async () => {
    const bb3 = new FakeBB3Plus();
    const model = bb3.connect({ range: 100 });
    await wait();
    bb3.newest += 5;
    model.follow();
    await wait();
    assert.equal(bb3.requests.length, 2);
    assert.ok(bb3.requests[1].from >= T0 + 100000 - 2, `${bb3.requests[1].from - T0}`);
    const { start, end } = model.getTimeWindow();
    assert.equal(end, T0 + 100005);
    const buffer = model.traces[0].buffer;
    const stats = buffer.getStats(start, end);
    assert.deepEqual([stats.count, stats.min, stats.max], [100, 99905, 100004]);
    model.setShown(false);
});

test("history model: the events", async () => {
    const bb3 = new FakeBB3Plus();
    bb3.events = [
        { time: T0 + 10, type: "OUTPUT_ON", text: "" },
        { time: T0 + 20, type: "BOOKMARK", text: "one" },
        { time: T0 + 99990, type: "OUTPUT_OFF", text: "" }
    ];
    const model = bb3.connect({ traces: [], hiddenEventTypes: ["OUTPUT_ON"] });
    await wait();
    assert.deepEqual(model.events.map(event => event.type), ["OUTPUT_OFF"]);
    await model.goToEvent(-1);
    assert.equal(model.selectedEvent.time, T0 + 99990);
    assert.equal(model.isFollowing, true);
    await model.goToEvent(-1);
    await wait();
    assert.equal(model.selectedEvent.time, T0 + 20);
    assert.deepEqual(model.bookmarks, [{ value: T0 + 20, text: "one" }]);
    assert.ok(model.events.includes(model.selectedEvent));
    // no more of the types shown
    await model.goToEvent(-1);
    assert.equal(model.selectedEvent.time, T0 + 20);
    model.setEventTypeHidden("OUTPUT_ON", false);
    await model.goToEvent(-1);
    assert.equal(model.selectedEvent.time, T0 + 10);
    await model.goToEvent(1);
    assert.equal(model.selectedEvent.time, T0 + 20);
    model.setShown(false);
});

test("history model: the settings", async () => {
    const bb3 = new FakeBB3Plus();
    let model = bb3.connect();
    await wait();
    model.addTrace("DCP405+-2|u.mon");
    model.setTraceColor(model.traces[1], "#123456");
    model.setRange(3600);
    model.setShown(false);
    const settings = JSON.parse(JSON.stringify(model.getSettings()));
    model = bb3.connect(settings);
    await wait();
    assert.deepEqual(model.traces.map(trace => [trace.key, trace.customColor]), [["DCP405+-1|u.mon", undefined], ["DCP405+-2|u.mon", "#123456"]]);
    assert.equal(model.scopeViewSpan, 3600);
    model.removeTrace(model.traces[0]);
    assert.deepEqual(model.traces.map(trace => trace.key), ["DCP405+-2|u.mon"]);
    model.setShown(false);
});

test("history model: bookmarks, protected ranges, deleting", async () => {
    const bb3 = new FakeBB3Plus();
    const model = bb3.connect();
    await wait();
    assert.equal(await model.getHistoryTime(), bb3.newest);
    const time = bb3.newest - 100;
    await model.addBookmark('a "b", c', time);
    await wait();
    assert.equal(bb3.commands.at(-1), `SENSe:HISTory:BOOKmark "a ""b"", c",${time}.000000`);
    assert.deepEqual(model.bookmarks.map(bookmark => bookmark.value), [time]);

    const range = { start: time - 50.5, end: time + 0.25, text: "test" };
    await model.protect(range);
    assert.deepEqual(model.protectedRanges, [range]);
    const count = bb3.commands.length;
    await assert.rejects(model.deleteRange(time, time + 10), /protected/);
    // whole seconds are deleted
    await assert.rejects(model.deleteRange(time + 0.5, time + 10), /protected/);
    assert.equal(bb3.commands.length, count);
    await model.unprotect(range);
    assert.deepEqual(model.protectedRanges, []);

    const requests = bb3.requests.length;
    await model.deleteRange(time, time + 10);
    await wait();
    assert.equal(bb3.commands.at(-1), `SENSe:HISTory:DELete ${time}.000000,${time + 10}.000000,""`);
    // loaded again
    assert.ok(bb3.requests.length > requests);
    assert.ok(model.traces[0].buffer.size > 0);

    bb3.failWith = -222;
    await assert.rejects(model.addBookmark("later", bb3.newest + 100), /time is not valid/);
    model.setShown(false);
});

test("history model: the export of the traces shown", async () => {
    const bb3 = new FakeBB3Plus();
    const model = bb3.connect({ traces: [{ source: "DCP405+-1", name: "u.mon" }, { source: "DCP405+-2", name: "u.mon", hidden: true }, { source: "gone", name: "x" }] });
    await wait();
    const progress = [];
    model.onScopeChange(() => progress.push(model.exportProgress));
    const dlog = model.exportDlog(T0 + 10, T0 + 20);
    const { request, onProgress, resolve } = bb3.exports[0];
    assert.deepEqual(request, { from: T0 + 10, to: T0 + 20, fields: [{ source: "DCP405+-1", name: "u.mon" }], rowSize: 5 });
    await assert.rejects(model.exportDlog(T0, T0 + 1), /exported now/);
    onProgress("export", 0.456);
    onProgress("export", 0.457);
    onProgress("read", 1);
    resolve({ data: Buffer.from("x"), period: 0.01, isReduced: false });
    const result = await dlog;
    assert.deepEqual([result.period, result.columns], [0.01, [{ trace: model.traces[0] }]]);
    assert.deepEqual([result.start, result.end, result.recording], [T0 + 10, T0 + 20, undefined]);
    assert.deepEqual(progress, ["Exporting", "Exporting 45 %", "Loading 100 %", undefined]);

    const canceled = model.exportDlog(T0 + 10, T0 + 20);
    model.cancelExport();
    assert.equal(await canceled, undefined);
    const failed = model.exportDlog(T0 + 10, T0 + 20);
    bb3.exports.at(-1).reject(new Error("no space"));
    await assert.rejects(failed, /no space/);
    assert.equal(model.exportProgress, undefined);
    model.setTraceHidden(model.traces[0], true);
    await assert.rejects(model.exportDlog(T0, T0 + 1), /No channel/);
    model.setShown(false);
});

test("history model: goes on from the live view", async () => {
    const bb3 = new FakeBB3Plus();
    const model = bb3.connect({ traces: [{ source: "DCP405+-1", name: "u.mon", hidden: true }] });
    model.setShown(false);
    bb3.traces.push({ slot: 2, fieldName: "u.mon", hidden: false }, { slot: 3, fieldName: "u.mon", hidden: true });
    bb3.fields.slots.push({ moduleName: "DCP405+", serialNumber: "2", slotLabel: "", fields: [] });
    // before the catalog is loaded, the clock of the computer is another one
    await model.showLiveWindow(bb3.newest - 30, bb3.newest - 20);
    assert.deepEqual(model.traces.map(trace => [trace.source, trace.hidden]), [["DCP405+-1", false], ["DCP405+-2", false]]);
    assert.deepEqual(model.getTimeWindow(), { start: bb3.newest - 30, end: bb3.newest - 20 });
    assert.equal(model.isFollowing, false);
});

////////////////////////////////////////////////////////////////////////////////
// recordings

const RECORDING = {
    id: 7, name: "test", from: T0 + 1000, to: T0 + 1100, trigger: T0 + 1010, period: 0.02, columns: 3, size: 4096, state: "DONE", file: ""
};
const COLUMNS = [
    '"DCP405+-1","u.mon",0,"U","V","",1,0',
    '"bb3","din",3,"DIN","","",1,3',
    '"bb3","din",1,"DIN","","",1,3'
];

function showRecording(bb3, recording = RECORDING, columns = COLUMNS) {
    bb3.recordings = [{ ...recording }];
    bb3.columns = columns;
    return bb3.show(new RecordingModel(bb3, { alignAxes: false }, recording, parseRecordingColumns([columns.length, ...columns].join(","))));
}

test("recording model: its time and its fields", async () => {
    const bb3 = new FakeBB3Plus();
    bb3.events = [T0 + 990, T0 + 1000, T0 + 1050, T0 + 1200].map(time => ({ time, type: "BOOKMARK", text: `at ${time - T0}` }));
    const model = showRecording(bb3);
    try {
        await wait();
        assert.deepEqual(model.getTimeWindow(), { start: T0 + 1000, end: T0 + 1100 });
        assert.deepEqual(model.getFullTimeWindow(), { start: T0 + 1000, end: T0 + 1100, ref: T0 + 1010, oldest: T0 + 1000 });
        assert.deepEqual(model.recording, { name: "test", isRunning: false });
        assert.equal(model.isFollowing, false);
        // a trace of a field, only the bits that are recorded
        assert.deepEqual(model.traces.map(({ key, name, pins }) => [key, name, pins.map(pin => pin.name)]), [
            ["DCP405+-1|u.mon", "U", []],
            ["bb3|din", "DIN", ["DIN1", "DIN3"]]
        ]);
        // each field once, with its own command, not more than there is
        assert.equal(bb3.requests.length, 2);
        assert.match(bb3.requests[0].command, /^SENSe:HISTory:RECording:REQuest \d+,7,"DCP405\+-1","u\.mon",1790001000\.000000,1790001100\.000000,/);
        assert.deepEqual(model.events.map(event => event.time - T0), [1000, 1050]);
        assert.ok(bb3.eventQueries.every(([from, to]) => from >= T0 + 1000 && to <= T0 + 1100));
        // not to the events around it
        await model.goToEvent(-1);
        assert.equal(model.selectedEvent.time, T0 + 1050);
        await model.goToEvent(-1);
        await model.goToEvent(-1);
        assert.equal(model.selectedEvent.time, T0 + 1000);
        model.setScopeView(10, T0 + 5000);
        assert.deepEqual(model.getTimeWindow(), { start: T0 + 1090, end: T0 + 1100 });
    } finally {
        model.setShown(false);
    }
});

test("recording model: a name without one, its own start and end are not events", async () => {
    const bb3 = new FakeBB3Plus();
    bb3.events = [{ time: T0 + 1000, type: "RECORDING_STARTED", text: "", value: 7 }, { time: T0 + 1020, type: "RECORDING_STARTED", text: "", value: 8 }];
    const model = showRecording(bb3, { ...RECORDING, name: "" });
    try {
        await wait();
        assert.equal(model.recording.name, "Recording 7");
        assert.deepEqual(model.events.map(({ time, lines, action }) => [time - T0, lines.at(-1), action.label]), [[1020, "Recording 8", "Open recording"]]);
        await model.events[0].action.run();
        assert.deepEqual(bb3.opened, [8]);
    } finally {
        model.setShown(false);
    }
});

test("recording model: one that runs is followed until its end, then deleted", async () => {
    const bb3 = new FakeBB3Plus();
    const model = showRecording(bb3, { ...RECORDING, state: "RUNNING", to: T0 + 1020 });
    try {
        await wait();
        assert.deepEqual([model.isFollowing, model.recording.isRunning, model.getTimeWindow().end], [true, true, T0 + 1020]);
        bb3.recordings[0].to = T0 + 1060;
        await model.follow();
        await wait();
        assert.equal(model.getTimeWindow().end, T0 + 1060);
        assert.equal(bb3.requests.at(-1).to, T0 + 1060);
        assert.ok(bb3.requests.at(-1).from >= T0 + 1019);
        Object.assign(bb3.recordings[0], { state: "DONE", name: "other" });
        await model.follow();
        await wait();
        assert.deepEqual(model.recording, { name: "other", isRunning: false });
        bb3.recordings = [];
        await model.follow();
        await wait();
        assert.deepEqual(model.getConnectionStatus(), { text: "The recording is deleted", error: true });
    } finally {
        model.setShown(false);
    }
});

test("recording model: the export has its columns in their order", async () => {
    const bb3 = new FakeBB3Plus();
    const model = showRecording(bb3);
    try {
        await wait();
        const dlog = model.exportDlog();
        const { request, resolve } = bb3.exports[0];
        assert.deepEqual(request, { recordingId: 7, from: T0 + 1000, to: T0 + 1100, fields: [], rowSize: 5.25 });
        resolve({ data: Buffer.from("x"), period: 0.02, isReduced: false });
        const { recording, start, end, columns } = await dlog;
        assert.deepEqual([recording, start, end], ["test", T0 + 1000, T0 + 1100]);
        const [u, din] = model.traces;
        assert.deepEqual(columns, [{ trace: u }, { trace: din, bit: 2 }, { trace: din, bit: 0 }]);
        // all of a bit field has a column for each bit
        model.setShown(false);
        const all = showRecording(bb3, RECORDING, ['"bb3","din",0,"DIN","","",1,3']);
        const allDlog = all.exportDlog();
        assert.equal(bb3.exports[1].request.rowSize, 1.375);
        bb3.exports[1].resolve({ data: Buffer.from("x"), period: 0.02, isReduced: false });
        assert.deepEqual((await allDlog).columns.map(({ bit }) => bit), [0, 1, 2]);
        assert.deepEqual(all.traces[0].pins.map(pin => pin.bit), [0, 1, 2]);
    } finally {
        bb3.model.setShown(false);
        model.setShown(false);
    }
});

test("recording model: the view it has on BB3+, its export has the view", async () => {
    const bb3 = new FakeBB3Plus();
    const block = data => Buffer.concat([Buffer.from(`#${String(data.length).length}${data.length}`), data, Buffer.from("\n")]);
    const drawer = Buffer.from([4, 0, 68, 1]);
    bb3.views = {
        7: block(encodeEditFields({
            columns: [{ customColor: "#112233", measurements: ["integral"] }, {}, { hidden: true }],
            viewState: {
                alignAxes: false, unitLanes: true, readoutSize: 15, xSpan: 20, xEnd: 30, traces: [2, 3, 1],
                markers: { markersX: true, markersY: false, markerTraceColumn: 1, x1: -1, x2: 5, y1: NaN, y2: NaN, selected: "x2" }
            },
            unknownFields: [drawer]
        })),
        8: block(Buffer.alloc(0)),
        9: Buffer.from("#0")
    };
    const recordings = new RecordingsModel(bb3);
    const view = await recordings.loadView(7);
    assert.deepEqual(view.unknownFields.map(bytes => [...bytes]), [[4, 0, 68, 1]]);
    // never changed, not a whole answer, an older firmware
    assert.deepEqual([await recordings.loadView(8), await recordings.loadView(9), await recordings.loadView(10)], [undefined, undefined, undefined]);

    bb3.recordings = [{ ...RECORDING }];
    bb3.columns = COLUMNS;
    const model = bb3.show(new RecordingModel(bb3, {}, RECORDING, parseRecordingColumns([COLUMNS.length, ...COLUMNS].join(",")), view));
    try {
        await wait();
        const [din, u] = model.traces;
        assert.deepEqual([din.name, u.name], ["DIN", "U"]);
        assert.deepEqual([u.color, u.measurements], ["#112233", ["integral"]]);
        // the column of the bit 0 is hidden
        assert.deepEqual([din.hidden, din.shownPins.map(pin => pin.name)], [false, ["DIN3"]]);
        // the positions are from the trigger
        assert.deepEqual(model.getTimeWindow(), { start: T0 + 1020, end: T0 + 1040 });
        assert.equal(model.settings.scopeUnitLanes, true);
        assert.equal(model.settings.scopeMarkerPositions.x2, 5);

        model.setScopeUnitLanes(false);
        model.setScopeView(10, T0 + 1050);
        const { columns, viewState } = model.getDlogView([{ trace: u }, { trace: din, bit: 2 }, { trace: din, bit: 0 }]);
        assert.deepEqual(columns.map(({ hidden }) => hidden), [false, false, true]);
        assert.deepEqual([viewState.unitLanes, viewState.xSpan, viewState.xEnd, viewState.traces], [false, 10, 40, [2, 3, 1]]);
        assert.deepEqual([viewState.markers.x1, viewState.markers.selected], [-1, "x2"]);
    } finally {
        model.setShown(false);
    }
});

test("recordings model: the list and what can be done", async () => {
    const bb3 = new FakeBB3Plus();
    const model = new RecordingsModel(bb3);
    let changes = 0;
    model.onChange(() => changes++);
    bb3.recordings = [{ ...RECORDING, id: 8, state: "RUNNING" }, { ...RECORDING }, { ...RECORDING, id: 6, size: 0, file: "/Recordings/x.dlog" }];
    bb3.columns = COLUMNS;
    model.setShown(true);
    try {
        await wait();
        assert.deepEqual(model.recordings.map(r => [r.id, canOpen(r), canSave(r)]), [[8, true, false], [7, true, true], [6, false, true]]);
        assert.equal(changes, 1);
        await model.refresh();
        assert.equal(changes, 1);

        await model.rename(7, 'a "b" c');
        await model.delete(7);
        await model.stop();
        assert.deepEqual(bb3.commands, ['SENSe:HISTory:RECording:NAME 7,"a ""b"" c"', "SENSe:HISTory:RECording:DELete 7", "ABORt:DLOG"]);
        await assert.rejects(model.load(9), /any more/);
        bb3.failWith = -200;
        await assert.rejects(model.delete(8), /not finished/);
        bb3.failWith = undefined;

        // of the samples, one at a time
        const dlog = model.exportDlog(7);
        await wait();
        await assert.rejects(model.exportDlog(6), /saved now/);
        const [{ request, onProgress, resolve }] = bb3.exports;
        assert.equal(request.recordingId, 7);
        onProgress("export", 0.25);
        assert.deepEqual([model.saving.id, model.saving.progress], [7, "Exporting 25 %"]);
        resolve({ data: Buffer.from("x"), period: 0.02, isReduced: false });
        assert.equal((await dlog).recording, "test");
        assert.equal(model.saving, undefined);
        const canceled = model.exportDlog(7);
        await wait();
        model.saving.cancel();
        assert.equal(await canceled, undefined);

        // the samples are deleted: its file
        const file = await model.exportDlog(6);
        assert.deepEqual([bb3.readFiles, file.data.toString(), file.period], [["/Recordings/x.dlog"], "file", 0.02]);
    } finally {
        model.setShown(false);
    }
});

test("history model: a part as a recording, a recording in the history", async () => {
    const bb3 = new FakeBB3Plus();
    const model = bb3.connect({ traces: [{ source: "DCP405+-1", name: "u.mon" }, { source: "DCP405+-2", name: "u.mon", hidden: true }] });
    try {
        await wait();
        await model.saveRecording("my", T0 + 10, T0 + 20.5);
        assert.equal(bb3.commands.at(-1), 'SENSe:HISTory:RECording:SAVE "my",1790000010.000000,1790000020.500000,"DCP405+-1","u.mon"');
        bb3.failWith = -224;
        await assert.rejects(model.saveRecording("my", T0, T0 + 1), /Nothing/);
        bb3.failWith = undefined;
        await model.showFields(T0 + 100, T0 + 200, ["DCP405+-2|u.mon", "gone|x"]);
        assert.deepEqual(model.traces.map(trace => trace.hidden), [false, false]);
        assert.deepEqual(model.getTimeWindow(), { start: T0 + 100, end: T0 + 200 });
    } finally {
        model.setShown(false);
    }
});
