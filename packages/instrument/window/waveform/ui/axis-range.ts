// The part of an axis that is shown: zoomed and moved, but never out of the
// axis.

export interface AxisRange {
    from: number;
    to: number;
}

export interface AxisLimits {
    min: number;
    max: number;
    // the shortest part shown
    minSpan: number;
}

// The range inside the limits, moved if it is out of them.
export function fitRange(
    { min, max, minSpan }: AxisLimits,
    { from, to }: AxisRange
): AxisRange {
    const span = Math.min(Math.max(to - from, minSpan), max - min);
    const start = Math.max(Math.min(from, max - span), min);
    return { from: start, to: start + span };
}

// The anchor stays where it is. A factor above 1 shows more.
export function zoomRange(
    limits: AxisLimits,
    { from, to }: AxisRange,
    factor: number,
    anchor: number
): AxisRange {
    const { min, max, minSpan } = limits;
    const span = Math.min(
        Math.max((to - from) * factor, Math.min(minSpan, max - min)),
        max - min
    );
    const start = anchor - ((anchor - from) / (to - from)) * span;
    return fitRange(limits, { from: start, to: start + span });
}

export function moveRange(
    limits: AxisLimits,
    { from, to }: AxisRange,
    distance: number
): AxisRange {
    return fitRange(limits, { from: from + distance, to: to + distance });
}

export function isSameAxisRange(a: AxisRange, b: AxisRange) {
    const tolerance = 1e-6 * Math.abs(a.to - a.from);
    return (
        Math.abs(a.from - b.from) <= tolerance &&
        Math.abs(a.to - b.to) <= tolerance
    );
}
