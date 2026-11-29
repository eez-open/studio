// The history feed of the Terminal design: the items in day sections, every
// row with a time column, a sent command and its response as one block,
// connects and disconnects as dividers and the file-like items as cards.
// Pairing is a view concern only, the history items are not changed.

import React from "react";
import { observer } from "mobx-react";
import { shell } from "electron";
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
import { instruments } from "instrument/instrument-object";

import {
    Button,
    IconButton,
    IconName,
    NoteStrip,
    SvgIcon,
    showToast
} from "instrument/window/terminal/ui";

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

// The Terminal this history is shown in (the Terminal tab, the terminal
// next to the scripts): Run again runs the command there. Not the terminal of
// the app store, that's the Terminal mounted last (also a hidden one).
export interface ITerminalCommands {
    canRunCommand: boolean;
    runCommand(command: string): void;
    fillCommand(command: string): void;
}

export const TerminalCommandsContext = React.createContext<
    ITerminalCommands | undefined
>(undefined);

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

// Run again (in the Terminal), right after the command text, shown when the
// row is hovered (or the button has the keyboard focus)
const RunAgainButton = observer(function RunAgainButton({
    command
}: {
    command: string;
}) {
    const terminal = React.useContext(TerminalCommandsContext);
    // only when the instrument is connected
    if (!terminal || !terminal.canRunCommand) {
        return null;
    }
    return (
        <IconButton
            className="EezStudio_Feed_RunAgain"
            icon="play"
            compact
            label="Run again (Shift+click to edit first)"
            onClick={event => {
                event.stopPropagation();
                if (event.shiftKey) {
                    terminal.fillCommand(command);
                } else {
                    terminal.runCommand(command);
                }
            }}
        />
    );
});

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
                        <>
                            <span
                                className="EezStudio_Feed_ScpiPrompt"
                                aria-hidden="true"
                            >
                                &gt;
                            </span>
                            <div className="EezStudio_Feed_ScpiSent">
                                <HistoryItemInstrumentInfo
                                    appStore={appStore}
                                    historyItem={request as HistoryItem}
                                />
                                <pre className="EezStudio_Feed_ScpiText">
                                    {command}
                                </pre>
                                <RunAgainButton command={command} />
                            </div>
                        </>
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
                            <ScpiResponse response={response} />
                        </div>
                    )}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////
// The grouped view: the commands and responses in boxes. Successive commands
// with a short one line response (or without a response) are one box with
// aligned columns: command -> response, a caption under it ("3 queries in
// 11 s"). A long response (under its command), an error (red) and anything
// else is a box of its own. Every command stays a row of the list (selected,
// measured on its own), a box is drawn by its rows.

// a command, a response or both (a box in the grouped view, lines of text in
// the feed)
export function isScpiRow(row: FeedRow) {
    if (row.kind == "pair") {
        return true;
    }
    return (
        row.item.type == "instrument/request" ||
        row.item.type == "instrument/answer"
    );
}

export function getScpiRowParts(row: FeedRow): {
    request?: IHistoryItem;
    answer?: IHistoryItem;
} {
    if (row.kind == "pair") {
        return { request: row.request, answer: row.answer };
    }
    if (row.item.type == "instrument/request") {
        return { request: row.item };
    }
    return { answer: row.item };
}

// longer commands and responses are in a box of their own
const GROUP_MAX_COMMAND = 48;
const GROUP_MAX_RESPONSE = 32;

// a row of a box of successive rows: a short command with a short one line
// response that is not an error, or without a response
export function isScpiGroupRow(row: FeedRow) {
    const { request, answer } = getScpiRowParts(row);
    if (!request) {
        return false;
    }
    const command = request.message;
    if (command.length > GROUP_MAX_COMMAND || command.indexOf("\n") != -1) {
        return false;
    }
    if (!answer) {
        return true;
    }
    const response = answer.message.trim();
    return (
        response.length <= GROUP_MAX_RESPONSE &&
        response.indexOf("\n") == -1 &&
        !isScpiError(response)
    );
}

// the longest line of the message, in characters (messages don't change);
// a collapsed response: also its "Show all (N lines)" link
const lineLengths = new WeakMap<IHistoryItem, number>();

function getLongestLine(item: IHistoryItem) {
    let length = lineLengths.get(item);
    if (length == undefined) {
        const lines = item.message.trim().split("\n");
        length = 0;
        for (const line of lines) {
            length = Math.max(length, line.length);
        }
        if (lines.length > RESPONSE_COLLAPSED_LINES) {
            length = Math.max(
                length,
                `Show all (${lines.length} lines)`.length
            );
        }
        lineLengths.set(item, length);
    }
    return length;
}

// "[instrument name] " before the text (the history of all instruments)
function getInstrumentInfoLength(appStore: IAppStore, item: IHistoryItem) {
    if (!appStore.oids) {
        return 0;
    }
    const instrument = instruments.get(item.oid);
    return instrument ? instrument.name.length + 4 : 0;
}

// the widths of the columns of a box of successive rows, in characters (0
// responses: commands only)
export interface IScpiGroupWidths {
    commandChars: number;
    responseChars: number;
}

export function getScpiGroupWidths(
    appStore: IAppStore,
    rows: FeedRow[]
): IScpiGroupWidths {
    let commandChars = 0;
    let responseChars = 0;
    for (const row of rows) {
        const { request, answer } = getScpiRowParts(row);
        if (request) {
            commandChars = Math.max(
                commandChars,
                getInstrumentInfoLength(appStore, request) +
                    getLongestLine(request)
            );
        }
        if (answer) {
            responseChars = Math.max(responseChars, getLongestLine(answer));
        }
    }
    return { commandChars, responseChars };
}

// "3 queries in 11 s · 11:07:23 to 11:07:34"
export function getScpiGroupCaption(rows: FeedRow[]) {
    let queries = 0;
    let commands = 0;
    for (const row of rows) {
        // a group row always has its command
        if (isQuery(getScpiRowParts(row).request!.message)) {
            queries++;
        } else {
            commands++;
        }
    }
    const counts: string[] = [];
    if (queries > 0) {
        counts.push(`${queries} ${queries == 1 ? "query" : "queries"}`);
    }
    if (commands > 0) {
        counts.push(`${commands} ${commands == 1 ? "command" : "commands"}`);
    }

    const from = getRowDate(rows[0]);
    const to = getRowDate(rows[rows.length - 1]);
    const duration = to.getTime() - from.getTime();
    const fromText = formatFeedTime(from);
    const toText = formatFeedTime(to);

    return (
        counts.join(", ") +
        " in " +
        (duration < 1000 ? "< 1 s" : formatConnectionDuration(duration)) +
        " · " +
        (fromText == toText ? fromText : `${fromText} to ${toText}`)
    );
}

export function ScpiGroupCaption({
    feedKey,
    caption
}: {
    // the key of the caption in the virtual list (measured)
    feedKey: string;
    caption: string;
}) {
    return (
        <div className="EezStudio_Feed_GroupCaptionRow" data-feed-key={feedKey}>
            <div />
            <div className="EezStudio_Feed_GroupCaption">{caption}</div>
        </div>
    );
}

function ScpiArrow() {
    return (
        <SvgIcon icon="arrowRight" size={14} className="EezStudio_Feed_Arrow" />
    );
}

// a row of a box of successive rows: the columns from the widths of the box
// (--command-ch, --response-ch); a box of commands only: room for Run again
// while it is shown
export const ScpiGroupRow = observer(
    class ScpiGroupRow extends React.Component<
        {
            appStore: IAppStore;
            request: IHistoryItem;
            answer?: IHistoryItem;
        } & IScpiGroupWidths
    > {
        static contextType = TerminalCommandsContext;
        declare context: React.ContextType<typeof TerminalCommandsContext>;

        render() {
            const { appStore, request, answer, commandChars, responseChars } =
                this.props;

            const command = request.message;

            return (
                <div
                    className={classNames("EezStudio_Feed_GroupRow", {
                        canRun: !!this.context?.canRunCommand,
                        commandsOnly: responseChars == 0
                    })}
                    style={
                        {
                            "--command-ch": commandChars,
                            "--response-ch": responseChars
                        } as React.CSSProperties
                    }
                >
                    <div className="EezStudio_Feed_GroupCommand">
                        <HistoryItemInstrumentInfo
                            appStore={appStore}
                            historyItem={request as HistoryItem}
                        />
                        <span className="EezStudio_Feed_CommandText">
                            <pre className="EezStudio_Feed_ScpiText">
                                {command}
                            </pre>
                            <RunAgainButton command={command} />
                        </span>
                    </div>
                    {responseChars > 0 && (
                        <>
                            <div className="EezStudio_Feed_GroupArrow">
                                {answer && <ScpiArrow />}
                            </div>
                            <div className="EezStudio_Feed_Response">
                                {answer && (
                                    <pre className="EezStudio_Feed_ScpiText">
                                        {answer.message.trim()}
                                    </pre>
                                )}
                            </div>
                        </>
                    )}
                </div>
            );
        }
    }
);

// a box of its own: an error (red), a long response (under the command), a
// long command, a response without a command
export const ScpiSoloBox = observer(
    class ScpiSoloBox extends React.Component<{
        appStore: IAppStore;
        request?: IHistoryItem;
        answer?: IHistoryItem;
    }> {
        render() {
            const { appStore, request, answer } = this.props;

            const command = request?.message ?? "";
            const response = answer ? answer.message.trim() : "";
            const error = answer ? isScpiError(response) : false;
            const stacked =
                !!answer &&
                (!request ||
                    response.length > GROUP_MAX_RESPONSE ||
                    response.indexOf("\n") != -1);

            return (
                <div
                    className={classNames("EezStudio_Feed_Solo", {
                        error,
                        stacked,
                        noResponse: !answer
                    })}
                >
                    {request && (
                        <div className="EezStudio_Feed_SoloLine">
                            <HistoryItemInstrumentInfo
                                appStore={appStore}
                                historyItem={request as HistoryItem}
                            />
                            <span className="EezStudio_Feed_CommandText">
                                <pre className="EezStudio_Feed_ScpiText">
                                    {command}
                                </pre>
                                <RunAgainButton command={command} />
                            </span>
                            {answer && <ScpiArrow />}
                            {answer && !stacked && (
                                <pre className="EezStudio_Feed_ScpiText EezStudio_Feed_Response">
                                    {response}
                                </pre>
                            )}
                        </div>
                    )}
                    {answer && stacked && (
                        <div className="EezStudio_Feed_SoloLine EezStudio_Feed_Response">
                            {!request && (
                                <HistoryItemInstrumentInfo
                                    appStore={appStore}
                                    historyItem={answer as HistoryItem}
                                />
                            )}
                            <ScpiResponse response={response} />
                        </div>
                    )}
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
