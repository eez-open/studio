import {
    CompiledKeyframe,
    CompiledRect,
    CompiledResizing,
    CompiledWidget,
    FIX_HEIGHT,
    FIX_WIDTH,
    PIN_TO_BOTTOM,
    PIN_TO_LEFT,
    PIN_TO_RIGHT,
    PIN_TO_TOP
} from "../compiled-dashboard";
import { ease } from "./easing";

////////////////////////////////////////////////////////////////////////////////

// Position and size of a widget inside of a parent that doesn't have its
// original size.
export function resizeRect(
    rect: CompiledRect,
    originalParentWidth: number,
    originalParentHeight: number,
    parentWidth: number,
    parentHeight: number,
    resizing: CompiledResizing | undefined
): CompiledRect {
    const pinToEdge = resizing ? resizing.pinToEdge : 0;
    const fixSize = resizing ? resizing.fixSize : 0;

    const [left, width] = resizeAxis(
        rect.left,
        rect.width,
        originalParentWidth,
        parentWidth,
        (pinToEdge & PIN_TO_LEFT) != 0,
        (pinToEdge & PIN_TO_RIGHT) != 0,
        (fixSize & FIX_WIDTH) != 0
    );

    const [top, height] = resizeAxis(
        rect.top,
        rect.height,
        originalParentHeight,
        parentHeight,
        (pinToEdge & PIN_TO_TOP) != 0,
        (pinToEdge & PIN_TO_BOTTOM) != 0,
        (fixSize & FIX_HEIGHT) != 0
    );

    return { left, top, width, height };
}

function resizeAxis(
    start: number,
    size: number,
    originalParentSize: number,
    parentSize: number,
    pinToStart: boolean,
    pinToEnd: boolean,
    fixedSize: boolean
) {
    const scale = parentSize / originalParentSize;
    const distanceToEnd = originalParentSize - (start + size);

    if (pinToStart && pinToEnd) {
        return [start, parentSize - distanceToEnd - start];
    }

    if (fixedSize) {
        if (pinToStart) {
            return [start, size];
        }
        if (pinToEnd) {
            return [parentSize - distanceToEnd - size, size];
        }
        return [(start + size / 2) * scale - size / 2, size];
    }

    const newStart = pinToStart ? start : start * scale;
    const newEnd = pinToEnd
        ? parentSize - distanceToEnd
        : (start + size) * scale;
    return [newStart, newEnd - newStart];
}

////////////////////////////////////////////////////////////////////////////////

type KeyframeProperty =
    | "left"
    | "top"
    | "width"
    | "height"
    | "scaleX"
    | "scaleY"
    | "rotate"
    | "opacity";

function getTimelineValue(
    timeline: CompiledKeyframe[],
    position: number,
    property: KeyframeProperty,
    initialValue: number
) {
    let value = initialValue;

    for (const keyframe of timeline) {
        if (position < keyframe.start) {
            continue;
        }

        const to = keyframe[property];

        if (position <= keyframe.end) {
            if (to) {
                const t = ease(
                    to.easingFunction,
                    keyframe.start == keyframe.end
                        ? 1
                        : (position - keyframe.start) /
                              (keyframe.end - keyframe.start)
                );

                value = interpolate(
                    value,
                    getControlValues(keyframe, property),
                    to.value,
                    t
                );
            }
            break;
        }

        if (to) {
            value = to.value;
        }
    }

    return value;
}

function getControlValues(
    keyframe: CompiledKeyframe,
    property: KeyframeProperty
) {
    if (property == "left") {
        return keyframe.controlPoints.filter((_, i) => i % 2 == 0);
    }
    if (property == "top") {
        return keyframe.controlPoints.filter((_, i) => i % 2 == 1);
    }
    return [];
}

// line, quadratic or cubic Bezier curve
function interpolate(
    from: number,
    controlValues: number[],
    to: number,
    t: number
) {
    let values = [from, ...controlValues, to];
    while (values.length > 1) {
        const nextValues = [];
        for (let i = 0; i < values.length - 1; i++) {
            nextValues.push((1 - t) * values[i] + t * values[i + 1]);
        }
        values = nextValues;
    }
    return values[0];
}

////////////////////////////////////////////////////////////////////////////////

export function getWidgetRect(
    widget: CompiledWidget,
    timelinePosition: number
): CompiledRect {
    const { rect, timeline } = widget;
    if (!timeline) {
        return rect;
    }

    const get = (property: "left" | "top" | "width" | "height") =>
        getTimelineValue(timeline, timelinePosition, property, rect[property]);

    return {
        left: get("left"),
        top: get("top"),
        width: get("width"),
        height: get("height")
    };
}

export function getWidgetEffects(
    widget: CompiledWidget,
    timelinePosition: number
) {
    const { timeline } = widget;
    if (!timeline) {
        return undefined;
    }

    const get = (
        property: "scaleX" | "scaleY" | "rotate" | "opacity",
        initialValue: number
    ) => getTimelineValue(timeline, timelinePosition, property, initialValue);

    return {
        opacity: get("opacity", 1),
        transform: `scale(${get("scaleX", 1)}, ${get("scaleY", 1)}) rotate(${get("rotate", 0)}deg)`
    };
}
