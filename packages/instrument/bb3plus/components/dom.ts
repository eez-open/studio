// BB3+-specific view base and push-port status helpers, re-exporting shared
// plain-DOM utilities from waveform/ui/dom.

import type {
    BB3PlusInstrument,
    BB3PlusChange
} from "instrument/bb3plus/BB3PlusInstrument";
import {
    h,
    setText,
    setVisible,
    setClass
} from "instrument/window/waveform/ui/dom";

export {
    h,
    append,
    setText,
    setTextsKeepWidth,
    setVisible,
    setClass,
    ICONS,
    svgIcon,
    infoIcon,
    createSelect,
    setSelectOptions,
    setSelectValue,
    showModal,
    ErrorText
} from "instrument/window/waveform/ui/dom";

// What a view asks of the instrument window (index.tsx)
export interface BB3PlusViewHost {
    // the display docked on the right of the window, beside the other
    // sections, or only in the Display section
    dockDisplay(docked: boolean): void;
}

// The base of the views: the element shown and the listeners removed by
// destroy. Studio keeps the views of the sections visited, hidden: while
// hidden a view isn't updated, the listeners of the changes run when it is
// shown again.
export class BB3PlusView {
    element: HTMLElement;
    private disposers: (() => void)[] = [];
    private visible = false;
    private pendingListeners = new Set<() => void>();

    constructor(public bb3PlusInstrument: BB3PlusInstrument) {
        this.element = h("div", { className: "EezStudio_BB3Plus_View" });

        // after a frame, so also when the window comes back from minimized
        const resizeObserver = new ResizeObserver(() => this.checkVisible());
        resizeObserver.observe(this.element);
        this.addDisposer(() => resizeObserver.disconnect());
    }

    // the element is in the document now
    mounted() {
        this.checkVisible();
    }

    private checkVisible() {
        const visible =
            this.element.clientWidth > 0 || this.element.clientHeight > 0;
        if (visible == this.visible) {
            return;
        }
        this.visible = visible;
        if (visible) {
            const listeners = Array.from(this.pendingListeners);
            this.pendingListeners.clear();
            for (const listener of listeners) {
                listener();
            }
        }
        this.onVisibleChanged(visible);
    }

    // the view is shown or hidden (another navigation item)
    protected onVisibleChanged(visible: boolean) {}

    protected get isVisible() {
        return this.visible;
    }

    protected listen(changes: BB3PlusChange[], listener: () => void) {
        for (const change of changes) {
            this.disposers.push(
                this.bb3PlusInstrument.on(change, () => {
                    if (this.visible) {
                        listener();
                    } else {
                        this.pendingListeners.add(listener);
                    }
                })
            );
        }
    }

    protected addDisposer(disposer: () => void) {
        this.disposers.push(disposer);
    }

    destroy() {
        for (const disposer of this.disposers) {
            disposer();
        }
        this.disposers = [];
    }
}

// the state of the push port connection, empty while it is connected
export function getPushStatus(bb3PlusInstrument: BB3PlusInstrument) {
    let text = "";
    let error = false;
    if (!bb3PlusInstrument.instrumentConnected) {
        text = "Not connected.";
    } else if (!bb3PlusInstrument.pushAddress) {
        text = "Connect over Ethernet (SCPI port 5025) to use the push port.";
    } else if (bb3PlusInstrument.pushState == "connecting") {
        text = `Connecting to the push port ${bb3PlusInstrument.pushAddress.port}...`;
    } else if (bb3PlusInstrument.pushState == "error") {
        text = `${bb3PlusInstrument.pushError}, trying again...`;
        error = true;
    }
    return { text, error };
}

// the state of the push port connection, hidden while it is connected
export class PushStatus {
    element = h("span", { className: "EezStudio_BB3Plus_Status" });

    constructor(private bb3PlusInstrument: BB3PlusInstrument) {
        this.update();
    }

    update() {
        const { text, error } = getPushStatus(this.bb3PlusInstrument);
        setText(this.element, text);
        setClass(this.element, "text-danger", error);
        setVisible(this.element, text != "");
    }
}
