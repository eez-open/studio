// The spectrum card under the measure bar: the spectrum of a channel (or its
// harmonics as bars) in a plot, the harmonics in a table next to it, the
// options in its toolbar (see spectrum.ts). Analysed in a Web Worker (see
// SpectrumAnalyzer) again a few times a second while the scope runs. The
// card is resized by a drag of the gap above it.

import { clipboard, nativeImage } from "electron";

import * as notification from "eez-studio-ui/notification";

import {
    RowType,
    ScaleType,
    Unit
} from "instrument/window/waveform/dlog-file";
import type { DlogParameters } from "instrument/window/waveform/ui/dlog-writer";
import { getTraceColumn } from "instrument/window/waveform/ui/dlog-view";
import {
    type AxisLimits,
    type AxisRange,
    fitRange,
    isSameAxisRange,
    moveRange,
    zoomRange
} from "instrument/window/waveform/ui/axis-range";
import {
    ScopeModel,
    ScopeBuffer,
    ScopeTraceModel as ScopeTrace,
    ScopeSpectrumSettings,
    ScopeSpectrumView,
    SpectrumView,
    SpectrumScale,
    SpectrumAxis,
    SpectrumRange,
    SpectrumThdOf,
    SPECTRUM_HARMONIC_COUNTS,
    DEFAULT_SPECTRUM_SETTINGS,
    getMeasuredWindow,
    getXAxis,
    isLiveScopeModel
} from "instrument/window/waveform/ui/scope-model";
import type { LongestSamples } from "instrument/window/waveform/ui/sample-buffer";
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
} from "instrument/window/waveform/ui/spectrum";
import { SpectrumAnalyzer } from "instrument/window/waveform/ui/spectrum-analyzer";
import {
    SpectrumAverager,
    SpectrumAverage,
    SPECTRUM_AVERAGES,
    getSpectrumAverage
} from "instrument/window/waveform/ui/spectrum-average";
import {
    LimitClass,
    LimitCheck,
    LimitStatus,
    LIMIT_CLASSES,
    checkLimits
} from "instrument/window/waveform/ui/spectrum-limits";
import { getUnitName, formatNumber } from "instrument/window/waveform/ui/format";
import {
    formatDigits,
    formatFrequency
} from "instrument/window/waveform/ui/scope-measurements";
import type { ScopeCanvas } from "instrument/window/waveform/ui/ScopeView";
import {
    h,
    setText,
    setClass,
    setVisible,
    setTextsKeepWidth,
    svgIcon,
    ICONS
} from "instrument/window/waveform/ui/dom";
import {
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    createChipSelect
} from "instrument/window/waveform/ui/toolbar";
import { createSegmented } from "instrument/window/waveform/ui/scope-panels";
import { PopupMenu } from "instrument/window/waveform/ui/popup-menu";
import {
    BUTTON_ZOOM,
    getLogarithmicTicks,
    getTickStep,
    getTicksWithStep,
    formatRate,
    withSign,
    clamp
} from "instrument/window/waveform/ui/scope-common";
import { showSpectrumHelp } from "instrument/window/waveform/ui/spectrum-help";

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

// The closest zooms: bins, decades of a logarithmic axis, harmonics.
const MIN_SHOWN_BINS = 8;
const MIN_SHOWN_DECADES = 0.1;
const MIN_SHOWN_HARMONICS = 5;
// of 100 px of the mouse wheel
const WHEEL_ZOOM = 1.25;
// a shorter move of the mouse is a click (px)
const DRAG_THRESHOLD = 4;
// between the frequencies under the plot (px)
const FREQUENCY_LABEL_SIZE = 52;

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

// the IEC 61000-3-2 limits: their ticks in the spectrum and the lines in the
// bars (% of the limit) on the light and the dark theme, a harmonic above
// its limit allowed by the POHC; the bars of % of the limit up to at least
// this (%), the line of the highest smoothed value (%)
const LIMIT_COLOR_LIGHT = "#e03131";
const LIMIT_COLOR_DARK = "#ff6b6b";
const ALLOWED_COLOR = "#f08c00";
// the bars of % of the limit within it (not in the color of the trace: a
// red trace would look as above the limit)
const PASS_COLOR = "#2f9e44";
const LIMIT_PERCENT_TOP = 160;
const LIMIT_MAX_PERCENT = 150;
const LIMIT_TICK_WIDTH = 10;

// the unit of a trace in A or V: its scale (undefined: another unit)
const CURRENT_SCALES: { [unit: string]: number } = {
    A: 1,
    mA: 1e-3,
    uA: 1e-6,
    µA: 1e-6
};
const VOLTAGE_SCALES: { [unit: string]: number } = {
    V: 1,
    mV: 1e-3,
    kV: 1e3
};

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
    view: ScopeSpectrumView;
    result: SpectrumResult | undefined;
    // without a result: why
    message: string;
    // the harmonic under the mouse (in the plot or in the table)
    hover: number | undefined;
    dark: boolean;
    // the IEC 61000-3-2 check (undefined: off or no result); A per unit of
    // the trace (undefined: not a current)
    limits: LimitCheck | undefined;
    currentScale: number | undefined;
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
    private limitClassChip;
    private powerSourceChip;
    private powerChip: HTMLSpanElement;
    private powerInput: HTMLInputElement;
    private powerFactorChip: HTMLSpanElement;
    private powerFactorInput: HTMLInputElement;
    private resetZoomButton: HTMLButtonElement;
    private saveButton: HTMLButtonElement;
    private copyButton: HTMLButtonElement;
    // the check of the result shown with the settings of its key
    private limitCheck: { key: string; check: LimitCheck | undefined } = {
        key: "",
        check: undefined
    };
    private resultNumber = 0;

    // the newest analysis and what is shown: it averaged (the Average
    // option)
    private rawResult: SpectrumResult | undefined;
    // the samples of it
    private analysed:
        | {
              trace: ScopeTrace;
              buffer: ScopeBuffer;
              firstTime: number;
              period: number;
              count: number;
          }
        | undefined;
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
        private model: ScopeModel,
        private scopeCanvas: ScopeCanvas,
        // the plot of the scope: shares the height with the spectrum
        private scopeMain: HTMLElement,
        // saves a DLOG file, the start time is the one of the samples then;
        // undefined: there is no place for it
        private saveDlog?: (parameters: DlogParameters) => void
    ) {
        const set = (changes: Partial<ScopeSpectrumSettings>) =>
            model.setScopeSpectrum(changes);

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
            range => {
                model.setScopeSpectrumView({ zoom: undefined });
                set({ range });
            }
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
                className: "EezStudio_Scope_Chip EezStudio_Scope_InputChip",
                onclick: () => this.fundamentalInput.focus()
            },
            h("span", { className: "prefix" }, "H1"),
            this.fundamentalInput,
            h("span", null, "Hz")
        );

        // the IEC 61000-3-2 limits
        this.limitClassChip = createChipSelect<LimitClass>(
            "61000-3-2",
            "The check of the harmonic currents against the IEC 61000-3-2 limits (equipment up to 16 A per phase) of the class. " +
                LIMIT_CLASSES.filter(limitClass => limitClass.value != "off")
                    .map(
                        limitClass =>
                            `${limitClass.label}: ${limitClass.title}.`
                    )
                    .join(" "),
            limitClass => set({ limitClass })
        );
        this.limitClassChip.setOptions(
            LIMIT_CLASSES.map(limitClass => ({
                value: limitClass.value,
                label: limitClass.label
            }))
        );
        this.powerSourceChip = createChipSelect<string>(
            "Power",
            "The active power and the power factor (classes C and D need them): from the voltage of a channel and the current analysed, over the same samples, or typed in (e.g. read from a power meter)",
            limitVoltage => set({ limitVoltage })
        );
        const numberChip = (
            prefix: string,
            unit: string,
            title: string,
            get: () => number,
            setValue: (value: number) => boolean
        ) => {
            const input = h("input", {
                placeholder: "—",
                spellcheck: false,
                title
            });
            input.addEventListener("change", () => {
                const text = input.value.trim();
                const value = text ? parseFloat(text) : 0;
                if (!(text == "" || (isFinite(value) && setValue(value)))) {
                    const old = get();
                    input.value = old > 0 ? formatNumber(old, 6) : "";
                }
            });
            input.addEventListener("keydown", event => {
                if (event.key == "Enter") {
                    input.blur();
                }
            });
            const chip = h(
                "span",
                {
                    className:
                        "EezStudio_Scope_Chip EezStudio_Scope_InputChip",
                    onclick: () => input.focus()
                },
                h("span", { className: "prefix" }, prefix),
                input,
                unit ? h("span", null, unit) : null
            );
            return { chip, input };
        };
        const power = numberChip(
            "P",
            "W",
            "The active power (W) of the equipment",
            () => this.settings.limitPower,
            value => {
                if (value >= 0) {
                    set({ limitPower: value });
                    return true;
                }
                return false;
            }
        );
        this.powerChip = power.chip;
        this.powerInput = power.input;
        const powerFactor = numberChip(
            "λ",
            "",
            "The power factor of the equipment (0 to 1): the active power / (the RMS voltage × the RMS current)",
            () => this.settings.limitPowerFactor,
            value => {
                if (value >= 0 && value <= 1) {
                    set({ limitPowerFactor: value });
                    return true;
                }
                return false;
            }
        );
        this.powerFactorChip = powerFactor.chip;
        this.powerFactorInput = powerFactor.input;

        this.resetZoomButton = ghostButton(
            ICONS.zoomReset,
            "Reset the zoom of the spectrum (double click on it)",
            () => this.plot.resetZoom()
        );
        this.saveButton = ghostButton(
            ICONS.download,
            "Save the samples or the spectrum to the history of the instrument (a DLOG chart)",
            () =>
                PopupMenu.show(
                    this.saveButton,
                    () => [
                        {
                            label: "Save the samples as DLOG",
                            description: "The ones that were analysed",
                            disabled: !this.rawResult,
                            onClick: () => this.saveSamples()
                        },
                        {
                            label: "Save the spectrum as DLOG",
                            description: "The RMS of each frequency",
                            disabled: !this.result,
                            onClick: () => this.saveSpectrum()
                        }
                    ],
                    "right"
                )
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
            hover => this.setHover(hover),
            changes => model.setScopeSpectrumView(changes)
        );
        this.panel = new HarmonicsPanel(
            hover => this.setHover(hover),
            harmonic => this.plot.selectHarmonic(harmonic)
        );

        this.handle = h("div", {
            className: "EezStudio_Scope_SpectrumHandle",
            title: "Drag: the height of the spectrum (double click: the default)",
            onpointerdown: (event: PointerEvent) => this.onHandleDown(event),
            ondblclick: () => {
                model.setScopeSpectrumHeight(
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
                    "EezStudio_Scope_Card EezStudio_Scope_SpectrumCard"
            },
            this.handle,
            h(
                "div",
                { className: "EezStudio_Scope_ToolbarSections" },
                section(
                    groupLabel("Spectrum"),
                    h(
                        "button",
                        {
                            type: "button",
                            className:
                                "EezStudio_Scope_GhostButton EezStudio_Scope_HelpButton",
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
                    this.rangeChip.element,
                    ghostButton(
                        ICONS.zoomIn,
                        "Zoom in the spectrum (mouse wheel, drag a box)",
                        () => this.plot.zoom(1 / BUTTON_ZOOM)
                    ),
                    ghostButton(
                        ICONS.zoomOut,
                        "Zoom out the spectrum (mouse wheel)",
                        () => this.plot.zoom(BUTTON_ZOOM)
                    ),
                    this.resetZoomButton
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
                section(
                    groupLabel("Limits"),
                    this.limitClassChip.element,
                    this.powerSourceChip.element,
                    this.powerChip,
                    this.powerFactorChip
                ),
                // at the right end
                toolbarStatusSection(
                    saveDlog ? this.saveButton : null,
                    this.copyButton,
                    ghostButton(ICONS.close, "Close the spectrum", () =>
                        set({ shown: false })
                    )
                )
            ),
            h(
                "div",
                { className: "EezStudio_Scope_SpectrumBody" },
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

    // stored samples have one analysis, there is nothing to average
    private get settings(): ScopeSpectrumSettings {
        const settings = this.model.settings.scopeSpectrum;
        return this.model.isLive ? settings : { ...settings, average: "off" };
    }

    private getState(): SpectrumState {
        const trace = this.model.scopeSpectrumSource;
        const unit = trace ? getUnitName(trace.unit) : "";
        return {
            trace,
            unit,
            settings: this.settings,
            view: this.model.settings.scopeSpectrumView,
            result: this.result,
            message: this.message,
            hover: this.hover,
            dark: this.model.darkTheme,
            limits: this.getLimitCheck(),
            currentScale: CURRENT_SCALES[unit]
        };
    }

    // the voltage trace of the power of the limits: of the settings (not the
    // trace analysed, an analog one in V), undefined if typed or none
    private get voltageTrace(): ScopeTrace | undefined {
        const settings = this.settings;
        if (settings.limitClass == "off" || !settings.limitVoltage) {
            return undefined;
        }
        return this.model.traces.find(
            trace =>
                trace.key == settings.limitVoltage &&
                trace != this.model.scopeSpectrumSource &&
                !trace.bits &&
                trace.fieldIndex >= 0
        );
    }

    // The active power (W) and the power factor of the limits: from the
    // voltage trace (the power of the result in the units of the traces) or
    // typed in; NaN if not known. How (for the text shown).
    private getPower() {
        const settings = this.settings;
        const voltageTrace = this.voltageTrace;
        if (voltageTrace) {
            const power = this.result?.power;
            const currentScale =
                CURRENT_SCALES[
                    getUnitName(
                        this.model.scopeSpectrumSource?.unit ?? 255
                    )
                ];
            const voltageScale = VOLTAGE_SCALES[getUnitName(voltageTrace.unit)];
            return {
                power:
                    power && currentScale && voltageScale
                        ? power.active * currentScale * voltageScale
                        : NaN,
                powerFactor: power?.powerFactor ?? NaN,
                from: voltageScale
                    ? `from ${voltageTrace.name}`
                    : `${voltageTrace.name} is not a voltage (V)`
            };
        }
        return {
            power: settings.limitPower > 0 ? settings.limitPower : NaN,
            powerFactor:
                settings.limitPowerFactor > 0 ? settings.limitPowerFactor : NaN,
            from: "typed"
        };
    }

    // the IEC 61000-3-2 check of the result shown (made again when it or the
    // settings change), undefined if off or without a result
    private getLimitCheck(): LimitCheck | undefined {
        const settings = this.settings;
        const result = this.result;
        if (settings.limitClass == "off" || !result) {
            return undefined;
        }
        const unit = getUnitName(
            this.model.scopeSpectrumSource?.unit ?? 255
        );
        const currentScale = CURRENT_SCALES[unit];
        const { power, powerFactor } = this.getPower();
        const key = JSON.stringify([
            this.resultNumber,
            settings.limitClass,
            settings.iecValue,
            currentScale,
            power,
            powerFactor
        ]);
        if (key != this.limitCheck.key) {
            let check: LimitCheck;
            if (currentScale == undefined) {
                check = {
                    limitClass: settings.limitClass,
                    verdict: "none",
                    basis: "",
                    reason: `The limits are of currents: the channel analysed is not in A${
                        unit ? ` (it is in ${unit})` : ""
                    }`,
                    harmonics: [],
                    worst: undefined,
                    pohc: undefined,
                    threshold: NaN,
                    notes: []
                };
            } else {
                check = checkLimits(result, {
                    limitClass: settings.limitClass,
                    currentScale,
                    power,
                    powerFactor,
                    asStandard:
                        result.method == "iec" &&
                        settings.iecValue == "group" &&
                        result.smoothed
                });
            }
            this.limitCheck = { key, check };
        }
        return this.limitCheck.check;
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
        const model = this.model;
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

        const traces = model.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
        this.sourceChip.setOptions(
            traces.map(trace => ({ value: trace.key, label: trace.name }))
        );
        const source = model.scopeSpectrumSource;
        this.sourceChip.setValue(source?.key);
        this.sourceChip.swatch.style.backgroundColor = source?.color ?? "";
        this.sourceChip.select.disabled = traces.length == 0;

        this.viewButtons.setValue(settings.view);
        this.windowChip.setValue(settings.window);
        this.averageChip.setValue(settings.average);
        setVisible(this.averageChip.element, model.isLive);
        setVisible(
            this.restartButton,
            model.isLive && settings.average != "off"
        );
        this.scaleChip.setValue(settings.scale);
        this.axisChip.setValue(settings.axis);
        this.rangeChip.setValue(settings.range);
        this.methodChip.setValue(settings.method);
        this.iecValueChip.setValue(settings.iecValue);
        setVisible(this.iecValueChip.element, settings.method == "iec");
        this.smoothingChip.setValue(settings.iecSmoothing ? "on" : "off");
        setVisible(this.smoothingChip.element, settings.method == "iec");
        this.thdChip.setValue(settings.thdOf);
        // a file can have any number
        this.countChip.setOptions(
            [...new Set([...SPECTRUM_HARMONIC_COUNTS, settings.harmonics])]
                .sort((a, b) => a - b)
                .map(count => ({ value: count, label: `H${count}` }))
        );
        this.countChip.setValue(settings.harmonics);
        this.updateFundamental(false);
        // only for the spectrum
        setVisible(this.axisChip.element, settings.view == "spectrum");
        setVisible(this.rangeChip.element, settings.view == "spectrum");
        const { zoom, harmonicsZoom } = model.settings.scopeSpectrumView;
        this.resetZoomButton.disabled = !(settings.view == "spectrum"
            ? zoom
            : harmonicsZoom);

        // the limits: the power from a voltage trace (not the one analysed)
        // or typed in
        const limitsOn = settings.limitClass != "off";
        this.limitClassChip.setValue(settings.limitClass);
        this.powerSourceChip.setOptions([
            ...traces
                .filter(trace => trace != source)
                .map(trace => ({ value: trace.key, label: trace.name })),
            { value: "", label: "Typed" }
        ]);
        const voltageTrace = this.voltageTrace;
        this.powerSourceChip.setValue(voltageTrace?.key ?? "");
        this.powerSourceChip.swatch.style.backgroundColor =
            voltageTrace?.color ?? "";
        setVisible(this.powerSourceChip.element, limitsOn);
        setVisible(this.powerChip, limitsOn && !voltageTrace);
        setVisible(this.powerFactorChip, limitsOn && !voltageTrace);
        for (const [input, value] of [
            [this.powerInput, settings.limitPower],
            [this.powerFactorInput, settings.limitPowerFactor]
        ] as const) {
            if (document.activeElement != input) {
                const text = value > 0 ? formatNumber(value, 6) : "";
                if (input.value != text) {
                    input.value = text;
                }
                input.style.width = `${Math.max(3, text.length) + 0.5}ch`;
            }
        }

        const optionsKey = JSON.stringify([
            source?.key,
            settings.window,
            settings.method,
            settings.iecValue,
            settings.iecSmoothing,
            settings.harmonics,
            settings.fundamental,
            // the voltage for the power
            voltageTrace?.key
        ]);
        // the average starts again with another option, with another Average
        // (with the newest analysis), at Run
        const running = isLiveScopeModel(model)
            ? model.scopeRunning
            : false;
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
        this.resultNumber++;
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

    // The analysis of the samples of the window shown, or of its part
    // between the X markers, in the worker: again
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
        const model = this.model;
        const settings = this.settings;
        const trace = model.scopeSpectrumSource;
        const capture = isLiveScopeModel(model)
            ? model.scopeShownCapture
            : undefined;
        const { start, end, isMarkers } = getMeasuredWindow(
            model,
            this.scopeCanvas.getTimeWindow(capture)
        );
        const place = isMarkers ? "between the X markers" : "in the time shown";
        const buffer = trace
            ? this.scopeCanvas.bufferOf(trace, capture)
            : undefined;
        // the voltage of the power (the limits)
        const voltageTrace = this.voltageTrace;
        const voltageBuffer = voltageTrace
            ? this.scopeCanvas.bufferOf(voltageTrace, capture)
            : undefined;
        const key = JSON.stringify([
            this.optionsKey,
            start,
            end,
            capture?.capturedAt,
            buffer?.getNewestTime(),
            buffer?.size,
            buffer?.revision,
            voltageBuffer?.getNewestTime(),
            voltageBuffer?.size,
            voltageBuffer?.revision
        ]);
        if (key == this.analysisKey) {
            return;
        }
        this.analysisKey = key;

        if (!trace || !buffer) {
            this.setResult(
                undefined,
                model.traces.length > 0
                    ? "No channel with values"
                    : "Add a channel",
                0
            );
            return;
        }
        if (!getXAxis(model).isTime) {
            this.setResult(
                undefined,
                "Only values over time have a spectrum",
                0
            );
            return;
        }
        const samples =
            buffer.period > 0
                ? this.getSamples(buffer, start, end, MAX_SPECTRUM_SAMPLES)
                : undefined;
        if (!samples) {
            this.setResult(
                undefined,
                buffer.isSummary?.(start, end)
                    ? `Not every sample ${place} is recorded or loaded: the spectrum needs them. Zoom in, or record the field with a rule with a sample period shorter than 0.1 s.`
                    : `No samples ${place}`,
                0
            );
            return;
        }

        // the voltage at the times of the samples (the nearest sample, NaN
        // where there is none)
        const voltage =
            voltageBuffer && voltageBuffer.size > 0
                ? voltageBuffer.getValuesAt(
                      samples.firstTime,
                      samples.period,
                      samples.values.length,
                      false
                  )
                : undefined;

        const optionsKey = this.optionsKey;
        const { firstTime, period } = samples;
        const count = samples.values.length;
        this.busy = true;
        this.analyzer
            .analyze(
                samples.values,
                samples.period,
                {
                    window: settings.window,
                    method: settings.method,
                    iecValue: settings.iecValue,
                    iecSmoothing: settings.iecSmoothing,
                    harmonics: settings.harmonics,
                    fundamental: settings.fundamental
                },
                voltage
            )
            .then(analysis => {
                this.busy = false;
                if (this.destroyed || analysis.cancelled) {
                    return;
                }
                if (optionsKey == this.optionsKey) {
                    const result = analysis.result;
                    if (result) {
                        result.samplesInWindow = samples.windowCount;
                        result.samplesInPart = samples.partCount;
                        // the newest ones are used
                        this.analysed = {
                            trace,
                            buffer,
                            firstTime:
                                firstTime +
                                (count - result.samplesUsed) * period,
                            period,
                            count: result.samplesUsed
                        };
                    }
                    this.setResult(
                        result,
                        result
                            ? ""
                            : analysis.error
                              ? `The analysis failed: ${analysis.error}`
                              : `Too few samples ${place}`,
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

    // Of a live trace the newest samples (the analysis takes the ones after the
    // last gap), so that a gap leaves the window as the scope runs on, else of
    // the longest part without a gap, as BB3+ does.
    private getSamples(
        buffer: ScopeBuffer,
        start: number,
        end: number,
        maxCount: number
    ): (Omit<LongestSamples, "partCount"> & { partCount?: number }) | undefined {
        return this.model.isLive
            ? buffer.getNewestSamples?.(start, end, maxCount)
            : buffer.getLongestSamples(start, end, maxCount);
    }

    private setResult(
        result: SpectrumResult | undefined,
        message: string,
        time: number
    ) {
        this.rawResult = result;
        this.result = this.getAveraged(result);
        this.resultNumber++;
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
                : "",
            this.getPowerText()
        );
    }

    // "P 145.2 W · λ 0.632 from U", "P — · λ — typed" (only with the
    // limits)
    private getPowerText() {
        if (this.settings.limitClass == "off") {
            return "";
        }
        const { power, powerFactor, from } = this.getPower();
        return `P ${formatValue(power, "W")} · λ ${
            isFinite(powerFactor) ? powerFactor.toFixed(3) : "—"
        } ${from}`;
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
            this.model.setScopeSpectrumHeight(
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
        // the IEC 61000-3-2 check: the verdict, the power, the POHC, a limit,
        // the % of it and the status per harmonic
        const limits = state.limits;
        const limitLines = limits
            ? [
                  `IEC 61000-3-2\t${limits.verdict.toUpperCase()}\t${
                      limits.basis
                  }${limits.reason ? `\t${limits.reason}` : ""}`,
                  `Power\t${this.getPowerText()}`,
                  ...(limits.pohc
                      ? [
                            `POHC (A)\t${number(
                                limits.pohc.measured
                            )}\tlimit ${number(limits.pohc.limit)}`
                        ]
                      : []),
                  ...limits.notes.map(note => `Note\t${note}`)
              ]
            : [];
        const limitColumns = (number_: number) => {
            if (!limits) {
                return [];
            }
            const item = limits.harmonics[number_];
            return item
                ? [
                      number(item.limit ?? NaN),
                      number(item.percent, 4),
                      LIMIT_STATUSES_SHORT[item.status]
                  ]
                : ["", "", ""];
        };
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
            ...limitLines,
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
                    : []),
                ...(limits ? ["Limit (A)", "% of limit", "Status"] : [])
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
                        : []),
                    ...limitColumns(harmonic.number)
                ].join("\t")
            )
        ];
        clipboard.writeText(lines.join("\n") + "\n");
        notification.success("Harmonics copied to the clipboard");
    }

    private saveSamples() {
        const { analysed } = this;
        if (!analysed) {
            return;
        }
        const { trace, buffer, firstTime, period, count } = analysed;
        // (of a running scope they can be too old)
        const samples = this.getSamples(
            buffer,
            firstTime - period / 2,
            firstTime + (count - 0.5) * period,
            count
        );
        if (!samples || samples.values.length < count) {
            notification.warn("The samples are not kept any more");
            return;
        }
        this.saveDlog!({
            comment: `Samples of ${trace.name}, ${formatRate(
                Math.max(1, Math.round(1 / period))
            )}`,
            startTime: this.getStartTime(firstTime, period),
            period,
            rowType: this.model.rowType ?? RowType.INTERVAL,
            numRows: count,
            columns: [this.getDlogColumn(trace, samples.values)]
        });
    }

    // a row for each bin, the first one is of 0 Hz
    private saveSpectrum() {
        const { analysed, result, settings } = this;
        if (!analysed || !result) {
            return;
        }
        const { trace, firstTime, period } = analysed;
        const { rms, binWidth } = result;
        const comment = [
            `Spectrum of ${trace.name}`,
            getSpectrumWindow(settings.window).label,
            this.getAverageText()
        ]
            .filter(text => text)
            .join(", ");
        this.saveDlog!({
            comment,
            startTime: this.getStartTime(firstTime, period),
            period: binWidth,
            rowType: RowType.POINT,
            numRows: rms.length,
            xUnit: Unit.UNIT_HERTZ,
            yScaleType:
                settings.scale == "db"
                    ? ScaleType.LOGARITHMIC
                    : ScaleType.LINEAR,
            columns: [this.getDlogColumn(trace, rms)]
        });
    }

    // of the first sample
    private getStartTime(firstTime: number, period: number) {
        const { rowType = RowType.INTERVAL } = this.model;
        return rowType == RowType.INTERVAL ? firstTime - period / 2 : firstTime;
    }

    private getDlogColumn(trace: ScopeTrace, values: Float32Array) {
        let min = Infinity;
        let max = -Infinity;
        for (const value of values) {
            if (value < min) {
                min = value;
            }
            if (value > max) {
                max = value;
            }
        }
        return {
            ...getTraceColumn(this.model, trace),
            values,
            unit: trace.unit == 255 ? Unit.UNIT_NONE : trace.unit,
            rangeMin: min,
            rangeMax: max > min ? max : min + 1
        };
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
    // the IEC 61000-3-2 limit and the % of it
    limit: HTMLElement;
    percent: HTMLElement;
}

// the status of a harmonic against its limit: the class of its row, its
// tooltip
const LIMIT_STATUSES: { [status in LimitStatus]: string } = {
    pass: "Within the limit",
    allowed:
        "Above the limit, allowed: H21 to H39 may be up to 150 % when their partial odd harmonic current (POHC) is within its limit",
    fail: "Above the limit (the mean), or its highest smoothed value above 150 % of it",
    ignored:
        "Disregarded: below 0.6 % of the input current or below 5 mA, whichever is greater",
    unmeasured:
        "Not measured: above half the sample rate or not up to it (Up to)",
    none: "No limit"
};

// the same in a few words (the readout in the plot, the copied text)
const LIMIT_STATUSES_SHORT: { [status in LimitStatus]: string } = {
    pass: "Within the limit",
    allowed: "Above the limit, allowed by the POHC",
    fail: "Above the limit",
    ignored: "Disregarded (below the threshold)",
    unmeasured: "Not measured",
    none: "No limit"
};

// The summary (the fundamental, THD, THD+N, DC, RMS) and a row per
// harmonic: its frequency, RMS, % or dB of the fundamental (a bar behind
// it), with the IEC smoothing the highest smoothed value, the phase; the
// notes. With the IEC 61000-3-2 limits: the verdict, the power, the POHC;
// the rows with the mean (or the RMS) and the highest smoothed value in A,
// the limit and the % of it (the frequency, the % or dB of the fundamental
// and the phase hidden).
class HarmonicsPanel {
    element: HTMLDivElement;
    private summaryValues: HTMLElement[];
    private summaryItems: HTMLElement[];
    private methodText = h("div", { className: "method" });
    private limitsBox = h("div", { className: "limitsBox" });
    private rmsHeader = h("th");
    private valueHeader = h("th", { className: "val" });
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

    constructor(
        private onHover: (hover: number | undefined) => void,
        private onSelect: (harmonic: number) => void
    ) {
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
            { className: "EezStudio_Scope_HarmonicsPanel" },
            h("div", { className: "summary" }, ...this.summaryItems),
            this.methodText,
            this.limitsBox,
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
                            h("th", { className: "freq" }, "Frequency"),
                            this.rmsHeader,
                            this.valueHeader,
                            h(
                                "th",
                                {
                                    className: "max",
                                    title: "The highest smoothed value in the time shown (IEC 61000-3-2: at most 150 % of the limit)"
                                },
                                "Max"
                            ),
                            h("th", { className: "phase" }, "Phase"),
                            h(
                                "th",
                                {
                                    className: "limit",
                                    title: "The IEC 61000-3-2 limit of the harmonic current"
                                },
                                "Limit"
                            ),
                            h(
                                "th",
                                {
                                    className: "pct",
                                    title: "The mean (or the RMS) in % of the limit (at most 100 %; the highest smoothed value at most 150 %)"
                                },
                                "%"
                            )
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

    // info: the samples, the resolution, the time of the analysis; power:
    // the power of the limits ("P 145.2 W · λ 0.63 from U")
    update(state: SpectrumState, info: string, power: string) {
        const { result, settings, unit, trace } = state;
        const harmonics = result?.harmonics ?? [];
        const db = settings.scale == "db";
        const color = trace?.color ?? "";
        const limits = state.limits;

        const rowsKey = JSON.stringify([harmonics.length, color]);
        if (rowsKey != this.rowsKey) {
            this.rowsKey = rowsKey;
            this.rows = harmonics.map(harmonic => {
                const cell = () => h("td");
                const row: HarmonicRow = {
                    row: h("tr", {
                        onpointerenter: () => this.onHover(harmonic.number),
                        onclick: () => this.onSelect(harmonic.number)
                    }),
                    frequency: h("td", { className: "freq" }),
                    rms: cell(),
                    value: h("td", { className: "bar val" }),
                    max: h("td", { className: "max" }),
                    phase: h("td", { className: "phase" }),
                    limit: h("td", { className: "limit" }),
                    percent: h("td", { className: "bar pct" })
                };
                row.value.style.setProperty("--bar-color", color);
                row.row.append(
                    h("td", null, String(harmonic.number)),
                    row.frequency,
                    row.rms,
                    row.value,
                    row.max,
                    row.phase,
                    row.limit,
                    row.percent
                );
                return row;
            });
            this.body.replaceChildren(...this.rows.map(row => row.row));
            this.hover = undefined;
        }
        this.rows.forEach(({ row }, i) =>
            setClass(row, "selected", i + 1 == state.view.selectedHarmonic)
        );
        setText(this.valueHeader, db ? "dBc" : "% of H1");
        // the Max column, the limit columns
        setClass(this.element, "smoothed", result?.smoothed ?? false);
        setClass(this.element, "limits", limits != undefined);
        setText(
            this.rmsHeader,
            limits ? (result?.smoothed ? "Mean A" : "RMS A") : "RMS"
        );
        this.rmsHeader.title = limits
            ? result?.smoothed
                ? "The mean of the smoothed values in the time shown (A)"
                : "The RMS (A)"
            : "";
        this.updateLimitsBox(limits, power);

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

            // the limit (A), the values in A
            const item = limits?.harmonics[harmonic.number];
            const scale = state.currentScale ?? 1;
            for (const status of Object.keys(LIMIT_STATUSES)) {
                setClass(row.row, status, item?.status == status);
            }
            if (limits) {
                if (!above) {
                    row.row.title = item ? LIMIT_STATUSES[item.status] : "";
                }
                setText(
                    row.rms,
                    formatValue(
                        item?.mean ??
                            (harmonic.smoothedMean ?? harmonic.rms) * scale,
                        "A"
                    )
                );
                if (harmonic.smoothedMax != undefined) {
                    setText(
                        row.max,
                        formatValue(harmonic.smoothedMax * scale, "A")
                    );
                }
                setText(
                    row.limit,
                    item?.limit != undefined ? formatValue(item.limit, "") : "—"
                );
                setText(
                    row.percent,
                    item?.limit != undefined && isFinite(item.percent)
                        ? formatPercent(item.percent)
                        : "—"
                );
                row.percent.style.setProperty(
                    "--bar-fill",
                    `${(
                        clamp(
                            (item?.limit != undefined ? item.percent : 0) /
                                LIMIT_MAX_PERCENT,
                            0,
                            1
                        ) * 100
                    ).toFixed(1)}%`
                );
                row.percent.style.setProperty(
                    "--bar-color",
                    item?.status == "fail"
                        ? state.dark
                            ? LIMIT_COLOR_DARK
                            : LIMIT_COLOR_LIGHT
                        : item?.status == "allowed"
                          ? ALLOWED_COLOR
                          : PASS_COLOR
                );
            }
        });

        setText(this.info, info);
        setText(this.note, getNotes(state).join(" "));
    }

    // the verdict, the class, the nearest to its limit, the power, the POHC
    private updateLimitsBox(limits: LimitCheck | undefined, power: string) {
        setVisible(this.limitsBox, limits != undefined);
        if (!limits) {
            return;
        }
        const verdicts = {
            pass: "PASS",
            fail: "FAIL",
            incomplete: "INCOMPLETE",
            none: "—"
        };
        const pill = h(
            "span",
            { className: `verdict ${limits.verdict}` },
            verdicts[limits.verdict]
        );
        pill.title =
            limits.verdict == "pass"
                ? "All the harmonics with a limit are within it"
                : limits.verdict == "fail"
                  ? "A harmonic is above its limit"
                  : limits.verdict == "incomplete"
                    ? "No harmonic above its limit, but some are not measured"
                    : (limits.reason ?? "");
        const lines: (string | HTMLElement)[] = [];
        const label =
            LIMIT_CLASSES.find(
                limitClass => limitClass.value == limits.limitClass
            )?.label ?? "";
        lines.push(
            h(
                "div",
                { className: "head" },
                pill,
                h("span", null, `IEC 61000-3-2 ${limits.basis || label}`)
            )
        );
        if (limits.reason) {
            lines.push(h("div", null, limits.reason));
        }
        // the nearest to its limit and the POHC in one line
        const parts: string[] = [];
        const worst = limits.worst;
        if (worst) {
            // the highest smoothed value only when it is higher
            const max =
                isFinite(worst.maxPercent) &&
                worst.maxPercent > worst.percent + 0.5
                    ? `, max ${formatPercent(worst.maxPercent)}`
                    : "";
            parts.push(
                `Nearest H${worst.number}: ${formatPercent(
                    worst.percent
                )} of its limit${max}`
            );
        }
        if (limits.pohc && limits.pohc.measured > 0) {
            parts.push(
                `POHC ${formatValue(limits.pohc.measured, "A")} of ${formatValue(
                    limits.pohc.limit,
                    "A"
                )}${limits.pohc.ok ? "" : " (above)"}`
            );
        }
        if (parts.length > 0) {
            lines.push(
                h(
                    "div",
                    {
                        title: "The harmonic nearest to its limit (the mean, or the highest smoothed value against 150 %); the partial odd harmonic current: the RMS of H21, H23 ... H39, and of their limits"
                    },
                    parts.join(" · ")
                )
            );
        }
        if (power) {
            lines.push(h("div", null, power));
        }
        this.limitsBox.replaceChildren(...lines);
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
    const { samplesInWindow, samplesInPart = samplesInWindow } = result;
    if (result.gap) {
        notes.push("A gap in the samples: only the samples after it.");
    } else if (samplesInPart < samplesInWindow) {
        notes.push(
            `Only the longest part without a gap: ${groupDigits(
                samplesInPart
            )} of ${groupDigits(samplesInWindow)} samples.`
        );
    }
    if (!result.gap && result.samplesUsed < samplesInPart) {
        notes.push(
            `The newest ${groupDigits(result.samplesUsed)} of ${groupDigits(
                samplesInPart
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
    if (state.limits) {
        notes.push(...state.limits.notes);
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

// The horizontal axis: the frequencies, of a logarithmic one their decimal
// logarithms, or the numbers of the harmonics.
interface PlotAxis {
    limits: AxisLimits;
    // shown without a zoom
    initial: AxisRange;
    shown: AxisRange;
    isLogarithmic: boolean;
}

// the readout at the mouse: the lines, the harmonic under it
interface Readout {
    x: number;
    y: number;
    lines: string[];
}

interface Drawn {
    readout: Readout | undefined;
    // the harmonic at the mouse
    hover: number | undefined;
    // the frequency at the mouse
    frequency?: number;
}

type PlotDrag =
    | { kind: "box"; x0: number; x1: number; isMoved: boolean }
    | { kind: "move"; x0: number; before: AxisRange; isMoved: boolean };

function getSpectrumAxis(
    { settings, view }: SpectrumState,
    result: SpectrumResult
): PlotAxis {
    const { binWidth, fundamental, harmonics } = result;
    const nyquist = result.sampleRate / 2;
    const isLogarithmic = settings.axis == "log";
    const toPosition = (frequency: number) =>
        isLogarithmic ? Math.log10(Math.max(frequency, binWidth)) : frequency;
    const limits = {
        min: toPosition(0),
        max: toPosition(nyquist),
        minSpan: isLogarithmic ? MIN_SHOWN_DECADES : MIN_SHOWN_BINS * binWidth
    };
    const toHarmonics =
        settings.range == "harmonics" &&
        isFinite(fundamental) &&
        harmonics.length > 0;
    const initial = toHarmonics
        ? {
              from: isLogarithmic ? toPosition(fundamental / 2) : limits.min,
              to: toPosition(
                  Math.min(nyquist, (harmonics.length + 0.5) * fundamental)
              )
          }
        : { from: limits.min, to: limits.max };
    const { zoom } = view;
    return {
        limits,
        initial,
        shown: zoom
            ? fitRange(limits, {
                  from: toPosition(zoom.from),
                  to: toPosition(zoom.to)
              })
            : initial,
        isLogarithmic
    };
}

// each harmonic has its place from 0.5 before its number to 0.5 after it
function getHarmonicsAxis(
    { view, limits: limitCheck }: SpectrumState,
    result: SpectrumResult
): PlotAxis {
    const limited = limitCheck?.harmonics.filter(item => item) ?? [];
    const [first, last] =
        limited.length > 0
            ? [limited[0].number, limited[limited.length - 1].number]
            : [1, result.harmonics.length];
    const limits = {
        min: first - 0.5,
        max: last + 0.5,
        minSpan: MIN_SHOWN_HARMONICS
    };
    const initial = { from: limits.min, to: limits.max };
    return {
        limits,
        initial,
        shown: view.harmonicsZoom
            ? fitRange(limits, view.harmonicsZoom)
            : initial,
        isLogarithmic: false
    };
}

// it goes with the harmonic that is selected
function getCursorFrequency(
    { view }: SpectrumState,
    { harmonics }: SpectrumResult
) {
    return harmonics[view.selectedHarmonic - 1]?.frequency ?? view.cursor;
}

// The spectrum (a line over the strongest bin of each device pixel column,
// filled under it; the harmonics as numbered rings) or the harmonics as
// bars, the readout at the mouse, the cursor. Drawn in the next frame after a
// change. The mouse zooms and moves the horizontal axis, a click sets the
// cursor or selects a harmonic.
class SpectrumPlot {
    container: HTMLDivElement;
    private canvas = h("canvas");
    private frame: number | undefined;
    private resizeObserver: ResizeObserver;
    private mouse: { x: number; y: number } | undefined;
    // the scale drawn last, kept while the new one is near (no jumps)
    private dbRange: { key: string; top: number; bottom: number } | undefined;
    private linearTop: { key: string; top: number } | undefined;
    // what was drawn last, undefined: only a message
    private drawn: { layout: PlotLayout; axis: PlotAxis } | undefined;
    // at the mouse
    private pointed: Pick<Drawn, "hover" | "frequency"> | undefined;
    private drag: PlotDrag | undefined;
    // the click after a drag is none
    private isClick = false;
    // a double click is a click too
    private beforeClick: Partial<ScopeSpectrumView> = {};

    constructor(
        private getState: () => SpectrumState,
        private onHover: (hover: number | undefined) => void,
        private onChange: (changes: Partial<ScopeSpectrumView>) => void
    ) {
        this.container = h(
            "div",
            {
                className: "EezStudio_Scope_SpectrumCanvas",
                onpointerdown: (event: PointerEvent) =>
                    this.onPointerDown(event),
                onpointermove: (event: PointerEvent) =>
                    this.onPointerMove(event),
                onpointerup: () => this.onPointerUp(),
                onpointercancel: () => this.endDrag(),
                onpointerleave: () => {
                    this.mouse = undefined;
                    this.onHover(undefined);
                    this.invalidate();
                },
                onclick: (event: MouseEvent) => this.onClick(event),
                ondblclick: (event: MouseEvent) => {
                    if (this.isInPlot(this.getMousePosition(event))) {
                        this.onChange(this.beforeClick);
                        this.resetZoom();
                    }
                },
                oncontextmenu: (event: MouseEvent) => event.preventDefault()
            },
            this.canvas
        );
        this.container.addEventListener(
            "wheel",
            event => this.onWheel(event),
            { passive: false }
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
        this.endDrag();
    }

    private getMousePosition(event: MouseEvent) {
        const rect = this.container.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    private isInPlot({ x, y }: { x: number; y: number }) {
        const layout = this.drawn?.layout;
        return (
            layout != undefined &&
            x >= layout.left &&
            x <= layout.right &&
            y >= layout.top &&
            y <= layout.bottom
        );
    }

    private toPosition(x: number) {
        const { layout, axis } = this.drawn!;
        const { from, to } = axis.shown;
        return (
            from + ((x - layout.left) / (layout.right - layout.left)) * (to - from)
        );
    }

    private showRange(range: AxisRange) {
        const { initial, isLogarithmic } = this.drawn!.axis;
        const toValue = (position: number) =>
            isLogarithmic ? Math.pow(10, position) : position;
        const zoom = isSameAxisRange(initial, range)
            ? undefined
            : { from: toValue(range.from), to: toValue(range.to) };
        this.onChange(
            this.getState().settings.view == "spectrum"
                ? { zoom }
                : { harmonicsZoom: zoom }
        );
    }

    resetZoom() {
        this.onChange(
            this.getState().settings.view == "spectrum"
                ? { zoom: undefined }
                : { harmonicsZoom: undefined }
        );
    }

    // around the middle
    zoom(factor: number) {
        if (this.drawn) {
            const { limits, shown } = this.drawn.axis;
            const middle = (shown.from + shown.to) / 2;
            this.showRange(zoomRange(limits, shown, factor, middle));
        }
    }

    // or not any more
    selectHarmonic(number: number) {
        const { result, view } = this.getState();
        const harmonic = result?.harmonics[number - 1];
        this.onChange(
            harmonic && view.selectedHarmonic != number
                ? { selectedHarmonic: number, cursor: harmonic.frequency }
                : { selectedHarmonic: 0, cursor: undefined }
        );
    }

    private onWheel(event: WheelEvent) {
        const mouse = this.getMousePosition(event);
        if (!this.isInPlot(mouse)) {
            return;
        }
        event.preventDefault();
        // lines or pages to pixels
        const delta =
            event.deltaY *
            (event.deltaMode == 1 ? 33 : event.deltaMode == 2 ? 300 : 1);
        const { limits, shown } = this.drawn!.axis;
        this.showRange(
            zoomRange(
                limits,
                shown,
                Math.pow(WHEEL_ZOOM, delta / 100),
                this.toPosition(mouse.x)
            )
        );
    }

    private onPointerDown(event: PointerEvent) {
        const mouse = this.getMousePosition(event);
        if (this.drag || event.button > 2 || !this.isInPlot(mouse)) {
            return;
        }
        event.preventDefault();
        this.drag =
            event.button == 0 && !event.shiftKey
                ? { kind: "box", x0: mouse.x, x1: mouse.x, isMoved: false }
                : {
                      kind: "move",
                      x0: mouse.x,
                      before: this.drawn!.axis.shown,
                      isMoved: false
                  };
        this.isClick = event.button == 0;
        document.addEventListener("keydown", this.onKeyDown, true);
        try {
            this.container.setPointerCapture(event.pointerId);
        } catch (err) {
            // not an active pointer
        }
    }

    private onKeyDown = (event: KeyboardEvent) => {
        const { drag } = this;
        if (event.key != "Escape" || !drag) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.isClick = false;
        this.endDrag();
        if (drag.kind == "move" && drag.isMoved && this.drawn) {
            this.showRange(drag.before);
        }
    };

    private endDrag() {
        this.drag = undefined;
        document.removeEventListener("keydown", this.onKeyDown, true);
        this.invalidate();
    }

    private onPointerMove(event: PointerEvent) {
        const mouse = this.getMousePosition(event);
        this.mouse = mouse;
        this.invalidate();
        const { drag, drawn } = this;
        this.container.style.cursor =
            drag?.kind == "move" && drag.isMoved
                ? "grabbing"
                : drag || this.isInPlot(mouse)
                  ? "crosshair"
                  : "";
        if (!drag || !drawn) {
            return;
        }
        if (Math.abs(mouse.x - drag.x0) > DRAG_THRESHOLD) {
            drag.isMoved = true;
            this.isClick = false;
        }
        const { left, right } = drawn.layout;
        if (drag.kind == "box") {
            drag.x1 = clamp(mouse.x, left, right);
        } else if (drag.isMoved) {
            const { from, to } = drag.before;
            this.showRange(
                moveRange(
                    drawn.axis.limits,
                    drag.before,
                    ((drag.x0 - mouse.x) / (right - left)) * (to - from)
                )
            );
        }
    }

    private onPointerUp() {
        const { drag, drawn } = this;
        this.endDrag();
        if (drag?.kind != "box" || !drag.isMoved || !drawn) {
            return;
        }
        let from = this.toPosition(Math.min(drag.x0, drag.x1));
        let to = this.toPosition(Math.max(drag.x0, drag.x1));
        if (this.getState().settings.view == "harmonics") {
            // whole bars
            from = Math.round(from) - 0.5;
            to = Math.round(to) + 0.5;
        }
        this.showRange(fitRange(drawn.axis.limits, { from, to }));
    }

    private onClick(event: MouseEvent) {
        if (
            !this.isClick ||
            event.detail > 1 ||
            !this.isInPlot(this.getMousePosition(event))
        ) {
            return;
        }
        const { settings, view, result } = this.getState();
        const { cursor, selectedHarmonic } = view;
        this.beforeClick = { cursor, selectedHarmonic };
        // what is here, not at the last frame drawn
        this.mouse = this.getMousePosition(event);
        this.draw(true);
        const { hover, frequency } = this.pointed ?? {};
        if (hover != undefined) {
            this.selectHarmonic(hover);
        } else if (settings.view == "spectrum" && frequency != undefined) {
            const isHere =
                cursor != undefined &&
                Math.abs(cursor - frequency) < result!.binWidth / 2;
            this.onChange({
                cursor: isHere ? undefined : frequency,
                selectedHarmonic: 0
            });
        }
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
            this.container.closest(".EezStudio_Scope_Card") ?? this.container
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
                style.getPropertyValue("--scope-muted").trim() || style.color,
            grid: style.getPropertyValue("--scope-grid").trim() || "#8884",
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
        const drag = withReadout && this.drag?.isMoved ? this.drag : undefined;
        const mouse =
            withReadout &&
            !drag &&
            this.mouse &&
            this.mouse.x >= layout.left &&
            this.mouse.x <= layout.right &&
            this.mouse.y >= layout.top &&
            this.mouse.y <= layout.bottom
                ? this.mouse
                : undefined;

        const result = state.result;
        let message = state.message;
        this.drawn = undefined;
        this.pointed = undefined;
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
        const isSpectrum = state.settings.view == "spectrum";
        const axis = isSpectrum
            ? getSpectrumAxis(state, result)
            : getHarmonicsAxis(state, result);
        this.drawn = { layout, axis };
        const draw = isSpectrum ? this.drawSpectrum : this.drawHarmonics;
        const { readout, hover, frequency } = draw.call(
            this,
            ctx,
            layout,
            axis.shown,
            state,
            result,
            state.trace,
            colors,
            mouse,
            tableHover
        );
        if (mouse) {
            this.pointed = { hover, frequency };
        }
        if (drag?.kind == "box") {
            const x = Math.min(drag.x0, drag.x1);
            const boxWidth = Math.abs(drag.x1 - drag.x0);
            const boxHeight = layout.bottom - layout.top;
            ctx.globalAlpha = 0.12;
            ctx.fillStyle = colors.text;
            ctx.fillRect(x, layout.top, boxWidth, boxHeight);
            ctx.globalAlpha = 0.6;
            ctx.strokeStyle = colors.text;
            ctx.lineWidth = 1;
            ctx.strokeRect(x, layout.top + 0.5, boxWidth, boxHeight - 1);
            ctx.globalAlpha = 1;
        }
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

    // of the cursor or the harmonic selected, at the top of the plot next to x
    private drawCursorLabel(
        ctx: CanvasRenderingContext2D,
        { left, right, top }: PlotLayout,
        x: number,
        text: string,
        colors: { text: string; background: string }
    ) {
        ctx.font = FONT;
        const width = ctx.measureText(text).width + 8;
        const textLeft = x + 3 + width > right ? x - 3 - width : x + 3;
        const start = Math.max(left + 1, textLeft);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = colors.background;
        ctx.fillRect(start, top + 2, width, 16);
        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(text, start + 4, top + 10.5);
    }

    private drawSpectrum(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        shown: AxisRange,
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
    ): Drawn {
        const { settings, unit } = state;
        const { left, right, top, bottom } = layout;
        const plotWidth = right - left;
        const plotHeight = bottom - top;
        const rms = result.rms;
        const binWidth = result.binWidth;
        const fundamental = result.fundamental;

        // the frequencies shown
        const isLogarithmic = settings.axis == "log";
        const pixels = plotWidth / (shown.to - shown.from);
        const fToX = (f: number) =>
            left + ((isLogarithmic ? Math.log10(f) : f) - shown.from) * pixels;
        const xToF = (x: number) => {
            const position = shown.from + (x - left) / pixels;
            return isLogarithmic ? Math.pow(10, position) : position;
        };
        const fMin = xToF(left);
        const fMax = xToF(right);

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
            if (
                harmonic.frequency >= fMin &&
                harmonic.frequency <= fMax &&
                harmonic.rms > highest
            ) {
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
        this.drawFrequencyAxis(ctx, layout, colors, shown, isLogarithmic);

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
        let frequency: number | undefined;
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
                const item = state.limits?.harmonics[nearest.harmonic.number];
                if (item?.limit != undefined) {
                    lines.push(
                        `Limit ${formatValue(item.limit, "A")}: ${formatPercent(
                            item.percent
                        )}`
                    );
                }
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
                frequency = bin * binWidth;
                x = fToX(frequency);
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
        const highlighted = hover ?? state.view.selectedHarmonic;

        // the cursor and what is there
        const cursor = getCursorFrequency(state, result);
        if (cursor != undefined && cursor >= fMin && cursor <= fMax) {
            const harmonic = result.harmonics[state.view.selectedHarmonic - 1];
            const value =
                harmonic?.rms ??
                rms[clamp(Math.round(cursor / binWidth), 0, rms.length - 1)];
            const x = Math.round(fToX(cursor)) + 0.5;
            ctx.strokeStyle = colors.text;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
            ctx.stroke();
            this.drawCursorLabel(
                ctx,
                layout,
                x,
                [
                    ...(harmonic ? [`H${harmonic.number}`] : []),
                    formatFrequency(cursor),
                    db ? formatDb(dB(value)) : formatValue(value, unit)
                ].join(" · "),
                colors
            );
        }

        // the IEC 61000-3-2 limits: a tick at each harmonic with one (in the
        // unit of the trace), in the color of the text (not of the trace),
        // red at a harmonic above it, amber allowed by the POHC
        const limits = state.limits;
        const currentScale = state.currentScale;
        if (limits && currentScale) {
            const limitColor = state.dark
                ? LIMIT_COLOR_DARK
                : LIMIT_COLOR_LIGHT;
            ctx.lineWidth = 2;
            for (const item of limits.harmonics) {
                if (!item || item.limit == undefined) {
                    continue;
                }
                const frequency = item.number * fundamental;
                if (frequency < fMin || frequency > fMax) {
                    continue;
                }
                const x = fToX(frequency);
                const y = Math.round(yOf(toValue(item.limit / currentScale)));
                ctx.strokeStyle =
                    item.status == "fail"
                        ? limitColor
                        : item.status == "allowed"
                          ? ALLOWED_COLOR
                          : colors.text;
                ctx.globalAlpha = item.status == "fail" ? 1 : 0.75;
                ctx.beginPath();
                ctx.moveTo(x - LIMIT_TICK_WIDTH / 2, y);
                ctx.lineTo(x + LIMIT_TICK_WIDTH / 2, y);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }

        ctx.font = SMALL_FONT;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        let lastLabelX = -Infinity;
        for (const marker of markers) {
            const hovered = marker.harmonic.number == highlighted;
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

        return { readout, hover, frequency };
    }

    // the frequency labels under the plot and the grid lines: 1, 2, 5 steps
    // (linear) or the decades and (with room) 2 and 5 of them (log)
    private drawFrequencyAxis(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        colors: { text: string; muted: string; grid: string },
        { from, to }: AxisRange,
        isLogarithmic: boolean
    ) {
        const { left, right, top, bottom } = layout;
        const width = right - left;
        const unit = getFrequencyUnit(isLogarithmic ? Math.pow(10, to) : to);
        const lines = isLogarithmic
            ? getLogarithmicTicks(from, to, width, FREQUENCY_LABEL_SIZE)
            : getTicksWithStep(
                  from,
                  to,
                  getTickStep(from, to, Math.max(2, width / 90))
              ).map(value => ({ position: value, value, hasLabel: true }));
        const toX = (position: number) =>
            left + ((position - from) / (to - from)) * width;

        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const line of lines) {
            const x = Math.round(toX(line.position)) + 0.5;
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
        }
        ctx.stroke();

        ctx.fillStyle = colors.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        let lastRight = -Infinity;
        for (const line of lines) {
            if (!line.hasLabel) {
                continue;
            }
            // log: decades apart, each label with its unit ("10 Hz", "1 kHz")
            const labelUnit = isLogarithmic
                ? getFrequencyUnit(line.value * 2)
                : unit;
            const text =
                formatNumber(line.value / labelUnit.scale, 7) +
                (isLogarithmic ? " " + labelUnit.name : "");
            const x = toX(line.position);
            const half = ctx.measureText(text).width / 2;
            if (x - half > lastRight + 4) {
                ctx.fillText(text, x, bottom + 5);
                lastRight = x + half;
            }
        }
        ctx.fillText(
            isLogarithmic ? "Frequency" : `Frequency · ${unit.name}`,
            (left + right) / 2,
            bottom + 19
        );
    }

    private drawHarmonics(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        shown: AxisRange,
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
    ): Drawn {
        if (state.limits && state.limits.harmonics.length > 0) {
            return this.drawLimitBars(
                ctx,
                layout,
                shown,
                state,
                state.limits,
                result,
                trace,
                colors,
                mouse,
                tableHover
            );
        }
        const { settings, unit } = state;
        const { left, right, top, bottom } = layout;
        const plotWidth = right - left;
        const plotHeight = bottom - top;
        const count = result.harmonics.length;
        const harmonics = result.harmonics.filter(
            ({ number }) => number + 0.5 > shown.from && number - 0.5 < shown.to
        );
        const band = plotWidth / (shown.to - shown.from);
        const xOf = (number: number) => left + (number - shown.from) * band;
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
            .filter(harmonic => harmonic.number > 1 && harmonic.rms > 0)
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
            hover = clamp(
                Math.round(shown.from + (mouse.x - left) / band),
                1,
                count
            );
        } else {
            hover = tableHover;
        }
        const selected = state.view.selectedHarmonic;
        const highlighted = hover ?? selected;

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
        for (const { number } of harmonics) {
            const x = xOf(number);
            if (
                (number == 1 || number % labelStep == 0) &&
                x >= left &&
                x <= right
            ) {
                ctx.fillText(String(number), x, bottom + 5);
            }
        }
        ctx.fillText("Harmonic", (left + right) / 2, bottom + 19);

        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, plotWidth, plotHeight);
        ctx.clip();
        this.drawSelectedBand(ctx, layout, xOf(selected), band, colors);
        for (const harmonic of harmonics) {
            const x = xOf(harmonic.number);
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
                continue;
            }
            const value = valueOf(harmonic);
            const y = yOf(value);
            ctx.globalAlpha =
                harmonic.number == highlighted || !highlighted ? 1 : 0.75;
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
        }
        const selectedHarmonic = harmonics.find(
            ({ number }) => number == selected
        );
        if (selectedHarmonic) {
            this.drawCursorLabel(
                ctx,
                layout,
                xOf(selected) + barWidth / 2,
                [
                    `H${selected}`,
                    formatFrequency(selectedHarmonic.frequency),
                    db
                        ? formatDb(dB(selectedHarmonic.percent / 100), "dBc")
                        : formatPercent(selectedHarmonic.percent)
                ].join(" · "),
                colors
            );
        }
        ctx.restore();

        let readout: Readout | undefined;
        const harmonic =
            mouse && hover ? result.harmonics[hover - 1] : undefined;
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
                x: xOf(hover!),
                y: isFinite(harmonic.rms) ? yOf(valueOf(harmonic)) : bottom - 6,
                lines
            };
        }
        return { readout, hover };
    }

    // behind the bar of the harmonic selected
    private drawSelectedBand(
        ctx: CanvasRenderingContext2D,
        { top, bottom }: PlotLayout,
        x: number,
        band: number,
        colors: { text: string }
    ) {
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = colors.text;
        ctx.fillRect(x - band / 2, top, band, bottom - top);
        ctx.globalAlpha = 1;
    }

    // The harmonics H2 to H40 with the IEC 61000-3-2 limits: bars of the
    // mean (or the RMS) in % of the limit (red above it, amber allowed by
    // the POHC, faint disregarded), a tick at the highest smoothed value, the
    // lines at 100 % and at 150 % (the highest smoothed value).
    private drawLimitBars(
        ctx: CanvasRenderingContext2D,
        layout: PlotLayout,
        shown: AxisRange,
        state: SpectrumState,
        limits: LimitCheck,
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
    ): Drawn {
        const { left, right, top, bottom } = layout;
        const plotWidth = right - left;
        const plotHeight = bottom - top;
        const items = limits.harmonics.filter(
            item =>
                item &&
                item.number + 0.5 > shown.from &&
                item.number - 0.5 < shown.to
        );
        const band = plotWidth / (shown.to - shown.from);
        const xOf = (number: number) => left + (number - shown.from) * band;
        const barWidth = clamp(band * BAR_PART, 1, BAR_MAX_WIDTH);
        const limitColor = state.dark ? LIMIT_COLOR_DARK : LIMIT_COLOR_LIGHT;
        const smoothed = items.some(item => item.max != undefined);

        // from 0 to above the highest (at least LIMIT_PERCENT_TOP)
        let highest = 0;
        for (const item of items) {
            if (item.limit != undefined) {
                for (const value of [item.percent, item.maxPercent]) {
                    if (isFinite(value) && value > highest) {
                        highest = value;
                    }
                }
            }
        }
        const yTop = Math.max(
            LIMIT_PERCENT_TOP,
            this.getLinearTop(
                JSON.stringify([trace.key, "limits"]),
                Math.max(highest, 1)
            )
        );
        const yOf = (value: number) =>
            clamp(bottom - (value / yTop) * plotHeight, top, bottom);

        const yStep = getTickStep(0, yTop, Math.max(2, plotHeight / 36));
        const label =
            LIMIT_CLASSES.find(
                limitClass => limitClass.value == limits.limitClass
            )?.label ?? "";
        this.drawFrame(
            ctx,
            layout,
            colors,
            getTicksWithStep(0, yTop, yStep),
            yOf,
            value => formatNumber(value, 4),
            `${trace.name} · % of the IEC 61000-3-2 ${label} limits` +
                getAverageTitle(state.settings, false),
            trace.color
        );

        let hover: number | undefined;
        if (mouse) {
            const number = Math.round(shown.from + (mouse.x - left) / band);
            hover = limits.harmonics[number]?.number;
        } else {
            hover = tableHover;
        }
        const selected = state.view.selectedHarmonic;
        const highlighted = hover ?? selected;

        // the numbers under the bars: every 1, 2, 5, 10 with room
        let labelStep = 1;
        for (const step of [1, 2, 5, 10]) {
            labelStep = step;
            if (step * band >= BAR_LABEL_SPACING) {
                break;
            }
        }
        ctx.fillStyle = colors.muted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (const { number } of items) {
            const x = xOf(number);
            if (
                (number == 2 || number % labelStep == 0) &&
                x >= left &&
                x <= right
            ) {
                ctx.fillText(String(number), x, bottom + 5);
            }
        }
        ctx.fillText("Harmonic", (left + right) / 2, bottom + 19);

        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, plotWidth, plotHeight);
        ctx.clip();

        this.drawSelectedBand(ctx, layout, xOf(selected), band, colors);

        // the limit and the limit of the highest smoothed value (in the
        // color of the text)
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(left, Math.round(yOf(100)) + 0.5);
        ctx.lineTo(right, Math.round(yOf(100)) + 0.5);
        ctx.stroke();
        if (smoothed) {
            ctx.setLineDash([5, 4]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(left, Math.round(yOf(LIMIT_MAX_PERCENT)) + 0.5);
            ctx.lineTo(right, Math.round(yOf(LIMIT_MAX_PERCENT)) + 0.5);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        for (const item of items) {
            const x = xOf(item.number);
            if (item.status == "none") {
                continue;
            }
            if (item.status == "unmeasured") {
                ctx.strokeStyle = colors.muted;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x - 3, bottom - 9);
                ctx.lineTo(x + 3, bottom - 3);
                ctx.moveTo(x + 3, bottom - 9);
                ctx.lineTo(x - 3, bottom - 3);
                ctx.stroke();
                continue;
            }
            const y = yOf(item.percent);
            ctx.globalAlpha =
                item.status == "ignored"
                    ? 0.3
                    : item.number == highlighted || !highlighted
                      ? 1
                      : 0.8;
            ctx.fillStyle =
                item.status == "fail"
                    ? limitColor
                    : item.status == "allowed"
                      ? ALLOWED_COLOR
                      : item.status == "ignored"
                        ? colors.muted
                        : PASS_COLOR;
            ctx.fillRect(x - barWidth / 2, y, barWidth, bottom - y);
            ctx.globalAlpha = 1;
            // the highest smoothed value
            if (isFinite(item.maxPercent)) {
                const yMax = Math.round(yOf(item.maxPercent)) + 0.5;
                ctx.strokeStyle =
                    item.maxPercent > LIMIT_MAX_PERCENT
                        ? limitColor
                        : colors.text;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(x - barWidth / 2 - 2, yMax);
                ctx.lineTo(x + barWidth / 2 + 2, yMax);
                ctx.stroke();
            }
        }
        const selectedItem = items.find(({ number }) => number == selected);
        if (selectedItem) {
            this.drawCursorLabel(
                ctx,
                layout,
                xOf(selected) + barWidth / 2,
                [
                    `H${selected}`,
                    isFinite(selectedItem.percent)
                        ? `${formatPercent(selectedItem.percent)} of the limit`
                        : LIMIT_STATUSES_SHORT[selectedItem.status]
                ].join(" · "),
                colors
            );
        }
        ctx.restore();

        let readout: Readout | undefined;
        const item = mouse && hover ? limits.harmonics[hover] : undefined;
        if (mouse && item) {
            const harmonic = result.harmonics[item.number - 1];
            const lines = [
                `H${item.number}${
                    harmonic ? ` · ${formatFrequency(harmonic.frequency)}` : ""
                }`
            ];
            if (isFinite(item.mean)) {
                lines.push(
                    `${item.max != undefined ? "Mean" : "RMS"} ${formatValue(
                        item.mean,
                        "A"
                    )}`
                );
            }
            if (item.max != undefined) {
                lines.push(`Max ${formatValue(item.max, "A")} (smoothed)`);
            }
            if (item.limit != undefined) {
                lines.push(`Limit ${formatValue(item.limit, "A")}`);
                if (isFinite(item.percent)) {
                    lines.push(
                        `${formatPercent(item.percent)} of it${
                            isFinite(item.maxPercent)
                                ? `, max ${formatPercent(item.maxPercent)}`
                                : ""
                        }`
                    );
                }
            }
            lines.push(LIMIT_STATUSES_SHORT[item.status]);
            readout = {
                x: xOf(item.number),
                y: isFinite(item.percent) ? yOf(item.percent) : bottom - 6,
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
