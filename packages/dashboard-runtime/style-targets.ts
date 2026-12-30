// Which elements of a widget have a style and how their states are selected.
// Studio uses this to make the CSS from the properties of the styles
// (project-editor/features/style/dashboard-css.ts). It is here because it must be
// changed together with the HTML of the widgets.

export const STYLE_STATE_NAMES = [
    "checked",
    "hover",
    "focused",
    "pressed",
    "disabled"
] as const;

// if there are more states at the same time the last one has priority
export type StyleStateName = (typeof STYLE_STATE_NAMES)[number];

// Values of the style properties that are set, prepared for CSS: with "px" and
// with the colors of the theme.
export type StyleLook = { [propertyName: string]: string | undefined };

export type StyleStateSelectors = {
    [stateName in StyleStateName]?: string;
};

export interface StyleTarget {
    // "&" is the element that has the class of the style, which is the default
    selector?: string;

    // They replace "&" in the selector. A state that is not here is not possible.
    // Everything except "&" must be inside of :where(), because the priority of
    // the states is defined by the specificity.
    states: StyleStateSelectors;

    // There are more such elements in the widget, each with its own state. Then
    // the states are added at the end of the selector.
    isItem?: boolean;

    // properties that have effect, by default all except those of the parts
    properties?: string[];

    // the alignment is that of a text, instead of a flexbox
    isText?: boolean;

    // Properties stored also in the CSS variables of "&", for the other parts.
    variables?: { [propertyName: string]: string };

    // instead of the usual CSS properties
    getCSS?: (look: StyleLook) => { [cssProperty: string]: string | undefined };

    // Another style shown on the same element, its conditional styles are used
    // for this one too.
    replaces?: string;
}

////////////////////////////////////////////////////////////////////////////////

// the element with the class is an input or a button
export const ELEMENT_STATES: StyleStateSelectors = {
    checked: "&:where(:checked)",
    hover: "&:where(:hover)",
    focused: "&:where(:focus)",
    pressed: "&:where(:active)",
    disabled: "&:where(:disabled)"
};

// the input is inside of the element with the class
export const PARENT_STATES: StyleStateSelectors = {
    checked: "&:where(:has(> input:checked))",
    hover: "&:where(:hover)",
    focused: "&:where(:focus-within)",
    pressed: "&:where(:active)",
    disabled: "&:where(:has(> :disabled))"
};

// the element with the class is after the input
export const SIBLING_STATES: StyleStateSelectors = {
    checked: ":where(input:checked) ~ &",
    hover: ":where(:hover) > &",
    focused: ":where(input:focus) ~ &",
    pressed: ":where(:active) > &",
    disabled: ":where(input:disabled) ~ &"
};

export const MOUSE_STATES: StyleStateSelectors = {
    hover: "&:where(:hover)",
    pressed: "&:where(:active)"
};

// of the parent of the element with the class
export const PARENT_MOUSE_STATES: StyleStateSelectors = {
    hover: ":where(:hover) > &",
    pressed: ":where(:active) > &"
};

function withoutChecked({ checked, ...states }: StyleStateSelectors) {
    return states;
}

// without a value that can be checked
export const INPUT_STATES = withoutChecked(ELEMENT_STATES);
export const INPUT_PARENT_STATES = withoutChecked(PARENT_STATES);

////////////////////////////////////////////////////////////////////////////////

const FONT_PROPERTIES = [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "color",
    "letterSpacing",
    "wordSpacing",
    "lineHeight",
    "textTransform",
    "textDecoration",
    "textShadow"
];

const ICON_PROPERTIES = [
    "icon",
    "iconImage",
    "iconExpression",
    "iconPosition",
    "iconSize",
    "iconWidth",
    "iconMargin",
    "iconColor",
    "iconFont",
    "iconWeight"
];

const BOX_PROPERTIES = [
    "backgroundColor",
    "gradientColor",
    "gradientDirection",
    "backgroundImage",
    "backgroundSize",
    "backgroundPosition",
    "backgroundRepeat",
    "borderSize",
    "borderStyle",
    "borderColor",
    "borderRadius",
    "boxShadow",
    "padding",
    "opacity",
    "cursor",
    "transitionTime"
];

const FOCUS_RING_PROPERTIES = [
    "focusRingWidth",
    "focusRingOffset",
    "focusRingColor"
];

const TRANSFORM_PROPERTIES = ["scale", "rotate", "translateX", "translateY"];

// the default of StyleTarget.properties
export const WIDGET_PROPERTIES = [
    ...FONT_PROPERTIES,
    "whiteSpace",
    "ellipsis",
    "direction",
    "alignHorizontal",
    "alignVertical",
    ...BOX_PROPERTIES,
    ...FOCUS_RING_PROPERTIES,
    ...TRANSFORM_PROPERTIES,
    "margin",
    "overflowX",
    "overflowY",
    "userSelect",
    "ignoreMouse",
    "animation",
    "animationPeriod",
    "animationSteepness"
];

export const WIDGET_WITH_ICON_PROPERTIES = [
    ...WIDGET_PROPERTIES,
    ...ICON_PROPERTIES
];

// only of the parts, because the size of a widget is not in its style
export const BOX_PART_PROPERTIES = [
    "width",
    "height",
    "margin",
    ...BOX_PROPERTIES,
    ...FOCUS_RING_PROPERTIES,
    ...TRANSFORM_PROPERTIES
];

export const TEXT_PART_PROPERTIES = [
    ...FONT_PROPERTIES,
    "alignHorizontal",
    ...BOX_PROPERTIES,
    ...FOCUS_RING_PROPERTIES
];

////////////////////////////////////////////////////////////////////////////////

// The outer element of the widget. This is also the default target.
export const OUTER_TARGET: StyleTarget = { states: MOUSE_STATES };

// the text field of an input, the class is on the field
export const FIELD_TARGET: StyleTarget = {
    states: INPUT_STATES,
    isText: true,
    properties: TEXT_PART_PROPERTIES
};

export const PLACEHOLDER_TARGET: StyleTarget = {
    selector: "&::placeholder",
    states: INPUT_STATES,
    properties: [...FONT_PROPERTIES, "opacity"]
};

// Label of a checkbox or a radio button, the class is on the label. The class
// of the style is on the parent.
export const LABEL_TARGET: StyleTarget = {
    states: SIBLING_STATES,
    properties: [
        ...TEXT_PART_PROPERTIES,
        ...ICON_PROPERTIES,
        "margin",
        "alignVertical"
    ]
};

export const CONTROL_TARGET: StyleTarget = {
    states: ELEMENT_STATES,
    properties: BOX_PART_PROPERTIES
};

// The mark of a checkbox, a radio button or a switch is the background image of
// the control, getContent makes its SVG.
export function makeMarkTarget(
    selector: string,
    viewBox: string,
    getContent: (color: string) => string
): StyleTarget {
    return {
        selector,
        states: ELEMENT_STATES,
        properties: ["color", "width"],
        getCSS: ({ color, width }) => ({
            "background-image":
                color && getSvgUrl(viewBox, getContent(color)),
            "background-size": width
        })
    };
}

////////////////////////////////////////////////////////////////////////////////

// image with a color from the style
export function getSvgUrl(viewBox: string, content: string) {
    return `url("data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${viewBox}'>${content}</svg>`
    )}")`;
}
