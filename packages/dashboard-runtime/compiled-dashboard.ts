import type { ValueType } from "./types";

// The user interface of a dashboard, made by the Studio build
// (project-editor/build/dashboard.ts). The flow is in the binary assets and in
// the assets map. Everything is referenced by its index in the assets map.

// must be increased with every change that an older runtime does not understand
export const COMPILED_DASHBOARD_FORMAT_VERSION = 1;

export interface CompiledDashboard {
    formatVersion: number;

    // persistent variables and the variables with an object, such as a connection
    globalVariables: CompiledGlobalVariable[];

    // Class names by the names in the assets map (AssetsMap.
    // dashboardComponentTypeToNameMap), if they are not the same: the project can
    // have an older name of the component.
    componentTypes: { [name: string]: string };

    // pages and user widgets
    pages: CompiledPage[];

    styles: CompiledStyle[];

    // the first one is the default, there is always at least one
    themes: CompiledTheme[];

    // by name, URL of the image
    bitmaps: { [name: string]: string };

    requires: {
        widgets: string[];
        // only the actions that are not executed by the engine
        actions: string[];
        // without "object:"
        objectTypes: string[];
    };
}

export interface CompiledGlobalVariable {
    // full name, with the name of the imported project
    name: string;
    description?: string;
    type: ValueType;
    globalVariableIndex: number;
    persistent: boolean;
}

export interface CompiledTheme {
    name: string;

    // plain CSS, without nesting
    cssRules: string[];

    // by the flow index of a page
    pageBackgroundColors: { [flowIndex: number]: string };

    // by name, only the colors used outside of the CSS (see WidgetContext.getColor)
    colors: { [name: string]: string };
}

export interface CompiledRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

export interface CompiledPage {
    flowIndex: number;
    name: string;
    rect: CompiledRect;
    scaleToFit: boolean;
    classNames: string[];
    widgets: CompiledWidget[];
}

export interface CompiledWidget {
    // "ButtonDashboardWidget", ... see WidgetDefinition. A container with the
    // Docking Manager layout is "DockingManagerContainer".
    type: string;

    // class name of the element, used in the CSS, if it is not the same as type
    className?: string;

    componentIndex: number;

    rect: CompiledRect;
    resizing?: CompiledResizing;
    timeline?: CompiledKeyframe[];

    // index of the style by the name of the property: style, disabledStyle, ...
    styles: { [propertyName: string]: number };

    // properties with an expression, evaluated by the engine
    expressions: string[];

    // properties without an expression (see WidgetDefinition.staticProperties)
    properties: { [propertyName: string]: any };

    // events that have a handler
    events: string[];

    // of a container; List and Grid have one, used for all the items
    children?: CompiledWidget[];
}

export interface CompiledStyle {
    // with the class names of the parent styles
    classNames: string[];

    alignHorizontal?: string;

    // propertyName is a name from the assets map
    conditionalStyles?: { propertyName: string; classNames: string[] }[];
    dynamicCSSPropertyName?: string;
}

export const PIN_TO_LEFT = 1;
export const PIN_TO_RIGHT = 2;
export const PIN_TO_TOP = 4;
export const PIN_TO_BOTTOM = 8;

export const FIX_WIDTH = 1;
export const FIX_HEIGHT = 2;

export interface CompiledResizing {
    pinToEdge: number;
    fixSize: number;
}

export interface CompiledKeyframeValue {
    value: number;
    easingFunction: string;
}

// only the enabled properties
export interface CompiledKeyframe {
    start: number;
    end: number;

    left?: CompiledKeyframeValue;
    top?: CompiledKeyframeValue;
    width?: CompiledKeyframeValue;
    height?: CompiledKeyframeValue;
    scaleX?: CompiledKeyframeValue;
    scaleY?: CompiledKeyframeValue;
    rotate?: CompiledKeyframeValue;
    opacity?: CompiledKeyframeValue;

    // control points of the path from the previous to this position:
    // none, [x, y] or [x1, y1, x2, y2]
    controlPoints: number[];
}
