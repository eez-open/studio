// Icon of a style given by an expression: a character from the icon font (or any
// text) or the name of a bitmap. The CSS of the style uses these variables, see
// project-editor/features/style/dashboard-css.ts.
export function setStyleIcon(
    element: HTMLElement,
    value: any,
    getBitmap: (name: string) => string | undefined
) {
    const { style } = element;

    const set = (name: string, variable: string) => {
        if (style.getPropertyValue(name) !== variable) {
            style.setProperty(name, variable);
        }
    };

    if (value === undefined || value === null || value === "") {
        set("--eez-icon", "none");
        set("--eez-icon-image", "none");
        set("--eez-icon-image-size", "auto");
        return;
    }

    const url = getBitmap(value.toString());
    if (url) {
        set("--eez-icon", '""');
        set("--eez-icon-image", `url("${url.replace(/"/g, "%22")}")`);
        set("--eez-icon-image-size", "var(--eez-icon-size, 1em)");
    } else {
        set("--eez-icon", getCSSString(value.toString()));
        set("--eez-icon-image", "none");
        set("--eez-icon-image-size", "auto");
    }
}

export function getCSSString(text: string) {
    return `"${text.replace(/["\\]/g, "\\$&").replace(/\n/g, "\\a ")}"`;
}
