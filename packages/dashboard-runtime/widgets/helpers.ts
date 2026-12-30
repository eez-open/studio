import type { IPropertyWatch } from "../registry";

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
