// The styles of the dashboard projects had custom CSS ("css" and "dynamicCSS") and
// the colors for the active and focused state. Here a project with them is
// converted to the style properties. It is done with the JSON of the project,
// before the objects are created.

import {
    STYLE_STATE_NAMES,
    StyleStateName,
    WIDGET_PROPERTIES
} from "dashboard-runtime/style-targets";
import { getWidgetDefinition } from "dashboard-runtime/registry";

import {
    getStyleTarget,
    ICON_FONT_FAMILY,
    splitCSSValue
} from "./dashboard-css";

////////////////////////////////////////////////////////////////////////////////

export interface ConvertedStyle {
    // where the style is
    location: string;
    // to select it in the editor, the style or the widget that has it
    objID: string | undefined;

    // CSS (and the old properties) before
    before: string;
    // new properties
    after: string;

    // CSS that could not be converted, it stays in the style as unconvertedCSS
    unconverted: string[];
    // CSS that had no effect
    dropped: string[];
}

type StyleJs = { [propertyName: string]: any };

type Look = { [propertyName: string]: any };

type Declaration = { property: string; value: string };

////////////////////////////////////////////////////////////////////////////////

export function convertDashboardProjectJs(projectJs: any): ConvertedStyle[] {
    return new ProjectConverter(projectJs).convert();
}

// A style that is not from a project file, there is no place for new bitmaps and
// styles.
export function convertStyleJs(styleJs: StyleJs) {
    if (hasOldProperties(styleJs)) {
        new ProjectConverter({}, false).convertSingleStyle(styleJs);
    }
}

////////////////////////////////////////////////////////////////////////////////

const OLD_STATE_COLORS: {
    [propertyName: string]: { state: StyleStateName; propertyName: string };
} = {
    activeColor: { state: "pressed", propertyName: "color" },
    activeBackgroundColor: {
        state: "pressed",
        propertyName: "backgroundColor"
    },
    focusColor: { state: "focused", propertyName: "color" },
    focusBackgroundColor: { state: "focused", propertyName: "backgroundColor" }
};

// (a style object that is cloned has all the properties, but undefined)
function hasOldProperties(js: StyleJs) {
    return [
        "css",
        "dynamicCSS",
        "blink",
        ...Object.keys(OLD_STATE_COLORS)
    ].some(name => js[name] !== undefined);
}

function isObject(value: any) {
    return typeof value == "object" && value != null && !Array.isArray(value);
}

function isSet(value: any) {
    return value !== undefined && value !== null && value !== "";
}

// the children of these widgets are in a flexbox
const FLEX_TYPES = [
    "TextDashboardWidget",
    "CheckboxDashboardWidget",
    "RadioDashboardWidget"
];

// the widgets with an older name, their JSON is not converted yet
const WIDGET_TYPES: { [oldType: string]: string } = {
    Button: "ButtonDashboardWidget",
    ButtonWidget: "ButtonDashboardWidget",
    Text: "TextDashboardWidget",
    TextWidget: "TextDashboardWidget",
    Rectangle: "RectangleDashboardWidget",
    RectangleWidget: "RectangleDashboardWidget",
    Bitmap: "BitmapDashboardWidget",
    BitmapWidget: "BitmapDashboardWidget",
    TextInputDashboardWidget: "TextInputWidget",
    NumberInputWidget: "NumberInputDashboardWidget",
    CheckboxWidget: "CheckboxDashboardWidget",
    RadioWidget: "RadioDashboardWidget",
    SwitchWidget: "SwitchDashboardWidget",
    DropDownListWidget: "DropDownListDashboardWidget",
    ProgressWidget: "ProgressDashboardWidget",
    SliderWidget: "SliderDashboardWidget",
    Spinner: "SpinnerWidget",
    Terminal: "TerminalWidget",
    Tabulator: "TabulatorWidget"
};

function getWidgetType(widgetJs: any): string {
    const { type } = widgetJs;
    return getWidgetDefinition(type)?.styles
        ? type
        : WIDGET_TYPES[type] ?? type;
}

////////////////////////////////////////////////////////////////////////////////
// Selectors

interface Selector {
    state: StyleStateName | undefined;
    // the rule is not for a disabled widget
    notDisabled: boolean;
    part: "element" | "before" | "after" | string;
}

// The parts of the widgets, by the type of the widget: selector -> style property.
// The selectors are of the HTML that the widgets had in the older versions.
const PART_SELECTORS: {
    [widgetType: string]: { [selector: string]: string };
} = {
    SliderDashboardWidget: {
        "::-webkit-slider-runnable-track": "trackStyle",
        "::-webkit-slider-thumb": "thumbStyle"
    },
    NumberInputDashboardWidget: {
        "::-webkit-inner-spin-button": "arrowsStyle",
        "::-webkit-outer-spin-button": "arrowsStyle"
    },
    TextInputWidget: {
        "::placeholder": "placeholderStyle",
        " input::placeholder": "placeholderStyle",
        " input": "fieldStyle",
        ">input": "fieldStyle"
    },
    DropDownListDashboardWidget: {
        " select": "fieldStyle",
        ">select": "fieldStyle",
        " .form-select": "fieldStyle",
        ">.form-select": "fieldStyle"
    },
    CheckboxDashboardWidget: {
        " input": "controlStyle",
        ">input": "controlStyle",
        " label": "labelStyle",
        ">label": "labelStyle",
        " .form-check-label": "labelStyle",
        ">.form-check-label": "labelStyle"
    },
    SwitchDashboardWidget: {
        " input": "controlStyle",
        ">input": "controlStyle",
        " .form-check-input": "controlStyle",
        ">.form-check-input": "controlStyle"
    },
    ProgressDashboardWidget: {
        " .progress": "trackStyle",
        ">.progress": "trackStyle",
        " .progress-bar": "barStyle"
    },
    BitmapDashboardWidget: {
        " img": "imageStyle",
        ">img": "imageStyle"
    },
    TabulatorWidget: {
        " .tabulator-col": "headerStyle",
        " .tabulator-row": "rowStyle",
        " .tabulator-row-even": "alternateRowStyle",
        " .tabulator-row.tabulator-row-even": "alternateRowStyle",
        " .tabulator-selected": "selectedRowStyle",
        " .tabulator-row.tabulator-selected": "selectedRowStyle",
        " .tabulator-cell": "cellStyle"
    },
    SpinnerWidget: {
        " .EezStudio_Loader": "spinner"
    }
};
PART_SELECTORS.RadioDashboardWidget = PART_SELECTORS.CheckboxDashboardWidget;

const STATE_PSEUDO_CLASSES: { [pseudoClass: string]: StyleStateName } = {
    ":hover": "hover",
    ":active": "pressed",
    ":focus": "focused",
    ":focus-visible": "focused",
    ":focus-within": "focused",
    ":disabled": "disabled",
    ":checked": "checked"
};

// The selector without "&". A part is given with its selector.
function parseSelector(text: string): Selector | undefined {
    let state: StyleStateName | undefined;
    let notDisabled = false;

    const rest = text
        .replace(/\s*>\s*/g, ">")
        .replace(/::?(before|after)\b/g, "::$1")
        .replace(/:(not\(:disabled\)|enabled)/g, () => {
            notDisabled = true;
            return "";
        })
        .replace(/\[type=["']?(range|number|text|password)["']?\]/g, "")
        .replace(/(?<!:):[a-z-]+(?![a-z(-])/g, pseudoClass => {
            const newState = STATE_PSEUDO_CLASSES[pseudoClass];
            if (!newState) {
                return pseudoClass;
            }
            const isMouse = (state: StyleStateName) =>
                state == "hover" || state == "pressed";
            if (state && state != newState) {
                if (isMouse(state) && isMouse(newState)) {
                    // a pressed widget is always below the mouse
                    state = "pressed";
                    return "";
                }
                return pseudoClass;
            }
            state = newState;
            return "";
        });

    if (state == "disabled" && notDisabled) {
        return undefined;
    }

    if (rest == "") {
        return { state, notDisabled, part: "element" };
    }
    if (rest == "::before" || rest == "::after") {
        return { state, notDisabled, part: rest.substring(2) };
    }
    if (
        Object.values(PART_SELECTORS).some(selectors => rest in selectors) &&
        !/^[ >]\S+ /.test(rest)
    ) {
        return { state, notDisabled, part: rest };
    }
    return undefined;
}

////////////////////////////////////////////////////////////////////////////////
// Values

// The browser expands the shorthand properties ("border: none") and ignores the
// invalid values.
const scratch = document.createElement("div").style;

function setDeclarations(declarations: Declaration[]) {
    scratch.cssText = "";
    for (const { property, value } of declarations) {
        scratch.setProperty(property, value);
    }
    return (property: string) => scratch.getPropertyValue(property);
}

function isValidDeclaration({ property, value }: Declaration) {
    return CSS.supports(property, value);
}

function normalizeColor(color: string) {
    const read = setDeclarations([{ property: "color", value: color }]);
    return read("color");
}

const canvasContext = document.createElement("canvas").getContext("2d")!;

// "red" -> "#ff0000"
function getColorWithoutName(color: string) {
    canvasContext.fillStyle = color;
    return canvasContext.fillStyle as string;
}

// what getPropertyValue returns for the parts of a shorthand property that are
// not given is "initial"
const INITIAL_VALUES: [RegExp, string][] = [
    [/^border-.*-style$|^outline-style$/, "none"],
    [/^border-.*-width$|^outline-width$/, "medium"],
    [/^border-.*-color$|^outline-color$/, "currentcolor"],
    [/^background-color$/, "transparent"],
    [/^background-image$|^animation-name$/, "none"],
    [/^(font-weight|font-style|line-height)$/, "normal"],
    [/^font-size$/, "medium"],
    [/-duration$/, "0s"],
    [/^(padding|margin)-/, "0"]
];

function getValueOfInitial(property: string) {
    return (
        INITIAL_VALUES.find(([regExp]) => regExp.test(property))?.[1] ??
        "initial"
    );
}

function stripPx(value: string) {
    return value.includes("(")
        ? value
        : value.replace(/(^|\s)([+-]?(?:\d+\.?\d*|\.\d+))px(?=\s|$)/g, "$1$2");
}

function toNumber(value: string) {
    return value.endsWith("%") ? parseFloat(value) / 100 : parseFloat(value);
}

function getSides(value: any): string[] | undefined {
    if (!isSet(value)) {
        return undefined;
    }
    const [a, b = a, c = a, d = b] = splitCSSValue(value.toString());
    return [a, b, c, d];
}

function joinSides([a, b, c, d]: string[]) {
    return b != d
        ? `${a} ${b} ${c} ${d}`
        : a != c
        ? `${a} ${b} ${c}`
        : a != b
        ? `${a} ${b}`
        : a;
}

const SIDES = ["top", "right", "bottom", "left"];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];

// "\f04d" -> the character
function unescapeCSSString(text: string) {
    return text
        .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, code) =>
            String.fromCodePoint(parseInt(code, 16))
        )
        .replace(/\\(.)/g, "$1");
}

function getUrl(value: string) {
    const match = /^url\(\s*(?:"([^]*)"|'([^]*)'|([^]*?))\s*\)$/.exec(
        value.trim()
    );
    return match ? match[1] ?? match[2] ?? match[3] : undefined;
}

// An image from the CSS as a bitmap of the project.
function getImage(url: string) {
    const match = /^data:(image\/[^;,]+)([^,]*),([^]*)$/.exec(url);
    if (!match) {
        return undefined;
    }
    const [, type, parameters, data] = match;
    if (parameters.includes(";base64")) {
        return `data:${type};base64,${data.replace(/\s/g, "")}`;
    }
    let text = data;
    try {
        text = decodeURIComponent(data);
    } catch (err) {
        // "%" that is not encoded
    }
    return `data:${type};base64,${Buffer.from(text, "utf8").toString("base64")}`;
}

// in pixels, undefined if it is not known
function getSvgSize(image: string) {
    const match = /^data:image\/svg\+xml;base64,(.*)$/.exec(image);
    const svg =
        match &&
        /<svg[^>]*>/.exec(Buffer.from(match[1], "base64").toString("utf8"))?.[0];
    const width = svg && /\swidth=["']([\d.]+)(px)?["']/.exec(svg);
    return width ? width[1] : undefined;
}

////////////////////////////////////////////////////////////////////////////////
// Declarations

// The value was already implied or it has no effect in the new widgets.
const IGNORED_DECLARATIONS: { [property: string]: RegExp } = {
    "-webkit-appearance": /./,
    appearance: /./,
    "box-sizing": /^border-box$/,
    width: /^100%$/,
    height: /^100%$/
};

// CSS property -> style property, the same value
const SAME_VALUE: { [property: string]: string } = {
    "font-weight": "fontWeight",
    "font-style": "fontStyle",
    "text-transform": "textTransform",
    "white-space": "whiteSpace",
    direction: "direction",
    "line-height": "lineHeight",
    "background-repeat": "backgroundRepeat",
    cursor: "cursor",
    "user-select": "userSelect",
    "object-fit": "objectFit"
};

const LENGTH: { [property: string]: string } = {
    "font-size": "fontSize",
    "letter-spacing": "letterSpacing",
    "word-spacing": "wordSpacing",
    "background-size": "backgroundSize",
    "background-position": "backgroundPosition",
    "outline-offset": "focusRingOffset"
};

const DEFAULTS: { [widgetType: string]: { [propertyName: string]: string } } = {
    ButtonDashboardWidget: {
        borderSize: "2",
        borderStyle: "outset",
        borderColor: "buttonborder"
    },
    NumberInputDashboardWidget: {
        borderSize: "2",
        borderStyle: "inset",
        borderColor: "#767676",
        padding: "1 2"
    }
};

const HORIZONTAL_ALIGNMENT: { [value: string]: string } = {
    left: "left",
    start: "left",
    "flex-start": "left",
    center: "center",
    right: "right",
    end: "right",
    "flex-end": "right"
};

const VERTICAL_ALIGNMENT: { [value: string]: string } = {
    start: "top",
    "flex-start": "top",
    center: "center",
    end: "bottom",
    "flex-end": "bottom"
};

interface DeclarationsContext {
    kind: "element" | "part";
    // value of the style (or its base style) before these declarations
    getValue(propertyName: string): any;
    // is there a value, also in the other states
    isUsed(propertyName: string): boolean;
    addBitmap(url: string): string | undefined;
    isProjectColor(color: string): boolean;
    // the children of the element are in a flexbox
    isFlex: boolean;
    // "text-align" can be converted to the alignment
    isTextAligned: boolean;
    // what the browser uses, for the sides that are not set
    defaults: { [propertyName: string]: string };
}

interface Result {
    look: Look;
    unconverted: Declaration[];
    dropped: Declaration[];
}

function convertDeclarations(
    allDeclarations: Declaration[],
    context: DeclarationsContext
): Result {
    const look: Look = {};
    const unconverted: Declaration[] = [];
    const dropped: Declaration[] = [];

    const declarations = allDeclarations.filter(declaration => {
        if (
            IGNORED_DECLARATIONS[declaration.property]?.test(
                declaration.value
            )
        ) {
            return false;
        }
        if (!isValidDeclaration(declaration)) {
            dropped.push(declaration);
            return false;
        }
        return true;
    });

    const read = setDeclarations(declarations);
    // all the values are read before the element is used for something else
    const values: { [property: string]: string } = {};
    for (const property of [
        "background-color",
        "background-image",
        "background-size",
        "background-position",
        "background-repeat",
        "outline-width",
        "outline-style",
        "outline-color",
        "overflow-x",
        "overflow-y",
        "text-decoration-line",
        "transition-duration",
        "animation-name",
        "animation-duration",
        "font-family",
        "font-size",
        "font-weight",
        "font-style",
        "line-height",
        ...SIDES.flatMap(side => [
            `border-${side}-width`,
            `border-${side}-style`,
            `border-${side}-color`,
            `padding-${side}`,
            `margin-${side}`
        ]),
        ...CORNERS.map(corner => `border-${corner}-radius`)
    ]) {
        const value = read(property);
        values[property] =
            value == "initial" ? getValueOfInitial(property) : value;
    }

    // the last declaration has priority
    const getDeclarations = (regExp: RegExp) =>
        declarations.filter(({ property }) => regExp.test(property));
    const getLast = (property: string) =>
        getDeclarations(new RegExp(`^${property}$`)).pop()?.value;
    const isDeclared = (regExp: RegExp) => getDeclarations(regExp).length > 0;

    const converted = new Set<Declaration>();
    const setConverted = (regExp: RegExp) =>
        getDeclarations(regExp).forEach(declaration =>
            converted.add(declaration)
        );

    // the color as it is in the CSS, not as the browser returns it
    const getColor = (normalizedColor: string, regExp: RegExp) => {
        for (const { value } of getDeclarations(regExp).reverse()) {
            for (const token of splitCSSValue(value)) {
                if (
                    CSS.supports("color", token) &&
                    normalizeColor(token) == normalizedColor
                ) {
                    return context.isProjectColor(token)
                        ? getColorWithoutName(token)
                        : token;
                }
            }
        }
        return normalizedColor;
    };

    const getBaseSides = (propertyName: string) =>
        getSides(
            context.getValue(propertyName) ?? context.defaults[propertyName]
        );

    const setSides = (
        propertyName: string,
        names: string[],
        getName: (side: string) => string
    ) => {
        const newSides = names.map(name => stripPx(values[getName(name)]));
        if (newSides.every(side => !side)) {
            return;
        }
        const baseSides = getBaseSides(propertyName) ?? ["0", "0", "0", "0"];
        look[propertyName] = joinSides(
            newSides.map((side, i) => side || baseSides[i])
        );
    };

    // text

    for (const property of ["font-family", "font-size", "font-weight", "font-style"]) {
        // (a longhand is as it is in the CSS)
        const value = isDeclared(/^font$/)
            ? values[property]
            : getLast(property);
        if (value) {
            look[property == "font-family" ? "fontFamily" : SAME_VALUE[property] ?? LENGTH[property]] =
                property == "font-size" ? stripPx(value) : value;
        }
    }
    if (isDeclared(/^font$/) && values["line-height"] != "normal") {
        look.lineHeight = values["line-height"];
    }
    setConverted(/^font(-family|-size|-weight|-style)?$/);

    for (const [property, propertyName] of Object.entries(SAME_VALUE)) {
        const value = getLast(property);
        if (value && !(propertyName in look)) {
            look[propertyName] = value;
        }
        setConverted(new RegExp(`^${property}$`));
    }
    for (const [property, propertyName] of Object.entries(LENGTH)) {
        const value = getLast(property);
        if (value && !(propertyName in look)) {
            look[propertyName] = stripPx(value);
        }
        setConverted(new RegExp(`^${property}$`));
    }

    if (isDeclared(/^color$/)) {
        look.color = getColor(normalizeColor(getLast("color")!), /^color$/);
        setConverted(/^color$/);
    }

    if (isDeclared(/^text-decoration(-line)?$/)) {
        const line = values["text-decoration-line"];
        if (["none", "underline", "overline", "line-through"].includes(line)) {
            look.textDecoration = line;
            setConverted(/^text-decoration(-line)?$/);
        }
    }

    for (const [property, propertyName] of [
        ["text-shadow", "textShadow"],
        ["box-shadow", "boxShadow"]
    ]) {
        const value = getLast(property);
        if (value) {
            look[propertyName] = splitCSSValue(
                value.replace(/\s+/g, " "),
                ","
            ).join(", ");
            setConverted(new RegExp(`^${property}$`));
        }
    }

    // background

    const backgroundRegExp = /^background(-color|-image)?$/;
    if (isDeclared(backgroundRegExp)) {
        if (values["background-color"]) {
            look.backgroundColor = getColor(
                values["background-color"],
                /^background(-color)?$/
            );
        }

        const image = values["background-image"];
        // (the browser changes the text of the URL)
        const imageText =
            getLast("background-image") ?? getLast("background") ?? "";
        const gradient = getGradient(imageText);
        const url = getUrl(
            splitCSSValue(imageText).find(token => /^url\(/.test(token)) ?? ""
        );
        const bitmap = url && context.addBitmap(url);

        if (!image || image == "none") {
            setConverted(backgroundRegExp);
        } else if (bitmap) {
            look.backgroundImage = bitmap;
            if (isDeclared(/^background$/)) {
                for (const [property, propertyName, defaultValue] of [
                    ["background-size", "backgroundSize", "auto"],
                    ["background-position", "backgroundPosition", "0% 0%"],
                    ["background-repeat", "backgroundRepeat", "repeat"]
                ]) {
                    const value = values[property];
                    if (
                        !look[propertyName] &&
                        value &&
                        value != "initial" &&
                        value != defaultValue
                    ) {
                        look[propertyName] = stripPx(value);
                    }
                }
            }
            if (
                !look.backgroundRepeat &&
                !context.getValue("backgroundRepeat")
            ) {
                // the default of the property is different
                look.backgroundRepeat = "repeat";
            }
            setConverted(backgroundRegExp);
        } else if (gradient) {
            Object.assign(look, gradient);
            setConverted(backgroundRegExp);
        } else if (getLast("background-image")) {
            setConverted(/^background(-color)?$/);
        } else {
            delete look.backgroundColor;
        }
    }

    // border

    if (
        isDeclared(/^border(-(top|right|bottom|left))?(-(width|style|color))?$/)
    ) {
        const styles = SIDES.map(side => values[`border-${side}-style`]);
        const widths = SIDES.map(side => values[`border-${side}-width`]);
        const colors = SIDES.map(side => values[`border-${side}-color`]);

        const baseStyles = getBaseSides("borderStyle");
        const baseSizes = getBaseSides("borderSize");
        const baseColors = getBaseSides("borderColor");

        const isNone = (i: number) =>
            (styles[i] || baseStyles?.[i] || "none") == "none";

        // "border-top: none" sets also the size, to "medium"
        const newSizes = widths.map((width, i) =>
            width && (styles[i] != "none" || width != "medium")
                ? stripPx(width)
                : undefined
        );
        if (newSizes.some((size, i) => size && styles[i] != "none")) {
            look.borderSize = joinSides(
                newSizes.map(
                    (size, i) =>
                        size ??
                        baseSizes?.[i] ??
                        (isNone(i) ? "0" : "medium")
                )
            );
        }

        // (undefined if it is not set, then it is "medium")
        const sizes = getSides(look.borderSize) ?? baseSizes;
        const hasBorder = (i: number) => !isNone(i) && sizes?.[i] != "0";

        if (styles.some(style => style)) {
            // the style is not important on the sides with the size 0
            const style = styles.find((_, i) => hasBorder(i)) || "none";
            look.borderStyle = joinSides(
                styles.map(
                    (sideStyle, i) =>
                        sideStyle ||
                        baseStyles?.[i] ||
                        (sizes?.[i] == "0" ? style : "none")
                )
            );
        }

        const newColors = colors.map((color, i) =>
            !color || styles[i] == "none"
                ? undefined
                : color.toLowerCase() == "currentcolor"
                ? "currentcolor"
                : getColor(color, /^border/)
        );
        const someColor =
            newColors.find(color => color && color != "currentcolor") ??
            // set by "border: 1px solid"
            newColors.find((color, i) => color && (baseColors || hasBorder(i)));
        if (someColor) {
            look.borderColor = joinSides(
                newColors.map(
                    (color, i) =>
                        color ??
                        // (the color is not important if there is no border)
                        (sizes?.[i] == "0" ? undefined : baseColors?.[i]) ??
                        (hasBorder(i) ? "currentcolor" : someColor)
                )
            );
        }

        setConverted(
            /^border(-(top|right|bottom|left))?(-(width|style|color))?$/
        );
    }

    if (isDeclared(/^border-(.*-)?radius$/)) {
        const radii = CORNERS.map(
            corner => values[`border-${corner}-radius`]
        );
        if (radii.some(radius => radius.includes(" "))) {
            look.borderRadius = stripPx(
                getLast("border-radius") ??
                    [0, 1]
                        .map(i =>
                            radii
                                .map(radius => {
                                    const [x = "0", y = x] = radius.split(" ");
                                    return i == 0 ? x : y;
                                })
                                .join(" ")
                        )
                        .join(" / ")
            );
        } else {
            setSides(
                "borderRadius",
                CORNERS,
                corner => `border-${corner}-radius`
            );
        }
        setConverted(/^border-(.*-)?radius$/);
    }

    if (isDeclared(/^outline(-(width|style|color))?$/)) {
        const style = values["outline-style"];
        if (style == "none") {
            look.focusRingWidth = "0";
            setConverted(/^outline(-(width|style|color))?$/);
        } else if (!style || style == "solid") {
            const width = values["outline-width"];
            if (width) {
                look.focusRingWidth = stripPx(width);
            }
            const color = values["outline-color"];
            if (color && CSS.supports("color", color)) {
                look.focusRingColor = getColor(color, /^outline/);
            }
            setConverted(/^outline(-(width|style|color))?$/);
        }
    }

    // layout

    setSides("padding", SIDES, side => `padding-${side}`);
    setConverted(/^padding(-(top|right|bottom|left))?$/);

    setSides("margin", SIDES, side => `margin-${side}`);
    setConverted(/^margin(-(top|right|bottom|left))?$/);

    for (const [axis, propertyName] of [
        ["x", "overflowX"],
        ["y", "overflowY"]
    ]) {
        if (values[`overflow-${axis}`]) {
            look[propertyName] = values[`overflow-${axis}`];
        }
    }
    setConverted(/^overflow(-[xy])?$/);

    if (context.kind == "part") {
        for (const property of ["width", "height"]) {
            const value = getLast(property);
            if (value) {
                look[property] = stripPx(value);
                setConverted(new RegExp(`^${property}$`));
            }
        }
    }

    if (getLast("text-overflow") == "ellipsis") {
        look.ellipsis = true;
        // implied
        if (look.whiteSpace == "nowrap") {
            delete look.whiteSpace;
        }
        if (look.overflowX == "hidden") {
            delete look.overflowX;
            delete look.overflowY;
        }
        setConverted(/^text-overflow$/);
    }

    const display = getLast("display");
    if (display == "flex" || display == "inline-flex") {
        context.isFlex = true;
        setConverted(/^display$/);
    }
    for (const [property, alignment, propertyName] of [
        ["justify-content", HORIZONTAL_ALIGNMENT, "alignHorizontal"],
        ["align-items", VERTICAL_ALIGNMENT, "alignVertical"]
    ] as const) {
        const value = getLast(property);
        if (value && alignment[value]) {
            if (context.isFlex) {
                look[propertyName] = alignment[value];
            } else {
                dropped.push({ property, value });
            }
            setConverted(new RegExp(`^${property}$`));
        }
    }
    const textAlign = getLast("text-align");
    if (textAlign) {
        const alignHorizontal = HORIZONTAL_ALIGNMENT[textAlign];
        if (alignHorizontal && context.isTextAligned) {
            look.alignHorizontal = alignHorizontal;
        }
        if (
            alignHorizontal ==
            (look.alignHorizontal ?? context.getValue("alignHorizontal"))
        ) {
            setConverted(/^text-align$/);
        }
    }

    // effects

    const opacity = getLast("opacity");
    if (opacity) {
        look.opacity = toNumber(opacity);
        setConverted(/^opacity$/);
    }

    const pointerEvents = getLast("pointer-events");
    if (pointerEvents == "none" || pointerEvents == "auto") {
        look.ignoreMouse = pointerEvents == "none";
        setConverted(/^pointer-events$/);
    }

    const transform = getLast("transform");
    const transformLook =
        transform && convertTransform(transform, context.isUsed);
    if (transformLook) {
        Object.assign(look, transformLook);
        setConverted(/^transform$/);
    }

    // animation

    if (values["transition-duration"]) {
        const durations = values["transition-duration"]
            .split(",")
            .map(getSeconds);
        look.transitionTime = Math.max(...durations);
        setConverted(/^transition(-(property|duration|timing-function|delay))?$/);
    }

    if (isDeclared(/^animation(-.*)?$/)) {
        const name = values["animation-name"];
        if (name == "blinker") {
            look.animation = "blink";
            const period = getSeconds(values["animation-duration"]);
            if (period && period != 1) {
                look.animationPeriod = period;
            }
            setConverted(/^animation(-.*)?$/);
        } else if (name == "none") {
            look.animation = "none";
            setConverted(/^animation(-.*)?$/);
        }
    }

    unconverted.push(
        ...declarations.filter(declaration => !converted.has(declaration))
    );

    return { look, unconverted, dropped };
}

function getSeconds(value: string) {
    return value.trim().endsWith("ms")
        ? parseFloat(value) / 1000
        : parseFloat(value) || 0;
}

const TRANSFORM_PROPERTY_NAMES = ["translateX", "translateY", "scale", "rotate"];

function convertTransform(
    transform: string,
    isUsed: (propertyName: string) => boolean
): Look | undefined {
    const look: Look = {};

    // the transform replaces all the parts of the previous one
    for (const name of TRANSFORM_PROPERTY_NAMES) {
        if (isUsed(name)) {
            look[name] = name == "scale" ? 1 : name == "rotate" ? 0 : "0";
        }
    }

    if (transform == "none") {
        return look;
    }

    let order = 0;
    for (const functionText of splitCSSValue(transform)) {
        const match = /^(\w+)\((.*)\)$/.exec(functionText);
        if (!match) {
            return undefined;
        }
        const [, name] = match;
        const [x, y] = splitCSSValue(match[2], ",").map(stripPx);

        let newOrder;
        if (name == "translate") {
            look.translateX = x;
            look.translateY = y ?? "0";
            newOrder = 1;
        } else if (name == "translateX" || name == "translateY") {
            look[name] = x;
            newOrder = 1;
        } else if (name == "rotate" && x.endsWith("deg")) {
            look.rotate = parseFloat(x);
            newOrder = 2;
        } else if (name == "scale" && (y == undefined || x == y)) {
            look.scale = toNumber(x);
            newOrder = 3;
        } else {
            return undefined;
        }
        // the properties are always used in this order
        if (newOrder < order) {
            return undefined;
        }
        order = newOrder;
    }
    return look;
}

function getGradient(value: string): Look | undefined {
    const match = /^linear-gradient\((.*)\)$/.exec(value.trim());
    if (!match) {
        return undefined;
    }
    const parts = splitCSSValue(match[1], ",");
    const directions: { [direction: string]: string } = {
        "0deg": "to top",
        "90deg": "to right",
        "180deg": "to bottom",
        "270deg": "to left"
    };
    const direction = directions[parts[0]] ?? parts[0];
    const hasDirection = direction.startsWith("to ");
    const colors = (hasDirection ? parts.slice(1) : parts).map(color =>
        color.replace(/\s+(0|100)%$/, "")
    );
    if (
        colors.length != 2 ||
        !colors.every(color => CSS.supports("color", color))
    ) {
        return undefined;
    }
    return {
        backgroundColor: colors[0],
        gradientColor: colors[1],
        ...(hasDirection && direction != "to bottom"
            ? { gradientDirection: direction }
            : {})
    };
}

////////////////////////////////////////////////////////////////////////////////
// Icons

type IconPosition = "before" | "after";

// What is set in the CSS of "::before" or "::after". It is without effect until
// there is a content.
interface IconBox {
    iconSize?: string;
    iconWeight?: string;
    iconWidth?: string;
    iconMargin?: string;
    iconColor?: string;
    fontFamily?: string;
    // otherwise the width has no effect, except in a flexbox
    isBlock?: boolean;
}

interface IconContext {
    box: IconBox;
    addBitmap(url: string): string | undefined;
    isProjectColor(color: string): boolean;
}

interface IconResult extends Omit<Result, "look"> {
    // only what is changed
    box: IconBox;
    content: { icon: string } | { iconImage: string } | undefined;
}

function isIconFont(fontFamily: string | undefined) {
    return fontFamily?.replace(/["']/g, "").trim() == ICON_FONT_FAMILY;
}

function convertIcon(
    allDeclarations: Declaration[],
    context: IconContext
): IconResult {
    const box: IconBox = {};
    let content: IconResult["content"];
    const unconverted: Declaration[] = [];
    const dropped: Declaration[] = [];

    const declarations = allDeclarations.filter(declaration => {
        const isValid = isValidDeclaration(declaration);
        if (!isValid) {
            dropped.push(declaration);
        }
        return isValid;
    });

    const read = setDeclarations(declarations);
    const margins = SIDES.map(side => stripPx(read(`margin-${side}`)));

    for (const declaration of declarations) {
        const { property, value } = declaration;
        if (property == "content") {
            const url = getUrl(value);
            const text = /^(["'])([^]*)\1$/.exec(value)?.[2];
            const bitmap = url && context.addBitmap(url);
            if (bitmap) {
                content = { iconImage: bitmap };
            } else if (text) {
                content = { icon: unescapeCSSString(text) };
            } else {
                unconverted.push(declaration);
            }
        } else if (property == "font-family") {
            box.fontFamily = value;
        } else if (property == "font-size") {
            box.iconSize = stripPx(value);
        } else if (property == "font-weight") {
            box.iconWeight = value;
        } else if (property == "width") {
            box.iconWidth = stripPx(value);
        } else if (property == "color") {
            box.iconColor = context.isProjectColor(value)
                ? getColorWithoutName(value)
                : value;
        } else if (/^margin(-(top|right|bottom|left))?$/.test(property)) {
            const baseMargins = getSides(context.box.iconMargin) ?? [
                "0",
                "0",
                "0",
                "0"
            ];
            box.iconMargin = joinSides(
                margins.map((margin, i) => margin || baseMargins[i])
            );
        } else if (
            property == "display" &&
            /^(inline-)?(block|flex)$|^inline$/.test(value)
        ) {
            box.isBlock = value != "inline";
        } else {
            unconverted.push(declaration);
        }
    }

    return { box, content, unconverted, dropped };
}

// for the properties that were set for another icon
const DEFAULT_ICON_LOOK: Look = {
    iconSize: "auto",
    iconWeight: "inherit",
    iconWidth: "auto",
    iconMargin: "0",
    iconColor: "inherit"
};

////////////////////////////////////////////////////////////////////////////////
// Expressions

// splits 'a ? "b" : "c"', undefined if it is not a conditional expression
function splitConditional(text: string) {
    let level = 0;
    let quote = "";
    let question = -1;
    let nested = 0;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch == "\\") {
                i++;
            } else if (ch == quote) {
                quote = "";
            }
        } else if (ch == '"' || ch == "'" || ch == "`") {
            quote = ch;
        } else if ("([{".includes(ch)) {
            level++;
        } else if (")]}".includes(ch)) {
            level--;
        } else if (level == 0 && ch == "?") {
            if (question == -1) {
                question = i;
            } else {
                nested++;
            }
        } else if (level == 0 && ch == ":" && question != -1) {
            if (nested > 0) {
                nested--;
            } else {
                return {
                    condition: text.substring(0, question).trim(),
                    consequent: text.substring(question + 1, i).trim(),
                    alternate: text.substring(i + 1).trim()
                };
            }
        }
    }
    return undefined;
}

// the text of a string literal, undefined if it is another expression
function getStringLiteral(expression: string): string | undefined {
    const text = expression.trim();
    const match =
        /^"((?:[^"\\]|\\[^])*)"$/.exec(text) ??
        /^'((?:[^'\\]|\\[^])*)'$/.exec(text) ??
        /^`((?:[^`\\$]|\\[^]|\$(?!\{))*)`$/.exec(text);
    if (!match) {
        return undefined;
    }
    return match[1].replace(/\\([^])/g, (_, ch) =>
        ch == "n" ? "\n" : ch == "t" ? "\t" : ch == "r" ? "\r" : ch
    );
}

// splits `start${expression}end`, undefined if it is not a template literal with
// one expression
function splitTemplate(text: string) {
    if (!text.startsWith("`") || !text.endsWith("`")) {
        return undefined;
    }
    const template = text.substring(1, text.length - 1);

    const start = template.indexOf("${");
    if (start == -1) {
        return undefined;
    }

    let level = 1;
    let quote = "";
    let end = start + 2;
    for (; end < template.length; end++) {
        const ch = template[end];
        if (quote) {
            if (ch == "\\") {
                end++;
            } else if (ch == quote) {
                quote = "";
            }
        } else if (ch == '"' || ch == "'" || ch == "`") {
            quote = ch;
        } else if (ch == "{") {
            level++;
        } else if (ch == "}" && --level == 0) {
            break;
        }
    }

    const rest = template.substring(end + 1);
    if (level > 0 || rest.includes("${")) {
        return undefined;
    }
    return {
        start: template.substring(0, start),
        expression: template.substring(start + 2, end),
        end: rest
    };
}

// The CSS for each condition, undefined if the CSS is not known without the
// flow. Only one of the conditions is true at the same time.
function getConditionalCSS(
    expression: string
): { condition: string | undefined; css: string }[] | undefined {
    const result: { condition: string | undefined; css: string }[] = [];

    const add = (expression: string, conditions: string[]): boolean => {
        const css = getStringLiteral(expression);
        if (css !== undefined) {
            if (css.trim()) {
                result.push({
                    condition:
                        conditions.length > 1
                            ? conditions
                                  .map(condition =>
                                      condition.startsWith("!(")
                                          ? condition
                                          : `(${condition})`
                                  )
                                  .join(" && ")
                            : conditions[0],
                    css
                });
            }
            return true;
        }
        const conditional = splitConditional(unwrap(expression));
        if (!conditional) {
            return false;
        }
        const { condition, consequent, alternate } = conditional;
        return (
            add(consequent, [...conditions, condition]) &&
            add(alternate, [...conditions, `!(${condition})`])
        );
    };

    return add(expression, []) ? result : undefined;
}

function unwrap(expression: string): string {
    const text = expression.trim();
    if (!text.startsWith("(") || !text.endsWith(")")) {
        return text;
    }
    let level = 0;
    for (let i = 0; i < text.length - 1; i++) {
        if (text[i] == "(") {
            level++;
        } else if (text[i] == ")") {
            level--;
            if (level == 0) {
                return text;
            }
        }
    }
    return unwrap(text.substring(1, text.length - 1));
}

////////////////////////////////////////////////////////////////////////////////
// Project

interface StylisElement {
    type: string;
    value: string;
    props: string | string[];
    children: string | StylisElement[];
}

function parseCSS(css: string): StylisElement[] {
    const { compile } = require("stylis") as {
        compile: (css: string) => StylisElement[];
    };
    // ("&: active" was allowed)
    return compile(`.x{${css.replace(/&:\s+/g, "&:")}}`).filter(
        ({ type, children }) => type != "rule" || children.length > 0
    );
}

function formatDeclarations(selector: string, declarations: Declaration[]) {
    const text = declarations
        .map(({ property, value }) => `${property}: ${value};`)
        .join(" ");
    return selector == "" ? text : `&${selector} { ${text} }`;
}

// what is known about a style, beside its properties
interface StyleInfo {
    isFlex: boolean;
    iconBoxes: { [position in IconPosition]: IconBox };
    // which one has a content
    iconPosition: IconPosition | undefined;
    isIconImage: boolean;
    // the styles of the parts, by the name of the style property
    parts: Map<string, StyleJs>;
}

// the style of a widget that is converted
interface WidgetStyle {
    widgetType: string;
    stylePropertyName: string;
}

class ProjectConverter {
    private namedStyles = new Map<string, StyleJs>();
    private parentStyles = new Map<StyleJs, StyleJs>();
    private infos = new Map<StyleJs, StyleInfo>();
    // types of the widgets that use a project style
    private widgetTypes = new Map<StyleJs, Set<string>>();
    private bitmapNames = new Map<string, string>();
    private colorNames: Set<string>;

    private convertedStyles: ConvertedStyle[] = [];

    // if there is no project new bitmaps and styles are not possible
    constructor(private projectJs: any, private isProject = true) {
        this.colorNames = new Set(
            (projectJs.colors ?? []).map((color: any) => color.name)
        );
    }

    convert() {
        const styles: StyleJs[] = [];

        const addStyles = (stylesJs: any, parentStyle?: StyleJs) => {
            for (const js of Array.isArray(stylesJs) ? stylesJs : []) {
                styles.push(js);
                if (js.name && !this.namedStyles.has(js.name)) {
                    this.namedStyles.set(js.name, js);
                }
                if (parentStyle) {
                    this.parentStyles.set(js, parentStyle);
                }
                addStyles(js.childStyles, js);
            }
        };
        addStyles(this.projectJs.styles);

        const widgetStyles: {
            js: StyleJs;
            widgetJs: any;
            propertyName: string;
            location: string;
        }[] = [];
        this.visitWidgetStyles((js, widgetJs, propertyName, location) =>
            widgetStyles.push({ js, widgetJs, propertyName, location })
        );

        if (
            !styles.some(hasOldProperties) &&
            !widgetStyles.some(({ js }) => hasOldProperties(js))
        ) {
            return [];
        }

        for (const { js, widgetJs } of widgetStyles) {
            const type = getWidgetType(widgetJs);
            for (const style of this.getChain(js)) {
                let types = this.widgetTypes.get(style);
                if (!types) {
                    this.widgetTypes.set(style, (types = new Set()));
                }
                types.add(type);
            }
        }

        for (const js of styles) {
            this.convertStyle(js, `Style "${js.name}"`, js.objID);
        }

        for (const { js, widgetJs, propertyName, location } of widgetStyles) {
            const type = getWidgetType(widgetJs);
            if (type == "ProgressDashboardWidget" && propertyName == "style") {
                this.convertProgressColors(js, widgetJs, location);
            }
            this.convertStyle(js, location, widgetJs.objID, {
                widgetType: type,
                stylePropertyName: propertyName
            });
            if (propertyName == "style") {
                this.setPartStyles(js, widgetJs, type);
            }
            if (propertyName != "style" && js.conditionalStyles?.length) {
                // only those of the default style were used
                js.conditionalStyles = [];
            }
        }

        return this.convertedStyles;
    }

    convertSingleStyle(js: StyleJs) {
        this.convertStyle(js, "", undefined);
    }

    ////////////////////////////////////////////////////////////////////////////

    private visitWidgetStyles(
        callback: (
            js: StyleJs,
            widgetJs: any,
            propertyName: string,
            location: string
        ) => void
    ) {
        const visit = (js: any, location: string) => {
            if (Array.isArray(js)) {
                js.forEach(js => visit(js, location));
                return;
            }
            if (!isObject(js)) {
                return;
            }

            let widgetLocation = location;
            if (typeof js.type == "string") {
                widgetLocation = `${location}, ${js.type.replace(
                    /(Dashboard)?Widget$/,
                    ""
                )}`;
                const text = [js.data, js.label].find(
                    text => typeof text == "string" && text.length <= 40
                );
                if (text) {
                    widgetLocation += ` ${text}`;
                }
            }

            for (const [name, value] of Object.entries<any>(js)) {
                if (
                    isObject(value) &&
                    typeof js.type == "string" &&
                    /^style$|Style$/.test(name)
                ) {
                    callback(
                        value,
                        js,
                        name,
                        name == "style"
                            ? widgetLocation
                            : `${widgetLocation}, ${name}`
                    );
                } else if (typeof value == "object") {
                    visit(value, widgetLocation);
                }
            }
        };

        const { projectJs } = this;
        for (const page of projectJs.userPages ?? []) {
            visit(page.components, `Page "${page.name}"`);
        }
        for (const page of projectJs.userWidgets ?? []) {
            visit(page.components, `User widget "${page.name}"`);
        }
        for (const action of projectJs.actions ?? []) {
            visit(action.components, `Action "${action.name}"`);
        }
        for (const preset of projectJs.settings?.general?.widgetPresets ?? []) {
            visit(preset.widget, `Widget preset "${preset.name}"`);
        }
    }

    // the style and its base styles
    private getChain(js: StyleJs) {
        const chain: StyleJs[] = [];
        for (
            let style: StyleJs | undefined = js;
            style && !chain.includes(style);
            style = this.getBaseStyle(style)
        ) {
            chain.push(style);
        }
        return chain;
    }

    private getBaseStyle(js: StyleJs): StyleJs | undefined {
        return js.useStyle
            ? this.namedStyles.get(js.useStyle)
            : this.parentStyles.get(js);
    }

    // value of the converted style or its base styles
    private getValue(
        js: StyleJs,
        propertyName: string,
        state?: StyleStateName
    ): any {
        const chain = this.getChain(js);
        if (state) {
            for (const style of chain) {
                const value = getStateLook(style, state)?.[propertyName];
                if (isSet(value)) {
                    return value;
                }
            }
        }
        for (const style of chain) {
            if (isSet(style[propertyName])) {
                return style[propertyName];
            }
        }
        return undefined;
    }

    private isUsed(js: StyleJs, propertyName: string) {
        return this.getChain(js).some(style =>
            [style, ...(style.states ?? [])].some(look =>
                isSet(look[propertyName])
            )
        );
    }

    private addBitmap(url: string) {
        const image = getImage(url);
        if (!image || !this.isProject) {
            return undefined;
        }

        const existingName = this.bitmapNames.get(image);
        if (existingName) {
            return existingName;
        }

        const bitmaps: any[] = (this.projectJs.bitmaps ??= []);
        let bitmap = bitmaps.find(bitmap => bitmap.image == image);
        if (!bitmap) {
            const name = getUniqueName(
                "css_image",
                bitmaps.map(({ name }) => name)
            );
            bitmap = { name, image };
            bitmaps.push(bitmap);
        }
        this.bitmapNames.set(image, bitmap.name);
        return bitmap.name as string;
    }

    private addProjectStyle(name: string, js: StyleJs) {
        const newName = getUniqueName(name, [...this.namedStyles.keys()]);
        const style = { name: newName, ...js };
        (this.projectJs.styles ??= []).push(style);
        this.namedStyles.set(newName, style);
        return style as StyleJs;
    }

    ////////////////////////////////////////////////////////////////////////////

    // The color of a Progress was the color of the track and the active color was
    // the color of the bar.
    private convertProgressColors(
        js: StyleJs,
        widgetJs: any,
        location: string
    ) {
        const before: string[] = [];
        const after: string[] = [];
        for (const [propertyName, partName] of [
            ["color", "trackStyle"],
            ["activeColor", "barStyle"]
        ]) {
            const color = js[propertyName];
            if (isSet(color)) {
                before.push(`${propertyName}: ${color};`);
                after.push(`${partName}.backgroundColor: ${color}`);
                widgetJs[partName] = { backgroundColor: color };
            }
            delete js[propertyName];
        }
        if (before.length > 0) {
            this.convertedStyles.push({
                location,
                objID: widgetJs.objID,
                before: before.join("\n"),
                after: after.join("\n"),
                unconverted: [],
                dropped: []
            });
        }
    }

    // The part styles made from the CSS of the style: the widget uses them.
    private setPartStyles(js: StyleJs, widgetJs: any, type: string) {
        const selectors = PART_SELECTORS[type];
        if (!selectors) {
            return;
        }
        const partNames = new Set(
            type == "SpinnerWidget"
                ? ["ringStyle", "movingPartStyle"]
                : Object.values(selectors)
        );
        for (const partName of partNames) {
            const partStyle = this.findPartStyle(js, partName);
            if (partStyle && !widgetJs[partName]) {
                widgetJs[partName] = partStyle.name
                    ? { useStyle: partStyle.name }
                    : partStyle;
            }
        }
    }

    private findPartStyle(js: StyleJs, partName: string) {
        for (const style of this.getChain(js)) {
            const partStyle = this.infos.get(style)?.parts.get(partName);
            if (partStyle) {
                return partStyle;
            }
        }
        return undefined;
    }

    ////////////////////////////////////////////////////////////////////////////

    // The base styles are converted first, their values are needed.
    private convertStyle(
        js: StyleJs,
        location: string,
        objID: string | undefined,
        widgetStyle?: WidgetStyle
    ) {
        if (this.infos.has(js)) {
            return;
        }

        const info = makeStyleInfo();
        this.infos.set(js, info);

        const baseStyle = this.getBaseStyle(js);
        if (baseStyle) {
            this.convertStyle(
                baseStyle,
                `Style "${baseStyle.name}"`,
                baseStyle.objID
            );
            copyStyleInfo(info, this.infos.get(baseStyle)!);
        }
        if (isSet(js.alignHorizontal) || isSet(js.alignVertical)) {
            info.isFlex = true;
        }

        if (!hasOldProperties(js)) {
            return;
        }

        const result: ConvertedStyle = {
            location,
            objID,
            before: "",
            after: "",
            unconverted: [],
            dropped: []
        };
        const before: string[] = [];
        const oldJs = JSON.parse(JSON.stringify(js));

        for (const [name, { state, propertyName }] of Object.entries(
            OLD_STATE_COLORS
        )) {
            if (isSet(js[name])) {
                const text = `${name}: ${js[name]};`;
                before.push(text);
                if (isStatePossible(state, widgetStyle)) {
                    setLook(js, state, { [propertyName]: js[name] });
                } else {
                    result.dropped.push(text);
                }
            }
            delete js[name];
        }

        if (js.blink) {
            before.push("blink: true;");
            js.animation = "blink";
        } else if (
            js.blink === false &&
            this.getValue(js, "animation") == "blink"
        ) {
            before.push("blink: false;");
            js.animation = "none";
        }
        delete js.blink;

        const css: string = js.css ?? "";
        delete js.css;
        if (css.trim()) {
            before.push(css.trim());
            try {
                this.convertCSS(js, info, css, result, widgetStyle);
            } catch (err) {
                console.error(err);
                result.unconverted.push(css);
            }
        }

        const dynamicCSS: string = js.dynamicCSS ?? "";
        delete js.dynamicCSS;
        if (dynamicCSS.trim()) {
            before.push(`Dynamic CSS: ${dynamicCSS.trim()}`);
            try {
                this.convertDynamicCSS(
                    js,
                    info,
                    dynamicCSS,
                    result,
                    widgetStyle
                );
            } catch (err) {
                console.error(err);
                result.unconverted.push(dynamicCSS);
            }
        }

        if (result.unconverted.length > 0) {
            js.unconvertedCSS = result.unconverted.join("\n");
        }

        if (before.length > 0) {
            result.before = before.join("\n");
            result.after = [
                ...getChanges(oldJs, js),
                ...[...info.parts].flatMap(([partName, partStyle]) => {
                    const name = partStyle.name ?? partName;
                    return getChanges({}, partStyle).map(
                        change => `${name}.${change}`
                    );
                })
            ].join("\n");
            this.convertedStyles.push(result);
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    private convertCSS(
        js: StyleJs,
        info: StyleInfo,
        css: string,
        result: ConvertedStyle,
        widgetStyle: WidgetStyle | undefined
    ) {
        const elements = parseCSS(css);

        // the widgets with this style
        const widgetTypes = widgetStyle
            ? [widgetStyle.widgetType]
            : [...(this.widgetTypes.get(js) ?? [])];

        const keyframes: { name: string; css: string }[] = [];

        // The declarations with the same selector are converted together, for
        // the shorthand properties.
        const blocks = new Map<
            string,
            { selector: Selector; text: string; declarations: Declaration[] }
        >();

        for (const element of elements) {
            if (element.type == "comm") {
                continue;
            }

            if (element.type == "@keyframes") {
                keyframes.push({
                    name: element.value.replace(/^@keyframes\s+/, "").trim(),
                    css: serialize(element)
                });
                continue;
            }

            if (element.type != "rule") {
                result.unconverted.push(serialize(element));
                continue;
            }

            const declarations = getDeclarations(element);
            if (declarations.length == 0) {
                continue;
            }

            for (const fullSelector of element.props as string[]) {
                const text = fullSelector.replace(/^\.x/, "");
                const selector = fullSelector.startsWith(".x")
                    ? parseSelector(text)
                    : undefined;
                if (!selector) {
                    (isUnknownElement(text, widgetTypes)
                        ? result.dropped
                        : result.unconverted
                    ).push(formatDeclarations(text, declarations));
                    continue;
                }

                const key = JSON.stringify(selector);
                const block = blocks.get(key);
                if (block) {
                    block.declarations.push(...declarations);
                } else {
                    blocks.set(key, {
                        selector,
                        text,
                        declarations: [...declarations]
                    });
                }
            }
        }

        let isAnimationUnconverted = false;

        for (const { selector, text, declarations } of [
            ...blocks.values()
        ].sort((a, b) => getOrder(a.selector) - getOrder(b.selector))) {
            const { unconverted, dropped } = isStatePossible(
                selector.state,
                widgetStyle
            )
                ? this.convertBlock(
                      js,
                      info,
                      selector,
                      declarations,
                      widgetTypes,
                      widgetStyle
                  )
                : { unconverted: [], dropped: declarations };

            // an animation without the keyframes doesn't work
            const isWorking = ({ property, value }: Declaration) =>
                !/^animation(-name)?$/.test(property) ||
                splitCSSValue(value).some(token =>
                    keyframes.some(({ name }) => name == token)
                );

            const newDropped = [
                ...dropped,
                ...unconverted.filter(declaration => !isWorking(declaration))
            ];
            if (newDropped.length > 0) {
                result.dropped.push(formatDeclarations(text, newDropped));
            }

            const newUnconverted = unconverted.filter(isWorking);
            if (newUnconverted.length > 0) {
                result.unconverted.push(
                    formatDeclarations(text, newUnconverted)
                );
                isAnimationUnconverted ||= newUnconverted.some(
                    ({ property }) => property.startsWith("animation")
                );
            }
        }

        for (const { name, css } of keyframes) {
            // "blinker" are the keyframes of the blink property
            (isAnimationUnconverted ||
            (name == "blinker" && this.getValue(js, "animation") == "blink")
                ? result.unconverted
                : result.dropped
            ).push(css);
        }
    }

    private convertBlock(
        js: StyleJs,
        info: StyleInfo,
        selector: Selector,
        declarations: Declaration[],
        widgetTypes: string[],
        widgetStyle: WidgetStyle | undefined
    ): Omit<Result, "look"> {
        const { state, notDisabled, part } = selector;

        if (part == "before" || part == "after") {
            return widgetStyle &&
                !getStyleTarget(
                    widgetStyle.widgetType,
                    widgetStyle.stylePropertyName
                ).properties?.includes("icon")
                ? { unconverted: declarations, dropped: [] }
                : this.convertIconBlock(
                      js,
                      info,
                      state,
                      part,
                      declarations,
                      widgetTypes
                  );
        }

        if (part != "element" && !this.isProject) {
            return { unconverted: declarations, dropped: [] };
        }

        if (part != "element") {
            return this.convertPart(
                js,
                info,
                selector,
                declarations,
                widgetTypes
            );
        }

        const converted = convertDeclarations(declarations, {
            kind: "element",
            getValue: name => this.getValue(js, name, state),
            isUsed: name => this.isUsed(js, name),
            addBitmap: url => this.addBitmap(url),
            isProjectColor: color => this.colorNames.has(color),
            isFlex: this.isFlex(info, widgetTypes),
            isTextAligned: widgetTypes.every(
                type =>
                    type == "NumberInputDashboardWidget" ||
                    (type == "ButtonDashboardWidget" &&
                        !this.isFlex(info, widgetTypes))
            ),
            defaults:
                (new Set(widgetTypes).size == 1 && DEFAULTS[widgetTypes[0]]) ||
                {}
        });

        if (!state && isDisplayFlex(declarations)) {
            info.isFlex = true;
        }
        if (notDisabled) {
            this.resetInDisabledState(js, converted.look);
        }
        if (widgetStyle) {
            removeUnusedProperties(converted, widgetStyle);
        }
        setLook(js, state, converted.look);
        return converted;
    }

    private isFlex(info: StyleInfo, widgetTypes: string[]) {
        return (
            info.isFlex || widgetTypes.some(type => FLEX_TYPES.includes(type))
        );
    }

    // A disabled widget has the look without this rule. All the properties of the
    // rule are changed in that state to what they would be.
    private resetInDisabledState(
        js: StyleJs,
        look: Look
    ) {
        const DEFAULTS: Look = {
            boxShadow: "none",
            textShadow: "none",
            textDecoration: "none",
            translateX: "0",
            translateY: "0",
            scale: 1,
            rotate: 0,
            opacity: 1,
            cursor: "default",
            // the browser has another look for a disabled button
            color: "revert",
            backgroundColor: "revert",
            fontFamily: "revert",
            fontSize: "revert",
            fontWeight: "revert",
            fontStyle: "revert"
        };
        const disabledLook: Look = {};
        for (const name of Object.keys(look)) {
            if (!isSet(getStateLook(js, "disabled")?.[name])) {
                const value = this.getValue(js, name) ?? DEFAULTS[name];
                if (value !== undefined) {
                    disabledLook[name] = value;
                }
            }
        }
        setLook(js, "disabled", disabledLook);
    }

    ////////////////////////////////////////////////////////////////////////////

    private convertIconBlock(
        js: StyleJs,
        info: StyleInfo,
        state: StyleStateName | undefined,
        position: IconPosition,
        declarations: Declaration[],
        widgetTypes: string[]
    ): Omit<Result, "look"> {
        const hasOwnIcon = isSet(js.icon) || isSet(js.iconImage);

        const { box, content, unconverted, dropped } = convertIcon(
            declarations,
            {
                box: info.iconBoxes[position],
                addBitmap: url => this.addBitmap(url),
                isProjectColor: color => this.colorNames.has(color)
            }
        );

        const usedPosition =
            content && !hasOwnIcon ? position : info.iconPosition;
        if (usedPosition && usedPosition != position) {
            if (content || (hasOwnIcon && !state)) {
                // only one icon is possible
                return { unconverted: declarations, dropped: [] };
            }
            // it could be used in the styles made from this one
        }

        const fullBox: IconBox = { ...info.iconBoxes[position], ...box };

        if (state) {
            const { fontFamily, isBlock, ...look } = box;
            setLook(js, state, {
                ...look,
                ...content,
                ...(content &&
                    this.getContentLook(js, position, fullBox, content, state))
            });
            return { unconverted, dropped };
        }

        info.iconBoxes[position] = fullBox;
        info.iconPosition = usedPosition;
        if (content) {
            info.isIconImage = "iconImage" in content;
        }
        if (usedPosition && usedPosition != position) {
            return { unconverted, dropped };
        }

        this.setIcon(js, info, position, fullBox, content, widgetTypes);
        return { unconverted, dropped };
    }

    private setIcon(
        js: StyleJs,
        info: StyleInfo,
        position: IconPosition,
        box: IconBox,
        content: Look | undefined,
        widgetTypes: string[]
    ) {
        const look: Look = { ...content };

        const { fontFamily, isBlock, ...boxLook } = box;
        const newLook: Look = boxLook;
        if (!isBlock && !this.isFlex(info, widgetTypes)) {
            delete newLook.iconWidth;
        }
        if (info.isIconImage) {
            // the size is of a text
            delete newLook.iconSize;
        }
        for (const [name, defaultValue] of Object.entries(DEFAULT_ICON_LOOK)) {
            const value = this.getValue(js, name);
            const newValue =
                newLook[name] ?? (isSet(value) ? defaultValue : undefined);
            if (newValue !== undefined && newValue !== value) {
                look[name] = newValue;
            }
        }

        if (content) {
            Object.assign(
                look,
                this.getContentLook(js, position, box, content)
            );
        }

        setLook(js, undefined, look);
    }

    // the position and the font of a new icon
    private getContentLook(
        js: StyleJs,
        position: IconPosition,
        { fontFamily }: IconBox,
        content: Look,
        state?: StyleStateName
    ) {
        const look: Look = {};

        const iconPosition = position == "after" ? "right" : "left";
        const oldIconPosition =
            this.getValue(js, "iconPosition", state) ?? "left";
        if (iconPosition != oldIconPosition) {
            look.iconPosition = iconPosition;
        }

        if (content.icon) {
            const iconFont = this.getValue(js, "iconFont", state);
            const newIconFont = isIconFont(
                fontFamily ?? this.getValue(js, "fontFamily", state)
            )
                ? iconFont && `"${ICON_FONT_FAMILY}"`
                : fontFamily ?? "inherit";
            if (newIconFont !== iconFont) {
                look.iconFont = newIconFont;
            }
        }

        return look;
    }

    ////////////////////////////////////////////////////////////////////////////

    private convertPart(
        js: StyleJs,
        info: StyleInfo,
        { state, part }: Selector,
        declarations: Declaration[],
        widgetTypes: string[]
    ): Omit<Result, "look"> {
        // (a style that is not used can be for any widget)
        const parts = (
            widgetTypes.length > 0 ? widgetTypes : Object.keys(PART_SELECTORS)
        )
            .map(widgetType => ({
                widgetType,
                partName: PART_SELECTORS[widgetType]?.[part]
            }))
            .filter(({ partName }) => partName)
            .slice(0, widgetTypes.length > 0 ? undefined : 1);

        if (parts.length == 0) {
            return { unconverted: [], dropped: declarations };
        }

        const result: Omit<Result, "look"> = { unconverted: [], dropped: [] };
        const partNames = new Set<string>();
        for (const { widgetType, partName } of parts) {
            if (partNames.has(partName)) {
                continue;
            }
            partNames.add(partName);

            const { unconverted, dropped } =
                partName == "spinner"
                    ? this.convertSpinner(js, info, state, declarations)
                    : this.convertPartDeclarations(
                          this.getPartStyle(js, info, partName),
                          state,
                          declarations,
                          { widgetType, stylePropertyName: partName }
                      );
            result.unconverted.push(...unconverted);
            result.dropped.push(...dropped);
        }
        return result;
    }

    private convertPartDeclarations(
        partStyle: StyleJs,
        state: StyleStateName | undefined,
        declarations: Declaration[],
        widgetStyle: WidgetStyle
    ): Omit<Result, "look"> {
        const converted = convertDeclarations(declarations, {
            kind: "part",
            getValue: name => this.getValue(partStyle, name, state),
            isUsed: name => this.isUsed(partStyle, name),
            addBitmap: url => this.addBitmap(url),
            isProjectColor: color => this.colorNames.has(color),
            isFlex: false,
            isTextAligned: true,
            defaults: {}
        });
        if (widgetStyle.stylePropertyName == "imageStyle") {
            // (these are ignored in the other parts)
            for (const { property, value } of declarations) {
                if (property == "width" || property == "height") {
                    converted.look[property] = stripPx(value);
                }
            }
        }
        removeUnusedProperties(converted, widgetStyle);
        setLook(partStyle, state, converted.look);
        return converted;
    }

    // The loader was an element with a round border, the moving part was the top
    // border.
    private convertSpinner(
        js: StyleJs,
        info: StyleInfo,
        state: StyleStateName | undefined,
        declarations: Declaration[]
    ): Omit<Result, "look"> {
        const isColor = ({ property }: Declaration) =>
            /^border(-.*)?-color$/.test(property);

        const { look, dropped } = convertDeclarations(
            declarations.filter(isColor),
            {
                kind: "part",
                getValue: () => undefined,
                isUsed: () => false,
                addBitmap: () => undefined,
                isProjectColor: color => this.colorNames.has(color),
                isFlex: false,
                isTextAligned: false,
                defaults: {}
            }
        );

        const colors = getSides(look.borderColor);
        if (colors) {
            const [movingPartColor, ringColor] = colors;
            setLook(this.getPartStyle(js, info, "ringStyle"), state, {
                color: ringColor
            });
            setLook(this.getPartStyle(js, info, "movingPartStyle"), state, {
                color: movingPartColor
            });
        }

        return {
            unconverted: declarations.filter(
                declaration => !isColor(declaration)
            ),
            dropped
        };
    }

    // A part of a project style is a new project style.
    private getPartStyle(js: StyleJs, info: StyleInfo, partName: string) {
        let partStyle = info.parts.get(partName);
        if (!partStyle) {
            const baseStyle = this.getBaseStyle(js);
            const basePartStyle =
                baseStyle && this.findPartStyle(baseStyle, partName);
            const base: StyleJs = basePartStyle
                ? { useStyle: basePartStyle.name }
                : {};
            partStyle = js.name
                ? this.addProjectStyle(
                      `${js.name}_${partName.replace(/Style$/, "")}`,
                      base
                  )
                : base;
            info.parts.set(partName, partStyle);
        }
        return partStyle;
    }

    ////////////////////////////////////////////////////////////////////////////

    private convertDynamicCSS(
        js: StyleJs,
        info: StyleInfo,
        dynamicCSS: string,
        result: ConvertedStyle,
        widgetStyle: WidgetStyle | undefined
    ) {
        const text = `/* Dynamic CSS */\n${dynamicCSS.trim()}`;

        if (!this.isProject) {
            result.unconverted.push(text);
            return;
        }

        if (widgetStyle?.stylePropertyName != "style") {
            // only the default style of a widget had it
            result.dropped.push(text);
            return;
        }

        const conditionalCSS = getConditionalCSS(dynamicCSS);
        if (conditionalCSS) {
            for (const { condition, css } of conditionalCSS) {
                if (!condition) {
                    this.convertCSS(js, info, css, result, widgetStyle);
                    continue;
                }

                const style = this.addProjectStyle("conditional_style", {});
                const styleInfo = makeStyleInfo();
                copyStyleInfo(styleInfo, info);
                this.infos.set(style, styleInfo);
                this.convertCSS(style, styleInfo, css, result, widgetStyle);
                (js.conditionalStyles ??= []).push({
                    style: style.name,
                    condition
                });
            }
            return;
        }

        if (!this.convertDynamicIcon(js, info, dynamicCSS, widgetStyle)) {
            result.unconverted.push(text);
        }
    }

    // `&:before { content: url('${condition ? "data:..." : "data:..."}'); }` ->
    // the icon is an expression with the names of the bitmaps
    private convertDynamicIcon(
        js: StyleJs,
        info: StyleInfo,
        dynamicCSS: string,
        widgetStyle: WidgetStyle
    ) {
        const template = splitTemplate(dynamicCSS.trim());
        if (!template) {
            return false;
        }
        const { start, expression, end } = template;

        const PLACEHOLDER = "data:image/png;base64,ICON";
        const elements = parseCSS(start + PLACEHOLDER + end);
        if (elements.length != 1 || elements[0].type != "rule") {
            return false;
        }
        const selector = parseSelector(
            (elements[0].props as string[])[0].replace(/^\.x/, "")
        );
        if (
            !selector ||
            (selector.part != "before" && selector.part != "after") ||
            selector.state
        ) {
            return false;
        }
        const position = selector.part;

        const { box, content, unconverted } = convertIcon(
            getDeclarations(elements[0]),
            {
                box: info.iconBoxes[position],
                addBitmap: url => (url == PLACEHOLDER ? "icon" : undefined),
                isProjectColor: color => this.colorNames.has(color)
            }
        );
        if (!content || !("iconImage" in content) || unconverted.length > 0) {
            return false;
        }

        // the images in the expression
        const urls: string[] = [];
        const newExpression = expression
            .replace(/"(data:[^"]*)"|'(data:[^']*)'/g, (_, a, b) => {
                urls.push(a ?? b);
                return JSON.stringify(this.addBitmap(a ?? b) ?? "");
            })
            .replace(/\s+/g, " ")
            .trim();
        const images = urls.map(getImage);
        if (images.length == 0 || images.includes(undefined)) {
            return false;
        }

        info.iconBoxes[position] = { ...info.iconBoxes[position], ...box };
        info.iconPosition = position;
        info.isIconImage = true;
        this.setIcon(
            js,
            info,
            position,
            info.iconBoxes[position],
            {
                iconExpression: newExpression,
                iconImage: undefined
            },
            [widgetStyle.widgetType]
        );
        delete js.iconImage;
        // (an SVG without a size has the width of its place)
        js.iconSize = getSvgSize(images[0]!) ?? js.iconWidth ?? "1em";
        return true;
    }
}

function makeStyleInfo(): StyleInfo {
    return {
        isFlex: false,
        iconBoxes: { before: {}, after: {} },
        iconPosition: undefined,
        isIconImage: false,
        parts: new Map()
    };
}

// the parts are found in the base styles, see findPartStyle
function copyStyleInfo(info: StyleInfo, baseInfo: StyleInfo) {
    info.isFlex = baseInfo.isFlex;
    info.iconBoxes = { ...baseInfo.iconBoxes };
    info.iconPosition = baseInfo.iconPosition;
    info.isIconImage = baseInfo.isIconImage;
}

function getDeclarations({ children }: StylisElement): Declaration[] {
    return (children as StylisElement[])
        .filter(({ type }) => type == "decl")
        .map(({ props, children }) => ({
            property: (props as string).toLowerCase(),
            value: (children as string).replace(/\s*!important$/, "").trim()
        }));
}

function isStatePossible(
    state: StyleStateName | undefined,
    widgetStyle: WidgetStyle | undefined
) {
    return (
        !state ||
        !widgetStyle ||
        !!getStyleTarget(widgetStyle.widgetType, widgetStyle.stylePropertyName)
            .states[state]
    );
}

// The rule is for an element that the widget doesn't have. The other widgets can
// have elements with class names known only by the user.
function isUnknownElement(selector: string, widgetTypes: string[]) {
    return (
        /^[ >]*\.[\w-]+$/.test(selector) &&
        widgetTypes.length > 0 &&
        widgetTypes.every(type =>
            [
                "TextDashboardWidget",
                "ButtonDashboardWidget",
                "RectangleDashboardWidget"
            ].includes(type)
        )
    );
}

////////////////////////////////////////////////////////////////////////////////

// The states are after the normal look and the icon is after the element. The
// rules that are not for the disabled state are the last, they don't change what
// is already in that state.
function getOrder({ state, notDisabled, part }: Selector) {
    return (
        (notDisabled ? 100 : 0) +
        (state ? STYLE_STATE_NAMES.indexOf(state) + 1 : 0) * 2 +
        (part == "element" ? 0 : 1)
    );
}

function isDisplayFlex(declarations: Declaration[]) {
    return declarations.some(
        ({ property, value }) =>
            property == "display" && /^(inline-)?flex$/.test(value)
    );
}

function getStateLook(js: StyleJs, state: StyleStateName): Look | undefined {
    return js.states?.find((stateJs: any) => stateJs.state == state);
}

function setStateLook(js: StyleJs, state: StyleStateName, look: Look) {
    const stateLook = getStateLook(js, state);
    if (stateLook) {
        Object.assign(stateLook, look);
    } else {
        (js.states ??= []).push({ state, ...look });
    }
}

function setLook(js: StyleJs, state: StyleStateName | undefined, look: Look) {
    if (Object.keys(look).length == 0) {
        return;
    }
    if (state) {
        setStateLook(js, state, look);
    } else {
        Object.assign(js, look);
        if (look.borderStyle == "none") {
            // there is no border
            delete js.borderSize;
            delete js.borderColor;
        }
    }
}

// The element of the widget with the style can't have these properties.
function removeUnusedProperties(
    { look, dropped }: Result,
    { widgetType, stylePropertyName }: WidgetStyle
) {
    const properties =
        getStyleTarget(widgetType, stylePropertyName).properties ??
        WIDGET_PROPERTIES;
    for (const [name, value] of Object.entries(look)) {
        if (!properties.includes(name)) {
            delete look[name];
            dropped.push({ property: name, value: `${value}` });
        }
    }
}

function getUniqueName(name: string, names: string[]) {
    if (!names.includes(name)) {
        return name;
    }
    let i = 2;
    while (names.includes(`${name}_${i}`)) {
        i++;
    }
    return `${name}_${i}`;
}

function serialize(element: StylisElement): string {
    if (typeof element.children == "string") {
        return element.type == "decl"
            ? `${element.props}: ${element.children};`
            : "";
    }
    return `${element.value.replace(/\.x\b/g, "&")} { ${element.children
        .map(serialize)
        .join(" ")} }`;
}

// for the list of the converted styles
function getChanges(oldJs: StyleJs, js: StyleJs) {
    const changes: string[] = [];

    const add = (prefix: string, oldLook: Look, look: Look) => {
        for (const [name, value] of Object.entries(look)) {
            if (
                [
                    "state",
                    "states",
                    "name",
                    "objID",
                    "unconvertedCSS",
                    "childStyles",
                    "conditionalStyles"
                ].includes(name) ||
                value === oldLook[name]
            ) {
                continue;
            }
            changes.push(
                `${prefix}${name}: ${
                    name == "icon"
                        ? [...value]
                              .map(ch =>
                                  ch > "~"
                                      ? `\\${ch.codePointAt(0)!.toString(16)}`
                                      : ch
                              )
                              .join("")
                        : value
                }`
            );
        }
    };

    add("", oldJs, js);
    for (const state of js.states ?? []) {
        add(
            `${state.state}.`,
            getStateLook(oldJs, state.state) ?? {},
            state
        );
    }
    for (const { style, condition } of (js.conditionalStyles ?? []).slice(
        oldJs.conditionalStyles?.length ?? 0
    )) {
        changes.push(`conditional style "${style}": ${condition}`);
    }
    return changes;
}
