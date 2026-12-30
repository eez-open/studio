import React from "react";
import { autorun, computed, IReactionDisposer } from "mobx";
import classNames from "classnames";

import type { CompiledWidget } from "dashboard-runtime/compiled-dashboard";
import { DashboardComponentContext } from "dashboard-runtime/engine/component-context";
import { SavedValue } from "dashboard-runtime/engine/evaluator";
import {
    getWidgetDefinition,
    IPropertyWatch,
    WidgetContext,
    WidgetView
} from "dashboard-runtime/registry";
import type { ValueWithType } from "dashboard-runtime/types";
import { getComponentKey } from "dashboard-runtime/view/view";
import "dashboard-runtime/widgets";

import type { ValueType } from "eez-studio-types";

import {
    eezClassToClassNameMap,
    getClass,
    getProperty
} from "project-editor/core/object";
import type { Bitmap } from "project-editor/features/bitmap/bitmap";
import { getThemedColor } from "project-editor/features/style/theme";
import type { DashboardStyle } from "project-editor/features/style/dashboard-style";
import { FLOW_ITERATOR_INDEXES_VARIABLE } from "project-editor/features/variable/defs";
import { makeStylePropertyInfo, Widget } from "project-editor/flow/component";
import type {
    IFlowContext,
    IFlowState
} from "project-editor/flow/flow-interfaces";
import { evalPropertyWithType } from "project-editor/flow/helper";
import type { WasmRuntime } from "project-editor/flow/runtime/wasm-runtime";
import { findBitmap, getProject } from "project-editor/project/project";
import { getObjectPathAsString } from "project-editor/store";

////////////////////////////////////////////////////////////////////////////////

export interface IRuntimePropertiesContext {
    // name for WidgetContext.getBitmap
    getBitmapName(bitmap: Bitmap): string;

    // the same name, it makes the color available in WidgetContext.getColor
    getColorName(color: string | undefined): string | undefined;

    isTypeUsed(type: string): boolean;
}

type RuntimeProperties = CompiledWidget["properties"];

// Widget from packages/dashboard-runtime. In the project editor it has only the
// properties. The same widget from the runtime is also shown in the pages rendered
// by React: in the editor, in the Debug mode and in the Docking Manager layout.
export class RuntimeWidget extends Widget {
    get runtimeDefinition() {
        return getWidgetDefinition(eezClassToClassNameMap.get(getClass(this))!)!;
    }

    // properties that the runtime can't use as they are in the project
    getConvertedProperties(
        context: IRuntimePropertiesContext
    ): RuntimeProperties {
        return {};
    }

    // Value of an expression in the editor, where there is no flow. By default
    // only the constant expressions have a value.
    getEditorValue(
        flowContext: IFlowContext,
        propertyName: string
    ): ValueWithType | undefined {
        return evalPropertyWithType(flowContext, this, propertyName);
    }

    // The state that the flow would make, see WidgetContext.getExecutionState.
    getEditorExecutionState(flowContext: IFlowContext): any {
        return undefined;
    }

    // called in the editor after each update of the widget
    onEditorUpdate(flowContext: IFlowContext, element: HTMLElement) {}

    override getClassName(flowContext: IFlowContext) {
        return this.runtimeDefinition.ownStyle
            ? classNames("eez-widget", this.type)
            : super.getClassName(flowContext);
    }

    override render(flowContext: IFlowContext, width: number, height: number) {
        const style: React.CSSProperties = {};
        this.styleHook(style, flowContext);

        return (
            <>
                <RuntimeWidgetElement
                    widget={this}
                    flowContext={flowContext}
                    flowState={flowContext.flowState}
                    size={{
                        width,
                        height,
                        opacity: style.opacity as number | undefined
                    }}
                />
                {super.render(flowContext, width, height)}
            </>
        );
    }
}

// Style of a part of the widget, the widget has it only when it is changed. The
// name must be in the styles of the runtime definition.
export function makePartStylePropertyInfo(name: string) {
    return makeStylePropertyInfo(name, undefined, { isOptional: true });
}

export function getStaticProperties(widget: Widget, type: string) {
    const properties: RuntimeProperties = {};
    for (const propertyName of getWidgetDefinition(type)?.staticProperties ??
        []) {
        const value = getProperty(widget, propertyName);
        if (value !== undefined) {
            properties[propertyName] = value;
        }
    }
    return properties;
}

////////////////////////////////////////////////////////////////////////////////

interface RuntimeWidgetSize {
    width: number;
    height: number;
    opacity: number | undefined;
}

class RuntimeWidgetElement extends React.Component<{
    widget: RuntimeWidget;
    flowContext: IFlowContext;
    flowState: IFlowState | undefined;
    size: RuntimeWidgetSize;
}> {
    markerRef = React.createRef<HTMLTemplateElement>();
    host: RuntimeWidgetHost | undefined;

    componentDidMount() {
        const { widget, flowContext, size } = this.props;
        this.host = new RuntimeWidgetHost(
            widget,
            flowContext,
            this.markerRef.current!,
            size
        );
    }

    componentDidUpdate() {
        const { widget, flowContext, size } = this.props;
        if (this.host!.isFor(widget, flowContext)) {
            this.host!.setSize(size);
        } else {
            this.host!.destroy();
            this.componentDidMount();
        }
    }

    componentWillUnmount() {
        this.host!.destroy();
    }

    render() {
        // The elements of the widget are added before this one, which is not
        // visible. They are the children of the ComponentEnclosure element, as in
        // the runtime, because of the CSS in the projects.
        return <template ref={this.markerRef}></template>;
    }
}

////////////////////////////////////////////////////////////////////////////////

function getIterators(flowContext: IFlowContext): number[] {
    return flowContext.dataContext.get(FLOW_ITERATOR_INDEXES_VARIABLE) || [];
}

// Everything that the widget reads only when it is created.
function getWidgetSource(
    widget: RuntimeWidget,
    flowContext: IFlowContext,
    runtime: WasmRuntime | undefined
) {
    const { type } = widget.runtimeDefinition;

    const bitmaps = new Map<string, Bitmap>();
    const colorNames = new Set<string>();

    const properties = {
        ...getStaticProperties(widget, type),
        ...widget.getConvertedProperties({
            getBitmapName: bitmap => {
                bitmaps.set(bitmap.objID, bitmap);
                return bitmap.objID;
            },
            getColorName: color => {
                if (color) {
                    colorNames.add(color);
                }
                return color;
            },
            isTypeUsed: type =>
                !!runtime && type in runtime.assetsMap.typeIndexes
        })
    };

    const alignHorizontal = widget.style.alignHorizontalProperty;

    const editorExecutionState = flowContext.flowState
        ? undefined
        : widget.getEditorExecutionState(flowContext);

    return {
        type,
        properties,
        bitmaps,
        colorNames,
        alignHorizontal,
        editorExecutionState,

        key: JSON.stringify([properties, alignHorizontal, editorExecutionState])
    };
}

type WidgetSource = ReturnType<typeof getWidgetSource>;

// Creates the widget again when its source is changed. After the other changes it
// updates the widget.
class RuntimeWidgetHost {
    private runtime: WasmRuntime | undefined;
    private flowState: IFlowState | undefined;
    private iterators: number[];

    private context: RuntimeWidgetContext | undefined;

    private disposeAutorun: IReactionDisposer;

    constructor(
        private widget: RuntimeWidget,
        private flowContext: IFlowContext,
        private marker: HTMLElement,
        private size: RuntimeWidgetSize
    ) {
        this.runtime = flowContext.projectStore.runtime as
            | WasmRuntime
            | undefined;
        this.flowState = flowContext.flowState;
        this.iterators = getIterators(flowContext);

        this.runtime?.runtimeWidgets?.add(this);

        const source = computed(
            () => getWidgetSource(widget, flowContext, this.runtime),
            { equals: (a, b) => a.key == b.key }
        );
        this.disposeAutorun = autorun(() => this.update(source.get()));
    }

    isFor(widget: RuntimeWidget, flowContext: IFlowContext) {
        return (
            this.widget == widget &&
            this.runtime == flowContext.projectStore.runtime &&
            this.flowState == flowContext.flowState &&
            this.iterators.join() == getIterators(flowContext).join()
        );
    }

    setSize(size: RuntimeWidgetSize) {
        const { width, height, opacity } = this.size;
        if (
            size.width != width ||
            size.height != height ||
            size.opacity != opacity
        ) {
            this.size = size;
            this.context?.layout(size);
        }
    }

    onAfterFrame(executedComponents: Set<string>) {
        this.context?.onAfterFrame(executedComponents);
    }

    destroy() {
        this.disposeAutorun();
        this.runtime?.runtimeWidgets?.delete(this);
        this.context?.destroy();
    }

    private update(source: WidgetSource) {
        if (this.context?.source == source) {
            this.context.update();
            return;
        }

        this.context?.destroy();
        this.context = new RuntimeWidgetContext(
            source,
            this.widget,
            this.flowContext,
            this.runtime,
            this.iterators,
            this.marker
        );
        this.context.create(this.size);
    }
}

////////////////////////////////////////////////////////////////////////////////

const NO_VALUE: ValueWithType = { value: undefined, valueType: "undefined" };

class RuntimeWidgetPropertyWatch implements IPropertyWatch {
    private valueWithType: ValueWithType;
    private savedValue: SavedValue;

    version = 0;

    constructor(
        private context: RuntimeWidgetContext,
        private propertyName: string
    ) {
        this.valueWithType = context.evalProperty(propertyName);
        this.savedValue = new SavedValue(this.valueWithType);
    }

    get isSet() {
        return this.context.isPropertySet(this.propertyName);
    }

    get value() {
        return this.valueWithType.value;
    }

    get valueType() {
        return this.valueWithType.valueType;
    }

    evaluate() {
        return (
            this.context.evalPropertyInEngine(this.propertyName) ??
            this.valueWithType
        ).value;
    }

    refresh() {
        const valueWithType = this.context.evalProperty(this.propertyName);
        if (valueWithType == this.valueWithType) {
            return;
        }
        this.valueWithType = valueWithType;
        // the same JSON object can be changed in place
        if (!this.savedValue.isEqual(valueWithType, true)) {
            this.savedValue = new SavedValue(valueWithType);
            this.version++;
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

class RuntimeWidgetContext implements WidgetContext {
    readonly widget: CompiledWidget;
    readonly element: HTMLElement;

    opacity: number | undefined;

    private view: WidgetView;
    private ownElements = new Set<Element>();

    private watches = new Map<string, RuntimeWidgetPropertyWatch>();
    private isUpdateRequested = false;

    // values of source.colorNames
    private colors: string;

    constructor(
        readonly source: WidgetSource,
        private editorWidget: RuntimeWidget,
        private flowContext: IFlowContext,
        private runtime: WasmRuntime | undefined,
        readonly iterators: number[],
        private marker: HTMLElement
    ) {
        this.element = marker.parentElement!;

        // What is empty here is used only by the view of the runtime, and not by
        // the widgets.
        this.widget = {
            type: source.type,
            componentIndex: -1,
            rect: { left: 0, top: 0, width: 0, height: 0 },
            styles: {},
            expressions: [],
            properties: source.properties,
            events: this.isRunning
                ? editorWidget.eventHandlers.map(({ eventName }) => eventName)
                : []
        };
    }

    ////////////////////////////////////////////////////////////////////////////
    // called by the host

    create(size: RuntimeWidgetSize) {
        this.colors = this.evalColors();
        this.view = this.editorWidget.runtimeDefinition.create(this);
        this.updateView();
        this.layout(size);
        this.view.mounted?.();
    }

    // Called by MobX. All the values are read here, because the widget can read
    // them later (the charts are drawn asynchronously).
    update() {
        for (const watch of this.watches.values()) {
            watch.refresh();
        }

        const colors = this.evalColors();
        const isThemeChanged = colors != this.colors;
        this.colors = colors;

        this.updateView();

        if (isThemeChanged) {
            this.view.themeChanged?.();
        }
    }

    layout({ width, height, opacity }: RuntimeWidgetSize) {
        this.opacity = opacity;
        this.view.layout?.(width, height);
    }

    onAfterFrame(executedComponents: Set<string>) {
        if (this.isUpdateRequested) {
            this.isUpdateRequested = false;
            this.updateView();
        }

        if (this.view.executed && executedComponents.size > 0) {
            const { flowStateIndex, componentIndex } = this.engineAddress ?? {};
            if (
                componentIndex != undefined &&
                executedComponents.has(
                    getComponentKey(flowStateIndex!, componentIndex)
                )
            ) {
                this.view.executed();
            }
        }
    }

    destroy() {
        this.view.destroy?.();
        for (const element of this.ownElements) {
            element.remove();
        }
    }

    private updateView() {
        this.view.update?.();
        if (!this.isRunning) {
            this.editorWidget.onEditorUpdate(this.flowContext, this.element);
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // evaluation of the properties

    isPropertySet(propertyName: string) {
        return !!getProperty(this.editorWidget, propertyName);
    }

    evalProperty(propertyName: string): ValueWithType {
        const { editorWidget, flowContext } = this;

        if (!this.isRunning) {
            return (
                editorWidget.getEditorValue(flowContext, propertyName) ??
                NO_VALUE
            );
        }

        return (
            evalPropertyWithType(flowContext, editorWidget, propertyName) ??
            // not evaluated yet
            this.evalPropertyInEngine(propertyName) ??
            NO_VALUE
        );
    }

    // undefined if the engine is not available
    evalPropertyInEngine(propertyName: string): ValueWithType | undefined {
        const { engineAddress } = this;
        if (!engineAddress || !this.isPropertySet(propertyName)) {
            return undefined;
        }

        const { flowStateIndex, flowIndex, componentIndex } = engineAddress;
        return this.runtime!.dashboardRuntime!.evaluator.evalProperty(
            flowStateIndex,
            componentIndex,
            this.runtime!.assetsMap.flows[flowIndex].components[componentIndex]
                .propertyIndexes[propertyName],
            this.iterators
        );
    }

    private evalColors() {
        return JSON.stringify(
            [...this.source.colorNames].map(color => this.getColor(color))
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // engine

    // undefined if the engine must not be called: the flow is stopped or this flow
    // state does not exist any more
    private get engineAddress() {
        const { runtime, flowContext, editorWidget } = this;

        const { flowState } = flowContext;
        if (!flowState || !runtime?.dashboardRuntime?.refreshFlowStates()) {
            return undefined;
        }

        const flowStateIndex = runtime.flowStateToFlowIndexMap.get(flowState);
        if (flowStateIndex == undefined) {
            return undefined;
        }

        const flowIndex = runtime.flowStateMap.get(flowStateIndex)!.flowIndex;

        return {
            flowStateIndex,
            flowIndex,
            componentIndex:
                runtime.assetsMap.flows[flowIndex].componentIndexes[
                    getObjectPathAsString(editorWidget)
                ]
        };
    }

    private get componentContext() {
        const { engineAddress } = this;
        return (
            engineAddress &&
            new DashboardComponentContext(
                this.runtime!.worker.wasm,
                engineAddress.flowStateIndex,
                engineAddress.componentIndex
            )
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // WidgetContext

    get isRunning() {
        return !!this.flowContext.flowState;
    }

    // after a change of the page it is still hidden here, so focus() does nothing
    takeFocus(element: HTMLElement) {
        if (this.isRunning) {
            element.focus();
        }
    }

    append(element: Element) {
        this.ownElements.add(element);
        this.marker.before(element);
    }

    get isRTL() {
        return !!this.runtime?.isRTL;
    }

    get flowStateIndex() {
        return this.engineAddress?.flowStateIndex ?? -1;
    }

    watch(propertyName: string) {
        let watch = this.watches.get(propertyName);
        if (!watch) {
            watch = new RuntimeWidgetPropertyWatch(this, propertyName);
            this.watches.set(propertyName, watch);
        }
        return watch;
    }

    assign(propertyName: string, value: any) {
        const { componentContext } = this;
        if (componentContext) {
            componentContext.assignProperty(
                propertyName,
                value,
                this.iterators
            );
            this.runtime!.dashboardRuntime!.scheduleUpdate();
        }
    }

    requestUpdate() {
        if (this.engineAddress) {
            this.isUpdateRequested = true;
            this.runtime!.dashboardRuntime!.scheduleUpdate();
        } else {
            this.updateView();
        }
    }

    hasEvent(eventName: string) {
        return this.widget.events.indexOf(eventName) != -1;
    }

    emit(name: string, valueType: ValueType, value?: object) {
        if (!this.engineAddress) {
            return;
        }

        if (valueType.startsWith("struct:")) {
            const indexes = this.iterators.length > 0 ? this.iterators : [0];
            value = { index: indexes[0], indexes, ...value };
        }

        this.runtime!.executeWidgetAction(
            this.flowContext,
            this.editorWidget,
            name,
            value,
            valueType
        );
        this.runtime!.dashboardRuntime!.scheduleUpdate();
    }

    // undefined if it is a style of a part that is not set
    private getDashboardStyle(
        stylePropertyName: string
    ): DashboardStyle | undefined {
        return getProperty(this.editorWidget, stylePropertyName);
    }

    getStyle(stylePropertyName = "style") {
        const style = this.getDashboardStyle(stylePropertyName);
        return (
            style && {
                className: style.className,
                alignHorizontal: style.findValue("alignHorizontal")?.value
            }
        );
    }

    getStyleClassName(stylePropertyName = "style") {
        return (
            this.getDashboardStyle(stylePropertyName)?.getClassNames(
                this.flowContext,
                this.element
            ) ?? ""
        );
    }

    getColor(color: string) {
        return getThemedColor(this.flowContext.projectStore, color).colorValue;
    }

    getBitmap(nameOrIndex: string | number) {
        const name =
            typeof nameOrIndex == "number"
                ? this.runtime?.assetsMap.bitmaps[nameOrIndex - 1]
                : nameOrIndex;
        const bitmap =
            name &&
            (this.source.bitmaps.get(name) ??
                findBitmap(getProject(this.editorWidget), name));
        return bitmap ? bitmap.imageSrc : undefined;
    }

    getExecutionState<T>(): T | undefined;
    getExecutionState<T>(create: () => T): T;
    getExecutionState<T>(create?: () => T) {
        if (!this.isRunning) {
            return (this.source.editorExecutionState as T) ?? create?.();
        }

        const { componentContext } = this;
        if (!componentContext) {
            // the last state is shown after the flow is stopped
            return (
                this.flowContext.flowState!.getComponentExecutionState<T>(
                    this.editorWidget
                ) ?? create?.()
            );
        }

        let executionState = componentContext.getComponentExecutionState<T>();
        if (!executionState && create) {
            executionState = create();
            componentContext.setComponentExecutionState<T>(executionState);
        }
        return executionState;
    }

    // The containers are rendered by React, their classes in the project editor
    // don't extend RuntimeWidget.

    createChildren(): never {
        throw new Error("Not a container");
    }

    createItems(): never {
        throw new Error("Not a container");
    }

    createUserWidgetPage(): never {
        throw new Error("Not a container");
    }
}
