import {
    OUTER_TARGET,
    STYLE_STATE_NAMES,
    StyleLook,
    StyleStateName,
    StyleTarget,
    WIDGET_PROPERTIES
} from "dashboard-runtime/style-targets";
import { getCSSString } from "dashboard-runtime/view/style-icon";
import { getWidgetDefinition } from "dashboard-runtime/registry";

////////////////////////////////////////////////////////////////////////////////

// Makes the CSS from the properties of the dashboard styles. Each style of a
// widget has one class with the properties of all its base styles, so the result
// does not depend on the order of the rules.

// Values of the properties as they are in the project. A bitmap is its URL and
// iconExpression is true if there is an expression.
export type StyleValues = { [propertyName: string]: any };

export interface StyleLooks {
    normal: StyleValues;
    // only the properties changed in the state
    states: { [stateName in StyleStateName]?: StyleValues };
}

export interface CSSContext {
    getColor(color: string): string;
}

// replaced with the name of the class when it is known
export const CLASS_NAME_PLACEHOLDER = "\u0001";

export const ICON_FONT_FAMILY = "Font Awesome Icons";

export function getStyleTarget(
    widgetType: string | undefined,
    stylePropertyName: string
) {
    return (
        (widgetType &&
            getWidgetDefinition(widgetType)?.styles?.[stylePropertyName]) ||
        OUTER_TARGET
    );
}

////////////////////////////////////////////////////////////////////////////////

// The class is repeated in the selector to increase the specificity. Minimum is 4,
// so a style has priority over the default CSS of the widgets. A state has
// priority over the normal look, and a conditional style over the widget's style.
const NORMAL_LEVEL = 4;

function getLevel(stateName: StyleStateName | undefined, isConditional: boolean) {
    return (
        NORMAL_LEVEL +
        2 * (stateName ? STYLE_STATE_NAMES.indexOf(stateName) + 1 : 0) +
        (isConditional ? 1 : 0)
    );
}

// If conditionalLooks is given, the rules are only for the difference from looks.
export function getStyleRules(
    looks: StyleLooks,
    target: StyleTarget,
    context: CSSContext,
    conditionalLooks?: StyleLooks
): string[] {
    const isConditional = !!conditionalLooks;
    const rules: string[] = [];

    const add = (
        stateName: StyleStateName | undefined,
        baseValues: StyleValues,
        values: StyleValues
    ) => {
        // Also the values that are the same as the base values are needed,
        // because something else can change them, for example another state.
        const otherValues = { ...baseValues };
        for (const name of Object.keys(values)) {
            delete otherValues[name];
        }

        addRules(
            rules,
            getBlocks({ ...baseValues, ...values }, target, context),
            [
                getBlocks(baseValues, target, context),
                getBlocks(otherValues, target, context)
            ],
            target,
            stateName,
            getLevel(stateName, isConditional)
        );
    };

    if (conditionalLooks) {
        add(undefined, looks.normal, conditionalLooks.normal);
    } else {
        add(undefined, {}, looks.normal);
    }

    const normal = { ...looks.normal, ...conditionalLooks?.normal };

    for (const stateName of STYLE_STATE_NAMES) {
        const state = looks.states[stateName];
        const conditionalState = conditionalLooks?.states[stateName];
        if (!target.states[stateName]) {
            continue;
        }
        if (conditionalLooks) {
            if (conditionalState) {
                add(stateName, { ...normal, ...state }, conditionalState);
            }
        } else if (state) {
            add(stateName, normal, state);
        }
    }

    return rules;
}

////////////////////////////////////////////////////////////////////////////////

type Declarations = { [cssProperty: string]: string };

interface Blocks {
    element: Declarations;
    before: Declarations | undefined;
    after: Declarations | undefined;
    // of the element with the class, see StyleTarget.variables
    variables: Declarations;
    keyframes: string[];
}

function addRules(
    rules: string[],
    blocks: Blocks,
    // only what is different from any of these
    [baseBlocks, otherBlocks]: Blocks[],
    target: StyleTarget,
    stateName: StyleStateName | undefined,
    level: number
) {
    const className = `.${CLASS_NAME_PLACEHOLDER}`.repeat(level);

    const getSelector = (selector: string) => {
        const stateSelector = stateName ? target.states[stateName]! : "&";
        return (
            target.isItem
                ? selector + stateSelector.substring(1)
                : selector.replace(/&/g, () => stateSelector)
        ).replace(/&/g, className);
    };

    const add = (selector: string, declarations: Declarations) => {
        const text = Object.entries(declarations)
            // an invalid value must not have effect on the other properties
            .filter(([name, value]) => CSS.supports(name, value))
            .map(([name, value]) => `${name}: ${value};`)
            .join(" ");
        if (text) {
            rules.push(`${selector} { ${text} }`);
        }
    };

    for (const keyframes of blocks.keyframes) {
        if (!baseBlocks.keyframes.includes(keyframes)) {
            rules.push(keyframes);
        }
    }

    const selector = getSelector(target.selector ?? "&");

    add(
        selector,
        getDifference(blocks.element, baseBlocks.element, otherBlocks.element)
    );
    for (const name of ["before", "after"] as const) {
        add(
            `${selector}::${name}`,
            blocks[name]
                ? getDifference(
                      blocks[name],
                      baseBlocks[name] ?? {},
                      otherBlocks[name] ?? {}
                  )
                : baseBlocks[name]
                ? { content: "none" }
                : {}
        );
    }
    add(
        stateName && !target.isItem
            ? target.states[stateName]!.replace(/&/g, className)
            : className,
        getDifference(
            blocks.variables,
            baseBlocks.variables,
            otherBlocks.variables
        )
    );
}

function getDifference(
    declarations: Declarations,
    baseDeclarations: Declarations,
    otherDeclarations: Declarations
) {
    const result: Declarations = {};
    for (const name of Object.keys(baseDeclarations)) {
        if (!(name in declarations)) {
            result[name] = "revert";
        }
    }
    for (const [name, value] of Object.entries(declarations)) {
        if (
            value !== baseDeclarations[name] ||
            value !== otherDeclarations[name]
        ) {
            result[name] = value;
        }
    }
    return result;
}

////////////////////////////////////////////////////////////////////////////////

const COLOR_PROPERTIES = [
    "color",
    "backgroundColor",
    "gradientColor",
    "iconColor",
    "focusRingColor"
];

// a number without a unit is in pixels
const LENGTH_PROPERTIES = [
    "fontSize",
    "letterSpacing",
    "wordSpacing",
    "iconSize",
    "iconWidth",
    "iconMargin",
    "borderSize",
    "borderRadius",
    "focusRingWidth",
    "focusRingOffset",
    "padding",
    "margin",
    "width",
    "height",
    "translateX",
    "translateY",
    "backgroundSize",
    "backgroundPosition"
];

const TIME_PROPERTIES = ["transitionTime", "animationPeriod"];

// splits "1px rgb(0, 0, 0)" to "1px" and "rgb(0, 0, 0)"
export function splitCSSValue(value: string, separator: " " | "," = " ") {
    const parts: string[] = [];
    let part = "";
    let level = 0;
    for (const ch of value) {
        if (ch == "(") {
            level++;
        } else if (ch == ")") {
            level--;
        }
        if (
            level == 0 &&
            (separator == " " ? /\s/.test(ch) : ch == separator)
        ) {
            parts.push(part);
            part = "";
        } else {
            part += ch;
        }
    }
    parts.push(part);
    return parts.map(part => part.trim()).filter(part => part);
}

// (the path of a file on Windows has backslashes)
function getCSSUrl(url: string) {
    return `url("${url.replace(/\\/g, "/").replace(/"/g, "%22")}")`;
}

function addUnit(value: string, unit: string) {
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(value) ? value + unit : value;
}

export function getLengths(value: any) {
    return value
        .toString()
        .split("/")
        .map((part: string) =>
            splitCSSValue(part)
                .map(length => addUnit(length, "px"))
                .join(" ")
        )
        .join(" / ");
}

function isColorToken(token: string) {
    return !/^(inset$|[+-]?[\d.]|calc\(|var\()/.test(token);
}

// The colors in a list of shadows can be the colors of the theme.
function getShadows(value: string, context: CSSContext) {
    if (value.trim() == "none") {
        return "none";
    }
    return splitCSSValue(value, ",")
        .map(shadow =>
            splitCSSValue(shadow)
                .map(token =>
                    isColorToken(token)
                        ? context.getColor(token)
                        : token == "inset"
                        ? token
                        : addUnit(token, "px")
                )
                .join(" ")
        )
        .join(", ");
}

function getLook(
    values: StyleValues,
    target: StyleTarget,
    context: CSSContext
): StyleLook {
    const look: StyleLook = {};
    for (const name of target.properties ?? WIDGET_PROPERTIES) {
        const value = values[name];
        if (value === undefined || value === null || value === "") {
            continue;
        }
        if (COLOR_PROPERTIES.includes(name)) {
            look[name] = context.getColor(value);
        } else if (LENGTH_PROPERTIES.includes(name)) {
            look[name] = getLengths(value);
        } else if (TIME_PROPERTIES.includes(name)) {
            look[name] = addUnit(value.toString(), "s");
        } else if (name == "borderColor") {
            look[name] = splitCSSValue(value)
                .map(color => context.getColor(color))
                .join(" ");
        } else if (name == "boxShadow" || name == "textShadow") {
            look[name] = getShadows(value, context);
        } else if (typeof value == "number" && isNaN(value)) {
            continue;
        } else {
            look[name] = value.toString();
        }
    }
    return look;
}

////////////////////////////////////////////////////////////////////////////////

function getBlocks(
    values: StyleValues,
    target: StyleTarget,
    context: CSSContext
): Blocks {
    const look = getLook(values, target, context);

    const blocks: Blocks = {
        element: {},
        before: undefined,
        after: undefined,
        variables: {},
        keyframes: []
    };

    for (const [name, variable] of Object.entries(target.variables ?? {})) {
        if (look[name] != undefined) {
            blocks.variables[variable] = look[name]!;
        }
    }

    const set = (
        declarations: Declarations,
        cssProperty: string,
        value: string | undefined
    ) => {
        if (value != undefined) {
            declarations[cssProperty] = value;
        }
    };

    if (target.getCSS) {
        if (Object.keys(look).length > 0) {
            for (const [name, value] of Object.entries(target.getCSS(look))) {
                set(blocks.element, name, value);
            }
        }
        return blocks;
    }

    const { element } = blocks;

    // text

    set(element, "direction", look.direction);
    set(element, "font-family", look.fontFamily);
    set(element, "font-size", look.fontSize);
    set(element, "font-weight", look.fontWeight);
    set(element, "font-style", look.fontStyle);
    set(element, "color", look.color);
    set(element, "letter-spacing", look.letterSpacing);
    set(element, "word-spacing", look.wordSpacing);
    set(element, "line-height", look.lineHeight);
    set(element, "text-transform", look.textTransform);
    set(element, "text-decoration", look.textDecoration);
    set(element, "white-space", look.whiteSpace);
    set(element, "text-shadow", look.textShadow);

    // background

    set(element, "background-color", look.backgroundColor);

    const { backgroundImage } = look;
    const gradient =
        look.gradientColor &&
        `linear-gradient(${look.gradientDirection ?? "to bottom"}, ${
            look.backgroundColor ?? "transparent"
        }, ${look.gradientColor})`;
    if (backgroundImage || gradient) {
        // the image is over the gradient
        const layers = (image: string | undefined, gradientValue: string) =>
            [backgroundImage && image, gradient && gradientValue]
                .filter(layer => layer)
                .join(", ");

        set(
            element,
            "background-image",
            layers(backgroundImage && getCSSUrl(backgroundImage), gradient ?? "")
        );
        if (backgroundImage) {
            set(
                element,
                "background-repeat",
                layers(look.backgroundRepeat ?? "no-repeat", "no-repeat")
            );
            if (look.backgroundSize) {
                set(element, "background-size", layers(look.backgroundSize, "auto"));
            }
            if (look.backgroundPosition) {
                set(
                    element,
                    "background-position",
                    layers(look.backgroundPosition, "0 0")
                );
            }
        }
    }

    // border

    set(element, "border-color", look.borderColor);
    set(element, "border-style", look.borderStyle);
    set(element, "border-width", look.borderSize);
    set(element, "border-radius", look.borderRadius);

    if (look.focusRingWidth) {
        set(
            element,
            "outline",
            `${look.focusRingWidth} solid ${
                look.focusRingColor ?? "currentcolor"
            }`
        );
        set(element, "outline-offset", look.focusRingOffset);
    }

    set(element, "box-shadow", look.boxShadow);

    // layout

    set(element, "width", look.width);
    set(element, "height", look.height);
    set(element, "object-fit", look.objectFit);
    set(element, "margin", look.margin);
    set(element, "padding", look.padding);
    addAlignment(element, look, target);
    set(element, "overflow-x", look.overflowX);
    set(element, "overflow-y", look.overflowY);

    // effects

    set(element, "opacity", look.opacity);
    set(element, "scale", look.scale);
    set(element, "rotate", look.rotate && addUnit(look.rotate, "deg"));
    if (look.translateX || look.translateY) {
        set(
            element,
            "translate",
            `${look.translateX ?? "0px"} ${look.translateY ?? "0px"}`
        );
    }
    set(element, "cursor", look.cursor);
    set(element, "user-select", look.userSelect);
    if (look.ignoreMouse) {
        set(
            element,
            "pointer-events",
            look.ignoreMouse == "true" ? "none" : "auto"
        );
    }

    // animation

    set(
        element,
        "transition",
        look.transitionTime && `all ${look.transitionTime}`
    );
    addAnimation(blocks, look);

    addIcon(blocks, look);

    return blocks;
}

const FLEX_ALIGNMENT: { [id: string]: string } = {
    left: "flex-start",
    top: "flex-start",
    center: "center",
    right: "flex-end",
    bottom: "flex-end"
};

function addAlignment(
    element: Declarations,
    look: StyleLook,
    target: StyleTarget
) {
    const { alignHorizontal, alignVertical } = look;

    if (target.isText) {
        if (alignHorizontal) {
            element["text-align"] = alignHorizontal;
        }
        return;
    }

    const hasIcon = !!(look.icon || look.iconImage || look.iconExpression);
    const isColumn =
        hasIcon && (look.iconPosition == "top" || look.iconPosition == "bottom");

    if (look.ellipsis == "true" && !isColumn) {
        // It doesn't work in a flexbox.
        Object.assign(element, {
            display: "block",
            overflow: "hidden",
            "text-overflow": "ellipsis",
            "white-space": "nowrap",
            "align-content": FLEX_ALIGNMENT[alignVertical ?? "center"]
        });
        if (alignHorizontal) {
            element["text-align"] = alignHorizontal;
        }
        return;
    }

    if (!alignHorizontal && !alignVertical && !isColumn) {
        return;
    }

    const horizontal = FLEX_ALIGNMENT[alignHorizontal ?? "center"];
    const vertical = FLEX_ALIGNMENT[alignVertical ?? "center"];

    element["display"] = "flex";
    if (isColumn) {
        element["flex-direction"] = "column";
        element["justify-content"] = vertical;
        element["align-items"] = horizontal;
    } else {
        element["justify-content"] = horizontal;
        element["align-items"] = vertical;
    }
}

function addAnimation(blocks: Blocks, look: StyleLook) {
    const { animation, animationPeriod } = look;
    if (!animation) {
        return;
    }

    const { element } = blocks;

    if (animation == "blink") {
        // The steepness is from 0 (the opacity changes all the time) to 100
        // (visible or not).
        const steepness = Math.min(
            Math.max(parseFloat(look.animationSteepness ?? "0") || 0, 0),
            100
        );
        const opacity = look.opacity ?? "1";
        const name = `eez-blink-${steepness}-${opacity}`.replace(/\./g, "_");
        const hold = steepness / 4;
        blocks.keyframes.push(
            `@keyframes ${name} { 0%, ${hold}% { opacity: ${opacity}; } ${
                50 - hold
            }%, ${50 + hold}% { opacity: 0; } ${
                100 - hold
            }%, 100% { opacity: ${opacity}; } }`
        );
        element["animation"] = `${name} ${animationPeriod ?? "1s"} linear infinite`;
    } else if (animation == "pulse") {
        element["animation"] = `eez-pulse ${
            animationPeriod ?? "1s"
        } ease-in-out infinite`;
    } else if (animation == "rotate") {
        element["animation"] = `eez-rotate ${
            animationPeriod ?? "2s"
        } linear infinite`;
    } else {
        element["animation"] = "none";
    }
}

function addIcon(blocks: Blocks, look: StyleLook) {
    const { icon, iconImage, iconExpression } = look;
    // "auto" is the size of the image, or of the text
    const [iconSize, iconWidth] = [look.iconSize, look.iconWidth].map(value =>
        value == "auto" ? undefined : value
    );

    const icons: Declarations = {};

    if (iconExpression) {
        // the variables are set by the runtime, see setStyleIcon
        Object.assign(icons, {
            content: "var(--eez-icon, none)",
            "background-image": "var(--eez-icon-image, none)",
            "background-size": "contain",
            "background-position": "center",
            "background-repeat": "no-repeat",
            width: "var(--eez-icon-image-size, auto)",
            height: "var(--eez-icon-image-size, auto)"
        });
        blocks.variables["--eez-icon-size"] = iconSize ?? "1em";
    } else if (iconImage) {
        if (iconSize) {
            Object.assign(icons, {
                content: '""',
                "background-image": getCSSUrl(iconImage),
                "background-size": "contain",
                "background-position": "center",
                "background-repeat": "no-repeat",
                width: iconSize,
                height: iconSize
            });
        } else {
            icons["content"] = getCSSUrl(iconImage);
        }
    } else if (icon) {
        icons["content"] = getCSSString(icon);
    } else {
        return;
    }

    if (icon || iconExpression) {
        const { iconFont } = look;
        icons["font-family"] =
            iconFont == undefined ? `"${ICON_FONT_FAMILY}"` : iconFont;
        if (look.iconWeight) {
            icons["font-weight"] = look.iconWeight;
        }
    }
    if (iconSize) {
        icons["font-size"] = iconSize;
    }
    if (iconWidth) {
        icons["width"] = iconWidth;
    }
    if (icons["width"]) {
        icons["display"] = "inline-block";
    }
    if (look.iconMargin) {
        icons["margin"] = look.iconMargin;
    }
    if (look.iconColor) {
        icons["color"] = look.iconColor;
    }

    const { iconPosition } = look;
    blocks[
        iconPosition == "right" || iconPosition == "bottom" ? "after" : "before"
    ] = icons;
}

////////////////////////////////////////////////////////////////////////////////

export function setClassName(rules: string[], className: string) {
    return rules.map(rule => rule.split(CLASS_NAME_PLACEHOLDER).join(className));
}

// to check the value of one property
export function getCSSDeclarationsOfProperty(
    name: string,
    value: any,
    context: CSSContext
) {
    const values: StyleValues = { [name]: value };
    // the properties without which this one has no effect
    if (name.startsWith("icon") && name != "icon") {
        values.icon = "x";
    } else if (name == "gradientDirection") {
        values.gradientColor = "black";
    } else if (name.startsWith("focusRing")) {
        values.focusRingWidth ??= "1";
    } else if (name.startsWith("animation")) {
        values.animation ??= "blink";
    } else if (name.startsWith("background") && name != "backgroundColor") {
        values.backgroundImage ??= "x";
    }

    const { element, before, after } = getBlocks(
        values,
        {
            states: {},
            properties: Object.keys(values)
        },
        context
    );
    return Object.entries({ ...element, ...before, ...after });
}
