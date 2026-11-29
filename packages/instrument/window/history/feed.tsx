// The history feed of the Terminal design: the items in day sections, every
// row with a time column, a sent command and its response as one block,
// connects and disconnects as dividers and the file-like items as cards.
// Pairing is a view concern only, the history items are not changed.

import React from "react";
import { observer } from "mobx-react";
import { clipboard, shell } from "electron";
import classNames from "classnames";

import { formatDuration } from "eez-studio-shared/util";
import { beginTransaction, commitTransaction } from "eez-studio-shared/store";
import { getLocale } from "eez-studio-shared/i10n";
import {
    getTempDirPath,
    writeBinaryData
} from "eez-studio-shared/util-electron";

import type { IAppStore } from "instrument/window/history/history";
import type { IHistoryItem, HistoryItem } from "instrument/window/history/item";
import { logDelete, logUndelete } from "instrument/window/history/activity-log";
import { confirm } from "eez-studio-ui/dialog-electron";
import { HistoryItemInstrumentInfo } from "instrument/window/history/HistoryItemInstrumentInfo";

import {
    Button,
    IconButton,
    IconName,
    NoteStrip,
    SvgIcon,
    showToast
} from "instrument/window/terminal/ui";
import { DEFAULT_COMMAND_COLUMN } from "instrument/window/terminal/view-state";

////////////////////////////////////////////////////////////////////////////////

let locale: string | undefined;

export function getUserLocale() {
    if (!locale) {
        try {
            locale = getLocale();
        } catch (err) {
            locale = undefined;
        }
        locale = locale || navigator.language || "en-US";
    }
    return locale;
}

function pad2(value: number) {
    return value < 10 ? "0" + value : value.toString();
}

// HH:MM:SS, 24 hours
export function formatFeedTime(date: Date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(
        date.getSeconds()
    )}`;
}

// HH:MM
export function formatShortTime(date: Date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function getDayKey(date: Date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
        date.getDate()
    )}`;
}

export function startOfDay(date: Date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isSameDay(a: Date, b: Date) {
    return (
        a.getFullYear() == b.getFullYear() &&
        a.getMonth() == b.getMonth() &&
        a.getDate() == b.getDate()
    );
}

// "Today · Saturday, 28 November 2026", "Yesterday · ...", or the date
export function formatDayHeading(date: Date) {
    let text: string;
    try {
        text = new Intl.DateTimeFormat(getUserLocale(), {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        }).format(date);
    } catch (err) {
        text = date.toDateString();
    }

    const today = startOfDay(new Date());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (isSameDay(date, today)) {
        return "Today · " + text;
    }
    if (isSameDay(date, yesterday)) {
        return "Yesterday · " + text;
    }
    return text;
}

// "53 min 55 s"
export function formatConnectionDuration(duration: number) {
    return formatDuration(duration)
        .replace(/ m\b/, " min")
        .split(", ")
        .join(" ");
}

////////////////////////////////////////////////////////////////////////////////

// an SCPI error response: "-222,"Data out of range"" (code not 0)
export function isScpiError(text: string) {
    const match = text.trim().match(/^(-?\d+),"/);
    if (match) {
        return parseInt(match[1]) != 0;
    }
    return text.indexOf("**ERROR") != -1;
}

function copyText(text: string, what = "Copied") {
    clipboard.writeText(text);
    showToast(what);
}

////////////////////////////////////////////////////////////////////////////////

const CONNECTION_TYPES = [
    "instrument/connected",
    "instrument/disconnected",
    "instrument/connect-failed"
];

export type FeedRow =
    | { kind: "item"; key: string; item: IHistoryItem }
    | {
          kind: "pair";
          key: string;
          request: IHistoryItem;
          answer: IHistoryItem;
      };

export interface FeedDay {
    key: string;
    date: Date;
    rows: FeedRow[];
}

// the items that make sense in the scrapbook (only those rows are
// draggable, the others start the rubber band selection): files, captures,
// screenshots, charts, lists, tables, recordings and notes
export function isScrapbookItemType(type: string) {
    return (
        type.startsWith("instrument/file") ||
        type.startsWith("instrument/received") ||
        type == "instrument/chart" ||
        type == "instrument/plotter" ||
        type == "instrument/plotly" ||
        type == "instrument/tabulator" ||
        type == "instrument/list" ||
        type == "activity-log/media" ||
        type == "activity-log/note"
    );
}

export function getRowItems(row: FeedRow) {
    if (row.kind == "item") {
        return [row.item];
    }
    return [row.request, row.answer];
}

export function getRowDate(row: FeedRow) {
    if (row.kind == "item") {
        return row.item.date;
    }
    return row.request.date;
}

function isQuery(command: string) {
    return command.indexOf("?") != -1;
}

export function buildFeed(items: IHistoryItem[]): FeedDay[] {
    // a response belongs to the closest preceding query in the same
    // connection that has no response yet, or to the command right before it
    const requestOfAnswer = new Map<IHistoryItem, IHistoryItem>();
    const answerOfRequest = new Map<IHistoryItem, IHistoryItem>();
    const pending = new Map<string, IHistoryItem[]>();
    const previousOfOid = new Map<string, IHistoryItem>();

    for (const item of items) {
        if (CONNECTION_TYPES.indexOf(item.type) != -1) {
            pending.delete(item.oid);
        } else if (item.type == "instrument/request") {
            let list = pending.get(item.oid);
            if (!list) {
                list = [];
                pending.set(item.oid, list);
            }
            list.push(item);
        } else if (item.type == "instrument/answer") {
            const list = pending.get(item.oid);
            let request: IHistoryItem | undefined;
            if (list && list.length > 0) {
                let index = -1;
                for (let i = list.length - 1; i >= 0; i--) {
                    if (isQuery(list[i].message)) {
                        index = i;
                        break;
                    }
                }
                if (index == -1) {
                    const previous = previousOfOid.get(item.oid);
                    if (previous == list[list.length - 1]) {
                        index = list.length - 1;
                    }
                }
                if (index != -1) {
                    request = list[index];
                    list.splice(index, 1);
                }
            }
            if (request) {
                requestOfAnswer.set(item, request);
                answerOfRequest.set(request, item);
            }
        }
        previousOfOid.set(item.oid, item);
    }

    const rows: FeedRow[] = [];
    for (const item of items) {
        if (requestOfAnswer.has(item)) {
            continue;
        }
        const answer = answerOfRequest.get(item);
        if (answer) {
            rows.push({ kind: "pair", key: item.id, request: item, answer });
        } else {
            rows.push({ kind: "item", key: item.id, item });
        }
    }

    const days: FeedDay[] = [];
    // a day again (items not in the order of their date): another key
    const dayCounts = new Map<string, number>();
    let dayKey: string | undefined;
    for (const row of rows) {
        const date = getRowDate(row);
        const key = getDayKey(date);
        let day = days.length > 0 ? days[days.length - 1] : undefined;
        if (!day || dayKey != key) {
            dayKey = key;
            const count = (dayCounts.get(key) ?? 0) + 1;
            dayCounts.set(key, count);
            day = {
                key: count == 1 ? key : `${key}#${count}`,
                date: startOfDay(date),
                rows: []
            };
            days.push(day);
        }
        day.rows.push(row);
    }

    return days;
}

////////////////////////////////////////////////////////////////////////////////

export function DayHeading({
    date,
    feedKey
}: {
    date: Date;
    // the key of the heading in the virtual list (measured)
    feedKey?: string;
}) {
    return (
        <div className="EezStudio_Feed_DayHeading" data-feed-key={feedKey}>
            <span>{formatDayHeading(date)}</span>
        </div>
    );
}

////////////////////////////////////////////////////////////////////////////////

export function ConnectionDivider({
    kind,
    text,
    error
}: {
    kind: "connected" | "disconnected" | "failed" | "created";
    text: string;
    error?: string;
}) {
    return (
        <div className={classNames("EezStudio_Feed_Divider", kind)}>
            <span className="EezStudio_Feed_DividerDot" />
            <span className="EezStudio_Feed_DividerText">
                {text}
                {error && (
                    <span className="EezStudio_Feed_DividerError">
                        {" · " + error}
                    </span>
                )}
            </span>
            <span className="EezStudio_Feed_DividerLine" />
        </div>
    );
}

////////////////////////////////////////////////////////////////////////////////

const RESPONSE_COLLAPSED_LINES = 6;

// the terminal of the instrument window, if this history is shown in one
interface ITerminalCommands {
    canRunCommand: boolean;
    runCommand(command: string): void;
    fillCommand(command: string): void;
}

function getTerminal(appStore: IAppStore): ITerminalCommands | undefined {
    return (appStore as any).terminal ?? undefined;
}

// the response text, a long one collapsed to its first lines
function ScpiResponse({ response }: { response: string }) {
    const [showAll, setShowAll] = React.useState(false);

    const lines = response.split("\n");
    const collapsed = !showAll && lines.length > RESPONSE_COLLAPSED_LINES;
    const responseShown = collapsed
        ? lines.slice(0, RESPONSE_COLLAPSED_LINES).join("\n")
        : response;

    return (
        <div className="EezStudio_Feed_ScpiResponse">
            <pre className="EezStudio_Feed_ScpiText">{responseShown}</pre>
            {lines.length > RESPONSE_COLLAPSED_LINES && (
                <button
                    type="button"
                    className="EezStudio_Term_Link"
                    onClick={event => {
                        event.stopPropagation();
                        setShowAll(!showAll);
                    }}
                >
                    {collapsed
                        ? `Show all (${lines.length} lines)`
                        : "Show less"}
                </button>
            )}
        </div>
    );
}

// Run again (in the Terminal) and Copy
const CommandTools = observer(function CommandTools({
    appStore,
    command
}: {
    appStore: IAppStore;
    command: string;
}) {
    const terminal = getTerminal(appStore);
    return (
        <div className="EezStudio_Feed_RowTools">
            {terminal && (
                <IconButton
                    icon="play"
                    compact
                    label="Run again (Shift+click to edit first)"
                    disabled={!terminal.canRunCommand}
                    onClick={event => {
                        event.stopPropagation();
                        if (event.shiftKey) {
                            terminal.fillCommand(command);
                        } else {
                            terminal.runCommand(command);
                        }
                    }}
                />
            )}
            <IconButton
                icon="copy"
                compact
                label="Copy command"
                onClick={event => {
                    event.stopPropagation();
                    copyText(command);
                }}
            />
        </div>
    );
});

function ResponseTools({ response }: { response: string }) {
    return (
        <div className="EezStudio_Feed_RowTools">
            <IconButton
                icon="copy"
                compact
                label="Copy response"
                onClick={event => {
                    event.stopPropagation();
                    copyText(response);
                }}
            />
        </div>
    );
}

export const ScpiBlock = observer(
    class ScpiBlock extends React.Component<{
        appStore: IAppStore;
        request?: IHistoryItem;
        answer?: IHistoryItem;
    }> {
        render() {
            const { appStore, request, answer } = this.props;

            const command = request?.message ?? "";
            const response = answer ? answer.message.trim() : "";
            const error = answer ? isScpiError(response) : false;

            return (
                <div className="EezStudio_Feed_Scpi">
                    {request && (
                        <div className="EezStudio_Feed_ScpiSent">
                            <HistoryItemInstrumentInfo
                                appStore={appStore}
                                historyItem={request as HistoryItem}
                            />
                            <SvgIcon
                                icon="arrowRight"
                                size={14}
                                className="EezStudio_Feed_ScpiArrow"
                            />
                            <pre className="EezStudio_Feed_ScpiText">
                                {command}
                            </pre>
                            <CommandTools
                                appStore={appStore}
                                command={command}
                            />
                        </div>
                    )}
                    {answer && (
                        <div
                            className={classNames(
                                "EezStudio_Feed_ScpiReceived",
                                {
                                    error
                                }
                            )}
                        >
                            {!request && (
                                <HistoryItemInstrumentInfo
                                    appStore={appStore}
                                    historyItem={answer as HistoryItem}
                                />
                            )}
                            <SvgIcon
                                icon="arrowLeft"
                                size={14}
                                className="EezStudio_Feed_ScpiArrow"
                            />
                            <ScpiResponse response={response} />
                            <ResponseTools response={response} />
                        </div>
                    )}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////
// The table view: the successive commands and responses (rows of the
// feed) as one table with the Command and Response columns. The column
// widths come from --scpi-command-column on the list.

// the width of the command column, the border between the columns can be
// dragged (TerminalViewState)
export interface IScpiTableOptions {
    commandColumn: number;
    setCommandColumn(value: number, save?: boolean): void;
}

// a row of the table: a command, a response or both
export function isScpiTableRow(row: FeedRow) {
    if (row.kind == "pair") {
        return true;
    }
    return (
        row.item.type == "instrument/request" ||
        row.item.type == "instrument/answer"
    );
}

export function ScpiTableHead({
    options,
    feedKey
}: {
    options: IScpiTableOptions;
    // the key of the head in the virtual list (measured)
    feedKey: string;
}) {
    const columnsRef = React.useRef<HTMLDivElement>(null);

    const onMouseDown = (event: React.MouseEvent) => {
        const columns = columnsRef.current;
        if (event.button != 0 || !columns) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();

        const rect = columns.getBoundingClientRect();
        const onMove = (event: MouseEvent) => {
            options.setCommandColumn(
                (event.clientX - rect.left) / rect.width,
                false
            );
        };
        const onUp = (event: MouseEvent) => {
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup", onUp);
            document.body.classList.remove("EezStudio_Feed_ColumnResizing");
            options.setCommandColumn((event.clientX - rect.left) / rect.width);
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
        document.body.classList.add("EezStudio_Feed_ColumnResizing");
    };

    return (
        <div
            className="EezStudio_Feed_TableHeadRow"
            data-feed-key={feedKey}
            onClick={event => event.stopPropagation()}
        >
            <div />
            <div className="EezStudio_Feed_TableHead" ref={columnsRef}>
                <div className="EezStudio_Feed_TableHeadCell">Command</div>
                <div className="EezStudio_Feed_TableHeadCell">Response</div>
                <div
                    className="EezStudio_Feed_TableResize"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Command column width"
                    title="Drag to resize the columns, double-click for the default width"
                    onMouseDown={onMouseDown}
                    onDoubleClick={event => {
                        event.stopPropagation();
                        options.setCommandColumn(DEFAULT_COMMAND_COLUMN);
                    }}
                />
            </div>
        </div>
    );
}

export const ScpiTableRow = observer(
    class ScpiTableRow extends React.Component<{
        appStore: IAppStore;
        request?: IHistoryItem;
        answer?: IHistoryItem;
    }> {
        render() {
            const { appStore, request, answer } = this.props;

            const command = request?.message ?? "";
            const response = answer ? answer.message.trim() : "";
            const error = answer ? isScpiError(response) : false;

            return (
                <div className="EezStudio_Feed_TableRow">
                    <div className="EezStudio_Feed_TableCell command">
                        {request && (
                            <>
                                <HistoryItemInstrumentInfo
                                    appStore={appStore}
                                    historyItem={request as HistoryItem}
                                />
                                <pre className="EezStudio_Feed_ScpiText">
                                    {command}
                                </pre>
                                <CommandTools
                                    appStore={appStore}
                                    command={command}
                                />
                            </>
                        )}
                    </div>
                    <div
                        className={classNames(
                            "EezStudio_Feed_TableCell response",
                            { error, empty: !answer }
                        )}
                    >
                        {answer && (
                            <>
                                {!request && (
                                    <HistoryItemInstrumentInfo
                                        appStore={appStore}
                                        historyItem={answer as HistoryItem}
                                    />
                                )}
                                <ScpiResponse response={response} />
                                <ResponseTools response={response} />
                            </>
                        )}
                    </div>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export type CardTint =
    | "wave"
    | "image"
    | "file"
    | "chart"
    | "list"
    | "media"
    | "script"
    | "error";

export interface CardTag {
    label: string;
    color?: string;
    title?: string;
}

export interface CardAction {
    label: string;
    icon?: IconName;
    onClick: () => void;
    disabled?: boolean;
    title?: string;
}

export function deleteHistoryItem(
    appStore: IAppStore,
    historyItem: IHistoryItem
) {
    beginTransaction("Delete history item");
    logDelete(
        appStore.history.options.store,
        {
            oid: historyItem.oid,
            id: historyItem.id
        },
        {
            undoable: true
        }
    );
    commitTransaction();
}

// a deleted item (in the trash) back in the history
export function restoreHistoryItem(
    appStore: IAppStore,
    historyItem: IHistoryItem
) {
    beginTransaction("Restore history item");
    logUndelete(
        appStore.deletedItemsHistory.options.store,
        {
            oid: historyItem.oid,
            id: historyItem.id
        },
        {
            undoable: true
        }
    );
    commitTransaction();
}

// a deleted item (in the trash) gone forever
export function purgeHistoryItem(
    appStore: IAppStore,
    historyItem: IHistoryItem
) {
    confirm(
        "Delete permanently?",
        "This history item can't be restored afterwards.",
        () => {
            beginTransaction("Purge history item");
            logDelete(
                appStore.deletedItemsHistory.options.store,
                {
                    oid: historyItem.oid,
                    id: historyItem.id
                },
                {
                    deletePermanently: true
                }
            );
            commitTransaction();
        }
    );
}

// the file in a temporary folder, opened by the system
export async function openFileExternally(fileName: string, data: any) {
    try {
        const [tempDirPath] = await getTempDirPath();
        const filePath = tempDirPath + "/" + fileName;
        await writeBinaryData(filePath, data);
        const error = await shell.openPath(filePath);
        if (error) {
            showToast(error);
        }
    } catch (err: any) {
        showToast(err.toString());
    }
}

// The card of all the file-like history items: header (icon, title,
// subtitle, tags), preview, note strip, actions with Delete at the end.
export const AttachmentCard = observer(
    class AttachmentCard extends React.Component<
        {
            appStore: IAppStore;
            historyItem: HistoryItem;
            icon: IconName;
            tint: CardTint;
            title: string;
            titleTooltip?: string;
            subtitle?: React.ReactNode;
            tags?: CardTag[];
            body?: React.ReactNode;
            preview?: React.ReactNode;
            // the preview is zoomed by a click in it, Open does the same
            openWithPreview?: boolean;
            onOpen?: () => void;
            actions?: CardAction[];
            noNote?: boolean;
            audioNote?: boolean;
            noDelete?: boolean;
            // the height of the preview in px (default 260)
            previewHeight?: number;
        },
        { editingNote: boolean }
    > {
        state = { editingNote: false };

        previewRef = React.createRef<HTMLDivElement>();

        open = () => {
            if (this.props.onOpen) {
                this.props.onOpen();
                return;
            }
            const preview = this.previewRef.current?.querySelector(
                ".EezStudio_UnzoomedPreviewBody"
            ) as HTMLElement | null;
            preview?.click();
        };

        saveNote = (value: string | undefined) => {
            const { appStore, historyItem } = this.props;
            if (value !== historyItem.note) {
                beginTransaction(value ? "Edit note" : "Delete note");
                historyItem.setNote(appStore, value);
                commitTransaction();
            }
            this.setState({ editingNote: false });
        };

        render() {
            const { appStore, historyItem } = this.props;

            const canOpen =
                !!this.props.onOpen ||
                (!!this.props.openWithPreview && !!this.props.preview);

            const note = historyItem.note;

            return (
                <div
                    className="EezStudio_Feed_Card"
                    onDoubleClick={event => {
                        // no double click actions of the old items
                        event.stopPropagation();
                    }}
                >
                    <div className="EezStudio_Feed_CardHeader">
                        <div
                            className={classNames(
                                "EezStudio_Feed_CardIcon",
                                "tint-" + this.props.tint
                            )}
                        >
                            <SvgIcon icon={this.props.icon} size={16} />
                        </div>
                        <div className="EezStudio_Feed_CardTitles">
                            <div
                                className="EezStudio_Feed_CardTitle"
                                title={
                                    this.props.titleTooltip ?? this.props.title
                                }
                            >
                                <HistoryItemInstrumentInfo
                                    appStore={appStore}
                                    historyItem={historyItem}
                                />
                                {this.props.title}
                            </div>
                            {this.props.subtitle && (
                                <div className="EezStudio_Feed_CardSubtitle">
                                    {this.props.subtitle}
                                </div>
                            )}
                        </div>
                        {this.props.tags && this.props.tags.length > 0 && (
                            <div className="EezStudio_Feed_CardTags">
                                {this.props.tags.map((tag, i) => (
                                    <span
                                        key={i}
                                        className={classNames(
                                            "EezStudio_Feed_Tag",
                                            { colored: !!tag.color }
                                        )}
                                        title={tag.title}
                                        style={
                                            tag.color
                                                ? ({
                                                      "--tag-color": tag.color
                                                  } as React.CSSProperties)
                                                : undefined
                                        }
                                    >
                                        {tag.label}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    {this.props.body && (
                        <div className="EezStudio_Feed_CardBody">
                            {this.props.body}
                        </div>
                    )}

                    {this.props.preview && (
                        <div
                            className="EezStudio_Feed_CardPreview"
                            ref={this.previewRef}
                            style={
                                this.props.previewHeight
                                    ? ({
                                          "--preview-height":
                                              this.props.previewHeight + "px"
                                      } as React.CSSProperties)
                                    : undefined
                            }
                        >
                            {this.props.preview}
                        </div>
                    )}

                    {!this.props.noNote && (
                        <NoteStrip
                            className="EezStudio_Feed_CardNote"
                            note={note}
                            editing={this.state.editingNote}
                            onEdit={() => this.setState({ editingNote: true })}
                            onSave={this.saveNote}
                            onCancel={() =>
                                this.setState({ editingNote: false })
                            }
                        />
                    )}

                    {historyItem.renderMediaNote(appStore) && (
                        <div className="EezStudio_Feed_CardMediaNote">
                            {historyItem.renderMediaNote(appStore)}
                        </div>
                    )}

                    <div className="EezStudio_Feed_CardActions">
                        {canOpen && (
                            <Button
                                compact
                                icon="open"
                                onClick={event => {
                                    event.stopPropagation();
                                    this.open();
                                }}
                            >
                                Open
                            </Button>
                        )}
                        {(this.props.actions ?? []).map(action => (
                            <Button
                                key={action.label}
                                compact
                                icon={action.icon}
                                disabled={action.disabled}
                                title={action.title}
                                onClick={event => {
                                    event.stopPropagation();
                                    action.onClick();
                                }}
                            >
                                {action.label}
                            </Button>
                        ))}
                        {this.props.audioNote &&
                            historyItem.mediaNote == undefined && (
                                <Button
                                    compact
                                    icon="mic"
                                    onClick={event => {
                                        event.stopPropagation();
                                        historyItem.onAddMediaNote(appStore);
                                    }}
                                >
                                    Audio note
                                </Button>
                            )}
                        {!this.props.noNote &&
                            note == undefined &&
                            !this.state.editingNote && (
                                <Button
                                    compact
                                    quiet
                                    icon="plus"
                                    onClick={event => {
                                        event.stopPropagation();
                                        this.setState({ editingNote: true });
                                    }}
                                >
                                    Add note
                                </Button>
                            )}
                        <span className="EezStudio_Feed_Spacer" />
                        {historyItem.deleted ? (
                            <>
                                <Button
                                    compact
                                    icon="restore"
                                    title="Restore to the history"
                                    onClick={event => {
                                        event.stopPropagation();
                                        restoreHistoryItem(
                                            appStore,
                                            historyItem
                                        );
                                    }}
                                >
                                    Restore
                                </Button>
                                <IconButton
                                    icon="trash"
                                    compact
                                    tone="danger"
                                    label="Delete permanently"
                                    onClick={event => {
                                        event.stopPropagation();
                                        purgeHistoryItem(appStore, historyItem);
                                    }}
                                />
                            </>
                        ) : (
                            !this.props.noDelete && (
                                <IconButton
                                    icon="trash"
                                    compact
                                    tone="danger"
                                    label="Delete"
                                    onClick={event => {
                                        event.stopPropagation();
                                        deleteHistoryItem(
                                            appStore,
                                            historyItem
                                        );
                                    }}
                                />
                            )
                        )}
                    </div>
                </div>
            );
        }
    }
);

// a BB3+ color per theme: "Dark=#F8B440;Light=#A05C00;Legacy=#F8C858"
export function getThemeColor(value: string | undefined) {
    if (!value) {
        return undefined;
    }
    const dark =
        document.documentElement.getAttribute("data-bs-theme") == "dark";
    const parts = new Map<string, string>();
    for (const part of value.split(";")) {
        const [name, color] = part.split("=");
        if (color) {
            parts.set(name.trim().toLowerCase(), color.trim());
        } else if (name.trim().startsWith("#")) {
            parts.set("", name.trim());
        }
    }
    return (
        parts.get(dark ? "dark" : "light") ??
        parts.get("") ??
        parts.values().next().value
    );
}
