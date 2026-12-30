// The class of a CSS known only at run time. It must be preprocessed the same
// way as the CSS of the styles, so Emotion is required here, but only if a
// dashboard needs it.
export function getDynamicCSSClassName(value: any): string {
    const { css } = require("@emotion/css") as typeof import("@emotion/css");

    // increased specificity, it has priority over the styles
    return css`
        &&&&& {
            ${value}
        }
    `;
}
