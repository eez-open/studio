// The help of the scope markers: a dialog (a Bootstrap modal, it follows the
// Studio theme) with what the X and the Y markers are, illustrations of both,
// the values of the markers strip, how to move the markers, tips.

import { h, showModal } from "instrument/bb3plus/components/dom";
import {
    TRACE_COLOR,
    curve,
    text,
    frame,
    svg
} from "instrument/bb3plus/components/help-svg";

// the background of the dialog: the fill of the dots and of the time tags,
// the text on the X tags (the X markers are drawn in the text color)
const BACKGROUND = 'style="fill: var(--bs-body-bg)"';

// the tag of an X marker at the top of the frame, centered at x
function nameTag(x: number, y: number, name: string) {
    return (
        `<rect x="${x - 13}" y="${y}" width="26" height="16" rx="3" fill="currentColor" fill-opacity="0.85"/>` +
        text(x, y + 12, name, "middle", `font-weight="600" ${BACKGROUND}`)
    );
}

// the time of an X marker at the bottom of the frame, centered at x
function timeTag(x: number, y: number, time: string) {
    return (
        `<rect x="${x - 34}" y="${y}" width="68" height="17" rx="3" ${BACKGROUND} stroke="currentColor" stroke-opacity="0.45"/>` +
        text(x, y + 12.5, time, "middle", 'font-weight="600"')
    );
}

// an X marker from y0 to y1 at x
function xLine(x: number, y0: number, y1: number) {
    return `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="currentColor" stroke-opacity="0.85"/>`;
}

// the dot where the trace crosses an X marker
function dot(x: number, y: number) {
    return `<circle cx="${x}" cy="${y}" r="4" ${BACKGROUND} stroke="${TRACE_COLOR}" stroke-width="1.5"/>`;
}

// the time between the X markers: a line between them, the label on it
function deltaLabel(x0: number, x1: number, y: number, label: string) {
    const middle = (x0 + x1) / 2;
    const half = label.length * 3.4 + 6;
    return (
        `<path d="M${x0} ${y}H${middle - half}M${middle + half} ${y}H${x1}" stroke="currentColor" stroke-opacity="0.7"/>` +
        text(middle, y + 4, label, "middle", 'font-weight="600"')
    );
}

// A sine with X1 and X2 one period apart on two rising edges: the tags, the
// shaded time between them, its label, the times, the dots on the trace.
function xIllustration() {
    const left = 40;
    const right = 600;
    const top = 20;
    const bottom = 180;
    // the window from -250 ms to +250 ms, a period of 250 ms
    const msToX = (ms: number) => left + ((ms + 250) / 500) * (right - left);
    const x1 = msToX(-150);
    const x2 = msToX(100);
    const f = (x: number) =>
        112 - 44 * Math.sin((2 * Math.PI * (x - x1)) / (x2 - x1));
    return svg(
        640,
        205,
        `<rect x="${x1}" y="${top}" width="${x2 - x1}" height="${bottom - top}" fill="currentColor" fill-opacity="0.06"/>` +
            frame(left, top, right, bottom) +
            `<path d="${curve(left, right, f)}" fill="none" stroke="${TRACE_COLOR}" stroke-width="2"/>` +
            xLine(x1, top, bottom) +
            xLine(x2, top, bottom) +
            dot(x1, f(x1)) +
            dot(x2, f(x2)) +
            nameTag(x1, top + 5, "X1") +
            nameTag(x2, top + 5, "X2") +
            deltaLabel(x1, x2, top + 36, "Δ 250.0 ms") +
            timeTag(x1, bottom - 22, "−150.0 ms") +
            timeTag(x2, bottom - 22, "+100.0 ms") +
            text(left, 197, "−250 ms", "start") +
            text(msToX(0), 197, "0 (the trigger)") +
            text(right, 197, "+250 ms", "end")
    );
}

// A rising edge from 0 V to 10 V: the trigger level line (with T at the left
// edge), Y1 and Y2 at 10 % and 90 % (dotted in the color of the trace, their
// tags at the right edge), X1 and X2 where the edge crosses them: the rise
// time.
function yIllustration(triggerColor: string) {
    const left = 40;
    const right = 600;
    const top = 20;
    const bottom = 180;
    const voltToY = (volt: number) => 160 - volt * 12;
    const start = 150;
    const tau = 50;
    const f = (x: number) =>
        x < start
            ? voltToY(0)
            : voltToY(10 * (1 - Math.exp(-(x - start) / tau)));
    // where the edge is at 1 V and at 9 V
    const x1 = start - tau * Math.log(0.9);
    const x2 = start - tau * Math.log(0.1);
    const y1 = voltToY(1);
    const y2 = voltToY(9);
    const yTag = (y: number, label: string) =>
        `<rect x="${right - 74}" y="${y - 8}" width="72" height="16" rx="3" fill="${TRACE_COLOR}"/>` +
        text(
            right - 38,
            y + 4,
            label,
            "middle",
            'fill="#fff" font-weight="600"'
        );
    const yLine = (y: number) =>
        `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${TRACE_COLOR}" stroke-width="1.5" stroke-dasharray="2 3"/>`;
    const level = voltToY(5);
    return svg(
        640,
        205,
        `<rect x="${x1}" y="${top}" width="${x2 - x1}" height="${bottom - top}" fill="currentColor" fill-opacity="0.06"/>` +
            frame(left, top, right, bottom) +
            // the trigger level
            `<line x1="${left}" y1="${level}" x2="${right}" y2="${level}" stroke="${triggerColor}" stroke-dasharray="5 4"/>` +
            `<rect x="${left + 1}" y="${level - 7}" width="14" height="14" rx="3" fill="${triggerColor}"/>` +
            text(
                left + 8,
                level + 4,
                "T",
                "middle",
                'fill="#000" font-weight="bold" font-size="10"'
            ) +
            yLine(y1) +
            yLine(y2) +
            `<path d="${curve(left, right, f, 1)}" fill="none" stroke="${TRACE_COLOR}" stroke-width="2"/>` +
            xLine(x1, top, bottom) +
            xLine(x2, top, bottom) +
            dot(x1, y1) +
            dot(x2, y2) +
            nameTag(x1, top + 5, "X1") +
            nameTag(x2, top + 5, "X2") +
            yTag(y2, "Y2 9.000 V") +
            yTag(y1, "Y1 1.000 V") +
            text(
                (x2 + right - 80) / 2,
                (y1 + level) / 2 + 4,
                "ΔY = 8.000 V, ΔX = the rise time",
                "middle"
            ) +
            text(
                left + 22,
                level - 6,
                "the trigger level",
                "start",
                `fill="${triggerColor}"`
            ) +
            text(left, 197, "0 V at the bottom, 10 V at the top", "start")
    );
}

const STRIP_VALUES: [string, string][] = [
    [
        "X1, X2",
        "the times of the X markers, from the trigger (without a trigger window from the newest sample, while stopped from the stop time)"
    ],
    ["ΔX", "X2 − X1"],
    ["1/ΔX", "the frequency of a period from X1 to X2"],
    [
        "U @ X1, U @ X2",
        "the sample of each channel shown at X1 and at X2: the nearest sample, not between two samples (a digital input holds its value until its next sample); of a digital input the states of its pins drawn, in their order, 1 high and 0 low: DIN @ X1 0110"
    ],
    ["ΔU", "U @ X2 − U @ X1 (not of a digital input)"],
    [
        "Slope",
        "the change of the channel of the Y markers from X1 to X2 per time: per s, per ms or per us"
    ],
    [
        "Y on",
        "the channel the Y markers measure, also the channel of Slope (click it to choose another one)"
    ],
    ["Y1, Y2", "the levels of the Y markers, in the unit of their channel"],
    ["ΔY", "Y2 − Y1"]
];

const MOVING: [string, string][] = [
    [
        "Drag a marker line or its tag",
        "moves the marker (the tag of the time at the bottom too); Esc while dragging puts it back"
    ],
    [
        "Arrow keys",
        "move the marker dragged last by a pixel, with Shift by 10 (left and right an X marker, up and down a Y marker)"
    ],
    [
        "Zoomed in to the samples",
        "when the samples of the channel of the Y markers are drawn as points, the X markers go to its samples and the arrow keys move them by a sample"
    ],
    [
        "A marker out of the plot",
        "only its tag is shown, faded, at the edge with an arrow (◂ X1, ▴ Y2): drag the tag into the plot (the trigger level and the trigger point work the same way)"
    ]
];

export function showMarkerHelp(triggerColor: string) {
    const body = h("div", { className: "modal-body" });
    // an illustration (the SVG markup made here)
    const html = (markup: string) => {
        const div = h("div");
        div.innerHTML = markup;
        return div;
    };
    // a title and its parts, a string is an illustration
    const section = (title: string, ...parts: (string | HTMLElement)[]) => {
        body.append(h("h6", { style: { marginTop: "16px" } }, title));
        for (const part of parts) {
            body.append(typeof part == "string" ? html(part) : part);
        }
    };
    const p = (...content: (string | HTMLElement)[]) =>
        h("p", { style: { marginBottom: "6px" } }, ...content);
    const table = (rows: [string, string][]) =>
        h(
            "table",
            { className: "table table-sm", style: { marginBottom: "6px" } },
            h(
                "tbody",
                null,
                ...rows.map(([name, meaning]) =>
                    h(
                        "tr",
                        null,
                        h(
                            "td",
                            { style: { whiteSpace: "nowrap", width: "1%" } },
                            h("b", null, name)
                        ),
                        h("td", null, meaning)
                    )
                )
            )
        );

    body.append(
        p(
            "The markers measure the samples shown: two X markers (times) and two Y markers (levels). ",
            h("b", null, "Time (X)"),
            " and ",
            h("b", null, "Level (Y)"),
            " in the MARKERS group of the toolbar turn each pair on and off. Turned on, markers out of the plot come into it (at 30 % and 70 % of it), else they stay where they were. The values are in the markers strip under the plot."
        )
    );

    section(
        "X markers",
        p(
            "Two vertical lines through all the channels, neutral gray: a time belongs to no channel. The tags X1 and X2 are at the top, their times at the bottom, the area between them is shaded and the time between them is on a line under the tags. A dot is where the channel of the Y markers crosses an X marker."
        ),
        xIllustration(),
        p(
            "The times count from the trigger, as the time axis does, so the X markers stay at the same place of each new window of the trigger. Without the trigger they count from the newest sample: the samples scroll under them and their values change; Stop holds them."
        )
    );

    section(
        "Y markers",
        p(
            "Two horizontal lines on one channel (Y on in the markers strip): dotted in its color, their tags with the levels at the right edge of the plot. The trigger level is the orange dashed line with the tag T at the left edge, it is not a marker."
        ),
        yIllustration(triggerColor),
        p(
            "When another channel is chosen, Y1 and Y2 keep their values, read in the unit of the new channel (move them after the change)."
        )
    );

    section("The markers strip", table(STRIP_VALUES));

    section("Moving the markers", table(MOVING));

    section(
        "Tips",
        h(
            "ul",
            null,
            h(
                "li",
                null,
                "Frequency: put X1 and X2 on two rising edges one period apart, 1/ΔX is the frequency."
            ),
            h(
                "li",
                null,
                "Rise time: put Y1 and Y2 at 10 % and 90 % of an edge and X1 and X2 where the edge crosses them, ΔX is the rise time (zoom in to place them exactly)."
            ),
            h(
                "li",
                null,
                "Slope: X1 and X2 on a ramp, Slope is its rate, e.g. the slew rate of an output."
            ),
            h(
                "li",
                null,
                "A box at the mouse shows the values there, also with markers. Double click resets the zoom, the markers stay."
            ),
            h(
                "li",
                null,
                "Marker readout size in Scales & display sizes the values of the markers strip and the tags in the plot (and the box at the mouse)."
            ),
            h(
                "li",
                null,
                "A screenshot (Save screenshot or copy) has the markers in it."
            )
        )
    );

    showModal("How the markers work", body);
}
