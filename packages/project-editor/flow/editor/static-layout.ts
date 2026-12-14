// The children of a Container with the Static layout of an EEZ-GUI project
// when the Container is drawn in another size than its size in the project (a
// row or column sizes it, a timeline): eez-framework resizes each child by its
// Resizing (doStaticLayout and resizeWidget in gui/widget.cpp). getDrawnRect
// gives where the framework draws a child, getProjectRect the position and
// size in the project for a box the page editor gives a child (moved,
// resized).

import type { Rect } from "eez-studio-shared/geometry";

import {
    FIX_HEIGHT,
    FIX_WIDTH,
    PIN_TO_BOTTOM,
    PIN_TO_LEFT,
    PIN_TO_RIGHT,
    PIN_TO_TOP,
    type IResizing
} from "project-editor/flow/editor/resizing-widget-property";

// the size of a Container in the project and the size it is drawn in
export interface ContainerResize {
    originalWidth: number;
    originalHeight: number;
    width: number;
    height: number;
}

interface AxisResizing {
    pinStart: boolean;
    pinEnd: boolean;
    fix: boolean;
}

function getAxisResizing(
    resizing: IResizing | undefined,
    horizontal: boolean
): AxisResizing {
    const pinToEdge = resizing?.pinToEdge ?? 0;
    const fixSize = resizing?.fixSize ?? 0;
    return horizontal
        ? {
              pinStart: (pinToEdge & PIN_TO_LEFT) != 0,
              pinEnd: (pinToEdge & PIN_TO_RIGHT) != 0,
              fix: (fixSize & FIX_WIDTH) != 0
          }
        : {
              pinStart: (pinToEdge & PIN_TO_TOP) != 0,
              pinEnd: (pinToEdge & PIN_TO_BOTTOM) != 0,
              fix: (fixSize & FIX_HEIGHT) != 0
          };
}

// the integer division of C
function div(a: number, b: number) {
    return Math.trunc(a / b);
}

// resizeWidget of eez-framework on one axis: the start and the length of a
// child in a container drawn with the length `size` instead of `original`
function resizeAxis(
    start: number,
    length: number,
    original: number,
    size: number,
    resizing: AxisResizing
): [number, number] {
    const { pinStart, pinEnd, fix } = resizing;

    let drawnStart = start;
    let drawnEnd = start + length;

    if (!pinStart && !fix) {
        drawnStart = div(start * size, original);
    }

    if (pinEnd) {
        drawnEnd = size - (original - drawnEnd);
    } else if (!fix) {
        drawnEnd = div(drawnEnd * size, original);
    }

    if (fix) {
        if (pinStart && !pinEnd) {
            drawnEnd = drawnStart + length;
        } else if (pinEnd && !pinStart) {
            drawnStart = drawnEnd - length;
        } else if (!pinStart && !pinEnd) {
            const center = div((start + div(length, 2)) * size, original);
            drawnStart = center - div(length, 2);
            drawnEnd = drawnStart + length;
        }
    }

    return [drawnStart, drawnEnd - drawnStart];
}

// The value in the project, near `estimate`, that the framework draws nearest
// to `target` (`drawn` gives where it draws a value), of those the nearest to
// `current`. A move gives at least the next value drawn on the side of
// `target`: a pixel in the project can be more than one drawn pixel.
function toProjectValue(
    drawn: (value: number) => number,
    target: number,
    estimate: number,
    current: number,
    range: number,
    move: boolean
) {
    let best = current;
    let bestError = Math.abs(drawn(current) - target);
    for (let value = estimate - range; value <= estimate + range; value++) {
        const error = Math.abs(drawn(value) - target);
        if (
            error < bestError ||
            (error == bestError &&
                Math.abs(value - current) < Math.abs(best - current))
        ) {
            best = value;
            bestError = error;
        }
    }

    const currentDrawn = drawn(current);
    if (move && best == current && target != currentDrawn) {
        const direction = Math.sign(target - currentDrawn);
        for (let i = 1; i <= range; i++) {
            const value = current + i * direction;
            if (drawn(value) != currentDrawn) {
                return value;
            }
        }
    }

    return best;
}

// The start and the length in the project of a child that the page editor
// draws at drawnStart with drawnLength, for a child that is now at start with
// length in the project. What didn't change stays: a move keeps the length
// when the drawn length doesn't depend on the position (both edges pinned or
// both scaled), an edge that wasn't dragged stays where it is.
function unresizeAxis(
    drawnStart: number,
    drawnLength: number,
    start: number,
    length: number,
    original: number,
    size: number,
    resizing: AxisResizing
): [number, number] {
    const [currentStart, currentLength] = resizeAxis(
        start,
        length,
        original,
        size,
        resizing
    );

    if (drawnStart == currentStart && drawnLength == currentLength) {
        return [start, length];
    }

    const { pinStart, pinEnd, fix } = resizing;
    const difference = size - original;
    const toProject = (x: number) => Math.round((x * original) / size);
    // the values in the project around the estimate one of them is drawn at
    const range = Math.ceil(original / size) + 2;
    const move = drawnLength == currentLength;

    if (fix && !(pinStart && pinEnd)) {
        // drawn with its length in the project
        const newLength = drawnLength;
        let estimate;
        if (pinStart) {
            estimate = drawnStart;
        } else if (pinEnd) {
            estimate = drawnStart - difference;
        } else {
            estimate =
                toProject(drawnStart + div(newLength, 2)) - div(newLength, 2);
        }
        const newStart = toProjectValue(
            value => resizeAxis(value, newLength, original, size, resizing)[0],
            drawnStart,
            estimate,
            start,
            range,
            move
        );
        return [newStart, newLength];
    }

    // a pinned edge keeps its distance to its side of the container, the
    // other edges scale with the container
    const drawnStartOf = (value: number) =>
        pinStart ? value : div(value * size, original);
    const drawnEndOf = (value: number) =>
        pinEnd ? value + difference : div(value * size, original);

    const newStart =
        drawnStart == currentStart
            ? start
            : toProjectValue(
                  drawnStartOf,
                  drawnStart,
                  pinStart ? drawnStart : toProject(drawnStart),
                  start,
                  range,
                  move
              );

    if (move && pinStart == pinEnd) {
        return [newStart, length];
    }

    const drawnEnd = drawnStart + drawnLength;
    const end = start + length;
    let newEnd =
        drawnEnd == currentStart + currentLength
            ? end
            : toProjectValue(
                  drawnEndOf,
                  drawnEnd,
                  pinEnd ? drawnEnd - difference : toProject(drawnEnd),
                  end,
                  range,
                  move
              );
    if (newEnd <= newStart) {
        newEnd = newStart + 1;
    }
    return [newStart, newEnd - newStart];
}

// where the framework draws a child with the rect `rect` in the project
export function getDrawnRect(
    rect: Rect,
    resize: ContainerResize,
    resizing: IResizing | undefined
): Rect {
    const [left, width] = resizeAxis(
        rect.left,
        rect.width,
        resize.originalWidth,
        resize.width,
        getAxisResizing(resizing, true)
    );
    const [top, height] = resizeAxis(
        rect.top,
        rect.height,
        resize.originalHeight,
        resize.height,
        getAxisResizing(resizing, false)
    );
    return { left, top, width, height };
}

// the rect in the project of a child drawn at drawnRect, now at `rect` in the
// project
export function getProjectRect(
    drawnRect: Rect,
    rect: Rect,
    resize: ContainerResize,
    resizing: IResizing | undefined
): Rect {
    const [left, width] = unresizeAxis(
        drawnRect.left,
        drawnRect.width,
        rect.left,
        rect.width,
        resize.originalWidth,
        resize.width,
        getAxisResizing(resizing, true)
    );
    const [top, height] = unresizeAxis(
        drawnRect.top,
        drawnRect.height,
        rect.top,
        rect.height,
        resize.originalHeight,
        resize.height,
        getAxisResizing(resizing, false)
    );
    return { left, top, width, height };
}
