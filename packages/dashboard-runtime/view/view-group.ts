import type { CompiledRect, CompiledWidget } from "../compiled-dashboard";
import type { FlowState } from "../engine/messages";
import type {
    ChildrenLayout,
    GetItemPosition,
    IPropertyWatch,
    IViewGroup
} from "../registry";
import { getWidgetRect, resizeRect } from "./geometry";
import type { DashboardView } from "./view";
import { WatchOwner } from "./watch";
import { watchProperty, WidgetNode } from "./widget-node";

////////////////////////////////////////////////////////////////////////////////

// Place of a widget in the group. There is no node while it is not visible.
class Slot implements WatchOwner {
    node: WidgetNode | undefined;
    isDestroyed = false;

    private visible: IPropertyWatch;

    constructor(
        private group: ViewGroup,
        private view: DashboardView,
        private flowState: FlowState,
        readonly widget: CompiledWidget,
        private iterators: number[]
    ) {
        this.visible = watchProperty(
            view,
            flowState,
            widget,
            "visible",
            iterators,
            this
        );
        this.createNode();
    }

    get isVisibleSet() {
        return this.visible.isSet;
    }

    get isVisible() {
        return !this.visible.isSet || !!this.visible.value;
    }

    onWatchChanged() {
        if (this.isVisible == (this.node != undefined)) {
            return;
        }

        if (this.node) {
            this.node.destroy();
            this.node = undefined;
            this.group.relayout();
        } else {
            const node = this.createNode()!;
            this.group.insertNode(this);
            this.group.relayout();
            node.onMounted(0);
        }
    }

    destroy() {
        this.isDestroyed = true;
        this.view.watches.removeOwner(this);
        this.node?.destroy();
    }

    private createNode() {
        if (this.isVisible) {
            this.node = new WidgetNode(
                this.view,
                this.flowState,
                this.widget,
                this.iterators
            );
        }
        return this.node;
    }
}

////////////////////////////////////////////////////////////////////////////////

// Children of a page or of a container, or the items of a list.
export class ViewGroup implements IViewGroup {
    private slots: Slot[] = [];

    private width = 0;
    private height = 0;

    constructor(
        private view: DashboardView,
        private flowState: FlowState,
        private iterators: number[],
        private parentElement: HTMLElement,
        // widget or page
        private parent: { rect: CompiledRect } | CompiledWidget,
        // of the items if it is a function
        private childrenLayout: ChildrenLayout | GetItemPosition,
        private onDestroy?: () => void
    ) {}

    addWidgets(widgets: CompiledWidget[]) {
        for (const widget of widgets) {
            this.addSlot(widget, this.iterators);
        }
    }

    // All the items have the same widget. The first iterator is the index in the
    // innermost list.
    setItems(widget: CompiledWidget, count: number) {
        if (count == this.slots.length) {
            return false;
        }

        for (const slot of this.slots.splice(count)) {
            slot.destroy();
        }

        while (this.slots.length < count) {
            this.addSlot(widget, [this.slots.length, ...this.iterators]);
        }

        return true;
    }

    // does nothing for the nodes that are already mounted
    onMounted(level: number) {
        for (const { node, isVisibleSet } of this.slots) {
            node?.onMounted(isVisibleSet ? level + 1 : level);
        }
    }

    destroy() {
        for (const slot of this.slots) {
            slot.destroy();
        }
        this.onDestroy?.();
    }

    insertNode(slot: Slot) {
        const nextSlot = this.slots
            .slice(this.slots.indexOf(slot) + 1)
            .find(slot => slot.node);
        this.parentElement.insertBefore(
            slot.node!.element,
            nextSlot ? nextSlot.node!.element : null
        );
    }

    layout(width: number, height: number) {
        this.width = width;
        this.height = height;

        const { childrenLayout } = this;
        const { isRTL } = this.view.runtime;
        const { timelinePosition } = this.flowState;

        if (typeof childrenLayout == "function") {
            this.slots.forEach(({ widget, node }, i) =>
                node?.layout({
                    ...getWidgetRect(widget, timelinePosition),
                    ...childrenLayout(i, width, height)
                })
            );
            return;
        }

        const parentRect =
            "type" in this.parent
                ? getWidgetRect(this.parent, timelinePosition)
                : this.parent.rect;

        // of the horizontal and vertical layout
        let offset = 0;

        for (const { widget, node } of this.slots) {
            if (!node) {
                continue;
            }

            let rect: CompiledRect;

            if (childrenLayout == "horizontal") {
                rect = { ...widget.rect, left: offset, top: 0 };
                offset += rect.width;
            } else if (childrenLayout == "vertical") {
                rect = { ...widget.rect, left: 0, top: offset };
                offset += rect.height;
            } else {
                rect = getWidgetRect(widget, timelinePosition);
                if (width != parentRect.width || height != parentRect.height) {
                    rect = resizeRect(
                        rect,
                        parentRect.width,
                        parentRect.height,
                        width,
                        height,
                        widget.resizing
                    );
                }
            }

            node.layout(
                isRTL
                    ? { ...rect, left: width - (rect.left + rect.width) }
                    : rect
            );
        }
    }

    relayout() {
        this.layout(this.width, this.height);
    }

    private addSlot(widget: CompiledWidget, iterators: number[]) {
        const slot = new Slot(
            this,
            this.view,
            this.flowState,
            widget,
            iterators
        );
        this.slots.push(slot);
        if (slot.node) {
            this.parentElement.appendChild(slot.node.element);
        }
    }
}
