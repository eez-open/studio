// The display of BB3+ docked on the right of the instrument window, beside
// the other sections (Scope, Files, ...): a card as high as the dock, a
// header with View only and the button that undocks it, under it the display
// and its front panel controls (display-screen.ts) as big as they fit, in
// the middle. The button in the
// header of the window docks and undocks it; while the Display section is
// shown the window hides it. Its left edge changes its width.

import {
    BB3PlusInstrument,
    DISPLAY_DOCK_DEFAULT_WIDTH,
    DISPLAY_DOCK_MIN_WIDTH,
    DISPLAY_DOCK_MAX_WIDTH
} from "instrument/bb3plus/BB3PlusInstrument";
import {
    h,
    setClass,
    svgIcon,
    ICONS,
    BB3PlusView,
    type BB3PlusViewHost,
    ErrorText
} from "instrument/bb3plus/components/dom";
import { ghostButton } from "instrument/bb3plus/components/toolbar";
import { DisplayScreen } from "instrument/bb3plus/components/display-screen";

export class DockedDisplayView extends BB3PlusView {
    private screen: DisplayScreen;
    private card: HTMLElement;
    private header: HTMLElement;
    private resizer: HTMLElement;
    private viewOnlyButton: HTMLElement;
    private inputError = new ErrorText();
    private frameError = new ErrorText();

    constructor(bb3PlusInstrument: BB3PlusInstrument, host: BB3PlusViewHost) {
        super(bb3PlusInstrument);
        this.element.classList.add(
            "EezStudio_BB3Plus_Page",
            "EezStudio_BB3Plus_DockedDisplay"
        );

        this.viewOnlyButton = ghostButton(
            ICONS.eye,
            "View only: the mouse and the buttons don't go to BB3+",
            () => {
                this.screen.releaseAll();
                bb3PlusInstrument.setDisplayViewOnly(
                    !bb3PlusInstrument.settings.displayViewOnly
                );
            }
        );

        this.header = h(
            "div",
            { className: "EezStudio_BB3Plus_DockedDisplayHeader" },
            svgIcon(ICONS.display, 15),
            h("span", { className: "title" }, "Display"),
            this.viewOnlyButton,
            ghostButton(
                ICONS.close,
                "Undock: show the display only in the Display section",
                () => host.dockDisplay(false)
            )
        );

        this.screen = new DisplayScreen(bb3PlusInstrument, {
            space: () => ({
                width: this.screen.panel.offsetWidth,
                height: this.screen.panel.offsetHeight
            }),
            zoom: () => "fit"
        });

        this.card = h(
            "div",
            {
                className:
                    "EezStudio_BB3Plus_Card EezStudio_BB3Plus_DockedDisplayCard"
            },
            this.header,
            this.screen.panel,
            h(
                "div",
                { className: "EezStudio_BB3Plus_DockedDisplayErrors" },
                this.inputError.element,
                this.frameError.element
            )
        );

        // the look of the splitters of Studio
        this.resizer = h("div", {
            className:
                "EezStudio_SplitterThumbDiv EezStudio_Splitter_Horizontal EezStudio_BB3Plus_DockedDisplayResizer",
            title: "Drag to resize the display, double click for the default width"
        });
        this.initResizer();

        this.element.append(this.resizer, this.card);
        this.applyWidth(bb3PlusInstrument.settings.displayDockWidth);

        const resizeObserver = new ResizeObserver(() =>
            this.screen.updateSize()
        );
        resizeObserver.observe(this.screen.panel);
        this.addDisposer(() => resizeObserver.disconnect());

        this.listen(["display"], () => {
            this.screen.scheduleDraw();
            this.update();
        });
        this.listen(["status"], () => this.update());
        this.update();
    }

    protected onVisibleChanged(visible: boolean) {
        this.screen.setShown(visible);
    }

    destroy() {
        this.screen.destroy();
        super.destroy();
    }

    private update() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        this.inputError.update(bb3PlusInstrument.displayInputError);
        this.frameError.update(bb3PlusInstrument.display.error);
        this.screen.update();
        setClass(
            this.viewOnlyButton,
            "active",
            bb3PlusInstrument.settings.displayViewOnly
        );
        this.screen.updateSize();
    }

    ////////////////////////////////////////////////////////////////////////////
    // the width of the dock

    private applyWidth(width: number) {
        this.element.style.width = `${width}px`;
    }

    private setWidth(width: number) {
        this.bb3PlusInstrument.setDisplayDock({ displayDockWidth: width });
        this.applyWidth(width);
    }

    // dragged to the left it gets wider
    private initResizer() {
        this.resizer.addEventListener("pointerdown", event => {
            if (event.button != 0) {
                return;
            }
            event.preventDefault();
            const startX = event.clientX;
            const startWidth = this.element.offsetWidth;
            this.resizer.setPointerCapture(event.pointerId);
            setClass(this.resizer, "active", true);
            const onMove = (moveEvent: PointerEvent) => {
                const width = Math.round(
                    Math.max(
                        DISPLAY_DOCK_MIN_WIDTH,
                        Math.min(
                            DISPLAY_DOCK_MAX_WIDTH,
                            startWidth - (moveEvent.clientX - startX)
                        )
                    )
                );
                this.applyWidth(width);
            };
            const onUp = () => {
                this.resizer.removeEventListener("pointermove", onMove);
                this.resizer.removeEventListener("pointerup", onUp);
                this.resizer.removeEventListener("pointercancel", onUp);
                setClass(this.resizer, "active", false);
                this.setWidth(this.element.offsetWidth);
            };
            this.resizer.addEventListener("pointermove", onMove);
            this.resizer.addEventListener("pointerup", onUp);
            this.resizer.addEventListener("pointercancel", onUp);
        });
        this.resizer.addEventListener("dblclick", () =>
            this.setWidth(DISPLAY_DOCK_DEFAULT_WIDTH)
        );
    }
}
