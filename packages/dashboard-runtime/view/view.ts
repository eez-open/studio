import { sendKeyDownEvent } from "../engine/keyboard";
import { getWidgetDefinition, WidgetDefinition } from "../registry";
import type { DashboardRuntime } from "../runtime";
import { PageNode, UserWidgetPage } from "./page-node";
import { WatchList } from "./watch";

////////////////////////////////////////////////////////////////////////////////

export interface DashboardViewOptions {
    // Page to show. The current page of the flow if it is not given.
    flowIndex?: number;

    // Widgets not registered in the runtime (see registry.ts): Studio adds for
    // example EEZ Chart here. They are executed by DashboardHost.getClassByName.
    getWidgetDefinition?(type: string): WidgetDefinition;
}

export class DashboardView {
    readonly watches: WatchList;

    readonly themeListeners = new Set<{ onThemeChanged(): void }>();

    // user widgets shown in this view
    readonly userWidgetPages = new Set<UserWidgetPage>();

    // only the widgets with WidgetView.executed
    readonly executedListeners = new Set<{
        // see getComponentKey
        readonly componentKey: string;
        onExecuted(): void;
    }>();

    onPageChanged: (() => void) | undefined;

    private viewportSize: { width: number; height: number } | undefined;

    private pageNode: PageNode | undefined;

    private flowStatesRevision = 0;

    // input that gets the focus at the end of the update
    private focusRequest: { element: HTMLElement; level: number } | undefined;

    constructor(
        readonly runtime: DashboardRuntime,
        readonly container: HTMLElement,
        private options: DashboardViewOptions,
        private onDestroy: () => void
    ) {
        this.watches = new WatchList(runtime);
        runtime.styleSheet.acquire();
        runtime.scheduleUpdate();
    }

    get page() {
        return this.pageNode?.page;
    }

    getWidgetDefinition(type: string) {
        return (
            getWidgetDefinition(type) ??
            this.options.getWidgetDefinition!(type)
        );
    }

    // size of the pages scaled to fit
    setViewportSize(width: number, height: number) {
        if (
            this.viewportSize?.width == width &&
            this.viewportSize.height == height
        ) {
            return;
        }
        this.viewportSize = { width, height };
        this.layout();
    }

    // for the Keydown event of the page
    onKeyDown(event: KeyboardEvent) {
        const { runtime, pageNode } = this;
        if (pageNode && runtime.isActive(pageNode.flowState)) {
            sendKeyDownEvent(
                runtime.wasm,
                pageNode.flowState.index,
                event
            );
            runtime.scheduleUpdate();
        }
    }

    destroy() {
        this.pageNode?.destroy();
        this.pageNode = undefined;
        this.runtime.styleSheet.release();
        this.onDestroy();
    }

    // called by the runtime

    update(relayout: boolean, executedComponents: Set<string>) {
        const { messages, dashboard } = this.runtime;

        const flowIndex =
            this.options.flowIndex ??
            messages.pageFlowIndex ??
            dashboard.pages[0]?.flowIndex;
        const page = dashboard.pages.find(page => page.flowIndex == flowIndex);
        const flowState = page && messages.getRootFlowState(page.flowIndex);

        if (
            this.pageNode &&
            (this.pageNode.page != page || this.pageNode.flowState != flowState)
        ) {
            this.pageNode.destroy();
            this.pageNode = undefined;
        }

        // Before the watches are updated: the properties of a flow that does not
        // exist any more must not be evaluated.
        if (this.flowStatesRevision != messages.flowStatesRevision) {
            this.flowStatesRevision = messages.flowStatesRevision;
            for (const userWidgetPage of [...this.userWidgetPages]) {
                userWidgetPage.onFlowStatesChanged();
            }
        }

        if (!this.pageNode) {
            if (page && flowState) {
                this.pageNode = new PageNode(
                    this,
                    page,
                    flowState,
                    [],
                    this.container
                );
                this.layout();

                this.pageNode.onMounted(0);
                // Not after a change of the page, the ON_CHANGE sent when the
                // focus is lost would not be caused by the user.
                if (!this.runtime.isPageShown) {
                    this.setRequestedFocus();
                }
                this.focusRequest = undefined;
                this.runtime.isPageShown = true;

                this.onPageChanged?.();
            }
            return;
        }

        if (relayout) {
            this.layout();
        }

        this.watches.update();

        for (const listener of this.executedListeners) {
            if (executedComponents.has(listener.componentKey)) {
                listener.onExecuted();
            }
        }

        this.setRequestedFocus();
    }

    // The input with the greatest level gets the focus, and the last one if there
    // are several. It was so when the pages were rendered by React, which showed
    // each level one frame later, and the users are used to it.
    takeFocus(element: HTMLElement, level: number) {
        if (level >= (this.focusRequest?.level ?? 0)) {
            this.focusRequest = { element, level };
        }
    }

    private setRequestedFocus() {
        const element = this.focusRequest?.element;
        this.focusRequest = undefined;
        element?.focus();
    }

    onThemeChanged() {
        for (const listener of this.themeListeners) {
            listener.onThemeChanged();
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    private layout() {
        if (this.pageNode) {
            const { scaleToFit, rect } = this.pageNode.page;
            const { width, height } =
                scaleToFit && this.viewportSize ? this.viewportSize : rect;
            this.pageNode.layout(width, height);
        }
    }
}

export function getComponentKey(
    flowStateIndex: number,
    componentIndex: number
) {
    return `${flowStateIndex}/${componentIndex}`;
}
