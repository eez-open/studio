// The parts of the scope view around the plot: the toolbar (run, the
// acquisition, the trigger, the zoom), a card per trace, the scales panel
// next to the plot and the measure bar under it. Plain DOM, each part updates
// only the elements that changed.

import {
    ScopeModel,
    LiveScopeModel,
    HistoryScopeModel,
    ScopeTraceModel as ScopeTrace,
    ScopeTriggerMode,
    ScopeAxisMode,
    ScopeMarkerKind,
    READOUT_SIZES,
    DEFAULT_AXIS_SETTINGS,
    SCOPE_RATES,
    SCOPE_SPANS,
    SCOPE_TRIGGER_MODES,
    TRACE_CUSTOM_COLORS,
    HOST_SLOT,
    getXAxis,
    type ScopeXAxis,
    isLiveScopeModel,
    isHistoryScopeModel
} from "instrument/window/waveform/ui/scope-model";
import type { SampleStats } from "instrument/window/waveform/ui/sample-buffer";
import {
    getUnitName,
    formatNumber,
    getFieldNameParts
} from "instrument/window/waveform/ui/format";
import { getListName } from "instrument/window/waveform/ui/labels";
import {
    MeasurementKind,
    MEASUREMENTS,
    MEASUREMENT_GROUPS,
    getMeasurement,
    formatMeasurement,
    formatFrequency,
    isMeasurable
} from "instrument/window/waveform/ui/scope-measurements";
import type { ScopeCanvas } from "instrument/window/waveform/ui/ScopeView";
import {
    editComment,
    isEditableScopeModel,
    showBookmarksMenu
} from "instrument/window/waveform/ui/dlog-actions";
import { showTriggerHelp } from "instrument/window/waveform/ui/trigger-help";
import { showMeasureHelp } from "instrument/window/waveform/ui/measure-help";
import { showMarkerHelp } from "instrument/window/waveform/ui/marker-help";
import { PopupMenu, MenuItem } from "instrument/window/waveform/ui/popup-menu";
import type { ScreenshotItem } from "instrument/window/waveform/ui/scope-screenshot";
import {
    h,
    setText,
    setTextsKeepWidth,
    setVisible,
    setClass,
    showModal,
    ErrorText,
    ICONS,
    svgIcon
} from "instrument/window/waveform/ui/dom";
import {
    toolbarCard,
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    chipButton,
    createChipSelect
} from "instrument/window/waveform/ui/toolbar";
import {
    Axis,
    AXIS_MODES,
    BUTTON_ZOOM,
    TRIGGER_COLOR_DARK,
    TRIGGER_COLOR_LIGHT,
    formatRate,
    formatTime,
    withSign,
    getAxes,
    getAxisKey,
    getAxisName,
    getFullRange,
    getAxisSide,
    getXValue,
    formatMarkerValue,
    formatPinStates,
    formatSlope
} from "instrument/window/waveform/ui/scope-common";
import {
    formatDateTime,
    formatDuration
} from "instrument/window/waveform/ui/date-axis";

// the short names of the marker readout sizes (READOUT_SIZES)
const READOUT_SIZE_NAMES = ["S", "M", "L", "XL"];

// the key of copy: the "copy" event of Edit > Copy (see ScopeView)
export const COPY_SHORTCUT = "Ctrl+C";

// the ranges of the history to choose from (seconds)
const HISTORY_RANGES = [
    1,
    10,
    60,
    10 * 60,
    3600,
    6 * 3600,
    86400,
    7 * 86400,
    30 * 86400
];

// how long a section of the scales panel is highlighted when a channel
// menu opens it (ms)
const FLASH_TIME = 1200;

const SHORTCUTS: [string, string][] = [
    ["Mouse wheel", "Zoom the time"],
    ["Ctrl + wheel, or wheel over an axis", "Zoom the values"],
    ["Drag", "Zoom to the box"],
    [
        "Shift + drag, or middle or right drag",
        "Move the time (also to older samples) and the values; while running a drag to the side stops the scope"
    ],
    [
        "Right click in a DLOG chart",
        "Add a bookmark there; on the line of a bookmark: edit or delete it"
    ],
    ["Drag an axis", "Move its values"],
    ["Drag a channel card", "Change the order of the channels"],
    ["Drag the line with the tag T", "The trigger level"],
    ["Drag the trigger point (the handle at the top)", "The pre-trigger"],
    ["Drag a marker line or its tag", "Move the marker"],
    [
        "Drag a faded tag at the edge (T, the trigger point, a marker)",
        "Bring its line back into the plot, where the mouse is"
    ],
    ["Click the faded trigger point handle", "Go back to the trigger"],
    [
        "Arrow keys (Shift: 10 times more)",
        "Move the marker dragged last by a pixel (an X marker that snaps to the samples by a sample)"
    ],
    ["Esc", "Cancel the drag"],
    [
        "Ctrl+C (after a click in the plot)",
        "Copy a screenshot of the plot to the clipboard"
    ],
    ["Double click", "Reset the zoom: the whole span, the default scales"],
    ["Double click on an axis", "Its default scale"],
    [
        "History: click between the events",
        "Add a bookmark at that time"
    ],
    [
        "Move the time of a stopped scope past its oldest sample",
        "Go on in the history of BB3+"
    ]
];

////////////////////////////////////////////////////////////////////////////////
// small parts

// a row of buttons, one of them active
export function createSegmented<T extends string | number>(
    options: { value: T; label: string; title?: string }[],
    onChange: (value: T) => void,
    className: string = ""
) {
    const buttons = options.map(option =>
        h(
            "button",
            {
                type: "button",
                title: option.title,
                onclick: () => onChange(option.value)
            },
            option.label
        )
    );
    const element = h(
        "div",
        { className: "EezStudio_Scope_Segmented " + className },
        ...buttons
    );
    return {
        element,
        setValue(value: T) {
            options.forEach((option, i) =>
                setClass(buttons[i], "active", option.value == value)
            );
        }
    };
}

// the ? after MARKERS (in the toolbar and in the markers strip)
function markerHelpButton(model: ScopeModel) {
    return h(
        "button",
        {
            type: "button",
            className:
                "EezStudio_Scope_GhostButton EezStudio_Scope_HelpButton",
            title: "How the markers work",
            onclick: () =>
                showMarkerHelp(
                    model.darkTheme
                        ? TRIGGER_COLOR_DARK
                        : TRIGGER_COLOR_LIGHT
                )
        },
        svgIcon(ICONS.help, 16)
    );
}

function checkbox(label: string, title: string, onchange: () => void) {
    const input = h("input", {
        type: "checkbox",
        className: "form-check-input",
        onchange
    });
    const element = h(
        "label",
        { className: "EezStudio_Scope_Check", title },
        input,
        h("span", null, label)
    );
    return { element, input };
}

function getTraceUnit(trace: ScopeTrace) {
    return trace.bits ? "" : getUnitName(trace.unit);
}

// e.g. "Slot 1 · DCP405+ · Ch1", or the instrument name for host fields
function getTraceSubtitle(model: ScopeModel, trace: ScopeTrace) {
    if (!isLiveScopeModel(model)) {
        return trace.subtitle ?? "";
    }
    const catalog = model.getTraceCatalog(trace);
    const slot = (trace as any).slot as number;
    if (!catalog) {
        return `${model.getSlotName(slot)} · not available now`;
    }
    const { slotFields, field } = catalog;
    const parts = [model.getSlotName(slot)];
    if (slotFields.moduleName && slot != HOST_SLOT) {
        parts.push(slotFields.moduleName);
    }
    if (field.channelLabel && !trace.name.startsWith(field.channelLabel)) {
        parts.push(field.channelLabel);
    }
    return parts.join(" · ");
}

// the fields of a recording can't be added or removed
function canChangeChannels(
    model: ScopeModel
): model is LiveScopeModel | HistoryScopeModel {
    return (
        isLiveScopeModel(model) ||
        (isHistoryScopeModel(model) && !model.recording)
    );
}

// a length on the horizontal axis
export function formatStep(model: ScopeModel, step: number) {
    const { isTime, isLogarithmic, unit } = getXAxis(model);
    return isTime
        ? formatTime(step)
        : isLogarithmic
          ? `${formatNumber(step, 3)} decades`
          : `${formatNumber(step, 4)}${unit ? " " + unit : ""}`;
}

// the scale of the axis in a few words: "Fixed 0–40 V"
function getScaleSummary(
    model: ScopeModel,
    axisKey: string,
    unit: string
) {
    const settings = model.getScopeAxis(axisKey);
    switch (settings.mode) {
        case "fixed":
            return `Fixed ${formatNumber(settings.min, 4)}–${formatNumber(
                settings.max,
                4
            )}${unit ? " " + unit : ""}`;
        case "auto":
            return "Auto";
        case "grow":
            return "Grow";
        case "full":
            return "Full range";
    }
}

function showShortcuts() {
    showModal(
        "Mouse & keyboard shortcuts",
        h(
            "div",
            { className: "modal-body" },
            h(
                "table",
                { className: "table table-sm mb-0" },
                h(
                    "tbody",
                    null,
                    ...SHORTCUTS.map(([keys, action]) =>
                        h(
                            "tr",
                            null,
                            h(
                                "td",
                                { style: { width: "50%" } },
                                h("b", null, keys)
                            ),
                            h("td", null, action)
                        )
                    )
                )
            )
        ),
        "modal-dialog-centered"
    );
}

////////////////////////////////////////////////////////////////////////////////
// toolbar

// The sections: Run / Stop and the status of the trigger; the rate, the span
// and the time of a division; the trigger: its mode, then (not Off) the
// source trace, the edge, the level of an analog source or the pin of a bit
// field, the pre-trigger; the X and the Y markers on or off; the spectrum on
// or off; the zoom; save
// the waveform data or a screenshot to the history, copy a screenshot; the
// scales panel. In one row if they fit, else wrapped by
// whole sections (a section alone wider than the row wraps inside).
export class ScopeToolbar {
    element: HTMLDivElement;
    private runButton: HTMLButtonElement;
    private runIcon = h("span", { className: "icon" });
    private runText = h("span");
    private runningShown: boolean | undefined;
    private statusPill = h("span", {
        className: "EezStudio_Scope_StatusPill"
    });
    private rateChip;
    private spanChip;
    private divText = h("span", {
        className: "EezStudio_Scope_Muted",
        title: "The time of a division of the grid"
    });
    // of the scale alone (a chart)
    private divSection: HTMLElement | undefined;
    private modeChip;
    private sourceChip;
    private edgeChip: HTMLButtonElement;
    private edgeIcon = h("span", { className: "icon" });
    private edgeText = h("span");
    private levelChip: HTMLSpanElement;
    private levelInput: HTMLInputElement;
    private levelUnit = h("span", { className: "prefix" });
    private bitChip;
    private preChip: HTMLSpanElement;
    private preInput: HTMLInputElement;
    private preTime = h("span", { className: "prefix" });
    // shown only with a trigger mode
    private triggerDetails: HTMLElement[];
    private droppedText = h("span", {
        className: "text-warning",
        title: "The instrument dropped samples because they were not read fast enough"
    });
    private connectionStatus: HTMLElement | undefined;
    private samplesError = new ErrorText();
    // the section of the texts above, hidden without them
    private statusSection: HTMLDivElement | undefined;
    private markersXButton: HTMLButtonElement;
    private markersYButton: HTMLButtonElement;
    private spectrumButton: HTMLButtonElement;
    private resetZoomButton: HTMLButtonElement;
    private panelButton: HTMLButtonElement;
    private history: HistoryToolbarSections | undefined;
    // in the place of the save button while a time range is exported
    private saveButton: HTMLButtonElement | undefined;
    private bookmarkButton: HTMLButtonElement | undefined;
    // of a DLOG file
    private bookmarkCount = h("span", { className: "EezStudio_Scope_Muted" });
    private commentButton: HTMLButtonElement | undefined;
    private exportText = h("span");
    private exportButton: HTMLButtonElement;

    constructor(
        private model: ScopeModel,
        private scopeCanvas: ScopeCanvas,
        actions: {
            addToHistory?: (button: HTMLElement) => void;
            addScreenshot?: () => void;
            copyScreenshot: () => void;
            addBookmark?: () => void;
            manageHistory?: (button: HTMLElement) => void;
        },
        toolbarStart?: HTMLElement
    ) {
        const live = isLiveScopeModel(model)
            ? model
            : undefined;

        this.runButton = h(
            "button",
            {
                type: "button",
                className: "btn btn-sm EezStudio_Scope_RunButton",
                onclick: () =>
                    live?.setScopeRunning(!live.scopeRunning)
            },
            this.runIcon,
            this.runText
        );

        this.rateChip = createChipSelect<number>(
            "Rate",
            "The instrument sends the averages of the channel readings at this rate, every reading if the module doesn't read faster",
            rate => live?.setScopeRate(rate)
        );
        this.rateChip.setOptions(
            SCOPE_RATES.map(rate => ({ value: rate, label: formatRate(rate) }))
        );

        this.spanChip = createChipSelect<number>(
            "Span",
            "The time shown",
            span => live?.setScopeSpan(span)
        );
        this.spanChip.setOptions(
            SCOPE_SPANS.map(span => ({ value: span, label: formatTime(span) }))
        );

        // trigger

        this.modeChip = createChipSelect<ScopeTriggerMode>(
            "",
            "Off: the samples scroll as they come. Auto: as Normal, but without a trigger for a while they scroll again. Normal: each trigger shows its window until the next one. Single: the first trigger shows its window and stops the scope (Run arms it again).",
            mode => live?.setScopeTriggerMode(mode)
        );
        this.modeChip.setOptions(SCOPE_TRIGGER_MODES);

        this.sourceChip = createChipSelect<string>(
            "",
            "The trace of the trigger",
            key => live?.setScopeTriggerSource(key),
            true
        );

        this.edgeChip = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_Chip",
                title: "The edge of the trigger (click: the other one)",
                onclick: () =>
                    live?.setScopeTriggerEdge(
                        live.settings.scopeTriggerEdge == "rising"
                            ? "falling"
                            : "rising"
                    )
            },
            this.edgeIcon,
            this.edgeText
        );

        this.levelInput = h("input", {
            title: "The level of the edge, also dragged in the plot (the line with the tag T)",
            spellcheck: false
        });
        this.levelInput.addEventListener("change", () => {
            const level = parseFloat(this.levelInput.value);
            if (isFinite(level)) {
                live?.setScopeTriggerLevel(level);
            } else {
                this.updateLevel(true);
            }
        });
        this.levelInput.addEventListener("keydown", event => {
            if (event.key == "Enter") {
                this.levelInput.blur();
            }
        });
        this.levelChip = h(
            "span",
            {
                className: "EezStudio_Scope_Chip EezStudio_Scope_InputChip",
                onclick: () => this.levelInput.focus()
            },
            this.levelInput,
            this.levelUnit
        );

        this.bitChip = createChipSelect<number>(
            "Pin",
            "The pin of the edge",
            bit => live?.setScopeTriggerBit(bit)
        );

        this.preInput = h("input", {
            type: "number",
            min: "0",
            max: "100",
            step: "5",
            className: "percent",
            title: "The part of the window before the trigger, also dragged in the plot (the trigger point, its handle at the top)"
        });
        this.preInput.addEventListener("change", () => {
            const percent = parseFloat(this.preInput.value);
            if (isFinite(percent)) {
                live?.setScopeTriggerPosition(percent / 100);
            }
            this.update();
        });
        this.preInput.addEventListener("keydown", event => {
            if (event.key == "Enter") {
                this.preInput.blur();
            }
        });
        this.preChip = h(
            "span",
            {
                className: "EezStudio_Scope_Chip EezStudio_Scope_InputChip",
                onclick: () => this.preInput.focus()
            },
            h("span", { className: "prefix" }, "Pre"),
            this.preInput,
            h("span", null, "%"),
            this.preTime
        );

        this.triggerDetails = [
            this.sourceChip.element,
            this.edgeChip,
            this.levelChip,
            this.bitChip.element,
            this.preChip
        ];

        this.connectionStatus = live
            ? h("span", { className: "EezStudio_Scope_Status" })
            : undefined;

        const markersButton = (
            kind: ScopeMarkerKind,
            icon: string,
            label: string,
            title: string
        ) =>
            h(
                "button",
                {
                    type: "button",
                    className: "EezStudio_Scope_Chip",
                    title,
                    onclick: () =>
                        scopeCanvas.setMarkersShown(
                            kind,
                            !(kind == "x"
                                ? model.settings.scopeMarkersX
                                : model.settings.scopeMarkersY)
                        )
                },
                svgIcon(icon, 15),
                label
            );
        this.markersXButton = markersButton(
            "x",
            ICONS.markersX,
            "Time (X)",
            "The X markers: two times through all the channels, the values of the channels at them"
        );
        this.markersYButton = markersButton(
            "y",
            ICONS.markersY,
            "Level (Y)",
            "The Y markers: two levels of a channel (chosen in the markers strip)"
        );

        this.spectrumButton = chipButton(
            ICONS.spectrum,
            "Spectrum",
            "The spectrum and the harmonics of a channel under the plot",
            () =>
                model.setScopeSpectrum({
                    shown: !model.settings.scopeSpectrum.shown
                })
        );

        this.resetZoomButton = ghostButton(
            ICONS.zoomReset,
            "Reset the zoom: the whole span, the default scales (double click on the plot)",
            () => scopeCanvas.resetZoom()
        );

        this.panelButton = ghostButton(
            ICONS.sidePanel,
            "Scales & display",
            () =>
                model.setScopeShowOptions(
                    !model.settings.scopeShowOptions
                )
        );

        this.exportButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_Chip",
                title: "Cancel the export",
                onclick: () => {
                    if (isHistoryScopeModel(model)) {
                        model.cancelExport();
                    }
                }
            },
            svgIcon(ICONS.close, 15),
            this.exportText
        );

        // save to the history of the instrument: the waveform data, a
        // screenshot; copy a screenshot to the clipboard
        const saveButtons: HTMLElement[] = [];
        if (actions.addToHistory) {
            const button = chipButton(
                ICONS.wave,
                "Save waveform",
                isHistoryScopeModel(model) && model.recording
                    ? "Save the recording to the history of the instrument (a DLOG chart: all samples, zoomable later, CSV export)"
                    : isHistoryScopeModel(model)
                    ? "Save the recorded values of the time shown, or between the markers, to the history of the instrument (a DLOG chart: all samples, zoomable later, CSV export)"
                    : "Save the waveform data of the time shown to the history of the instrument (a DLOG chart: all samples, zoomable later, CSV export)",
                () => actions.addToHistory!(button)
            );
            saveButtons.push(button);
            if (isHistoryScopeModel(model)) {
                this.saveButton = button;
                saveButtons.push(this.exportButton);
            }
        }
        if (actions.addScreenshot) {
            saveButtons.push(
                chipButton(
                    ICONS.camera,
                    "Save screenshot",
                    "Save a screenshot of the plot as shown now to the history of the instrument (a PNG)",
                    () => actions.addScreenshot!()
                )
            );
        }
        saveButtons.push(
            ghostButton(
                ICONS.copy,
                `Copy a screenshot of the plot to the clipboard, not saved (${COPY_SHORTCUT})`,
                () => actions.copyScreenshot()
            )
        );

        if (actions.addBookmark) {
            this.bookmarkButton = chipButton(
                ICONS.bookmark,
                "Bookmark",
                "Add a bookmark with a text to the field history of BB3+, at the time now",
                () => actions.addBookmark!()
            );
            saveButtons.unshift(this.bookmarkButton);
        }
        if (actions.manageHistory) {
            const button = chipButton(
                ICONS.lock,
                "Record, protect, delete",
                "Save a time range of the history as a recording on BB3+, protect or delete it, the protected ranges",
                () => actions.manageHistory!(button)
            );
            saveButtons.push(button);
        }

        const section = toolbarSection;

        if (live && this.connectionStatus) {
            this.statusSection = toolbarStatusSection(
                this.droppedText,
                this.connectionStatus,
                this.samplesError.element
            );

            this.element = toolbarCard(
                toolbarStart ? section(toolbarStart) : null,
                section(this.runButton, this.statusPill),
                section(
                    groupLabel("Acquire"),
                    this.rateChip.element,
                    this.spanChip.element,
                    this.divText
                ),
                section(
                    groupLabel("Trigger"),
                    h(
                        "button",
                        {
                            type: "button",
                            className:
                                "EezStudio_Scope_GhostButton EezStudio_Scope_HelpButton",
                            title: "How the trigger works",
                            onclick: () =>
                                showTriggerHelp(
                                    model.darkTheme
                                        ? TRIGGER_COLOR_DARK
                                        : TRIGGER_COLOR_LIGHT
                                )
                        },
                        svgIcon(ICONS.help, 16)
                    ),
                    this.modeChip.element,
                    ...this.triggerDetails
                ),
                section(
                    groupLabel("Markers"),
                    markerHelpButton(model),
                    h(
                        "span",
                        { className: "EezStudio_Scope_ToggleGroup" },
                        this.markersXButton,
                        this.markersYButton
                    )
                ),
                section(this.spectrumButton),
                section(
                    ghostButton(
                        ICONS.zoomIn,
                        "Zoom in the time (mouse wheel)",
                        () => scopeCanvas.zoomTime(1 / BUTTON_ZOOM)
                    ),
                    ghostButton(
                        ICONS.zoomOut,
                        "Zoom out the time (mouse wheel)",
                        () => scopeCanvas.zoomTime(BUTTON_ZOOM)
                    ),
                    this.resetZoomButton
                ),
                section(...saveButtons),
                section(this.panelButton),
                this.statusSection
            );
        } else {
            const history = isHistoryScopeModel(model)
                ? new HistoryToolbarSections(model, this.divText)
                : undefined;
            this.history = history;
            this.divSection = history ? undefined : section(this.divText);
            const sections: HTMLElement[] = [
                ...(toolbarStart ? [section(toolbarStart)] : []),
                ...(history ? history.elements : [this.divSection!]),
                section(
                    groupLabel("Markers"),
                    markerHelpButton(model),
                    h(
                        "span",
                        { className: "EezStudio_Scope_ToggleGroup" },
                        this.markersXButton,
                        this.markersYButton
                    )
                ),
                section(this.spectrumButton),
                section(
                    ghostButton(
                        ICONS.zoomIn,
                        "Zoom in the time (mouse wheel)",
                        () => scopeCanvas.zoomTime(1 / BUTTON_ZOOM)
                    ),
                    ghostButton(
                        ICONS.zoomOut,
                        "Zoom out the time (mouse wheel)",
                        () => scopeCanvas.zoomTime(BUTTON_ZOOM)
                    ),
                    this.resetZoomButton
                ),
                section(...saveButtons),
                section(this.panelButton)
            ];
            if (history) {
                this.connectionStatus = h("span", {
                    className: "EezStudio_Scope_Status"
                });
                this.statusSection = toolbarStatusSection(
                    this.connectionStatus
                );
                sections.push(this.statusSection);
            } else if (isEditableScopeModel(model)) {
                const bookmarksButton = chipButton(
                    ICONS.bookmark,
                    "Bookmarks",
                    "The bookmarks of this chart: add, show, edit, delete",
                    () =>
                        showBookmarksMenu(
                            model,
                            bookmarksButton,
                            scopeCanvas.getTimeWindow()
                        )
                );
                bookmarksButton.append(this.bookmarkCount);
                this.commentButton = chipButton(
                    ICONS.edit,
                    "Comment",
                    "",
                    () => void editComment(model)
                );
                sections.splice(
                    1,
                    0,
                    section(bookmarksButton, this.commentButton)
                );
            }
            this.element = toolbarCard(...sections);
        }
    }

    update() {
        const model = this.model;
        const settings = model.settings;

        if (isLiveScopeModel(model)) {
            const running = model.scopeRunning;
            if (running != this.runningShown) {
                this.runningShown = running;
                this.runIcon.replaceChildren(
                    svgIcon(running ? ICONS.stop : ICONS.play, 14, 2.4)
                );
                setText(this.runText, running ? "Stop" : "Run");
                setClass(this.runButton, "btn-danger", running);
                setClass(this.runButton, "btn-success", !running);
            }

            this.rateChip.setValue(model.settings.scopeRate);
            this.spanChip.setValue(model.settings.scopeSpan);
        }

        // zoomed: the time or a scale not the default one
        const defaultAxisMode = model.isLive
            ? DEFAULT_AXIS_SETTINGS.mode
            : "auto";
        const zoomed =
            model.scopeViewSpan != undefined ||
            Object.values(settings.scopeAxes).some(
                axis => axis.mode != defaultAxisMode
            );
        this.resetZoomButton.disabled = !zoomed;
        setClass(this.panelButton, "active", settings.scopeShowOptions);
        setClass(this.markersXButton, "active", settings.scopeMarkersX);
        setClass(this.markersYButton, "active", settings.scopeMarkersY);
        setClass(this.spectrumButton, "active", settings.scopeSpectrum.shown);

        if (isLiveScopeModel(model)) {
            this.updateTrigger();
            this.updateTriggerStatus();
        }
        if (this.commentButton) {
            const count = model.bookmarks?.length ?? 0;
            setText(this.bookmarkCount, String(count));
            setVisible(this.bookmarkCount, count > 0);
            this.commentButton.title =
                model.comment || "Add a comment to this chart";
            setClass(this.commentButton, "active", !!model.comment);
        }
        this.history?.update();
        if (isHistoryScopeModel(model) && model.recording) {
            const { isRunning } = model.recording;
            // there is a time now in it, and all of it can be saved
            setVisible(this.bookmarkButton!, isRunning);
            this.saveButton!.disabled = isRunning;
        }
        if (isHistoryScopeModel(model) && this.saveButton) {
            const progress = model.exportProgress;
            setVisible(this.saveButton, progress == undefined);
            setVisible(this.exportButton, progress != undefined);
            setText(this.exportText, progress ?? "");
        }
        this.updateScale();
    }

    private updateTrigger() {
        if (!isLiveScopeModel(this.model)) {
            return;
        }
        const model = this.model;
        const settings = model.settings;
        this.modeChip.setValue(settings.scopeTriggerMode);
        const on = settings.scopeTriggerMode != "off";
        for (const element of this.triggerDetails) {
            setVisible(element, on);
        }
        if (!on) {
            return;
        }

        const traces = model.traces;
        this.sourceChip.setOptions(
            traces.map(trace => ({ value: trace.key, label: trace.name }))
        );
        const source = model.scopeTriggerSource;
        this.sourceChip.setValue(source?.key);
        this.sourceChip.swatch.style.backgroundColor = source?.color ?? "";
        this.sourceChip.select.disabled = traces.length == 0;

        const rising = settings.scopeTriggerEdge == "rising";
        if (this.edgeText.textContent != (rising ? "Rising" : "Falling")) {
            setText(this.edgeText, rising ? "Rising" : "Falling");
            this.edgeIcon.replaceChildren(
                svgIcon(rising ? ICONS.risingEdge : ICONS.fallingEdge, 15)
            );
        }

        // a bit field: its pins, else the level
        const bits = source?.bits ?? false;
        setVisible(this.levelChip, !bits);
        setVisible(this.bitChip.element, bits);
        if (bits && source) {
            const field = model.getTraceCatalog(source)?.field;
            const numBits = field?.bits || 8;
            const pins = Array.from(
                { length: numBits },
                (_, bit) => field?.pinLabels[bit] || `Bit ${bit + 1}`
            );
            this.bitChip.setOptions(
                pins.map((label, bit) => ({ value: bit, label }))
            );
            this.bitChip.setValue(settings.scopeTriggerBit);
        } else {
            this.updateLevel(false);
            setText(this.levelUnit, source ? getTraceUnit(source) : "");
        }

        // the pre-trigger and the time from the start of the window to the
        // trigger
        const capture = model.scopeShownCapture;
        const full = capture
            ? capture.pre + capture.post
            : model.scopeSpan;
        const position = settings.scopeTriggerPosition;
        const percent = Math.round(position * 100);
        if (
            document.activeElement != this.preInput &&
            this.preInput.value != String(percent)
        ) {
            this.preInput.value = String(percent);
        }
        const pre = -position * full;
        setText(this.preTime, "· " + withSign(formatTime(pre), pre, false));
    }

    // the level of the settings, not while it is typed in (unless force)
    private updateLevel(force: boolean) {
        if (!isLiveScopeModel(this.model)) {
            return;
        }
        if (force || document.activeElement != this.levelInput) {
            const text = formatNumber(
                this.model.settings.scopeTriggerLevel,
                5
            );
            if (this.levelInput.value != text) {
                this.levelInput.value = text;
            }
            this.levelInput.style.width = `${Math.max(3, text.length) + 0.5}ch`;
        }
    }

    // also by a timer: "triggered" and "auto" go by the time
    updateTriggerStatus() {
        if (!isLiveScopeModel(this.model)) {
            return;
        }
        const model = this.model;
        const mode = model.settings.scopeTriggerMode;
        const status = model.scopeTriggerStatus;
        let text: string;
        let color: string;
        let title: string;
        if (!model.scopeRunning) {
            text = "Stopped";
            color = "gray";
            title =
                status == "stopped, not triggered"
                    ? "Stopped before a trigger (Run starts it)"
                    : "The scope is stopped (Run starts it)";
        } else if (mode == "off") {
            text = "Running";
            color = "green";
            title = "The samples scroll as they come, the trigger is off";
        } else if (status == "triggered") {
            text = "Triggered";
            color = "green";
            title = "A trigger was found, its window is shown";
        } else if (status == "auto") {
            text = "Auto";
            color = "amber";
            title = "No trigger for a while, the samples scroll";
        } else if (status == "no source") {
            text = "No source";
            color = "gray";
            title = "Add a trace for the trigger";
        } else {
            text = "Armed";
            color = "blue";
            title = "Waiting for a trigger, the window of the last one stays";
        }
        setText(this.statusPill, text);
        if (this.statusPill.title != title) {
            this.statusPill.title = title;
        }
        for (const name of ["green", "amber", "gray", "blue"]) {
            setClass(this.statusPill, name, name == color);
        }
    }

    updateScale() {
        const time = this.scopeCanvas.scale.time;
        setText(
            this.divText,
            time > 0
                ? `${this.history ? formatDuration(time) : formatStep(this.model, time)}/div`
                : ""
        );
        if (this.divSection) {
            // no scale on a logarithmic axis
            setVisible(this.divSection, time > 0);
        }
    }

    updateStatus() {
        const model = this.model;
        const live = isLiveScopeModel(model);
        if (
            !(live || isHistoryScopeModel(model)) ||
            !this.connectionStatus ||
            !this.statusSection
        ) {
            return;
        }
        const status = model.getConnectionStatus();
        setText(this.connectionStatus, status.text);
        setClass(this.connectionStatus, "text-danger", status.error);
        setVisible(this.connectionStatus, status.text != "");
        if (!live) {
            setVisible(this.statusSection, status.text != "");
            return;
        }
        this.samplesError.update(model.samplesError);
        setText(
            this.droppedText,
            `${model.droppedSamples} samples dropped`
        );
        setVisible(this.droppedText, model.droppedSamples > 0);
        setVisible(
            this.statusSection,
            [
                this.droppedText,
                this.connectionStatus,
                this.samplesError.element
            ].some(element => element.style.display != "none")
        );
    }
}

// The sections of the history in the toolbar: the start of the time window,
// its length, back to the newest values, the period of the points drawn; the
// event before and after, the types of events shown. A recording has all of it
// shown first, so no start and no length to choose.
class HistoryToolbarSections {
    elements: HTMLElement[];
    private startInput: HTMLInputElement;
    private rangeChip;
    private newestButton: HTMLButtonElement;
    private resolutionText = h("span", {
        className: "EezStudio_Scope_Muted"
    });

    constructor(
        private model: HistoryScopeModel,
        divText: HTMLElement
    ) {
        this.startInput = h("input", {
            type: "datetime-local",
            step: "1",
            title: "The date and time at the left end of the plot"
        });
        this.startInput.addEventListener("change", () => {
            const time = new Date(this.startInput.value).getTime() / 1000;
            if (isFinite(time)) {
                model.showFrom(time);
            } else {
                this.updateStart(true);
            }
        });
        // typed or chosen: now the time shown again
        this.startInput.addEventListener("blur", () => this.updateStart(true));

        this.rangeChip = createChipSelect<number>(
            "Range",
            "The time shown",
            span => model.setRange(span || undefined)
        );
        this.newestButton = chipButton(
            ICONS.arrowRight,
            "Newest",
            "Show the newest values and follow them",
            () => model.follow()
        );
        const typesButton = chipButton(
            ICONS.eye,
            "Types",
            "The types of events shown",
            () =>
                PopupMenu.show(typesButton, () =>
                    model.eventTypes.map(({ type, label, color }) => {
                        const hidden = model.isEventTypeHidden(type);
                        return {
                            label,
                            color,
                            checked: !hidden,
                            keepOpen: true,
                            onClick: () =>
                                model.setEventTypeHidden(type, !hidden)
                        };
                    })
                )
        );
        this.elements = [
            toolbarSection(
                ...(model.recording
                    ? []
                    : [
                          groupLabel("From"),
                          h(
                              "span",
                              {
                                  className:
                                      "EezStudio_Scope_Chip EezStudio_Scope_InputChip"
                              },
                              this.startInput
                          ),
                          this.rangeChip.element
                      ]),
                this.newestButton,
                divText,
                this.resolutionText
            ),
            toolbarSection(
                groupLabel("Events"),
                ghostButton(
                    ICONS.arrowLeft,
                    "The event before (the one selected, or the last one before the end of the time shown)",
                    () => model.goToEvent(-1)
                ),
                ghostButton(
                    ICONS.arrowRight,
                    "The event after (the one selected, or the first one after the start of the time shown)",
                    () => model.goToEvent(1)
                ),
                typesButton
            )
        ];
    }

    private updateStart(force: boolean) {
        if (!force && document.activeElement == this.startInput) {
            return;
        }
        const { start } = this.model.getTimeWindow();
        const value = formatDateTime(Math.floor(start)).replace(" ", "T");
        if (this.startInput.value != value) {
            this.startInput.value = value;
        }
    }

    update() {
        const model = this.model;
        this.updateStart(false);

        // the ranges to choose, with the one shown if it is another one
        const span = model.scopeViewSpan;
        const options = HISTORY_RANGES.map(range => ({
            value: range,
            label: formatDuration(range)
        }));
        if (span != undefined && !HISTORY_RANGES.includes(span)) {
            options.unshift({ value: span, label: formatDuration(span) });
        }
        this.rangeChip.setOptions([...options, { value: 0, label: "All" }]);
        this.rangeChip.setValue(span ?? 0);

        setClass(this.newestButton, "active", model.isFollowing);
        setVisible(this.newestButton, model.recording?.isRunning !== false);
        const resolution = model.getResolution();
        let text = "";
        if (resolution) {
            const { period, shortest, samples } = resolution;
            const format = (value: number) =>
                samples
                    ? formatRate(+(1 / value).toPrecision(3))
                    : formatDuration(+value.toPrecision(2));
            // the smaller number first
            const [first, last] = samples
                ? [format(period), format(shortest)]
                : [format(shortest), format(period)];
            text =
                (first == last ? first : `${first} – ${last}`) +
                (samples ? "" : " points");
        }
        setText(this.resolutionText, text);
        this.resolutionText.title = resolution
            ? resolution.samples
                ? "Every recorded sample of the time shown is loaded"
                : "A point is the minimum, the maximum and the average of this time"
            : "";
    }
}

////////////////////////////////////////////////////////////////////////////////
// channel cards

interface ChannelCard {
    element: HTMLElement;
    trace: ScopeTrace;
    unit: string;
    mean: HTMLElement | undefined;
    pkpk: HTMLElement | undefined;
    scale: HTMLElement | undefined;
}

// A card per trace: its color, name, unit and where it comes from, the mean,
// the peak to peak and the scale of the window shown, show/hide and a menu
// (trigger source, scale, measurements, spectrum, color, axis side, place,
// remove); then Add channel. A card dragged to another place moves its trace.
export class ScopeChannels {
    element = h("div", { className: "EezStudio_Scope_Channels" });
    private cards: ChannelCard[] = [];
    private key = "";
    private addButton: HTMLButtonElement;
    private dragged: ChannelCard | undefined;

    constructor(
        private model: ScopeModel,
        private scopeCanvas: ScopeCanvas,
        private sidePanel: ScopeSidePanel
    ) {
        this.element.addEventListener("dragover", event => {
            const place = this.getDropPlace(event);
            if (place) {
                event.preventDefault();
                event.dataTransfer!.dropEffect = "move";
            }
            this.showDropPlace(place);
        });
        this.element.addEventListener("dragleave", () =>
            this.showDropPlace(undefined)
        );
        this.element.addEventListener("drop", event => {
            const place = this.getDropPlace(event);
            this.showDropPlace(undefined);
            if (!place) {
                return;
            }
            event.preventDefault();
            const { traces } = this.model;
            const from = traces.indexOf(this.dragged!.trace);
            const to =
                traces.indexOf(place.card.trace) + (place.isAfter ? 1 : 0);
            // (without the one that is moved)
            model.moveTrace(this.dragged!.trace, to > from ? to - 1 : to);
        });
        this.addButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_AddChannel",
                title: "Add a sampled field of a module",
                onclick: () =>
                    PopupMenu.show(this.addButton, () => this.getAddItems())
            },
            svgIcon(ICONS.plus, 16),
            "Add channel"
        );
    }

    update() {
        const model = this.model;
        const traces = model.traces;
        const key = JSON.stringify(
            traces.map(trace => [
                trace.key,
                trace.name,
                trace.details,
                trace.color,
                trace.hidden,
                trace.fieldIndex,
                trace.unit,
                trace.bits,
                getTraceSubtitle(model, trace)
            ])
        );
        if (key == this.key) {
            return;
        }
        this.key = key;
        this.cards = traces.map(trace => this.createCard(trace));
        if (canChangeChannels(model)) {
            this.element.replaceChildren(
                ...this.cards.map(card => card.element),
                this.addButton
            );
        } else {
            this.element.replaceChildren(
                ...this.cards.map(card => card.element)
            );
        }
        this.updateScale();
    }

    // before or after the card nearest to the mouse in its row, not where the
    // dragged one is
    private getDropPlace({ clientX, clientY }: DragEvent) {
        if (!this.dragged) {
            return undefined;
        }
        let nearest:
            | { card: ChannelCard; isAfter: boolean; distance: number }
            | undefined;
        for (const card of this.cards) {
            const { left, right, top, bottom } =
                card.element.getBoundingClientRect();
            const distance = Math.hypot(
                Math.max(left - clientX, 0, clientX - right),
                10 * Math.max(top - clientY, 0, clientY - bottom)
            );
            if (!nearest || distance < nearest.distance) {
                nearest = {
                    card,
                    isAfter: clientX > (left + right) / 2,
                    distance
                };
            }
        }
        return nearest && nearest.card != this.dragged ? nearest : undefined;
    }

    private showDropPlace(
        place: { card: ChannelCard; isAfter: boolean } | undefined
    ) {
        for (const card of this.cards) {
            const isHere = card == place?.card;
            setClass(card.element, "drop-before", isHere && !place!.isAfter);
            setClass(card.element, "drop-after", isHere && place!.isAfter);
        }
    }

    // as wide as the widest values they had, so the cards don't move when
    // the number of digits changes
    updateStats(stats: Map<ScopeTrace, SampleStats | undefined>) {
        const elements: HTMLElement[] = [];
        const texts: string[] = [];
        for (const card of this.cards) {
            if (card.mean && card.pkpk) {
                const traceStats = stats.get(card.trace);
                elements.push(card.mean, card.pkpk);
                texts.push(
                    formatMeasurement(traceStats, "mean", card.unit),
                    formatMeasurement(traceStats, "pkpk", card.unit)
                );
            }
        }
        setTextsKeepWidth(elements, texts);
    }

    // the values of a division of the axes drawn
    updateScale() {
        for (const card of this.cards) {
            if (card.scale) {
                setText(card.scale, this.getScaleText(card) ?? "—");
            }
        }
    }

    // the values of a division of the traces drawn, for a screenshot
    getScaleItems(): ScreenshotItem[] {
        const items: ScreenshotItem[] = [];
        for (const card of this.cards) {
            const value = this.getScaleText(card);
            if (value != undefined) {
                items.push({
                    label: card.trace.name,
                    value,
                    color: card.trace.color,
                    bar: true
                });
            }
        }
        return items;
    }

    // "200 mV/div": of the axis of a trace drawn with values (the integer
    // fields have no scale)
    private getScaleText(card: ChannelCard) {
        if (!card.scale || card.trace.hidden) {
            return undefined;
        }
        const step = this.scopeCanvas.scale.axes.get(getAxisKey(card.trace));
        return step == 0
            ? "log"
            : step != undefined
            ? `${formatNumber(step, 3)}${card.unit ? " " + card.unit : ""}/div`
            : undefined;
    }

    private createCard(trace: ScopeTrace): ChannelCard {
        const model = this.model;
        const unit = getTraceUnit(trace);
        const missing = trace.fieldIndex < 0;
        const analog = !trace.bits && !missing;

        const stat = (label: string, title: string, colored: boolean) => {
            const value = h("span", {
                className: "value",
                style: { color: colored ? trace.color : "" }
            });
            return {
                value,
                element: h(
                    "div",
                    { className: "stat", title },
                    h("span", { className: "label" }, label),
                    value
                )
            };
        };
        const mean = analog
            ? stat("Mean", "The average of the samples measured", true)
            : undefined;
        const pkpk = analog
            ? stat("Pk-Pk", "The highest minus the lowest sample measured", true)
            : undefined;
        const scale = analog
            ? stat("Scale", "The values of a division of the grid", false)
            : undefined;

        const moreButton: HTMLButtonElement = ghostButton(
            ICONS.more,
            "Trigger source, scale, measurements, spectrum, color, axis side, place, remove",
            () =>
                PopupMenu.show(
                    moreButton,
                    menu => this.getCardMenuItems(trace, menu),
                    "left"
                )
        );

        const element = h(
            "div",
            {
                className:
                    "EezStudio_Scope_Card EezStudio_Scope_ChannelCard" +
                    (trace.hidden ? " hidden-trace" : "") +
                    (missing ? " missing" : ""),
                title: missing
                    ? isHistoryScopeModel(model)
                        ? "The history doesn't have this field"
                        : (trace as any).slot == HOST_SLOT
                        ? "The instrument doesn't have this sampled field"
                        : "The module in the slot doesn't have this sampled field"
                    : trace.details
            },
            h("span", {
                className: "bar",
                style: { backgroundColor: trace.color }
            }),
            h(
                "div",
                { className: "title" },
                h(
                    "div",
                    { className: "name" },
                    trace.name,
                    unit ? h("span", { className: "unit" }, `[${unit}]`) : null
                ),
                h(
                    "div",
                    { className: "sub" },
                    getTraceSubtitle(model, trace)
                )
            ),
            mean?.element,
            pkpk?.element,
            scale?.element,
            h(
                "div",
                { className: "buttons" },
                ghostButton(
                    trace.hidden ? ICONS.eyeOff : ICONS.eye,
                    trace.hidden ? "Show the trace" : "Hide the trace",
                    () => model.setTraceHidden(trace, !trace.hidden)
                ),
                moreButton
            )
        );

        const card: ChannelCard = {
            element,
            trace,
            unit,
            mean: mean?.value,
            pkpk: pkpk?.value,
            scale: scale?.value
        };
        element.draggable = model.traces.length > 1;
        element.addEventListener("dragstart", event => {
            this.dragged = card;
            event.dataTransfer!.effectAllowed = "move";
            event.dataTransfer!.setData("text/plain", trace.name);
        });
        element.addEventListener("dragend", () => {
            this.dragged = undefined;
            this.showDropPlace(undefined);
        });
        return card;
    }

    private getCardMenuItems(trace: ScopeTrace, menu: PopupMenu): MenuItem[] {
        const model = this.model;
        const live = isLiveScopeModel(model)
            ? model
            : undefined;
        const unit = getTraceUnit(trace);
        const missing = trace.fieldIndex < 0;
        const analog = !trace.bits && !missing;
        const axisKey = getAxisKey(trace);
        const triggerOn = live
            ? live.settings.scopeTriggerMode != "off"
            : false;
        const items: MenuItem[] = [];

        if (live && !missing) {
            items.push({
                label: "Trigger source",
                icon: ICONS.target,
                checked: triggerOn && live.scopeTriggerSource == trace,
                title: "The trigger on the edges of this trace (Auto if the trigger is off)",
                onClick: () => {
                    live.setScopeTriggerSource(trace.key);
                    if (!triggerOn) {
                        live.setScopeTriggerMode("auto");
                    }
                }
            });
        }
        if (trace.bits && trace.pins.length > 0) {
            items.push({
                label: "Pins",
                icon: ICONS.pins,
                title: "The pins drawn, each in its own lane",
                submenu: () => getPinItems(model, trace)
            });
        }
        if (analog) {
            items.push(
                {
                    label: "Scale…",
                    icon: ICONS.scales,
                    detail: getScaleSummary(model, axisKey, unit),
                    title: "The scale of the axis of this trace in the scales panel",
                    onClick: () => this.sidePanel.focusAxis(axisKey)
                },
                {
                    label: "Measurements",
                    icon: ICONS.list,
                    title: "The measurements of this trace in the measure bar",
                    submenu: () => getMeasurementItems(model, trace)
                },
                {
                    label: "Spectrum",
                    icon: ICONS.spectrum,
                    checked:
                        model.settings.scopeSpectrum.shown &&
                        model.scopeSpectrumSource == trace,
                    title: "The spectrum and the harmonics of this trace under the plot",
                    onClick: () =>
                        model.setScopeSpectrum(
                            model.settings.scopeSpectrum.shown &&
                                model.scopeSpectrumSource == trace
                                ? { shown: false }
                                : { shown: true, source: trace.key }
                        )
                }
            );
        }

        // the color of the field, then the colors to choose from
        const colors = [undefined, ...TRACE_CUSTOM_COLORS];
        const swatches = h(
            "div",
            { className: "EezStudio_Scope_Swatches" },
            ...colors.map(color => {
                const shown = color ?? trace.fieldColor;
                const button = h("button", {
                    type: "button",
                    className:
                        (trace.customColor == color ? "selected" : "") +
                        (color == undefined ? " field-color" : ""),
                    title:
                        color == undefined
                            ? "The color of the field"
                            : "This color, instead of the color of the field",
                    style: { backgroundColor: shown },
                    onclick: () => {
                        model.setTraceColor(trace, color);
                        menu.refresh();
                    }
                });
                // the ring of the selected one
                button.style.setProperty("--swatch-color", shown);
                return button;
            })
        );
        items.push(
            { type: "separator" },
            { type: "header", label: "Color" },
            { type: "custom", element: swatches }
        );

        if (analog) {
            const axes = getAxes(model.traces).filter(
                axis => axis.key != "bits"
            );
            const index = axes.findIndex(axis => axis.key == axisKey);
            const side = createSegmented(
                [
                    { value: "left" as const, label: "Left" },
                    { value: "right" as const, label: "Right" }
                ],
                value => {
                    model.setScopeAxisSide(axisKey, value);
                    menu.refresh();
                },
                "compact"
            );
            side.setValue(
                getAxisSide(model, axisKey, index != -1 ? index : 0)
            );
            items.push({
                type: "custom",
                element: h(
                    "div",
                    {
                        className: "EezStudio_Scope_MenuRow",
                        title: "The side of the axis of this trace (the traces with the same unit share it)"
                    },
                    h("span", null, "Axis side"),
                    side.element
                )
            });
        }

        const place = model.traces.indexOf(trace);
        const lastPlace = model.traces.length - 1;
        if (lastPlace > 0) {
            items.push(
                { type: "separator" },
                {
                    label: "Move left",
                    icon: ICONS.arrowLeft,
                    title: "Before the channel left of it, also by a drag of its card",
                    disabled: place == 0,
                    onClick: () => model.moveTrace(trace, place - 1)
                },
                {
                    label: "Move right",
                    icon: ICONS.arrowRight,
                    title: "After the channel right of it, also by a drag of its card",
                    disabled: place == lastPlace,
                    onClick: () => model.moveTrace(trace, place + 1)
                }
            );
        }

        if (canChangeChannels(model)) {
            items.push(
                { type: "separator" },
                {
                    label: "Remove channel",
                    icon: ICONS.trash,
                    danger: true,
                    onClick: () => model.removeTrace(trace)
                }
            );
        }
        return items;
    }

    // the sampled fields not shown yet, by slot
    private getAddItems(): MenuItem[] {
        if (isHistoryScopeModel(this.model)) {
            return getHistoryFieldItems(this.model);
        }
        if (!isLiveScopeModel(this.model)) {
            return [];
        }
        const model: LiveScopeModel = this.model;
        const traces = model.traces;
        if (traces.length >= model.maxTraces) {
            return [
                {
                    label: `At most ${model.maxTraces} channels`,
                    disabled: true
                }
            ];
        }
        const available = model.sampledFields.filter(
            ({ slot, field }) =>
                !traces.find(
                    trace =>
                        (trace as any).slot == slot &&
                        (trace as any).fieldName == field.name
                )
        );
        if (available.length == 0) {
            return [
                {
                    label: model.instrumentConnected
                        ? "No more sampled fields"
                        : "Not connected",
                    disabled: true
                }
            ];
        }
        const items: MenuItem[] = [];
        let lastSlot = -1;
        for (const { slot, slotFields, field } of available) {
            if (slot != lastSlot) {
                lastSlot = slot;
                if (items.length > 0) {
                    items.push({ type: "separator" });
                }
                items.push({
                    type: "header",
                    label:
                        slot == HOST_SLOT
                            ? model.getSlotName(slot)
                            : `${model.getSlotName(slot)} · ${
                                  slotFields.slotLabel || slotFields.moduleName
                              }`
                });
            }
            items.push({
                label: getListName(getFieldNameParts(slotFields, field)),
                title: field.name,
                onClick: () => model.addTrace(slot, field.name)
            });
        }
        return items;
    }
}

// the recorded fields not shown yet, by module
function getHistoryFieldItems(model: HistoryScopeModel): MenuItem[] {
    if (model.traces.length >= model.maxTraces) {
        return [
            { label: `At most ${model.maxTraces} channels`, disabled: true }
        ];
    }
    const groups = model.getAvailableFields();
    if (groups.length == 0) {
        return [{ label: "No more recorded fields", disabled: true }];
    }
    return groups.flatMap(({ title, fields }, i): MenuItem[] => [
        ...(i > 0 ? [{ type: "separator" as const }] : []),
        { type: "header", label: title },
        ...fields.map(field => ({
            label: field.label,
            title: field.name,
            onClick: () => model.addTrace(field.key)
        }))
    ]);
}

// the item of the measurements help at the end of their menus
const MEASURE_HELP_ITEMS: MenuItem[] = [
    { type: "separator" },
    {
        label: "How the measurements work",
        icon: ICONS.help,
        onClick: () => showMeasureHelp()
    }
];

// the measurements of the trace by their groups (the headers after the
// prefix), checked if in the measure bar; the help at the end
// the pins of a bit field drawn or not (at least one stays), all drawn
function getPinItems(
    model: ScopeModel,
    trace: ScopeTrace
): MenuItem[] {
    const shown = trace.shownPins;
    return [
        { type: "header", label: "Pins drawn" },
        ...trace.pins.map(pin => {
            const checked = shown.includes(pin);
            return {
                label: pin.name,
                checked,
                disabled: checked && shown.length == 1,
                keepOpen: true,
                onClick: () =>
                    model.setTracePinHidden(trace, pin.bit, checked)
            };
        }),
        { type: "separator" },
        {
            label: "Show all pins",
            disabled: shown.length == trace.pins.length,
            keepOpen: true,
            onClick: () => model.showAllTracePins(trace)
        }
    ];
}

function getMeasurementItems(
    model: ScopeModel,
    trace: ScopeTrace,
    prefix: string = ""
): MenuItem[] {
    return [
        ...getMeasurementGroupItems(model, trace, prefix),
        ...MEASURE_HELP_ITEMS
    ];
}

function getMeasurementGroupItems(
    model: ScopeModel,
    trace: ScopeTrace,
    prefix: string
): MenuItem[] {
    const xAxis = getXAxis(model);
    return MEASUREMENT_GROUPS.flatMap(({ group, label }) => {
        const measurements = MEASUREMENTS.filter(
            measurement =>
                measurement.group == group &&
                isMeasurable(measurement.kind, xAxis)
        );
        return measurements.length == 0
            ? []
            : [
                  {
                      type: "header" as const,
                      label: prefix ? `${prefix} · ${label}` : label
                  },
                  ...measurements.map(measurement => ({
                      label: measurement.label,
                      title: measurement.title,
                      checked: trace.measurements.includes(measurement.kind),
                      keepOpen: true,
                      onClick: () =>
                          toggleMeasurement(model, trace, measurement.kind)
                  }))
              ];
    });
}

function getShownMeasurements(trace: ScopeTrace, xAxis: ScopeXAxis) {
    return trace.measurements.filter(kind => isMeasurable(kind, xAxis));
}

function toggleMeasurement(
    model: ScopeModel,
    trace: ScopeTrace,
    kind: MeasurementKind
) {
    const measurements = trace.measurements.includes(kind)
        ? trace.measurements.filter(other => other != kind)
        : // in the order of MEASUREMENTS
          MEASUREMENTS.map(measurement => measurement.kind).filter(
              other => other == kind || trace.measurements.includes(other)
          );
    model.setTraceMeasurements(trace, measurements);
}

////////////////////////////////////////////////////////////////////////////////
// scales panel

interface AxisRow {
    axis: Axis;
    section: HTMLElement;
    mode: ReturnType<typeof createSegmented<ScopeAxisMode>>;
    min: HTMLInputElement;
    max: HTMLInputElement;
    includeZero: ReturnType<typeof checkbox>;
    restart: HTMLButtonElement;
    note: HTMLElement;
}

// The scales of the Y axes (the mode, the range, 0 always in it), a plot for
// each unit, the axes on one grid, the time zoom, the size of the marker
// readouts, the colors.
export class ScopeSidePanel {
    element: HTMLDivElement;
    private axesElement = h("div");
    private axesKey = "";
    private axisRows = new Map<string, AxisRow>();
    private unitLanes;
    private align;
    private timeText = h("span", { className: "EezStudio_Scope_Muted" });
    private showAllButton: HTMLButtonElement;
    private readoutSize;
    private channelColorsTitle: HTMLElement;
    private channelColors;
    private flashTimer: any;

    constructor(
        private model: ScopeModel,
        private scopeCanvas: ScopeCanvas
    ) {
        this.unitLanes = checkbox(
            "A plot for each unit",
            "The channels of each unit in their own plot, one under the other, instead of all of them in one plot",
            () => model.setScopeUnitLanes(this.unitLanes.input.checked)
        );

        this.align = checkbox(
            "Align secondary axis to grid",
            "The ticks of the other axes on the grid of the first axis (their scale fits it), not a fixed scale",
            () => model.setScopeAlignAxes(this.align.input.checked)
        );

        this.showAllButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_Chip small",
                onclick: () =>
                    model.setScopeView(undefined, undefined)
            },
            "Show all"
        );

        this.readoutSize = createSegmented(
            READOUT_SIZES.map((size, i) => ({
                value: size.value,
                label: READOUT_SIZE_NAMES[i] ?? size.label,
                title: size.label
            })),
            size => model.setScopeReadoutSize(size)
        );

        this.channelColors = checkbox(
            "Channel colors",
            "Use the instrument channel colors instead of the colors of the fields",
            () =>
                model.setScopeChannelColors(
                    this.channelColors.input.checked
                )
        );

        this.element = h(
            "div",
            { className: "EezStudio_Scope_Card EezStudio_Scope_ScopeSide" },
            h(
                "div",
                { className: "header" },
                h("span", null, "Scales & display"),
                ghostButton(ICONS.close, "Close", () =>
                    model.setScopeShowOptions(false)
                )
            ),
            this.axesElement,
            h("div", { className: "divider" }),
            h(
                "div",
                { className: "sectionTitle" },
                getXAxis(model).isTime ? "Time" : "X axis"
            ),
            h(
                "div",
                { className: "EezStudio_Scope_SideRow" },
                this.timeText,
                this.showAllButton
            ),
            h(
                "div",
                {
                    className: "sectionTitle",
                    title: "The size of the values of the markers strip and of the marker tags in the plot, of the values at the mouse"
                },
                "Marker readout size"
            ),
            this.readoutSize.element,
            (this.channelColorsTitle = h(
                "div",
                { className: "sectionTitle" },
                "Colors"
            )),
            this.channelColors.element,
            h(
                "button",
                {
                    type: "button",
                    className: "EezStudio_Scope_LinkButton",
                    onclick: () => showShortcuts()
                },
                svgIcon(ICONS.help, 14),
                "Mouse & keyboard shortcuts"
            )
        );
    }

    update() {
        const model = this.model;
        const settings = model.settings;
        setVisible(this.element, settings.scopeShowOptions);
        if (!settings.scopeShowOptions) {
            return;
        }

        // a section per axis of values, also of the hidden traces (the pins
        // of the bit fields are in lanes, without a scale)
        const allAxes = getAxes(model.traces, true);
        const axes = allAxes.filter(axis => axis.key != "bits");
        const axesKey = JSON.stringify(
            allAxes.map(axis => [
                axis.key,
                axis.traces.map(trace => [trace.key, trace.name, trace.color])
            ])
        );
        if (axesKey != this.axesKey) {
            this.axesKey = axesKey;
            this.axisRows.clear();
            // the option of the axes after them
            this.axesElement.replaceChildren(
                ...axes.map(axis => this.createAxisSection(axis)),
                this.unitLanes.element,
                this.align.element
            );
            if (axes.length == 0) {
                this.axesElement.append(
                    h(
                        "div",
                        { className: "EezStudio_Scope_Muted mb-2" },
                        allAxes.length > 0
                            ? "The digital inputs have no scale, each pin is in its own lane. The scales of the values are here when there are analog channels."
                            : "The scales of the values are here when there are channels."
                    )
                );
            }
        }
        this.updateAxisRows();

        this.unitLanes.input.checked = settings.scopeUnitLanes;
        setVisible(this.unitLanes.element, axes.length > 1);
        this.align.input.checked = settings.scopeAlignAxes;
        setVisible(
            this.align.element,
            axes.length > 1 && !settings.scopeUnitLanes && !model.isLogarithmicY
        );

        // time
        const full = model.scopeSpan;
        const viewSpan = model.scopeViewSpan;
        const format = (span: number) =>
            isHistoryScopeModel(model)
                ? formatDuration(span)
                : formatStep(model, span);
        setText(
            this.timeText,
            viewSpan == undefined
                ? `Showing whole span · ${format(full)}`
                : viewSpan >= full * 0.999
                  ? `Moved · whole span ${format(full)}`
                  : `Zoomed · ${format(viewSpan)} of ${format(full)}`
        );
        this.showAllButton.disabled = viewSpan == undefined;

        this.readoutSize.setValue(settings.scopeReadoutSize);
        const showChannelColors =
            model.supportsChannelColors !== false;
        setVisible(this.channelColorsTitle, showChannelColors);
        setVisible(this.channelColors.element, showChannelColors);
        this.channelColors.input.checked = settings.scopeChannelColors;
    }

    // the values of the sections, the ranges of the auto axes as drawn
    updateAxisRows() {
        for (const [key, row] of this.axisRows) {
            const settings = this.model.getScopeAxis(key);
            row.mode.setValue(settings.mode);
            const range =
                settings.mode == "fixed"
                    ? settings
                    : this.scopeCanvas.getAxisRange(key);
            for (const [input, value] of [
                [row.min, range?.min],
                [row.max, range?.max]
            ] as [HTMLInputElement, number | undefined][]) {
                if (document.activeElement != input) {
                    input.value =
                        value != undefined ? formatNumber(value, 6) : "";
                    setClass(input, "is-invalid", false);
                }
            }
            // full range: auto if it isn't known
            const fullKnown = getFullRange(row.axis) != undefined;
            const auto =
                settings.mode == "auto" ||
                settings.mode == "grow" ||
                (settings.mode == "full" && !fullKnown);
            row.includeZero.input.checked = settings.includeZero;
            row.includeZero.input.disabled = !auto;
            setVisible(row.includeZero.element, !this.model.isLogarithmicY);
            setVisible(row.restart, settings.mode == "grow");
            setVisible(row.note, settings.mode == "full" && !fullKnown);
        }
    }

    // the panel open, the section of the axis in view and highlighted
    focusAxis(key: string) {
        this.model.setScopeShowOptions(true);
        this.update();
        const row = this.axisRows.get(key);
        if (!row) {
            return;
        }
        row.section.scrollIntoView({ block: "nearest" });
        for (const other of this.axisRows.values()) {
            setClass(other.section, "flash", other == row);
        }
        clearTimeout(this.flashTimer);
        this.flashTimer = setTimeout(
            () => setClass(row.section, "flash", false),
            FLASH_TIME
        );
    }

    private createAxisSection(axis: Axis) {
        const model = this.model;
        const key = axis.key;

        const mode = createSegmented<ScopeAxisMode>(AXIS_MODES, mode => {
            if (mode == "fixed") {
                // the range typed in last, or the range shown now
                const settings = model.getScopeAxis(key);
                const range =
                    settings.enteredMin != undefined &&
                    settings.enteredMax != undefined
                        ? {
                              min: settings.enteredMin,
                              max: settings.enteredMax
                          }
                        : this.scopeCanvas.getAxisRange(key);
                model.setScopeAxis(key, {
                    mode,
                    ...(range ?? {})
                });
            } else {
                if (mode == "grow") {
                    this.scopeCanvas.restartGrow(key);
                }
                model.setScopeAxis(key, { mode });
            }
        });

        // a value typed in fixes the scale
        const onRangeChange = () => {
            const min = parseFloat(minInput.value);
            const max = parseFloat(maxInput.value);
            const valid =
                isFinite(min) &&
                isFinite(max) &&
                min < max &&
                (min > 0 || !model.isLogarithmicY);
            setClass(minInput, "is-invalid", !valid);
            setClass(maxInput, "is-invalid", !valid);
            if (valid) {
                // remembered for Fixed
                model.setScopeAxis(key, {
                    mode: "fixed",
                    min,
                    max,
                    enteredMin: min,
                    enteredMax: max
                });
            }
        };
        const createRangeInput = (title: string) =>
            h("input", {
                className: "form-control form-control-sm",
                title,
                spellcheck: false,
                onchange: onRangeChange,
                onkeydown: (event: KeyboardEvent) => {
                    if (event.key == "Enter") {
                        onRangeChange();
                    }
                }
            });
        const minInput = createRangeInput(
            "The lowest value shown, typing a value fixes the scale"
        );
        const maxInput = createRangeInput(
            "The highest value shown, typing a value fixes the scale"
        );

        const includeZero = checkbox(
            "Always include 0",
            "The auto scales always show the value 0",
            () =>
                model.setScopeAxis(key, {
                    includeZero: includeZero.input.checked
                })
        );

        const restart = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_LinkButton",
                title: "Fit the values shown now and grow from there",
                onclick: () => this.scopeCanvas.restartGrow(key)
            },
            "Restart"
        );

        const note = h(
            "div",
            { className: "EezStudio_Scope_Muted small" },
            "No full range received yet, shown as Auto"
        );

        const section = h(
            "div",
            { className: "EezStudio_Scope_AxisSection" },
            h(
                "div",
                {
                    className: "sectionTitle",
                    title: axis.traces.map(trace => trace.name).join(", ")
                },
                ...axis.traces.map(trace =>
                    h("span", {
                        className: "swatch",
                        style: { backgroundColor: trace.color }
                    })
                ),
                h("span", null, getAxisName(axis)),
                restart
            ),
            mode.element,
            h(
                "div",
                { className: "EezStudio_Scope_RangeInputs" },
                h("label", null, h("span", null, "Min"), minInput),
                h("label", null, h("span", null, "Max"), maxInput)
            ),
            note,
            includeZero.element
        );

        this.axisRows.set(key, {
            axis,
            section,
            mode,
            min: minInput,
            max: maxInput,
            includeZero,
            restart,
            note
        });
        return section;
    }
}

////////////////////////////////////////////////////////////////////////////////
// markers strip

// what the values of the markers strip are made from, for the samples shown
// now: the positions of the markers (the X markers relative to the time
// labels), the times of the X markers, the sample of a trace at a time
interface MarkerValues {
    x1: number;
    x2: number;
    y1: number;
    y2: number;
    time1: number;
    time2: number;
    valueAt: (trace: ScopeTrace, time: number) => number;
}

interface MarkerItem {
    value: HTMLElement;
    text: (values: MarkerValues) => string;
}

// The values of the markers shown. The X markers: their times, the time
// between them and its frequency, the samples of each channel shown at them
// and their difference (not of a bit field), the slope of the channel of
// the Y markers between them. The channel of the Y markers (chosen here),
// the Y markers and their difference.
export class ScopeMarkerBar {
    element: HTMLDivElement;
    private itemsElement = h("div", { className: "items" });
    private items: MarkerItem[] = [];
    private key = "";
    private traceChip: HTMLButtonElement;
    private traceSwatch = h("span", { className: "swatch" });
    private traceName = h("span", { className: "value" });

    constructor(
        private model: ScopeModel,
        private scopeCanvas: ScopeCanvas
    ) {
        this.traceChip = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_Chip",
                title: "The channel the Y markers measure, also of the slope between the X markers",
                onclick: () =>
                    PopupMenu.show(this.traceChip, () => this.getTraceItems())
            },
            h("span", { className: "prefix" }, "Y on"),
            this.traceSwatch,
            this.traceName,
            svgIcon(ICONS.chevronDown, 14)
        );
        this.element = h(
            "div",
            {
                className:
                    "EezStudio_Scope_Card EezStudio_Scope_MeasureBar EezStudio_Scope_MarkerBar"
            },
            h(
                "span",
                { className: "EezStudio_Scope_MeasureTitle" },
                h(
                    "span",
                    {
                        className: "EezStudio_Scope_GroupLabel",
                        title: "The values at the markers"
                    },
                    "Markers"
                ),
                markerHelpButton(model)
            ),
            this.itemsElement
        );
    }

    update() {
        const model = this.model;
        const settings = model.settings;
        const shown = settings.scopeMarkersX || settings.scopeMarkersY;
        setVisible(this.element, shown);
        if (!shown) {
            return;
        }
        // the marker readout size
        this.element.style.setProperty(
            "--scope-marker-value-size",
            `${settings.scopeReadoutSize - 1}px`
        );

        const markerTrace = model.scopeMarkerTrace;
        const traces = model.traces.filter(
            trace => !trace.hidden && trace.fieldIndex >= 0
        );
        // the readout size too: new values, their widths for the new size
        const key = JSON.stringify([
            settings.scopeMarkersX,
            settings.scopeMarkersY,
            settings.scopeReadoutSize,
            [traces, markerTrace ? [markerTrace] : []].flatMap(list =>
                list.map(trace => [
                    trace.key,
                    trace.name,
                    trace.color,
                    trace.unit,
                    trace.bits,
                    trace.shownPins.map(pin => pin.name)
                ])
            )
        ]);
        if (key != this.key) {
            this.key = key;
            this.build(traces, markerTrace);
        }
        this.updateValues();
    }

    private build(traces: ScopeTrace[], markerTrace: ScopeTrace | undefined) {
        const model = this.model;
        const settings = model.settings;
        const xAxis = getXAxis(model);
        this.items = [];
        const elements: HTMLElement[] = [];
        const add = (
            label: string,
            title: string,
            color: string,
            text: (values: MarkerValues) => string
        ) => {
            const value = h("span", { className: "value", style: { color } });
            this.items.push({ value, text });
            elements.push(
                h(
                    "div",
                    { className: "item", title },
                    h("span", { className: "label" }, label),
                    value
                )
            );
        };

        if (settings.scopeMarkersX) {
            const what = xAxis.isTime ? "time" : "value";
            add("X1", `The ${what} of the marker X1`, "", values =>
                this.scopeCanvas.formatTimePosition(values.x1)
            );
            add("X2", `The ${what} of the marker X2`, "", values =>
                this.scopeCanvas.formatTimePosition(values.x2)
            );
            add("ΔX", "X2 − X1", "", values =>
                this.scopeCanvas.formatMarkerDistance(values.x1, values.x2)
            );
            if (xAxis.isTime) {
                add(
                    "1/ΔX",
                    "The frequency of a period from X1 to X2",
                    "",
                    values =>
                        Math.abs(values.x2 - values.x1) > 0
                            ? formatFrequency(
                                  1 / Math.abs(values.x2 - values.x1)
                              )
                            : "—"
                );
            }
            for (const trace of traces) {
                const unit = getTraceUnit(trace);
                // a bit field: its pins drawn, in their order
                const pins = trace.shownPins;
                if (trace.bits && pins.length == 0) {
                    continue;
                }
                const format = (value: number, sign: boolean) =>
                    trace.bits
                        ? formatPinStates(value, pins)
                        : formatMarkerValue(value, unit, sign);
                const sampleTitle = (marker: string) =>
                    trace.bits
                        ? `The pins of ${trace.name} at ${marker}: ` +
                          pins.map(pin => pin.name).join(", ") +
                          " (1 high, 0 low)"
                        : `The sample of ${trace.name} at ${marker}`;
                add(
                    `${trace.name} @ X1`,
                    sampleTitle("X1"),
                    trace.color,
                    values => format(values.valueAt(trace, values.time1), false)
                );
                add(
                    `${trace.name} @ X2`,
                    sampleTitle("X2"),
                    trace.color,
                    values => format(values.valueAt(trace, values.time2), false)
                );
                if (!trace.bits) {
                    add(
                        `Δ${trace.name}`,
                        `${trace.name} @ X2 − ${trace.name} @ X1`,
                        trace.color,
                        values =>
                            format(
                                values.valueAt(trace, values.time2) -
                                    values.valueAt(trace, values.time1),
                                true
                            )
                    );
                }
            }
            if (markerTrace) {
                const unit = getTraceUnit(markerTrace);
                add(
                    "Slope",
                    `Δ${markerTrace.name} / ΔX, of the channel of the Y markers`,
                    markerTrace.color,
                    values =>
                        formatSlope(
                            (values.valueAt(markerTrace, values.time2) -
                                values.valueAt(markerTrace, values.time1)) /
                                (getXValue(xAxis, values.x2) -
                                    getXValue(xAxis, values.x1)),
                            unit,
                            xAxis
                        )
                );
            }
        }

        if (markerTrace) {
            this.traceSwatch.style.backgroundColor = markerTrace.color;
            setText(this.traceName, markerTrace.name);
            elements.push(this.traceChip);
            if (settings.scopeMarkersY) {
                const unit = getTraceUnit(markerTrace);
                const name = markerTrace.name;
                add(
                    "Y1",
                    `The marker Y1 (${name})`,
                    markerTrace.color,
                    values => formatMarkerValue(values.y1, unit)
                );
                add(
                    "Y2",
                    `The marker Y2 (${name})`,
                    markerTrace.color,
                    values => formatMarkerValue(values.y2, unit)
                );
                add("ΔY", "Y2 − Y1", markerTrace.color, values =>
                    formatMarkerValue(values.y2 - values.y1, unit, true)
                );
            }
        } else if (settings.scopeMarkersY) {
            elements.push(
                h(
                    "span",
                    { className: "EezStudio_Scope_Muted" },
                    "The Y markers measure a channel with values: add one."
                )
            );
        }

        this.itemsElement.replaceChildren(...elements);
    }

    // also by a timer: the samples move under the markers
    updateValues() {
        if (this.items.length == 0 || this.element.style.display == "none") {
            return;
        }
        const model = this.model;
        const capture = isLiveScopeModel(model)
            ? model.scopeShownCapture
            : undefined;
        const ref = this.scopeCanvas.getTimeWindow(capture).ref;
        const positions = model.settings.scopeMarkerPositions;
        const values: MarkerValues = {
            ...positions,
            time1: ref + positions.x1,
            time2: ref + positions.x2,
            valueAt: (trace, time) =>
                this.scopeCanvas
                    .bufferOf(trace, capture)
                    .getSampleAt(time, trace.bits)?.value ?? NaN
        };
        setTextsKeepWidth(
            this.items.map(item => item.value),
            this.items.map(item => item.text(values))
        );
    }

    // the analog channels, the one of the Y markers checked
    private getTraceItems(): MenuItem[] {
        const model = this.model;
        const traces = model.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
        const current = model.scopeMarkerTrace;
        return [
            { type: "header", label: "Y markers measure" },
            ...traces.map(trace => {
                const unit = getTraceUnit(trace);
                return {
                    label: unit ? `${trace.name} [${unit}]` : trace.name,
                    color: trace.color,
                    description: getTraceSubtitle(model, trace),
                    checked: trace == current,
                    onClick: () =>
                        model.setScopeMarkerTrace(trace.key)
                };
            }),
            { type: "separator" },
            {
                type: "custom",
                element: h(
                    "div",
                    { className: "EezStudio_Scope_MenuNote" },
                    "Y1 and Y2 keep their values in the new channel's units."
                )
            }
        ];
    }
}

////////////////////////////////////////////////////////////////////////////////
// measure bar

interface MeasureItem {
    trace: ScopeTrace;
    kind: MeasurementKind;
    unit: string;
    value: HTMLElement;
}

// The measurements chosen for the traces (in the channel menu or here), of
// the window shown or of its part between the X markers.
export class ScopeMeasureBar {
    element: HTMLDivElement;
    private itemsElement = h("div", { className: "items" });
    private items: MeasureItem[] = [];
    private key = "";
    private addButton: HTMLButtonElement;
    private markersButton: HTMLButtonElement;

    constructor(
        private model: ScopeModel,
        scopeCanvas: ScopeCanvas
    ) {
        this.markersButton = chipButton(
            ICONS.markersX,
            "Between markers",
            "The measurements and the spectrum are of the samples between the X markers, else of all the samples shown",
            () => {
                const isOn = this.isBetweenMarkers;
                model.setScopeMeasureMarkers(!isOn);
                if (!isOn && !model.settings.scopeMarkersX) {
                    scopeCanvas.setMarkersShown("x", true);
                }
            }
        );
        this.addButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_Scope_Chip",
                title: "Add a measurement of a channel",
                onclick: () =>
                    PopupMenu.show(
                        this.addButton,
                        () => this.getAddItems(),
                        "right"
                    )
            },
            svgIcon(ICONS.plus, 15),
            "Measurement"
        );
        this.element = h(
            "div",
            {
                className: "EezStudio_Scope_Card EezStudio_Scope_MeasureBar"
            },
            h(
                "span",
                { className: "EezStudio_Scope_MeasureTitle" },
                h(
                    "span",
                    {
                        className: "EezStudio_Scope_GroupLabel",
                        title: "The measurements of the samples shown, or between the X markers"
                    },
                    "Measure"
                ),
                h(
                    "button",
                    {
                        type: "button",
                        className:
                            "EezStudio_Scope_GhostButton EezStudio_Scope_HelpButton",
                        title: "How the measurements work",
                        onclick: () => showMeasureHelp()
                    },
                    svgIcon(ICONS.help, 16)
                )
            ),
            this.itemsElement,
            this.markersButton,
            this.addButton
        );
    }

    private get isBetweenMarkers() {
        const { scopeMeasureMarkers, scopeMarkersX } = this.model.settings;
        return scopeMeasureMarkers && scopeMarkersX;
    }

    private get analogTraces() {
        return this.model.traces.filter(
            trace => !trace.bits && trace.fieldIndex >= 0
        );
    }

    update() {
        setClass(this.markersButton, "active", this.isBetweenMarkers);
        const traces = this.analogTraces;
        const key = JSON.stringify(
            traces.map(trace => [
                trace.key,
                trace.name,
                trace.color,
                trace.unit,
                trace.measurements
            ])
        );
        if (key == this.key) {
            return;
        }
        this.key = key;

        this.items = [];
        const xAxis = getXAxis(this.model);
        for (const trace of traces) {
            for (const kind of getShownMeasurements(trace, xAxis)) {
                this.items.push({
                    trace,
                    kind,
                    unit: getTraceUnit(trace),
                    value: h("span", {
                        className: "value",
                        style: { color: trace.color }
                    })
                });
            }
        }

        if (this.items.length == 0) {
            this.itemsElement.replaceChildren(
                h(
                    "span",
                    { className: "EezStudio_Scope_Muted" },
                    traces.length > 0
                        ? "Add the measurements of the channels: RMS, max, min, frequency…"
                        : "The measurements of the channels are here."
                )
            );
            return;
        }
        this.itemsElement.replaceChildren(
            ...this.items.map(item =>
                h(
                    "div",
                    {
                        className: "item",
                        title: getMeasurement(item.kind).title
                    },
                    h(
                        "span",
                        { className: "label" },
                        `${item.trace.name} ${getMeasurement(item.kind).label}`
                    ),
                    item.value,
                    h(
                        "button",
                        {
                            type: "button",
                            className: "remove",
                            title: "Remove the measurement",
                            onclick: () =>
                                toggleMeasurement(
                                    this.model,
                                    item.trace,
                                    item.kind
                                )
                        },
                        svgIcon(ICONS.close, 10, 2.5)
                    )
                )
            )
        );
    }

    updateStats(stats: Map<ScopeTrace, SampleStats | undefined>) {
        setTextsKeepWidth(
            this.items.map(item => item.value),
            this.items.map(item =>
                formatMeasurement(stats.get(item.trace), item.kind, item.unit)
            )
        );
    }

    // the measurements as in the bar, for a screenshot
    getScreenshotItems(
        stats: Map<ScopeTrace, SampleStats | undefined>
    ): ScreenshotItem[] {
        return this.items.map(item => ({
            label: `${item.trace.name} ${getMeasurement(item.kind).label}`,
            value: formatMeasurement(
                stats.get(item.trace),
                item.kind,
                item.unit
            ),
            color: item.trace.color
        }));
    }

    // a trace: its measurements; more: a submenu per trace
    private getAddItems(): MenuItem[] {
        const model = this.model;
        const traces = this.analogTraces;
        if (traces.length == 0) {
            return [
                { label: "No channels with values", disabled: true },
                ...MEASURE_HELP_ITEMS
            ];
        }
        if (traces.length == 1) {
            return getMeasurementItems(
                model,
                traces[0],
                traces[0].name
            );
        }
        return [
            ...traces.map(trace => {
                const { length } = getShownMeasurements(
                    trace,
                    getXAxis(model)
                );
                return {
                    label: trace.name,
                    color: trace.color,
                    detail: length > 0 ? String(length) : undefined,
                    submenu: () => getMeasurementGroupItems(model, trace, "")
                };
            }),
            ...MEASURE_HELP_ITEMS
        ];
    }
}
