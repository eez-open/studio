import createEmotion from "@emotion/css/create-instance";

import type { AssetsMap } from "eez-studio-types";

import {
    COMPILED_DASHBOARD_FORMAT_VERSION,
    CompiledDashboard,
    CompiledGlobalVariable,
    CompiledKeyframe,
    CompiledPage,
    CompiledStyle,
    CompiledTheme,
    CompiledWidget
} from "dashboard-runtime/compiled-dashboard";

import {
    getComponentClassName,
    isJavaScriptAction
} from "project-editor/build/standalone-app-check";
import {
    getClass,
    getProperty,
    PropertyType
} from "project-editor/core/object";
import { visitObjects } from "project-editor/core/search";
import {
    getClassInfo,
    getObjectFromStringPath,
    getObjectPathAsString,
    ProjectStore
} from "project-editor/store";
import type { Bitmap } from "project-editor/features/bitmap/bitmap";
import type { Page } from "project-editor/features/page/page";
import { isObjectType } from "project-editor/features/variable/value-type";
import {
    StructureField,
    Variable
} from "project-editor/features/variable/variable";
import {
    getStyleProperty,
    Style
} from "project-editor/features/style/style";
import {
    getProjectWithThemes,
    getThemedColor,
    Theme
} from "project-editor/features/style/theme";
import { Component, Widget } from "project-editor/flow/component";
import type {
    ContainerDashboardWidget,
    GridDashboardWidget,
    ListDashboardWidget,
    SelectDashboardWidget
} from "project-editor/flow/components/widgets/dashboard/containers";
import {
    getStaticProperties,
    IRuntimePropertiesContext,
    RuntimeWidget
} from "project-editor/flow/components/widgets/dashboard/runtime-widget";
import type { TimelineKeyframe } from "project-editor/flow/timeline";
import { findStyle } from "project-editor/project/assets";
import { ProjectEditor } from "project-editor/project-editor-interface";

////////////////////////////////////////////////////////////////////////////////

// Makes the user interface of a dashboard for packages/dashboard-runtime. The
// flow is in the assets, assetsMap is the result of the same build.
export function buildCompiledDashboard(
    projectStore: ProjectStore,
    assetsMap: AssetsMap,
    // the CSS of the dashboards running at the same time must not be mixed
    classNamePrefix: string
): CompiledDashboard {
    return new DashboardBuild(projectStore, assetsMap, classNamePrefix).build();
}

type FlowInAssetsMap = AssetsMap["flows"][number];

class DashboardBuild implements IRuntimePropertiesContext {
    private styles: CompiledStyle[] = [];
    // to use the same compiled style more than once
    private styleIndexes = new Map<string, number>();

    // the named styles first, so the inline styles have priority over them
    private cssStyles: Style[];
    private cssClassNames = new Map<string, string>();

    // by the name used in the compiled dashboard
    private bitmaps = new Map<string, Bitmap>();

    // names of the colors used outside of the CSS
    private colors = new Set<string>();

    private componentTypes: { [name: string]: string } = {};

    private requiredWidgets = new Set<string>();
    private requiredActions = new Set<string>();
    private requiredObjectTypes = new Set<string>();

    constructor(
        private projectStore: ProjectStore,
        private assetsMap: AssetsMap,
        private classNamePrefix: string
    ) {
        this.cssStyles = [];
        projectStore.openProjectsManager.styles.forEach(style =>
            this.addCssStyle(style)
        );

        this.addBitmaps();
    }

    build(): CompiledDashboard {
        const pageFlows = this.assetsMap.flows
            .map(flow => ({
                flow,
                page: getObjectFromStringPath(
                    this.projectStore.project,
                    flow.path
                )
            }))
            .filter(
                ({ page }) => page instanceof ProjectEditor.PageClass
            ) as { flow: FlowInAssetsMap; page: Page }[];

        const pages = pageFlows.map(({ flow, page }) =>
            this.buildPage(flow, page)
        );

        const themes: (Theme | undefined)[] = getProjectWithThemes(
            this.projectStore
        ).themes;

        this.addComponents();
        this.addObjectTypes();

        return {
            formatVersion: COMPILED_DASHBOARD_FORMAT_VERSION,
            globalVariables: this.buildGlobalVariables(),
            componentTypes: this.componentTypes,
            pages,
            styles: this.styles,
            themes: (themes.length > 0 ? themes : [undefined]).map(theme =>
                this.buildTheme(theme, pageFlows)
            ),
            bitmaps: Object.fromEntries(
                [...this.bitmaps].map(([name, bitmap]) => [
                    name,
                    bitmap.imageSrc
                ])
            ),
            requires: {
                widgets: [...this.requiredWidgets].sort(),
                actions: [...this.requiredActions].sort(),
                objectTypes: [...this.requiredObjectTypes].sort()
            }
        };
    }

    ////////////////////////////////////////////////////////////////////////////

    private buildGlobalVariables(): CompiledGlobalVariable[] {
        return this.projectStore.project.allGlobalVariables
            .filter(
                variable => variable.persistent || isObjectType(variable.type)
            )
            .map(variable => ({
                name: variable.fullName,
                description: variable.description,
                type: variable.type,
                globalVariableIndex: this.assetsMap.globalVariables.find(
                    globalVariable => globalVariable.name == variable.fullName
                )!.index,
                persistent: !!variable.persistent
            }));
    }

    private addComponents() {
        for (const flow of this.assetsMap.flows) {
            for (const { path } of flow.components) {
                const component = getObjectFromStringPath(
                    this.projectStore.project,
                    path
                );
                if (!(component instanceof Component)) {
                    continue;
                }

                const type = getComponentType(component);
                if (type != component.type) {
                    this.componentTypes[component.type] = type;
                }

                if (component instanceof Widget) {
                    // also the widgets inside of the widgets not known to the
                    // runtime
                    this.requiredWidgets.add(type);
                } else if (isJavaScriptAction(getClass(component))) {
                    this.requiredActions.add(type);
                }
            }
        }
    }

    private addObjectTypes() {
        for (const project of this.projectStore.openProjectsManager.projects) {
            for (const object of visitObjects(project)) {
                if (
                    object instanceof Variable ||
                    object instanceof StructureField
                ) {
                    const objectType = /object:(\w+)/.exec(object.type);
                    if (objectType) {
                        this.requiredObjectTypes.add(objectType[1]);
                    }
                }
            }
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    private buildPage(flow: FlowInAssetsMap, page: Page): CompiledPage {
        const style = findStyle(ProjectEditor.getProject(page), page.style);

        return {
            flowIndex: flow.flowIndex,
            name: page.name,
            rect: getRect(page),
            scaleToFit: !!page.scaleToFit,
            classNames: style ? this.getClassNames(style) : [],
            widgets: this.buildWidgets(
                flow,
                page.components.filter(
                    component => component instanceof Widget
                ) as Widget[]
            )
        };
    }

    private buildWidgets(flow: FlowInAssetsMap, widgets: Widget[]) {
        return widgets.map(widget => this.buildWidget(flow, widget));
    }

    private buildWidget(flow: FlowInAssetsMap, widget: Widget): CompiledWidget {
        const componentIndex =
            flow.componentIndexes[getObjectPathAsString(widget)];

        const type =
            widget instanceof ProjectEditor.ContainerDashboardWidgetClass &&
            widget.layout == "docking-manager"
                ? "DockingManagerContainer"
                : getComponentType(widget);

        const result: CompiledWidget = {
            type,
            componentIndex,
            rect: getRect(widget),
            styles: {},
            expressions: Object.keys(
                flow.components[componentIndex].propertyIndexes
            ).filter(propertyName => !!getProperty(widget, propertyName)),
            properties: {
                ...getStaticProperties(widget, type),
                ...(widget instanceof RuntimeWidget
                    ? widget.getConvertedProperties(this)
                    : {})
            },
            events: widget.eventHandlers.map(
                eventHandler => eventHandler.eventName
            )
        };

        if (widget.type != type) {
            result.className = widget.type;
        }

        if (widget.resizing) {
            const { pinToEdge, fixSize } = widget.resizing;
            result.resizing = { pinToEdge, fixSize };
        }

        if (widget.timeline.length > 0) {
            result.timeline = widget.timeline.map(buildKeyframe);
        }

        for (const propertyInfo of getClassInfo(widget).properties) {
            if (
                propertyInfo.type == PropertyType.Object &&
                propertyInfo.typeClass == Style
            ) {
                const style = getProperty(widget, propertyInfo.name);
                if (style) {
                    result.styles[propertyInfo.name] = this.buildStyle(
                        propertyInfo.name,
                        style
                    );
                }
            }
        }

        if (type == "ContainerDashboardWidget") {
            result.children = this.buildWidgets(
                flow,
                (widget as ContainerDashboardWidget).widgets
            );
        } else if (type == "SelectDashboardWidget") {
            result.children = this.buildWidgets(
                flow,
                (widget as SelectDashboardWidget).widgets
            );
        } else if (
            type == "ListDashboardWidget" ||
            type == "GridDashboardWidget"
        ) {
            const { itemWidget } = widget as
                | ListDashboardWidget
                | GridDashboardWidget;
            result.children = this.buildWidgets(
                flow,
                itemWidget ? [itemWidget] : []
            );
        }

        return result;
    }

    ////////////////////////////////////////////////////////////////////////////
    // IRuntimePropertiesContext

    getBitmapName(bitmap: Bitmap) {
        for (const [name, namedBitmap] of this.bitmaps) {
            if (namedBitmap == bitmap) {
                return name;
            }
        }
        // the same name is used in another project
        this.bitmaps.set(bitmap.objID, bitmap);
        return bitmap.objID;
    }

    getColorName(color: string | undefined) {
        if (color) {
            this.colors.add(color);
        }
        return color;
    }

    isTypeUsed(type: string) {
        return type in this.assetsMap.typeIndexes;
    }

    ////////////////////////////////////////////////////////////////////////////

    // The flow can select a bitmap by its name, so all of them are added. The
    // main project is the first and it also contains the bitmaps of the imported
    // projects with the prefix.
    private addBitmaps() {
        for (const project of this.projectStore.openProjectsManager.projects) {
            for (const [path, objects] of project._assets.maps["name"]
                .allAssets) {
                if (path.startsWith("bitmaps/") && objects.length == 1) {
                    const name = path.substring("bitmaps/".length);
                    if (!this.bitmaps.has(name)) {
                        this.bitmaps.set(name, objects[0] as Bitmap);
                    }
                }
            }
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    private buildStyle(propertyName: string, style: Style) {
        this.addCssStyle(style);

        const result: CompiledStyle = {
            classNames: this.getClassNames(style)
        };

        if (style.alignHorizontalProperty) {
            result.alignHorizontal = style.alignHorizontalProperty;
        }

        if (style.conditionalStyles && style.conditionalStyles.length > 0) {
            result.conditionalStyles = style.conditionalStyles.map(
                (conditionalStyle, i) => {
                    const namedStyle = findStyle(
                        this.projectStore.project,
                        conditionalStyle.style
                    );
                    return {
                        propertyName: `${propertyName}.conditionalStyles[${i}].condition`,
                        classNames: namedStyle
                            ? this.getClassNames(namedStyle)
                            : []
                    };
                }
            );
        }

        if (style.dynamicCSS) {
            result.dynamicCSSPropertyName = `${propertyName}.dynamicCSS`;
        }

        const key = JSON.stringify(result);
        let styleIndex = this.styleIndexes.get(key);
        if (styleIndex == undefined) {
            styleIndex = this.styles.length;
            this.styles.push(result);
            this.styleIndexes.set(key, styleIndex);
        }
        return styleIndex;
    }

    private addCssStyle(style: Style) {
        if (
            style.cssDeclarations &&
            !this.cssClassNames.has(style.globalClassName)
        ) {
            this.cssClassNames.set(
                style.globalClassName,
                `${this.classNamePrefix}${this.cssStyles.length}`
            );
            this.cssStyles.push(style);
        }
    }

    // with the parent styles
    private getClassNames(style: Style) {
        return style.classNames.map(
            className => this.cssClassNames.get(className)!
        );
    }

    ////////////////////////////////////////////////////////////////////////////

    private buildTheme(
        theme: Theme | undefined,
        pageFlows: { flow: FlowInAssetsMap; page: Page }[]
    ): CompiledTheme {
        const pageBackgroundColors: CompiledTheme["pageBackgroundColors"] = {};
        for (const { flow, page } of pageFlows) {
            const pageStyle = findStyle(
                ProjectEditor.getProject(page),
                page.style || "default"
            );
            // (Style.backgroundColorProperty is a color of the selected theme)
            const color =
                pageStyle &&
                getStyleProperty(pageStyle, "backgroundColor", false);
            if (color) {
                pageBackgroundColors[flow.flowIndex] = getThemedColor(
                    this.projectStore,
                    color,
                    theme
                ).colorValue;
            }
        }

        return {
            name: theme?.name ?? "",
            cssRules: preprocessCss(
                this.cssStyles.map(style => {
                    // repeated to increase the specificity, as in Style.render
                    const selector = `.${this.cssClassNames.get(
                        style.globalClassName
                    )}`.repeat(4);
                    return `${selector} {\n${style.getCssDeclarations(
                        theme
                    )}\n}`;
                })
            ),
            pageBackgroundColors,
            colors: Object.fromEntries(
                [...this.colors].map(color => [
                    color,
                    getThemedColor(this.projectStore, color, theme).colorValue
                ])
            )
        };
    }
}

////////////////////////////////////////////////////////////////////////////////

// The CSS entered in the styles is not a plain CSS (nesting, "&: active"), so it
// must be processed by Emotion, as when the project is rendered in Studio.
function preprocessCss(styles: string[]) {
    const { cache } = createEmotion({ key: "eez-dashboard" });

    const rules: string[] = [];
    const sheet: any = {
        insert: (rule: string) => rules.push(rule)
    };

    styles.forEach((style, i) =>
        cache.insert(
            "",
            { name: `style${i}`, styles: style, next: undefined },
            sheet,
            false
        )
    );

    return rules;
}

////////////////////////////////////////////////////////////////////////////////

function getComponentType(component: Component) {
    return getComponentClassName(getClass(component)) ?? component.type;
}

function getRect(object: {
    left: number;
    top: number;
    width: number;
    height: number;
}) {
    const { left, top, width, height } = object;
    return { left, top, width: width ?? 0, height: height ?? 0 };
}

function buildKeyframe(keyframe: TimelineKeyframe): CompiledKeyframe {
    const result: CompiledKeyframe = {
        start: keyframe.start,
        end: keyframe.end,
        controlPoints: keyframe.controlPointsArray
    };

    for (const propertyName of [
        "left",
        "top",
        "width",
        "height",
        "scaleX",
        "scaleY",
        "rotate",
        "opacity"
    ] as const) {
        const { enabled, value, easingFunction } = keyframe[propertyName];
        if (enabled) {
            result[propertyName] = { value: value!, easingFunction };
        }
    }

    return result;
}
