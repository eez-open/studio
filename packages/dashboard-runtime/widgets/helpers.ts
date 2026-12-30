import type { IPropertyWatch, WidgetContext } from "../registry";

export function getText(value: any) {
    return typeof value == "string" || typeof value == "number"
        ? value.toString()
        : "";
}

export function getNumber({ value }: IPropertyWatch, defaultValue: number) {
    return typeof value == "number" ? value : defaultValue;
}

export function isEnabled(enabled: IPropertyWatch) {
    return !enabled.isSet || !!enabled.value;
}

// keeps the selection of the user if there is no change
export function setText(element: HTMLElement, text: string) {
    if (element.textContent !== text) {
        element.textContent = text;
    }
}

export function setOpacity(element: HTMLElement, opacity: number | undefined) {
    element.style.opacity = opacity == undefined ? "" : opacity.toString();
}

// class names of the element, without those that are empty
export function setClassNames(element: HTMLElement, ...classNames: string[]) {
    const className = classNames.filter(className => className).join(" ");
    if (element.className !== className) {
        element.className = className;
    }
}

// The browser draws the control of a checkbox or a radio button until one of its
// parts has a style.
export function setControlClassNames(
    control: HTMLElement,
    context: WidgetContext
) {
    const controlStyle = context.getStyleClassName("controlStyle");
    const markStyle = context.getStyleClassName("markStyle");
    setClassNames(
        control,
        controlStyle || markStyle ? "form-check-input" : "",
        controlStyle,
        markStyle
    );
}

// For an element that has also other class names, not set by the widget. The
// returned function returns true if there is a change.
export function createPartClassNames(
    element: HTMLElement,
    context: WidgetContext,
    stylePropertyNames: string[]
) {
    let classNames: string[] = [];

    return () => {
        const newClassNames = stylePropertyNames
            .flatMap(name => context.getStyleClassName(name).split(" "))
            .filter(className => className);
        if (newClassNames.join() == classNames.join()) {
            return false;
        }
        element.classList.remove(...classNames);
        element.classList.add(...newClassNames);
        classNames = newClassNames;
        return true;
    };
}
