// What the user does with a time range of the history of BB3+: save it as a
// DLOG chart or as a recording of BB3+, protect it, delete it; and the bookmarks, also from the
// live view. The questions, the menus and the messages, ScopeView has the
// rest.

import * as notification from "eez-studio-ui/notification";

import type {
    HistoryScopeModel,
    ProtectedRange,
    ScopeModel
} from "instrument/window/waveform/ui/scope-model";
import { h, ICONS } from "instrument/window/waveform/ui/dom";
import { PopupMenu, type MenuItem } from "instrument/window/waveform/ui/popup-menu";
import {
    confirmDialog,
    textDialog
} from "instrument/window/waveform/ui/dialogs";
import {
    formatDateTime,
    formatDuration
} from "instrument/window/waveform/ui/date-axis";

// protected ranges listed in the menu, the newest ones
const MAX_RANGES_LISTED = 12;

interface TimeRange {
    label: string;
    start: number;
    end: number;
}

// what fails is shown to the user
export async function runAction(action: () => Promise<void>) {
    try {
        await action();
    } catch (err) {
        notification.error(err instanceof Error ? err.message : String(err));
    }
}

// The bookmark at the time, else now: at the click, not when the text is
// entered.
export function addBookmark(model: ScopeModel, time?: number) {
    return runAction(async () => {
        const bookmarkTime = time ?? (await model.getHistoryTime!());
        const text = await textDialog(
            "Add bookmark",
            [h("p", null, formatDateTime(bookmarkTime, 1e-3))],
            "Text",
            "Add"
        );
        if (text != undefined) {
            await model.addBookmark!(text, bookmarkTime);
            if (model.isLive) {
                notification.success("Bookmark added to the field history");
            }
        }
    });
}

// the time shown, and between the X markers if they are shown
export function getTimeRanges(history: HistoryScopeModel) {
    const { start, end } = history.getTimeWindow();
    const ranges: TimeRange[] = [{ label: "The time shown", start, end }];
    const { scopeMarkersX, scopeMarkerPositions } = history.settings;
    const { x1, x2 } = scopeMarkerPositions;
    if (scopeMarkersX && isFinite(x1) && isFinite(x2) && x1 != x2) {
        const { ref } = history.getFullTimeWindow();
        ranges.push({
            label: "Between the markers",
            start: ref + Math.min(x1, x2),
            end: ref + Math.max(x1, x2)
        });
    }
    return ranges;
}

// the action for the time shown, or for one of the ranges to choose from
export function chooseRange(
    history: HistoryScopeModel,
    button: HTMLElement,
    action: (start: number, end: number) => void
) {
    const ranges = getTimeRanges(history);
    if (ranges.length == 1) {
        action(ranges[0].start, ranges[0].end);
        return;
    }
    PopupMenu.show(button, () =>
        ranges.map(({ label, start, end }) => ({
            label,
            detail: formatDuration(end - start),
            onClick: () => action(start, end)
        }))
    );
}

// "2026-12-22 12:23:50 – 2026-12-22 12:24:50 (1 min)"
function formatRange(start: number, end: number) {
    const resolution = Math.min(1, (end - start) / 100);
    return `${formatDateTime(start, resolution)} – ${formatDateTime(end, resolution)} (${formatDuration(end - start)})`;
}

async function protectRange(
    history: HistoryScopeModel,
    start: number,
    end: number
) {
    const text = await textDialog(
        "Protect a time range",
        [
            h("p", null, formatRange(start, end)),
            h(
                "p",
                null,
                "BB3+ keeps everything it recorded in this time, also when it needs room for new values."
            )
        ],
        "Name",
        "Protect"
    );
    if (text != undefined) {
        await history.protect({ start, end, text });
        notification.success("The time range is protected");
    }
}

async function deleteRange(
    history: HistoryScopeModel,
    start: number,
    end: number
) {
    const ok = await confirmDialog(
        "Delete from the field history?",
        [
            h("p", null, formatRange(start, end)),
            h(
                "p",
                null,
                "All values and events of all modules recorded by BB3+ in this time (in whole seconds), not only the channels shown here. This can't be undone."
            )
        ],
        "Delete",
        true
    );
    if (ok) {
        await history.deleteRange(start, end);
        notification.success("Deleted from the field history");
    }
}

// the whole range with some time on both sides
function showRange(history: HistoryScopeModel, range: ProtectedRange) {
    const span = (range.end - range.start) * 1.2;
    history.setScopeView(span, (range.start + range.end + span) / 2);
}

async function saveRecording(
    history: HistoryScopeModel,
    start: number,
    end: number
) {
    const name = await textDialog(
        "Save as recording",
        [
            h("p", null, formatRange(start, end)),
            h(
                "p",
                null,
                "BB3+ makes a recording of the channels shown: their samples, and where there are none the averages of the seconds. It is kept until you delete it."
            )
        ],
        "Name",
        "Save"
    );
    if (name != undefined) {
        await history.saveRecording(name, start, end);
        notification.success("BB3+ makes the recording, see Recordings");
    }
}

// save a time range as a recording, protect and delete it, the protected
// ranges
export function showManageMenu(history: HistoryScopeModel, button: HTMLElement) {
    PopupMenu.show(button, () => {
        const ranges = getTimeRanges(history);
        const items: MenuItem[] = [
            { type: "header", label: "Save as recording" },
            ...ranges.map(({ label, start, end }) => ({
                label: `${label}...`,
                icon: ICONS.record,
                detail: formatDuration(end - start),
                title: "A recording of the channels shown, kept on BB3+ until it is deleted",
                onClick: () =>
                    void runAction(() => saveRecording(history, start, end))
            })),
            { type: "header", label: "Protect" },
            ...ranges.map(({ label, start, end }) => ({
                label,
                icon: ICONS.lock,
                detail: formatDuration(end - start),
                title: "It is kept also when room is needed for new values",
                onClick: () =>
                    void runAction(() => protectRange(history, start, end))
            }))
        ];

        const isProtected = history.protectedRanges;
        if (isProtected.length > 0) {
            items.push({ type: "header", label: "Protected" });
            for (const range of isProtected
                .slice(-MAX_RANGES_LISTED)
                .reverse()) {
                items.push({
                    label: range.text || "No name",
                    description: formatRange(range.start, range.end),
                    submenu: () => [
                        {
                            label: "Show",
                            icon: ICONS.eye,
                            onClick: () => showRange(history, range)
                        },
                        {
                            label: "Remove the protection",
                            icon: ICONS.close,
                            title: "Nothing is deleted now, but it is when room is needed for new values",
                            onClick: () =>
                                void runAction(() => history.unprotect(range))
                        }
                    ]
                });
            }
        }

        items.push(
            { type: "header", label: "Delete" },
            ...ranges.map(({ label, start, end }) => ({
                label: `${label}...`,
                icon: ICONS.trash,
                detail: formatDuration(end - start),
                danger: true,
                onClick: () =>
                    void runAction(() => deleteRange(history, start, end))
            }))
        );
        return items;
    });
}
