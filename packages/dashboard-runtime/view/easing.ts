type EasingFunction = (t: number) => number;

// The "in" functions, "out" is the same curve rotated and "in out" is one after
// another.

const power =
    (exponent: number): EasingFunction =>
    t =>
        Math.pow(t, exponent);

const sine: EasingFunction = t => 1 - Math.cos((t * Math.PI) / 2);

const exponential: EasingFunction = t =>
    t === 0 ? 0 : Math.pow(2, 10 * (t - 1));

const circular: EasingFunction = t => 1 - Math.sqrt(1 - t * t);

const BACK_OVERSHOOT = 1.70158;

const back =
    (overshoot: number): EasingFunction =>
    t =>
        t * t * ((overshoot + 1) * t - overshoot);

const elastic =
    (period: number): EasingFunction =>
    t =>
        t === 0 || t === 1
            ? t
            : -Math.pow(2, 10 * (t - 1)) *
              Math.sin(((10 * (t - 1) - period / 4) * 2 * Math.PI) / period);

// a ball that falls to 1 and bounces three times: middle of the parabola and
// its value there
const BOUNCES = [
    { end: 1 / 2.75, middle: 0, value: 0 },
    { end: 2 / 2.75, middle: 1.5 / 2.75, value: 0.75 },
    { end: 2.5 / 2.75, middle: 2.25 / 2.75, value: 0.9375 },
    { end: Infinity, middle: 2.625 / 2.75, value: 0.984375 }
];

const bounceOut: EasingFunction = t => {
    const { middle, value } = BOUNCES.find(({ end }) => t < end)!;
    return 2.75 * 2.75 * (t - middle) * (t - middle) + value;
};

const reverse =
    (f: EasingFunction): EasingFunction =>
    t =>
        1 - f(1 - t);

const inOut =
    (f: EasingFunction): EasingFunction =>
    t =>
        t < 0.5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2;

const easingFunctions: { [name: string]: EasingFunction } = {
    linear: t => t
};

function add(
    name: string,
    easeIn: EasingFunction,
    easeOut = reverse(easeIn),
    easeInOut = inOut(easeIn)
) {
    easingFunctions[`easeIn${name}`] = easeIn;
    easingFunctions[`easeOut${name}`] = easeOut;
    easingFunctions[`easeInOut${name}`] = easeInOut;
}

add("Quad", power(2));
add("Cubic", power(3));
add("Quart", power(4));
add("Quint", power(5));
add("Sine", sine);
add("Expo", exponential);
add("Circ", circular);
add(
    "Back",
    back(BACK_OVERSHOOT),
    undefined,
    inOut(back(BACK_OVERSHOOT * 1.525))
);
add("Elastic", elastic(3), undefined, inOut(elastic(4.5)));
add("Bounce", reverse(bounceOut), bounceOut);

export function ease(easingFunction: string, t: number) {
    return (easingFunctions[easingFunction] ?? easingFunctions.linear)(t);
}
