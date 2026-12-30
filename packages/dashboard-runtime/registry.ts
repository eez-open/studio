import type {
    CompiledDashboard,
    CompiledStyle,
    CompiledWidget
} from "./compiled-dashboard";
import type { DashboardComponentContext } from "./engine/component-context";
import type { DashboardServices } from "./host";
import type { StyleTarget } from "./style-targets";
import type {
    IObjectVariableType,
    IObjectVariableValueFieldDescription,
    ValueType
} from "./types";

////////////////////////////////////////////////////////////////////////////////

// Value of a widget property. It is kept up to date while the widget exists,
// WidgetView.update is called after a change.
export interface IPropertyWatch {
    // false if the property has no expression
    readonly isSet: boolean;
    readonly value: any;
    readonly valueType: ValueType;
    // increased by every change
    readonly version: number;

    // the value at this moment, without waiting for the next update
    evaluate(): any;
}

export interface IViewGroup {
    layout(width: number, height: number): void;
    destroy(): void;
}

export type ChildrenLayout = "static" | "horizontal" | "vertical";

// width and height are those of the list
export type GetItemPosition = (
    index: number,
    width: number,
    height: number
) => { left: number; top: number };

export interface IItems {
    setItems(widget: CompiledWidget, count: number): void;
    layout(width: number, height: number): void;
}

export interface IUserWidgetPage {
    layout(width: number, height: number): void;
}

export interface WidgetContext {
    readonly widget: CompiledWidget;

    // false in the Studio editor, where the widget is only shown
    readonly isRunning: boolean;

    // Called by the inputs in WidgetView.mounted. Only one of the inputs shown at
    // the same time gets the focus. There is no focus after a change of the page.
    takeFocus(element: HTMLElement): void;

    // Outer element of the widget. The runtime takes care of its position, size,
    // class names and visibility.
    readonly element: HTMLElement;

    // Adds an element of the widget inside of the outer element. In Studio there
    // can also be other elements, so appendChild must not be used for this.
    append(element: Element): void;

    // opacity set by the timeline
    readonly opacity: number | undefined;

    readonly isRTL: boolean;

    // Used only by the widgets of Studio. The iterators are the indexes in the
    // lists and grids, the first one is that of the innermost.
    readonly flowStateIndex: number;
    readonly iterators: number[];

    watch(propertyName: string): IPropertyWatch;
    assign(propertyName: string, value: any): void;

    // WidgetView.update is called in the next update also if there is no change.
    // An input calls this in its event handlers, so that it shows the value from
    // the flow if the flow did not accept the entered one.
    requestUpdate(): void;

    hasEvent(eventName: string): boolean;
    // The name of an event, does nothing if the event has no handler, or the name
    // of an output. If valueType is a structure, index and indexes (position in
    // the lists and grids) are added to the value.
    emit(name: string, valueType: ValueType, value?: object): void;

    getStyle(stylePropertyName?: string): CompiledStyle | undefined;

    // Class names of one of the styles of the widget, with its conditional styles.
    // Empty if the style has no properties, for example of a part of the widget.
    getStyleClassName(stylePropertyName?: string): string;

    createChildren(
        parentElement: HTMLElement,
        widgets: CompiledWidget[],
        layout: ChildrenLayout
    ): IViewGroup;

    // Items of a list: the same widget many times, each time with its own index.
    createItems(
        parentElement: HTMLElement,
        getPosition: GetItemPosition
    ): IItems;

    // The page of this user widget, it is empty while its flow does not exist.
    createUserWidgetPage(parentElement: HTMLElement): IUserWidgetPage;

    // Color by its name in the selected theme. Only for the colors that can not
    // be in the CSS, the build adds them to CompiledTheme.colors.
    getColor(color: string): string;

    // URL of the image, by the name or by the value of the type bitmap
    getBitmap(nameOrIndex: string | number): string | undefined;

    // State shared with the flow: with WidgetDefinition.execute and with the
    // actions (see DashboardComponentContext.getComponentExecutionState).
    getExecutionState<T>(): T | undefined;
    getExecutionState<T>(create: () => T): T;
}

export interface WidgetView {
    // a watched value is changed
    update?(): void;

    // called also when the timeline position is changed
    layout?(width: number, height: number): void;

    // the element is added to the document
    mounted?(): void;

    // the widget is executed in the flow, once or more, since the last update
    executed?(): void;

    // WidgetContext.getColor can return another color
    themeChanged?(): void;

    destroy?(): void;
}

export interface WidgetDefinition {
    type: string;

    // properties without an expression, stored in CompiledWidget.properties
    staticProperties?: string[];

    // By default the outer element has the class names of the style. If this is
    // true the widget sets them (WidgetContext.getStyleClassName) on its own
    // element.
    ownStyle?: boolean;

    // By the name of the style property. If the property is not here the style is
    // that of the outer element.
    styles?: { [stylePropertyName: string]: StyleTarget };

    create(context: WidgetContext): WidgetView;

    // called by the engine when the widget is executed in the flow
    execute?(context: DashboardComponentContext): void;

    // npm packages used by the widget, they are added to the exported application
    dependencies?: string[];

    // Style sheets from these packages. In Studio they are in app.less.
    styleSheets?: string[];
}

////////////////////////////////////////////////////////////////////////////////

const widgets = new Map<string, WidgetDefinition>();

export function registerWidget(definition: WidgetDefinition) {
    widgets.set(definition.type, definition);
}

export function getWidgetDefinition(type: string) {
    return widgets.get(type);
}

export function executeWidget(
    definition: WidgetDefinition,
    context: DashboardComponentContext
) {
    propagateWidgetHandle(context);
    definition.execute?.(context);
}

function propagateWidgetHandle(context: DashboardComponentContext) {
    if (!context.getOutputType("@widget")) {
        return;
    }

    const { WasmFlowRuntime, flowStateIndex, componentIndex } = context;
    if (!WasmFlowRuntime.hasWidgetHandle(flowStateIndex, componentIndex)) {
        context.propagateValue(
            "@widget",
            WasmFlowRuntime.getWidgetHandle(flowStateIndex, componentIndex)
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

// An action executed by a function in the runtime. The other actions, such as
// Delay or SetVariable, are executed by the engine.
export interface ActionDefinition {
    // class name of the action in Studio
    type: string;

    execute(context: DashboardComponentContext): void;

    // see WidgetDefinition.dependencies
    dependencies?: string[];
}

const actions = new Map<string, ActionDefinition>();

export function registerAction(definition: ActionDefinition) {
    actions.set(definition.type, definition);
}

export function getActionDefinition(type: string) {
    return actions.get(type);
}

////////////////////////////////////////////////////////////////////////////////

// Object that exists outside of the flow, such as a connection. A value of the
// type "object:..." in the flow has the id of the object and a copy of its
// fields.
export interface ObjectTypeDefinition extends IObjectVariableType {
    // name without "object:"
    type: string;

    // Asks the user for the parameters, returns undefined if canceled. It is
    // called when a persistent variable has no value.
    editConstructorParams?(
        variable: { fullName: string; description?: string },
        constructorParams: any,
        services: DashboardServices
    ): Promise<any>;

    createValue(constructorParams: any, isRuntime: boolean): any;
    destroyValue(value: any, newValue?: any): void;
    getValue(variableValue: any): any;

    // see WidgetDefinition.dependencies
    dependencies?: string[];
}

const objectTypes = new Map<string, ObjectTypeDefinition>();

export function registerObjectType(definition: ObjectTypeDefinition) {
    objectTypes.set(definition.type, {
        ...definition,
        valueFieldDescriptions: addStatusField(
            definition.valueFieldDescriptions
        )
    });
}

// valueType is "object:..."
export function getObjectTypeDefinition(valueType: string) {
    return valueType.startsWith("object:")
        ? objectTypes.get(valueType.substring("object:".length))
        : undefined;
}

// every object type has it as the last field
export function addStatusField(
    valueFieldDescriptions: IObjectVariableValueFieldDescription[]
): IObjectVariableValueFieldDescription[] {
    return [
        ...valueFieldDescriptions,
        {
            name: "status",
            valueType: ["label", "image", "color", "error"].map(name => ({
                name,
                valueType: "string",
                getFieldValue: value => value[name]
            })),
            getFieldValue: value => value.status
        }
    ];
}

////////////////////////////////////////////////////////////////////////////////

// Studio shows the status of the objects, so it must know when they change.
type ObjectCreatedCallback = (object: any) => void;

const objectCreatedCallbacks: ObjectCreatedCallback[] = [];

export function onObjectCreated(callback: ObjectCreatedCallback) {
    objectCreatedCallbacks.push(callback);
}

// called by the object types for each new object
export function objectCreated(object: any) {
    for (const callback of objectCreatedCallbacks) {
        callback(object);
    }
}

////////////////////////////////////////////////////////////////////////////////

// npm packages required by the dashboard
export function getDependencies(dashboard: CompiledDashboard) {
    const { requires } = dashboard;
    return [
        ...new Set(
            [
                ...requires.widgets.map(type => widgets.get(type)),
                ...requires.actions.map(type => actions.get(type)),
                ...requires.objectTypes.map(type => objectTypes.get(type))
            ].flatMap(definition => definition?.dependencies ?? [])
        )
    ].sort();
}

// style sheets from these packages
export function getStyleSheets(dashboard: CompiledDashboard) {
    return [
        ...new Set(
            dashboard.requires.widgets.flatMap(
                type => widgets.get(type)?.styleSheets ?? []
            )
        )
    ];
}
