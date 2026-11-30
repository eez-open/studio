// The spectrum card under the measure bar: the spectrum of a channel (or its
// harmonics as bars) in a plot, the harmonics in a table next to it, the
// options in its toolbar (see spectrum.ts). Analysed in a Web Worker (see
// SpectrumAnalyzer) again a few times a second while the scope runs. The
// card is resized by a drag of the gap above it.

import { clipboard, nativeImage } from "electron";

import * as notification from "eez-studio-ui/notification";

import {
    BB3PlusInstrument,
    ScopeTrace,
    ScopeSpectrumSettings,
    SpectrumView,
    SpectrumScale,
    SpectrumAxis,
    SpectrumRange,
    SpectrumThdOf,
    SPECTRUM_HARMONIC_COUNTS,
    DEFAULT_SPECTRUM_SETTINGS
} from "instrument/bb3plus/BB3PlusInstrument";
import {
    SpectrumResult,
    SpectrumWindow,
    HarmonicsMethod,
    IecValue,
    Harmonic,
    IEC_VALUES,
    thdOfTotal,
    SPECTRUM_WINDOWS,
    HARMONICS_METHODS,
    MAX_SPECTRUM_SAMPLES,
    getSpectrumWindow
} from "instrument/bb3plus/spectrum";
import { SpectrumAnalyzer } from "instrument/bb3plus/spectrum-analyzer";
import {
    SpectrumAverager,
    SpectrumAverage,
    SPECTRUM_AVERAGES,
    getSpectrumAverage
} from "instrument/bb3plus/spectrum-average";
import { getUnitName, formatNumber } from "instrument/bb3plus/fields-model";
import {
    formatDigits,
    formatFrequency
} from "instrument/bb3plus/scope-measurements";
import type { ScopeCanvas } from "instrument/bb3plus/components/ScopeView";
import {
    h,
    setText,
    setClass,
    setVisible,
    setTextsKeepWidth,
    svgIcon,
    ICONS
} from "instrument/bb3plus/components/dom";
import {
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    createChipSelect
} from "instrument/bb3plus/components/toolbar";
import { createSegmented } from "instrument/bb3plus/components/scope-panels";
import { PopupMenu } from "instrument/bb3plus/components/popup-menu";
import {
    getTickStep,
    getTicksWithStep,
    withSign,
    clamp
} from "instrument/bb3plus/components/scope-common";
import { showSpectrumHelp } from "instrument/bb3plus/components/spectrum-help";

const AXIS_WIDTH = 58;
const TOP_MARGIN = 24;
const BOTTOM_HEIGHT = 34;
const RIGHT_MARGIN = 16;
const FONT = "11px Roboto, sans-serif";
const SMALL_FONT = "10px Roboto, sans-serif";
const TITLE_FONT = "600 11px Roboto, sans-serif";
const LINE_WIDTH = 1.25;
const FILL_ALPHA = 0.14;

// the harmonics on the spectrum: a ring, its number above it at least this
// far from the number before (px); the mouse snaps to a ring this near (px)
const MARKER_RADIUS = 3;
const MARKER_LABEL_SPACING = 16;
// the harmonics below this % of the fundamental (-60 dB) faint, no number
const MARKER_LABEL_PERCENT = 0.1;
const MARKER_SMALL_ALPHA = 0.4;
const SNAP_DISTANCE = 6;
// the peak under the mouse: the strongest bin this near (px)
const HOVER_DISTANCE = 3;

// dB of 0 (no value); the lowest dB shown as a number
const DB_NONE = -400;
const DB_SHOWN = -200;
// the dB scale: from 5 dB above the highest value, down to 10 dB below the
// median (the noise floor), at least / at most this many dB
const DB_MIN_RANGE = 40;
const DB_MAX_RANGE = 160;
// the bins looked at for the median
const MEDIAN_BINS = 2048;

// the bars of the harmonics: this part of their place, at most (px); the
// numbers under them at least this far apart (px)
const BAR_PART = 0.6;
const BAR_MAX_WIDTH = 24;
const BAR_LABEL_SPACING = 18;

// the bars in the table: from this dB of the fundamental to 0 dB
const TABLE_BAR_DB = -80;

// the readout box at the mouse (as the one of the scope)
const READOUT_BACKGROUND_LIGHT = "rgba(28, 32, 38, 0.94)";
const READOUT_BACKGROUND_DARK = "rgba(62, 68, 76, 0.96)";
const READOUT_TEXT = "#f1f3f5";
const READOUT_MUTED_TEXT = "rgba(241, 243, 245, 0.7)";

const VIEWS: { value: SpectrumView; label: string; title: string }[] = [
    {
        value: "spectrum",
        label: "Spectrum",
        title: "The spectrum: the RMS at each frequency, the harmonics marked"
    },
    {
        value: "harmonics",
        label: "Harmonics",
        title: "The harmonics as bars, of the fundamental"
    }
];

const SCALES: { value: SpectrumScale; label: string }[] = [
    { value: "db", label: "dB" },
    { value: "linear", label: "Linear" }
];

const AXES: { value: SpectrumAxis; label: string }[] = [
    { value: "linear", label: "Linear" },
    { value: "log", label: "Log" }
];

const RANGES: { value: SpectrumRange; label: string }[] = [
    { value: "harmonics", label: "Harmonics" },
    { value: "all", label: "All" }
];

////////////////////////////////////////////////////////////////////////////////
// formats

function dB(value: number) {
    return value > 0 ? 20 * Math.log10(value) : DB_NONE;
}

// below DB_SHOWN only "< -200" (the rounding errors of a 0)
function formatDb(value: number, suffix = "dB") {
    if (!isFinite(value) || value <= DB_NONE) {
        return "—";
    }
    if (value < DB_SHOWN) {
        return `< ${withSign(String(DB_SHOWN), DB_SHOWN, false)} ${suffix}`;
    }
    return withSign(value.toFixed(1), value, false) + " " + suffix;
}

function formatValue(value: number, unit: string) {
    return isFinite(value)
        ? formatDigits(value) + (unit ? " " + unit : "")
        : "—";
}

function formatPercent(value: number) {
    return isFinite(value) ? `${formatDigits(value, 3)} %` : "—";
}

// to a tenth of a degree from -179.9 to 180 (no -0.0, no -180.0)
function formatPhase(value: number) {
    if (!isFinite(value)) {
        return "—";
    }
    let tenths = Math.round(value * 10);
    if (tenths <= -1800) {
        tenths += 3600;
    }
    const rounded = tenths / 10 || 0;
    return withSign(rounded.toFixed(1), rounded, false) + "°";
}

// a frequency with 6 significant digits (the fundamental)
function formatFrequencyExact(value: number) {
    if (!isFinite(value)) {
        return "—";
    }
    return value >= 1e3
        ? `${formatDigits(value / 1e3, 6)} kHz`
        : `${formatDigits(value, 6)} Hz`;
}

// 262144 -> "262 144"
function groupDigits(value: number) {
    return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// the unit of the frequency labels for the highest one
function getFrequencyUnit(highest: number) {
    return highest >= 2e6
        ? { scale: 1e6, name: "MHz" }
        : highest >= 2e3
          ? { scale: 1e3, name: "kHz" }
          : { scale: 1, name: "Hz" };
}

// the multiple of the 1, 2, 5 step for about count values from 0 to value,
// at least value
function getNiceTop(value: number, count: number) {
    const step = getTickStep(0, value, count);
    return Math.ceil(value / step - 1e-9) * step;
}

////////////////////////////////////////////////////////////////////////////////
// the card

// what the plot and the table show
interface SpectrumState {
    trace: ScopeTrace | undefined;
    unit: string;
    settings: ScopeSpectrumSettings;
    result: SpectrumResult | undefined;
    // without a result: why
    message: string;
    // the harmonic under the mouse (in the plot or in the table)
    hover: number | undefined;
    dark: boolean;
}

export class ScopeSpectrum {
    element: HTMLDivElement;
    private plot: SpectrumPlot;
    private panel: HarmonicsPanel;
    private handle: HTMLDivElement;

    private sourceChip;
    private viewButtons;
    private windowChip;
    private averageChip;
    private restartButton: HTMLButtonElement;
    private scaleChip;
    private axisChip;
    private rangeChip;
    private methodChip;
    private iecValueChip;
    private smoothingChip;
    private thdChip;
    private countChip;
    private fundamentalChip: HTMLSpanElement;
    private fundamentalInput: HTMLInputElement;
    private copyButton: HTMLButtonElement;

    // the newest analysis and what is shown: it averaged (the Average
    // option)
    private rawResult: SpectrumResult | undefined;
    private result: SpectrumResult | undefined;
    private averager = new SpectrumAverager();
    private averageShown: SpectrumAverage | undefined;
    // the scope running when updated last (Run starts the average again)
    private running: boolean | undefined;
    private message = "";
    // the analysis made for this window, samples and options
    private analysisKey = "";
    // the options of the analysis: when they change it is made at once
    private optionsKey = "";
    private analysisTime = 0;
    // one analysis at a time in the worker; again: another one right after
    // it (the options changed)
    private analyzer = new SpectrumAnalyzer();
    private busy = false;
    private again = false;
    private destroyed = false;
    private hover: number | undefined;
    private shown: boolean | undefined;

    constructor(
        private bb3PlusInstrument: BB3PlusInstrument,
        private scopeCanvas: ScopeCanvas,
        // the plot of the scope: shares the height with the spectrum
        private scopeMain: HTMLElement
    ) {
        const set = (changes: Partial<ScopeSpectrumSettings>) =>
            bb3PlusInstrument.setScopeSpectrum(changes);

        this.sourceChip = createChipSelect<string>(
            "",
            "The channel analysed",
            key => set({ source: key }),
            true
        );
        this.viewButtons = createSegmented<SpectrumView>(
            VIEWS,
            view => set({ view }),
            "compact"
        );
        this.windowChip = createChipSelect<SpectrumWindow>(
            "Window",
            "The window of the FFT. " +
                SPECTRUM_WINDOWS.map(
                    window => `${window.label}: ${window.title}.`
                ).join(" "),
            window => set({ window })
        );
        this.windowChip.setOptions(
            SPECTRUM_WINDOWS.map(window => ({
                value: window.value,
                label: window.label
            }))
        );
        this.averageChip = createChipSelect<SpectrumAverage>(
            "Average",
            "The analyses one after another combined (the plot and the table). Exp: exponential, each new one weighs 1 / N, the older ones fade out. Linear: the last N equally. Both average the power, the noise floor gets smooth, not lower. Peak hold: the highest value of each frequency in the plot, the table of the newest analysis.",
            average => set({ average })
        );
        this.averageChip.setOptions(
            SPECTRUM_AVERAGES.map(average => ({
                value: average.value,
                label: average.label
            }))
        );
        this.restartButton = ghostButton(
            ICONS.restart,
            "Start the average again (also with another option, the span or Run)",
            () => this.restartAverage()
        );
        this.scaleChip = createChipSelect<SpectrumScale>(
            "Scale",
            "dB: the spectrum in dB of 1 unit RMS, the harmonics in dB of the fundamental (dBc). Linear: the spectrum in the unit (RMS), the harmonics in % of the fundamental.",
            scale => set({ scale })
        );
        this.scaleChip.setOptions(SCALES);
        this.axisChip = createChipSelect<SpectrumAxis>(
            "Axis",
            "The frequencies on a linear or on a log axis",
            axis => set({ axis })
        );
        this.axisChip.setOptions(AXES);
        this.rangeChip = createChipSelect<SpectrumRange>(
            "Show",
            "Harmonics: the frequencies up to the last harmonic measured. All: up to half the sample rate.",
            range => set({ range })
        );
        this.rangeChip.setOptions(RANGES);

        this.methodChip = createChipSelect<HarmonicsMethod>(
            "Method",
            "How the harmonics are measured. " +
                HARMONICS_METHODS.map(
                    method => `${method.label}: ${method.title}.`
                ).join(" "),
            method => set({ method })
        );
        this.methodChip.setOptions(
            HARMONICS_METHODS.map(method => ({
                value: method.value,
                label: method.label
            }))
        );
        this.iecValueChip = createChipSelect<IecValue>(
            "Value",
            "IEC 61000-4-7: " +
                IEC_VALUES.map(value => `${value.label}: ${value.title}.`).join(
                    " "
                ),
            iecValue => set({ iecValue })
        );
        this.iecValueChip.setOptions(
            IEC_VALUES.map(value => ({
                value: value.value,
                label: value.label
            }))
        );
        this.smoothingChip = createChipSelect<string>(
            "Smoothing",
            "IEC 61000-4-7: the values of the 200 ms windows one after another through a first-order low pass of 1.5 s (as IEC 61000-3-2 tests them): the table shows the smoothed value of the newest window and the highest one (Max) in the time shown. It settles in about 5 s: show 5 s or more.",
            value => set({ iecSmoothing: value == "on" })
        );
        this.smoothingChip.setOptions([
            { value: "off", label: "Off" },
            { value: "on", label: "1.5 s" }
        ]);
        this.thdChip = createChipSelect<SpectrumThdOf>(
            "THD",
            "THD and THD+N relative to the fundamental (THD-F, IEC) or to the total RMS of the fundamental and the rest (THD-R, also called CSA)",
            thdOf => set({ thdOf })
        );
        this.thdChip.setOptions([
            { value: "fundamental", label: "of H1" },
            { value: "total", label: "of total" }
        ]);
        this.countChip = createChipSelect<number>(
            "Up to",
            "The harmonics measured (the fundamental is H1)",
            harmonics => set({ harmonics })
        );
        this.countChip.setOptions(
            SPECTRUM_HARMONIC_COUNTS.map(count => ({
                value: count,
                label: `H${count}`
            }))
        );

        this.fundamentalInput = h("input", {
            placeholder: "Auto",
            spellcheck: false,
            title: "The fundamental (H1) is the strongest peak (Auto), or the strongest peak within 10 % of the frequency typed in (Hz), e.g. 50 when a harmonic is stronger than the fundamental"
        });
        this.fundamentalInput.addEventListener("change", () => {
            const text = this.fundamentalInput.value.trim();
            const value = text ? parseFloat(text) : 0;
            if (text == "" || (isFinite(value) && value > 0)) {
                set({ fundamental: value });
            }
            this.updateFundamental(true);
        });
        this.fundamentalInput.addEventListener("keydown", event => {
            if (event.key == "Enter") {
                this.fundamentalInput.blur();
            }
        });
        this.fundamentalChip = h(
            "span",
            {
                className: "EezStudio_BB3Plus_Chip EezStudio_BB3Plus_InputChip",
                onclick: () => this.fundamentalInput.focus()
            },
            h("span", { className: "prefix" }, "H1"),
            this.fundamentalInput,
            h("span", null, "Hz")
        );

        this.copyButton = ghostButton(
            ICONS.copy,
            "Copy the harmonics (text) or the plot (image) to the clipboard",
            () =>
                PopupMenu.show(
                    this.copyButton,
                    () => [
                        {
                            label: "Copy the harmonics as text",
                            description:
                                "Tab separated: pastes into a spreadsheet",
                            onClick: () => this.copyText()
                        },
                        {
                            label: "Copy the plot as an image",
                            onClick: () => this.copyImage()
                        }
                    ],
                    "right"
                )
        );

        this.plot = new SpectrumPlot(
            () => this.getState(),
            hover => this.setHover(hover)
        );
        this.panel = new HarmonicsPanel(hover => this.setHover(hover));

        this.handle = h("div", {
            className: "EezStudio_BB3Plus_SpectrumHandle",
            title: "Drag: the height of the spectrum (double click: the default)",
            onpointerdown: (event: PointerEvent) => this.onHandleDown(event),
            ondblclick: () => {
                bb3PlusInstrument.setScopeSpectrumHeight(
                    DEFAULT_SPECTRUM_SETTINGS.height
                );
                this.applyHeights();
            }
        });

        const section = toolbarSection;
        this.element = h(
            "div",
            {
                className:
                    "EezStudio_BB3Plus_Card EezStudio_BB3Plus_SpectrumCard"
            },
            this.handle,
            h(
                "div",
                { className: "EezStudio_BB3Plus_ToolbarSections" },
                section(
                    groupLabel("Spectrum"),
                    h(
                        "button",
                        {
                            type: "button",
                            className:
                                "EezStudio_BB3Plus_GhostButton EezStudio_BB3Plus_HelpButton",
                            title: "How the spectrum works",
                            onclick: () => showSpectrumHelp()
                        },
                        svgIcon(ICONS.help, 16)
                    ),
                    this.sourceChip.element,
                    this.viewButtons.element
                ),
                section(
                    this.windowChip.element,
                    this.averageChip.element,
                    this.restartButton,
                    this.scaleChip.element,
                    this.axisChip.element,
                    this.rangeChip.element
                ),
                section(
                    groupLabel("Harmonics"),
                    this.methodChip.element,
                    this.iecValueChip.element,
                    this.smoothingChip.element,
                    this.countChip.element,
                    this.fundamentalChip,
                    this.thdChip.element
                ),
                // at the right end
                toolbarStatusSection(
                    this.copyButton,
                    ghostButton(ICONS.close, "Close the spectrum", () =>
                        set({ shown: false })
                    )
                )
            ),
            h(
                "div",
                { className: "EezStudio_BB3Plus_SpectrumBody" },
                this.plot.container,
                this.panel.element
            )
        );
    }

    destroy() {
        this.destroyed = true;
        this.analyzer.terminate();
        this.plot.destroy();
    }

    private get settings() {
        return this.bb3PlusInstrument.settings.scopeSpectrum;
    }

    private getState(): SpectrumState {
        const trace = this.bb3PlusInstrument.scopeSpectrumSource;
        return {
            trace,
            unit: trace ? getUnitName(trace.unit) : "",
            settings: this.settings,
            result: this.result,
            message: this.message,
            hover: this.hover,
            dark: this.bb3PlusInstrument.darkTheme
        };
    }

    private setHover(hover: number | undefined) {
        if (hover != this.hover) {
            this.hover = hover;
            this.plot.invalidate();
            this.panel.setHover(hover);
        }
    }

    // the settings, the channels, the theme
    update() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const settings = this.settings;

        if (settings.shown != this.shown) {
            this.shown = settings.shown;
            setVisible(this.element, settings.shown);
            this.applyHeights();
            if (!settings.shown) {
                // the worker ends (made again when shown), analysed again
                this.analyzer.terminate();
                this.analysisKey = "";
                this.again = false;
            }
        }
        if (!settings.shown) {
            return;
        }

        const traces = bb3PlusInstrument.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
        this.sourceChip.setOptions(
            traces.map(trace => ({ value: trace.key, label: trace.name }))
        );
        const source = bb3PlusInstrument.scopeSpectrumSource;
        this.sourceChip.setValue(source?.key);
        this.sourceChip.swatch.style.backgroundColor = source?.color ?? "";
        this.sourceChip.select.disabled = traces.length == 0;

        this.viewButtons.setValue(settings.view);
        this.windowChip.setValue(settings.window);
        this.averageChip.setValue(settings.average);
        setVisible(this.restartButton, settings.average != "off");
        this.scaleChip.setValue(settings.scale);
        this.axisChip.setValue(settings.axis);
        this.rangeChip.setValue(settings.range);
        this.methodChip.setValue(settings.method);
        this.iecValueChip.setValue(settings.iecValue);
        setVisible(this.iecValueChip.element, settings.method == "iec");
        this.smoothingChip.setValue(settings.iecSmoothing ? "on" : "off");
        setVisible(this.smoothingChip.element, settings.method == "iec");
        this.thdChip.setValue(settings.thdOf);
        this.countChip.setValue(settings.harmonics);
        this.updateFundamental(false);
        // only for the spectrum
        setVisible(this.axisChip.element, settings.view == "spectrum");
        setVisible(this.rangeChip.element, settings.view == "spectrum");

        const optionsKey = JSON.stringify([
            source?.key,
            settings.window,
            settings.method,
            settings.iecValue,
            settings.iecSmoothing,
            settings.harmonics,
            settings.fundamental
        ]);
        // the average starts again with another option, with another Average
        // (with the newest analysis), at Run
        const running = bb3PlusInstrument.scopeRunning;
        if (running && this.running === false) {
            this.averager.reset();
        }
        this.running = running;
        if (optionsKey != this.optionsKey) {
            this.optionsKey = optionsKey;
            this.averager.reset();
            this.updateAnalysis(true);
        } else if (settings.average != this.averageShown) {
            this.restartAverage();
        } else {
            this.updatePanel();
        }
        this.plot.invalidate();
    }

    // the average from the newest analysis on
    private restartAverage() {
        this.averager.reset();
        this.result = this.getAveraged(this.rawResult);
        this.updatePanel();
        this.plot.invalidate();
    }

    // the result with the ones before (the Average option)
    private getAveraged(result: SpectrumResult | undefined) {
        const average = getSpectrumAverage(this.settings.average);
        this.averageShown = average.value;
        if (!result || !average.mode) {
            this.averager.reset();
            return result;
        }
        return this.averager.add(result, average.mode, average.count);
    }

    // the frequency of the settings, not while it is typed in (unless force)
    private updateFundamental(force: boolean) {
        if (force || document.activeElement != this.fundamentalInput) {
            const value = this.settings.fundamental;
            const text = value > 0 ? formatNumber(value, 6) : "";
            if (this.fundamentalInput.value != text) {
                this.fundamentalInput.value = text;
            }
            this.fundamentalInput.style.width = `${
                Math.max(4, text.length) + 0.5
            }ch`;
        }
    }

    // The analysis of the samples of the window shown, in the worker: again
    // only if the window, the samples or the options changed, one at a time.
    // force (the options changed): while one is in the worker, another one
    // right after it (its result is dropped).
    updateAnalysis(force = false) {
        if (
            this.destroyed ||
            !this.settings.shown ||
            this.element.clientWidth == 0
        ) {
            return;
        }
        if (this.busy) {
            if (force) {
                this.again = true;
            }
            return;
        }
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const settings = this.settings;
        const trace = bb3PlusInstrument.scopeSpectrumSource;
        const capture = bb3PlusInstrument.scopeShownCapture;
        const { start, end } = this.scopeCanvas.getTimeWindow(capture);
        const buffer = trace
            ? this.scopeCanvas.bufferOf(trace, capture)
            : undefined;
        const key = JSON.stringify([
            this.optionsKey,
            start,
            end,
            capture?.capturedAt,
            buffer?.getNewestTime(),
            buffer?.size
        ]);
        if (key == this.analysisKey) {
            return;
        }
        this.analysisKey = key;

        if (!trace || !buffer) {
            this.setResult(
                undefined,
                bb3PlusInstrument.traces.length > 0
                    ? "No channel with values"
                    : "Add a channel",
                0
            );
            return;
        }
        const samples =
            buffer.period > 0
                ? buffer.getNewestSamples(start, end, MAX_SPECTRUM_SAMPLES)
                : undefined;
        if (!samples) {
            this.setResult(undefined, "No samples in the time shown", 0);
            return;
        }

        const optionsKey = this.optionsKey;
        this.busy = true;
        this.analyzer
            .analyze(samples.values, buffer.period, {
                window: settings.window,
                method: settings.method,
                iecValue: settings.iecValue,
                iecSmoothing: settings.iecSmoothing,
                harmonics: settings.harmonics,
                fundamental: settings.fundamental
            })
            .then(analysis => {
                this.busy = false;
                if (this.destroyed || analysis.cancelled) {
                    return;
                }
                if (optionsKey == this.optionsKey) {
                    const result = analysis.result;
                    if (result) {
                        result.samplesInWindow = samples.windowCount;
                    }
                    this.setResult(
                        result,
                        result
                            ? ""
                            : analysis.error
                              ? `The analysis failed: ${analysis.error}`
                              : "Too few samples in the time shown",
                        analysis.time
                    );
                }
                if (analysis.error) {
                    // again at the next update (on the main thread if the
                    // worker failed)
                    this.analysisKey = "";
                }
                if (this.again || optionsKey != this.optionsKey) {
                    this.again = false;
                    this.updateAnalysis(true);
                }
            });
    }

    private setResult(
        result: SpectrumResult | undefined,
        message: string,
        time: number
    ) {
        this.rawResult = result;
        this.result = this.getAveraged(result);
        this.message = message;
        this.analysisTime = time;
        this.updatePanel();
        this.plot.invalidate();
    }

    private updatePanel() {
        const result = this.result;
        this.panel.update(
            this.getState(),
            result
                ? [
                      `${groupDigits(result.samplesUsed)} samples`,
                      `${formatFrequency(result.resolution)} resolution`,
                      this.getAverageText(),
                      `${this.analysisTime.toFixed(0)} ms`
                  ]
                      .filter(text => text)
                      .join(" · ")
                : ""
        );
    }

    // "average 7/16", "average of 16", "peak hold of 40", "" (off)
    private getAverageText() {
        const average = getSpectrumAverage(this.settings.average);
        const count = this.averager.count;
        if (average.mode == "peak") {
            return `peak hold of ${count}`;
        }
        if (average.mode) {
            return count < average.count
                ? `average ${count}/${average.count}`
                : `average of ${average.count}`;
        }
        return "";
    }

    // the heights of the plot of the scope and of the spectrum
    private applyHeights() {
        const settings = this.settings;
        if (settings.shown) {
            this.scopeMain.style.flex = `${1 - settings.height} 1 0px`;
            this.element.style.flex = `${settings.height} 1 0px`;
        } else {
            this.scopeMain.style.flex = "";
            this.element.style.flex = "";
        }
    }

    private onHandleDown(event: PointerEvent) {
        if (event.button != 0) {
            return;
        }
        event.preventDefault();
        const handle = this.handle;
        handle.setPointerCapture(event.pointerId);
        setClass(handle, "dragging", true);
        // the two share this height, the spectrum ends at the bottom
        const total = this.scopeMain.offsetHeight + this.element.offsetHeight;
        const bottom = this.element.getBoundingClientRect().bottom;
        const onMove = (event: PointerEvent) => {
            this.bb3PlusInstrument.setScopeSpectrumHeight(
                (bottom - event.clientY) / total
            );
            this.applyHeights();
        };
        const onUp = () => {
            setClass(handle, "dragging", false);
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onUp);
            handle.removeEventListener("pointercancel", onUp);
        };
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onUp);
        handle.addEventListener("pointercancel", onUp);
    }

    // the harmonics with the summary as tab separated text
    private copyText() {
        const state = this.getState();
        const result = state.result;
        if (!result || !state.trace || result.harmonics.length == 0) {
            notification.warn("No harmonics");
            return;
        }
        const unit = state.unit;
        const number = (value: number, digits = 7) =>
            isFinite(value) ? String(+value.toPrecision(digits)) : "";
        const lines = [
            `Spectrum of ${state.trace.name}\t${state.trace.details}`,
            `Fundamental (Hz)\t${number(result.fundamental)}`,
            `H1 RMS (${unit})\t${number(result.harmonics[0].rms)}`,
            `THD-F (%)\t${number(result.thd)}`,
            `THD-R (%)\t${number(thdOfTotal(result.thd))}`,
            `THD+N-F (%)\t${number(result.thdN)}`,
            `THD+N-R (%)\t${number(thdOfTotal(result.thdN))}`,
            `DC (${unit})\t${number(result.dc)}`,
            `RMS (${unit})\t${number(result.totalRms)}`,
            `Method\t${getMethodLabel(result, state.settings)}`,
            `Window\t${getSpectrumWindow(state.settings.window).label}`,
            `Average\t${[
                getSpectrumAverage(state.settings.average).label,
                this.getAverageText()
            ]
                .filter(text => text)
                .join(", ")}`,
            `Samples\t${result.samplesUsed}`,
            `Sample rate (Hz)\t${number(result.sampleRate)}`,
            "",
            [
                "Harmonic",
                "Frequency (Hz)",
                result.smoothed ? `Smoothed RMS (${unit})` : `RMS (${unit})`,
                "% of H1",
                "dBc",
                "Phase (°)",
                // the IEC smoothing over the time shown
                ...(result.smoothed
                    ? [`Max smoothed (${unit})`, `Mean smoothed (${unit})`]
                    : [])
            ].join("\t"),
            ...result.harmonics.map(harmonic =>
                [
                    harmonic.number,
                    number(harmonic.frequency),
                    number(harmonic.rms),
                    number(harmonic.percent, 5),
                    harmonic.rms > 0
                        ? number(dB(harmonic.percent / 100), 4)
                        : "",
                    // to a hundredth of a degree (no -7.582e-10)
                    isFinite(harmonic.phase)
                        ? String(Math.round(harmonic.phase * 100) / 100 || 0)
                        : "",
                    ...(result.smoothed
                        ? [
                              number(harmonic.smoothedMax ?? NaN),
                              number(harmonic.smoothedMean ?? NaN)
                          ]
                        : [])
                ].join("\t")
            )
        ];
        clipboard.writeText(lines.join("\n") + "\n");
        notification.success("Harmonics copied to the clipboard");
    }

    private copyImage() {
        const url = this.plot.captureDataUrl();
        if (!url) {
            notification.warn("Nothing is drawn");
            return;
        }
        clipboard.writeImage(nativeImage.createFromDataURL(url));
        notification.success("Spectrum copied to the clipboard");
    }
}

// "Synchronous, 12 periods", "FFT, Blackman-Harris", "IEC 61000-4-7,
// groups, smoothed 1.5 s, 14 windows of 10 periods"
function getMethodLabel(
    result: SpectrumResult,
    settings: ScopeSpectrumSettings
) {
    const method = HARMONICS_METHODS.find(
        method => method.value == result.method
    );
    const label = method?.label ?? "";
    if (result.method == "sync" && isFinite(result.periods)) {
        return `${label}, ${result.periods} periods`;
    }
    if (result.method == "iec" && result.windows > 0) {
        const value = IEC_VALUES.find(
            value => value.value == settings.iecValue
        );
        return `${label}, ${(value?.label ?? "").toLowerCase()}s, ${
            result.smoothed ? "smoothed 1.5 s, " : ""
        }${result.windows} windows of ${result.periods} periods`;
    }
    if (result.method == "fft") {
        return `${label}, ${getSpectrumWindow(settings.window).label}`;
    }
    return label;
}

// the average in the title of the plot: " · average Exp ×16", " · peak
// hold" (the spectrum, not the harmonics: they are of the newest analysis)
function getAverageTitle(settings: ScopeSpectrumSettings, spectrum: boolean) {
    const average = getSpectrumAverage(settings.average);
    if (average.mode == "peak") {
        return spectrum ? " · peak hold" : "";
    }
    return average.mode ? ` · average ${average.label}` : "";
}

// THD and THD+N of the THD option (relative to the fundamental or to the
// total), their labels and tooltips
function getThd(state: SpectrumState) {
    const result = state.result;
    const total = state.settings.thdOf == "total";
    const thd = result?.thd ?? NaN;
    const thdN = result?.thdN ?? NaN;
    const of = total
        ? "in % of the total RMS of the fundamental and of them (THD-R)"
        : "in % of the fundamental (THD-F)";
    return {
        thd: total ? thdOfTotal(thd) : thd,
        thdN: total ? thdOfTotal(thdN) : thdN,
        thdLabel: total ? "THD-R" : "THD-F",
        thdNLabel: total ? "THD+N-R" : "THD+N-F",
        thdTitle: `Total harmonic distortion: the RMS of the harmonics measured from H2, below half the sample rate, ${of}`,
        thdNTitle: `The RMS of all but the DC and the fundamental (the harmonics, the noise, other tones), ${of}`
    };
}

////////////////////////////////////////////////////////////////////////////////
// the table

interface HarmonicRow {
    row: HTMLTableRowElement;
    frequency: HTMLElement;
    rms: HTMLElement;
    value: HTMLElement;
    // the highest smoothed value (IEC smoothing)
    max: HTMLElement;
    phase: HTMLElement;
}

// The summary (the fundamental, THD, THD+N, DC, RMS) and a row per
// harmonic: its frequency, RMS, % or dB of the fundamental (a bar behind
// it), with the IEC smoothing the highest smoothed value, the phase; the
// notes.
class HarmonicsPanel {
    element: HTMLDivElement;
    private summaryValues: HTMLElement[];
    private summaryItems: HTMLElement[];
    private methodText = h("div", { className: "method" });
    private valueHeader = h("th");
    private body = h("tbody");
    private rows: HarmonicRow[] = [];
    private info = h("div", {
        className: "info",
        title: "The samples analysed, the frequency step of the spectrum (the sample rate / the samples), the time of the analysis"
    });
    private note = h("div", { className: "note" });
    private hover: number | undefined;
    // the rows are made again when this changes
    private rowsKey = "";

    constructor(private onHover: (hover: number | undefined) => void) {
        const summary = ["Fundamental", "H1", "THD", "THD+N", "DC", "RMS"];
        this.summaryValues = summary.map(() =>
            h("span", { className: "value" })
        );
        this.summaryItems = summary.map((label, i) =>
            h(
                "div",
                { className: "item" },
                h("span", { className: "label" }, label),
                this.summaryValues[i]
            )
        );
        this.summaryItems[0].title = "The frequency of the fundamental (H1)";
        this.summaryItems[1].title = "The RMS of the fundamental";
        this.summaryItems[4].title = "The mean";
        this.summaryItems[5].title = "The RMS of all (DC included)";
        this.element = h(
            "div",
            { className: "EezStudio_BB3Plus_HarmonicsPanel" },
            h("div", { className: "summary" }, ...this.summaryItems),
            this.methodText,
            h(
                "div",
                {
                    className: "tableScroll",
                    onpointerleave: () => this.onHover(undefined)
                },
                h(
                    "table",
                    null,
                    h(
                        "thead",
                        null,
                        h(
                            "tr",
                            null,
                            h("th", null, "H"),
                            h("th", null, "Frequency"),
                            h("th", null, "RMS"),
                            this.valueHeader,
                            h(
                                "th",
                                {
                                    className: "max",
                                    title: "The highest smoothed value in the time shown (IEC 61000-3-2: at most 150 % of the limit)"
                                },
                                "Max"
                            ),
                            h("th", null, "Phase")
                        )
                    ),
                    this.body
                )
            ),
            this.info,
            this.note
        );
    }

    setHover(hover: number | undefined) {
        if (hover != this.hover) {
            const old = this.rows[(this.hover ?? 0) - 1];
            if (old) {
                setClass(old.row, "hover", false);
            }
            this.hover = hover;
            const row = this.rows[(hover ?? 0) - 1];
            if (row) {
                setClass(row.row, "hover", true);
            }
        }
    }

    // info: the samples, the resolution, the time of the analysis
    update(state: SpectrumState, info: string) {
        const { result, settings, unit, trace } = state;
        const harmonics = result?.harmonics ?? [];
        const db = settings.scale == "db";
        const color = trace?.color ?? "";

        const rowsKey = JSON.stringify([harmonics.length, color]);
        if (rowsKey != this.rowsKey) {
            this.rowsKey = rowsKey;
            this.rows = harmonics.map(harmonic => {
                const cell = () => h("td");
                const row: HarmonicRow = {
                    row: h("tr", {
                        onpointerenter: () => this.onHover(harmonic.number)
                    }),
                    frequency: cell(),
                    rms: cell(),
                    value: h("td", { className: "bar" }),
                    max: h("td", { className: "max" }),
                    phase: cell()
                };
                row.value.style.setProperty("--bar-color", color);
                row.row.append(
                    h("td", null, String(harmonic.number)),
                    row.frequency,
                    row.rms,
                    row.value,
                    row.max,
                    row.phase
                );
                return row;
            });
            this.body.replaceChildren(...this.rows.map(row => row.row));
            this.hover = undefined;
        }
        setText(this.valueHeader, db ? "dBc" : "% of H1");
        // the Max column
        setClass(this.element, "smoothed", result?.smoothed ?? false);

        const h1 = harmonics[0];
        const thd = getThd(state);
        const summaryTexts = [
            formatFrequencyExact(result?.fundamental ?? NaN),
            formatValue(h1?.rms ?? NaN, unit),
            formatPercent(thd.thd),
            formatPercent(thd.thdN),
            formatValue(result?.dc ?? NaN, unit),
            formatValue(result?.totalRms ?? NaN, unit)
        ];
        setTextsKeepWidth(this.summaryValues, summaryTexts);
        for (const value of this.summaryValues) {
            value.style.color = color;
        }
        setText(this.summaryItems[2].firstChild as HTMLElement, thd.thdLabel);
        setText(this.summaryItems[3].firstChild as HTMLElement, thd.thdNLabel);
        this.summaryItems[2].title = thd.thdTitle;
        this.summaryItems[3].title = thd.thdNTitle;
        setText(
            this.methodText,
            result && harmonics.length > 0
                ? getMethodLabel(result, settings)
                : ""
        );

        harmonics.forEach((harmonic, i) => {
            const row = this.rows[i];
            const above = !isFinite(harmonic.rms);
            setClass(row.row, "above", above);
            row.row.title = above
                ? "At or above half the sample rate: not in the samples"
                : "";
            setText(row.frequency, formatFrequency(harmonic.frequency));
            setText(row.rms, formatValue(harmonic.rms, unit));
            const level = dB(harmonic.percent / 100);
            setText(
                row.value,
                db
                    ? formatDb(level, "").trim()
                    : formatPercent(harmonic.percent)
            );
            const fill = above
                ? 0
                : db
                  ? clamp(1 - level / TABLE_BAR_DB, 0, 1)
                  : clamp(harmonic.percent / 100, 0, 1);
            row.value.style.setProperty(
                "--bar-fill",
                `${(fill * 100).toFixed(1)}%`
            );
            setText(
                row.max,
                harmonic.smoothedMax != undefined
                    ? formatValue(harmonic.smoothedMax, unit)
                    : ""
            );
            setText(row.phase, formatPhase(harmonic.phase));
        });

        setText(this.info, info);
        setText(this.note, getNotes(state).join(" "));
    }
}

// what to know about the result: why there are no harmonics, the gap, the
// samples left out, the harmonics above half the sample rate
function getNotes(state: SpectrumState) {
    const result = state.result;
    if (!result) {
        return [state.message];
    }
    const notes: string[] = [];
    if (result.warning) {
        notes.push(result.warning + ".");
    }
    if (result.gap) {
        notes.push("A gap in the samples: only the samples after it.");
    } else if (result.samplesUsed < result.samplesInWindow) {
        notes.push(
            `The newest ${groupDigits(result.samplesUsed)} of ${groupDigits(
                result.samplesInWindow
            )} samples.`
        );
    }
    // the smoothing settles in about 3 time constants
    const shown = (result.windows * result.periods) / result.fundamental;
    if (result.smoothed && shown < 4.5) {
        notes.push(
            `The smoothing settles in about 5 s, ${shown.toFixed(1)} s shown: show 5 s or more.`
        );
    }
    const above = result.harmonics.find(harmonic => !isFinite(harmonic.rms));
    if (above) {
        notes.push(
            `H${above.number} and above are above half the sample rate (${formatFrequency(
                result.sampleRate / 2
            )}): raise the Rate to measure them.`
        );
    }
    return notes;
}

////////////////////////////////////////////////////////////////////////////////
// the plot

interface PlotLayout {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

// the readout at the mouse: the lines, the harmonic under it
interface Readout {
    x: number;
    y: number;
    lines: string[];
}

// The spectrum (a line over the strongest bin of each device pixel column,
// filled under it; the harmonics as numbered rings) or the harmonics as
// bars, the readout at the mouse. Drawn in the next frame after a change.
class SpectrumPlot {
    container: HTMLDivElement;
    private canvas = h("canvas");
    private frame: number | undefined;
    private resizeObserver: ResizeObserver;
    private mouse: { x: number; y: number } | undefined;
    // the scale drawn last, kept while the new one is near (no jumps)
    private dbRange: { key: string; top: number; bottom: number } | undefined;
    private linearTop: { key: string; top: number } | undefined;

    constructor(
        private getState: () => SpectrumState,
        private onHover: (hover: number | undefined) => void
    ) {
        this.container = h(
            "div",
            {
                className: "EezStudio_BB3Plus_SpectrumCanvas",
                onpointermove: (event: PointerEvent) => {
                    const rect = this.container.getBoundingClientRect();
                    this.mouse = {
                        x: event.clientX - rect.left,
                        y: event.clientY - rect.top
                    };
                    this.invalidate();
                },
                onpointerleave: () => {
                    this.mouse = undefined;
                    this.onHover(undefined);
                    this.invalidate();
                }
            },
            this.canvas
        );
        this.resizeObserver = new ResizeObserver(() => this.invalidate());
        this.resizeObserver.observe(this.container);
    }

    destroy() {
        if (this.frame != undefined) {
            cancelAnimationFrame(this.frame);
            this.frame = undefined;
        }
        this.resizeObserver.disconnect();
    }

    invalidate() {
        if (this.frame == undefined) {
            this.frame = requestAnimationFrame(() => {
                this.frame = undefined;
                this.draw(true);
            });
        }
    }

    // the plot without the readout on the card background, a PNG data URL
    captureDataUrl() {
        this.draw(false);
        const canvas = this.canvas;
        if (canvas.width == 0 || canvas.height == 0) {
            return undefined;
        }
        const ratio = window.devicePixelRatio || 1;
        const margin = Math.round(10 * ratio);
        const image = document.createElement("canvas");
        image.width = canvas.width + 2 * margin;
        image.height = canvas.height + 2 * margin;
        const ctx = image.getContext("2d")!;
        ctx.fillStyle = this.getBackgroundColor();
        ctx.fillRect(0, 0, image.width, image.height);
        ctx.drawImage(canvas, margin, margin);
        this.invalidate();
        return image.toDataURL("image/png");
    }

    // of the card: the rings, the breaks of the bars, the copied image
    private getBackgroundColor() {
        return getComputedStyle(
            this.container.closest(".EezStudio_BB3Plus_Card") ?? this.container
        ).backgroundColor;
    }

    private draw(withReadout: boolean) {
        const container = this.container;
        const canvas = this.canvas;
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width == 0 || height == 0) {
            return;
        }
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
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const style = getComputedStyle(container);
        const colors = {
            text: style.color,
            muted:
                style.getPropertyValue("--bb3plus-muted").trim() || style.color,
            grid: style.getPropertyValue("--bb3plus-grid").trim() || "#8884",
            background: this.getBackgroundColor()
        };
        ctx.font = FONT;

        const state = this.getState();
        const layout: PlotLayout = {
            left: AXIS_WIDTH,
            right: width - RIGHT_MARGIN,
            top: TOP_MARGIN,
            bottom: height - BOTTOM_HEIGHT
        };
        const mouse =
            withReadout &&
            this.mouse &&
            this.mouse.x >= layout.left &&
            this.mouse.x <= layout.right &&
            this.mouse.y >= layout.top &&
            this.mouse.y <= layout.bottom
                ? this.mouse
                : undefined;

        const result = state.result;
        let message = state.message;
        if (
            result &&
            state.settings.view == "harmonics" &&
            result.harmonics.length == 0
        ) {
            message = result.warning ?? "No harmonics";
        }
        if (
            !result ||
            !state.trace ||
            message ||
            layout.right - layout.left < 40 ||
            layout.bottom - layout.top < 30
        ) {
            ctx.fillStyle = colors.muted;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(message, width / 2, height / 2);
            return;
        }

        // the harmonic under the mouse in the table (the mouse isn't here)
        const tableHover = this.mouse ? undefined : state.hover;
        const draw =
            state.settings.view == "spectrum"
                ? this.drawSpectrum
                : this.drawHarmonics;
        const { readout, hover } = draw.call(
            this,
            ctx,
            layout,
            state,
            result,
            state.trace,
            colors,
            mouse,
            tableHover
        );
        if (withReadout && this.mouse) {
            // the harmonic under the mouse here, none outside the plot
            this.onHover(hover);
        }
        if (readout) {
            drawReadout(ctx, readout, width, height, state.dark);
        }
    }

    // the Y grid and labels, the frame, the title above the axis
    private drawFrame(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        colors: { text: string; muted: string; grid: string },
        ticks: number[],
        yOf: (value: number) => number,
        label: (value: number) => string,
        title: string,
        titleColor: string
    ) {
        const { left, right, top, bottom } = layout;
        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = 1;
        ctx.strokeRect(
            left + 0.5,
            top + 0.5,
            right - left - 1,
            bottom - top - 1
        );
        ctx.beginPath();
        for (const tick of ticks) {
            const y = Math.round(yOf(tick)) + 0.5;
            ctx.moveTo(left, y);
            ctx.lineTo(right, y);
        }
        ctx.stroke();

        ctx.fillStyle = colors.muted;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (const tick of ticks) {
            ctx.fillText(label(tick), left - 6, yOf(tick));
        }

        ctx.font = TITLE_FONT;
        ctx.fillStyle = titleColor;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(title, left, top - 8);
        ctx.font = FONT;
    }

    private drawSpectrum(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        state: SpectrumState,
        result: SpectrumResult,
        trace: ScopeTrace,
        colors: {
            text: string;
            muted: string;
            grid: string;
            background: string;
        },
        mouse: { x: number; y: number } | undefined,
        tableHover: number | undefined
    ): { readout: Readout | undefined; hover: number | undefined } {
        const { settings, unit } = state;
        const { left, right, top, bottom } = layout;
        const plotWidth = right - left;
        const plotHeight = bottom - top;
        const rms = result.rms;
        const binWidth = result.binWidth;
        const nyquist = result.sampleRate / 2;
        const fundamental = result.fundamental;

        // the frequencies shown
        const toHarmonics =
            settings.range == "harmonics" &&
            isFinite(fundamental) &&
            result.harmonics.length > 0;
        const fMax = toHarmonics
            ? Math.min(nyquist, (result.harmonics.length + 0.5) * fundamental)
            : nyquist;
        const log = settings.axis == "log";
        const fMin = log
            ? toHarmonics
                ? Math.max(binWidth, fundamental / 2)
                : binWidth
            : 0;
        const logSpan = Math.log(fMax / fMin);
        const fToX = log
            ? (f: number) => left + (Math.log(f / fMin) / logSpan) * plotWidth
            : (f: number) => left + ((f - fMin) / (fMax - fMin)) * plotWidth;
        const xToF = log
            ? (x: number) => fMin * Math.exp(((x - left) / plotWidth) * logSpan)
            : (x: number) => fMin + ((x - left) / plotWidth) * (fMax - fMin);

        const db = settings.scale == "db";
        const toValue = (value: number) => (db ? dB(value) : value);
        // not bin 0: the mean was taken away (the DC of the table)
        const binFrom = Math.max(1, Math.floor(fMin / binWidth));
        const binTo = Math.min(rms.length - 1, Math.ceil(fMax / binWidth));

        // the scale
        let highest = 0;
        for (let k = binFrom; k <= binTo; k++) {
            if (rms[k] > highest) {
                highest = rms[k];
            }
        }
        for (const harmonic of result.harmonics) {
            if (harmonic.frequency <= fMax && harmonic.rms > highest) {
                highest = harmonic.rms;
            }
        }
        const scaleKey = JSON.stringify([
            trace.key,
            settings.scale,
            "spectrum"
        ]);
        let yTop: number;
        let yBottom: number;
        if (db && !(highest > 0)) {
            // all 0
            yTop = 0;
            yBottom = -120;
        } else if (db) {
            const highestDb = dB(highest);
            // the noise floor: the median of some bins
            const step = Math.max(
                1,
                Math.floor((binTo - binFrom) / MEDIAN_BINS)
            );
            const levels: number[] = [];
            for (let k = binFrom; k <= binTo; k += step) {
                levels.push(dB(rms[k]));
            }
            levels.sort((a, b) => a - b);
            const median = levels[Math.floor(levels.length / 2)] ?? highestDb;
            const range = this.getDbRange(
                scaleKey,
                highestDb,
                Math.ceil((highestDb + 5) / 10) * 10,
                Math.floor((median - 10) / 10) * 10
            );
            yTop = range.top;
            yBottom = range.bottom;
        } else {
            yTop = this.getLinearTop(scaleKey, highest);
            yBottom = 0;
        }
        const yOf = (value: number) =>
            clamp(
                bottom - ((value - yBottom) / (yTop - yBottom)) * plotHeight,
                top,
                bottom
            );

        const yStep = getTickStep(yBottom, yTop, Math.max(2, plotHeight / 36));
        this.drawFrame(
            ctx,
            layout,
            colors,
            getTicksWithStep(yBottom, yTop, yStep),
            yOf,
            value => withSign(formatNumber(value, 4), value, false),
            (db
                ? `${trace.name} · dB${unit ? " of 1 " + unit : ""} RMS`
                : `${trace.name} · ${unit ? unit + " " : ""}RMS`) +
                getAverageTitle(settings, true),
            trace.color
        );
        this.drawFrequencyAxis(ctx, layout, colors, fMin, fMax, log, fToX);

        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, plotWidth, plotHeight);
        ctx.clip();

        // the strongest bin of each device pixel column
        const ratio = window.devicePixelRatio || 1;
        const xs: number[] = [];
        const ys: number[] = [];
        let column = NaN;
        let columnValue = 0;
        let columnX = 0;
        let columnBins = 0;
        const flush = () => {
            if (columnBins > 0) {
                xs.push(columnBins == 1 ? columnX : (column + 0.5) / ratio);
                ys.push(yOf(toValue(columnValue)));
            }
        };
        for (let k = binFrom; k <= binTo; k++) {
            const x = fToX(k * binWidth);
            const c = Math.floor(x * ratio);
            if (c != column) {
                flush();
                column = c;
                columnValue = rms[k];
                columnX = x;
                columnBins = 1;
            } else {
                columnBins++;
                if (rms[k] > columnValue) {
                    columnValue = rms[k];
                }
            }
        }
        flush();

        if (xs.length > 1) {
            ctx.beginPath();
            ctx.moveTo(xs[0], ys[0]);
            for (let i = 1; i < xs.length; i++) {
                ctx.lineTo(xs[i], ys[i]);
            }
            ctx.strokeStyle = trace.color;
            ctx.lineWidth = LINE_WIDTH;
            ctx.lineJoin = "round";
            ctx.stroke();
            ctx.lineTo(xs[xs.length - 1], bottom);
            ctx.lineTo(xs[0], bottom);
            ctx.closePath();
            ctx.globalAlpha = FILL_ALPHA;
            ctx.fillStyle = trace.color;
            ctx.fill();
            ctx.globalAlpha = 1;
        }

        // the harmonics: a ring at the value measured, the number above
        const markers: { harmonic: Harmonic; x: number; y: number }[] = [];
        for (const harmonic of result.harmonics) {
            if (
                isFinite(harmonic.rms) &&
                harmonic.frequency >= fMin &&
                harmonic.frequency <= fMax
            ) {
                markers.push({
                    harmonic,
                    x: fToX(harmonic.frequency),
                    y: yOf(toValue(harmonic.rms))
                });
            }
        }

        // the mouse: snaps to a ring near it, else the strongest bin near it
        let readout: Readout | undefined;
        let hover: number | undefined;
        if (mouse) {
            let nearest: (typeof markers)[number] | undefined;
            for (const marker of markers) {
                const distance = Math.abs(marker.x - mouse.x);
                if (
                    distance <= SNAP_DISTANCE &&
                    (!nearest || distance < Math.abs(nearest.x - mouse.x))
                ) {
                    nearest = marker;
                }
            }
            let x: number;
            let y: number;
            const lines: string[] = [];
            const valueLine = (value: number) =>
                db
                    ? `${formatDb(dB(value))} · ${formatValue(value, unit)}`
                    : `${formatValue(value, unit)} · ${formatDb(dB(value))}`;
            if (nearest) {
                hover = nearest.harmonic.number;
                x = nearest.x;
                y = nearest.y;
                lines.push(
                    `H${nearest.harmonic.number} · ${formatFrequency(
                        nearest.harmonic.frequency
                    )}`,
                    valueLine(nearest.harmonic.rms),
                    `${formatPercent(nearest.harmonic.percent)} of H1`
                );
            } else {
                const from = Math.max(
                    binFrom,
                    Math.floor(xToF(mouse.x - HOVER_DISTANCE) / binWidth)
                );
                const to = Math.min(
                    binTo,
                    Math.ceil(xToF(mouse.x + HOVER_DISTANCE) / binWidth)
                );
                let bin = clamp(
                    Math.round(xToF(mouse.x) / binWidth),
                    binFrom,
                    binTo
                );
                for (let k = from; k <= to; k++) {
                    if (rms[k] > rms[bin]) {
                        bin = k;
                    }
                }
                x = fToX(bin * binWidth);
                y = yOf(toValue(rms[bin]));
                lines.push(
                    formatFrequency(bin * binWidth),
                    valueLine(rms[bin])
                );
            }
            ctx.strokeStyle = colors.muted;
            ctx.setLineDash([3, 3]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.round(x) + 0.5, top);
            ctx.lineTo(Math.round(x) + 0.5, bottom);
            ctx.stroke();
            ctx.setLineDash([]);
            if (!nearest) {
                ctx.fillStyle = trace.color;
                ctx.beginPath();
                ctx.arc(x, y, MARKER_RADIUS, 0, 2 * Math.PI);
                ctx.fill();
            }
            readout = { x, y, lines };
        } else {
            hover = tableHover;
        }

        ctx.font = SMALL_FONT;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        let lastLabelX = -Infinity;
        for (const marker of markers) {
            const hovered = marker.harmonic.number == hover;
            // a small harmonic (in the noise) faint, without its number
            const small =
                !hovered && !(marker.harmonic.percent >= MARKER_LABEL_PERCENT);
            ctx.globalAlpha = small ? MARKER_SMALL_ALPHA : 1;
            ctx.beginPath();
            ctx.arc(
                marker.x,
                marker.y,
                hovered ? MARKER_RADIUS + 1 : MARKER_RADIUS,
                0,
                2 * Math.PI
            );
            ctx.fillStyle = hovered ? trace.color : colors.background;
            ctx.fill();
            ctx.strokeStyle = trace.color;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
            if (
                hovered ||
                (!small && marker.x - lastLabelX >= MARKER_LABEL_SPACING)
            ) {
                ctx.fillStyle = hovered ? colors.text : colors.muted;
                ctx.fillText(
                    String(marker.harmonic.number),
                    marker.x,
                    Math.max(top + 9, marker.y - MARKER_RADIUS - 4)
                );
                if (!hovered) {
                    lastLabelX = marker.x;
                }
            }
        }
        ctx.font = FONT;
        ctx.restore();

        return { readout, hover };
    }

    // the frequency labels under the plot and the grid lines: 1, 2, 5 steps
    // (linear) or the decades and (with room) 2 and 5 of them (log)
    private drawFrequencyAxis(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        colors: { text: string; muted: string; grid: string },
        fMin: number,
        fMax: number,
        log: boolean,
        fToX: (f: number) => number
    ) {
        const { left, right, top, bottom } = layout;
        const unit = getFrequencyUnit(fMax);
        const lines: { f: number; label: boolean }[] = [];
        if (log) {
            const decadeWidth =
                ((right - left) * Math.LN10) / Math.log(fMax / fMin);
            const labelled =
                decadeWidth >= 300
                    ? [1, 2, 3, 4, 5, 6, 7, 8, 9]
                    : decadeWidth >= 110
                      ? [1, 2, 5]
                      : [1];
            for (
                let decade = Math.floor(Math.log10(fMin));
                decade <= Math.ceil(Math.log10(fMax));
                decade++
            ) {
                for (let m = 1; m <= 9; m++) {
                    const f = m * Math.pow(10, decade);
                    if (f >= fMin * (1 - 1e-9) && f <= fMax * (1 + 1e-9)) {
                        lines.push({ f, label: labelled.includes(m) });
                    }
                }
            }
        } else {
            const step = getTickStep(
                fMin,
                fMax,
                Math.max(2, (right - left) / 90)
            );
            for (const f of getTicksWithStep(fMin, fMax, step)) {
                lines.push({ f, label: true });
            }
        }

        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const line of lines) {
            const x = Math.round(fToX(line.f)) + 0.5;
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
        }
        ctx.stroke();

        ctx.fillStyle = colors.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        let lastRight = -Infinity;
        for (const line of lines) {
            if (!line.label) {
                continue;
            }
            // log: decades apart, each label with its unit ("10 Hz", "1 kHz")
            const labelUnit = log ? getFrequencyUnit(line.f * 2) : unit;
            const text =
                formatNumber(line.f / labelUnit.scale, 4) +
                (log ? " " + labelUnit.name : "");
            const x = fToX(line.f);
            const half = ctx.measureText(text).width / 2;
            if (x - half > lastRight + 4) {
                ctx.fillText(text, x, bottom + 5);
                lastRight = x + half;
            }
        }
        ctx.fillText(
            log ? "Frequency" : `Frequency · ${unit.name}`,
            (left + right) / 2,
            bottom + 19
        );
    }

    private drawHarmonics(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        state: SpectrumState,
        result: SpectrumResult,
        trace: ScopeTrace,
        colors: {
            text: string;
            muted: string;
            grid: string;
            background: string;
        },
        mouse: { x: number; y: number } | undefined,
        tableHover: number | undefined
    ): { readout: Readout | undefined; hover: number | undefined } {
        const { settings, unit } = state;
        const { left, right, top, bottom } = layout;
        const plotWidth = right - left;
        const plotHeight = bottom - top;
        const harmonics = result.harmonics;
        const count = harmonics.length;
        const band = plotWidth / count;
        const barWidth = clamp(band * BAR_PART, 1, BAR_MAX_WIDTH);
        const db = settings.scale == "db";
        const valueOf = (harmonic: Harmonic) =>
            db ? dB(harmonic.percent / 100) : harmonic.percent;

        // the scale: 0 dB at the top, or up to the highest harmonic after
        // the fundamental (it goes over the top)
        const scaleKey = JSON.stringify([trace.key, settings.scale, "bars"]);
        let yTop: number;
        let yBottom: number;
        const others = harmonics
            .slice(1)
            .filter(harmonic => harmonic.rms > 0)
            .map(valueOf);
        if (db) {
            const lowest = others.length > 0 ? Math.min(...others) : -40;
            const range = this.getDbRange(
                scaleKey,
                0,
                0,
                Math.floor((lowest - 10) / 10) * 10
            );
            yTop = range.top;
            yBottom = range.bottom;
        } else {
            const highest = others.length > 0 ? Math.max(...others) : 0;
            yTop =
                count == 1
                    ? 100
                    : this.getLinearTop(scaleKey, Math.max(highest, 0.1));
            yBottom = 0;
        }
        const yOf = (value: number) =>
            clamp(
                bottom - ((value - yBottom) / (yTop - yBottom)) * plotHeight,
                top,
                bottom
            );

        const yStep = getTickStep(yBottom, yTop, Math.max(2, plotHeight / 36));
        this.drawFrame(
            ctx,
            layout,
            colors,
            getTicksWithStep(yBottom, yTop, yStep),
            yOf,
            value => withSign(formatNumber(value, 4), value, false),
            `${trace.name} · ${db ? "dB of the fundamental (dBc)" : "% of the fundamental"}` +
                getAverageTitle(settings, false),
            trace.color
        );

        let hover: number | undefined;
        if (mouse) {
            const index = Math.floor((mouse.x - left) / band);
            hover = index >= 0 && index < count ? index + 1 : undefined;
        } else {
            hover = tableHover;
        }

        // the numbers under the bars: every 1, 2, 5, 10, ... with room
        let labelStep = 1;
        for (const step of [1, 2, 5, 10, 20, 50]) {
            labelStep = step;
            if (step * band >= BAR_LABEL_SPACING) {
                break;
            }
        }
        ctx.fillStyle = colors.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        harmonics.forEach((harmonic, i) => {
            if (i == 0 || harmonic.number % labelStep == 0) {
                ctx.fillText(
                    String(harmonic.number),
                    left + (i + 0.5) * band,
                    bottom + 5
                );
            }
        });
        ctx.fillText("Harmonic", (left + right) / 2, bottom + 19);

        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, plotWidth, plotHeight);
        ctx.clip();
        harmonics.forEach((harmonic, i) => {
            const x = left + (i + 0.5) * band;
            if (!isFinite(harmonic.rms)) {
                // not in the samples
                ctx.strokeStyle = colors.muted;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x - 3, bottom - 9);
                ctx.lineTo(x + 3, bottom - 3);
                ctx.moveTo(x + 3, bottom - 9);
                ctx.lineTo(x - 3, bottom - 3);
                ctx.stroke();
                return;
            }
            const value = valueOf(harmonic);
            const y = yOf(value);
            const hovered = harmonic.number == hover;
            ctx.globalAlpha = hovered || hover == undefined ? 1 : 0.75;
            ctx.fillStyle = trace.color;
            ctx.fillRect(x - barWidth / 2, y, barWidth, bottom - y);
            ctx.globalAlpha = 1;
            if (value > yTop) {
                // over the top (the fundamental in %): a break in the bar
                ctx.strokeStyle = colors.background;
                ctx.lineWidth = 2;
                ctx.beginPath();
                for (const offset of [8, 13]) {
                    ctx.moveTo(x - barWidth / 2 - 1, top + offset + 3);
                    ctx.lineTo(x + barWidth / 2 + 1, top + offset - 3);
                }
                ctx.stroke();
                // its value
                ctx.fillStyle = colors.muted;
                ctx.font = SMALL_FONT;
                ctx.textAlign = "left";
                ctx.textBaseline = "top";
                ctx.fillText(
                    formatPercent(harmonic.percent),
                    x + barWidth / 2 + 4,
                    top + 4
                );
                ctx.font = FONT;
            }
        });
        ctx.restore();

        let readout: Readout | undefined;
        const harmonic = mouse && hover ? harmonics[hover - 1] : undefined;
        if (mouse && harmonic) {
            const lines = [
                `H${harmonic.number} · ${formatFrequency(harmonic.frequency)}`
            ];
            if (isFinite(harmonic.rms)) {
                lines.push(
                    `${formatValue(harmonic.rms, unit)} RMS`,
                    `${formatPercent(harmonic.percent)} · ${formatDb(
                        dB(harmonic.percent / 100),
                        "dBc"
                    )}`,
                    `Phase ${formatPhase(harmonic.phase)}`
                );
                if (harmonic.smoothedMax != undefined) {
                    lines.push(
                        `Max ${formatValue(harmonic.smoothedMax, unit)} (smoothed)`
                    );
                }
            } else {
                lines.push("Above half the sample rate");
            }
            readout = {
                x: left + (hover! - 0.5) * band,
                y: isFinite(harmonic.rms) ? yOf(valueOf(harmonic)) : bottom - 6,
                lines
            };
        }
        return { readout, hover };
    }

    // The dB scale: keeps the one drawn last while the highest value is 3 to
    // 25 dB under its top (room for the numbers of the harmonics) and the
    // new bottom within 10 dB of its bottom (the values move a bit with each
    // analysis).
    private getDbRange(
        key: string,
        highest: number,
        top: number,
        bottom: number
    ) {
        bottom = clamp(bottom, top - DB_MAX_RANGE, top - DB_MIN_RANGE);
        const last = this.dbRange;
        if (last && last.key == key) {
            if (highest <= last.top - 3 && highest >= last.top - 25) {
                top = last.top;
            }
            if (Math.abs(bottom - last.bottom) <= 10) {
                bottom = last.bottom;
            }
            bottom = clamp(bottom, top - DB_MAX_RANGE, top - DB_MIN_RANGE);
        }
        this.dbRange = { key, top, bottom };
        return { top, bottom };
    }

    // the linear scale: from 0 to above the highest value, kept while the
    // highest value is from half of it to 95 % of it
    private getLinearTop(key: string, highest: number) {
        const last = this.linearTop;
        if (
            last &&
            last.key == key &&
            highest <= last.top * 0.95 &&
            highest >= last.top * 0.5
        ) {
            return last.top;
        }
        const top = highest > 0 ? getNiceTop(highest * 1.1, 5) : 1;
        this.linearTop = { key, top };
        return top;
    }
}

// the readout box right of the point (left of it at the right edge)
function drawReadout(
    ctx: CanvasRenderingContext2D,
    readout: Readout,
    width: number,
    height: number,
    dark: boolean
) {
    const padding = 8;
    const lineHeight = 16;
    // the first line in the title font
    let textWidth = 0;
    readout.lines.forEach((line, i) => {
        ctx.font = i == 0 ? TITLE_FONT : FONT;
        textWidth = Math.max(textWidth, ctx.measureText(line).width);
    });
    const boxWidth = Math.ceil(textWidth) + 2 * padding;
    const boxHeight = readout.lines.length * lineHeight + 2 * padding - 4;
    let x = readout.x + 12;
    if (x + boxWidth > width - 4) {
        x = readout.x - 12 - boxWidth;
    }
    x = Math.max(4, x);
    const y = clamp(readout.y - boxHeight / 2, 4, height - boxHeight - 4);

    ctx.fillStyle = dark ? READOUT_BACKGROUND_DARK : READOUT_BACKGROUND_LIGHT;
    ctx.beginPath();
    ctx.roundRect(x, y, boxWidth, boxHeight, 6);
    ctx.fill();
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    readout.lines.forEach((line, i) => {
        ctx.font = i == 0 ? TITLE_FONT : FONT;
        ctx.fillStyle = i == 0 ? READOUT_TEXT : READOUT_MUTED_TEXT;
        ctx.fillText(line, x + padding, y + padding + i * lineHeight);
    });
    ctx.font = FONT;
}
