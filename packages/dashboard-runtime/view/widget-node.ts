import type {
    CompiledRect,
    CompiledStyle,
    CompiledWidget
} from "../compiled-dashboard";
import {
    ChildrenLayout,
    GetItemPosition,
    IPropertyWatch,
    WidgetContext,
    WidgetView
} from "../registry";
import type { ValueType } from "../types";
import { DashboardComponentContext } from "../engine/component-context";
import { MAX_ITERATORS } from "../engine/evaluator";
import type { FlowState } from "../engine/messages";
import { createWasmValue } from "../engine/values";
import { getDynamicCSSClassName } from "./dynamic-css";
import { getWidgetEffects } from "./geometry";
import { UserWidgetPage } from "./page-node";
import { DashboardView, getComponentKey } from "./view";
import { ViewGroup } from "./view-group";
import { EMPTY_WATCH, WatchOwner } from "./watch";

////////////////////////////////////////////////////////////////////////////////

export function watchProperty(
    view: DashboardView,
    flowState: FlowState,
    widget: CompiledWidget,
    propertyName: string,
    iterators: number[],
    owner: WatchOwner
): IPropertyWatch {
    if (widget.expressions.indexOf(propertyName) == -1) {
        return EMPTY_WATCH;
    }

    const component =
        view.runtime.wasm.assetsMap.flows[flowState.flowIndex].components[
            widget.componentIndex
        ];

    return view.watches.add(
        flowState,
        widget.componentIndex,
        component.propertyIndexes[propertyName],
        iterators,
        owner
    );
}

////////////////////////////////////////////////////////////////////////////////

// A visible widget.
export class WidgetNode implements WidgetContext, WatchOwner {
    readonly isRunning = true;
    readonly element = document.createElement("div");
    readonly componentKey: string;

    opacity: number | undefined;

    isDestroyed = false;
    private isMounted = false;
    private mountLevel = 0;

    private watches = new Map<string, IPropertyWatch>();

    private children: (ViewGroup | UserWidgetPage)[] = [];
    // there are children not laid out and mounted yet
    private hasNewChildren = false;

    private widgetView: WidgetView;
    private ownStyle: boolean;

    private width: number;
    private height: number;

    constructor(
        private view: DashboardView,
        private flowState: FlowState,
        readonly widget: CompiledWidget,
        readonly iterators: number[]
    ) {
        this.componentKey = getComponentKey(
            flowState.index,
            widget.componentIndex
        );

        const definition = view.getWidgetDefinition(widget.type);
        this.ownStyle = !!definition.ownStyle;
        this.updateClassName();
        this.widgetView = definition.create(this);
        this.widgetView.update?.();

        if (this.widgetView.themeChanged) {
            view.themeListeners.add(this);
        }

        if (this.widgetView.executed) {
            view.executedListeners.add(this);
        }
    }

    // The element is added to the document. The level is the number of parents
    // shown at the same time that select their children by the flow, see
    // DashboardView.takeFocus.
    onMounted(level: number) {
        if (this.isMounted) {
            return;
        }
        this.isMounted = true;
        this.mountLevel = level;
        this.hasNewChildren = false;
        const childrenLevel = this.watch("data").isSet ? level + 1 : level;
        for (const child of this.children) {
            child.onMounted(childrenLevel);
        }
        this.widgetView.mounted?.();
    }

    destroy() {
        if (this.isDestroyed) {
            return;
        }
        this.isDestroyed = true;
        for (const child of [...this.children]) {
            child.destroy();
        }
        this.view.watches.removeOwner(this);
        this.view.themeListeners.delete(this);
        this.view.executedListeners.delete(this);
        this.widgetView.destroy?.();
        this.element.remove();
    }

    onWatchChanged() {
        this.updateClassName();
        this.widgetView.update?.();

        if (this.hasNewChildren && this.isMounted) {
            this.hasNewChildren = false;
            this.widgetView.layout?.(this.width, this.height);
            for (const child of this.children) {
                child.onMounted(0);
            }
        }
    }

    onExecuted() {
        this.widgetView.executed?.();
    }

    onThemeChanged() {
        this.widgetView.themeChanged?.();
    }

    layout(rect: CompiledRect) {
        const { style } = this.element;
        setStyle(style, "left", `${rect.left}px`);
        setStyle(style, "top", `${rect.top}px`);
        setStyle(style, "width", `${rect.width}px`);
        setStyle(style, "height", `${rect.height}px`);

        const effects = getWidgetEffects(
            this.widget,
            this.flowState.timelinePosition
        );
        if (effects) {
            this.opacity = effects.opacity;
            setStyle(style, "opacity", effects.opacity.toString());
            setStyle(style, "transform", effects.transform);
        }

        this.width = rect.width;
        this.height = rect.height;
        this.widgetView.layout?.(this.width, this.height);
    }

    private updateClassName() {
        const { type, className: widgetClassName } = this.widget;
        const className =
            "EezStudio_ComponentEnclosure eez-widget " +
            (widgetClassName ?? type) +
            (this.ownStyle ? "" : " " + this.getStyleClassName());
        if (this.element.className != className) {
            this.element.className = className;
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // WidgetContext

    takeFocus(element: HTMLElement) {
        this.view.takeFocus(element, this.mountLevel);
    }

    append(element: Element) {
        this.element.appendChild(element);
    }

    watch(propertyName: string) {
        let watch = this.watches.get(propertyName);
        if (!watch) {
            watch = watchProperty(
                this.view,
                this.flowState,
                this.widget,
                propertyName,
                this.iterators,
                this
            );
            this.watches.set(propertyName, watch);
        }
        return watch;
    }

    assign(propertyName: string, value: any) {
        if (!this.isActive) {
            return;
        }

        this.componentContext.assignProperty(
            propertyName,
            value,
            this.iterators
        );
        this.view.runtime.scheduleUpdate();
    }

    requestUpdate() {
        if (!this.isDestroyed) {
            this.view.watches.requestUpdate(this);
            this.view.runtime.scheduleUpdate();
        }
    }

    hasEvent(eventName: string) {
        return this.widget.events.indexOf(eventName) != -1;
    }

    emit(name: string, valueType: ValueType, value?: object) {
        if (!this.isActive) {
            return;
        }

        const { wasm } = this.view.runtime;
        const { assetsMap } = wasm;

        const component =
            assetsMap.flows[this.flowState.flowIndex].components[
                this.widget.componentIndex
            ];

        let componentIndex = this.widget.componentIndex;
        let outputIndex = component.outputIndexes[name];
        if (outputIndex == undefined) {
            return;
        }

        const output = component.outputs[outputIndex];
        if (output.actionFlowIndex != -1) {
            // the event is handled by a user action
            componentIndex = -1;
            outputIndex = output.actionFlowIndex;
        }

        if (valueType.startsWith("struct:")) {
            const indexes = this.iterators.length > 0 ? this.iterators : [0];
            value = { index: indexes[0], indexes, ...value };
        }

        const valuePtr = createWasmValue(
            wasm,
            value,
            +assetsMap.typeIndexes[valueType]
        );
        wasm._propagateValue(
            this.flowState.index,
            componentIndex,
            outputIndex,
            valuePtr
        );
        wasm._valueFree(valuePtr);

        this.view.runtime.scheduleUpdate();
    }

    getStyle(stylePropertyName = "style"): CompiledStyle | undefined {
        return this.view.runtime.dashboard.styles[
            this.widget.styles[stylePropertyName]
        ];
    }

    getStyleClassName(stylePropertyName?: string) {
        const classNames = [
            ...(this.getStyle(stylePropertyName)?.classNames ?? [])
        ];

        const style = this.getStyle();

        for (const conditionalStyle of style?.conditionalStyles ?? []) {
            if (this.watch(conditionalStyle.propertyName).value) {
                classNames.push(...conditionalStyle.classNames);
            }
        }

        if (style?.dynamicCSSPropertyName) {
            const css = this.watch(style.dynamicCSSPropertyName).value;
            if (css) {
                classNames.push(getDynamicCSSClassName(css));
            }
        }

        return classNames.join(" ");
    }

    createChildren(
        parentElement: HTMLElement,
        widgets: CompiledWidget[],
        layout: ChildrenLayout
    ) {
        const group = this.createGroup(parentElement, layout);
        group.addWidgets(widgets);
        return group;
    }

    createItems(parentElement: HTMLElement, getPosition: GetItemPosition) {
        const group = this.createGroup(parentElement, getPosition);
        return {
            setItems: (widget: CompiledWidget, count: number) => {
                if (this.iterators.length >= MAX_ITERATORS) {
                    count = 0;
                }
                if (group.setItems(widget, count)) {
                    this.hasNewChildren = true;
                }
            },
            layout: (width: number, height: number) =>
                group.layout(width, height)
        };
    }

    createUserWidgetPage(parentElement: HTMLElement) {
        const page = new UserWidgetPage(
            this.view,
            this.flowState,
            this.widget.componentIndex,
            this.iterators,
            parentElement
        );
        this.children.push(page);
        return page;
    }

    get flowStateIndex() {
        return this.flowState.index;
    }

    get isRTL() {
        return this.view.runtime.isRTL;
    }

    getColor(color: string) {
        return this.view.runtime.styleSheet.theme.colors[color] ?? color;
    }

    getBitmap(nameOrIndex: string | number): string | undefined {
        const { wasm, dashboard } = this.view.runtime;
        const name =
            typeof nameOrIndex == "number"
                ? wasm.assetsMap.bitmaps[nameOrIndex - 1]
                : nameOrIndex;
        return dashboard.bitmaps[name];
    }

    getExecutionState<T>(): T | undefined;
    getExecutionState<T>(create: () => T): T;
    getExecutionState<T>(create?: () => T) {
        const { componentContext } = this;
        let executionState = componentContext.getComponentExecutionState<T>();
        if (!executionState && create) {
            executionState = create();
            componentContext.setComponentExecutionState<T>(executionState);
        }
        return executionState;
    }

    ////////////////////////////////////////////////////////////////////////////

    private createGroup(
        parentElement: HTMLElement,
        layout: ChildrenLayout | GetItemPosition
    ) {
        const group: ViewGroup = new ViewGroup(
            this.view,
            this.flowState,
            this.iterators,
            parentElement,
            this.widget,
            layout,
            () => this.children.splice(this.children.indexOf(group), 1)
        );
        this.children.push(group);
        this.hasNewChildren = true;
        return group;
    }

    private get isActive() {
        return !this.isDestroyed && this.view.runtime.isActive(this.flowState);
    }

    private get componentContext() {
        return new DashboardComponentContext(
            this.view.runtime.wasm,
            this.flowState.index,
            this.widget.componentIndex
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

// the assignment is slower than the comparison
function setStyle(
    style: CSSStyleDeclaration,
    name: "left" | "top" | "width" | "height" | "opacity" | "transform",
    value: string
) {
    if (style[name] !== value) {
        style[name] = value;
    }
}
