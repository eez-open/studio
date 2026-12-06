import type React from "react";

// The grid dots of the canvas of the page and action editors and of the
// run/debug view (Settings - Project Editor - Show grid dots): a dot at every
// 16 page pixels at 100%. When zoomed the spacing is doubled or halved, so on
// the screen the dots are always between 12 and 24 pixels apart, and always
// at the page coordinates which are multiples of the spacing.

const GRID_DOTS_SPACING = 16; // page px
const GRID_DOTS_MIN_SPACING = 12; // screen px

// the class of the canvas which shows the grid dots (the background image is
// in project-editor.less)
export const GRID_DOTS_CLASS_NAME = "EezStudio_FlowCanvas_GridDots";

// the size and the position of the background image of the canvas: (xt, yt)
// is where the page origin is on the canvas, scale is the zoom
export function getGridDotsStyle(
    xt: number,
    yt: number,
    scale: number
): React.CSSProperties {
    let spacing = GRID_DOTS_SPACING * scale;
    while (spacing < GRID_DOTS_MIN_SPACING) {
        spacing *= 2;
    }
    while (spacing >= 2 * GRID_DOTS_MIN_SPACING) {
        spacing /= 2;
    }

    // the dot is in the center of the background tile
    return {
        backgroundSize: `${spacing}px ${spacing}px`,
        backgroundPosition: `${xt - spacing / 2}px ${yt - spacing / 2}px`
    };
}
