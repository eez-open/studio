// The display of BB3+ with its front panel controls, in the Display view and
// in the display docked on the right of the window (DockedDisplayView). While
// it is viewed (shown and the window isn't minimized) BB3+ sends its display
// over the push port (SUBScribe:DISPlay), the canvas gets the rectangles that
// changed. The input goes back as the front panel's (DISPlay:TOUCh,
// :ENCoder, :ENCoder:SWITch, :SWITch):
//
//     the left mouse button on the display    the touch
//     the mouse wheel on the display or knob  the encoder
//     a drag around the knob                  the encoder
//     the middle mouse button on the display  the encoder switch
//     the button under the knob               the encoder switch
//     the buttons 1 - 4                       the user switches
//
// What is pressed is released when it is no longer viewed or the window
// loses the focus (BB3+ also releases it when the connection closes). With
// View only nothing goes to BB3+, the wheel scrolls the page.
//
// The panel has the user switches, the display and the encoder: the switches
// left and the encoder right of the display, or the switches above and the
// encoder under it when that gives a bigger display (Fit) or the display
// doesn't fit between them (1x, 2x). The view places the panel and says how
// much space it has.

import type { BB3PlusInstrument } from "instrument/bb3plus/BB3PlusInstrument";
import { DISPLAY_FLAG_ON } from "instrument/bb3plus/push-protocol";
import type {
    DisplayDirty,
    DisplayRect
} from "instrument/bb3plus/display-model";
import {
    h,
    setText,
    setVisible,
    setClass,
    getPushStatus
} from "instrument/bb3plus/components/dom";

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
    "User switch 3: the module settings of the first slot shown (clicked again within 2 s: the next slot)",
    "User switch 4: the user switch action (a long press chooses it; with the encoder switch pressed it stops the script)"
];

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

export interface DisplayScreenOptions {
    // the space of the panel, undefined while the view has no size
    space: () => { width: number; height: number } | undefined;
    // as big as the space or view pixels for a pixel of BB3+
    zoom: () => "fit" | number;
    // viewed or not any more
    onViewingChanged?: (viewing: boolean) => void;
    // a frame drawn: the rectangles that changed, all of the display if
    // undefined
    onFrame?: (rects: DisplayRect[] | undefined) => void;
}

export class DisplayScreen {
    // the user switches, the display, the encoder
    panel: HTMLElement;
    canvas: HTMLCanvasElement;

    // the display: the canvas and the text over it
    private screen: HTMLElement;
    // the buttons 1 - 4
    private userSwitches: HTMLElement;
    // the knob and the button with it
    private encoder: HTMLElement;
    private context: CanvasRenderingContext2D;
    private overlay: HTMLElement;
    private knob: HTMLElement;
    private knobIndicator: SVGElement;
    private holdButtons: { element: HTMLButtonElement; release: () => void }[] =
        [];

    private disposers: (() => void)[] = [];

    // the pixels of the display the canvas has (display.pixels)
    private imageData: ImageData | undefined;
    private drawFrame: number | undefined;
    // what the canvas misses, only while viewed: then all of it first
    private dirty: DisplayDirty | undefined;

    // shown by the view; viewed: shown and the window isn't minimized, the
    // display is subscribed for it
    private shown = false;
    private viewing = false;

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

    constructor(
        private bb3PlusInstrument: BB3PlusInstrument,
        private options: DisplayScreenOptions
    ) {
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

        // the user switches

        this.userSwitches = h("div", {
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
            this.userSwitches.appendChild(button.element);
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
        this.encoder = h(
            "div",
            { className: "EezStudio_BB3Plus_DisplayEncoder" },
            this.knob,
            encoderSwitch.element
        );

        this.panel = h(
            "div",
            { className: "EezStudio_BB3Plus_DisplayPanel" },
            this.userSwitches,
            this.screen,
            this.encoder
        );

        this.addInputListeners();

        const onVisibilityChange = () => this.updateViewing();
        document.addEventListener("visibilitychange", onVisibilityChange);
        this.disposers.push(() =>
            document.removeEventListener("visibilitychange", onVisibilityChange)
        );

        const onBlur = () => this.releaseAll();
        window.addEventListener("blur", onBlur);
        this.disposers.push(() => window.removeEventListener("blur", onBlur));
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

    // the view is shown or hidden
    setShown(shown: boolean) {
        this.shown = shown;
        if (!shown) {
            this.releaseAll();
        }
        this.updateViewing();
    }

    // subscribed while the view is shown and the window isn't minimized
    private updateViewing() {
        const viewing = this.shown && document.visibilityState == "visible";
        if (viewing == this.viewing) {
            return;
        }
        this.viewing = viewing;
        this.bb3PlusInstrument.setDisplayViewer(viewing);
        const display = this.bb3PlusInstrument.display;
        if (this.dirty) {
            display.removeDirtyView(this.dirty);
            this.dirty = undefined;
        }
        if (viewing) {
            this.dirty = display.addDirtyView();
            this.updateSize();
            this.scheduleDraw();
        }
        this.options.onViewingChanged?.(viewing);
    }

    destroy() {
        this.releaseAll();
        if (this.viewing) {
            this.viewing = false;
            this.bb3PlusInstrument.setDisplayViewer(false);
        }
        if (this.dirty) {
            this.bb3PlusInstrument.display.removeDirtyView(this.dirty);
            this.dirty = undefined;
        }
        for (const frame of [this.drawFrame, this.moveFrame, this.stepsFrame]) {
            if (frame != undefined) {
                cancelAnimationFrame(frame);
            }
        }
        for (const disposer of this.disposers) {
            disposer();
        }
        this.disposers = [];
    }

    scheduleDraw() {
        if (this.drawFrame == undefined) {
            this.drawFrame = requestAnimationFrame(() => {
                this.drawFrame = undefined;
                this.draw();
            });
        }
    }

    // the rectangles that changed, all of the display after a new size or
    // when the view is viewed again
    private draw() {
        if (!this.dirty) {
            return;
        }
        const display = this.bb3PlusInstrument.display;
        const { all, rects } = this.dirty.take();
        if (display.width == 0) {
            return;
        }
        if (all || !this.imageData || this.imageData.data !== display.pixels) {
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
            this.options.onFrame?.(undefined);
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
        if (rects.length > 0) {
            this.options.onFrame?.(rects);
        }
    }

    // The place of the controls and the CSS size of the canvas, after the
    // space, the zoom or the size of the display changed. Sharp pixels when
    // a pixel of BB3+ is a whole number of device pixels or at least two.
    updateSize() {
        const width = this.canvas.width;
        const height = this.canvas.height;
        const layout = this.computeLayout(width, height);
        if (!layout) {
            return;
        }
        const { scale, narrow } = layout;
        setClass(this.panel, "narrow", narrow);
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

    // The controls beside the display (wide) or above and under it (narrow),
    // the view pixels for a pixel of BB3+; undefined while hidden. Fit: the
    // one with the bigger display. 1x, 2x: narrow if the display doesn't fit
    // between the controls. The controls have the same size in both.
    private computeLayout(width: number, height: number) {
        const space = this.options.space();
        const switchButton = this.holdButtons[0].element;
        const pushButton =
            this.holdButtons[this.holdButtons.length - 1].element;
        if (!space || switchButton.offsetWidth == 0) {
            return undefined;
        }
        const style = getComputedStyle(this.panel);
        const px = (name: string) =>
            parseFloat(style.getPropertyValue(name)) || 0;
        // the space of the display and its border
        const displayWidth =
            space.width -
            px("padding-left") -
            px("padding-right") -
            px("border-left-width") -
            px("border-right-width") -
            (this.screen.offsetWidth - this.canvas.offsetWidth);
        const displayHeight =
            space.height -
            px("padding-top") -
            px("padding-bottom") -
            px("border-top-width") -
            px("border-bottom-width") -
            (this.screen.offsetHeight - this.canvas.offsetHeight);
        const gap = px("column-gap");
        const encoderWidth = Math.max(
            this.knob.offsetWidth,
            pushButton.offsetWidth
        );
        const encoderHeight = Math.max(
            this.knob.offsetHeight,
            pushButton.offsetHeight
        );
        const wide = {
            width:
                displayWidth -
                switchButton.offsetWidth -
                encoderWidth -
                2 * gap,
            height: displayHeight
        };
        const narrow = {
            width: displayWidth,
            height:
                displayHeight -
                switchButton.offsetHeight -
                encoderHeight -
                2 * gap
        };

        const zoom = this.options.zoom();
        if (zoom != "fit") {
            return { scale: zoom, narrow: wide.width < width * zoom };
        }
        const fitScale = (box: { width: number; height: number }) =>
            Math.min(box.width / width, box.height / height);
        const wideScale = fitScale(wide);
        const narrowScale = fitScale(narrow);
        const scale = Math.max(wideScale, narrowScale);
        if (scale <= 0) {
            return undefined;
        }
        return { scale, narrow: narrowScale > wideScale };
    }

    // after a "display" or a "status" change: the text over the display, the
    // controls
    update() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const display = bb3PlusInstrument.display;

        // over the display: why it isn't shown or not up to date
        let text = "";
        if (!bb3PlusInstrument.isPushConnected) {
            text = getPushStatus(bb3PlusInstrument).text || "Not connected.";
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
    get canControl() {
        return this.isLive && !this.bb3PlusInstrument.settings.displayViewOnly;
    }

    // the display is shown as BB3+ has it, the input goes to BB3+
    get isLive() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        return (
            bb3PlusInstrument.isPushConnected &&
            !bb3PlusInstrument.displayError &&
            bb3PlusInstrument.display.frame != 0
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
        this.disposers.push(() =>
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

    // everything pressed is released: View only turned on, not viewed, the
    // window lost the focus
    releaseAll() {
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
}
