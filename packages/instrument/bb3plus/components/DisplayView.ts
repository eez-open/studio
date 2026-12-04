// The display of BB3+ (Display in the navigation) and its front panel
// controls (display-screen.ts), as big as the view or 1 or 2 view pixels for
// a pixel of BB3+. BB3+ sends its display while it is shown.
//
// Record GIF (toolbar) records the frames drawn as an animated GIF
// (display-recorder.ts). At the stop (also when the view is hidden) a dialog
// shows it and saves it to a file or to the instrument history, or discards
// it.

import { clipboard, nativeImage } from "electron";
import { dialog, getCurrentWindow } from "@electron/remote";
import fs from "fs";

import * as notification from "eez-studio-ui/notification";
import { activityLogStore, log } from "instrument/window/history/activity-log";

import {
    BB3PlusInstrument,
    DISPLAY_FPS_CHOICES,
    DISPLAY_ZOOMS,
    DisplayZoom
} from "instrument/bb3plus/BB3PlusInstrument";
import { DisplayRecorder } from "instrument/bb3plus/display-recorder";
import type { DisplayRect } from "instrument/bb3plus/display-model";
import {
    h,
    setText,
    setClass,
    svgIcon,
    ICONS,
    BB3PlusView,
    PushStatus,
    ErrorText,
    showModal
} from "instrument/bb3plus/components/dom";
import {
    toolbarCard,
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    createChipSelect
} from "instrument/bb3plus/components/toolbar";
import { DisplayScreen } from "instrument/bb3plus/components/display-screen";

// the GIF recording stops by itself after this long or this big
const MAX_RECORDING_SECONDS = 600;
const MAX_RECORDING_BYTES = 100 * 1000 * 1000;

// "1.2 MB"
function formatBytes(bytes: number) {
    if (bytes < 1000000) {
        return `${Math.max(1, Math.round(bytes / 1000))} kB`;
    }
    return `${(bytes / 1000000).toFixed(1)} MB`;
}

// "1:05"
function formatDuration(seconds: number) {
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

// a finished recording (fileName: the default name, without .gif)
interface Recording {
    seconds: number;
    frames: number;
    data: Buffer;
    fileName: string;
}

// "5.1 s, 42 frames" (and the size)
function describeRecording(recording: Recording, withSize: boolean = true) {
    const parts = [
        `${recording.seconds.toFixed(1)} s`,
        `${recording.frames} frame${recording.frames == 1 ? "" : "s"}`
    ];
    if (withSize) {
        parts.push(formatBytes(recording.data.length));
    }
    return parts.join(withSize ? " · " : ", ");
}

// "2026-12-01 17.05.12", for a file name
function formatFileTime(date: Date) {
    const two = (value: number) => String(value).padStart(2, "0");
    return (
        `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ` +
        `${two(date.getHours())}.${two(date.getMinutes())}.${two(date.getSeconds())}`
    );
}

// "85 kB/s"
function formatRate(bytesPerSecond: number) {
    if (bytesPerSecond < 1000) {
        return `${Math.round(bytesPerSecond)} B/s`;
    }
    if (bytesPerSecond < 1000000) {
        return `${Math.round(bytesPerSecond / 1000)} kB/s`;
    }
    return `${(bytesPerSecond / 1000000).toFixed(1)} MB/s`;
}

export class DisplayView extends BB3PlusView {
    private zoomButtons: { zoom: DisplayZoom; element: HTMLElement }[] = [];
    private fpsChip;
    private statsText = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private pushStatus: PushStatus;
    private displayError = new ErrorText();
    private inputError = new ErrorText();
    private frameError = new ErrorText();

    private screen: DisplayScreen;
    private body: HTMLElement;
    private viewOnlyButton: HTMLElement;
    private recordButton: HTMLButtonElement;
    private recordIcon = h("span", { className: "icon" });
    private recordLabel = h("span");

    // the GIF recording (Record GIF), the timer of its time in the button
    private recorder: DisplayRecorder | undefined;
    private recordTimer: any;

    private statsTimer: any;
    private lastStats = { time: 0, frames: 0, bytes: 0 };

    constructor(bb3PlusInstrument: BB3PlusInstrument) {
        super(bb3PlusInstrument);
        this.element.classList.add(
            "EezStudio_BB3Plus_Page",
            "EezStudio_BB3Plus_DisplayView"
        );

        // toolbar

        for (const zoom of DISPLAY_ZOOMS) {
            this.zoomButtons.push({
                zoom: zoom.value,
                element: h(
                    "button",
                    {
                        type: "button",
                        className: "EezStudio_BB3Plus_Chip",
                        title:
                            zoom.value == "fit"
                                ? "As big as the view"
                                : `${zoom.value} view pixel${
                                      zoom.value == "1" ? "" : "s"
                                  } for a pixel of BB3+`,
                        onclick: () =>
                            bb3PlusInstrument.setDisplayZoom(zoom.value)
                    },
                    zoom.label
                )
            });
        }

        this.fpsChip = createChipSelect<number>(
            "Up to",
            "BB3+ sends at most this many frames per second, fewer when the display doesn't change or the connection is slow",
            fps => bb3PlusInstrument.setDisplayFps(fps)
        );
        this.fpsChip.setOptions(
            DISPLAY_FPS_CHOICES.map(fps => ({
                value: fps,
                label: `${fps} frames/s`
            }))
        );

        this.pushStatus = new PushStatus(bb3PlusInstrument);

        this.viewOnlyButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_BB3Plus_Chip",
                title: "Show the display only: the mouse and the buttons don't go to BB3+",
                onclick: () => {
                    this.screen.releaseAll();
                    bb3PlusInstrument.setDisplayViewOnly(
                        !bb3PlusInstrument.settings.displayViewOnly
                    );
                }
            },
            svgIcon(ICONS.eye, 15),
            "View only"
        );

        this.recordButton = h(
            "button",
            {
                type: "button",
                className:
                    "EezStudio_BB3Plus_Chip EezStudio_BB3Plus_RecordButton",
                onclick: () => this.toggleRecording()
            },
            this.recordIcon,
            this.recordLabel
        );

        // the display with the controls

        this.screen = new DisplayScreen(bb3PlusInstrument, {
            space: () => ({
                width: this.body.clientWidth,
                height: this.body.clientHeight
            }),
            zoom: () => {
                const zoom = bb3PlusInstrument.settings.displayZoom;
                return zoom == "fit" ? "fit" : Number(zoom);
            },
            onViewingChanged: viewing => {
                if (viewing) {
                    this.startStats();
                } else {
                    this.stopStats();
                }
            },
            onFrame: rects => this.recordFrame(rects)
        });
        this.screen.panel.classList.add("EezStudio_BB3Plus_Card");
        this.body = h(
            "div",
            { className: "EezStudio_BB3Plus_DisplayBody" },
            this.screen.panel
        );

        this.element.append(
            toolbarCard(
                toolbarSection(
                    groupLabel("Size"),
                    h(
                        "span",
                        { className: "EezStudio_BB3Plus_ToggleGroup" },
                        ...this.zoomButtons.map(button => button.element)
                    )
                ),
                toolbarSection(groupLabel("Frames"), this.fpsChip.element),
                toolbarSection(this.viewOnlyButton),
                toolbarSection(
                    ghostButton(
                        ICONS.camera,
                        "Add a screenshot of the display to the history",
                        () => this.addScreenshotToHistory()
                    ),
                    ghostButton(
                        ICONS.copy,
                        "Copy a screenshot of the display to the clipboard",
                        () => this.copyScreenshot()
                    ),
                    this.recordButton
                ),
                toolbarSection(this.statsText),
                toolbarStatusSection(
                    this.pushStatus.element,
                    this.displayError.element,
                    this.inputError.element,
                    this.frameError.element
                )
            ),
            this.body
        );

        const resizeObserver = new ResizeObserver(() =>
            this.screen.updateSize()
        );
        resizeObserver.observe(this.body);
        this.addDisposer(() => resizeObserver.disconnect());

        this.listen(["display"], () => {
            this.screen.scheduleDraw();
            this.update();
        });
        this.listen(["status"], () => this.update());
        this.update();
    }

    ////////////////////////////////////////////////////////////////////////////
    // subscription, update

    protected onVisibleChanged(visible: boolean) {
        if (!visible) {
            // no frames while hidden: the recording ends
            this.stopRecording();
        }
        this.screen.setShown(visible);
    }

    destroy() {
        this.stopRecording(false);
        this.screen.destroy();
        this.stopStats();
        super.destroy();
    }

    private update() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const { settings, display } = bb3PlusInstrument;

        for (const button of this.zoomButtons) {
            setClass(
                button.element,
                "active",
                button.zoom == settings.displayZoom
            );
        }
        setClass(this.screen.panel, "fit", settings.displayZoom == "fit");
        this.screen.updateSize();
        this.fpsChip.setValue(settings.displayFps);

        this.pushStatus.update();
        this.displayError.update(bb3PlusInstrument.displayError);
        this.inputError.update(bb3PlusInstrument.displayInputError);
        this.frameError.update(display.error);

        this.screen.update();
        setClass(this.viewOnlyButton, "active", settings.displayViewOnly);

        // the connection lost while recording: the recording ends (the dialog
        // keeps what was recorded)
        if (this.recorder && !this.screen.isLive) {
            this.stopRecording();
        }
        this.updateRecordButton();
    }

    private startStats() {
        const display = this.bb3PlusInstrument.display;
        this.lastStats = {
            time: performance.now(),
            frames: display.framesReceived,
            bytes: display.bytesReceived
        };
        setText(this.statsText, "");
        this.statsTimer = setInterval(() => this.updateStats(), 1000);
    }

    private stopStats() {
        if (this.statsTimer) {
            clearInterval(this.statsTimer);
            this.statsTimer = undefined;
        }
    }

    private updateStats() {
        const display = this.bb3PlusInstrument.display;
        const now = performance.now();
        const seconds = (now - this.lastStats.time) / 1000;
        const frames = display.framesReceived - this.lastStats.frames;
        const bytes = display.bytesReceived - this.lastStats.bytes;
        this.lastStats = {
            time: now,
            frames: display.framesReceived,
            bytes: display.bytesReceived
        };
        setText(
            this.statsText,
            this.bb3PlusInstrument.isPushConnected && seconds > 0
                ? `${Math.round(frames / seconds)} frames/s · ${formatRate(
                      bytes / seconds
                  )}`
                : ""
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // GIF recording

    private toggleRecording() {
        if (this.recorder) {
            this.stopRecording();
        } else {
            this.startRecording();
        }
    }

    private startRecording() {
        if (this.bb3PlusInstrument.display.frame == 0) {
            notification.error("No display frame yet");
            return;
        }
        this.recorder = new DisplayRecorder(
            this.bb3PlusInstrument.display,
            performance.now()
        );
        this.recordTimer = setInterval(() => {
            const recorder = this.recorder;
            if (
                recorder &&
                (recorder.duration(performance.now()) >=
                    MAX_RECORDING_SECONDS ||
                    recorder.byteLength >= MAX_RECORDING_BYTES)
            ) {
                notification.info("The recording reached its limit");
                this.stopRecording();
            } else {
                this.updateRecordButton();
            }
        }, 250);
        this.updateRecordButton();
    }

    // the frame drawn into the recording: the rectangles that changed, all of
    // the display if undefined
    private recordFrame(rects: DisplayRect[] | undefined) {
        if (
            this.recorder &&
            !this.recorder.onFrame(
                this.bb3PlusInstrument.display,
                rects,
                performance.now()
            )
        ) {
            // the display has another size
            this.stopRecording();
        }
    }

    // The recording ends. The dialog asks what to do with the GIF: save it
    // to a file, to the history of the instrument or discard it; without
    // asking (the view is destroyed) it goes to the history.
    private stopRecording(ask: boolean = true) {
        const recorder = this.recorder;
        if (!recorder) {
            return;
        }
        this.recorder = undefined;
        clearInterval(this.recordTimer);
        this.recordTimer = undefined;
        this.updateRecordButton();

        const now = performance.now();
        const recording: Recording = {
            seconds: recorder.duration(now),
            frames: recorder.frames,
            data: Buffer.from(recorder.stop(now)),
            fileName: `BB3+ display ${formatFileTime(new Date())}`
        };
        if (ask) {
            this.showRecordingDialog(recording);
        } else {
            this.saveRecordingToHistory(recording);
        }
    }

    private showRecordingDialog(recording: Recording) {
        let close = () => {};
        // the action returns false if the dialog stays (Save as file canceled)
        const button = (
            label: string,
            className: string,
            action: () => boolean | Promise<boolean>
        ) =>
            h(
                "button",
                {
                    type: "button",
                    className: `btn ${className}`,
                    onclick: async () => {
                        if (await action()) {
                            close();
                        }
                    }
                },
                label
            );
        const body = h(
            "div",
            { className: "modal-body EezStudio_BB3Plus_RecordingDialog" },
            h("img", {
                className: "preview",
                src: `data:image/gif;base64,${recording.data.toString("base64")}`,
                alt: "The recording"
            }),
            h(
                "div",
                { className: "EezStudio_BB3Plus_Muted" },
                describeRecording(recording)
            )
        );
        close = showModal("Display recording", body, "modal-lg", [
            button("Discard", "btn-outline-secondary me-auto", () => true),
            button("Save as file...", "btn-secondary", () =>
                this.saveRecordingAsFile(recording)
            ),
            button("Save to history", "btn-primary", () => {
                this.saveRecordingToHistory(recording);
                return true;
            })
        ]);
    }

    // the GIF into a file the user chooses; false if canceled
    private async saveRecordingAsFile(recording: Recording) {
        const result = await dialog.showSaveDialog(getCurrentWindow(), {
            defaultPath: recording.fileName + ".gif",
            filters: [
                { name: "GIF images", extensions: ["gif"] },
                { name: "All Files", extensions: ["*"] }
            ]
        });
        let filePath = result.filePath;
        if (!filePath) {
            return false;
        }
        if (!filePath.toLowerCase().endsWith(".gif")) {
            filePath += ".gif";
        }
        try {
            await fs.promises.writeFile(filePath, recording.data);
        } catch (err) {
            notification.error(`Saving "${filePath}" failed: ${err}`);
            return false;
        }
        notification.success(`Saved as "${filePath}"`);
        return true;
    }

    // the GIF into the history of the instrument, its time and frames in the
    // note
    private saveRecordingToHistory(recording: Recording) {
        const data = recording.data;
        log(
            activityLogStore,
            {
                oid: this.bb3PlusInstrument.instrument.id,
                type: "instrument/file-attachment",
                message: JSON.stringify({
                    state: "success",
                    fileType: { ext: "gif", mime: "image/gif" },
                    dataLength: data.length,
                    note: JSON.stringify([
                        {
                            insert: `BB3+ display recording, ${describeRecording(
                                recording,
                                false
                            )}`
                        }
                    ])
                }),
                data
            },
            { undoable: false }
        );
        notification.success(
            `Recording added to the history (${formatBytes(data.length)})`
        );
    }

    // Record GIF only while the display is live (connected, a frame); while
    // recording it stops
    private updateRecordButton() {
        const recorder = this.recorder;
        setClass(this.recordButton, "recording", !!recorder);
        const disabled = !recorder && !this.screen.isLive;
        if (this.recordButton.disabled != disabled) {
            this.recordButton.disabled = disabled;
        }
        this.recordButton.title = recorder
            ? "Stop the recording, then save the GIF to a file or to the history"
            : disabled
              ? "Record the display as an animated GIF (when connected to BB3+)"
              : "Record the display as an animated GIF";
        const icon = recorder ? ICONS.stop : ICONS.record;
        if (this.recordIcon.dataset.icon != icon) {
            this.recordIcon.dataset.icon = icon;
            this.recordIcon.replaceChildren(svgIcon(icon, 15));
        }
        setText(
            this.recordLabel,
            recorder
                ? `Stop ${formatDuration(recorder.duration(performance.now()))}`
                : "Record GIF"
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // screenshot

    // the display as PNG, undefined before the first frame
    private captureScreenshot() {
        if (this.bb3PlusInstrument.display.frame == 0) {
            notification.error("No display frame yet");
            return undefined;
        }
        return nativeImage.createFromDataURL(
            this.screen.canvas.toDataURL("image/png")
        );
    }

    private copyScreenshot() {
        const image = this.captureScreenshot();
        if (image) {
            clipboard.writeImage(image);
            notification.success("Screenshot copied to the clipboard");
        }
    }

    private addScreenshotToHistory() {
        const image = this.captureScreenshot();
        if (!image) {
            return;
        }
        const data = image.toPNG();
        log(
            activityLogStore,
            {
                oid: this.bb3PlusInstrument.instrument.id,
                type: "instrument/file-attachment",
                message: JSON.stringify({
                    state: "success",
                    fileType: { ext: "png", mime: "image/png" },
                    dataLength: data.length,
                    note: JSON.stringify([
                        { insert: "BB3+ display screenshot" }
                    ])
                }),
                data
            },
            { undoable: false }
        );
        notification.success("Screenshot added to the history");
    }
}
