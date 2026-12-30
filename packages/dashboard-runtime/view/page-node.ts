import type { CompiledPage } from "../compiled-dashboard";
import type { FlowState } from "../engine/messages";
import type { IUserWidgetPage } from "../registry";
import type { DashboardView } from "./view";
import { ViewGroup } from "./view-group";

////////////////////////////////////////////////////////////////////////////////

export class PageNode {
    private element = document.createElement("div");
    private group: ViewGroup;

    constructor(
        private view: DashboardView,
        readonly page: CompiledPage,
        readonly flowState: FlowState,
        iterators: number[],
        parentElement: HTMLElement
    ) {
        const { element } = this;

        element.className = [
            "EezStudio_ComponentEnclosure",
            "EezStudio_Page",
            ...page.classNames
        ].join(" ");
        element.style.left = `${page.rect.left}px`;
        element.style.top = `${page.rect.top}px`;

        this.group = new ViewGroup(
            view,
            flowState,
            iterators,
            element,
            page,
            "static"
        );
        this.group.addWidgets(page.widgets);

        this.onThemeChanged();
        view.themeListeners.add(this);

        parentElement.appendChild(element);
    }

    layout(width: number, height: number) {
        this.element.style.width = `${width}px`;
        this.element.style.height = `${height}px`;
        this.group.layout(width, height);
    }

    onMounted(level: number) {
        this.group.onMounted(level);
    }

    onThemeChanged() {
        this.element.style.backgroundColor =
            this.view.runtime.styleSheet.theme.pageBackgroundColors[
                this.page.flowIndex
            ] ?? "";
    }

    destroy() {
        this.view.themeListeners.delete(this);
        this.group.destroy();
        this.element.remove();
    }
}

////////////////////////////////////////////////////////////////////////////////

// The page of a user widget. It is shown while the flow of the user widget
// exists.
export class UserWidgetPage implements IUserWidgetPage {
    private pageNode: PageNode | undefined;

    private isDestroyed = false;

    private width = 0;
    private height = 0;

    constructor(
        private view: DashboardView,
        private parentFlowState: FlowState,
        private componentIndex: number,
        private iterators: number[],
        private parentElement: HTMLElement
    ) {
        view.userWidgetPages.add(this);
        this.createPage(this.getFlowState());
    }

    // Returns true if there is a new page, it must be then laid out and mounted.
    private createPage(flowState: FlowState | undefined) {
        const page =
            flowState &&
            this.view.runtime.dashboard.pages.find(
                page => page.flowIndex == flowState.flowIndex
            );
        if (!page) {
            return false;
        }

        this.pageNode = new PageNode(
            this.view,
            page,
            flowState,
            this.iterators,
            this.parentElement
        );
        return true;
    }

    private getFlowState() {
        return this.view.runtime.messages.getChildFlowState(
            this.parentFlowState,
            this.componentIndex
        );
    }

    onFlowStatesChanged() {
        // can be destroyed by the change of the page in which it is
        if (this.isDestroyed) {
            return;
        }

        const flowState = this.getFlowState();
        if (this.pageNode?.flowState === flowState) {
            return;
        }

        this.pageNode?.destroy();
        this.pageNode = undefined;

        if (this.createPage(flowState)) {
            this.layout(this.width, this.height);
            this.onMounted(0);
        }
    }

    layout(width: number, height: number) {
        this.width = width;
        this.height = height;
        this.pageNode?.layout(width, height);
    }

    onMounted(level: number) {
        this.pageNode?.onMounted(level);
    }

    destroy() {
        this.isDestroyed = true;
        this.view.userWidgetPages.delete(this);
        this.pageNode?.destroy();
    }
}
