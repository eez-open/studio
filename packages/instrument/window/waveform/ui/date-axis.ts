// The date and time on the time axis of the history: the times are UTC
// (seconds since 1970), shown in the local time.

import {
    formatTime,
    getTickStep,
    getTicksWithStep
} from "instrument/window/waveform/ui/scope-common";

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

export interface DateTick {
    time: number;
    label: string;
}

const MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
];

function pad(value: number, length = 2) {
    return String(value).padStart(length, "0");
}

export function formatDate(time: number) {
    const date = new Date(time * 1000);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// "2026-12-22 14:03:05", with as many digits after the seconds as the
// resolution (seconds) has, at most microseconds
export function formatDateTime(time: number, resolution: number = 1) {
    const digits = Math.min(
        6,
        Math.max(0, Math.ceil(-Math.log10(resolution) - 1e-6))
    );
    const unit = Math.pow(10, digits);
    const rounded = Math.round(time * unit);
    const seconds = Math.floor(rounded / unit);
    const date = new Date(seconds * 1000);
    const fraction = digits
        ? "." + pad(Math.round(rounded - seconds * unit), digits)
        : "";
    return `${formatDate(seconds)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${fraction}`;
}

// a length of time: "250 ms", "30 s", "1.5 h", "7 d"
export function formatDuration(seconds: number) {
    const text = (value: number, unit: string) =>
        `${+value.toPrecision(3)} ${unit}`;
    return seconds < MINUTE
        ? formatTime(+seconds.toPrecision(3))
        : seconds < HOUR
          ? text(seconds / MINUTE, "min")
          : seconds < DAY
            ? text(seconds / HOUR, "h")
            : `${+(seconds / DAY).toFixed(seconds < 100 * DAY ? 1 : 0)} d`;
}

// the steps from a second to a day
const STEPS = [
    1,
    2,
    5,
    10,
    15,
    30,
    MINUTE,
    2 * MINUTE,
    5 * MINUTE,
    10 * MINUTE,
    15 * MINUTE,
    30 * MINUTE,
    HOUR,
    2 * HOUR,
    3 * HOUR,
    6 * HOUR,
    12 * HOUR
];
const DAY_STEPS = [1, 2, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];

// The ticks from start to end, about count of them, at whole local times;
// step: the seconds between them (of months about); context: the date of
// the labels, for a line under them.
export function getDateTicks(start: number, end: number, count: number) {
    const ticks: DateTick[] = [];
    const rough = (end - start) / Math.max(1, count);
    const first = new Date(start * 1000);
    const year = first.getFullYear();
    const month = first.getMonth();
    const day = first.getDate();
    let step: number;
    let context = "";
    // of the rounding of the times
    const error = (end - start) * 1e-6;
    const add = (time: number, label: string) => {
        if (time >= start - error && time <= end + error) {
            ticks.push({ time, label });
        }
    };
    const contextDate = () => {
        const from = formatDate(start);
        const to = formatDate(end);
        return from == to ? from : `${from} – ${to}`;
    };

    if (rough < 0.7) {
        // parts of a second: the labels are seconds, the minute under them
        const base = Math.floor(start);
        step = getTickStep(start - base, end - base, count);
        const digits = Math.max(0, Math.ceil(-Math.log10(step) - 1e-6));
        for (const tick of getTicksWithStep(
            start - base - error,
            end - base + error,
            step
        )) {
            const seconds = new Date(
                (base + Math.floor(tick + step * 1e-3)) * 1000
            ).getSeconds();
            const fraction = tick - Math.floor(tick + step * 1e-3);
            add(
                base + tick,
                `${pad(seconds)}${digits ? "." + pad(Math.round(fraction * Math.pow(10, digits)), digits) : ""} s`
            );
        }
        context = formatDateTime(start).slice(0, -3);
    } else if (rough < DAY * 0.7) {
        step = STEPS.find(step => step >= rough * 0.7) ?? DAY;
        // each day from its midnight, so also with a daylight saving change
        for (let i = 0; ; i++) {
            const midnight = new Date(year, month, day + i).getTime() / 1000;
            if (midnight > end) {
                break;
            }
            const from = Math.max(
                0,
                Math.floor((start - midnight) / step) - HOUR / step
            );
            let previous = -Infinity;
            for (let j = Math.floor(from); j * step < DAY; j++) {
                const seconds = j * step;
                if (midnight + seconds > end + HOUR) {
                    break;
                }
                const date = new Date(
                    year,
                    month,
                    day + i,
                    Math.floor(seconds / HOUR),
                    Math.floor(seconds / MINUTE) % 60,
                    seconds % 60
                );
                const time = date.getTime() / 1000;
                if (time <= previous) {
                    // an hour that is not there
                    continue;
                }
                previous = time;
                add(
                    time,
                    seconds == 0 && step >= HOUR
                        ? `${date.getDate()} ${MONTHS[date.getMonth()]}`
                        : `${pad(date.getHours())}:${pad(date.getMinutes())}` +
                              (step < MINUTE ? `:${pad(date.getSeconds())}` : "")
                );
            }
        }
        context = contextDate();
    } else if (rough < 20 * DAY) {
        const days = DAY_STEPS.find(days => days * DAY >= rough * 0.7) ?? 14;
        step = days * DAY;
        // the weeks from Monday
        const number =
            Math.floor(Date.UTC(year, month, day) / 1000 / DAY) - 4;
        for (let i = -(number % days); ; i += days) {
            const date = new Date(year, month, day + i);
            const time = date.getTime() / 1000;
            if (time > end) {
                break;
            }
            add(time, `${date.getDate()} ${MONTHS[date.getMonth()]}`);
        }
        context = contextDate();
    } else {
        const months =
            MONTH_STEPS.find(months => months * 30 * DAY >= rough * 0.7) ??
            Math.ceil(rough / (365 * DAY)) * 12;
        step = months * 30 * DAY;
        const number = year * 12 + month;
        for (let i = number - (number % months); ; i += months) {
            const date = new Date(Math.floor(i / 12), i % 12, 1);
            const time = date.getTime() / 1000;
            if (time > end) {
                break;
            }
            add(
                time,
                months >= 12
                    ? String(date.getFullYear())
                    : `${MONTHS[date.getMonth()]} ${date.getFullYear()}`
            );
        }
    }
    return { ticks, step, context };
}
