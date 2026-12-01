// The display of BB3+ (Display in the navigation) and its front panel
// controls. While the view is shown (and the window isn't minimized) BB3+
// sends its display over the push port (SUBScribe:DISPlay), the view draws the
// rectangles that changed. The input goes back as the front panel's
// (DISPlay:TOUCh, :ENCoder, :ENCoder:SWITch, :SWITch):
//
//     the left mouse button on the display    the touch
//     the mouse wheel on the display or knob  the encoder
//     a drag around the knob                  the encoder
//     the middle mouse button on the display  the encoder switch
//     the button under the knob               the encoder switch
//     the buttons 1 - 4 left of the display   the user switches
//
// What is pressed is released when the view is hidden or the window loses
// the focus (BB3+ also releases it when the connection closes). With View
// only (toolbar) nothing goes to BB3+, the wheel scrolls the page.

import { clipboard, nativeImage } from "electron";

import * as notification from "eez-studio-ui/notification";
import { activityLogStore, log } from "instrument/window/history/activity-log";

import {
    BB3PlusInstrument,
    DISPLAY_FPS_CHOICES,
    DISPLAY_ZOOMS,
    DisplayZoom
} from "instrument/bb3plus/BB3PlusInstrument";
import { DISPLAY_FLAG_ON } from "instrument/bb3plus/push-protocol";
import {
    h,
    setText,
    setVisible,
    setClass,
    svgIcon,
    ICONS,
    BB3PlusView,
    PushStatus,
    ErrorText
} from "instrument/bb3plus/components/dom";
import {
    toolbarCard,
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    createChipSelect
} from "instrument/bb3plus/components/toolbar";

// the size of the display until the first frame
const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 480;

// the knob: degrees of a drag around it for one step of the encoder
const KNOB_DEGREES_PER_STEP = 15;
// a drag nearer to its center than this (px) doesn't turn it
const KNOB_DEAD_RADIUS = 6;
// the most steps of one DISPlay:ENCoder
const MAX_ENCODER_STEPS = 100;
// the mouse wheel: pixels of one step (as the web simulator)
const WHEEL_PIXELS_PER_STEP = 100;

const USER_SWITCHES = [
    "User switch 1: the main menu",
    "User switch 2: the slot view settings",
    "User switch 3: the debug info",
    "User switch 4: the user switch action (a long press chooses it; with the encoder switch pressed it stops the script)"
];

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

// A button pressed while the mouse button is down on it (pointer capture):
// onChange(true) at the press, onChange(false) at the release.
function createHoldButton(
    className: string,
    title: string,
    content: (Node | string)[],
    onChange: (pressed: boolean) => void
) {
    let pointerId: number | undefined;
    const button = h(
        "button",
        { type: "button", className, title },
        ...content
    );
    const release = () => {
        if (pointerId != undefined) {
            pointerId = undefined;
            button.classList.remove("pressed");
            onChange(false);
        }
    };
    button.addEventListener("pointerdown", event => {
        if (event.button != 0 || pointerId != undefined) {
            return;
        }
        pointerId = event.pointerId;
        button.setPointerCapture(event.pointerId);
        button.classList.add("pressed");
        onChange(true);
        event.preventDefault();
    });
    button.addEventListener("pointerup", event => {
        if (event.pointerId == pointerId) {
            release();
        }
    });
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    return { element: button, release };
}

export class DisplayView extends BB3PlusView {
    private zoomButtons: { zoom: DisplayZoom; element: HTMLElement }[] = [];
    private fpsChip;
    private statsText = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private pushStatus: PushStatus;
    private displayError = new ErrorText();
    private inputError = new ErrorText();
    private frameError = new ErrorText();

    private panel: HTMLElement;
    private screenCell: HTMLElement;
    private screen: HTMLElement;
    private canvas: HTMLCanvasElement;
    private context: CanvasRenderingContext2D;
    private overlay: HTMLElement;
    private knob: HTMLElement;
    private knobIndicator: SVGElement;
    private holdButtons: { element: HTMLButtonElement; release: () => void }[] =
        [];
    private viewOnlyButton: HTMLElement;

    // the pixels of the display the canvas has (display.pixels)
    private imageData: ImageData | undefined;
    private drawFrame: number | undefined;

    // the display is subscribed for this view
    private viewing = false;
    private statsTimer: any;
    private lastStats = { time: 0, frames: 0, bytes: 0 };

    // the touch: the pointer pressed on the display, the position sent last,
    // a move not sent yet (one per animation frame)
    private touchPointerId: number | undefined;
    private touchPosition = { x: 0, y: 0 };
    private pendingMove: { x: number; y: number } | undefined;
    private moveFrame: number | undefined;
    private middleButtonPressed = false;

    // the encoder: the part of a step of the wheel and of the knob drag, the
    // steps not sent yet (one DISPlay:ENCoder per animation frame), the
    // angle of the knob drawn
    private wheelRemainder = 0;
    private knobPointerId: number | undefined;
    private knobLastAngle = 0;
    private knobRemainder = 0;
    private pendingSteps = 0;
    private stepsFrame: number | undefined;
    private knobAngle = 0;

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

        // the display

        this.canvas = h("canvas", {
            className: "EezStudio_BB3Plus_DisplayCanvas",
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            tabIndex: 0
        });
        this.context = this.canvas.getContext("2d")!;
        this.overlay = h("div", {
            className: "EezStudio_BB3Plus_DisplayOverlay"
        });
        this.screen = h(
            "div",
            { className: "EezStudio_BB3Plus_DisplayScreen" },
            this.canvas,
            this.overlay
        );
        this.screenCell = h(
            "div",
            { className: "EezStudio_BB3Plus_DisplayScreenCell" },
            this.screen
        );

        this.viewOnlyButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_BB3Plus_Chip",
                title: "Show the display only: the mouse and the buttons don't go to BB3+",
                onclick: () => {
                    this.releaseAll();
                    bb3PlusInstrument.setDisplayViewOnly(
                        !bb3PlusInstrument.settings.displayViewOnly
                    );
                }
            },
            svgIcon(ICONS.eye, 15),
            "View only"
        );

        // the user switches

        const userSwitches = h("div", {
            className: "EezStudio_BB3Plus_DisplaySwitches"
        });
        USER_SWITCHES.forEach((title, i) => {
            const button = createHoldButton(
                "EezStudio_BB3Plus_UserSwitch",
                title,
                [String(i + 1)],
                pressed => bb3PlusInstrument.displayUserSwitch(i + 1, pressed)
            );
            this.holdButtons.push(button);
            userSwitches.appendChild(button.element);
        });

        // the encoder

        this.knobIndicator = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "line"
        );
        this.knobIndicator.setAttribute("x1", "32");
        this.knobIndicator.setAttribute("y1", "12");
        this.knobIndicator.setAttribute("x2", "32");
        this.knobIndicator.setAttribute("y2", "22");
        this.knob = h(
            "div",
            {
                className: "EezStudio_BB3Plus_Knob",
                title: "The encoder: drag around it or turn the mouse wheel over it"
            },
            this.createKnobSvg()
        );
        const encoderSwitch = createHoldButton(
            "EezStudio_BB3Plus_EncoderSwitch",
            "The switch of the encoder (also the middle mouse button on the display)",
            ["Push"],
            pressed => bb3PlusInstrument.displayEncoderSwitch(pressed)
        );
        this.holdButtons.push(encoderSwitch);
        const encoder = h(
            "div",
            { className: "EezStudio_BB3Plus_DisplayEncoder" },
            this.knob,
            encoderSwitch.element
        );

        this.panel = h(
            "div",
            {
                className:
                    "EezStudio_BB3Plus_Card EezStudio_BB3Plus_DisplayPanel"
            },
            userSwitches,
            this.screenCell,
            encoder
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
                    )
                ),
                toolbarSection(this.statsText),
                toolbarStatusSection(
                    this.pushStatus.element,
                    this.displayError.element,
                    this.inputError.element,
                    this.frameError.element
                )
            ),
            h("div", { className: "EezStudio_BB3Plus_DisplayBody" }, this.panel)
        );

        this.addInputListeners();

        const resizeObserver = new ResizeObserver(() => this.updateSize());
        resizeObserver.observe(this.screenCell);
        this.addDisposer(() => resizeObserver.disconnect());

        const onVisibilityChange = () => this.updateViewing();
        document.addEventListener("visibilitychange", onVisibilityChange);
        this.addDisposer(() =>
            document.removeEventListener("visibilitychange", onVisibilityChange)
        );

        const onBlur = () => this.releaseAll();
        window.addEventListener("blur", onBlur);
        this.addDisposer(() => window.removeEventListener("blur", onBlur));

        this.listen(["display"], () => {
            this.scheduleDraw();
            this.update();
        });
        this.listen(["status"], () => this.update());
        this.update();
    }

    private createKnobSvg() {
        const svg = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg"
        );
        svg.setAttribute("viewBox", "0 0 64 64");
        svg.setAttribute("width", "64");
        svg.setAttribute("height", "64");
        const ring = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        );
        ring.setAttribute("cx", "32");
        ring.setAttribute("cy", "32");
        ring.setAttribute("r", "29");
        ring.setAttribute("class", "ring");
        const cap = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        );
        cap.setAttribute("cx", "32");
        cap.setAttribute("cy", "32");
        cap.setAttribute("r", "22");
        cap.setAttribute("class", "cap");
        this.knobIndicator.setAttribute("class", "indicator");
        svg.append(ring, cap, this.knobIndicator);
        return svg;
    }

    ////////////////////////////////////////////////////////////////////////////
    // subscription, drawing

    protected onVisibleChanged(visible: boolean) {
        if (!visible) {
            this.releaseAll();
        }
        this.updateViewing();
    }

    // subscribed while the view is shown and the window isn't minimized
    private updateViewing() {
        const viewing = this.isVisible && document.visibilityState == "visible";
        if (viewing == this.viewing) {
            return;
        }
        this.viewing = viewing;
        this.bb3PlusInstrument.setDisplayViewer(viewing);
        if (viewing) {
            this.startStats();
            this.updateSize();
            this.scheduleDraw();
        } else {
            this.stopStats();
        }
    }

    destroy() {
        this.releaseAll();
        if (this.viewing) {
            this.viewing = false;
            this.bb3PlusInstrument.setDisplayViewer(false);
        }
        this.stopStats();
        for (const frame of [this.drawFrame, this.moveFrame, this.stepsFrame]) {
            if (frame != undefined) {
                cancelAnimationFrame(frame);
            }
        }
        super.destroy();
    }

    private scheduleDraw() {
        if (this.drawFrame == undefined) {
            this.drawFrame = requestAnimationFrame(() => {
                this.drawFrame = undefined;
                this.draw();
            });
        }
    }

    // the rectangles that changed, all of the display after a new size
    private draw() {
        const display = this.bb3PlusInstrument.display;
        const { sizeChanged, rects } = display.takeDirty();
        if (display.width == 0) {
            return;
        }
        if (
            sizeChanged ||
            !this.imageData ||
            this.imageData.data !== display.pixels
        ) {
            if (
                this.canvas.width != display.width ||
                this.canvas.height != display.height
            ) {
                this.canvas.width = display.width;
                this.canvas.height = display.height;
                this.updateSize();
            }
            this.imageData = new ImageData(
                display.pixels as Uint8ClampedArray<ArrayBuffer>,
                display.width,
                display.height
            );
            this.context.putImageData(this.imageData, 0, 0);
            return;
        }
        for (const rect of rects) {
            this.context.putImageData(
                this.imageData,
                0,
                0,
                rect.x,
                rect.y,
                rect.w,
                rect.h
            );
        }
    }

    // The CSS size of the canvas: Fit as big as the cell, else 1 or 2 view
    // pixels for a pixel of BB3+. Sharp pixels when a pixel of BB3+ is a
    // whole number of device pixels or at least two.
    private updateSize() {
        const zoom = this.bb3PlusInstrument.settings.displayZoom;
        const width = this.canvas.width;
        const height = this.canvas.height;
        let scale: number;
        if (zoom == "fit") {
            const cellWidth = this.screenCell.clientWidth;
            const cellHeight = this.screenCell.clientHeight;
            if (cellWidth == 0 || cellHeight == 0) {
                return;
            }
            scale = Math.min(cellWidth / width, cellHeight / height);
        } else {
            scale = Number(zoom);
        }
        const cssWidth = `${Math.floor(width * scale)}px`;
        const cssHeight = `${Math.floor(height * scale)}px`;
        if (this.canvas.style.width != cssWidth) {
            this.canvas.style.width = cssWidth;
        }
        if (this.canvas.style.height != cssHeight) {
            this.canvas.style.height = cssHeight;
        }
        const deviceScale = scale * window.devicePixelRatio;
        const sharp =
            Math.abs(deviceScale - Math.round(deviceScale)) < 0.01 ||
            deviceScale >= 2;
        const rendering = sharp ? "pixelated" : "auto";
        if (this.canvas.style.imageRendering != rendering) {
            this.canvas.style.imageRendering = rendering;
        }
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
        setClass(this.panel, "fit", settings.displayZoom == "fit");
        this.updateSize();
        this.fpsChip.setValue(settings.displayFps);

        this.pushStatus.update();
        this.displayError.update(bb3PlusInstrument.displayError);
        this.inputError.update(bb3PlusInstrument.displayInputError);
        this.frameError.update(display.error);

        // over the display: why it isn't shown or not up to date
        let text = "";
        if (!bb3PlusInstrument.isPushConnected) {
            text = this.pushStatus.element.textContent || "Not connected.";
        } else if (bb3PlusInstrument.displayError) {
            text = "This BB3+ firmware doesn't send its display.";
        } else if (display.frame == 0) {
            text = "Waiting for the display...";
        } else if (!(display.flags & DISPLAY_FLAG_ON)) {
            text = "The display of BB3+ is off.";
        }
        setText(this.overlay, text);
        setVisible(this.overlay, text != "");
        setClass(this.screen, "live", this.isLive);

        // the controls only while the input goes to BB3+
        setClass(this.viewOnlyButton, "active", settings.displayViewOnly);
        const canControl = this.canControl;
        for (const button of this.holdButtons) {
            if (button.element.disabled == canControl) {
                button.element.disabled = !canControl;
            }
        }
        setClass(this.knob, "disabled", !canControl);
        setClass(this.screen, "controlled", canControl);
    }

    // the input goes to BB3+: live and not View only
    private get canControl() {
        return this.isLive && !this.bb3PlusInstrument.settings.displayViewOnly;
    }

    // the display is shown as BB3+ has it, the input goes to BB3+
    private get isLive() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        return (
            bb3PlusInstrument.isPushConnected &&
            !bb3PlusInstrument.displayError &&
            bb3PlusInstrument.display.frame != 0
        );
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
    // input

    private addInputListeners() {
        const canvas = this.canvas;
        canvas.addEventListener("pointerdown", event =>
            this.onTouchDown(event)
        );
        canvas.addEventListener("pointermove", event => {
            if (event.pointerId == this.touchPointerId) {
                this.pendingMove = this.toDisplay(event);
                if (this.moveFrame == undefined) {
                    this.moveFrame = requestAnimationFrame(() => {
                        this.moveFrame = undefined;
                        this.sendMove();
                    });
                }
            }
        });
        canvas.addEventListener("pointerup", event => {
            if (event.pointerId == this.touchPointerId && event.button == 0) {
                this.releaseTouch(this.toDisplay(event));
            }
        });
        canvas.addEventListener("pointercancel", () => this.releaseTouch());
        canvas.addEventListener("lostpointercapture", () =>
            this.releaseTouch()
        );

        // the middle button: the encoder switch (mouse events, a second
        // button pressed is no pointerdown)
        canvas.addEventListener("mousedown", event => {
            if (event.button == 1) {
                event.preventDefault();
                if (this.canControl && !this.middleButtonPressed) {
                    this.middleButtonPressed = true;
                    this.bb3PlusInstrument.displayEncoderSwitch(true);
                }
            }
        });
        const onMouseUp = (event: MouseEvent) => {
            if (event.button == 1) {
                this.releaseMiddleButton();
            }
        };
        window.addEventListener("mouseup", onMouseUp);
        this.addDisposer(() =>
            window.removeEventListener("mouseup", onMouseUp)
        );

        canvas.addEventListener("contextmenu", event => event.preventDefault());

        const onWheel = (event: WheelEvent) => this.onWheel(event);
        canvas.addEventListener("wheel", onWheel, { passive: false });
        this.knob.addEventListener("wheel", onWheel, { passive: false });

        this.knob.addEventListener("pointerdown", event => {
            if (
                event.button != 0 ||
                this.knobPointerId != undefined ||
                !this.canControl
            ) {
                return;
            }
            this.knobPointerId = event.pointerId;
            this.knob.setPointerCapture(event.pointerId);
            this.knobLastAngle = this.knobAngleOf(event) ?? 0;
            this.knobRemainder = 0;
            this.knob.classList.add("turning");
            event.preventDefault();
        });
        this.knob.addEventListener("pointermove", event => {
            if (event.pointerId != this.knobPointerId) {
                return;
            }
            const angle = this.knobAngleOf(event);
            if (angle == undefined) {
                return;
            }
            let delta = angle - this.knobLastAngle;
            if (delta > 180) {
                delta -= 360;
            } else if (delta < -180) {
                delta += 360;
            }
            this.knobLastAngle = angle;
            this.knobRemainder += delta;
            const steps = Math.trunc(
                this.knobRemainder / KNOB_DEGREES_PER_STEP
            );
            if (steps != 0) {
                this.knobRemainder -= steps * KNOB_DEGREES_PER_STEP;
                this.turnEncoder(steps);
            }
        });
        const endKnobDrag = () => {
            this.knobPointerId = undefined;
            this.knob.classList.remove("turning");
        };
        this.knob.addEventListener("pointerup", endKnobDrag);
        this.knob.addEventListener("pointercancel", endKnobDrag);
        this.knob.addEventListener("lostpointercapture", endKnobDrag);
    }

    // the display pixel under the mouse, in the display
    private toDisplay(event: MouseEvent) {
        const rect = this.canvas.getBoundingClientRect();
        const width = this.canvas.width;
        const height = this.canvas.height;
        const x = Math.floor(
            ((event.clientX - rect.left) * width) / rect.width
        );
        const y = Math.floor(
            ((event.clientY - rect.top) * height) / rect.height
        );
        return {
            x: Math.min(Math.max(x, 0), width - 1),
            y: Math.min(Math.max(y, 0), height - 1)
        };
    }

    private onTouchDown(event: PointerEvent) {
        if (event.button != 0 || this.touchPointerId != undefined) {
            return;
        }
        this.canvas.focus();
        if (!this.canControl) {
            return;
        }
        event.preventDefault();
        this.touchPointerId = event.pointerId;
        this.canvas.setPointerCapture(event.pointerId);
        this.touchPosition = this.toDisplay(event);
        this.bb3PlusInstrument.displayTouch(
            this.touchPosition.x,
            this.touchPosition.y,
            true
        );
    }

    private sendMove() {
        const move = this.pendingMove;
        this.pendingMove = undefined;
        if (
            this.touchPointerId == undefined ||
            !move ||
            (move.x == this.touchPosition.x && move.y == this.touchPosition.y)
        ) {
            return;
        }
        this.touchPosition = move;
        this.bb3PlusInstrument.displayTouch(move.x, move.y, true);
    }

    // released where the mouse button was released, or where the touch was
    private releaseTouch(position?: { x: number; y: number }) {
        if (this.touchPointerId == undefined) {
            return;
        }
        const pointerId = this.touchPointerId;
        this.touchPointerId = undefined;
        this.pendingMove = undefined;
        if (this.canvas.hasPointerCapture(pointerId)) {
            this.canvas.releasePointerCapture(pointerId);
        }
        if (position) {
            this.touchPosition = position;
        }
        this.bb3PlusInstrument.displayTouch(
            this.touchPosition.x,
            this.touchPosition.y,
            false
        );
    }

    private releaseMiddleButton() {
        if (this.middleButtonPressed) {
            this.middleButtonPressed = false;
            this.bb3PlusInstrument.displayEncoderSwitch(false);
        }
    }

    private releaseAll() {
        this.releaseTouch();
        this.releaseMiddleButton();
        for (const button of this.holdButtons) {
            button.release();
        }
    }

    // the wheel turned away from the user is the encoder turned clockwise; it
    // scrolls the page when the input doesn't go to BB3+
    private onWheel(event: WheelEvent) {
        if (!this.canControl) {
            return;
        }
        event.preventDefault();
        const steps =
            event.deltaMode == WheelEvent.DOM_DELTA_PIXEL
                ? event.deltaY / WHEEL_PIXELS_PER_STEP
                : event.deltaMode == WheelEvent.DOM_DELTA_LINE
                  ? event.deltaY / 3
                  : event.deltaY;
        this.wheelRemainder -= steps;
        const whole = Math.trunc(this.wheelRemainder);
        if (whole != 0) {
            this.wheelRemainder -= whole;
            this.turnEncoder(whole);
        }
    }

    // the angle of the mouse around the knob center (degrees, clockwise),
    // undefined too near to the center
    private knobAngleOf(event: MouseEvent) {
        const rect = this.knob.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        if (dx * dx + dy * dy < KNOB_DEAD_RADIUS * KNOB_DEAD_RADIUS) {
            return undefined;
        }
        return (Math.atan2(dy, dx) * 180) / Math.PI;
    }

    // the steps go to BB3+ once per animation frame, the knob turns with them
    private turnEncoder(steps: number) {
        if (!this.canControl) {
            return;
        }
        this.pendingSteps += steps;
        this.knobAngle = (this.knobAngle + steps * KNOB_DEGREES_PER_STEP) % 360;
        this.knobIndicator.style.transform = `rotate(${this.knobAngle}deg)`;
        if (this.stepsFrame == undefined) {
            this.stepsFrame = requestAnimationFrame(() => {
                this.stepsFrame = undefined;
                const pending = Math.max(
                    Math.min(this.pendingSteps, MAX_ENCODER_STEPS),
                    -MAX_ENCODER_STEPS
                );
                this.pendingSteps = 0;
                if (pending != 0) {
                    this.bb3PlusInstrument.displayEncoder(pending);
                }
            });
        }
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
            this.canvas.toDataURL("image/png")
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
