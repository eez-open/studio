// The style of the dashboard projects. All that a dashboard style can have are its
// properties: the CSS is made from them (dashboard-css.ts). In EEZ-GUI projects a
// state (pressed, ...) is a separate project style, here the states are inside of
// the style, so a style of a widget can also have them.

import { computed, makeObservable, observable } from "mobx";

import { isValid } from "eez-studio-shared/color";

import {
    MOUSE_STATES,
    STYLE_STATE_NAMES,
    StyleStateName,
    StyleTarget,
    WIDGET_WITH_ICON_PROPERTIES
} from "dashboard-runtime/style-targets";

import {
    ClassInfo,
    EezObject,
    eezClassToClassNameMap,
    getClass,
    getKey,
    getParent,
    getProperty,
    IEezObject,
    IMessage,
    InheritedValue,
    MessageType,
    PropertyInfo,
    PropertyProps,
    PropertyType,
    registerClass,
    setParent
} from "project-editor/core/object";
import {
    addObject,
    createObject,
    getChildOfObject,
    getClassInfo,
    getInheritedValue,
    getProjectStore,
    Message,
    propertyNotFoundMessage,
    updateObject
} from "project-editor/store";
import type { IMenuItem } from "project-editor/core/menu";
import {
    getThemedColor,
    type Theme
} from "project-editor/features/style/theme";
import { findBitmap, findStyle } from "project-editor/project/project";
import { makeExpressionProperty } from "project-editor/flow/component";
import type { Widget } from "project-editor/flow/component";
import { checkExpression } from "project-editor/flow/expression";
import type { IFlowContext } from "project-editor/flow/flow-interfaces";
import { ProjectEditor } from "project-editor/project-editor-interface";

import { setStyleIcon } from "dashboard-runtime/view/style-icon";

import {
    CSSContext,
    getCSSDeclarationsOfProperty,
    getStyleRules,
    getStyleTarget,
    setClassName,
    splitCSSValue,
    StyleLooks,
    StyleValues
} from "./dashboard-css";
import { getClassNameForRules } from "./dashboard-style-sheet";
import {
    DASHBOARD_STYLE_SECTIONS,
    DashboardStyleSectionUI,
    DashboardStyleStatesUI,
    previewedStates
} from "./DashboardStyleSectionsUI";
import { selectIcon } from "./IconPicker";
import { convertStyleJs } from "./css-converter";
import {
    type ConditionalStyle,
    conditionalStyleConditionProperty,
    conditionalStylesProperty,
    descriptionProperty,
    nameProperty,
    openCssHelpPage,
    showNewStyleDialog,
    Style,
    tagsProperty,
    useStyleProperty
} from "./style";

////////////////////////////////////////////////////////////////////////////////

function lookProperty(
    name: string,
    type: PropertyType,
    // undefined if there is no such CSS property
    cssAttributeName: string | undefined,
    propertyInfo?: Partial<PropertyInfo>
): PropertyInfo {
    return {
        name,
        type,
        defaultValue: undefined,
        inheritable: true,
        shownInOtherPropertyGridRow: () => true,
        cssAttributeName,
        propertyMenu: (props: PropertyProps) => {
            const menuItems: IMenuItem[] = [];
            if (type == PropertyType.ThemedColor) {
                menuItems.push({
                    label: "Transparent",
                    click: () => props.updateObject({ [name]: "transparent" })
                });
            }
            if (cssAttributeName) {
                menuItems.push({
                    label: "Help",
                    click: () => openCssHelpPage(cssAttributeName)
                });
            }
            return menuItems;
        },
        ...propertyInfo
    };
}

function enumProperty(
    name: string,
    cssAttributeName: string | undefined,
    items: (string | { id: string; label: string })[]
) {
    return lookProperty(name, PropertyType.Enum, cssAttributeName, {
        enumItems: items.map(item =>
            typeof item == "string" ? { id: item } : item
        )
    });
}

function colorProperty(name: string, cssAttributeName: string) {
    return lookProperty(name, PropertyType.ThemedColor, cssAttributeName, {
        referencedObjectCollectionPath: "colors"
    });
}

function bitmapProperty(name: string, cssAttributeName: string) {
    return lookProperty(name, PropertyType.ObjectReference, cssAttributeName, {
        referencedObjectCollectionPath: "bitmaps"
    });
}

function textProperty(name: string, cssAttributeName: string) {
    return lookProperty(name, PropertyType.String, cssAttributeName);
}

function numberProperty(name: string, cssAttributeName: string) {
    return lookProperty(name, PropertyType.Number, cssAttributeName, {
        isOptional: true
    });
}

function booleanProperty(name: string, cssAttributeName: string) {
    return lookProperty(name, PropertyType.Boolean, cssAttributeName, {
        checkboxStyleSwitch: true
    });
}

const FONT_WEIGHTS = [
    "normal",
    "bold",
    "lighter",
    "bolder",
    "100",
    "200",
    "300",
    "400",
    "500",
    "600",
    "700",
    "800",
    "900"
];

const OVERFLOWS = ["visible", "hidden", "auto", "scroll"];

// the properties that a style and its states can have
export const LOOK_PROPERTIES: PropertyInfo[] = [
    textProperty("fontFamily", "font-family"),
    textProperty("fontSize", "font-size"),
    enumProperty("fontWeight", "font-weight", FONT_WEIGHTS),
    enumProperty("fontStyle", "font-style", ["normal", "italic", "oblique"]),
    enumProperty("alignHorizontal", undefined, ["center", "left", "right"]),
    enumProperty("alignVertical", undefined, ["center", "top", "bottom"]),
    enumProperty("direction", "direction", ["ltr", "rtl", "initial", "inherit"]),
    colorProperty("color", "color"),
    textProperty("letterSpacing", "letter-spacing"),
    textProperty("wordSpacing", "word-spacing"),
    textProperty("lineHeight", "line-height"),
    enumProperty("textTransform", "text-transform", [
        "none",
        "uppercase",
        "lowercase",
        "capitalize"
    ]),
    enumProperty("textDecoration", "text-decoration", [
        "none",
        "underline",
        "overline",
        "line-through"
    ]),
    enumProperty("whiteSpace", "white-space", [
        { id: "normal", label: "Wrap" },
        { id: "nowrap", label: "No wrap" },
        { id: "pre", label: "Keep spaces and lines" },
        { id: "pre-wrap", label: "Keep spaces and lines, wrap" },
        { id: "pre-line", label: "Keep lines, wrap" }
    ]),
    booleanProperty("ellipsis", "text-overflow"),
    textProperty("textShadow", "text-shadow"),

    {
        ...textProperty("icon", "content"),
        onSelectTitle: "Select icon...",
        onSelect: async (object: IEezObject) => ({
            icon: await selectIcon(
                getProperty(object, "icon") ||
                    getInheritedValue(object, "icon")?.value
            )
        })
    },
    bitmapProperty("iconImage", "content"),
    enumProperty("iconPosition", undefined, ["left", "right", "top", "bottom"]),
    textProperty("iconSize", "font-size"),
    textProperty("iconWidth", "width"),
    textProperty("iconMargin", "margin"),
    colorProperty("iconColor", "color"),
    textProperty("iconFont", "font-family"),
    enumProperty("iconWeight", "font-weight", FONT_WEIGHTS),

    colorProperty("backgroundColor", "background-color"),
    colorProperty("gradientColor", "gradient/linear-gradient"),
    enumProperty("gradientDirection", "gradient/linear-gradient", [
        "to bottom",
        "to top",
        "to right",
        "to left",
        "to bottom right",
        "to bottom left",
        "to top right",
        "to top left"
    ]),
    bitmapProperty("backgroundImage", "background-image"),
    textProperty("backgroundSize", "background-size"),
    textProperty("backgroundPosition", "background-position"),
    enumProperty("backgroundRepeat", "background-repeat", [
        "no-repeat",
        "repeat",
        "repeat-x",
        "repeat-y",
        "space",
        "round"
    ]),

    textProperty("borderSize", "border-width"),
    textProperty("borderRadius", "border-radius"),
    colorProperty("borderColor", "border-color"),
    textProperty("borderStyle", "border-style"),
    textProperty("focusRingWidth", "outline-width"),
    textProperty("focusRingOffset", "outline-offset"),
    colorProperty("focusRingColor", "outline-color"),
    textProperty("boxShadow", "box-shadow"),

    textProperty("width", "width"),
    textProperty("height", "height"),
    enumProperty("objectFit", "object-fit", [
        "fill",
        "contain",
        "cover",
        "none",
        "scale-down"
    ]),
    textProperty("padding", "padding"),
    textProperty("margin", "margin"),
    enumProperty("overflowX", "overflow-x", OVERFLOWS),
    enumProperty("overflowY", "overflow-y", OVERFLOWS),

    numberProperty("opacity", "opacity"),
    numberProperty("scale", "scale"),
    numberProperty("rotate", "rotate"),
    textProperty("translateX", "translate"),
    textProperty("translateY", "translate"),
    enumProperty("cursor", "cursor", [
        "default",
        "pointer",
        "text",
        "move",
        "grab",
        "crosshair",
        "help",
        "wait",
        "progress",
        "not-allowed",
        "none"
    ]),
    enumProperty("userSelect", "user-select", ["none", "text", "all"]),
    booleanProperty("ignoreMouse", "pointer-events"),

    numberProperty("transitionTime", "transition-duration"),
    enumProperty("animation", undefined, ["none", "blink", "pulse", "rotate"]),
    numberProperty("animationPeriod", "animation-duration"),
    numberProperty("animationSteepness", "animation-timing-function")
];

const BITMAP_PROPERTIES = ["backgroundImage", "iconImage"];

export const LOOK_PROPERTY_NAMES = LOOK_PROPERTIES.map(({ name }) => name);

// a project style can be used for each part, so it can have all the properties
const PROJECT_STYLE_TARGET: StyleTarget = {
    states: {
        checked: "&",
        hover: "&",
        focused: "&",
        pressed: "&",
        disabled: "&"
    },
    properties: [
        ...WIDGET_WITH_ICON_PROPERTIES.filter(name => name != "iconExpression"),
        "width",
        "height",
        "objectFit"
    ]
};

// of the class Style, which already makes them observable
const BASE_LOOK_PROPERTY_NAMES = [
    "alignHorizontal",
    "alignVertical",
    "color",
    "letterSpacing",
    "lineHeight",
    "ellipsis",
    "backgroundColor",
    "backgroundImage",
    "borderSize",
    "borderRadius",
    "borderColor",
    "focusRingWidth",
    "focusRingOffset",
    "focusRingColor",
    "padding",
    "opacity"
];

const observableLookProperties = Object.fromEntries(
    LOOK_PROPERTY_NAMES.map(name => [name, observable])
);

// the values that are set, an empty text is not a value
function getOwnValues(object: IEezObject): StyleValues {
    const values: StyleValues = {};
    for (const name of LOOK_PROPERTY_NAMES) {
        const value = (object as any)[name];
        if (value === undefined || value === null || value === "") {
            continue;
        }
        if (BITMAP_PROPERTIES.includes(name)) {
            const bitmap = findBitmap(ProjectEditor.getProject(object), value);
            if (bitmap?.imageSrc) {
                values[name] = bitmap.imageSrc;
            }
        } else {
            values[name] = value;
        }
    }
    return values;
}

// the properties to copy to another style
function getOwnProperties(object: IEezObject) {
    const values: { [propertyName: string]: any } = {};
    for (const name of LOOK_PROPERTY_NAMES) {
        const value = getProperty(object, name);
        if (value !== undefined) {
            values[name] = value;
        }
    }
    return values;
}

// A style has only one of these, so each hides the others of the base style.
const ICONS = ["icon", "iconImage", "iconExpression"];

function addValues(values: StyleValues, newValues: StyleValues) {
    if (ICONS.some(name => newValues[name] !== undefined)) {
        for (const name of ICONS) {
            values[name] = undefined;
        }
    }
    Object.assign(values, newValues);
}

const sectionProperties: PropertyInfo[] = Object.keys(
    DASHBOARD_STYLE_SECTIONS
).map(name => ({
    name,
    type: PropertyType.Any,
    computed: true,
    skipSearch: true,
    propertyGridRowComponent: DashboardStyleSectionUI,
    hideInDocumentation: "all"
}));

// only of the widgets that can have an icon
const iconExpressionProperty = makeExpressionProperty(
    {
        name: "iconExpression",
        type: PropertyType.MultilineText,
        shownInOtherPropertyGridRow: () => true,
        disabled: (style: DashboardStyle) =>
            !style.editorTarget.properties?.includes("iconExpression")
    },
    "string"
);

// CSS that is not converted (see css-converter.ts), it has no effect
const unconvertedCSSProperty: PropertyInfo = {
    name: "unconvertedCSS",
    displayName: "Not converted CSS",
    type: PropertyType.MultilineText,
    hideInPropertyGrid: (style: DashboardStyle) => !style.unconvertedCSS,
    formText:
        "This CSS has no effect. It could not be converted to the style properties. Delete it when it is no longer needed."
};

////////////////////////////////////////////////////////////////////////////////

function checkLook(object: IEezObject, messages: IMessage[]) {
    const projectStore = getProjectStore(object);

    const checkColor = (propertyName: string, color: string) => {
        const { colorValue } = getThemedColor(projectStore, color);
        if (!isValid(colorValue) && !CSS.supports("color", colorValue)) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    `Invalid color "${color}"`,
                    getChildOfObject(object, propertyName)
                )
            );
        }
    };

    const context = getCSSContext(object);

    for (const { name, type } of LOOK_PROPERTIES) {
        const value = getProperty(object, name);
        if (value === undefined || value === "") {
            continue;
        }

        if (type == PropertyType.ThemedColor) {
            const colors =
                name == "borderColor" ? splitCSSValue(value) : [value];
            colors.forEach(color => checkColor(name, color));
        } else if (type == PropertyType.ObjectReference) {
            if (!findBitmap(ProjectEditor.getProject(object), value)) {
                messages.push(propertyNotFoundMessage(object, name));
            }
        } else if (
            !getCSSDeclarationsOfProperty(name, value, context).every(
                ([cssProperty, cssValue]) =>
                    CSS.supports(cssProperty, cssValue)
            )
        ) {
            // only a warning because it was allowed before, the browser ignores
            // such a value
            messages.push(
                new Message(
                    MessageType.WARNING,
                    `Invalid value "${value}"`,
                    getChildOfObject(object, name)
                )
            );
        }
    }
}

function getCSSContext(object: IEezObject, theme?: Theme): CSSContext {
    const projectStore = getProjectStore(object);
    return {
        getColor: color =>
            getThemedColor(projectStore, color, theme).colorValue
    };
}

// To delete a text is the same as to reset the property.
function removeEmptyTexts(values: any) {
    for (const name of LOOK_PROPERTY_NAMES) {
        if (values[name] === "") {
            values[name] = undefined;
        }
    }
}

// An object shown in the properties panel that is not in the project yet is added
// to the project before its first change, in the same undo step.
function attachStyle(style: DashboardStyle) {
    const widget = getParent(style);
    if (
        widget instanceof ProjectEditor.WidgetClass &&
        getProperty(widget, getKey(style)) != style
    ) {
        updateObject(widget, { [getKey(style)]: style });
    }
}

////////////////////////////////////////////////////////////////////////////////

// The changes of the properties in a state.
export class DashboardStyleState extends EezObject {
    state: StyleStateName;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "state",
                type: PropertyType.Enum,
                enumItems: STYLE_STATE_NAMES.map(id => ({ id })),
                hideInPropertyGrid: true
            },
            ...sectionProperties,
            ...LOOK_PROPERTIES
        ],
        label: (state: DashboardStyleState) => state.state,
        isPropertyMenuSupported: true,
        defaultValue: {},
        getInheritedValue: (state: DashboardStyleState, propertyName) =>
            state.getInheritedValue(propertyName),
        check: checkLook,
        // the state is added to the style with the first change
        updateObjectValueHook: (state: DashboardStyleState, values) => {
            removeEmptyTexts(values);
            const { style } = state;
            if (!style.states.includes(state)) {
                attachStyle(style);
                addObject(style.states, state);
            }
        }
    };

    constructor() {
        super();
        for (const name of LOOK_PROPERTY_NAMES) {
            (this as any)[name] = undefined;
        }
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            state: observable,
            ...observableLookProperties
        });
    }

    get style() {
        return getParent(getParent(this)) as DashboardStyle;
    }

    // the same state of the base styles, then the style without the state
    getInheritedValue(propertyName: string): InheritedValue {
        for (const style of this.style.chain) {
            const state = style.getState(this.state);
            const value =
                state && state != this && getProperty(state, propertyName);
            if (value !== undefined && value !== "") {
                return { value, source: style };
            }
        }
        return this.style.findValue(propertyName);
    }
}

registerClass("DashboardStyleState", DashboardStyleState);

////////////////////////////////////////////////////////////////////////////////

// States not in the project yet, shown in the properties panel.
const newStates = new WeakMap<
    DashboardStyle,
    { [stateName in StyleStateName]?: DashboardStyleState }
>();

// menu of the "Use style" property
function getUseStyleMenu(props: PropertyProps): IMenuItem[] {
    const styles = props.objects as DashboardStyle[];

    if (!styles.some(style => style.hasOwnLook)) {
        return [];
    }

    const projectStore = getProjectStore(styles[0]);

    const combineCommands = (callback: () => void) => {
        projectStore.undoManager.setCombineCommands(true);
        callback();
        projectStore.undoManager.setCombineCommands(false);
    };

    const menuItems: IMenuItem[] = [
        {
            label: "Reset All Modifications",
            click: () =>
                combineCommands(() =>
                    styles.forEach(style => style.resetOwnLook())
                )
        }
    ];

    if (styles.length == 1) {
        const [style] = styles;

        menuItems.push({
            label: "Create New Style",
            click: async () => {
                const name = await showNewStyleDialog(projectStore);
                combineCommands(() => {
                    addObject(
                        projectStore.project.styles,
                        createObject<DashboardStyle>(
                            projectStore,
                            {
                                name,
                                useStyle: style.useStyle,
                                ...getOwnProperties(style),
                                states: style.states.map(state => ({
                                    state: state.state,
                                    ...getOwnProperties(state)
                                })) as DashboardStyleState[]
                            },
                            Style
                        )
                    );
                    style.resetOwnLook();
                    updateObject(style, { useStyle: name });
                });
            }
        });

        const { parentStyle } = style;
        if (parentStyle instanceof DashboardStyle) {
            menuItems.push({
                label: "Update Style",
                click: () =>
                    combineCommands(() => {
                        updateObject(parentStyle, getOwnProperties(style));
                        for (const state of style.states) {
                            updateObject(
                                parentStyle.getStateForEdit(state.state),
                                getOwnProperties(state)
                            );
                        }
                        style.resetOwnLook();
                    })
            });
        }
    }

    return menuItems;
}

// Styles of the parts of the widgets not in the project yet.
const newStyles = new WeakMap<
    IEezObject,
    { [propertyName: string]: DashboardStyle }
>();

export class DashboardStyle extends Style {
    fontFamily?: string;
    fontSize?: string;
    fontWeight?: string;
    fontStyle?: string;
    direction?: string;
    wordSpacing?: string;
    textTransform?: string;
    textDecoration?: string;
    whiteSpace?: string;
    textShadow?: string;

    icon?: string;
    iconExpression?: string;
    iconImage?: string;
    iconPosition?: string;
    iconSize?: string;
    iconWidth?: string;
    iconMargin?: string;
    iconColor?: string;
    iconFont?: string;
    iconWeight?: string;

    gradientColor?: string;
    gradientDirection?: string;
    backgroundSize?: string;
    backgroundPosition?: string;
    backgroundRepeat?: string;

    borderStyle?: string;
    boxShadow?: string;

    width?: string;
    height?: string;
    objectFit?: string;
    margin?: string;
    overflowX?: string;
    overflowY?: string;

    scale?: number;
    rotate?: number;
    translateX?: string;
    translateY?: string;
    cursor?: string;
    userSelect?: string;
    ignoreMouse?: boolean;

    transitionTime?: number;
    animation?: string;
    animationPeriod?: number;
    animationSteepness?: number;

    states: DashboardStyleState[];

    unconvertedCSS?: string;

    constructor() {
        super();

        makeObservable(this, {
            chain: computed,
            ownValues: computed,
            className: computed,
            conditionalClassNames: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            ...Object.fromEntries(
                LOOK_PROPERTY_NAMES.filter(
                    name => !BASE_LOOK_PROPERTY_NAMES.includes(name)
                ).map(name => [name, observable])
            ),
            iconExpression: observable,
            states: observable,
            unconvertedCSS: observable
        });
    }

    static classInfo: ClassInfo = {
        ...Style.classInfo,
        parentClassInfo: Style.classInfo,
        properties: [
            nameProperty,
            tagsProperty,
            descriptionProperty,
            {
                ...useStyleProperty,
                displayName: "Use style",
                disabled: undefined,
                propertyMenu: getUseStyleMenu
            },
            unconvertedCSSProperty,
            {
                name: "statesUI",
                type: PropertyType.Any,
                computed: true,
                skipSearch: true,
                propertyGridRowComponent: DashboardStyleStatesUI,
                hideInDocumentation: "all"
            },
            ...sectionProperties,
            ...LOOK_PROPERTIES,
            iconExpressionProperty,
            conditionalStylesProperty,
            {
                name: "states",
                type: PropertyType.Array,
                typeClass: DashboardStyleState,
                hideInPropertyGrid: true,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: []
            },
            {
                name: "childStyles",
                type: PropertyType.Array,
                typeClass: Style,
                hideInPropertyGrid: true
            }
        ],
        beforeLoadHook: (style: DashboardStyle, jsObject: any, project) => {
            Style.classInfo.beforeLoadHook!(style, jsObject, project);
            // Here are only the styles that are not in a project file: pasted, or
            // from an older version of Studio. The project is converted in the
            // fromJsHook of the feature.
            convertStyleJs(jsObject);
        },
        findPastePlaceInside: (style: DashboardStyle) => style.childStyles,
        getInheritedValue: (style: DashboardStyle, propertyName) =>
            style.findValue(propertyName),
        check: (style: DashboardStyle, messages) => {
            checkLook(style, messages);
            style.check(messages);
        },
        // the style of a part is added to the widget with the first change
        updateObjectValueHook: (style: DashboardStyle, values) => {
            removeEmptyTexts(values);
            attachStyle(style);
        },
        sortedTreeParent: undefined
    };

    ////////////////////////////////////////////////////////////////////////////

    // this style and its base styles
    get chain(): DashboardStyle[] {
        const chain: DashboardStyle[] = [];
        for (
            let style: Style | undefined = this;
            style instanceof DashboardStyle && !chain.includes(style);
            style = style.parentStyle
        ) {
            chain.push(style);
        }
        return chain;
    }

    get ownValues() {
        const values = getOwnValues(this);
        if (this.iconExpression) {
            values.iconExpression = true;
        }
        return values;
    }

    findValue(propertyName: string): InheritedValue {
        for (const style of this.chain) {
            const value = getProperty(style, propertyName);
            if (value !== undefined && value !== "") {
                return { value, source: style };
            }
        }
        return { value: undefined, source: undefined };
    }

    getState(stateName: StyleStateName) {
        return this.states.find(state => state.state == stateName);
    }

    // The state for the properties panel. If the style doesn't have it, it is
    // created, but not added to the style until it is changed.
    getStateForEdit(stateName: StyleStateName) {
        const state = this.getState(stateName);
        if (state) {
            return state;
        }

        let states = newStates.get(this);
        if (!states) {
            states = {};
            newStates.set(this, states);
        }

        let newState = states[stateName];
        if (!newState) {
            newState = createObject<DashboardStyleState>(
                getProjectStore(this),
                { state: stateName },
                DashboardStyleState
            );
            setParent(newState, this.states);
            states[stateName] = newState;
        }
        return newState;
    }

    hasOwnState(stateName: StyleStateName) {
        const state = this.getState(stateName);
        return !!state && Object.keys(getOwnValues(state)).length > 0;
    }

    get hasOwnLook() {
        return (
            Object.keys(this.ownValues).length > 0 ||
            STYLE_STATE_NAMES.some(name => this.hasOwnState(name))
        );
    }

    get isEmpty() {
        return (
            !this.useStyle &&
            !this.hasOwnLook &&
            !this.conditionalStyles?.length
        );
    }

    resetOwnLook() {
        const values = Object.fromEntries(
            LOOK_PROPERTY_NAMES.map(name => [name, undefined])
        );
        updateObject(this, values);
        for (const state of this.states) {
            updateObject(state, { ...values });
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // CSS

    // undefined for a project style
    private get widget(): Widget | undefined {
        const parent = getParent(this);
        return parent instanceof ProjectEditor.WidgetClass
            ? parent
            : undefined;
    }

    get target(): StyleTarget {
        const { widget } = this;
        return getStyleTarget(
            widget && eezClassToClassNameMap.get(getClass(widget)),
            widget ? getKey(this) : "style"
        );
    }

    // what can be changed in the properties panel
    get editorTarget() {
        return this.widget ? this.target : PROJECT_STYLE_TARGET;
    }

    private getLooks(excludedStyles: DashboardStyle[] = []): StyleLooks {
        const looks: StyleLooks = { normal: {}, states: {} };
        for (const style of [...this.chain].reverse()) {
            if (excludedStyles.includes(style)) {
                continue;
            }
            addValues(looks.normal, style.ownValues);
            for (const state of style.states) {
                addValues(
                    (looks.states[state.state] ??= {}),
                    getOwnValues(state)
                );
            }
        }
        return looks;
    }

    // colors are of the selected theme, if it is not given
    getRules(theme?: Theme) {
        return getStyleRules(
            this.getLooks(),
            this.target,
            getCSSContext(this, theme)
        );
    }

    // of the style and of the style shown on the same element
    get allConditionalStyles(): {
        propertyName: string;
        conditionalStyle: ConditionalStyle;
    }[] {
        const { replaces } = this.target;
        const replacedStyle: Style | undefined =
            replaces && getProperty(getParent(this), replaces);
        return [replacedStyle, this].flatMap(
            style =>
                style?.conditionalStyles?.map((conditionalStyle, i) => ({
                    propertyName: `${getKey(style)}.${
                        conditionalStylesProperty.name
                    }[${i}].${conditionalStyleConditionProperty.name}`,
                    conditionalStyle
                })) ?? []
        );
    }

    // Only what is different from this style. The properties that the conditional
    // style has from a base style common to both styles are not used.
    getConditionalRules(conditionalStyleName: string, theme?: Theme) {
        const conditionalStyle = findStyle(
            ProjectEditor.getProject(this),
            conditionalStyleName
        );
        if (!(conditionalStyle instanceof DashboardStyle)) {
            return [];
        }
        return getStyleRules(
            this.getLooks(),
            this.target,
            getCSSContext(this, theme),
            conditionalStyle.getLooks(
                this.chain.filter(style => style != conditionalStyle)
            )
        );
    }

    // empty if there is nothing to show
    get className(): string {
        return this.getClassNameForTarget(this.target);
    }

    // for the preview in the Styles panel, where the style can have an icon
    get previewClassName(): string {
        return this.getClassNameForTarget({
            states: MOUSE_STATES,
            properties: WIDGET_WITH_ICON_PROPERTIES
        });
    }

    private getClassNameForTarget(target: StyleTarget) {
        const looks = this.getLooks();
        const stateName = this.previewedState;
        return getClassNameForRules(
            getStyleRules(
                stateName
                    ? {
                          normal: {
                              ...looks.normal,
                              ...looks.states[stateName]
                          },
                          states: {}
                      }
                    : looks,
                target,
                getCSSContext(this)
            )
        );
    }

    private get previewedState() {
        return getProjectStore(this).runtime
            ? undefined
            : previewedStates.get(this);
    }

    get conditionalClassNames(): { propertyName: string; className: string }[] {
        return this.allConditionalStyles.map(
            ({ propertyName, conditionalStyle }) => ({
                propertyName,
                className: getClassNameForRules(
                    this.getConditionalRules(conditionalStyle.style)
                )
            })
        );
    }

    // Class names of the element. If the icon is an expression, it is set in the
    // outer element of the widget.
    getClassNames(flowContext: IFlowContext, element?: HTMLElement) {
        const { widget } = this;
        if (!widget) {
            return this.className;
        }

        const evalProperty = (propertyName: string) =>
            ProjectEditor.evalProperty(flowContext, widget, propertyName);

        if (this.iconExpression && element) {
            setStyleIcon(
                element,
                evalProperty(`${getKey(this)}.iconExpression`),
                name =>
                    findBitmap(ProjectEditor.getProject(this), name)?.imageSrc
            );
        }

        return [
            this.className,
            ...this.conditionalClassNames
                .filter(({ propertyName }) => evalProperty(propertyName))
                .map(({ className }) => className)
        ]
            .filter(className => className)
            .join(" ");
    }

    // shown in the properties panel
    get cssPreview() {
        return setClassName(this.getRules(), "style").join("\n");
    }

    ////////////////////////////////////////////////////////////////////////////

    private check(messages: IMessage[]) {
        if (
            this.useStyle &&
            !findStyle(getProjectStore(this).project, this.useStyle)
        ) {
            messages.push(propertyNotFoundMessage(this, "useStyle"));
        }

        if (this.iconExpression && this.widget) {
            try {
                checkExpression(this.widget, this.iconExpression);
            } catch (err) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Invalid icon expression: ${err}`,
                        getChildOfObject(this, "iconExpression")
                    )
                );
            }
        }

        if (this.unconvertedCSS) {
            messages.push(
                new Message(
                    MessageType.WARNING,
                    "CSS is no longer supported and a part of it could not be converted to the style properties",
                    getChildOfObject(this, "unconvertedCSS")
                )
            );
        }
    }

    // Styles of the parts of the widgets don't exist until they are changed. This
    // returns an object for the properties panel.
    static getStyleForEdit(
        object: IEezObject,
        propertyName: string
    ): DashboardStyle {
        const style = getProperty(object, propertyName);
        if (style) {
            return style;
        }

        let styles = newStyles.get(object);
        if (!styles) {
            styles = {};
            newStyles.set(object, styles);
        }

        let newStyle = styles[propertyName];
        if (!newStyle) {
            newStyle = createObject<DashboardStyle>(
                getProjectStore(object),
                {},
                Style,
                propertyName
            );
            setParent(newStyle, object);
            styles[propertyName] = newStyle;
        }
        return newStyle;
    }

    // expressions in the styles of the widget
    static getFlowProperties(widget: Widget) {
        const flowProperties: PropertyInfo[] = [];
        for (const { type, typeClass, name } of getClassInfo(widget)
            .properties) {
            if (type != PropertyType.Object || typeClass != Style) {
                continue;
            }

            const style = getProperty(widget, name);
            if (!(style instanceof DashboardStyle)) {
                continue;
            }

            style.conditionalStyles?.forEach((_, i) =>
                flowProperties.push({
                    ...conditionalStyleConditionProperty,
                    name: `${name}.${conditionalStylesProperty.name}[${i}].${conditionalStyleConditionProperty.name}`
                })
            );

            if (style.iconExpression) {
                flowProperties.push({
                    ...iconExpressionProperty,
                    name: `${name}.iconExpression`,
                    // (here it is a property of the widget)
                    disabled: undefined
                });
            }
        }
        return flowProperties;
    }
}

registerClass("DashboardStyle", DashboardStyle);
