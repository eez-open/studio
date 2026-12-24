import React from "react";
import { observable, computed, makeObservable, runInAction } from "mobx";
import { keepAliveComputed } from "project-editor/core/keep-alive";
import classNames from "classnames";
import { each } from "lodash-es";

import { validators } from "eez-studio-shared/validation";
import { BoundingRectBuilder, Point, Rect } from "eez-studio-shared/geometry";

import {
    IFieldProperties,
    showGenericDialog
} from "eez-studio-ui/generic-dialog";

import * as notification from "eez-studio-ui/notification";

import {
    IEezObject,
    EezObject,
    ClassInfo,
    PropertyInfo,
    PropertyType,
    findClass,
    areAllChildrenOfTheSameParent,
    IOnSelectParams,
    getParent,
    makeDerivedClassInfo,
    PropertyProps,
    isPropertyHidden,
    getProperty,
    MessageType,
    registerClass,
    FlowPropertyType,
    setParent,
    IMessage,
    IPropertyGridGroupDefinition,
    isPropertyOptional,
    setKey,
    WidgetEvents,
    findPropertyByNameInClassInfo
} from "project-editor/core/object";
import { Property } from "project-editor/ui-components/PropertyGrid/Property";
import { isPropertyInError } from "project-editor/ui-components/PropertyGrid/utils";
import {
    getChildOfObject,
    isEezObjectArray,
    getClassInfo,
    getLabel,
    findPropertyByNameInObject,
    getAncestorOfType,
    Message,
    propertyNotSetMessage,
    updateObject,
    createObject,
    ProjectStore,
    getObjectIcon,
    replaceObject,
    replaceObjects
} from "project-editor/store";
import {
    isEezFlowLiteProject,
    isEezGuiProject,
    isLVGLProject,
    isNotDashboardProject,
    isNotLVGLProject,
    isNotProjectWithFlowSupport
} from "project-editor/project/project-type-traits";
import { objectToJS } from "project-editor/store";
import { getClass } from "project-editor/core/object";
import { IContextMenuContext, getProjectStore } from "project-editor/store";

import type {
    IResizeHandler,
    IFlowContext
} from "project-editor/flow/flow-interfaces";
import {
    calcComponentGeometry,
    ComponentGeometry
} from "project-editor/flow/editor/render";
import {
    IResizing,
    ResizingProperty
} from "project-editor/flow/editor/resizing-widget-property";
import { getEditorWidgetBox } from "project-editor/flow/editor/eez-gui-editor-boxes";
import {
    getDrawnRect,
    getProjectRect,
    type ContainerResize
} from "project-editor/flow/editor/static-layout";

import type {
    ICustomWidgetCreateParams,
    Page
} from "project-editor/features/page/page";
import {
    getAdditionalStyleFlowProperties,
    getStyleVariants,
    getVariantRulesExpression,
    isStyleEmpty,
    Style,
    VariantRule,
    WIDGET_VARIANT_NONE
} from "project-editor/features/style/style";
import type {
    ContainerWidget,
    UserWidgetWidget,
    ListWidget,
    SelectWidget
} from "project-editor/flow/components/widgets/eez-gui/containers";
import type {
    ContainerDashboardWidget,
    ListDashboardWidget,
    SelectDashboardWidget
} from "project-editor/flow/components/widgets/dashboard/containers";
import { WIDGET_TYPE_NONE } from "project-editor/flow/components/component-types";
import type { Assets, DataBuffer } from "project-editor/build/assets";
import {
    buildAssignableExpression,
    buildExpression,
    checkAssignableExpression,
    checkExpression,
    checkTemplateLiteralExpression,
    evalConstantExpression,
    parseIdentifier
} from "project-editor/flow/expression";
import {
    variableTypeProperty,
    ValueType,
    VariableTypeFieldComponent,
    CLICK_EVENT_STRUCT_NAME,
    isValidType,
    migrateType,
    makeActionParamsValue
} from "project-editor/features/variable/value-type";
import { expressionBuilder } from "./expression/ExpressionBuilder";
import { getComponentName } from "project-editor/flow/components/components-registry";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { FLOW_ITERATOR_INDEX_VARIABLE } from "project-editor/features/variable/defs";
import type {
    EnumItems,
    IActionComponentDefinition,
    IComponentProperty,
    IDashboardComponentContext
} from "eez-studio-types";
import {
    flowGroup,
    generalGroup,
    geometryGroup,
    layoutGroup,
    specificGroup,
    styleGroup,
    timelineGroup
} from "project-editor/ui-components/PropertyGrid/groups";
import { IconAction } from "eez-studio-ui/action";
import { observer } from "mobx-react";
import {
    ALIGN_HORIZONTAL_LEFT_ICON,
    ALIGN_HORIZONTAL_CENTER_ICON,
    ALIGN_HORIZONTAL_RIGHT_ICON,
    ALIGN_VERTICAL_TOP_ICON,
    ALIGN_VERTICAL_CENTER_ICON,
    ALIGN_VERTICAL_BOTTOM_ICON,
    DISTRIBUTE_HORIZONTAL_LEFT_ICON,
    DISTRIBUTE_HORIZONTAL_CENTER_ICON,
    DISTRIBUTE_HORIZONTAL_RIGHT_ICON,
    DISTRIBUTE_HORIZONTAL_GAPS_ICON,
    DISTRIBUTE_VERTICAL_TOP_ICON,
    DISTRIBUTE_VERTICAL_CENTER_ICON,
    DISTRIBUTE_VERTICAL_BOTTOM_ICON,
    DISTRIBUTE_VERTICAL_GAPS_ICON
} from "project-editor/ui-components/icons";
import { ProjectContext } from "project-editor/project/context";
import { Icon } from "eez-studio-ui/icon";
import type { LVGLPageRuntime } from "project-editor/lvgl/page-runtime";

import {
    getTimelineEditorState,
    getTimelineRect,
    isTimelineEditorActive,
    TimelineKeyframe,
    TimelineKeyframePropertyUI,
    timelineStyleHook
} from "project-editor/flow/timeline";
import {
    getInputDisplayName,
    getOutputDisplayName
} from "project-editor/flow/helper";

import {
    getSerializationOrStoreProject,
    getSerializationProject,
    wireSourceChanged
} from "project-editor/store/serialization";
import { StylePropertyUI } from "project-editor/features/style/StylePropertyUI";
import { findVariable, ProjectType } from "project-editor/project/project";
import type { Action } from "project-editor/features/action/action";
import type { IMenuItem } from "project-editor/core/menu";

////////////////////////////////////////////////////////////////////////////////

let positionAndSize:
    | {
          top: number;
          left: number;
          width: number;
          height: number;
      }
    | undefined = undefined;

////////////////////////////////////////////////////////////////////////////////

const resizingProperty: PropertyInfo = {
    name: "resizing",
    type: PropertyType.Any,
    propertyGridGroup: geometryGroup,
    propertyGridRowComponent: ResizingProperty,
    skipSearch: true,
    // the LVGL pages have no "Scale to fit"
    disabled: (widget: Widget) => isLVGLProject(widget),
    hideInPropertyGrid: (widget: Widget) =>
        hasCompactGeometry(widget) || isResizingHidden(widget)
};

function isResizingHidden(widget: Widget) {
    return (
        isLVGLProject(widget) ||
        isWidgetUnderDockingManager(widget) ||
        isPresetWidget(widget) ||
        // has the size of the Select, also when the Select is drawn in
        // another size (build/widgets.ts)
        isSelectChild(widget) ||
        // the List draws its items where it lays them out
        isListItem(widget)
    );
}

////////////////////////////////////////////////////////////////////////////////

export function makeDataPropertyInfo(
    name: string,
    props?: Partial<PropertyInfo>,
    expressionType: ValueType = "any"
): PropertyInfo {
    return Object.assign(
        makeExpressionProperty(
            {
                name,
                type: PropertyType.ObjectReference,
                referencedObjectCollectionPath: "variables/globalVariables",
                propertyGridGroup: specificGroup,
                onSelect: (
                    object: IEezObject,
                    propertyInfo: PropertyInfo,
                    params: IOnSelectParams
                ) => {
                    return expressionBuilder(
                        object,
                        propertyInfo,
                        {
                            assignableExpression: false,
                            title: "Expression Builder"
                        },
                        params
                    );
                },
                isOnSelectAvailable: (component: Component) => {
                    return ProjectEditor.getProject(component).projectTypeTraits
                        .hasFlowSupport;
                }
            },
            expressionType
        ),
        props
    );
}

export function makeStylePropertyInfo(
    name: string,
    displayName?: string,
    props?: Partial<PropertyInfo>
): PropertyInfo {
    return Object.assign(
        {
            name,
            displayName,
            type: PropertyType.Object,
            typeClass: Style,
            propertyGridGroup: styleGroup,
            propertyGridCollapsable: true,
            propertyGridCollapsableDefaultPropertyName: "useStyle",
            enumerable: false,
            hideInPropertyGrid: true
        },
        props
    );
}

export function makeTextPropertyInfo(
    name: string,
    props?: Partial<PropertyInfo>
): PropertyInfo {
    return Object.assign(
        {
            name,
            type: PropertyType.String,
            propertyGridGroup: specificGroup
        },
        props
    );
}

export function migrateStyleProperty(jsObject: any, propertyName: string) {
    if (jsObject[propertyName] === undefined) {
        jsObject[propertyName] = {
            useStyle: "default"
        };
    } else if (typeof jsObject[propertyName] === "string") {
        jsObject[propertyName] = {
            useStyle: jsObject[propertyName]
        };
    } else if (jsObject[propertyName].inheritFrom) {
        jsObject[propertyName].useStyle = jsObject[propertyName].inheritFrom;
        delete jsObject[propertyName].inheritFrom;
    }
}

// The style of a part of a widget (the label and the unit of the DisplayData,
// the label and the line of the Input): not set while it is empty (no style
// used, no values of its own), then built as 0 and the firmware draws the part
// in the widget style (no line).
export function migrateOptionalStyleProperty(
    jsObject: any,
    propertyName: string
) {
    if (jsObject[propertyName] === undefined) {
        jsObject[propertyName] = {};
    }
}

// The style of a part of a widget that is made when the part is set (the
// icons of a Text or an Input, the label of a DropDownList), in the
// updateObjectValueHook of the widget: parts is a list of [part property,
// style property]. A widget without the part has no style object, so a
// project file doesn't grow.
export function addPartStyles(
    widget: Widget,
    values: any,
    parts: [string, string][]
) {
    for (const [partName, styleName] of parts) {
        if (
            values[partName] &&
            !(widget as any)[styleName] &&
            values[styleName] === undefined
        ) {
            const style = createObject<Style>(
                getProjectStore(widget),
                {} as any,
                Style,
                styleName
            );
            setParent(style, widget);
            values[styleName] = style;
        }
    }
}

export function getOptionalStyleIndex(
    assets: Assets,
    widget: Widget,
    propertyName: string
) {
    const style = (widget as any)[propertyName];
    return style instanceof Style && !isStyleEmpty(style)
        ? assets.getStyleIndex(widget, propertyName)
        : 0;
}

function getClassFromType(projectStore: ProjectStore, type: string) {
    if (type.startsWith("Local.")) {
        type = "UserWidgetWidget";
    }

    if (type == "OverrideStyle") {
        type = "OverrideStyleActionComponent";
    }

    type = getLiteWidgetType(
        projectStore,
        getDashboardWidgetType(projectStore, type)
    );

    let componentClass;

    const projectTypeTraits =
        projectStore.project?.projectTypeTraits ||
        getSerializationProject().projectTypeTraits;
    if (projectTypeTraits.isDashboard) {
        if (
            type + "Widget" == "DropDownListWidget" ||
            type == "DropDownListWidget"
        ) {
            type = "DropDownListDashboardWidget";
        } else if (
            type + "Widget" == "QRCodeWidget" ||
            type == "QRCodeWidget"
        ) {
            type = "QRCodeDashboardWidget";
        } else if (
            type + "Widget" == "ProgressWidget" ||
            type == "ProgressWidget"
        ) {
            type = "ProgressDashboardWidget";
        } else if (
            type + "Widget" == "ButtonWidget" ||
            type == "ButtonWidget"
        ) {
            type = "ButtonDashboardWidget";
        } else if (type + "Widget" == "TextWidget" || type == "TextWidget") {
            type = "TextDashboardWidget";
        } else if (
            type + "Widget" == "BitmapWidget" ||
            type == "BitmapWidget"
        ) {
            type = "BitmapDashboardWidget";
        } else if (
            type + "Widget" == "RectangleWidget" ||
            type == "RectangleWidget"
        ) {
            type = "RectangleDashboardWidget";
        } else if (
            type + "Widget" == "CheckboxWidget" ||
            type == "CheckboxWidget"
        ) {
            type = "CheckboxDashboardWidget";
        } else if (
            type + "Widget" == "RadioWidget" ||
            type == "RadioWidget"
        ) {
            type = "RadioDashboardWidget";
        }
    }

    componentClass = findClass(type + "Widget");
    if (componentClass) {
        return componentClass;
    }

    componentClass = findClass(type);
    if (componentClass) {
        return componentClass;
    }

    if (type.endsWith("ActionComponent")) {
        type = type.substring(0, type.length - "ActionComponent".length);

        componentClass = findClass(type);

        if (componentClass) {
            return componentClass;
        }
    }

    componentClass = projectStore.importedActionComponentClasses.get(type);
    if (componentClass) {
        return componentClass;
    }

    return NotFoundComponent;
}

export function getComponentClass(projectStore: ProjectStore, jsObject: any) {
    if (jsObject.type === "EvalActionComponent") {
        jsObject.type = "EvalJSExprActionComponent";
    }
    if (jsObject.type === "ScpiActionComponent") {
        jsObject.type = "SCPIActionComponent";
    }
    if (jsObject.type === "GetVariableActionComponent") {
        jsObject.type = "WatchVariableActionComponent";
    }
    if (jsObject.type === "HTTPGet") {
        jsObject.type = "HTTP";
    }
    if (
        jsObject.type === "LayoutViewWidget" ||
        jsObject.type === "LayoutView"
    ) {
        jsObject.type = "UserWidgetWidget";
    }
    if (jsObject.type == "SCPITerminalWidget") {
        jsObject.type = "InstrumentTerminalWidget";
    }
    jsObject.type = getLiteWidgetType(
        projectStore,
        getDashboardWidgetType(projectStore, jsObject.type)
    );
    return getClassFromType(projectStore, jsObject.type);
}

// The container widgets of the Dashboard projects (widgets/dashboard/
// containers.tsx) and of the EEZ-GUI projects (widgets/eez-gui/
// containers.tsx). A Dashboard project loads the EEZ-GUI types as the
// Dashboard ones, the other projects load the Dashboard types (pasted widgets)
// as the EEZ-GUI ones.
const DASHBOARD_WIDGET_TYPES: [string, string][] = [
    ["ContainerWidget", "ContainerDashboardWidget"],
    ["ListWidget", "ListDashboardWidget"],
    ["GridWidget", "GridDashboardWidget"],
    ["SelectWidget", "SelectDashboardWidget"],
    ["UserWidgetWidget", "UserWidgetDashboardWidget"]
];

function getDashboardWidgetType(projectStore: ProjectStore, type: string) {
    if (
        getSerializationOrStoreProject(projectStore)?.projectTypeTraits
            .isDashboard
    ) {
        for (const [eezGuiType, dashboardType] of DASHBOARD_WIDGET_TYPES) {
            // old projects have "Container", "List", "Grid" and "Select"
            if (type == eezGuiType || type + "Widget" == eezGuiType) {
                return dashboardType;
            }
        }
    } else {
        for (const [eezGuiType, dashboardType] of DASHBOARD_WIDGET_TYPES) {
            if (type == dashboardType) {
                return eezGuiType;
            }
        }
    }
    return type;
}

// The widgets of the eez-gui-lite projects (eez-gui-lite/widgets.tsx) and the
// EEZ-GUI widgets they are copies of. An eez-gui-lite project loads the EEZ-GUI
// widget types as the eez-gui-lite ones, the other projects load the
// eez-gui-lite types (pasted widgets) as the EEZ-GUI ones.
const LITE_WIDGET_TYPES: [string, string][] = [
    ["TextWidget", "TextLiteWidget"],
    ["ButtonWidget", "ButtonLiteWidget"],
    ["RectangleWidget", "RectangleLiteWidget"],
    ["SwitchWidget", "SwitchLiteWidget"],
    ["ContainerWidget", "ContainerLiteWidget"],
    ["SelectWidget", "SelectLiteWidget"]
];

function getLiteWidgetType(projectStore: ProjectStore, type: string) {
    if (
        getSerializationOrStoreProject(projectStore)?.projectTypeTraits
            .isEezGuiLite
    ) {
        for (const [eezGuiType, liteType] of LITE_WIDGET_TYPES) {
            // old projects have "Container" and "Select"
            if (type == eezGuiType || type + "Widget" == eezGuiType) {
                return liteType;
            }
        }
    } else {
        for (const [eezGuiType, liteType] of LITE_WIDGET_TYPES) {
            if (type == liteType) {
                return eezGuiType;
            }
        }
    }
    return type;
}

export function outputIsOptionalIfAtLeastOneOutputExists(
    component: Component,
    componentOutput: ComponentOutput
) {
    const connectionLines = ProjectEditor.getFlow(component).connectionLines;

    for (const componentOutput of component.outputs) {
        if (componentOutput.name != "@seqout") {
            if (
                connectionLines.find(
                    connectionLine =>
                        connectionLine.sourceComponent === component &&
                        connectionLine.output === componentOutput.name
                )
            ) {
                return true;
            }
        }
    }

    return false;
}

function isComponentInputOptional(
    component: Component,
    componentInput: ComponentInput
) {
    return typeof componentInput.isOptionalInput == "boolean"
        ? componentInput.isOptionalInput
        : componentInput.isOptionalInput(component, componentInput);
}

function isComponentOutputOptional(
    component: Component,
    componentOutput: ComponentOutput
) {
    return typeof componentOutput.isOptionalOutput == "boolean"
        ? componentOutput.isOptionalOutput
        : componentOutput.isOptionalOutput(component, componentOutput);
}

////////////////////////////////////////////////////////////////////////////////

export function makeExpressionProperty(
    propertyInfo: PropertyInfo,
    expressionType: ValueType
): PropertyInfo {
    return Object.assign(
        {
            flowProperty: "input",
            expressionType,
            propertyMenu:
                propertyInfo.flowProperty == undefined
                    ? (props: PropertyProps) => {
                          let menuItems: IMenuItem[] = [];

                          if (props.objects.length == 1) {
                              const component = ProjectEditor.getComponent(
                                  props.objects[0]
                              );

                              if (
                                  component &&
                                  !getProperty(
                                      component,
                                      props.propertyInfo.name
                                  ) &&
                                  !component.customInputs.find(
                                      componentInput =>
                                          componentInput.name ==
                                          props.propertyInfo.name
                                  )
                              ) {
                                  menuItems.push({
                                      label: "Convert to input",
                                      click: () => {
                                          const projectStore = getProjectStore(
                                              props.objects[0]
                                          );

                                          projectStore.undoManager.setCombineCommands(
                                              true
                                          );

                                          const customInput =
                                              createObject<CustomInput>(
                                                  projectStore,
                                                  {
                                                      name: props.propertyInfo
                                                          .name,
                                                      type:
                                                          props.propertyInfo
                                                              .expressionType ||
                                                          "any"
                                                  },
                                                  CustomInput
                                              );

                                          projectStore.addObject(
                                              component.customInputs,
                                              customInput
                                          );

                                          projectStore.updateObject(component, {
                                              [props.propertyInfo.name]:
                                                  customInput.name
                                          });

                                          projectStore.undoManager.setCombineCommands(
                                              false
                                          );
                                      }
                                  });
                              }
                          }

                          return menuItems;
                      }
                    : undefined,
            onSelect: (
                object: IEezObject,
                propertyInfo: PropertyInfo,
                params: IOnSelectParams
            ) =>
                expressionBuilder(
                    object,
                    propertyInfo,
                    {
                        assignableExpression: false,
                        title:
                            propertyInfo.flowProperty == "scpi-template-literal"
                                ? "SCPI Builder"
                                : "Expression Builder"
                    },
                    params
                ),
            monospaceFont: true
        } as Partial<PropertyInfo>,
        propertyInfo
    );
}

export function makeAssignableExpressionProperty(
    propertyInfo: PropertyInfo,
    expressionType: ValueType
): PropertyInfo {
    return Object.assign(
        {
            flowProperty: "assignable",
            expressionType,
            onSelect: (
                object: IEezObject,
                propertyInfo: PropertyInfo,
                params: IOnSelectParams
            ) =>
                expressionBuilder(
                    object,
                    propertyInfo,
                    {
                        assignableExpression: true,
                        title: "Expression Builder"
                    },
                    params
                ),
            monospaceFont: true
        } as Partial<PropertyInfo>,
        propertyInfo
    );
}

export function makeTemplateLiteralProperty(
    propertyInfo: PropertyInfo
): PropertyInfo {
    return Object.assign(
        {
            flowProperty: "template-literal",
            expressionType: "string",
            monospaceFont: true
        } as Partial<PropertyInfo>,
        propertyInfo
    );
}

export function isFlowProperty(
    object: IEezObject | undefined,
    propertyInfo: PropertyInfo,
    flowPropertyTypes: FlowPropertyType[]
) {
    if (!propertyInfo.flowProperty) {
        return false;
    }

    let flowProperty;
    if (typeof propertyInfo.flowProperty == "string") {
        flowProperty = propertyInfo.flowProperty;
    } else {
        flowProperty = propertyInfo.flowProperty(object);
        if (!flowProperty) {
            return false;
        }
    }

    if (
        flowProperty == "input" &&
        propertyInfo.type == PropertyType.ObjectReference &&
        propertyInfo.referencedObjectCollectionPath == "actions"
    ) {
        return false;
    }

    return flowPropertyTypes.indexOf(flowProperty) != -1;
}

////////////////////////////////////////////////////////////////////////////////

export function getComponent(object: IEezObject) {
    return getAncestorOfType(object, Component.classInfo) as Component;
}

export function getWidget(object: IEezObject) {
    return getAncestorOfType(
        object,
        ProjectEditor.WidgetClass.classInfo
    ) as Widget;
}

// Return immediate parent, which can be of type Page or Widget
// (i.e. ContainerWidget, ListWidget, GridWidget, SelectWidget)
export function getWidgetParent(widget: Component | Page) {
    let parent = getParent(widget);
    if (isEezObjectArray(parent)) {
        parent = getParent(parent);
    }
    return parent as Component | Page;
}

// A row or column: a Container of an EEZ-GUI project with the layout
// horizontal or vertical, eez-framework lays out its children (gui/layout.h).
export function isRowOrColumn(object: IEezObject) {
    return (
        object instanceof ProjectEditor.ContainerWidgetClass &&
        (object.layout == "horizontal" || object.layout == "vertical") &&
        isEezGuiProject(object)
    );
}

// the row or column that lays out the widget, if any
export function getLayoutParent(widget: Component) {
    const parent = getWidgetParent(widget);
    return isRowOrColumn(parent)
        ? (parent as InstanceType<typeof ProjectEditor.ContainerWidgetClass>)
        : undefined;
}

// A position or size of a child of a row or column that the layout sets: the
// position always, the size on the main axis when it grows, on the cross axis
// when it is stretched, and when it fits its content.
export function isSetByLayout(
    component: IEezObject,
    propertyName: "left" | "top" | "width" | "height"
) {
    if (!(component instanceof ProjectEditor.WidgetClass)) {
        return false;
    }
    const widget = component as Widget;
    const parent = getLayoutParent(widget);
    if (!parent) {
        return false;
    }
    if (propertyName == "left" || propertyName == "top") {
        return true;
    }

    const mainAxis = (propertyName == "width") == (parent.layout == "horizontal");
    if (mainAxis) {
        if (widget.flexGrow) {
            return true;
        }
    } else {
        const align =
            widget.alignSelf && widget.alignSelf != "auto"
                ? widget.alignSelf
                : parent.alignItems ?? "start";
        if (align == "stretch") {
            return true;
        }
    }

    // (a List with "Single item" keeps its own size)
    const fitToContent =
        (widget as any).fitItems == "single"
            ? "none"
            : (widget as any).fitToContent;
    return propertyName == "width"
        ? fitToContent == "width" || fitToContent == "both"
        : fitToContent == "height" || fitToContent == "both";
}

// the values of LAYOUT_ALIGN_... in eez-framework gui/layout.h
const LAYOUT_ALIGN: { [id: string]: number } = {
    auto: 0,
    start: 1,
    center: 2,
    end: 3,
    stretch: 4,
    baseline: 5
};

export function getLayoutAlignValue(id: string | undefined) {
    return LAYOUT_ALIGN[id ?? "auto"] ?? 0;
}

// The parent of a widget when it is a Container with the Static layout drawn
// in another size than its size in the project (a row or column sizes it, or
// it is such a child itself): the framework resizes its children by their
// Resizing (flow/editor/static-layout.ts).
export function getStaticParentResize(
    widget: Widget
): ContainerResize | undefined {
    const parent = getWidgetParent(widget);
    if (
        !(parent instanceof ProjectEditor.ContainerWidgetClass) ||
        isRowOrColumn(parent)
    ) {
        return undefined;
    }

    const { width, height } = parent.rect;
    if (width == parent.width && height == parent.height) {
        return undefined;
    }

    // the framework divides by the size in the project
    if (!(parent.width > 0 && parent.height > 0 && width > 0 && height > 0)) {
        return undefined;
    }

    return {
        originalWidth: parent.width,
        originalHeight: parent.height,
        width,
        height
    };
}

// The rect of a widget in the project, in the timeline editor the one on the
// timeline: where it is drawn when its parent doesn't resize it.
function getWidgetRectInProject(widget: Widget): Rect {
    if (widget.timeline.length > 0) {
        const timelineEditorState = getTimelineEditorState(widget);
        if (timelineEditorState) {
            return widget.getTimelineRect(timelineEditorState.position);
        }
    }
    return widget.rectInProject;
}

// The rect in the project for the box the page editor gives a component (its
// rect, changed by value): another one only for a child of a Container drawn
// in another size.
export function getRectToSet(component: Component, value: Partial<Rect>) {
    const rect = component.rect;
    const box = {
        left: value.left ?? rect.left,
        top: value.top ?? rect.top,
        width: value.width ?? rect.width,
        height: value.height ?? rect.height
    };

    // the item widget of a List: at 0, 0, its size changes by as much as the
    // drawn one (the List can draw it in another size)
    if (isListItem(component)) {
        return {
            left: 0,
            top: 0,
            width: component.width + box.width - rect.width,
            height: component.height + box.height - rect.height
        };
    }

    if (component instanceof Widget) {
        const resize = getStaticParentResize(component);
        if (resize) {
            return getProjectRect(
                box,
                getWidgetRectInProject(component),
                resize,
                component.resizing
            );
        }
    }

    return box;
}

////////////////////////////////////////////////////////////////////////////////

// A child of a Select of an EEZ-GUI project is at 0, 0 and as big as the
// Select. Its position and size can't be changed: it gets them when it is
// added to the Select and when the Select changes its size (SelectWidget).
export function isSelectChild(object: IEezObject) {
    return (
        object instanceof ProjectEditor.WidgetClass &&
        getWidgetParent(object as Widget) instanceof
            ProjectEditor.SelectWidgetClass
    );
}

// set while fitSelectChildren changes the children
let fittingSelectChildren = false;

// Puts the children of a Select at 0, 0 and gives them the size of the Select
// (the new one when the Select changes it).
export function fitSelectChildren(
    children: Widget[],
    width: number,
    height: number
) {
    const saved = fittingSelectChildren;
    fittingSelectChildren = true;
    try {
        for (const child of children) {
            const values: Partial<Rect> = {};
            if (child.left != 0) {
                values.left = 0;
            }
            if (child.top != 0) {
                values.top = 0;
            }
            if (child.width != width) {
                values.width = width;
            }
            if (child.height != height) {
                values.height = height;
            }
            if (Object.keys(values).length > 0) {
                getProjectStore(child).updateObject(child, values);
            }
        }
    } finally {
        fittingSelectChildren = saved;
    }
}

// The insets of the content box of a List or Grid (eez-framework
// getScrollContentBox): the border and the padding of its style.
export function getScrollContentInsets(widget: Widget) {
    const border = widget.style.borderSizeRect;
    const padding = widget.style.paddingRect;
    return {
        left: border.left + padding.left,
        top: border.top + padding.top,
        right: border.right + padding.right,
        bottom: border.bottom + padding.bottom
    };
}

// the size of the content box of a List or Grid of the given size
export function getScrollContentSize(
    widget: Widget,
    width: number = widget.width,
    height: number = widget.height
) {
    const insets = getScrollContentInsets(widget);
    return {
        width: Math.max(width - insets.left - insets.right, 0),
        height: Math.max(height - insets.top - insets.bottom, 0)
    };
}

// The item widget of a List or Grid of an EEZ-GUI project is at 0, 0: the
// framework draws the items in the content box of the List (without the
// border and the padding). It keeps its own size (the framework scales it with
// the List or, with "Fit items" set to "All items", makes all the items fill
// the List along it), with "Single item" it is as big as the content box.
export function isListItem(object: IEezObject) {
    if (!(object instanceof ProjectEditor.WidgetClass)) {
        return false;
    }
    const list = getParent(object);
    return (
        (list instanceof ProjectEditor.ListWidgetClass ||
            list instanceof ProjectEditor.GridWidgetClass) &&
        list.itemWidget == object &&
        isEezGuiProject(object)
    );
}

// the sizes of the item widget a List sets (from values: the new properties
// of the List when it changes them)
function getListItemSetSizes(
    list: ListWidget,
    values: Partial<Pick<ListWidget, "fitItems">> = {}
): ("width" | "height")[] {
    return (values.fitItems ?? list.fitItems) == "single"
        ? ["width", "height"]
        : [];
}

// set while fitListItem changes the item widget
let fittingListItem = false;

// Puts the item widget of a List at 0, 0 and gives it the sizes the List sets,
// of its content box (from values: the new properties of the List when it
// changes them).
export function fitListItem(
    list: ListWidget,
    values: Partial<Pick<ListWidget, "width" | "height" | "fitItems">> = {}
) {
    const item = list.itemWidget;
    if (!item || !isEezGuiProject(list)) {
        return;
    }

    const newValues: Partial<Rect> = {};
    if (item.left != 0) {
        newValues.left = 0;
    }
    if (item.top != 0) {
        newValues.top = 0;
    }
    const content = getScrollContentSize(
        list,
        values.width ?? list.width,
        values.height ?? list.height
    );
    for (const size of getListItemSetSizes(list, values)) {
        if (item[size] != content[size]) {
            newValues[size] = content[size];
        }
    }
    if (Object.keys(newValues).length == 0) {
        return;
    }

    const saved = fittingListItem;
    fittingListItem = true;
    try {
        getProjectStore(item).updateObject(item, newValues);
    } finally {
        fittingListItem = saved;
    }
}

// The values of an update of a widget: a child of a Select keeps the position
// and the size it has from the Select, the item widget of a List the position
// and the sizes the List sets.
function keepParentGeometry(widget: Widget, values: Partial<Rect>) {
    if (!fittingListItem && isListItem(widget)) {
        const list = getParent(widget) as ListWidget;
        if (values.left !== undefined) {
            values.left = 0;
        }
        if (values.top !== undefined) {
            values.top = 0;
        }
        const content = getScrollContentSize(list);
        for (const size of getListItemSetSizes(list)) {
            if (values[size] !== undefined) {
                values[size] = content[size];
            }
        }
        return;
    }

    if (fittingSelectChildren || !isSelectChild(widget)) {
        return;
    }

    const select = getWidgetParent(widget) as Widget;
    if (values.left !== undefined) {
        values.left = 0;
    }
    if (values.top !== undefined) {
        values.top = 0;
    }
    if (values.width !== undefined) {
        values.width = select.width;
    }
    if (values.height !== undefined) {
        values.height = select.height;
    }
}

////////////////////////////////////////////////////////////////////////////////

export function componentInputOrOutputUnique(
    object: IEezObject,
    parent: IEezObject,
    collection: "inputs" | "outputs",
    propertyInfo?: PropertyInfo
) {
    const oldName = propertyInfo
        ? getProperty(object, propertyInfo.name)
        : undefined;
    const component = ProjectEditor.getComponent(parent);

    return (object: any, ruleName: string) => {
        if (!component) {
            return "Not component descendant";
        }

        const newName = object[ruleName];
        if (oldName != undefined && newName == oldName) {
            return null;
        }

        let isIdentifier = false;
        try {
            isIdentifier = parseIdentifier(newName);
        } catch (err) {}
        if (!isIdentifier) {
            return "Input name is not a valid identifier. Identifier starts with a letter or an underscore (_), followed by zero or more letters, digits, or underscores. Spaces are not allowed.";
        }

        if (
            ((component as any)[collection] as PropertyInfo[]).find(
                inputOrOutput => inputOrOutput.name == newName
            )
        ) {
            return "Input name is not unique";
        }

        return null;
    };
}

export function componentInputUnique(
    object: IEezObject,
    parent: IEezObject,
    propertyInfo?: PropertyInfo
) {
    return componentInputOrOutputUnique(object, parent, "inputs", propertyInfo);
}

export function componentOutputUnique(
    object: IEezObject,
    parent: IEezObject,
    propertyInfo?: PropertyInfo
) {
    return componentInputOrOutputUnique(
        object,
        parent,
        "outputs",
        propertyInfo
    );
}

////////////////////////////////////////////////////////////////////////////////

export interface ComponentInput {
    name: string;
    type: ValueType;
    isSequenceInput: boolean;
    isOptionalInput:
        | boolean
        | ((component: Component, componentInput: ComponentInput) => boolean);

    alwaysBuild?: boolean;

    displayName?:
        | ((component: Component, componentInput: ComponentInput) => string)
        | string;
}

export interface ComponentOutput {
    name: string;
    type: ValueType;
    isSequenceOutput: boolean;
    isOptionalOutput:
        | boolean
        | ((component: Component, componentOutput: ComponentOutput) => boolean);

    displayName?:
        | ((component: Component, componentOutput: ComponentOutput) => string)
        | string;
}

export class CustomInput extends EezObject implements ComponentInput {
    name: string;
    type: ValueType;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            type: observable
        });
    }

    get isSequenceInput() {
        return false;
    }
    get isOptionalInput() {
        return false;
    }

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                unique: componentInputUnique
            },
            variableTypeProperty
        ],

        defaultValue: {},

        beforeLoadHook: (object: CustomInput, objectJS: any) => {
            migrateType(objectJS);
        },

        newItem: async (parent: IEezObject) => {
            const project = ProjectEditor.getProject(parent);

            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Component Input",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                componentInputUnique(
                                    createObject<CustomInput>(
                                        project._store,
                                        {},
                                        CustomInput
                                    ),
                                    parent
                                )
                            ]
                        },
                        {
                            name: "type",
                            type: VariableTypeFieldComponent,
                            validators: [validators.required]
                        }
                    ]
                },
                values: {},
                dialogContext: ProjectEditor.getProject(parent),
                modal: true,
                backdrop: "static"
            });

            const customInputProperties: Partial<CustomInput> = {
                name: result.values.name,
                type: result.values.type
            };

            const customInput = createObject<CustomInput>(
                project._store,
                customInputProperties,
                CustomInput
            );

            return customInput;
        },

        updateObjectValueHook: (object: CustomInput, values: any) => {
            if (values.name != undefined && object.name != values.name) {
                const component = ProjectEditor.getComponent(object);
                if (component) {
                    ProjectEditor.getFlow(
                        component
                    ).rerouteConnectionLinesInput(
                        component,
                        object.name,
                        values.name
                    );
                }
            }
        },

        deleteObjectRefHook: (customInput: CustomInput) => {
            const component = ProjectEditor.getComponent(customInput);

            ProjectEditor.getFlow(component).deleteConnectionLinesToInput(
                component,
                customInput.name
            );
        }
    };

    get asPropertyType() {
        return PropertyType.String;
    }

    get asPropertyInfo(): PropertyInfo {
        return {
            name: this.name,
            type: this.asPropertyType,
            displayName: this.name
        };
    }
}

export class CustomOutput extends EezObject implements ComponentOutput {
    name: string;
    type: ValueType;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            type: observable
        });
    }

    get isSequenceOutput() {
        return false;
    }
    get isOptionalOutput() {
        return false;
    }

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                unique: componentOutputUnique
            },
            variableTypeProperty
        ],

        defaultValue: {},

        beforeLoadHook: (object: CustomOutput, objectJS: any) => {
            migrateType(objectJS);
        },

        newItem: async (parent: IEezObject) => {
            const project = ProjectEditor.getProject(parent);

            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Component Output",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                componentOutputUnique(
                                    createObject<CustomOutput>(
                                        project._store,
                                        {},
                                        CustomOutput
                                    ),
                                    parent
                                ),
                                validators.unique({}, parent)
                            ]
                        },
                        {
                            name: "type",
                            type: VariableTypeFieldComponent,
                            validators: [validators.required]
                        }
                    ]
                },
                values: {},
                dialogContext: ProjectEditor.getProject(parent),
                modal: true,
                backdrop: "static"
            });

            const customOutputProperties: Partial<CustomOutput> = {
                name: result.values.name,
                type: result.values.type
            };

            const customOutput = createObject<CustomOutput>(
                project._store,
                customOutputProperties,
                CustomOutput
            );

            return customOutput;
        },

        updateObjectValueHook: (object: CustomInput, values: any) => {
            if (values.name != undefined && object.name != values.name) {
                const component = ProjectEditor.getComponent(object);
                if (component) {
                    ProjectEditor.getFlow(
                        component
                    ).rerouteConnectionLinesOutput(
                        component,
                        object.name,
                        values.name
                    );
                }
            }
        },

        deleteObjectRefHook: (customOutput: CustomOutput) => {
            const component = ProjectEditor.getComponent(customOutput);

            ProjectEditor.getFlow(component).deleteConnectionLinesFromOutput(
                component,
                customOutput.name
            );
        }
    };

    get asPropertyType() {
        return PropertyType.String;
    }

    get asPropertyInfo(): PropertyInfo {
        return {
            name: this.name,
            type: this.asPropertyType,
            displayName: this.name
        };
    }
}

////////////////////////////////////////////////////////////////////////////////

function getBreakpointMenuItems(component: Component) {
    var additionalMenuItems: IMenuItem[] = [];

    if (getClassInfo(component).isFlowExecutableComponent === false) {
        return additionalMenuItems;
    }

    const projectStore = getProjectStore(component);

    const uiStateStore = projectStore.uiStateStore;

    if (projectStore.projectTypeTraits.hasFlowSupport) {
        if (uiStateStore?.isBreakpointAddedForComponent(component)) {
            additionalMenuItems.push({
                label: "Remove Breakpoint",
                click: () => uiStateStore.removeBreakpoint(component)
            });

            if (uiStateStore.isBreakpointEnabledForComponent(component)) {
                additionalMenuItems.push({
                    label: "Disable Breakpoint",
                    click: () => uiStateStore.disableBreakpoint(component)
                });
            } else {
                additionalMenuItems.push({
                    label: "Enable Breakpoint",
                    click: () => uiStateStore.enableBreakpoint(component)
                });
            }
        } else {
            additionalMenuItems.push({
                label: "Add Breakpoint",
                click: () => uiStateStore.addBreakpoint(component)
            });
        }
    }

    return additionalMenuItems;
}

// The groups of menu items with a separator between them, before the items of
// the menu.
function unshiftMenuItemGroups(menuItems: IMenuItem[], groups: IMenuItem[][]) {
    const items: IMenuItem[] = [];
    for (const group of groups) {
        if (group.length > 0) {
            if (items.length > 0) {
                items.push({ type: "separator" });
            }
            items.push(...group);
        }
    }

    if (items.length > 0 && menuItems.length > 0) {
        items.push({ type: "separator" });
    }

    menuItems.unshift(...items);
}

////////////////////////////////////////////////////////////////////////////////

interface ComponentAdapter {
    component: Component;
    rect: Rect;
    left: number;
    top: number;
    width: number;
    height: number;
}

const AlignAndDistributePropertyGridUI = observer(
    class AlignAndDistributePropertyGridUI extends React.Component<PropertyProps> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                components: computed,
                boundingRect: computed,
                componentsHorizontallySorted: computed,
                componentsVerticallySorted: computed
            });
        }

        get components(): ComponentAdapter[] {
            return (this.props.objects as Component[]).map(component => {
                const absolutePosition = component.absolutePositionPoint;

                return {
                    component,
                    rect: {
                        left: absolutePosition.x,
                        top: absolutePosition.y,
                        width: component.rect.width,
                        height: component.rect.height
                    },
                    left: absolutePosition.x,
                    top: absolutePosition.y,
                    width: component.rect.width,
                    height: component.rect.height
                };
            });
        }

        get boundingRect() {
            const rectBuilder = new BoundingRectBuilder();
            this.components.forEach(component =>
                rectBuilder.addRect(component.rect)
            );
            return rectBuilder.getRect();
        }

        get componentsHorizontallySorted() {
            return this.components.slice().sort((a, b) => a.left - b.left);
        }

        get componentsVerticallySorted() {
            return this.components.slice().sort((a, b) => a.top - b.top);
        }

        updateObject(
            componentAdapter: ComponentAdapter,
            props: {
                left?: number;
                top?: number;
            }
        ) {
            let parentPosition: Point;

            const parent = getWidgetParent(componentAdapter.component);
            if (parent instanceof Component) {
                parentPosition = parent.absolutePositionPoint;
            } else {
                parentPosition = { x: 0, y: 0 };
            }

            if (props.left != undefined) {
                props.left -= parentPosition.x;
            }

            if (props.top != undefined) {
                props.top -= parentPosition.y;
            }

            const classInfo = getClassInfo(componentAdapter.component);

            if (classInfo.setRect) {
                classInfo.setRect(componentAdapter.component, props);
            } else {
                this.context.updateObject(componentAdapter.component, {
                    left: props.left
                });
            }
        }

        onAlignHorizontalLeft = () => {
            const boundingRect = this.boundingRect;

            this.context.undoManager.setCombineCommands(true);

            this.components.forEach(component =>
                this.updateObject(component, {
                    left: boundingRect.left
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onAlignHorizontalCenter = () => {
            const boundingRect = this.boundingRect;

            const center = boundingRect.left + boundingRect.width / 2;

            this.context.undoManager.setCombineCommands(true);

            this.components.forEach(component =>
                this.updateObject(component, {
                    left: Math.round(center - component.width / 2)
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onAlignHorizontalRight = () => {
            const boundingRect = this.boundingRect;

            const right = boundingRect.left + boundingRect.width;

            this.context.undoManager.setCombineCommands(true);

            this.components.forEach(component =>
                this.updateObject(component, {
                    left: right - component.width
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onAlignVerticalTop = () => {
            const boundingRect = this.boundingRect;

            this.context.undoManager.setCombineCommands(true);

            this.components.forEach(component =>
                this.updateObject(component, {
                    top: boundingRect.top
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onAlignVerticalCenter = () => {
            const boundingRect = this.boundingRect;

            const center = boundingRect.top + boundingRect.height / 2;

            this.context.undoManager.setCombineCommands(true);

            this.components.forEach(component =>
                this.updateObject(component, {
                    top: Math.round(center - component.height / 2)
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onAlignVerticalBottom = () => {
            const boundingRect = this.boundingRect;

            const bottom = boundingRect.top + boundingRect.height;

            this.context.undoManager.setCombineCommands(true);

            this.components.forEach(component =>
                this.updateObject(component, {
                    top: bottom - component.height
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeHorizontalLeft = () => {
            const components = this.componentsHorizontallySorted;

            if (components.length < 3) {
                return;
            }

            const leftFirst = components[0].left;
            const leftLast = components[components.length - 1].left;

            const totalWidth = leftLast - leftFirst;

            const width = totalWidth / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            components.slice(1, components.length - 1).forEach((component, i) =>
                this.updateObject(component, {
                    left: Math.round(leftFirst + width * (i + 1))
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeHorizontalCenter = () => {
            const components = this.componentsHorizontallySorted;

            if (components.length < 3) {
                return;
            }

            const centerFirst = components[0].left + components[0].width / 2;
            const centerLast =
                components[components.length - 1].left +
                components[components.length - 1].width / 2;

            const totalWidth = centerLast - centerFirst;

            const width = totalWidth / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            components.slice(1, components.length - 1).forEach((component, i) =>
                this.updateObject(component, {
                    left: Math.round(
                        centerFirst + width * (i + 1) - component.width / 2
                    )
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeHorizontalRight = () => {
            const components = this.componentsHorizontallySorted;

            if (components.length < 3) {
                return;
            }

            const rightFirst = components[0].left + components[0].width;
            const rightLast =
                components[components.length - 1].left +
                components[components.length - 1].width;

            const totalWidth = rightLast - rightFirst;

            const width = totalWidth / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            components.slice(1, components.length - 1).forEach((component, i) =>
                this.updateObject(component, {
                    left: Math.round(
                        rightFirst + width * (i + 1) - component.width
                    )
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeHorizontalGaps = () => {
            const components = this.componentsHorizontallySorted;

            if (components.length < 3) {
                return;
            }

            let totalGap = 0;
            for (let i = 1; i < components.length; i++) {
                totalGap +=
                    components[i].left -
                    (components[i - 1].left + components[i - 1].width);
            }

            let gap = totalGap / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            let left = components[0].left + components[0].width;

            components
                .slice(1, components.length - 1)
                .forEach((component, i) => {
                    left += gap;
                    this.updateObject(component, {
                        left: Math.round(left)
                    });
                    left += component.width;
                });

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeVerticalTop = () => {
            const components = this.componentsVerticallySorted;

            if (components.length < 3) {
                return;
            }

            const topFirst = components[0].top;
            const topLast = components[components.length - 1].top;

            const totalHeight = topLast - topFirst;

            const height = totalHeight / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            components.slice(1, components.length - 1).forEach((component, i) =>
                this.updateObject(component, {
                    top: Math.round(topFirst + height * (i + 1))
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeVerticalCenter = () => {
            const components = this.componentsVerticallySorted;

            if (components.length < 3) {
                return;
            }

            const centerFirst = components[0].top + components[0].height / 2;
            const centerLast =
                components[components.length - 1].top +
                components[components.length - 1].height / 2;

            const totalHeight = centerLast - centerFirst;

            const height = totalHeight / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            components.slice(1, components.length - 1).forEach((component, i) =>
                this.updateObject(component, {
                    top: Math.round(
                        centerFirst + height * (i + 1) - component.height / 2
                    )
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeVerticalBottom = () => {
            const components = this.componentsVerticallySorted;

            if (components.length < 3) {
                return;
            }

            const bottomFirst = components[0].top + components[0].height;
            const bottomLast =
                components[components.length - 1].top +
                components[components.length - 1].height;

            const totalHeight = bottomLast - bottomFirst;

            const height = totalHeight / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            components.slice(1, components.length - 1).forEach((component, i) =>
                this.updateObject(component, {
                    top: Math.round(
                        bottomFirst + height * (i + 1) - component.height
                    )
                })
            );

            this.context.undoManager.setCombineCommands(false);
        };

        onDistributeVerticalGaps = () => {
            const components = this.componentsVerticallySorted;

            if (components.length < 3) {
                return;
            }

            let totalGap = 0;
            for (let i = 1; i < components.length; i++) {
                totalGap +=
                    components[i].top -
                    (components[i - 1].top + components[i - 1].height);
            }

            let gap = totalGap / (components.length - 1);

            this.context.undoManager.setCombineCommands(true);

            let top = components[0].top + components[0].height;

            components
                .slice(1, components.length - 1)
                .forEach((component, i) => {
                    top += gap;
                    this.updateObject(component, {
                        top: Math.round(top)
                    });
                    top += component.height;
                });

            this.context.undoManager.setCombineCommands(false);
        };

        render() {
            return (
                <div className="EezStudio_AlignAndDistributeIcons EezStudio_ActionGroups">
                    <div className="EezStudio_ActionGroup">
                        <div className="EezStudio_ActionGroup_Title">Align</div>
                        <div className="EezStudio_ActionGroup_Actions">
                            <div className="EezStudio_ActionGroup_Actions_Group">
                                <IconAction
                                    icon={ALIGN_HORIZONTAL_LEFT_ICON()}
                                    title="Align left edges"
                                    onClick={this.onAlignHorizontalLeft}
                                />
                                <IconAction
                                    icon={ALIGN_HORIZONTAL_CENTER_ICON()}
                                    title="Center on vertical axis"
                                    onClick={this.onAlignHorizontalCenter}
                                />
                                <IconAction
                                    icon={ALIGN_HORIZONTAL_RIGHT_ICON()}
                                    title="Align right edges"
                                    onClick={this.onAlignHorizontalRight}
                                />
                            </div>
                            <div className="EezStudio_ActionGroup_Actions_Group">
                                <IconAction
                                    icon={ALIGN_VERTICAL_TOP_ICON()}
                                    title="Align top edges"
                                    onClick={this.onAlignVerticalTop}
                                />
                                <IconAction
                                    icon={ALIGN_VERTICAL_CENTER_ICON()}
                                    title="Center on horizontal axis"
                                    onClick={this.onAlignVerticalCenter}
                                />
                                <IconAction
                                    icon={ALIGN_VERTICAL_BOTTOM_ICON()}
                                    title="Align bottom edges"
                                    onClick={this.onAlignVerticalBottom}
                                />
                            </div>
                        </div>
                    </div>
                    {this.components.length >= 3 && (
                        <div className="EezStudio_ActionGroup">
                            <div className="EezStudio_ActionGroup_Title">
                                Distribute
                            </div>
                            <div className="EezStudio_ActionGroup_Actions">
                                <div className="EezStudio_ActionGroup_Actions_Group">
                                    <IconAction
                                        icon={DISTRIBUTE_HORIZONTAL_LEFT_ICON()}
                                        title="Distribute left edges equidistantly"
                                        onClick={
                                            this.onDistributeHorizontalLeft
                                        }
                                    />
                                    <IconAction
                                        icon={DISTRIBUTE_HORIZONTAL_CENTER_ICON()}
                                        title="Distribute centers equidistantly horizontally"
                                        onClick={
                                            this.onDistributeHorizontalCenter
                                        }
                                    />
                                    <IconAction
                                        icon={DISTRIBUTE_HORIZONTAL_RIGHT_ICON()}
                                        title="Distribute right edges equidistantly"
                                        onClick={
                                            this.onDistributeHorizontalRight
                                        }
                                    />
                                    <IconAction
                                        icon={DISTRIBUTE_HORIZONTAL_GAPS_ICON()}
                                        title="Make horizontal gaps equal"
                                        onClick={
                                            this.onDistributeHorizontalGaps
                                        }
                                    />
                                </div>
                                <div className="EezStudio_ActionGroup_Actions_Group">
                                    <IconAction
                                        icon={DISTRIBUTE_VERTICAL_TOP_ICON()}
                                        title="Distribute top edges equidistantly"
                                        onClick={this.onDistributeVerticalTop}
                                    />
                                    <IconAction
                                        icon={DISTRIBUTE_VERTICAL_CENTER_ICON()}
                                        title="Distribute centers equidistantly vertically"
                                        onClick={
                                            this.onDistributeVerticalCenter
                                        }
                                    />
                                    <IconAction
                                        icon={DISTRIBUTE_VERTICAL_BOTTOM_ICON()}
                                        title="Distribute bottom edges equidistantly"
                                        onClick={
                                            this.onDistributeVerticalBottom
                                        }
                                    />
                                    <IconAction
                                        icon={DISTRIBUTE_VERTICAL_GAPS_ICON()}
                                        title="Make vertical gaps equal"
                                        onClick={this.onDistributeVerticalGaps}
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const CenterWidgetUI = observer(
    class CenterWidgetUI extends React.Component<PropertyProps> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        get widget() {
            return this.props.objects[0] as Widget;
        }

        get parent() {
            return getWidgetParent(this.widget);
        }

        onCenterHorizontally = () => {
            const parentRect = this.parent.rect;
            const rect = this.widget.rect;

            const left = Math.round((parentRect.width - rect.width) / 2);

            const classInfo = getClassInfo(this.widget);

            classInfo.setRect!(this.widget, {
                left
            });
        };

        onCenterVertically = () => {
            const parentRect = this.parent.rect;
            const rect = this.widget.rect;

            const top = Math.round((parentRect.height - rect.height) / 2);

            const classInfo = getClassInfo(this.widget);

            classInfo.setRect!(this.widget, {
                top
            });
        };

        render() {
            return (
                <div className="EezStudio_AlignAndDistributeIcons">
                    <IconAction
                        icon={ALIGN_HORIZONTAL_CENTER_ICON()}
                        title="Center horizontally relative to parent"
                        onClick={this.onCenterHorizontally}
                    />
                    <IconAction
                        icon={ALIGN_VERTICAL_CENTER_ICON()}
                        title="Center vertically relative to parent"
                        onClick={this.onCenterVertically}
                    />
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

function getComponentLabel(component: Component) {
    const classInfo = getClassInfo(component);
    if (classInfo.label && classInfo.label != getComponentLabel) {
        return classInfo.label(component);
    }

    let name = getComponentName(component.type);

    if (component instanceof Widget) {
        if (component.data) {
            return `${name}: ${component.data}`;
        }
    }

    return name;
}

////////////////////////////////////////////////////////////////////////////////

// The widget of a widget preset (see WidgetPreset): it is on no page, so it
// has no position.
function isPresetWidget(widget: Component) {
    return getParent(widget) instanceof ProjectEditor.WidgetPresetClass;
}

function isWidgetUnderDockingManager(widget: Component) {
    const parent = getWidgetParent(widget);
    return (
        parent instanceof ProjectEditor.ContainerDashboardWidgetClass &&
        parent.layout == "docking-manager"
    );
}

function isPositionHidden(component: Component, propertyName: "left" | "top") {
    return (
        isWidgetUnderDockingManager(component) ||
        isPresetWidget(component) ||
        isSetByLayout(component, propertyName) ||
        isSelectChild(component) ||
        isListItem(component)
    );
}

function isAbsolutePositionHidden(component: Component) {
    return isWidgetUnderDockingManager(component) || isPresetWidget(component);
}

// "layoutBox": where a widget is drawn when its parent lays it out or is drawn
// in another size than in the project
function isLayoutBoxHidden(component: Component) {
    return (
        !(component instanceof Widget) ||
        (!getLayoutParent(component) && !getStaticParentResize(component))
    );
}

function getLayoutBoxLabel(component: Component) {
    return component instanceof Widget && getLayoutParent(component)
        ? "Laid out at"
        : "Drawn at";
}

// The properties the "Widget is outside of its parent" warning is about (the
// warning itself is suppressed by allowOutside).
function getOutsideOfParentProperties(
    widget: Widget
): ("left" | "top" | "width" | "height")[] {
    // a row or column places and sizes its children
    if (
        widget instanceof ProjectEditor.LVGLWidgetClass ||
        getLayoutParent(widget)
    ) {
        return [];
    }

    const parent = getWidgetParent(widget);

    // a container that scrolls vertically has children below its bottom
    if (
        (parent instanceof ProjectEditor.ContainerDashboardWidgetClass &&
            parent.layout == "docking-manager") ||
        (parent instanceof ProjectEditor.ContainerWidgetClass &&
            parent.scroll == "vertical")
    ) {
        return [];
    }

    // The size the parent has in the project, not where the page editor
    // shows it (Component.rect): a parent in a row or column is laid out only
    // while its page is open in the editor, and the check must not depend on
    // that.
    const result: ("left" | "top" | "width" | "height")[] = [];
    if (widget.left < 0) {
        result.push("left");
    }
    if (widget.top < 0) {
        result.push("top");
    }
    if (widget.left + widget.width > parent.width) {
        result.push("width");
    }
    if (widget.top + widget.height > parent.height) {
        result.push("height");
    }
    return result;
}

// A position or size of a widget in an EEZ-GUI project that the user can't
// change: the compact geometry row shows it read only, with the value the
// widget is drawn with.
function getGeometryReadOnlyReason(
    widget: Widget,
    propertyName: "left" | "top" | "width" | "height"
) {
    if (isSetByLayout(widget, propertyName)) {
        return "Set by the layout of the parent";
    }
    if (isSelectChild(widget)) {
        return "Set by the parent Select";
    }
    if (
        isListItem(widget) &&
        (propertyName == "left" ||
            propertyName == "top" ||
            getListItemSetSizes(getParent(widget) as ListWidget).includes(
                propertyName
            ))
    ) {
        return "Set by the parent List or Grid";
    }
    return undefined;
}

// In EEZ-GUI projects the position, the size, the absolute position, the
// center buttons and the resizing of a widget are shown in one compact
// property grid row (WidgetGeometryProperties) instead of a row for each.
function hasCompactGeometry(component: Component) {
    return component instanceof Widget && isEezGuiProject(component);
}

const WidgetGeometryProperties = observer(
    class WidgetGeometryProperties extends React.Component<PropertyProps> {
        get widgets() {
            return this.props.objects as Widget[];
        }

        isHidden(isHiddenFor: (widget: Widget) => boolean) {
            return this.widgets.some(widget => isHiddenFor(widget));
        }

        renderField(
            label: string,
            title: string,
            propertyName: "left" | "top" | "width" | "height"
        ) {
            const propertyInfo = findPropertyByNameInClassInfo(
                Component.classInfo,
                propertyName
            )!;

            const readOnlyReasons = new Set(
                this.widgets.map(widget =>
                    getGeometryReadOnlyReason(widget, propertyName)
                )
            );
            const readOnlyReason = readOnlyReasons.has(undefined)
                ? undefined
                : readOnlyReasons.size == 1
                ? readOnlyReasons.values().next().value
                : "Set by the parent";

            let readOnlyValue = "";
            if (readOnlyReason) {
                // the value the widget is drawn with, not the one in the
                // project
                const values = new Set(
                    this.widgets.map(widget => widget.rect[propertyName])
                );
                if (values.size == 1) {
                    readOnlyValue = String(values.values().next().value);
                }
            }

            // e.g. "Widget is outside of its parent"
            const inError =
                this.widgets.length == 1 &&
                isPropertyInError(this.widgets[0], propertyInfo);

            return (
                <>
                    <div
                        className={classNames(
                            "EezStudio_WidgetGeometryProperty_Label",
                            {
                                secondColumn:
                                    propertyName == "top" ||
                                    propertyName == "height",
                                inError
                            }
                        )}
                        title={title}
                    >
                        {label}
                    </div>
                    <div
                        className={classNames(
                            "EezStudio_WidgetGeometryProperty_Value",
                            { inError }
                        )}
                    >
                        {readOnlyReason ? (
                            <input
                                type="text"
                                className="form-control"
                                value={readOnlyValue}
                                title={readOnlyReason}
                                readOnly
                            />
                        ) : (
                            <Property
                                propertyInfo={propertyInfo}
                                objects={this.props.objects}
                                readOnly={this.props.readOnly}
                                updateObject={this.props.updateObject}
                            />
                        )}
                    </div>
                </>
            );
        }

        render() {
            // the fields set by a layout or a Select are shown read only
            // (getGeometryReadOnlyReason), only these are hidden
            const positionHidden = this.isHidden(
                widget =>
                    isWidgetUnderDockingManager(widget) ||
                    isPresetWidget(widget)
            );
            const sizeHidden = this.isHidden(isWidgetUnderDockingManager);

            let absolutePosition: string | undefined;
            if (!this.isHidden(isAbsolutePositionHidden)) {
                const values = new Set(
                    this.widgets.map(widget => widget.absolutePosition)
                );
                if (values.size == 1) {
                    absolutePosition = values.values().next().value;
                }
            }

            let layoutBox: string | undefined;
            if (!this.isHidden(isLayoutBoxHidden)) {
                const values = new Set(
                    this.widgets.map(
                        widget =>
                            `${getLayoutBoxLabel(widget)}: ${widget.layoutBox}`
                    )
                );
                if (values.size == 1) {
                    layoutBox = values.values().next().value;
                }
            }

            const showCenterButtons =
                this.widgets.length == 1 &&
                !isWidgetUnderDockingManager(this.widgets[0]) &&
                !isPresetWidget(this.widgets[0]) &&
                !isSelectChild(this.widgets[0]) &&
                !isListItem(this.widgets[0]);

            const showResizing = !this.isHidden(isResizingHidden);

            return (
                <div className="EezStudio_WidgetGeometryProperty">
                    <div className="EezStudio_WidgetGeometryProperty_Fields">
                        {!positionHidden && (
                            <>
                                {this.renderField("X", "Left", "left")}
                                {this.renderField("Y", "Top", "top")}
                            </>
                        )}
                        {!sizeHidden && (
                            <>
                                {this.renderField("W", "Width", "width")}
                                {this.renderField("H", "Height", "height")}
                            </>
                        )}
                        {(absolutePosition != undefined ||
                            layoutBox != undefined ||
                            showCenterButtons) && (
                            <div className="EezStudio_WidgetGeometryProperty_Info">
                                {absolutePosition != undefined && (
                                    <span title="Absolute position (X, Y) on the page">
                                        Absolute: {absolutePosition}
                                    </span>
                                )}
                                {layoutBox != undefined && (
                                    <span title="Where the widget is drawn (X, Y, W x H) in its parent">
                                        {layoutBox}
                                    </span>
                                )}
                                {showCenterButtons && (
                                    <CenterWidgetUI {...this.props} />
                                )}
                            </div>
                        )}
                    </div>
                    {showResizing && (
                        <div className="EezStudio_WidgetGeometryProperty_Resizing">
                            <ResizingProperty
                                propertyInfo={resizingProperty}
                                objects={this.props.objects}
                                readOnly={this.props.readOnly}
                                updateObject={this.props.updateObject}
                            />
                        </div>
                    )}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export type AutoSize = "width" | "height" | "both" | "none";

export class Component extends EezObject {
    type: string;

    left: number;
    top: number;
    width: number;
    height: number;

    customInputs: CustomInput[];
    customOutputs: CustomOutput[];

    _geometry: ComponentGeometry;

    catchError: boolean;

    constructor() {
        super();

        makeObservable(this, {
            absolutePositionPoint: computed,
            absolutePosition: computed,
            inputs: computed,
            outputs: computed,
            buildInputs: keepAliveComputed(),
            buildOutputs: keepAliveComputed(),
            isMoveable: computed,
            rect: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            type: observable,
            left: observable,
            top: observable,
            width: observable,
            height: observable,
            customInputs: observable,
            customOutputs: observable,
            _geometry: observable,
            catchError: observable
        });
    }

    static classInfo: ClassInfo = {
        getClass: function (projectStore: ProjectStore, jsObject: any) {
            return getComponentClass(projectStore, jsObject);
        },

        label: getComponentLabel,

        listLabel: (component: Component) => {
            const label = getComponentLabel(component);
            const icon = getObjectIcon(component);

            let selectChildLabel: string | undefined;
            const parentArray = getParent(component);
            const selectWidget = parentArray && getParent(parentArray);
            if (
                selectWidget instanceof ProjectEditor.SelectWidgetClass ||
                selectWidget instanceof
                    ProjectEditor.SelectDashboardWidgetClass ||
                selectWidget instanceof ProjectEditor.SelectLiteWidgetClass
            ) {
                selectChildLabel = selectWidget.getChildLabel(
                    component as Widget
                );
            }

            const actionHandlersInfo = (component.getEventHandlers() ?? [])
                .filter(
                    eventHandler =>
                        eventHandler.handlerType == "action" &&
                        eventHandler.action
                )
                .map(
                    eventHandler =>
                        `${eventHandler.eventName}: ${eventHandler.action}`
                )
                .join(", ");

            return (
                <>
                    {icon && (
                        <Icon
                            icon={icon as any}
                            style={{
                                opacity: 0.66,
                                marginRight: 5,
                                width: 18,
                                height: 18
                            }}
                        />
                    )}
                    <span title={label}>
                        {selectChildLabel ? (
                            <span style={{ opacity: 0.66, marginRight: 5 }}>
                                {selectChildLabel} ➔
                            </span>
                        ) : (
                            ""
                        )}
                        {label}
                        {actionHandlersInfo && (
                            <span
                                title={actionHandlersInfo}
                                style={{ opacity: 0.66, marginLeft: 5 }}
                            >
                                 ➔ {actionHandlersInfo}
                            </span>
                        )}
                    </span>
                </>
            );
        },

        properties: [
            {
                name: "geometryProperties",
                type: PropertyType.Any,
                propertyGridGroup: geometryGroup,
                computed: true,
                propertyGridRowComponent: WidgetGeometryProperties,
                skipSearch: true,
                hideInPropertyGrid: (component: Component) =>
                    !hasCompactGeometry(component),
                hideInDocumentation: "all"
            },
            {
                name: "type",
                type: PropertyType.Enum,
                hideInPropertyGrid: true,
                hideInDocumentation: "all"
            },
            {
                name: "left",
                type: PropertyType.Number,
                propertyGridGroup: geometryGroup,
                disabled: isActionComponent,
                hideInPropertyGrid: (component: Component) =>
                    hasCompactGeometry(component) ||
                    isPositionHidden(component, "left"),
                hideInDocumentation: "action"
            },
            {
                name: "top",
                type: PropertyType.Number,
                propertyGridGroup: geometryGroup,
                disabled: isActionComponent,
                hideInPropertyGrid: (component: Component) =>
                    hasCompactGeometry(component) ||
                    isPositionHidden(component, "top"),
                hideInDocumentation: "action"
            },
            {
                name: "width",
                type: PropertyType.Number,
                propertyGridGroup: geometryGroup,
                disabled: (component: Component) =>
                    isActionComponent(component) ||
                    isSetByLayout(component, "width"),
                hideInPropertyGrid: (component: Component) =>
                    hasCompactGeometry(component) ||
                    isWidgetUnderDockingManager(component),
                hideInDocumentation: "action"
            },
            {
                name: "height",
                type: PropertyType.Number,
                propertyGridGroup: geometryGroup,
                disabled: (component: Component) =>
                    isActionComponent(component) ||
                    isSetByLayout(component, "height"),
                hideInPropertyGrid: (component: Component) =>
                    hasCompactGeometry(component) ||
                    isWidgetUnderDockingManager(component),
                hideInDocumentation: "action"
            },
            {
                name: "layoutBox",
                displayName: getLayoutBoxLabel,
                type: PropertyType.String,
                propertyGridGroup: geometryGroup,
                computed: true,
                skipSearch: true,
                hideInPropertyGrid: (component: Component) =>
                    hasCompactGeometry(component) ||
                    isLayoutBoxHidden(component),
                hideInDocumentation: "all"
            },
            {
                name: "absolutePosition",
                displayName: "Absolute pos.",
                type: PropertyType.String,
                propertyGridGroup: geometryGroup,
                computed: true,
                disabled: isActionComponent,
                hideInPropertyGrid: (component: Component) =>
                    hasCompactGeometry(component) ||
                    isAbsolutePositionHidden(component),
                hideInDocumentation: "action"
            },
            {
                name: "alignAndDistribute",
                type: PropertyType.Any,
                propertyGridGroup: geometryGroup,
                computed: true,
                propertyGridRowComponent: AlignAndDistributePropertyGridUI,
                skipSearch: true,
                hideInPropertyGrid: (widget: Widget) => {
                    if (isWidgetUnderDockingManager(widget)) {
                        return true;
                    }
                    const projectStore = ProjectEditor.getProjectStore(widget);
                    const propertyGridObjects =
                        projectStore.navigationStore.propertyGridObjects;

                    if (propertyGridObjects.length < 2) {
                        return true;
                    }

                    if (
                        propertyGridObjects.find(
                            object => !(object instanceof Component)
                        )
                    ) {
                        return true;
                    }

                    return false;
                }
            },
            {
                name: "centerWidgetUI",
                displayName: "Center widget",
                type: PropertyType.Any,
                propertyGridGroup: geometryGroup,
                computed: true,
                propertyGridRowComponent: CenterWidgetUI,
                skipSearch: true,
                hideInPropertyGrid: (widget: Widget) => {
                    if (
                        hasCompactGeometry(widget) ||
                        isWidgetUnderDockingManager(widget)
                    ) {
                        return true;
                    }
                    const projectStore = ProjectEditor.getProjectStore(widget);
                    if (!projectStore) {
                        return false;
                    }
                    const propertyGridObjects =
                        projectStore.navigationStore.propertyGridObjects;
                    return !(
                        propertyGridObjects.length == 1 &&
                        propertyGridObjects[0] instanceof Widget
                    );
                },
                hideInDocumentation: "action"
            },
            {
                name: "customInputs",
                displayName: "Inputs",
                type: PropertyType.Array,
                typeClass: CustomInput,
                propertyGridGroup: flowGroup,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: [],
                disabled: (component: Component) =>
                    component.customInputs.length == 0 &&
                    (isNotProjectWithFlowSupport(component) ||
                        isEezFlowLiteProject(component))
            },
            {
                name: "customOutputs",
                displayName: "Outputs",
                type: PropertyType.Array,
                typeClass: CustomOutput,
                propertyGridGroup: flowGroup,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: [],
                disabled: (component: Component) =>
                    component.customOutputs.length == 0 &&
                    (isNotProjectWithFlowSupport(component) ||
                        isEezFlowLiteProject(component))
            },
            {
                name: "catchError",
                type: PropertyType.Boolean,
                propertyGridGroup: flowGroup,
                disabled: (component: Component) =>
                    !component.catchError &&
                    (isNotProjectWithFlowSupport(component) ||
                        isEezFlowLiteProject(component)),
                checkboxStyleSwitch: true
            }
        ],

        beforeLoadHook: (object: IEezObject, jsObject: any) => {
            if (jsObject["x"] !== undefined) {
                jsObject["left"] = jsObject["x"];
                delete jsObject["x"];
            }

            if (jsObject["y"] !== undefined) {
                jsObject["top"] = jsObject["y"];
                delete jsObject["y"];
            }

            if (typeof jsObject.left === "string") {
                jsObject.left = parseInt(jsObject.left);
            }

            if (typeof jsObject.top === "string") {
                jsObject.top = parseInt(jsObject.top);
            }

            if (typeof jsObject.width === "string") {
                jsObject.width = parseInt(jsObject.width);
            }

            if (typeof jsObject.height === "string") {
                jsObject.height = parseInt(jsObject.height);
            }

            if (jsObject.asInputProperties) {
                if (!jsObject.customInputs) {
                    jsObject.customInputs = [];
                }

                const classInfo = getClassInfo(object);

                for (const inputProperty of jsObject.asInputProperties) {
                    jsObject[inputProperty] = inputProperty;

                    const propertyInfo = classInfo.properties.find(
                        propertyInfo => propertyInfo.name == inputProperty
                    );

                    jsObject.customInputs.push({
                        name: inputProperty,
                        type: propertyInfo?.expressionType ?? "string"
                    });
                }
                delete jsObject.asInputProperties;
            }
        },

        extendContextMenu: (
            thisObject: Component,
            context: IContextMenuContext,
            objects: IEezObject[],
            menuItems: IMenuItem[]
        ): void => {
            unshiftMenuItemGroups(menuItems, [
                getBreakpointMenuItems(thisObject)
            ]);
        },

        isPropertyMenuSupported: true,

        getRect: (object: Component) => {
            return object.rect;
        },
        setRect: (object: Component, value: Partial<Rect>) => {
            const projectStore = getProjectStore(object);

            const props: Partial<Rect> = {};

            const rect = getRectToSet(object, value);

            const { left, top } = object.fromRelativePosition(
                rect.left,
                rect.top
            );

            if (left !== object.left) {
                props.left = left;
            }

            if (top !== object.top) {
                props.top = top;
            }

            const width = rect.width;
            const height = rect.height;

            if (!(object.autoSize == "width" || object.autoSize == "both")) {
                if (width !== object.width) {
                    props.width = width;
                }
            }

            if (!(object.autoSize == "height" || object.autoSize == "both")) {
                if (height !== object.height) {
                    props.height = height;
                }
            }

            projectStore.updateObject(object, props);
        },
        isMoveable: (object: Component) => {
            return object.isMoveable;
        },
        isSelectable: (object: Component) => {
            return true;
        },

        check: (component: Component, messages: IMessage[]) => {
            const connectionLines =
                ProjectEditor.getFlow(component).connectionLines;

            // check connections to inputs
            component.inputs.forEach(componentInput => {
                if (componentInput instanceof CustomInput) {
                    // if (
                    //     componentInput.type === "any" ||
                    //     componentInput.type === "array:any"
                    // ) {
                    //     messages.push(
                    //         new Message(
                    //             MessageType.WARNING,
                    //             `Any type used`,
                    //             getChildOfObject(componentInput, "type")
                    //         )
                    //     );
                    // }

                    const project = ProjectEditor.getProject(component);
                    if (!isValidType(project, componentInput.type)) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                `Invalid type`,
                                getChildOfObject(componentInput, "type")
                            )
                        );
                    }
                }

                if (
                    !ProjectEditor.getFlow(component).connectionLines.find(
                        connectionLine =>
                            connectionLine.targetComponent === component &&
                            connectionLine.input === componentInput.name
                    ) &&
                    !isComponentInputOptional(component, componentInput)
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `No connection to input "${
                                componentInput.displayName ||
                                componentInput.name
                            }"`,
                            component,
                            undefined,
                            true
                        )
                    );
                }

                // if (
                //     !componentInput.isSequenceInput &&
                //     connectionLines.filter(
                //         connectionLine =>
                //             connectionLine.targetComponent === component &&
                //             connectionLine.input === componentInput.name
                //     ).length > 1
                // ) {
                //     messages.push(
                //         new Message(
                //             MessageType.WARNING,
                //             `Multiple connections lines to data input "${
                //                 componentInput.displayName ||
                //                 componentInput.name
                //             }"`,
                //             component
                //         )
                //     );
                // }
            });

            // check connection from outputs
            component.outputs.forEach(componentOutput => {
                if (componentOutput instanceof CustomOutput) {
                    // if (
                    //     componentOutput.type === "any" ||
                    //     componentOutput.type === "array:any"
                    // ) {
                    //     messages.push(
                    //         new Message(
                    //             MessageType.WARNING,
                    //             `Any type used`,
                    //             getChildOfObject(componentOutput, "type")
                    //         )
                    //     );
                    // }

                    const project = ProjectEditor.getProject(componentOutput);
                    if (!isValidType(project, componentOutput.type)) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                `Invalid type`,
                                getChildOfObject(componentOutput, "type")
                            )
                        );
                    }
                }

                if (
                    !connectionLines.find(
                        connectionLine =>
                            connectionLine.sourceComponent === component &&
                            connectionLine.output === componentOutput.name
                    ) &&
                    !isComponentOutputOptional(component, componentOutput)
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Output "${
                                componentOutput.displayName
                                    ? typeof componentOutput.displayName ==
                                      "string"
                                        ? componentOutput.displayName
                                        : componentOutput.displayName(
                                              component,
                                              componentOutput
                                          )
                                    : componentOutput.name
                            }" is not connected`,
                            component,
                            undefined,
                            true
                        )
                    );
                }

                // if (
                //     componentOutput.isSequenceOutput &&
                //     connectionLines.filter(
                //         connectionLine =>
                //             connectionLine.sourceComponent === component &&
                //             connectionLine.output === componentOutput.name
                //     ).length > 1
                // ) {
                //     messages.push(
                //         new Message(
                //             MessageType.WARNING,
                //             `Multiple connections lines from sequence output "${
                //                 componentOutput.displayName
                //                     ? typeof componentOutput.displayName ==
                //                       "string"
                //                         ? componentOutput.displayName
                //                         : componentOutput.displayName(
                //                               component,
                //                               componentOutput
                //                           )
                //                     : componentOutput.name
                //             }"`,
                //             component
                //         )
                //     );
                // }
            });

            const projectStore = getProjectStore(component);

            // check properties
            for (const propertyInfo of getClassInfo(component).properties) {
                if (
                    propertyInfo.type == PropertyType.Array &&
                    propertyInfo.hasExpressionProperties
                ) {
                    if (isPropertyHidden(component, propertyInfo)) {
                        continue;
                    }

                    const value = getProperty(component, propertyInfo.name);

                    for (const object of value) {
                        for (const propertyInfo2 of propertyInfo.typeClass!
                            .classInfo.properties) {
                            checkProperty(
                                projectStore,
                                component,
                                messages,
                                object,
                                propertyInfo2
                            );
                        }
                    }
                } else {
                    checkProperty(
                        projectStore,
                        component,
                        messages,
                        component,
                        propertyInfo
                    );
                }
            }
        },

        updateObjectValueHook: (object: Component, values: any) => {
            if (values.catchError !== undefined) {
                if (!values.catchError && object.catchError) {
                    const flow = ProjectEditor.getFlow(object);
                    flow.deleteConnectionLinesFromOutput(object, "@error");
                }
            }
        },

        isFlowExecutableComponent: true,

        deleteObjectRefHook: (
            component: Component,
            options?: { dropPlace?: IEezObject | PropertyInfo }
        ) => {
            const flow = ProjectEditor.getFlow(component);

            let keepConnectionLines =
                options &&
                options.dropPlace &&
                flow == ProjectEditor.getFlow(options.dropPlace as any);

            if (!keepConnectionLines) {
                flow.deleteConnectionLines(component);
            }

            // Remove component from any groups it belongs to
            flow.removeComponentFromGroups(component);
        },

        objectsToClipboardData: (components: Component[]) => {
            const flow = ProjectEditor.getFlow(components[0]);
            if (flow) {
                return flow.objectsToClipboardData(components);
            }
            return undefined;
        }
    };

    get relativePosition() {
        return { left: this.left, top: this.top };
    }

    get componentWidth() {
        return this.width ?? 0;
    }

    get componentHeight() {
        return this.height ?? 0;
    }

    fromRelativePosition(left: number, top: number) {
        return { left, top };
    }

    get autoSize(): AutoSize {
        if (ProjectEditor.getProject(this).projectTypeTraits.isDashboard) {
            const parent = getWidgetParent(this);
            if (
                parent instanceof ProjectEditor.ContainerDashboardWidgetClass &&
                parent.layout == "docking-manager"
            ) {
                return "both";
            }
        }

        return "none";
    }

    get geometry() {
        if (this._geometry) {
            return this._geometry;
        }

        return calcComponentGeometry(this, undefined, undefined);
    }

    set geometry(value: ComponentGeometry) {
        this._geometry = value;
        this.width = this._geometry.width;
        this.height = this._geometry.height;
    }

    get rect(): Rect {
        if (this instanceof Widget) {
            // a child of a row or column: where the framework laid it out
            const layoutBox = this.layoutRect;
            if (layoutBox) {
                return layoutBox;
            }

            // a child of a Select: where the Select is drawn and as big (a
            // Select in a row or column can be drawn bigger or smaller than
            // its size in the project, its children with it)
            if (isSelectChild(this)) {
                const selectRect = getWidgetParent(this).rect;
                return {
                    left: 0,
                    top: 0,
                    width: selectRect.width,
                    height: selectRect.height
                };
            }

            // the item widget of a List or Grid: the first item, where the
            // framework drew it in the page editor (before that at the start
            // of the content box, with "Single item" as big as it)
            if (isListItem(this)) {
                const list = getParent(this) as ListWidget;
                const box = getEditorWidgetBox(this);
                const listBox = getEditorWidgetBox(list);
                if (box && listBox) {
                    return {
                        left: box.left - listBox.left,
                        top: box.top - listBox.top,
                        width: box.width,
                        height: box.height
                    };
                }
                const listRect = list.rect;
                const insets = getScrollContentInsets(list);
                const content = getScrollContentSize(
                    list,
                    listRect.width,
                    listRect.height
                );
                return {
                    left: insets.left,
                    top: insets.top,
                    width:
                        list.fitItems == "single" ? content.width : this.width,
                    height:
                        list.fitItems == "single"
                            ? content.height
                            : this.height
                };
            }

            if (isWidgetUnderDockingManager(this)) {
                const parent = getWidgetParent(this);
                return {
                    left: 0,
                    top: 0,
                    width: parent.width,
                    height: parent.height
                };
            }

            const rect = getWidgetRectInProject(this);

            // a child of a Container drawn in another size: where the
            // framework draws it
            const resize = getStaticParentResize(this);
            return resize ? getDrawnRect(rect, resize, this.resizing) : rect;
        }

        return this.rectInProject;
    }

    // the position and the size in the project (rect: where it is drawn)
    get rectInProject(): Rect {
        return {
            left: this.relativePosition.left,
            top: this.relativePosition.top,
            width: this.componentWidth,
            height: this.componentHeight
        };
    }

    get absolutePositionPoint() {
        let x = this.rect.left;
        let y = this.rect.top;

        for (
            let parent = getWidgetParent(this);
            parent &&
            (parent instanceof ProjectEditor.PageClass ||
                parent instanceof ProjectEditor.WidgetClass);
            parent = getWidgetParent(parent)
        ) {
            x += parent.rect.left;
            y += parent.rect.top;
        }

        return { x, y };
    }

    get absolutePosition() {
        const point = this.absolutePositionPoint;

        return `${point.x}, ${point.y}`;
    }

    isInputProperty(property: PropertyInfo | string) {
        const propertyName =
            typeof property == "string" ? property : property.name;
        return !!this.customInputs.find(
            customInput => customInput.name == propertyName
        );
    }

    get inputs(): ComponentInput[] {
        return this.getInputs();
    }

    getInputs(): ComponentInput[] {
        return this.customInputs ?? [];
    }

    get outputs(): ComponentOutput[] {
        return this.getOutputs();
    }

    getOutputs(): ComponentOutput[] {
        const outputs: ComponentOutput[] = [...(this.customOutputs ?? [])];

        if (this.catchError) {
            outputs.push({
                name: "@error",
                displayName: "@Error",
                type: "string",
                isOptionalOutput: false,
                isSequenceOutput: false
            });
        }

        return outputs;
    }

    getEventHandlers(): EventHandler[] | undefined {
        return undefined;
    }

    get buildInputs() {
        const flow = ProjectEditor.getFlow(this);
        return this.inputs.filter(
            input =>
                input.name != "@seqin" ||
                input.alwaysBuild === true ||
                flow.connectionLines.find(
                    connectionLine =>
                        connectionLine.targetComponent == this &&
                        connectionLine.input == "@seqin"
                )
        );
    }

    get buildOutputs() {
        const outputs: {
            name: string;
            type: "output" | "property";
            valueType: ValueType;
        }[] = [];

        const eventHandlers = this.getEventHandlers();
        if (eventHandlers) {
            for (const eventHandler of eventHandlers) {
                outputs.push({
                    name: eventHandler.eventName,
                    type:
                        eventHandler.handlerType == "flow"
                            ? "output"
                            : "property",
                    valueType: eventHandler.eventParamExpressionType
                });
            }
        }

        for (const componentOutput of this.outputs) {
            if (!outputs.find(output => output.name == componentOutput.name)) {
                outputs.push({
                    name: componentOutput.name,
                    type: "output",
                    valueType: componentOutput.type
                });
            }
        }

        return outputs;
    }

    get isMoveable() {
        return true;
    }

    draw?: (ctx: CanvasRenderingContext2D) => void;

    render(
        flowContext: IFlowContext,
        width: number,
        height: number
    ): React.ReactNode {
        return null;
    }

    getClassName(flowContext: IFlowContext) {
        return "";
    }

    styleHook(style: React.CSSProperties, flowContext: IFlowContext) {
        // if (!flowContext.projectStore.projectTypeTraits.isDashboard) {
        //     const backgroundColor = this.style.backgroundColorProperty;
        //     style.backgroundColor = to16bitsColor(backgroundColor);
        // }
    }

    buildFlowComponentSpecific(assets: Assets, dataBuffer: DataBuffer) {}
}

////////////////////////////////////////////////////////////////////////////////

function getWidgetEvents(object: IEezObject) {
    const widgetEvents = getClassInfo(
        ProjectEditor.getWidget(object)
    ).widgetEvents;

    if (!widgetEvents) {
        return {};
    }

    if (typeof widgetEvents == "function") {
        return widgetEvents(object);
    }

    return widgetEvents;
}

function getEventEnumItems(
    eventHandlers: EventHandler[],
    eventHandler: EventHandler
) {
    const existingEventNames: string[] = eventHandlers
        .filter(eh => eh.handlerType == eventHandler?.handlerType)
        .filter(eh => eh != eventHandler)
        .map(eventHandler => eventHandler.eventName);

    const widgetEvents = getWidgetEvents(eventHandlers);

    return Object.keys(widgetEvents)
        .filter(eventName => existingEventNames.indexOf(eventName) == -1)
        .map(eventName => ({
            id: eventName,
            label: eventName
        }));
}

export class EventHandler extends EezObject {
    eventName: string;
    handlerType: "flow" | "action";
    action: string;
    userData: number;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            eventName: observable,
            handlerType: observable,
            action: observable,
            userData: observable
        });
    }

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "eventName",
                displayName: "Event",
                type: PropertyType.Enum,
                enumItems: (eventHandler: EventHandler) => {
                    const eventHandlers = getParent(
                        eventHandler
                    ) as EventHandler[];
                    return getEventEnumItems(eventHandlers, eventHandler);
                },
                enumDisallowUndefined: true
            },
            {
                name: "handlerType",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "flow", label: "Flow" },
                    { id: "action", label: "Action" }
                ],
                enumDisallowUndefined: true,
                disabled: eventHandler =>
                    !ProjectEditor.getProject(eventHandler).projectTypeTraits
                        .hasFlowSupport
            },
            {
                name: "action",
                type: PropertyType.ObjectReference,
                referencedObjectCollectionPath: "actions",
                disabled: (eventHandler: EventHandler) => {
                    return eventHandler.handlerType != "action";
                }
            },
            {
                name: "userData",
                type: PropertyType.Number,
                disabled: isNotLVGLProject
            }
        ],

        listLabel: (eventHandler: EventHandler, collapsed) =>
            !collapsed
                ? ""
                : `${eventHandler.eventName} ${eventHandler.handlerType}${
                      eventHandler.handlerType == "action"
                          ? `: ${eventHandler.action}`
                          : ""
                  }`,

        updateObjectValueHook: (
            eventHandler: EventHandler,
            values: Partial<EventHandler>
        ) => {
            if (
                values.handlerType == "action" &&
                eventHandler.handlerType == "flow"
            ) {
                const widget = ProjectEditor.getWidget(eventHandler)!;

                ProjectEditor.getFlow(widget).deleteConnectionLinesFromOutput(
                    widget,
                    eventHandler.eventName
                );
            } else if (
                values.eventName != undefined &&
                eventHandler.eventName != values.eventName
            ) {
                const widget = ProjectEditor.getWidget(eventHandler);
                if (widget) {
                    ProjectEditor.getFlow(widget).rerouteConnectionLinesOutput(
                        widget,
                        eventHandler.eventName,
                        values.eventName
                    );
                }
            }
        },

        deleteObjectRefHook: (eventHandler: EventHandler) => {
            if (eventHandler.handlerType == "flow") {
                const widget = ProjectEditor.getWidget(eventHandler)!;

                ProjectEditor.getFlow(widget).deleteConnectionLinesFromOutput(
                    widget,
                    eventHandler.eventName
                );
            }
        },

        defaultValue: {
            handlerType: "flow"
        },

        beforeLoadHook: (object: IEezObject, jsObject: any) => {
            if (jsObject.trigger) {
                jsObject.eventName = jsObject.trigger;
                delete jsObject.trigger;
            }

            if (jsObject.userData == undefined) {
                jsObject.userData = 0;
            }
        },

        newItem: async (eventHandlers: EventHandler[]) => {
            const project = ProjectEditor.getProject(eventHandlers);

            if (
                getEventEnumItems(eventHandlers, {
                    handlerType: "action"
                } as any).length +
                    getEventEnumItems(eventHandlers, {
                        handlerType: "flow"
                    } as any).length ==
                0
            ) {
                notification.info("All event handlers are already defined");
                return;
            }

            function getActions() {
                return project.actions.map(action => ({
                    id: action.name,
                    label: action.name
                }));
            }
            const actionEnumItems = observable.box<EnumItems>([]);
            actionEnumItems.set(getActions());

            let onChangeCallback: (fieldProperties: any, value: any) => void;

            const actionProperty: IFieldProperties = {
                name: "action",
                type: "enum",
                enumItems: actionEnumItems,
                inputGroupButton: (
                    <button
                        className="btn btn-primary"
                        onClick={async event => {
                            event.preventDefault();

                            try {
                                const action = (await ProjectEditor.ActionClass
                                    .classInfo.newItem!(
                                    project.actions
                                )) as Action;

                                if (action) {
                                    project._store.addObject(
                                        project.actions,
                                        action
                                    );

                                    runInAction(() => {
                                        onChangeCallback(
                                            actionProperty,
                                            action.name
                                        );

                                        actionEnumItems.set(getActions());
                                    });
                                }
                            } catch (err) {}
                        }}
                    >
                        New Action
                    </button>
                ),
                visible: (values: any) => {
                    return values.handlerType == "action";
                }
            };

            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Event Handler",
                    fields: [
                        {
                            name: "eventName",
                            displayName: "Event",
                            type: "enum",
                            enumItems: (values: any) =>
                                getEventEnumItems(eventHandlers, values)
                        },
                        {
                            name: "handlerType",
                            type: "enum",
                            enumItems: [
                                { id: "flow", label: "Flow" },
                                { id: "action", label: "Action" }
                            ],
                            visible: () =>
                                project.projectTypeTraits.hasFlowSupport
                        },
                        actionProperty,
                        {
                            name: "userData",
                            type: "number",
                            visible: (values: any) => {
                                return project.projectTypeTraits.isLVGL;
                            }
                        }
                    ]
                },
                values: {
                    handlerType: project.projectTypeTraits.hasFlowSupport
                        ? "flow"
                        : "action",
                    userData: 0
                },
                dialogContext: project,
                setOnChangeCallback: callback => {
                    onChangeCallback = callback;
                },
                modal: true,
                backdrop: "static"
            });

            const properties: Partial<EventHandler> = {
                eventName: result.values.eventName,
                handlerType: result.values.handlerType,
                action: result.values.action
            };

            if (project.projectTypeTraits.isLVGL) {
                properties.userData = result.values.userData;
            }

            const eventHandler = createObject<EventHandler>(
                project._store,
                properties,
                EventHandler
            );

            return eventHandler;
        },

        check: (eventHandler: EventHandler, messages: IMessage[]) => {
            if (eventHandler.handlerType == "action") {
                if (!eventHandler.action) {
                    messages.push(
                        propertyNotSetMessage(eventHandler, "action")
                    );
                }
                ProjectEditor.documentSearch.checkObjectReference(
                    eventHandler,
                    "action",
                    messages
                );
            }
        }
    };

    get eventCode() {
        return getWidgetEvents(this)[this.eventName].code;
    }

    get eventParamExpressionType() {
        const widget = ProjectEditor.getWidget(this);
        if (widget) {
            const classInfo = getClassInfo(widget);
            if (classInfo.overrideEventParamExpressionType) {
                const valueType = classInfo.overrideEventParamExpressionType(
                    widget,
                    this.eventName
                );
                if (valueType != undefined) {
                    return valueType;
                }
            }
        }

        return getWidgetEvents(this)[this.eventName].paramExpressionType;
    }
}

const eventsGroup: IPropertyGridGroupDefinition = {
    id: "widget-event-handlers",
    title: "Events",
    position: 4
};

export const eventHandlersProperty: PropertyInfo = {
    name: "eventHandlers",
    type: PropertyType.Array,
    typeClass: EventHandler,
    propertyGridGroup: eventsGroup,
    partOfNavigation: false,
    enumerable: false,
    defaultValue: []
};

////////////////////////////////////////////////////////////////////////////////

export class Widget extends Component {
    data?: string;
    visible?: string;

    // The variant of the styles of the widget (see StyleVariant): undefined
    // to take the variant of the container, WIDGET_VARIANT_NONE for no
    // variant, or the name of the variant the widget always has. The rules
    // give the variant by data: the variant of the first rule whose condition
    // is true, and the one above when no rule applies.
    variant?: string;
    variantRules?: VariantRule[];

    // the name of the widget preset the widget was made from (see
    // WidgetPreset): only a name, shown in the widget tree
    preset?: string;
    resizing: IResizing;
    style: Style;

    allowOutside: boolean;

    locked: boolean;
    hiddenInEditor: boolean;

    eventHandlers: EventHandler[];

    timeline: TimelineKeyframe[];

    tabTitle: string;

    outputWidgetHandle: boolean;

    // a child of a row or column
    flexGrow?: boolean;
    alignSelf?: "auto" | "start" | "center" | "end" | "stretch" | "baseline";

    static classInfo = makeDerivedClassInfo(Component.classInfo, {
        properties: [
            resizingProperty,
            {
                name: "flexGrow",
                displayName: "Grow",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                propertyGridGroup: geometryGroup,
                // rows and columns are only in the EEZ-GUI projects
                disabled: (widget: Widget) => !isEezGuiProject(widget),
                hideInPropertyGrid: (widget: Widget) =>
                    !getLayoutParent(widget)
            },
            {
                name: "alignSelf",
                displayName: "Align self",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "auto", label: "Auto" },
                    { id: "start", label: "Start" },
                    { id: "center", label: "Center" },
                    { id: "end", label: "End" },
                    { id: "stretch", label: "Stretch" },
                    { id: "baseline", label: "Baseline" }
                ],
                propertyGridGroup: geometryGroup,
                disabled: (widget: Widget) => !isEezGuiProject(widget),
                hideInPropertyGrid: (widget: Widget) =>
                    !getLayoutParent(widget)
            },
            makeDataPropertyInfo("data", {
                disabled: isLVGLProject,
                hideInDocumentation: "all"
            }),
            makeDataPropertyInfo(
                "visible",
                {
                    disabled: isLVGLProject
                },
                "boolean"
            ),
            {
                name: "preset",
                type: PropertyType.String,
                propertyGridGroup: generalGroup,
                readOnlyInPropertyGrid: true,
                hideInPropertyGrid: (widget: Widget) => !widget.preset,
                disabled: (widget: Widget) => !isEezGuiProject(widget)
            },
            {
                name: "variant",
                displayName: "Variant",
                type: PropertyType.Enum,
                enumItems: (widget: IEezObject) => [
                    ...getStyleVariants(widget).map(styleVariant => ({
                        id: styleVariant.name,
                        label: styleVariant.name
                    })),
                    { id: WIDGET_VARIANT_NONE, label: "None" }
                ],
                propertyGridGroup: styleGroup,
                disabled: (widget: Widget) =>
                    !isEezGuiProject(widget) ||
                    // a Spacer has no style
                    widget instanceof ProjectEditor.SpacerWidgetClass
            },
            {
                name: "variantRules",
                displayName: "Variant rules",
                type: PropertyType.Array,
                typeClass: VariantRule,
                // a widget without rules has no list (and saves none)
                isOptional: true,
                propertyGridGroup: styleGroup,
                partOfNavigation: false,
                enumerable: false,
                disabled: (widget: Widget) =>
                    !isEezGuiProject(widget) ||
                    widget instanceof ProjectEditor.UserWidgetWidgetClass ||
                    widget instanceof ProjectEditor.SpacerWidgetClass
            },
            // The expression built from the rules (see variantExpression):
            // not shown, but built (the flow build skips the other hidden
            // properties, see buildComponent).
            makeDataPropertyInfo(
                "variantExpression",
                {
                    computed: true,
                    hideInPropertyGrid: true,
                    // Only in EEZ-GUI projects, so the flow properties of
                    // the widgets of the other projects keep their indexes.
                    // Not in a UserWidgetWidget: all its flow properties
                    // after the fixed ones are user properties, so it has
                    // no Variant rules.
                    flowProperty: (widget: Widget | undefined) =>
                        widget &&
                        isEezGuiProject(widget) &&
                        !(widget instanceof ProjectEditor.UserWidgetWidgetClass)
                            ? "input"
                            : undefined,
                    hideInDocumentation: "all",
                    skipSearch: true,
                    disabled: (widget: Widget) => !isEezGuiProject(widget)
                },
                "integer"
            ),
            makeStylePropertyInfo("style", "Default style", {
                hideInDocumentation: "all"
            }),
            {
                name: "styleUI",
                type: PropertyType.Any,
                propertyGridGroup: styleGroup,
                propertyGridRowComponent: StylePropertyUI,
                computed: true,
                skipSearch: true,
                hideInPropertyGrid: (widget: Widget) =>
                    isLVGLProject(widget) ||
                    widget instanceof ProjectEditor.SpacerWidgetClass
            },
            {
                name: "allowOutside",
                displayName: `Hide "Widget is outside of its parent" warning`,
                type: PropertyType.Boolean,
                propertyGridGroup: geometryGroup,
                disabled: component => isLVGLProject(component),
                // only when there is such a warning, or it is hidden
                // (a child of a Select is never outside of it)
                hideInPropertyGrid: (widget: Widget) =>
                    isWidgetUnderDockingManager(widget) ||
                    isPresetWidget(widget) ||
                    isSelectChild(widget) ||
                    isListItem(widget) ||
                    (!widget.allowOutside &&
                        getOutsideOfParentProperties(widget).length == 0)
            },
            {
                name: "locked",
                type: PropertyType.Boolean,
                hideInPropertyGrid: true
            },
            {
                name: "hiddenInEditor",
                type: PropertyType.Boolean,
                hideInPropertyGrid: true
            },
            {
                name: "timeline",
                type: PropertyType.Array,
                typeClass: TimelineKeyframe,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: [],
                hideInPropertyGrid: true
            },
            {
                name: "timelineUI",
                displayName: "Keyframe editor",
                type: PropertyType.Any,
                propertyGridGroup: timelineGroup,
                propertyGridRowComponent: TimelineKeyframePropertyUI,
                computed: true,
                skipSearch: true,
                hideInPropertyGrid: (widget: Widget) =>
                    !ProjectEditor.getProject(widget).projectTypeTraits
                        .hasFlowSupport ||
                    !isTimelineEditorActive(widget) ||
                    isWidgetUnderDockingManager(widget)
            },
            makeExpressionProperty(
                {
                    name: "tabTitle",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: layoutGroup,
                    // the Docking Manager layout is only in the Dashboard
                    // projects
                    disabled: isNotDashboardProject,
                    hideInPropertyGrid: (widget: Widget) => {
                        const projectStore =
                            ProjectEditor.getProjectStore(widget);

                        if (projectStore.projectTypeTraits.isDashboard) {
                            const parent = getWidgetParent(widget);
                            if (
                                parent instanceof
                                    ProjectEditor.ContainerDashboardWidgetClass &&
                                parent.layout == "docking-manager"
                            ) {
                                return false;
                            }
                        }
                        return true;
                    }
                },
                "string"
            ),
            eventHandlersProperty,
            {
                name: "outputWidgetHandle",
                type: PropertyType.Boolean,
                propertyGridGroup: flowGroup,
                disabled: isNotDashboardProject,
                checkboxStyleSwitch: true
            }
        ],

        beforeLoadHook: (object: IEezObject, jsObject: any) => {
            // MIGRATION TO LOW RES
            if ((window as any).__eezProjectMigration) {
                jsObject.left = Math.floor(
                    (jsObject.left * __eezProjectMigration.displayTargetWidth) /
                        __eezProjectMigration.displaySourceWidth
                );
                jsObject.top = Math.floor(
                    (jsObject.top * __eezProjectMigration.displayTargetHeight) /
                        __eezProjectMigration.displaySourceHeight
                );
                jsObject.width = Math.floor(
                    (jsObject.width *
                        __eezProjectMigration.displayTargetWidth) /
                        __eezProjectMigration.displaySourceWidth
                );
                jsObject.height = Math.floor(
                    (jsObject.height *
                        __eezProjectMigration.displayTargetHeight) /
                        __eezProjectMigration.displaySourceHeight
                );
            }

            if (jsObject.eventHandlers == undefined) {
                jsObject.eventHandlers = [];
            }

            const classInfo = getClassInfo(object);

            if (classInfo.widgetEvents) {
                let widgetEvents: WidgetEvents | undefined;

                function getWidgetEvents() {
                    if (!widgetEvents && classInfo.widgetEvents) {
                        if (typeof classInfo.widgetEvents == "object") {
                            widgetEvents = classInfo.widgetEvents;
                        } else {
                            try {
                                widgetEvents = classInfo.widgetEvents(object);
                            } catch (err) {
                            }
                        }
                    }

                    return widgetEvents;
                }

                try {
                    if (jsObject.action) {
                        const widgetEvents = getWidgetEvents();
                        if (widgetEvents) {
                            for (const eventName of Object.keys(widgetEvents)) {
                                const eventDef = widgetEvents[eventName];
                                if (eventDef.oldName == "action") {
                                    if (
                                        !jsObject.eventHandlers.find(
                                            (eventHandler: EventHandler) =>
                                                eventHandler.eventName == eventName &&
                                                eventHandler.handlerType == "action" &&
                                                eventHandler.action == jsObject.action
                                        )
                                    ) {
                                        jsObject.eventHandlers.push({
                                            eventName,
                                            handlerType: "action",
                                            action: jsObject.action
                                        });
                                    }
                                    break;
                                }
                            }
                        }

                        delete jsObject.action;
                    }
                } catch (err) {
                }

                if (jsObject.asOutputProperties?.length > 0) {
                    const widgetEvents = getWidgetEvents();
                    if (widgetEvents) {
                        for (const asOutputProperty of jsObject.asOutputProperties) {
                            for (const eventName of Object.keys(widgetEvents)) {
                                const eventDef = widgetEvents[eventName];
                                if (eventDef.oldName == asOutputProperty) {
                                    if (
                                        !jsObject.eventHandlers.find(
                                            (eventHandler: EventHandler) =>
                                                eventHandler.eventName ==
                                                    eventName &&
                                                eventHandler.handlerType == "flow"
                                        )
                                    ) {
                                        jsObject.eventHandlers.push({
                                            eventName,
                                            handlerType: "flow"
                                        });
                                        wireSourceChanged(
                                            object,
                                            asOutputProperty,
                                            eventName
                                        );
                                    }
                                    break;
                                }
                            }
                        }
                        delete jsObject.asOutputProperties;
                    }
                }
            }

            if (jsObject.type.startsWith("Local.")) {
                jsObject.layout = jsObject.type.substring("Local.".length);
                jsObject.type = "UserWidgetWidget";
            }

            migrateStyleProperty(jsObject, "style");

            if (jsObject.style && typeof jsObject.style.padding === "number") {
                delete jsObject.style.padding;
            }

            delete jsObject.activeStyle;

            if (jsObject.className) {
                jsObject.style = {
                    useStyle: jsObject.className
                };
                delete jsObject.className;
            }
        },

        extendContextMenu: (
            thisObject: Widget,
            context: IContextMenuContext,
            objects: IEezObject[],
            menuItems: IMenuItem[],
            editable: boolean
        ): void => {
            const putInMenuItems: IMenuItem[] = [];
            const userWidgetMenuItems: IMenuItem[] = [];
            const resizeMenuItems: IMenuItem[] = [];
            const presetMenuItems: IMenuItem[] = [];
            const positionAndSizeMenuItems: IMenuItem[] = [];

            const project = ProjectEditor.getProject(objects[0]);
            if (!project.projectTypeTraits.isLVGL) {
                if (objects.length === 1) {
                    putInMenuItems.push({
                        label: "Put in Select",
                        click: () => {
                            const selectWidget = (
                                objects[0] as Widget
                            ).putInSelect();
                            context.selectObject(selectWidget);
                        }
                    });
                }

                if (areAllChildrenOfTheSameParent(objects)) {
                    putInMenuItems.push({
                        label: "Put in Container",
                        click: () => {
                            const containerWidget = Widget.putInContainer(
                                objects as Widget[]
                            );
                            context.selectObject(containerWidget);
                        }
                    });

                    // rows and columns: EEZ-GUI projects (eez-framework
                    // gui/layout.h)
                    if (isEezGuiProject(objects[0])) {
                        for (const [label, layout] of [
                            ["Put in Row", "horizontal"],
                            ["Put in Column", "vertical"]
                        ] as const) {
                            putInMenuItems.push({
                                label,
                                click: () => {
                                    const containerWidget =
                                        Widget.putInContainer(
                                            objects as Widget[],
                                            layout
                                        );
                                    context.selectObject(containerWidget);
                                }
                            });
                        }
                    }

                    putInMenuItems.push({
                        label: "Put in List",
                        click: () => {
                            const listWidget = Widget.putInList(
                                objects as Widget[]
                            );
                            context.selectObject(listWidget);
                        }
                    });

                    userWidgetMenuItems.push({
                        label: "Create User Widget",
                        click: async () => {
                            const layoutWidget =
                                await Widget.createUserWidgetPage(
                                    objects as Widget[]
                                );
                            if (layoutWidget) {
                                context.selectObject(layoutWidget);
                            }
                        }
                    });

                    userWidgetMenuItems.push({
                        label: "Replace with User Widget",
                        click: async () => {
                            const layoutWidget =
                                await Widget.replaceWithUserWidgetPage(
                                    objects as Widget[]
                                );
                            if (layoutWidget) {
                                context.selectObject(layoutWidget);
                            }
                        }
                    });

                    if (isEezGuiProject(objects[0]) && objects.length === 1) {
                        presetMenuItems.push({
                            label: "Save as Preset...",
                            click: () => (objects[0] as Widget).saveAsPreset()
                        });
                    }
                }

                // a child of a Select is as big as the Select, the item
                // widget of a List with "Single item" as big as the List
                if (
                    objects.length === 1 &&
                    !isSelectChild(objects[0]) &&
                    !(
                        isListItem(objects[0]) &&
                        (getParent(objects[0]) as ListWidget).fitItems ==
                            "single"
                    )
                ) {
                    resizeMenuItems.push({
                        label: "Resize...",
                        click: async () => {
                            const widget = objects[0] as Widget;

                                const result = await showGenericDialog({
                                    dialogDefinition: {
                                        title: "Resize Widget",
                                        fields: [
                                            {
                                                name: "width",
                                                type: "number"
                                            },
                                            {
                                                name: "height",
                                                type: "number"
                                            }
                                        ]
                                    },
                                    values: {
                                        width: widget.width,
                                        height: widget.height
                                    }
                                });

                                const newWidth = result.values.width;
                                const newHeight = result.values.height;

                                const projectStore = project._store;
                                projectStore.undoManager.setCombineCommands(
                                    true
                                );

                                const scaleHorz = newWidth / widget.width;
                                const scaleVert = newHeight / widget.height;

                                function resizeWidget(widget: Widget) {
                                    if (
                                        widget instanceof
                                            ProjectEditor.ContainerWidgetClass ||
                                        widget instanceof
                                            ProjectEditor.SelectWidgetClass ||
                                        widget instanceof
                                            ProjectEditor.ContainerDashboardWidgetClass ||
                                        widget instanceof
                                            ProjectEditor.SelectDashboardWidgetClass ||
                                        widget instanceof
                                            ProjectEditor.ContainerLiteWidgetClass ||
                                        widget instanceof
                                            ProjectEditor.SelectLiteWidgetClass
                                    ) {
                                        for (const childWidget of widget.widgets) {
                                            const left = Math.floor(
                                                childWidget.left * scaleHorz
                                            );
                                            const top = Math.floor(
                                                childWidget.top * scaleVert
                                            );

                                            const width = Math.floor(
                                                childWidget.width * scaleHorz
                                            );
                                            const height = Math.floor(
                                                childWidget.height * scaleVert
                                            );

                                            updateObject(childWidget, {
                                                left,
                                                top,
                                                width,
                                                height
                                            });

                                            resizeWidget(childWidget);
                                        }
                                    }
                                }

                                updateObject(widget, {
                                    width: newWidth,
                                    height: newHeight
                                });

                                resizeWidget(widget);

                            projectStore.undoManager.setCombineCommands(false);
                        }
                    });
                }
            }

            const changeMenuItems = thisObject.getChangeMenuItems(
                context,
                objects,
                editable
            );

            if (
                putInMenuItems.length > 0 ||
                changeMenuItems.length > 0 ||
                userWidgetMenuItems.length > 0 ||
                resizeMenuItems.length > 0 ||
                presetMenuItems.length > 0
            ) {
                positionAndSizeMenuItems.push(
                    {
                        label: "Copy position and size",
                        click: async () => {
                            positionAndSize = thisObject.rect;
                        }
                    },
                    {
                        label: "Paste position and size",
                        click: async () => {
                            // where it is drawn, as it was copied
                            if (positionAndSize) {
                                getClassInfo(thisObject).setRect!(
                                    thisObject,
                                    positionAndSize
                                );
                            }
                        },
                        enabled: positionAndSize != undefined
                    }
                );
            }

            unshiftMenuItemGroups(menuItems, [
                putInMenuItems,
                changeMenuItems,
                userWidgetMenuItems,
                resizeMenuItems,
                presetMenuItems,
                positionAndSizeMenuItems,
                getBreakpointMenuItems(thisObject)
            ]);
        },

        check: (object: Component, messages: IMessage[]) => {
            if (object instanceof Widget && !object.allowOutside) {
                for (const propertyName of getOutsideOfParentProperties(
                    object
                )) {
                    messages.push(
                        new Message(
                            MessageType.WARNING,
                            "Widget is outside of its parent",
                            getChildOfObject(object, propertyName)
                        )
                    );
                }
            }

            const projectStore = getProjectStore(object);

            if (!projectStore.projectTypeTraits.hasFlowSupport) {
                ProjectEditor.documentSearch.checkObjectReference(
                    object,
                    "data",
                    messages
                );
            }
        },

        updateObjectValueHook: (object: Widget, values: any) => {
            keepParentGeometry(object, values);

            if (values.outputWidgetHandle !== undefined) {
                if (!values.outputWidgetHandle && object.outputWidgetHandle) {
                    const flow = ProjectEditor.getFlow(object);
                    flow.deleteConnectionLinesFromOutput(object, "@widget");
                }
            }
        },

        showSelectedObjectsParent: () => {
            return true;
        },
        getResizeHandlers(widget: Widget) {
            return widget.getResizeHandlers();
        },
        isSelectable(widget: Widget) {
            return !widget.locked;
        },
        isMoveable(widget: Widget) {
            const parent = ProjectEditor.getWidgetParent(widget);
            if (
                parent instanceof ProjectEditor.ContainerDashboardWidgetClass &&
                parent.layout == "docking-manager"
            ) {
                return false;
            }

            // a row or column places its children (reordered in the
            // Widgets Structure tree)
            if (getLayoutParent(widget)) {
                return false;
            }

            // a child of a Select is where the Select is, the item widget
            // of a List where the List draws it
            if (isSelectChild(widget) || isListItem(widget)) {
                return false;
            }

            return !widget.locked && !getTimelineEditorState(widget);
        },

        getAdditionalFlowProperties: getAdditionalStyleFlowProperties,

        execute: (context: IDashboardComponentContext) => {
            if (context.getOutputType("@widget")) {
                if (
                    !context.WasmFlowRuntime.hasWidgetHandle(
                        context.flowStateIndex,
                        context.getComponentIndex()
                    )
                ) {
                    context.propagateValue(
                        "@widget",
                        context.WasmFlowRuntime.getWidgetHandle(
                            context.flowStateIndex,
                            context.getComponentIndex()
                        )
                    );
                }
            }
        },

        widgetEvents: (object: Widget) => {
            const project = ProjectEditor.getProject(object);
            if (project.settings?.general?.projectType == ProjectType.EEZ_GUI_LITE) {
                const widgetEvents: WidgetEvents = {
                    PRESSED: {
                        code: 0,
                        paramExpressionType: "null"
                    },
                    PRESSING: {
                        code: 1,
                        paramExpressionType: "null"
                    },
                    PRESS_LOST: {
                        code: 2,
                        paramExpressionType: "null"
                    },
                    SHORT_CLICKED: {
                        code: 3,
                        paramExpressionType: "null"
                    },
                    SINGLE_CLICKED: {
                        code: 4,
                        paramExpressionType: "null"
                    },
                    DOUBLE_CLICKED: {
                        code: 5,
                        paramExpressionType: "null"
                    },
                    TRIPLE_CLICKED: {
                        code: 6,
                        paramExpressionType: "null"
                    },
                    LONG_PRESSED: {
                        code: 7,
                        paramExpressionType: "null"
                    },
                    LONG_PRESSED_REPEAT: {
                        code: 8,
                        paramExpressionType: "null"
                    },
                    CLICKED: {
                        code: 9,
                        paramExpressionType: "null"
                    },
                    RELEASED: {
                        code: 10,
                        paramExpressionType: "null"
                    },

                    HOVER_OVER: {
                        code: 11,
                        paramExpressionType: "null"
                    },
                    HOVER_LEAVE: {
                        code: 12,
                        paramExpressionType: "null"
                    }
                };
                return widgetEvents;
            } else {
                return {
                    CLICKED: {
                        code: 1,
                        paramExpressionType: `struct:${CLICK_EVENT_STRUCT_NAME}`,
                        oldName: "action"
                    }
                };
            }
        }
    });

    constructor() {
        super();

        makeObservable(this, {
            styleObject: computed,
            tabTitle: observable
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            data: observable,
            visible: observable,
            variant: observable,
            variantRules: observable,
            preset: observable,
            resizing: observable,
            style: observable,
            allowOutside: observable,
            locked: observable,
            hiddenInEditor: observable,
            timeline: observable,
            eventHandlers: observable,
            outputWidgetHandle: observable,
            flexGrow: observable,
            alignSelf: observable,

            isHiddenInEditorDeep: computed
        });
    }

    // A child of a row or column: its box relative to the row or column, as
    // the framework laid it out in the page editor (EezGuiEditorPage).
    get layoutRect(): Rect | undefined {
        const parent = getLayoutParent(this);
        if (!parent) {
            return undefined;
        }
        const box = getEditorWidgetBox(this);
        const parentBox = getEditorWidgetBox(parent);
        if (!box || !parentBox) {
            return undefined;
        }
        return {
            left: box.left - parentBox.left,
            top: box.top - parentBox.top,
            width: box.width,
            height: box.height
        };
    }

    // where a child of a row or column is laid out, where a child of a
    // Container drawn in another size is drawn
    get layoutBox() {
        const rect =
            this.layoutRect ??
            (getStaticParentResize(this) ? this.rect : undefined);
        return rect
            ? `${rect.left}, ${rect.top}, ${rect.width} x ${rect.height}`
            : "";
    }

    // The Widget::flags bits of a child of a row or column (eez-framework
    // core/assets.h): WIDGET_FLAG_GROW, the align self and the fit to content
    // ("fitToContent" of Text, DisplayData, List and a row or column).
    get variantExpression(): string | undefined {
        return getVariantRulesExpression(this, this.variantRules);
    }

    // The property values a preset made from this widget has: all but what
    // belongs to the place of the widget (its position, its children, its
    // ids).
    get presetValues() {
        const strip = (value: any): any => {
            if (Array.isArray(value)) {
                return value.map(strip);
            }
            if (value && typeof value == "object") {
                const result: any = {};
                for (const key of Object.keys(value)) {
                    if (key != "objID" && key != "wireID") {
                        result[key] = strip(value[key]);
                    }
                }
                return result;
            }
            return value;
        };

        const values = strip(objectToJS(this));
        for (const key of [
            "type",
            "left",
            "top",
            "preset",
            "locked",
            "hiddenInEditor"
        ]) {
            delete values[key];
        }
        if (Array.isArray(values.widgets)) {
            values.widgets = [];
        }
        return values;
    }

    // "Save as Preset": a widget preset of the project with the property
    // values of this widget (see WidgetPreset). A preset of the project with
    // the same name is replaced.
    async saveAsPreset() {
        const projectStore = getProjectStore(this);
        const widgetType = getClass(this).name;

        let result;
        try {
            result = await showGenericDialog({
                dialogDefinition: {
                    title: "Save as Preset",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [validators.required]
                        },
                        {
                            name: "icon",
                            displayName: "Icon (SVG)",
                            type: "string"
                        }
                    ]
                },
                values: {
                    name: this.preset || getComponentName(widgetType),
                    icon: ""
                },
                dialogContext: projectStore.project
            });
        } catch (err) {
            return;
        }

        const name = result.values.name.trim();
        const eezGui = projectStore.project.settings.eezGui;
        if (!eezGui) {
            return;
        }
        if (!eezGui.widgetPresets) {
            projectStore.updateObject(eezGui, { widgetPresets: [] });
        }
        const widgetPresets = eezGui.widgetPresets!;
        const existing = widgetPresets.find(preset => preset.name == name);
        const widgetPreset = createObject<any>(
            projectStore,
            {
                name,
                description: existing?.description,
                icon: result.values.icon.trim() || undefined,
                widget: ProjectEditor.getPresetWidgetValues(
                    projectStore,
                    widgetType,
                    this.presetValues
                )
            },
            ProjectEditor.WidgetPresetClass
        );

        if (existing) {
            replaceObject(existing, widgetPreset);
        } else {
            projectStore.addObject(widgetPresets, widgetPreset);
        }
    }

    getLayoutFlags() {
        if (!getLayoutParent(this)) {
            return 0;
        }

        const WIDGET_FLAG_GROW = 1 << 6;
        const WIDGET_FLAG_ALIGN_SELF_SHIFT = 7;
        const WIDGET_FLAG_FIT_WIDTH = 1 << 10;
        const WIDGET_FLAG_FIT_HEIGHT = 1 << 11;

        let flags = 0;
        if (this.flexGrow) {
            flags |= WIDGET_FLAG_GROW;
        }
        flags |=
            getLayoutAlignValue(this.alignSelf) << WIDGET_FLAG_ALIGN_SELF_SHIFT;

        const fitToContent = (this as any).fitToContent;
        if (fitToContent == "width" || fitToContent == "both") {
            flags |= WIDGET_FLAG_FIT_WIDTH;
        }
        if (fitToContent == "height" || fitToContent == "both") {
            flags |= WIDGET_FLAG_FIT_HEIGHT;
        }
        return flags;
    }

    get isHiddenInEditorDeep() {
        if (this.hiddenInEditor) {
            return true;
        }

        const parent = getWidgetParent(this);
        if (parent instanceof Widget) {
            return parent.hiddenInEditor;
        }

        return false;
    }

    get styleObject() {
        return this.style;
    }

    get styles() {
        return [this.style];
    }

    getOutputs(): ComponentOutput[] {
        const outputs = super.getOutputs();

        if (this.outputWidgetHandle) {
            outputs.push({
                name: "@widget",
                displayName: "@Widget",
                type: "widget",
                isOptionalOutput: false,
                isSequenceOutput: false
            });
        }

        return [
            ...outputs,
            ...this.eventHandlers
                .filter(eventHandler => eventHandler.handlerType == "flow")
                .map(eventHandler => ({
                    name: eventHandler.eventName,
                    type: eventHandler.eventParamExpressionType,
                    isOptionalOutput: false,
                    isSequenceOutput: false
                }))
        ];
    }

    getEventHandlers(): EventHandler[] | undefined {
        return this.eventHandlers;
    }

    isFlowEventHander(eventName: string) {
        return (
            this.eventHandlers.find(
                eventHandler =>
                    eventHandler.eventName == eventName &&
                    eventHandler.handlerType == "flow"
            ) != undefined
        );
    }

    getDefaultActionEventName() {
        const widgetEvents = getWidgetEvents(this);

        for (const eventName of Object.keys(widgetEvents)) {
            const eventDef = widgetEvents[eventName];
            if (eventDef.oldName == "action") {
                return eventName;
            }
        }

        return "CLICKED";
    }

    get action() {
        const defaultActionEventName = this.getDefaultActionEventName();

        return this.eventHandlers.find(
            eventHandler =>
                eventHandler.eventName == defaultActionEventName &&
                eventHandler.handlerType == "action"
        )?.action;
    }

    // The menu items that change this widget into another one (e.g. Text to
    // Button), shown after the "Put in ..." items of the context menu.
    getChangeMenuItems(
        context: IContextMenuContext,
        objects: IEezObject[],
        editable: boolean
    ): IMenuItem[] {
        return [];
    }

    putInSelect() {
        const projectStore = getProjectStore(this);

        var selectWidgetProperties: Partial<
            SelectWidget | SelectDashboardWidget
        > = Object.assign(
            {},
            getClassFromType(projectStore, "Select")?.classInfo.defaultValue,
            { type: "Select" }
        );

        const selectWidget = createObject<SelectWidget | SelectDashboardWidget>(
            projectStore,
            selectWidgetProperties,
            ProjectEditor.SelectWidgetClass
        );

        selectWidget.left = this.left;
        selectWidget.top = this.top;
        selectWidget.width = this.width;
        selectWidget.height = this.height;

        selectWidget.widgets.push(this);

        projectStore.undoManager.setCombineCommands(true);

        const result = replaceObject(this, selectWidget, selectWidget.widgets);

        projectStore.updateObject(this, {
            left: 0,
            top: 0
        });

        projectStore.undoManager.setCombineCommands(false);

        return result;
    }

    static createWidgets(fromWidgets: Component[]) {
        let x1 = fromWidgets[0].left;
        let y1 = fromWidgets[0].top;
        let x2 = fromWidgets[0].left + fromWidgets[0].width;
        let y2 = fromWidgets[0].top + fromWidgets[0].height;

        for (let i = 1; i < fromWidgets.length; i++) {
            let widget = fromWidgets[i];
            x1 = Math.min(widget.left, x1);
            y1 = Math.min(widget.top, y1);
            x2 = Math.max(widget.left + widget.width, x2);
            y2 = Math.max(widget.top + widget.height, y2);
        }

        const widgets = [];

        for (let i = 0; i < fromWidgets.length; i++) {
            let widget = fromWidgets[i];
            let widgetJsObject = objectToJS(widget);

            widgetJsObject.left = fromWidgets[i].left - x1;
            delete widgetJsObject.left_;
            widgetJsObject.top = fromWidgets[i].top - y1;
            delete widgetJsObject.top_;

            widgets.push(widgetJsObject);
        }

        return {
            widgets,
            left: x1,
            top: y1,
            width: x2 - x1,
            height: y2 - y1
        };
    }

    static getBoundingRect(widgets: Widget[]) {
        let x1 = widgets[0].left;
        let y1 = widgets[0].top;
        let x2 = widgets[0].left + widgets[0].width;
        let y2 = widgets[0].top + widgets[0].height;

        for (let i = 1; i < widgets.length; i++) {
            let widget = widgets[i];

            x1 = Math.min(widget.left, x1);
            y1 = Math.min(widget.top, y1);
            x2 = Math.max(widget.left + widget.width, x2);
            y2 = Math.max(widget.top + widget.height, y2);
        }

        return {
            left: x1,
            top: y1,
            width: x2 - x1,
            height: y2 - y1
        };
    }

    static repositionWidgets(
        projectStore: ProjectStore,
        widgets: Widget[],
        boundingRect: Rect
    ) {
        for (let i = 0; i < widgets.length; i++) {
            let widget = widgets[i];

            projectStore.updateObject(widget, {
                left: widgets[i].left - boundingRect.left,
                top: widgets[i].top - boundingRect.top
            });
        }
    }

    // layout: a row (horizontal) or a column (vertical), the widgets in the
    // order of their position
    static putInContainer(
        fromWidgets: Widget[],
        layout?: "horizontal" | "vertical"
    ) {
        const projectStore = getProjectStore(fromWidgets[0]);

        var containerWidgetProperties: Partial<
            ContainerWidget | ContainerDashboardWidget
        > = Object.assign(
            {},
            getClassFromType(projectStore, "Container")?.classInfo.defaultValue,
            { type: "Container" },
            layout ? { layout } : {}
        );

        if (layout) {
            fromWidgets = [...fromWidgets].sort((a, b) =>
                layout == "horizontal" ? a.left - b.left : a.top - b.top
            );
        }

        var containerWidget = createObject<
            ContainerWidget | ContainerDashboardWidget
        >(
            projectStore,
            containerWidgetProperties,
            ProjectEditor.ContainerWidgetClass
        );

        const boundingRect = Widget.getBoundingRect(fromWidgets);

        containerWidget.left = boundingRect.left;
        containerWidget.top = boundingRect.top;
        containerWidget.width = boundingRect.width;
        containerWidget.height = boundingRect.height;

        fromWidgets.forEach(widget => {
            containerWidget.widgets.push(widget);
        });

        projectStore.undoManager.setCombineCommands(true);

        const result = replaceObjects(
            fromWidgets,
            containerWidget,
            containerWidget.widgets
        );

        Widget.repositionWidgets(projectStore, fromWidgets, boundingRect);

        projectStore.undoManager.setCombineCommands(false);

        return result;
    }

    static putInList(fromWidgets: Widget[]) {
        const projectStore = getProjectStore(fromWidgets[0]);

        let boundingRect: Rect | undefined;

        var containerWidgetJsObjectProperties: Partial<
            ContainerWidget | ContainerDashboardWidget
        > =
            Object.assign(
                {},
                getClassFromType(projectStore, "Container")?.classInfo
                    .defaultValue,
                { type: "Container" }
            );

        let containerWidget = createObject<
            ContainerWidget | ContainerDashboardWidget
        >(
            projectStore,
            containerWidgetJsObjectProperties,
            ProjectEditor.ContainerWidgetClass
        );

        boundingRect = Widget.getBoundingRect(fromWidgets);

        fromWidgets.forEach(widget => {
            containerWidget.widgets.push(widget);
        });

        containerWidget.left = boundingRect.left;
        containerWidget.top = boundingRect.top;
        containerWidget.width = boundingRect.width;
        containerWidget.height = boundingRect.height;

        var listWidgetJsObjectProperties: Partial<
            ListWidget | ListDashboardWidget
        > = Object.assign(
            {},
            getClassFromType(projectStore, "List")?.classInfo.defaultValue,
            { type: "List" }
        );
        const listWidget = createObject<ListWidget | ListDashboardWidget>(
            projectStore,
            listWidgetJsObjectProperties,
            ProjectEditor.ListWidgetClass
        );

        listWidget.itemWidget = containerWidget;
        setParent(containerWidget, listWidget);
        setKey(containerWidget, "itemWidget");

        listWidget.left = containerWidget.left;
        listWidget.top = containerWidget.top;
        listWidget.width = containerWidget.width;
        listWidget.height = containerWidget.height;

        containerWidget.left = 0;
        containerWidget.top = 0;

        projectStore.undoManager.setCombineCommands(true);

        const result = replaceObjects(
            fromWidgets,
            listWidget,
            containerWidget.widgets
        );

        if (boundingRect) {
            Widget.repositionWidgets(projectStore, fromWidgets, boundingRect);
        }

        projectStore.undoManager.setCombineCommands(false);

        return result;
    }

    static async createUserWidgetPage(fromWidgets: Component[]) {
        const projectStore = getProjectStore(fromWidgets[0]);

        try {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "User widget name",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validators.unique(
                                    {},
                                    projectStore.project.pages,
                                    "Page or User Widget with this name already exists"
                                )
                            ]
                        }
                    ]
                },
                values: {
                    name: ""
                }
            });

            const userWidgetName = result.values.name;

            const createWidgetsResult = Widget.createWidgets(fromWidgets);

            projectStore.addObject(
                projectStore.project.userWidgets,
                createObject<Page>(
                    projectStore,
                    {
                        name: userWidgetName,
                        left: 0,
                        top: 0,
                        width: createWidgetsResult.width,
                        height: createWidgetsResult.height,
                        components: createWidgetsResult.widgets,
                        isUsedAsUserWidget: true
                    },
                    ProjectEditor.PageClass
                )
            );

            return replaceObjects(
                fromWidgets,
                createObject<UserWidgetWidget>(
                    projectStore,
                    {
                        type: "UserWidgetWidget",
                        left: createWidgetsResult.left,
                        top: createWidgetsResult.top,
                        width: createWidgetsResult.width,
                        height: createWidgetsResult.height,
                        userWidgetPageName: userWidgetName
                    },
                    ProjectEditor.UserWidgetWidgetClass
                ),
                undefined
            );
        } catch (error) {
            console.error(error);
            return undefined;
        }
    }

    static async replaceWithUserWidgetPage(fromWidgets: Component[]) {
        try {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "User widget name",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [validators.required]
                        }
                    ]
                },
                values: {
                    name: ""
                }
            });

            const userWidgetPageName = result.values.name;

            const createWidgetsResult = Widget.createWidgets(fromWidgets);

            return replaceObjects(
                fromWidgets,
                createObject<UserWidgetWidget>(
                    getProjectStore(fromWidgets[0]),
                    {
                        type: "UserWidgetWidget",
                        left: createWidgetsResult.left,
                        top: createWidgetsResult.top,
                        width: createWidgetsResult.width,
                        height: createWidgetsResult.height,
                        userWidgetPageName
                    },
                    ProjectEditor.UserWidgetWidgetClass
                ),
                undefined
            );
        } catch (error) {
            console.error(error);
            return undefined;
        }
    }

    getResizeHandlers(): IResizeHandler[] | undefined | false {
        if (isTimelineEditorActive(this)) {
            return [];
        }

        // a child of a Select is as big as the Select
        if (isSelectChild(this)) {
            return [];
        }

        // the item widget of a List: the right and the bottom edge (none
        // with "Single item": as big as the List)
        if (isListItem(this)) {
            const list = getParent(this) as ListWidget;
            if (list.fitItems == "single") {
                return [];
            }
            return [
                { x: 100, y: 50, type: "e-resize" },
                { x: 50, y: 100, type: "s-resize" },
                { x: 100, y: 100, type: "se-resize" }
            ];
        }

        // a child of a row or column: the right and the bottom edge, for the
        // sizes the layout doesn't set
        if (getLayoutParent(this)) {
            const width = !isSetByLayout(this, "width");
            const height = !isSetByLayout(this, "height");
            const handlers: IResizeHandler[] = [];
            if (width) {
                handlers.push({ x: 100, y: 50, type: "e-resize" });
            }
            if (height) {
                handlers.push({ x: 50, y: 100, type: "s-resize" });
            }
            if (width && height) {
                handlers.push({ x: 100, y: 100, type: "se-resize" });
            }
            return handlers;
        }

        if (this.autoSize == "both") {
            return [];
        }

        if (this.autoSize == "width") {
            return [
                {
                    x: 50,
                    y: 0,
                    type: "n-resize"
                },
                {
                    x: 50,
                    y: 100,
                    type: "s-resize"
                }
            ];
        }

        if (this.autoSize == "height") {
            return [
                {
                    x: 0,
                    y: 50,
                    type: "w-resize"
                },
                {
                    x: 100,
                    y: 50,
                    type: "e-resize"
                }
            ];
        }

        return [
            {
                x: 0,
                y: 0,
                type: "nw-resize"
            },
            {
                x: 50,
                y: 0,
                type: "n-resize"
            },
            {
                x: 100,
                y: 0,
                type: "ne-resize"
            },
            {
                x: 0,
                y: 50,
                type: "w-resize"
            },
            {
                x: 100,
                y: 50,
                type: "e-resize"
            },
            {
                x: 0,
                y: 100,
                type: "sw-resize"
            },
            {
                x: 50,
                y: 100,
                type: "s-resize"
            },
            {
                x: 100,
                y: 100,
                type: "se-resize"
            }
        ];
    }

    onClick(flowContext: IFlowContext) {
        if (
            !flowContext.projectStore.runtime ||
            !flowContext.projectStore.projectTypeTraits.isDashboard ||
            !this.eventHandlers.find(
                eventHandler => eventHandler.eventName == "CLICKED"
            )
        ) {
            return undefined;
        }

        return (event: React.MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();

            if (flowContext.projectStore.runtime) {
                flowContext.projectStore.runtime.executeWidgetAction(
                    flowContext,
                    this,
                    "CLICKED",
                    makeActionParamsValue(flowContext),
                    `struct:${CLICK_EVENT_STRUCT_NAME}`
                );
            }
        };
    }

    getClassName(flowContext: IFlowContext) {
        return classNames(
            "eez-widget",
            this.type,
            this.style.classNames,
            this.style.getConditionalClassNames(flowContext),
            this.style.getDynamicCSSClassName(flowContext)
        );
    }

    styleHook(style: React.CSSProperties, flowContext: IFlowContext) {
        super.styleHook(style, flowContext);

        if (this.timeline.length > 0) {
            timelineStyleHook(this, style, flowContext);
        }
    }

    override render(
        flowContext: IFlowContext,
        width: number,
        height: number
    ): React.ReactNode {
        if (flowContext.frontFace) {
            return null;
        }

        if (flowContext.document.flow.object !== ProjectEditor.getFlow(this)) {
            return null;
        }

        // if this component is inside the list then show inputs and outputs
        // only for the fist component ($index == 0)
        if (flowContext.dataContext.has(FLOW_ITERATOR_INDEX_VARIABLE)) {
            const listIndex = flowContext.dataContext.get(
                FLOW_ITERATOR_INDEX_VARIABLE
            );
            if (listIndex > 0) {
                return null;
            }
        }

        const inputs = this.inputs;
        const outputs = this.outputs;

        if (inputs.length === 0 && outputs.length === 0) {
            return null;
        }

        return (
            <>
                <div className="inputs">
                    {inputs.map(input => (
                        <div
                            key={input.name}
                            data-connection-input-id={input.name}
                            className={classNames({
                                seq: input.name === "@seqin"
                            })}
                            title={getInputDisplayName(this, input, true)}
                        ></div>
                    ))}
                </div>
                <div className="outputs">
                    {outputs.map(output => (
                        <div
                            key={output.name}
                            data-connection-output-id={output.name}
                            className={classNames({
                                seq: output.name === "@seqout",
                                error: output.name === "@error"
                            })}
                            title={getOutputDisplayName(this, output, true)}
                        ></div>
                    ))}
                </div>
            </>
        );
    }

    getWidgetType() {
        return getClassInfo(this).flowComponentId ?? WIDGET_TYPE_NONE;
    }

    buildFlowWidgetSpecific(assets: Assets, dataBuffer: DataBuffer) {}

    getTimelineRect(timelinePosition: number): Rect {
        return getTimelineRect(this, timelinePosition);
    }

    lvglCreate(
        runtime: LVGLPageRuntime,
        parentObj: number,
        customWidget?: ICustomWidgetCreateParams
    ) {
        return 0;
    }
}

////////////////////////////////////////////////////////////////////////////////

export function ComponentInputSpan({
    componentInput,
    title
}: {
    componentInput: ComponentInput;
    title?: string;
}) {
    const className = classNames(
        "input",
        componentInput.isSequenceInput ? "seq-connection" : "data-connection",
        {
            optional: componentInput.isOptionalInput
        }
    );
    return (
        <span
            className={className}
            data-connection-input-id={componentInput.name}
            title={title}
        ></span>
    );
}

export function ComponentOutputSpan({
    componentOutput,
    title
}: {
    componentOutput: ComponentOutput;
    title?: string;
}) {
    const className = classNames(
        "output",
        componentOutput.isSequenceOutput ? "seq-connection" : "data-connection",
        {
            optional: componentOutput.isOptionalOutput,
            error: componentOutput.name === "@error"
        }
    );
    return (
        <span
            className={className}
            data-connection-output-id={componentOutput.name}
            title={title}
        ></span>
    );
}

function renderActionComponent(
    actionNode: ActionComponent,
    flowContext: IFlowContext
) {
    const classInfo = getClassInfo(actionNode);

    //
    let seqInputIndex = -1;
    for (let i = 0; i < actionNode.inputs.length; i++) {
        const input = actionNode.inputs[i];
        if (input.isSequenceInput && input.name == "@seqin") {
            if (seqInputIndex === -1) {
                seqInputIndex = i;
            } else {
                seqInputIndex = -1;
                break;
            }
        }
    }

    let inputs: ComponentInput[];
    if (seqInputIndex != -1) {
        inputs = [
            ...actionNode.inputs.slice(0, seqInputIndex),
            ...actionNode.inputs.slice(seqInputIndex + 1)
        ];
    } else {
        inputs = actionNode.inputs;
    }

    //
    let seqOutputIndex = -1;
    let i;
    for (i = 0; i < actionNode.outputs.length; i++) {
        const output = actionNode.outputs[i];
        if (output.isSequenceOutput && output.name == "@seqout") {
            if (seqOutputIndex === -1) {
                seqOutputIndex = i;
            } else {
                seqOutputIndex = -1;
                break;
            }
        }
    }

    let outputs: ComponentOutput[];
    if (seqOutputIndex != -1) {
        outputs = [
            ...actionNode.outputs.slice(0, seqOutputIndex),
            ...actionNode.outputs.slice(seqOutputIndex + 1)
        ];
    } else {
        outputs = actionNode.outputs;
    }

    let titleStyle: React.CSSProperties | undefined;
    if (classInfo.componentHeaderColor) {
        let backgroundColor;
        if (typeof classInfo.componentHeaderColor == "string") {
            backgroundColor = classInfo.componentHeaderColor;
        } else {
            backgroundColor = classInfo.componentHeaderColor(actionNode);
        }
        titleStyle = {
            backgroundColor
        };
    }

    const body = actionNode.getBody(flowContext);

    const emptyContent = !body && !inputs.length && !outputs.length;

    let executionStateInfo: React.ReactNode = null;
    if (flowContext.flowState) {
        const componentState =
            flowContext.flowState.getComponentState(actionNode);
        if (componentState.executionState || componentState.asyncState) {
            executionStateInfo = (
                <span className="title-info-execution">
                    <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        strokeWidth="2"
                        stroke="currentColor"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="M0 0h24v24H0z" stroke="none" />
                        <path d="M12 6V3M16.25 7.75 18.4 5.6M18 12h3M16.25 16.25l2.15 2.15M12 18v3M7.75 16.25 5.6 18.4M6 12H3M7.75 7.75 5.6 5.6" />
                    </svg>
                </span>
            );
        }
    }

    return (
        <>
            <div className="title-enclosure">
                {seqInputIndex != -1 && (
                    <ComponentInputSpan
                        componentInput={actionNode.inputs[seqInputIndex]}
                        title="Sequence input"
                    />
                )}
                <div
                    className={classNames("title", {
                        "empty-content": emptyContent
                    })}
                    style={titleStyle}
                >
                    <span className="title-image">
                        {getObjectIcon(actionNode)}
                    </span>
                    {executionStateInfo}
                    <span className="title-text">{getLabel(actionNode)}</span>
                </div>
                {actionNode instanceof
                    ProjectEditor.CommentActionComponentClass &&
                    actionNode.collapsed && (
                        <Icon
                            icon="material:arrow_drop_down"
                            style={{ opacity: 0.5 }}
                        />
                    )}
                {seqOutputIndex != -1 && (
                    <ComponentOutputSpan
                        componentOutput={actionNode.outputs[seqOutputIndex]}
                        title="Sequence output"
                    />
                )}
            </div>
            {!emptyContent && (
                <div className="content ">
                    {
                        // inputs
                        inputs.length > 0 && (
                            <div className="inputs">
                                {inputs.map(input => (
                                    <div
                                        className="connection-input-label"
                                        key={input.name}
                                        title={getInputDisplayName(
                                            actionNode,
                                            input,
                                            true
                                        )}
                                    >
                                        <ComponentInputSpan
                                            componentInput={input}
                                        />
                                        {getInputDisplayName(actionNode, input)}
                                    </div>
                                ))}
                            </div>
                        )
                    }

                    {
                        // body
                        body ? (
                            <div
                                className={
                                    /*"eez-flow-editor-capture-pointers"*/ undefined
                                }
                                style={{ width: "100%" }}
                            >
                                {body}
                            </div>
                        ) : null
                    }

                    {
                        // outputs
                        outputs.length > 0 && (
                            <div className="outputs">
                                {outputs.map(output => (
                                    <div
                                        key={output.name}
                                        className={classNames(
                                            "connection-output-label",
                                            {
                                                error: output.name === "@error"
                                            }
                                        )}
                                        title={getOutputDisplayName(
                                            actionNode,
                                            output,
                                            true
                                        )}
                                    >
                                        {getOutputDisplayName(
                                            actionNode,
                                            output
                                        )}
                                        <ComponentOutputSpan
                                            componentOutput={output}
                                        />
                                    </div>
                                ))}
                            </div>
                        )
                    }
                </div>
            )}
        </>
    );
}

////////////////////////////////////////////////////////////////////////////////

export class ActionComponent extends Component {
    static classInfo = makeDerivedClassInfo(Component.classInfo, {
        properties: [
            {
                name: "description",
                type: PropertyType.String,
                propertyGridGroup: generalGroup
            }
        ]
    });

    description: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            description: observable
        });
    }

    get autoSize(): AutoSize {
        return "both";
    }

    get absolutePositionPoint() {
        return { x: this.left, y: this.top };
    }

    getResizeHandlers(): IResizeHandler[] | undefined | false {
        return [];
    }

    getClassName(flowContext: IFlowContext) {
        return "eez-action";
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return null;
    }

    override render(flowContext: IFlowContext) {
        return renderActionComponent(this, flowContext);
    }
}

////////////////////////////////////////////////////////////////////////////////

export class NotFoundComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        label: (widget: Component) => {
            return `${widget.type} [NOT FOUND]`;
        },
        icon: (
            <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 4.970000743865967 8"
            >
                <path d="M2.47 0C1.62 0 .99.26.59.66c-.4.4-.54.9-.59 1.28l1 .13c.04-.25.12-.5.31-.69C1.5 1.19 1.8 1 2.47 1c.66 0 1.02.16 1.22.34.2.18.28.4.28.66 0 .83-.34 1.06-.84 1.5-.5.44-1.16 1.08-1.16 2.25V6h1v-.25c0-.83.31-1.06.81-1.5.5-.44 1.19-1.08 1.19-2.25 0-.48-.17-1.02-.59-1.41C3.95.2 3.31 0 2.47 0zm-.5 7v1h1V7h-1z" />
            </svg>
        ),
        beforeLoadHook(object: NotFoundComponent, jsObject: any) {
            // make sure unknow properties are remembered
            each(jsObject, (value, key) => {
                if (!findPropertyByNameInObject(object, key)) {
                    (object as any)[key] = value;
                }
            });
        },
        componentHeaderColor: "#fc9b9b"
    });

    getInputs(): ComponentInput[] {
        return ProjectEditor.getFlow(this)
            .connectionLines.filter(
                connectionLine => connectionLine.target == this.objID
            )
            .map(connectionLine => ({
                name: connectionLine.input,
                type: "any",
                isSequenceInput: false,
                isOptionalInput: true
            }));
    }

    getOutputs(): ComponentOutput[] {
        return ProjectEditor.getFlow(this)
            .connectionLines.filter(
                connectionLine => connectionLine.source == this.objID
            )
            .map(connectionLine => ({
                name: connectionLine.output,
                type: "any",
                isSequenceOutput: false,
                isOptionalOutput: true
            }));
    }

    get autoSize(): AutoSize {
        return this.type.endsWith("ActionComponent") ? "both" : "none";
    }

    override render(flowContext: IFlowContext): JSX.Element {
        return renderActionComponent(this, flowContext);
    }
}

////////////////////////////////////////////////////////////////////////////////

function getProperties(propertyDefinitions: IComponentProperty[]) {
    const properties: PropertyInfo[] = [];

    for (const propertyDefinition of propertyDefinitions) {
        let disabled;
        const propertyDefinitionDisabled = propertyDefinition.disabled;
        if (propertyDefinitionDisabled) {
            disabled = (object: any, propertyInfo: PropertyInfo) =>
                propertyDefinitionDisabled(...(object?._props ?? []));
        }

        let isOptional;
        const optional = propertyDefinition.optional;
        if (optional) {
            isOptional = (object: any, propertyInfo: PropertyInfo) =>
                optional(...(object?._props ?? []));
        }

        if (propertyDefinition.type === "expression") {
            properties.push(
                makeExpressionProperty(
                    {
                        name: propertyDefinition.name,
                        displayName: propertyDefinition.displayName,
                        type: PropertyType.MultilineText,
                        propertyGridGroup: specificGroup,
                        formText: propertyDefinition.formText,
                        disabled,
                        isOptional
                    },
                    propertyDefinition.valueType
                )
            );
        } else if (propertyDefinition.type === "assignable-expression") {
            properties.push(
                makeAssignableExpressionProperty(
                    {
                        name: propertyDefinition.name,
                        displayName: propertyDefinition.displayName,
                        type: PropertyType.MultilineText,
                        propertyGridGroup: specificGroup,
                        formText: propertyDefinition.formText,
                        disabled,
                        isOptional
                    },
                    propertyDefinition.valueType
                )
            );
        } else if (propertyDefinition.type === "template-literal") {
            properties.push(
                makeTemplateLiteralProperty({
                    name: propertyDefinition.name,
                    displayName: propertyDefinition.displayName,
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    formText: propertyDefinition.formText,
                    disabled,
                    isOptional
                })
            );
        } else if (propertyDefinition.type === "enum") {
            properties.push({
                name: propertyDefinition.name,
                displayName: propertyDefinition.displayName,
                type: PropertyType.Enum,
                enumItems: propertyDefinition.enumItems,
                propertyGridGroup: specificGroup,
                formText: propertyDefinition.formText,
                disabled,
                isOptional
            });
        } else if (propertyDefinition.type === "inline-code") {
            const languageToType = {
                JSON: PropertyType.JSON,
                JavaScript: PropertyType.JavaScript,
                CSS: PropertyType.CSS,
                Python: PropertyType.Python,
                "C/C++": PropertyType.CPP
            };

            properties.push({
                name: propertyDefinition.name,
                displayName: propertyDefinition.displayName,
                type: languageToType[propertyDefinition.language],
                propertyGridGroup: specificGroup,
                formText: propertyDefinition.formText,
                disabled,
                isOptional
            });
        } else if (propertyDefinition.type === "list") {
            const listItemProperties = propertyDefinition.properties;
            const classInfoProperties = getProperties(listItemProperties);
            const defaultValue = propertyDefinition.defaults;

            const migrateProperties = propertyDefinition.migrateProperties;

            const listItemClass = class ListItem extends EezObject {
                static classInfo: ClassInfo = {
                    label: () => propertyDefinition.name,
                    properties: classInfoProperties,
                    defaultValue,
                    beforeLoadHook: migrateProperties
                        ? (object: IEezObject, jsObject: any) =>
                              migrateProperties(jsObject)
                        : undefined,

                    check: (item: ListItem, messages: IMessage[]) => {
                        for (const propertyInfo of listItemProperties) {
                            if (propertyInfo.type == "expression") {
                                try {
                                    checkExpression(
                                        ProjectEditor.getComponent(item),
                                        (item as any)[propertyInfo.name]
                                    );
                                } catch (err) {
                                    messages.push(
                                        new Message(
                                            MessageType.ERROR,
                                            `Invalid expression: ${err}`,
                                            getChildOfObject(
                                                item,
                                                propertyInfo.name
                                            )
                                        )
                                    );
                                }
                            } else if (
                                propertyInfo.type == "assignable-expression"
                            ) {
                                try {
                                    checkAssignableExpression(
                                        ProjectEditor.getComponent(item),
                                        (item as any)[propertyInfo.name]
                                    );
                                } catch (err) {
                                    messages.push(
                                        new Message(
                                            MessageType.ERROR,
                                            `Invalid assignable expression: ${err}`,
                                            getChildOfObject(item, "variable")
                                        )
                                    );
                                }
                            }
                        }
                    }
                };

                override makeEditable() {
                    super.makeEditable();

                    const observables: any = {};

                    listItemProperties.forEach(propertyInfo => {
                        (this as any)[propertyInfo.name] = undefined;
                        observables[propertyInfo.name] = observable;
                    });

                    makeObservable(this, observables);
                }
            };

            properties.push({
                name: propertyDefinition.name,
                displayName: propertyDefinition.displayName,
                type: PropertyType.Array,
                typeClass: listItemClass,
                propertyGridGroup: specificGroup,
                formText: propertyDefinition.formText,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: [],
                disabled,
                isOptional
            });
        } else if (propertyDefinition.type == "boolean") {
            properties.push({
                name: propertyDefinition.name,
                displayName: propertyDefinition.displayName,
                type: PropertyType.Boolean,
                propertyGridGroup: specificGroup,
                formText: propertyDefinition.formText,
                disabled,
                isOptional
            });
        }
    }

    return properties;
}

export function createActionComponentClass(
    actionComponentDefinition: IActionComponentDefinition,
    name?: string,
    componentPaletteGroupName?: string
) {
    const properties = getProperties(actionComponentDefinition.properties);

    const migrateProperties = actionComponentDefinition.migrateProperties;

    const actionComponentClass = class extends ActionComponent {
        static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
            label: () => actionComponentDefinition.name,
            properties,
            defaultValue: actionComponentDefinition.defaults,
            beforeLoadHook: migrateProperties
                ? (object: IEezObject, jsObject: any) =>
                      migrateProperties(jsObject)
                : undefined,
            icon:
                typeof actionComponentDefinition.icon === "string" ? (
                    actionComponentDefinition.icon.startsWith("data:image") ? (
                        <img src={actionComponentDefinition.icon} />
                    ) : (
                        <img
                            src={
                                "data:image/svg+xml;charset=utf-8," +
                                actionComponentDefinition.icon
                            }
                        />
                    )
                ) : (
                    actionComponentDefinition.icon
                ),
            componentHeaderColor:
                actionComponentDefinition.componentHeaderColor,
            componentPaletteGroupName,
            execute: actionComponentDefinition.execute
        });

        override makeEditable() {
            super.makeEditable();

            const observables: any = {};

            actionComponentDefinition.properties.forEach(propertyInfo => {
                (this as any)[propertyInfo.name] = undefined;
                observables[propertyInfo.name] = observable;
            });

            makeObservable(this, observables);
        }

        getInputs(): ComponentInput[] {
            return [
                {
                    name: "@seqin",
                    type: "any",
                    isSequenceInput: true,
                    isOptionalInput: true
                },
                ...actionComponentDefinition.inputs,
                ...super.getInputs()
            ];
        }

        getOutputs(): ComponentOutput[] {
            let outputs: ComponentOutput[];

            if (typeof actionComponentDefinition.outputs == "function") {
                outputs = actionComponentDefinition.outputs(
                    ...(this?._props ?? [])
                );
            } else {
                outputs = actionComponentDefinition.outputs;
            }

            return [
                {
                    name: "@seqout",
                    type: "null",
                    isSequenceOutput: true,
                    isOptionalOutput: true
                },
                ...outputs,
                ...super.getOutputs()
            ];
        }

        get _props() {
            return actionComponentDefinition.properties.map(
                propertyDefinition => (this as any)[propertyDefinition.name]
            );
        }

        getBody(flowContext: IFlowContext): React.ReactNode {
            if (actionComponentDefinition.bodyPropertyName) {
                return (
                    <div className="body">
                        <pre>
                            {
                                (this as any)[
                                    actionComponentDefinition.bodyPropertyName
                                ]
                            }
                        </pre>
                    </div>
                );
            }

            if (actionComponentDefinition.bodyPropertyCallback) {
                const body = actionComponentDefinition.bodyPropertyCallback(
                    ...this._props
                );

                if (typeof body == "string") {
                    return (
                        <div className="body">
                            <pre>{body}</pre>
                        </div>
                    );
                }

                return <div className="body">{body}</div>;
            }

            return null;
        }

        override buildFlowComponentSpecific(
            assets: Assets,
            dataBuffer: DataBuffer
        ) {
            actionComponentDefinition.properties.forEach(propertyDefinition => {
                if (
                    propertyDefinition.type == "enum" ||
                    propertyDefinition.type == "inline-code"
                ) {
                    dataBuffer.writeStringPtr((this as any)[propertyDefinition.name]);
                } else if (propertyDefinition.type == "list") {
                    const listItemProperties = propertyDefinition.properties;

                    const items = (this as any)[propertyDefinition.name];

                    dataBuffer.writeArray(items, item => {
                        for (const itemPropertyInfo of listItemProperties) {
                            if (itemPropertyInfo.type == "expression") {
                                dataBuffer.writeObjectOffset(() =>
                                    buildExpression(
                                        assets,
                                        dataBuffer,
                                        this,
                                        (item as any)[itemPropertyInfo.name]
                                    )
                                );
                            } else if (
                                itemPropertyInfo.type == "assignable-expression"
                            ) {
                                dataBuffer.writeObjectOffset(() =>
                                    buildAssignableExpression(
                                        assets,
                                        dataBuffer,
                                        this,
                                        (item as any)[itemPropertyInfo.name]
                                    )
                                );
                            }
                        }
                    });
                } else if (propertyDefinition.type == "boolean") {
                    dataBuffer.writeUint32(
                        (this as any)[propertyDefinition.name] ? 1 : 0
                    );
                }
            });
        }
    };

    return {
        className: name || actionComponentDefinition.name,
        actionComponentClass
    };
}

export function registerActionComponent(
    actionComponentDefinition: IActionComponentDefinition,
    name?: string,
    componentPaletteGroupName?: string
) {
    const { className, actionComponentClass } = createActionComponentClass(
        actionComponentDefinition,
        name,
        componentPaletteGroupName
    );
    registerClass(className, actionComponentClass);
}

export function registerActionComponents(
    componentPaletteGroupName: string,
    actionComponentDefinitions: IActionComponentDefinition[]
) {
    actionComponentDefinitions.forEach(actionComponentDefinition =>
        registerActionComponent(
            actionComponentDefinition,
            undefined,
            componentPaletteGroupName
        )
    );
}

function isActionComponent(component: Component) {
    return component instanceof ActionComponent;
}

export function checkProperty(
    projectStore: ProjectStore,
    component: Component,
    messages: IMessage[],
    object: IEezObject,
    propertyInfo: PropertyInfo
) {
    if (isFlowProperty(object, propertyInfo, ["input"])) {
        if (isPropertyHidden(component, propertyInfo)) {
            return;
        }

        const value = getProperty(object, propertyInfo.name);
        if (value != undefined && value !== "") {
            if (projectStore.projectTypeTraits.hasFlowSupport) {
                try {
                    if (propertyInfo.expressionIsConstant === true) {
                        evalConstantExpression(projectStore.project, value);
                    } else {
                        checkExpression(component, value);
                    }
                } catch (err) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Invalid expression: ${err}`,
                            getChildOfObject(object, propertyInfo.name)
                        )
                    );
                }
            } else {
                if (!findVariable(projectStore.project, value)) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Variable "${value}" not found`,
                            getChildOfObject(component, propertyInfo.name)
                        )
                    );
                }
            }
        } else if (
            !isPropertyOptional(object, propertyInfo) &&
            (!(object instanceof ProjectEditor.WidgetClass) || object instanceof ProjectEditor.LVGLWidgetClass) &&
            !isPropertyHidden(object, propertyInfo)
        ) {
            messages.push(propertyNotSetMessage(object, propertyInfo.name));
        }
    } else if (isFlowProperty(object, propertyInfo, ["assignable"])) {
        if (isPropertyHidden(component, propertyInfo)) {
            return;
        }

        const value = getProperty(object, propertyInfo.name);
        if (value != undefined && value !== "") {
            if (projectStore.projectTypeTraits.hasFlowSupport) {
                try {
                    checkAssignableExpression(component, value);
                } catch (err) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Invalid assignable expression: ${err}`,
                            getChildOfObject(object, propertyInfo.name)
                        )
                    );
                }
            } else {
                if (!findVariable(projectStore.project, value)) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Variable "${value}" not found`,
                            getChildOfObject(component, propertyInfo.name)
                        )
                    );
                }
            }
        } else if (
            !isPropertyOptional(object, propertyInfo) &&
            (!(object instanceof ProjectEditor.WidgetClass) || object instanceof ProjectEditor.LVGLWidgetClass) &&
            !isPropertyHidden(object, propertyInfo)
        ) {
            messages.push(propertyNotSetMessage(object, propertyInfo.name));
        }
    } else if (isFlowProperty(object, propertyInfo, ["template-literal"])) {
        if (isPropertyHidden(component, propertyInfo)) {
            return;
        }

        const value = getProperty(object, propertyInfo.name);
        if (value != undefined && value !== "") {
            try {
                checkTemplateLiteralExpression(component, value);
            } catch (err) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Invalid template literal: ${err}`,
                        getChildOfObject(object, propertyInfo.name)
                    )
                );
            }
        } else if (
            !isPropertyOptional(object, propertyInfo) &&
            (!(object instanceof ProjectEditor.WidgetClass) || object instanceof ProjectEditor.LVGLWidgetClass) &&
            !isPropertyHidden(object, propertyInfo)
        ) {
            messages.push(propertyNotSetMessage(object, propertyInfo.name));
        }
    }
}
