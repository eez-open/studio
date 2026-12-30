import React from "react";
import { observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { humanize } from "eez-studio-shared/string";
import { Icon } from "eez-studio-ui/icon";

import {
    STYLE_STATE_NAMES,
    type StyleStateName,
    WIDGET_PROPERTIES
} from "dashboard-runtime/style-targets";

import {
    findPropertyByNameInClassInfo,
    getClassInfo,
    getProperty,
    IEezObject,
    PropertyProps
} from "project-editor/core/object";
import { getProjectStore, updateObject } from "project-editor/store";
import { Property } from "project-editor/ui-components/PropertyGrid/Property";
import { ThemedColorInput } from "project-editor/ui-components/PropertyGrid/ThemedColorInput";
import { groupCollapsedStore } from "project-editor/ui-components/PropertyGrid/GroupCollapsedStore";
import { getPropertyValue } from "project-editor/ui-components/PropertyGrid/utils";

import type { DashboardStyle } from "./dashboard-style";
import { splitCSSValue } from "./dashboard-css";
import {
    IStyleField,
    IStyleSection,
    SideNumberInput,
    StyleSectionRow
} from "./StyleSectionsUI";

////////////////////////////////////////////////////////////////////////////////

// The properties of the dashboard styles are shown in sections, for the selected
// state of the style.

function sides(name: string): IStyleField {
    return { name, kind: "sides", hasUnits: true };
}

// the icon is a character of the icon font
function IconEditor(props: PropertyProps) {
    return (
        <div className="EezStudio_DashboardStyleIcon">
            <Property {...props} />
        </div>
    );
}

// the name of the section property in the DashboardStyle class -> the section
export const DASHBOARD_STYLE_SECTIONS: { [name: string]: IStyleSection } = {
    dashboardTextSection: {
        title: "Text",
        rows: [
            { label: "Font", fields: [{ name: "fontFamily" }] },
            { label: "Size", fields: [{ name: "fontSize" }] },
            { label: "Weight", fields: [{ name: "fontWeight" }] },
            { label: "Style", fields: [{ name: "fontStyle" }] },
            { label: "Color", fields: [{ name: "color" }] },
            {
                label: "Align",
                fields: [
                    { name: "alignHorizontal", kind: "alignHorizontal" },
                    { name: "alignVertical", kind: "alignVertical" }
                ]
            },
            {
                label: "Spacing",
                fields: [
                    {
                        name: "letterSpacing",
                        label: "Letter",
                        title: "Letter spacing"
                    },
                    {
                        name: "wordSpacing",
                        label: "Word",
                        title: "Word spacing"
                    }
                ]
            },
            { label: "Line height", fields: [{ name: "lineHeight" }] },
            { label: "Transform", fields: [{ name: "textTransform" }] },
            { label: "Decoration", fields: [{ name: "textDecoration" }] },
            {
                label: "Shadow",
                fields: [{ name: "textShadow", editor: getShadowsEditor() }]
            },
            { label: "White space", fields: [{ name: "whiteSpace" }] },
            { label: "Ellipsis", fields: [{ name: "ellipsis" }] },
            { label: "Direction", fields: [{ name: "direction" }] }
        ]
    },
    dashboardIconSection: {
        title: "Icon",
        rows: [
            { label: "Icon", fields: [{ name: "icon", editor: IconEditor }] },
            { label: "Image", fields: [{ name: "iconImage" }] },
            { label: "Expression", fields: [{ name: "iconExpression" }] },
            { label: "Position", fields: [{ name: "iconPosition" }] },
            {
                label: "Size",
                fields: [
                    { name: "iconSize", title: "Icon size" },
                    {
                        name: "iconWidth",
                        label: "Width",
                        title: "Width of the place for the icon, to align the texts of more buttons"
                    }
                ]
            },
            { label: "Margin", fields: [sides("iconMargin")] },
            { label: "Color", fields: [{ name: "iconColor" }] },
            { label: "Font", fields: [{ name: "iconFont" }] },
            { label: "Weight", fields: [{ name: "iconWeight" }] }
        ]
    },
    dashboardBackgroundSection: {
        title: "Background",
        rows: [
            { label: "Color", fields: [{ name: "backgroundColor" }] },
            {
                label: "Gradient",
                fields: [
                    {
                        name: "gradientColor",
                        title: "Second color, the first one is the background color"
                    },
                    { name: "gradientDirection", title: "Gradient direction" }
                ]
            },
            { label: "Image", fields: [{ name: "backgroundImage" }] },
            {
                label: "Image size",
                fields: [{ name: "backgroundSize" }]
            },
            {
                label: "Image position",
                fields: [{ name: "backgroundPosition" }]
            },
            {
                label: "Image repeat",
                fields: [{ name: "backgroundRepeat" }]
            }
        ]
    },
    dashboardBorderSection: {
        title: "Border",
        rows: [
            { label: "Size", fields: [sides("borderSize")] },
            {
                label: "Style",
                fields: [{ name: "borderStyle", kind: "borderStyleSides" }]
            },
            {
                label: "Color",
                fields: [{ name: "borderColor", kind: "colorSides" }]
            },
            {
                label: "Radius",
                fields: [
                    { name: "borderRadius", kind: "corners", hasUnits: true }
                ]
            },
            {
                label: "Box shadow",
                fields: [{ name: "boxShadow", editor: getShadowsEditor() }]
            },
            {
                label: "Focus ring",
                fields: [
                    { name: "focusRingWidth", label: "Width" },
                    { name: "focusRingOffset", label: "Offset" }
                ]
            },
            { label: "Ring color", fields: [{ name: "focusRingColor" }] }
        ]
    },
    dashboardLayoutSection: {
        title: "Layout",
        rows: [
            {
                label: "Size",
                fields: [
                    { name: "width", label: "W", title: "Width" },
                    { name: "height", label: "H", title: "Height" }
                ]
            },
            {
                label: "Image fit",
                fields: [
                    {
                        name: "objectFit",
                        title: "How the image fills its size"
                    }
                ]
            },
            { label: "Padding", fields: [sides("padding")] },
            { label: "Margin", fields: [sides("margin")] },
            {
                label: "Overflow",
                fields: [
                    { name: "overflowX", label: "X", title: "Overflow X" },
                    { name: "overflowY", label: "Y", title: "Overflow Y" }
                ]
            }
        ]
    },
    dashboardEffectsSection: {
        title: "Effects",
        rows: [
            { label: "Opacity", fields: [{ name: "opacity" }] },
            {
                label: "Move",
                fields: [
                    { name: "translateX", label: "X", title: "Move by X" },
                    { name: "translateY", label: "Y", title: "Move by Y" }
                ]
            },
            { label: "Scale", fields: [{ name: "scale" }] },
            {
                label: "Rotate",
                fields: [{ name: "rotate", title: "Degrees" }]
            },
            { label: "Mouse cursor", fields: [{ name: "cursor" }] },
            {
                label: "Select text",
                fields: [
                    {
                        name: "userSelect",
                        title: "How the text can be selected with the mouse"
                    }
                ]
            },
            {
                label: "Ignore mouse",
                fields: [
                    {
                        name: "ignoreMouse",
                        title: "The widget doesn't react to the mouse, a click goes to the widget below"
                    }
                ]
            }
        ]
    },
    dashboardAnimationSection: {
        title: "Animation",
        rows: [
            {
                label: "Transition",
                fields: [
                    {
                        name: "transitionTime",
                        title: "Duration of the change to another state, in seconds"
                    }
                ]
            },
            { label: "Animation", fields: [{ name: "animation" }] },
            {
                label: "Period",
                fields: [
                    {
                        name: "animationPeriod",
                        title: "Duration of one cycle, in seconds"
                    }
                ]
            },
            {
                label: "Steepness",
                fields: [
                    {
                        name: "animationSteepness",
                        title: "Of the blinking, from 0 (gradually) to 100 (visible or not)"
                    }
                ]
            }
        ]
    }
};

////////////////////////////////////////////////////////////////////////////////

// States selected in the properties panel, the page editor shows the widgets in
// the selected state.
export const previewedStates = observable.map<DashboardStyle, StyleStateName>(
    undefined,
    { deep: false }
);

function getSelectedState(props: PropertyProps) {
    return previewedStates.get(props.objects[0] as DashboardStyle);
}

function selectState(styles: IEezObject[], stateName?: StyleStateName) {
    runInAction(() => {
        for (const style of styles as DashboardStyle[]) {
            if (stateName) {
                previewedStates.set(style, stateName);
            } else {
                previewedStates.delete(style);
            }
        }
    });
}

// the buttons to select the state, above the sections
export const DashboardStyleStatesUI = observer(
    class DashboardStyleStatesUI extends React.Component<PropertyProps> {
        componentDidUpdate({ objects }: PropertyProps) {
            // the objects are always in a new array
            const removed = objects.filter(
                object => !this.props.objects.includes(object)
            );
            if (removed.length > 0) {
                selectState(objects);
            }
        }

        componentWillUnmount() {
            selectState(this.props.objects);
        }

        render() {
            const styles = this.props.objects as DashboardStyle[];

            const stateNames = STYLE_STATE_NAMES.filter(stateName =>
                styles.every(style => style.editorTarget.states[stateName])
            );

            if (stateNames.length == 0) {
                return null;
            }

            const selectedState = getSelectedState(this.props);

            return (
                <div className="EezStudio_DashboardStyleStates">
                    {[undefined, ...stateNames].map(stateName => {
                        const isModified =
                            stateName &&
                            styles.some(style => style.hasOwnState(stateName));
                        return (
                            <button
                                key={stateName ?? "normal"}
                                type="button"
                                className={classNames(
                                    "btn btn-sm btn-outline-secondary",
                                    {
                                        active: selectedState == stateName,
                                        modified: isModified
                                    }
                                )}
                                title={
                                    stateName
                                        ? `Properties changed in the state "${stateName}"`
                                        : "Properties in all the states"
                                }
                                onClick={() => selectState(styles, stateName)}
                            >
                                {humanize(stateName ?? "normal")}
                            </button>
                        );
                    })}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const DashboardStyleSectionUI = observer(
    class DashboardStyleSectionUI extends React.Component<PropertyProps> {
        get styles() {
            return this.props.objects as DashboardStyle[];
        }

        // the styles or their states
        get objects(): IEezObject[] {
            const stateName = getSelectedState(this.props);
            return stateName
                ? this.styles.map(style => style.getStateForEdit(stateName))
                : this.styles;
        }

        updateObject = (values: Object) => {
            const { undoManager } = getProjectStore(this.styles[0]);

            const closeCombineCommands = !undoManager.combineCommands;
            if (closeCombineCommands) {
                undoManager.setCombineCommands(true);
            }

            for (const object of this.objects) {
                updateObject(object, { ...values });
            }

            if (closeCombineCommands) {
                undoManager.setCombineCommands(false);
            }
        };

        render() {
            const { name } = this.props.propertyInfo;
            const { title, rows } = DASHBOARD_STYLE_SECTIONS[name];

            const objects = this.objects;
            const classInfo = getClassInfo(objects[0]);

            const getPropertyInfo = (name: string) =>
                findPropertyByNameInClassInfo(classInfo, name)!;

            const visibleRows = rows
                .map(row => ({
                    ...row,
                    fields: row.fields.filter(
                        ({ name }) =>
                            getPropertyInfo(name) &&
                            this.styles.every(style =>
                                (
                                    style.editorTarget.properties ??
                                    WIDGET_PROPERTIES
                                ).includes(name)
                            )
                    )
                }))
                .filter(row => row.fields.length > 0);

            if (visibleRows.length == 0) {
                return null;
            }

            const group = { id: name, title };
            const isCollapsed = groupCollapsedStore.isCollapsed(group);

            const numModifications = visibleRows
                .flatMap(row => row.fields)
                .filter(({ name }) =>
                    objects.some(
                        object => getProperty(object, name) !== undefined
                    )
                ).length;

            return (
                <div className="EezStudio_StyleSection EezStudio_DashboardStyleSection">
                    <div
                        className="EezStudio_StyleSection_Title"
                        onClick={() => groupCollapsedStore.toggleColapsed(group)}
                    >
                        <Icon
                            icon={
                                isCollapsed
                                    ? "material:keyboard_arrow_right"
                                    : "material:keyboard_arrow_down"
                            }
                            size={16}
                        />
                        {title}
                        {numModifications > 0 && ` (${numModifications})`}
                    </div>
                    {!isCollapsed &&
                        visibleRows.map(row => (
                            <StyleSectionRow
                                key={row.label}
                                {...this.props}
                                objects={objects}
                                updateObject={this.updateObject}
                                row={row}
                                getPropertyInfo={getPropertyInfo}
                            />
                        ))}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// Text and box shadows: "1px 2px 3px 4px red inset, ...". The spread and "inset"
// are only in a box shadow.

interface Shadow {
    // offset X, offset Y, blur and spread
    sizes: string[];
    color: string;
    inset: boolean;
}

function parseShadows(value: any): Shadow[] {
    if (typeof value != "string" || value.trim() == "none") {
        return [];
    }
    return splitCSSValue(value, ",").map(shadow => {
        const parts = splitCSSValue(shadow);
        const isSize = (part: string) => /^([+-]?[\d.]|calc\()/.test(part);
        return {
            sizes: parts.filter(isSize),
            color:
                parts.find(part => !isSize(part) && part != "inset") ?? "black",
            inset: parts.includes("inset")
        };
    });
}

function formatShadows(shadows: Shadow[]) {
    if (shadows.length == 0) {
        return undefined;
    }
    return shadows
        .map(({ sizes, color, inset }) =>
            [
                ...sizes.map(size => size.trim() || "0"),
                color,
                ...(inset ? ["inset"] : [])
            ].join(" ")
        )
        .join(", ");
}

const SHADOW_SIZES = [
    { label: "X", title: "Offset X" },
    { label: "Y", title: "Offset Y" },
    { label: "B", title: "Blur" },
    { label: "S", title: "Spread" }
];

// (a function because it is used above, before the class is defined)
function getShadowsEditor() {
    return (props: PropertyProps) => <ShadowsEditor {...props} />;
}

const ShadowsEditor = observer(
    class ShadowsEditor extends React.Component<PropertyProps> {
        render() {
            const { propertyInfo, objects, readOnly } = this.props;

            const shadows = parseShadows(
                getPropertyValue(objects, propertyInfo)?.value
            );

            const isBoxShadow = propertyInfo.name == "boxShadow";
            const sizes = SHADOW_SIZES.slice(0, isBoxShadow ? 4 : 3);

            const setShadows = (shadows: Shadow[]) =>
                this.props.updateObject({
                    [propertyInfo.name]: formatShadows(shadows)
                });

            const changeShadow = (index: number, change: Partial<Shadow>) =>
                setShadows(
                    shadows.map((shadow, i) =>
                        i == index ? { ...shadow, ...change } : shadow
                    )
                );

            return (
                <div className="EezStudio_ShadowsEditor">
                    <div className="EezStudio_ShadowsEditor_Text">
                        <Property {...this.props} />
                        {!readOnly && (
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary"
                                title="Add shadow"
                                onClick={() =>
                                    setShadows([
                                        ...shadows,
                                        {
                                            sizes: ["0", "1px", "3px"],
                                            color: "rgba(0,0,0,0.4)",
                                            inset: false
                                        }
                                    ])
                                }
                            >
                                <Icon icon="material:add" size={16} />
                            </button>
                        )}
                    </div>
                    {shadows.map((shadow, index) => (
                        <div
                            key={index}
                            className="EezStudio_ShadowsEditor_Shadow"
                        >
                            {sizes.map(({ label, title }, i) => (
                                <label key={label} title={title}>
                                    {label}
                                    <SideNumberInput
                                        value={shadow.sizes[i] ?? "0"}
                                        onChange={value => {
                                            const sizes = [...shadow.sizes];
                                            while (sizes.length < i) {
                                                sizes.push("0");
                                            }
                                            sizes[i] = value;
                                            changeShadow(index, { sizes });
                                        }}
                                        readOnly={readOnly}
                                        hasUnits={true}
                                    />
                                </label>
                            ))}
                            <div className="EezStudio_ShadowsEditor_Color">
                                <ThemedColorInput
                                    value={shadow.color}
                                    onChange={color =>
                                        changeShadow(index, { color })
                                    }
                                    readOnly={readOnly}
                                />
                                {isBoxShadow && (
                                    <label title="Inside of the box">
                                        <input
                                            type="checkbox"
                                            className="form-check-input"
                                            checked={shadow.inset}
                                            disabled={readOnly}
                                            onChange={event =>
                                                changeShadow(index, {
                                                    inset: event.target.checked
                                                })
                                            }
                                        />
                                        Inset
                                    </label>
                                )}
                                {!readOnly && (
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary"
                                        title="Remove shadow"
                                        onClick={() =>
                                            setShadows(
                                                shadows.filter(
                                                    (_, i) => i != index
                                                )
                                            )
                                        }
                                    >
                                        <Icon
                                            icon="material:delete"
                                            size={16}
                                        />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            );
        }
    }
);
