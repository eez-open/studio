// The list of the recordings of BB3+ in the Scope section: open one, save it
// in the history of the instrument, show its time in the field history, rename
// and delete it.

import * as notification from "eez-studio-ui/notification";

import type { BB3PlusInstrument } from "instrument/bb3plus/BB3PlusInstrument";
import { getRecordingName } from "instrument/bb3plus/HistoryModel";
import {
    canOpen,
    canSave,
    isActive,
    isFinished,
    type RecordingsModel
} from "instrument/bb3plus/RecordingsModel";
import type {
    HistoryRecording,
    RecordingState
} from "instrument/bb3plus/history-data";
import { formatSize } from "instrument/bb3plus/files-model";
import {
    BB3PlusView,
    PushStatus,
    ErrorText,
    ICONS,
    h,
    setText,
    setVisible,
    svgIcon
} from "instrument/bb3plus/components/dom";
import {
    formatDateTime,
    formatDuration
} from "instrument/window/waveform/ui/date-axis";
import { formatRate } from "instrument/window/waveform/ui/scope-common";
import {
    confirmDialog,
    textDialog
} from "instrument/window/waveform/ui/dialogs";
import { runAction } from "instrument/window/waveform/ui/history-actions";
import { PopupMenu, type MenuItem } from "instrument/window/waveform/ui/popup-menu";
import { logHistoryDlog } from "instrument/window/waveform/ui/ScopeView";
import {
    chipButton,
    ghostButton,
    toolbarCard,
    toolbarSection,
    toolbarStatusSection
} from "instrument/window/waveform/ui/toolbar";

const STATES: {
    [state in RecordingState]: { label: string; color: string; title: string };
} = {
    ARMED: { label: "Armed", color: "blue", title: "It waits for its trigger" },
    RUNNING: { label: "Running", color: "green", title: "It is recorded now" },
    DONE: { label: "", color: "", title: "" },
    INTERRUPTED: {
        label: "Interrupted",
        color: "amber",
        title: "BB3+ was switched off or stopped while it was recorded, it has the samples up to then"
    },
    SAVING: {
        label: "Saving",
        color: "blue",
        title: "BB3+ makes it of a part of the history"
    }
};

// of a period: from 1 s up its length, else the samples per second
function formatPeriod(period: number) {
    return period >= 1
        ? formatDuration(period)
        : formatRate(+(1 / period).toPrecision(4));
}

export class RecordingsView extends BB3PlusView {
    private model: RecordingsModel;
    private pushStatus: PushStatus;
    private error = new ErrorText();
    private summary = h("span", { className: "EezStudio_Scope_Muted" });
    private summarySection = toolbarSection(this.summary);
    private card: HTMLElement;
    private list = h("div", { className: "list" });
    private header: HTMLElement;
    private emptyText = h("div", { className: "EezStudio_Scope_Empty" });
    // the rows shown, by the recording: made again only when it changed
    private rows = new Map<number, { key: string; element: HTMLElement }>();

    // toolbarStart: an element in front of the toolbar
    constructor(bb3PlusInstrument: BB3PlusInstrument, toolbarStart: HTMLElement) {
        super(bb3PlusInstrument);
        this.model = bb3PlusInstrument.recordings;
        this.pushStatus = new PushStatus(bb3PlusInstrument);
        this.element.classList.add(
            "EezStudio_BB3Plus_Page",
            "EezStudio_BB3Plus_Recordings"
        );
        this.header = h(
            "div",
            { className: "recordings-header" },
            h("span", { className: "name" }, "Name"),
            h("span", null, "Started"),
            h("span", { className: "number" }, "Length"),
            h("span", { className: "number" }, "Columns"),
            h("span", { className: "number" }, "Rate"),
            h("span", { className: "number" }, "Size"),
            h("span", null)
        );
        this.card = h(
            "div",
            { className: "EezStudio_Scope_Card recordings-card" },
            this.header,
            this.list,
            this.emptyText
        );
        this.element.append(
            toolbarCard(
                toolbarSection(toolbarStart),
                this.summarySection,
                toolbarStatusSection(
                    this.pushStatus.element,
                    this.error.element
                )
            ),
            this.card
        );
        this.addDisposer(this.model.onChange(() => this.update()));
        this.update();
    }

    protected onVisibleChanged(visible: boolean) {
        this.model.setShown(visible);
    }

    destroy() {
        super.destroy();
        this.model.setShown(false);
    }

    private update() {
        const { recordings, error } = this.model;
        const { isPushConnected } = this.bb3PlusInstrument;
        this.pushStatus.update();
        this.error.update(isPushConnected ? error : undefined);

        const shown = (isPushConnected && recordings) || [];
        const size = shown.reduce((sum, { size }) => sum + size, 0);
        setText(
            this.summary,
            shown.length > 0
                ? `${shown.length} ${shown.length == 1 ? "recording" : "recordings"}, ${formatSize(size)}`
                : ""
        );
        setVisible(this.summarySection, shown.length > 0);
        // (the toolbar tells that there is no connection, or the error)
        setVisible(
            this.card,
            shown.length > 0 || (isPushConnected && !error)
        );
        setVisible(this.header, shown.length > 0);
        setVisible(this.emptyText, shown.length == 0);
        setText(
            this.emptyText,
            recordings
                ? "There are no recordings. Start one on BB3+, or save a time range of the History as a recording."
                : "Loading..."
        );

        const rows = new Map<number, { key: string; element: HTMLElement }>();
        for (const recording of shown) {
            const { id } = recording;
            const saving =
                this.model.saving?.id == id ? this.model.saving : undefined;
            const key = JSON.stringify([recording, saving?.progress]);
            const old = this.rows.get(id);
            rows.set(
                id,
                old?.key == key
                    ? old
                    : {
                          key,
                          element: this.createRow(recording, saving)
                      }
            );
        }
        const elements = Array.from(rows.values(), ({ element }) => element);
        if (
            elements.length != this.list.children.length ||
            elements.some((element, i) => element != this.list.children[i])
        ) {
            this.list.replaceChildren(...elements);
        }
        this.rows = rows;
    }

    private createRow(
        recording: HistoryRecording,
        saving: RecordingsModel["saving"]
    ) {
        const { id, from, to, state, file, size } = recording;
        const { label, color, title } = STATES[state];
        const openable = canOpen(recording);
        const isStarted = from > 0;
        const open = () => this.open(id);

        const buttons: HTMLElement[] = [];
        if (saving) {
            buttons.push(
                h(
                    "button",
                    {
                        type: "button",
                        className: "EezStudio_Scope_Chip",
                        title: "Cancel",
                        onclick: () => saving.cancel()
                    },
                    svgIcon(ICONS.close, 15),
                    saving.progress
                )
            );
        } else if (isActive(recording)) {
            buttons.push(
                chipButton(
                    ICONS.stop,
                    "Stop",
                    state == "ARMED"
                        ? "Don't wait for the trigger any more, nothing is recorded"
                        : "End the recording now",
                    () => void runAction(() => this.model.stop())
                )
            );
        } else if (canSave(recording)) {
            buttons.push(
                chipButton(
                    ICONS.wave,
                    "Save",
                    "Save the recording to the history of the instrument (a DLOG chart: all samples, zoomable later, CSV export)",
                    () => void runAction(() => this.save(id))
                )
            );
        }
        const moreButton: HTMLButtonElement = ghostButton(
            ICONS.more,
            "Open, show in the history, rename, delete",
            () =>
                PopupMenu.show(
                    moreButton,
                    () => this.getMenuItems(recording),
                    "right"
                )
        );
        buttons.push(moreButton);

        return h(
            "div",
            {
                className: "recording" + (openable ? " openable" : ""),
                oncontextmenu: (event: MouseEvent) => {
                    event.preventDefault();
                    PopupMenu.showAt(event.clientX, event.clientY, () =>
                        this.getMenuItems(recording)
                    );
                },
                onclick: (event: MouseEvent) => {
                    const target = event.target as HTMLElement;
                    if (openable && !target.closest("button")) {
                        open();
                    }
                }
            },
            h(
                "span",
                { className: "name" },
                openable
                    ? h(
                          "button",
                          {
                              type: "button",
                              className: "open",
                              title: "Open the recording",
                              onclick: open
                          },
                          getRecordingName(id, recording.name)
                      )
                    : h(
                          "span",
                          { className: "title" },
                          getRecordingName(id, recording.name)
                      ),
                label
                    ? h("span", { className: `state ${color}`, title }, label)
                    : null,
                file
                    ? h(
                          "span",
                          {
                              className: "file-mark",
                              title: `Its DLOG file: ${file}`
                          },
                          "DLOG"
                      )
                    : null,
                file && isFinished(recording) && size == 0
                    ? h(
                          "span",
                          {
                              className: "EezStudio_Scope_Muted",
                              title: "The samples of a recording with a file are deleted after some days, the file has them"
                          },
                          "only the file"
                      )
                    : null
            ),
            h(
                "span",
                null,
                isStarted ? formatDateTime(from) : ""
            ),
            h(
                "span",
                { className: "number" },
                isStarted ? formatDuration(to - from) : ""
            ),
            h("span", { className: "number" }, String(recording.columns)),
            h("span", { className: "number" }, formatPeriod(recording.period)),
            h("span", { className: "number" }, size > 0 ? formatSize(size) : ""),
            h("span", { className: "buttons" }, ...buttons)
        );
    }

    private getMenuItems(recording: HistoryRecording): MenuItem[] {
        const { id, from } = recording;
        const finished = isFinished(recording);
        return [
            {
                label: "Open",
                icon: ICONS.wave,
                disabled: !canOpen(recording),
                onClick: () => this.open(id)
            },
            {
                label: "Show in the history",
                icon: ICONS.history,
                title: "Its time and its fields in the field history, with some more on both sides",
                disabled: !(from > 0),
                onClick: () =>
                    void runAction(() =>
                        this.bb3PlusInstrument.showRecordingInHistory(id)
                    )
            },
            { type: "separator" },
            {
                label: "Rename...",
                icon: ICONS.edit,
                onClick: () => void runAction(() => this.rename(recording))
            },
            {
                label: "Delete...",
                icon: ICONS.trash,
                danger: true,
                disabled: !finished,
                onClick: () => void runAction(() => this.delete(recording))
            }
        ];
    }

    private open(id: number) {
        void runAction(() => this.bb3PlusInstrument.openRecording(id));
    }

    private async save(id: number) {
        const dlog = await this.model.exportDlog(id);
        if (dlog) {
            const { instrument, darkTheme } = this.bb3PlusInstrument;
            logHistoryDlog(instrument.id, dlog, {}, darkTheme);
        }
    }

    private async rename({ id, name }: HistoryRecording) {
        const newName = await textDialog(
            "Rename the recording",
            [],
            getRecordingName(id, ""),
            "Rename",
            name
        );
        if (newName != undefined && newName != name) {
            await this.model.rename(id, newName);
        }
    }

    private async delete({ id, name, from, to, file }: HistoryRecording) {
        const ok = await confirmDialog(
            "Delete the recording?",
            [
                h(
                    "p",
                    null,
                    `${getRecordingName(id, name)}, ${formatDateTime(from)}, ${formatDuration(to - from)}`
                ),
                h(
                    "p",
                    null,
                    file
                        ? `Its samples are deleted from BB3+, the DLOG file ${file} stays. This can't be undone.`
                        : "Its samples are deleted from BB3+. This can't be undone."
                )
            ],
            "Delete",
            true
        );
        if (ok) {
            await this.model.delete(id);
            notification.success("The recording is deleted");
        }
    }
}
