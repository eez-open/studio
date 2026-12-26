// The help of the scope spectrum: a dialog (a Bootstrap modal, it follows the
// Studio theme) with what is analysed, the windows (their responses computed
// here), the two methods of the harmonics, the values, the sample rate, tips.

import { h, showModal } from "instrument/window/waveform/ui/dom";
import {
    TRACE_COLOR,
    ACCENT_COLOR,
    curve,
    text,
    frame,
    dimension,
    svg
} from "instrument/window/waveform/ui/help-svg";
import {
    SPECTRUM_WINDOWS,
    IEC_VALUES,
    MAX_SPECTRUM_SAMPLES
} from "instrument/window/waveform/ui/spectrum";
import { LIMIT_CLASSES } from "instrument/window/waveform/ui/spectrum-limits";

// the windows in the illustration, readable on both themes
const WINDOW_COLORS = ["#6b7785", "#2f9e44", TRACE_COLOR, ACCENT_COLOR];

// The response of each window to a sine (dB of its peak) from 12 bins below
// to 12 bins above its frequency: the main lobe and the leakage.
function windowsIllustration() {
    const left = 60;
    const right = 560;
    const top = 20;
    const bottom = 200;
    const range = 12;
    const floor = -140;
    const xOf = (bins: number) =>
        left + ((bins + range) / (2 * range)) * (right - left);
    const yOf = (db: number) =>
        top + (Math.max(db, floor) / floor) * (bottom - top);

    // |sum w[n] e^(-j 2 pi bins n / M)| of a window of M values
    const M = 256;
    const response = (coefficients: number[]) => {
        const w = Array.from({ length: M }, (_, n) =>
            coefficients.reduce(
                (sum, a, i) =>
                    sum +
                    (i % 2 == 1 ? -a : a) * Math.cos((2 * Math.PI * i * n) / M),
                0
            )
        );
        const peak = w.reduce((sum, value) => sum + value, 0);
        return (bins: number) => {
            let re = 0;
            let im = 0;
            for (let n = 0; n < M; n++) {
                re += w[n] * Math.cos((2 * Math.PI * bins * n) / M);
                im -= w[n] * Math.sin((2 * Math.PI * bins * n) / M);
            }
            return 20 * Math.log10(Math.max(Math.hypot(re, im) / peak, 1e-9));
        };
    };

    let content = frame(left, top, right, bottom);
    for (let db = 0; db >= floor; db -= 20) {
        content +=
            `<line x1="${left}" y1="${yOf(db)}" x2="${right}" y2="${yOf(db)}" stroke="currentColor" stroke-opacity="0.12"/>` +
            text(left - 6, yOf(db) + 4, `${db}`, "end");
    }
    for (let bins = -range; bins <= range; bins += 4) {
        content += text(xOf(bins), bottom + 15, `${bins}`);
    }
    content += text(
        (left + right) / 2,
        bottom + 32,
        "bins from the frequency of the sine"
    );
    content += text(left - 44, top - 6, "dB", "start");

    SPECTRUM_WINDOWS.forEach((window, i) => {
        const f = response(window.coefficients);
        const path = curve(
            xOf(-range),
            xOf(range),
            x => yOf(f(((x - left) / (right - left)) * 2 * range - range)),
            0.5
        );
        content +=
            `<path d="${path}" fill="none" stroke="${WINDOW_COLORS[i]}" stroke-width="1.6"/>` +
            `<rect x="${right + 16}" y="${top + 6 + i * 22}" width="14" height="3" fill="${WINDOW_COLORS[i]}"/>` +
            text(right + 36, top + 11 + i * 22, window.label, "start");
    });
    return svg(700, 240, content);
}

// a distorted sine, the newest whole periods measured by Synchronous
function synchronousIllustration() {
    const left = 30;
    const right = 610;
    const top = 20;
    const bottom = 130;
    const middle = (top + bottom) / 2;
    const period = 118;
    const f = (x: number) => {
        const p = (2 * Math.PI * (x - 47)) / period;
        return middle - 38 * (Math.sin(p) + 0.25 * Math.sin(3 * p + 0.4));
    };
    // 4 whole periods ending at the newest sample (right)
    const start = right - 4 * period;
    return svg(
        640,
        175,
        frame(left, top, right, bottom) +
            `<rect x="${start}" y="${top}" width="${right - start}" height="${bottom - top}" fill="${ACCENT_COLOR}" fill-opacity="0.1"/>` +
            `<path d="${curve(left, start, f, 1)}" fill="none" stroke="${TRACE_COLOR}" stroke-width="2" stroke-opacity="0.35"/>` +
            `<path d="${curve(start, right, f, 1)}" fill="none" stroke="${TRACE_COLOR}" stroke-width="2"/>` +
            Array.from(
                { length: 5 },
                (_, i) =>
                    `<line x1="${start + i * period}" y1="${top}" x2="${start + i * period}" y2="${bottom}" stroke="${ACCENT_COLOR}" stroke-dasharray="4 3"/>`
            ).join("") +
            dimension(start, right, bottom + 14, "4 whole periods") +
            text((left + start) / 2, bottom + 29, "not used") +
            text(right, top - 6, "newest sample", "end")
    );
}

const VALUES: [string, string][] = [
    ["Fundamental", "the frequency of the fundamental (H1)"],
    ["H1", "the RMS of the fundamental"],
    [
        "THD-F",
        "the RMS of the harmonics from H2 to the last one measured (below half the sample rate), in % of H1"
    ],
    [
        "THD-R",
        "the same in % of the total RMS of H1 and the harmonics (THD option of total, also called CSA): THD-F / √(1 + THD-F²), never above 100 %"
    ],
    [
        "THD+N-F, -R",
        "the RMS of everything but the DC and the fundamental (the harmonics, the noise, other tones), in % of H1 or of the total"
    ],
    ["DC, RMS", "the mean, the RMS of all (DC included)"],
    [
        "RMS (table)",
        "the RMS of each harmonic; % of H1 with the Linear scale, dB of H1 (dBc) with the dB scale"
    ],
    [
        "Phase",
        "of each harmonic relative to the fundamental: its phase minus n × the phase of H1 (degrees, of the cosine). It doesn't depend on where the samples start, a harmonic with the same shape against the fundamental has the same phase. Not shown below −80 dBc."
    ]
];

export function showSpectrumHelp() {
    const body = h("div", { className: "modal-body" });
    const html = (markup: string) => {
        const div = h("div");
        div.innerHTML = markup;
        return div;
    };
    const section = (title: string, ...parts: (string | HTMLElement)[]) => {
        body.append(h("h6", { style: { marginTop: "16px" } }, title));
        for (const part of parts) {
            body.append(typeof part == "string" ? html(part) : part);
        }
    };
    const p = (...content: (string | HTMLElement)[]) =>
        h("p", { style: { marginBottom: "6px" } }, ...content);
    const b = (content: string) => h("b", null, content);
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
                            b(name)
                        ),
                        h("td", null, meaning)
                    )
                )
            )
        );
    const list = (...items: (string | HTMLElement)[][]) =>
        h("ul", null, ...items.map(item => h("li", null, ...item)));

    body.append(
        p(
            "The spectrum analyses one channel: the samples of the time window shown (the whole span, the part zoomed in to, or the window of the trigger shown), the newest ",
            MAX_SPECTRUM_SAMPLES.toLocaleString("en-US"),
            " of them at most, without a gap: of the scope the ones after the last gap, of a DLOG file, a recording or the history the ones of the longest part without a gap (the measurements of the channel cards are of all the samples). While the scope runs it is made again a few times a second, in the background (the scope draws on meanwhile), while it is stopped it stays."
        ),
        p(
            "Open it with ",
            b("Spectrum"),
            " in the toolbar or in the menu (⋯) of a channel card, choose the channel in the spectrum toolbar. ",
            b("Spectrum"),
            " shows the spectrum with the harmonics marked, ",
            b("Harmonics"),
            " the harmonics as bars; the table at the right shows them in both. Drag the gap above the spectrum to change its height."
        )
    );

    section(
        "The spectrum",
        p(
            "The mean of the samples is taken away (it is the DC in the table), the samples are multiplied by the window and transformed by an FFT. Each point shows the RMS of a sine at its frequency: a sine of 1 V amplitude shows 0.707 V, or −3 dB with the dB scale (dB of 1 unit RMS)."
        ),
        p(
            "The frequencies are ",
            b("the sample rate / the samples"),
            " apart (the resolution in the spectrum toolbar): 1 s of samples resolves 1 Hz, 10 s 0.1 Hz. For a finer spectrum show a longer time (the span, zoom out). The samples are filled with zeros up to a power of 2 for the FFT: the line has more points, the resolution stays."
        ),
        p(
            b("Show"),
            ": Harmonics shows the frequencies up to the last harmonic measured, All up to half the sample rate. The mouse shows the value at the strongest frequency near it, or of a harmonic near its ring."
        ),
        p(
            "The ",
            b("mouse wheel"),
            " and a ",
            b("drag"),
            " of a box zoom the frequencies (or the harmonics), a drag with Shift or with the right button moves them, a double click shows all again. A ",
            b("click"),
            " puts the cursor on the frequency or selects the harmonic there (also in the table), another one takes it away."
        ),
        p(
            "With ",
            b("Between markers"),
            " in the measure bar the spectrum is only of the samples between the X markers. The samples analysed and the spectrum can be saved as DLOG charts in the history of the instrument (the button next to Copy)."
        )
    );

    section(
        "Windows",
        p(
            "The samples cut a signal at both ends. A frequency that doesn't fit a whole number of periods into them leaks into the other frequencies; a window fades the samples in and out to keep the leakage near the frequency. The picture shows how each window spreads a sine: the narrower the peak, the finer the resolution; the lower the rest, the smaller the harmonics and the noise that can be seen next to a large fundamental."
        ),
        windowsIllustration(),
        table(
            SPECTRUM_WINDOWS.map(window => [window.label, window.title + "."])
        ),
        p(
            "With FFT harmonics the window matters for the harmonics too: Blackman-Harris for small harmonics, the flat top for exact peaks in the spectrum. Hann and Rectangular let some of the fundamental into THD+N."
        )
    );

    section(
        "Fundamental and harmonics",
        p(
            "The fundamental is the strongest peak of the spectrum (",
            b("Auto"),
            "), or the strongest one within 10 % of the frequency typed in at H1 in the toolbar: type it when a harmonic is stronger than the fundamental. A peak less than 13 dB above the rest is noise, not a fundamental. Its frequency is made exact from the change of its phase from the first to the second half of the samples, so the harmonics are at its exact multiples."
        ),
        p(
            b("Up to"),
            " sets how many harmonics are measured (H1 is the fundamental). ",
            b("Method"),
            " sets how:"
        ),
        table([
            [
                "Synchronous",
                "the Fourier integral over the newest whole periods of the fundamental, no window (as a power analyzer does): exact amplitudes and phases at any frequency, little noise in each harmonic. Needs one whole period at least; more periods, less noise."
            ],
            [
                "FFT",
                "the power of the FFT bins of the main lobe of the window around each harmonic: needs a few periods more (2 × the lobe: 8 with Blackman-Harris), the noise in those bins adds to the harmonics, but it follows the spectrum shown."
            ],
            ["IEC 61000-4-7", "as the standard for power quality: see below."]
        ]),
        synchronousIllustration()
    );

    section(
        "IEC 61000-4-7",
        p(
            "The time shown is cut into windows of about 200 ms (10 periods at 50 Hz, 12 at 60 Hz) one after another, ending at the newest sample. Each is measured without a window function: its bins are 1 / 200 ms = 5 Hz apart, a harmonic falls on a bin and the bins between are interharmonics. ",
            b("Value"),
            " sets what is a harmonic of a window:"
        ),
        table(IEC_VALUES.map(value => [value.label, value.title + "."])),
        p(
            b("Smoothing"),
            " Off: the values of the windows are aggregated, their RMS over all the windows. With a span of 3 s that is the 150 period aggregation (180 at 60 Hz) of IEC 61000-4-30."
        ),
        p(
            b("Smoothing"),
            " 1.5 s: the values of the windows one after another go through a first-order low pass with a time constant of 1.5 s, as IEC 61000-3-2 and 61000-3-12 test the harmonic emissions: y = y + (x − y) / 8.01 per 200 ms window, from the first window. The table shows the smoothed value of the newest window and ",
            b("Max"),
            ", the highest smoothed value in the time shown (IEC 61000-3-2 allows at most 150 % of the limit for it); the copied text also has the mean of the smoothed values (at most the limit). A step reaches 63 % in 1.5 s and 95 % in 4.5 s: show 5 s or more, for a test the whole observation period (stop the scope, a long span)."
        ),
        p(
            "THD is of the values shown (THDG of the groups, THDS of the subgroups). The rings of the harmonics in the spectrum are at these values, so a group or a subgroup with interharmonics in it is above the line at its frequency."
        ),
        p(
            "It follows the standard's measurement, but it is not a certified instrument: the windows come from the fundamental found in the samples (no PLL), the time shown is analysed at most up to its newest ",
            MAX_SPECTRUM_SAMPLES.toLocaleString("en-US"),
            " samples, and the accuracy is that of the module."
        )
    );

    section(
        "IEC 61000-3-2 limits",
        p(
            b("Limits"),
            " checks the harmonic currents of equipment up to 16 A per phase against the limits of its class (the channel analysed must be a current, in A):"
        ),
        table(
            LIMIT_CLASSES.filter(limitClass => limitClass.value != "off").map(
                limitClass => [limitClass.label, limitClass.title + "."]
            )
        ),
        p(
            "Classes C and D need the active power and the power factor: ",
            b("Power"),
            " computes them from a voltage channel (in V) and the current over the same samples, or takes them typed in (P in W, λ from 0 to 1, e.g. from a power meter). Class C up to 25 W is checked by the power-related limits of class D only; the standard also allows other ways (e.g. by the shape of the current), they are not checked."
        ),
        p("The rules of the check, for each harmonic from H2 to H40:"),
        list(
            [
                "The mean of its smoothed values over the time shown at most its limit, its highest smoothed value at most 150 % of it."
            ],
            [
                "The odd harmonics from H21 to H39 may be up to 150 % of their limits when their partial odd harmonic current (POHC, the RMS of H21, H23 ... H39) is within the POHC of their limits (amber)."
            ],
            [
                "A harmonic below 0.6 % of the input current or below 5 mA, whichever is greater, is disregarded (faint)."
            ],
            [
                "A harmonic with a limit that is not measured (above half the sample rate, Up to below H40) makes the verdict incomplete."
            ]
        ),
        p(
            "The standard measures the harmonic groups with the 1.5 s smoothing over its observation period: set ",
            b("Method"),
            " IEC 61000-4-7, ",
            b("Value"),
            " Group, ",
            b("Smoothing"),
            " 1.5 s and show the whole observation period (a long span, stop the scope). Otherwise the values are checked against the limits as they are, without the 150 % check, and a note says so."
        ),
        p(
            "The table then shows the mean (A), the highest smoothed value (Max), the limit and the % of it per harmonic, above it the verdict (PASS, FAIL or INCOMPLETE), the harmonic nearest to its limit, the POHC and the power. Harmonics shows the bars in % of the limits with the lines at 100 % and 150 % (a tick on a bar is its highest smoothed value), the spectrum a red tick at the limit of each harmonic."
        ),
        p(
            "It is a check before a test, not a certified one: the standard also sets the test conditions, the supply (voltage, its distortion), the observation period of each kind of equipment, and how the power is found (the rated power for the limits of 75 W). Check the edition of the standard you test to."
        )
    );

    section(
        "Average",
        p(
            "Average combines the analyses one after another, in the plot and in the table: the noise floor gets smooth and the small values settle. Each analysis is of the time shown, so while the scope runs the analyses share most of their samples; with the trigger each capture is new."
        ),
        table([
            [
                "Exp ×N",
                "exponential, as power analyzers: each new analysis weighs 1 / N, the first ones equally until N are there, the older ones fade out."
            ],
            [
                "Linear ×N",
                "the last N analyses equally, an old one is out after N new ones."
            ],
            [
                "Peak hold",
                "the plot keeps the highest value of each frequency (it catches tones that come and go); the table shows the newest analysis."
            ]
        ]),
        p(
            "Exp and Linear average the power: the noise floor gets smooth, not lower (the noise is power). THD, THD+N, DC and RMS are of the averages, the phases are averaged as vectors. The average starts again with another option, when the samples analysed change (the span, a zoom), at Run and with the restart button next to Average; the count is in the info line under the table."
        )
    );

    section("Values", table(VALUES));

    section(
        "Sample rate",
        p(
            "A harmonic must be below half the sample rate (the Nyquist frequency) to be in the samples: those above are marked × and — . The instrument sends the averages of the channel readings at the ",
            b("Rate"),
            " of the toolbar (or every reading if the module doesn't read that fast). The average is a low pass filter: near half the rate a harmonic is up to 3.9 dB lower, and what is above half the rate is not fully removed (it folds back as other frequencies)."
        ),
        p(
            "So choose a rate at least 4 times the highest harmonic of interest: for 40 harmonics of 50 Hz (2 kHz) 10 kSPS or more. The spectrum uses the period of the samples as they come, whatever the module reads."
        )
    );

    section(
        "Tips",
        list(
            [
                "For THD of a power supply or an amplifier: Synchronous, a few dozen periods in the window (50 Hz: a span of 1 s)."
            ],
            [
                "A signal that changes (a ramp, a step) in the window spreads over the spectrum: analyse a steady part (zoom in to it, or stop the scope)."
            ],
            [
                "With the trigger the window of each capture is analysed; Single holds one."
            ],
            [
                "The copy button copies the harmonics as text (pastes into a spreadsheet) or the plot as an image."
            ],
            ["A hidden channel can still be analysed."]
        )
    );

    showModal("How the spectrum works", body);
}
