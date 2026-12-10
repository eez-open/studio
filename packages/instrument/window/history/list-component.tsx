import { Menu, MenuItem } from "@electron/remote";
import { clipboard } from "electron";
import React from "react";
import { flushSync } from "react-dom";
import { IObservableValue, action, makeObservable, runInAction } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import type {
    History,
    IAppStore,
    SelectHistoryItemsSpecification
} from "instrument/window/history/history";
import type { IHistoryItem } from "instrument/window/history/item";
import { historySessions, SESSION_FREE_ID } from "./session/store";
import {
    buildFeed,
    DayHeading,
    FeedDay,
    FeedRow,
    formatDayHeading,
    formatFeedTime,
    getRowDate,
    getRowItems,
    getScpiGroupCaption,
    getScpiGroupWidths,
    getScpiRowParts,
    IScpiGroupWidths,
    isScpiGroupRow,
    isScpiRow,
    isScrapbookItemType,
    ScpiBlock,
    ScpiGroupCaption,
    ScpiGroupRow,
    ScpiSoloBox
} from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

// mouse has to move this many pixels before rubber band selection starts,
// so a simple click on the empty space still deselects all items
const CONF_RUBBER_BAND_DRAG_THRESHOLD = 4;
// when mouse is this close to the top or bottom edge, the list is scrolled
const CONF_RUBBER_BAND_SCROLL_EDGE = 40;
// max. scroll speed in pixels per frame, reached when mouse is
// CONF_RUBBER_BAND_SCROLL_EDGE pixels outside of the list
const CONF_RUBBER_BAND_MAX_SCROLL_SPEED = 30;

export const CLIPBOARD_DATA_TYPE = "application/eez-studio-history-item";
export const CLIPBOARD_STORE_TYPE = "application/eez-studio-history-item-store";

////////////////////////////////////////////////////////////////////////////////

export class ErrorBoundary extends React.Component<
    { children?: React.ReactNode; id: string },
    { hasError: boolean }
> {
    constructor(props: any) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(error: any) {
        return { hasError: true };
    }

    componentDidCatch(error: any, info: any) {
        console.error(error, info);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="EezStudio_HistoryItemRenderError">
                    Error while rendering history item {this.props.id}!
                </div>
            );
        }

        return this.props.children;
    }
}

////////////////////////////////////////////////////////////////////////////////

export interface ISelection {
    items: IHistoryItem[];
    selectItems(historyItems: IHistoryItem[]): void;
}

////////////////////////////////////////////////////////////////////////////////

const CLIPBOARD_COMMAND_PROMPT = "> ";
const CLIPBOARD_INDENT = "  "; // same width as the prompt

function indentLines(text: string, firstLinePrefix: string) {
    return text
        .split("\n")
        .map((line, i) =>
            i == 0
                ? firstLinePrefix + line
                : line.length > 0
                ? CLIPBOARD_INDENT + line
                : line
        )
        .join("\n");
}

// Commands are prefixed with a shell like prompt and answers are indented
// to line up with the command text.
function formatClipboardText(historyItem: IHistoryItem, text: string) {
    if (historyItem.type == "instrument/request") {
        return indentLines(text, CLIPBOARD_COMMAND_PROMPT);
    }
    if (historyItem.type == "instrument/answer") {
        return indentLines(text, CLIPBOARD_INDENT);
    }
    return text;
}

// Single selected image is copied as image, otherwise the text of all
// selected items (in chronological order) is copied, one item per line.
// Single item is copied as is, without prompt or indentation.
export function copyHistoryItemsToClipboard(historyItems: IHistoryItem[]) {
    if (historyItems.length == 1) {
        const image = historyItems[0].getClipboardImage();
        if (image) {
            clipboard.writeImage(image);
            return;
        }
    }

    const texts: string[] = [];

    historyItems
        .slice()
        .sort((a, b) => a.date.getTime() - b.date.getTime())
        .forEach(historyItem => {
            try {
                const text = historyItem.getClipboardText();
                if (text != undefined) {
                    texts.push(
                        historyItems.length > 1
                            ? formatClipboardText(historyItem, text)
                            : text
                    );
                }
            } catch (err) {
                console.error(err);
            }
        });

    if (texts.length > 0) {
        clipboard.writeText(texts.join("\n"));
    }
}

interface IItemsListProps {
    appStore: IAppStore;
    selection: ISelection;
    selectHistoryItemsSpecification:
        | SelectHistoryItemsSpecification
        | undefined;
    getAllItemsBetween: (
        fromItem: IHistoryItem,
        toItem: IHistoryItem
    ) => IHistoryItem[];
    isDeletedItemsHistory: boolean;
    deleteSelectedHistoryItems: () => void;
    showInHistory?: () => void;
}

// One row of the list: one history item, or more of them shown together
// (a command and its response). Selection, context menu and drag work on all
// the items of the row.
export const ItemEnclosure = observer(
    class ItemEnclosure extends React.Component<
        IItemsListProps & {
            items: IHistoryItem[];
            viewType: "chat" | "thumbs";
            thumbnailSize?: number;
            showCheckbox: boolean;
            className?: string;
            children?: React.ReactNode;
            // the key of the row in the virtual list (measured)
            feedKey?: string;
            // can be dragged to the scrapbook (default: yes)
            draggable?: boolean;
        }
    > {
        get primary() {
            return this.props.items[0];
        }

        get selected() {
            return this.props.items.every(item => item.selected);
        }

        // shown selected when one of its items is (e.g. a search result)
        get highlighted() {
            return this.props.items.some(item => item.selected);
        }

        render() {
            const { items, viewType } = this.props;
            const historyItem = this.primary;

            const className = classNames(
                "EezStudio_HistoryItemEnclosure",
                items.map(item => `EezStudio_HistoryItem_${item.id}`),
                {
                    selected:
                        !this.props.selectHistoryItemsSpecification &&
                        this.highlighted,
                    disablePreview: this.props.showCheckbox
                },
                viewType,
                this.props.className
            );

            let style;
            if (viewType === "thumbs") {
                style = {
                    "--historyItemThumbnailSize":
                        this.props.thumbnailSize + "px"
                } as React.CSSProperties;
            }

            return (
                <div
                    className={className}
                    style={style}
                    data-history-item-id={historyItem.id}
                    data-history-item-ids={items.map(item => item.id).join(",")}
                    data-feed-key={this.props.feedKey}
                    onMouseDown={event => {
                        if (event.target instanceof HTMLAnchorElement) {
                            // ignore <a>
                            return;
                        }

                        if (this.props.selectHistoryItemsSpecification) {
                            return;
                        }

                        // this is to prevent text selection with the SHIFT key
                        if (event.shiftKey) {
                            event.preventDefault();
                        }
                    }}
                    onClick={event => {
                        if (this.props.selectHistoryItemsSpecification) {
                            return;
                        }

                        if (event.target instanceof HTMLAnchorElement) {
                            // ignore <a>
                            return;
                        }

                        if (
                            $(event.target).parents("#EezStudio_ModalContent")
                                .length
                        ) {
                            // ignore clicks on history items with preview in zoom mode
                            return;
                        }

                        let historyItems;
                        if (event.ctrlKey) {
                            if (this.selected) {
                                historyItems =
                                    this.props.selection.items.filter(
                                        item => items.indexOf(item) == -1
                                    );
                            } else {
                                historyItems =
                                    this.props.selection.items.concat(
                                        items.filter(
                                            item =>
                                                this.props.selection.items.indexOf(
                                                    item
                                                ) == -1
                                        )
                                    );
                            }
                        } else if (event.shiftKey) {
                            if (this.props.selection.items.length > 0) {
                                historyItems = this.props.getAllItemsBetween(
                                    this.props.selection.items[0],
                                    items[items.length - 1]
                                );
                            } else {
                                historyItems = items.slice();
                            }
                        } else {
                            historyItems = items.slice();
                        }

                        this.props.selection.selectItems(historyItems);

                        event.preventDefault();
                    }}
                    onContextMenu={event => {
                        event.preventDefault();
                        event.stopPropagation();

                        if (this.props.selectHistoryItemsSpecification) {
                            return;
                        }

                        if (!this.selected) {
                            this.props.selection.selectItems(items.slice());
                        }

                        const menu = new Menu();

                        if (this.props.isDeletedItemsHistory) {
                            menu.append(
                                new MenuItem({
                                    label: "Restore",
                                    click: () => {
                                        this.props.appStore.deletedItemsHistory.restoreSelectedHistoryItems();
                                    }
                                })
                            );
                            menu.append(
                                new MenuItem({
                                    label: "Purge",
                                    click: () => {
                                        this.props.appStore.deletedItemsHistory.deleteSelectedHistoryItems();
                                    }
                                })
                            );
                        } else {
                            if (
                                (this.props.showInHistory &&
                                    historyItem.sid ==
                                        historySessions.selectedSession.id) ||
                                (historyItem.sid == null &&
                                    historySessions.selectedSession.id ==
                                        SESSION_FREE_ID)
                            ) {
                                if (this.props.showInHistory) {
                                    menu.append(
                                        new MenuItem({
                                            label: "Show in History",
                                            click: this.props.showInHistory
                                        })
                                    );
                                }
                            }

                            menu.append(
                                new MenuItem({
                                    label: "Copy",
                                    click: () => {
                                        copyHistoryItemsToClipboard(
                                            this.props.selection.items
                                        );
                                    }
                                })
                            );

                            menu.append(
                                new MenuItem({
                                    label: "Delete",
                                    click: () => {
                                        this.props.deleteSelectedHistoryItems();
                                    }
                                })
                            );
                        }

                        menu.popup({});
                    }}
                    draggable={this.props.draggable ?? true}
                    onDragStart={event => {
                        if (this.props.draggable === false) {
                            return;
                        }
                        if (
                            event.target instanceof HTMLVideoElement ||
                            event.target instanceof HTMLAudioElement
                        ) {
                            return;
                        }

                        event.stopPropagation();
                        event.dataTransfer.effectAllowed = "copy";
                        event.dataTransfer.setData(
                            CLIPBOARD_DATA_TYPE,
                            historyItem.id
                        );
                        event.dataTransfer.setData(
                            CLIPBOARD_STORE_TYPE,
                            historyItem.store.storeName
                        );
                    }}
                    onDrag={() => false}
                >
                    {this.props.showCheckbox && (
                        <input
                            type="checkbox"
                            aria-label="Select"
                            checked={this.props.appStore.isHistoryItemSelected(
                                historyItem.id
                            )}
                            onChange={event => {
                                items.forEach(item =>
                                    this.props.appStore.selectHistoryItem(
                                        item.id,
                                        event.target.checked
                                    )
                                );
                            }}
                        />
                    )}
                    <ErrorBoundary id={historyItem.id}>
                        {this.props.children}
                    </ErrorBoundary>
                </div>
            );
        }
    }
);

// the items as thumbnails (one enclosure per item)
export const HistoryItems = observer(
    class HistoryItems extends React.Component<
        IItemsListProps & {
            historyItems: IHistoryItem[];
            viewType: "chat" | "thumbs";
            thumbnailSize: number;
        }
    > {
        render() {
            return this.props.historyItems.map(historyItem => {
                let element = historyItem.getListItemElement(
                    this.props.appStore,
                    this.props.viewType
                );

                let showCheckbox = false;

                if (this.props.selectHistoryItemsSpecification) {
                    if (
                        this.props.selectHistoryItemsSpecification
                            .historyItemType === "chart"
                    ) {
                        if (historyItem.canBePartOfMultiChart) {
                            showCheckbox = true;
                        } else {
                            element = <div />;
                        }
                    } else {
                        showCheckbox = true;
                    }
                }

                return (
                    <ItemEnclosure
                        key={historyItem.id}
                        {...this.props}
                        items={[historyItem]}
                        showCheckbox={showCheckbox}
                    >
                        {element}
                    </ItemEnclosure>
                );
            });
        }
    }
);

// The items as the feed: a section per day with a sticky heading, every row
// with its time.
////////////////////////////////////////////////////////////////////////////////
// The feed as a virtual list.
//
// Only the rows near the view are rendered, the others are replaced by empty
// space of their height: measured when the row was rendered, else estimated
// from the rows of the same kind. The loaded items are a window of the whole
// history, loaded in blocks before the view comes near its first or its last
// item (and freed at the other end).
//
// The position is kept as an anchor: either "at the end" (new items come into
// view) or "this row at this distance from the top of the view". After every
// change (items loaded or freed, a row measured, a chart drawn, the window
// resized) the scroll position is set from the anchor, so the rows in view
// don't move. The anchor is taken again when the user scrolls.

// the rendered rows reach this far above and below the view (at least)
const CONF_OVERSCAN = 600;
// more items are loaded when the view is this close to the first or the last
// loaded item (at least, two view heights)
const CONF_LOAD_DISTANCE = 800;
// the sticky day heading covers the top of the view
const CONF_STICKY_HEADING_HEIGHT = 44;
// at most this many renders in a row while measuring
const CONF_MAX_SYNC_RENDERS = 10;
// the grouped view: a box of successive commands ends at a longer pause (ms)
const CONF_SCPI_GROUP_MAX_PAUSE = 30000;

const DEFAULT_HEIGHTS: { [kind: string]: number } = {
    heading: 44,
    pair: 42,
    scpi: 22,
    divider: 32,
    note: 52,
    card: 330,
    groupRow: 22,
    solo: 38,
    caption: 24
};

function getEstimateKind(row: FeedRow) {
    if (row.kind == "pair") {
        return "pair";
    }
    const type = row.item.type;
    if (type == "instrument/request" || type == "instrument/answer") {
        return "scpi";
    }
    if (
        type == "instrument/connected" ||
        type == "instrument/disconnected" ||
        type == "instrument/connect-failed" ||
        type == "instrument/created" ||
        type == "instrument/restored" ||
        type == "instrument/deleted"
    ) {
        return "divider";
    }
    if (type == "activity-log/note") {
        return "note";
    }
    return "card";
}

interface ILayoutItem {
    key: string;
    kind: string;
    dayIndex: number;
    // undefined for the day heading and the caption
    row: FeedRow | undefined;
    // the grouped view: a row in a box of successive rows or in a box of
    // its own
    grouped?: IScpiGroupedRowLayout;
    // the caption of a box of successive rows (the grouped view)
    caption?: string;
    // the caption: the first history item of the last row of its box
    captionOfItemId?: string;
}

interface IScpiGroupedRowLayout {
    // "group": a row of a box of successive rows, "solo": a box of its own
    variant: "group" | "solo";
    first?: boolean;
    last?: boolean;
    // a caption under the box
    captioned?: boolean;
    widths?: IScpiGroupWidths;
}

// the rows (and day headings) in a column, positions in the list content
interface IFeedLayout {
    days: FeedDay[];
    items: ILayoutItem[];
    tops: Float64Array;
    heights: Float64Array;
    total: number;
    // layout index of the heading and of the last row of each day
    dayStart: number[];
    dayEnd: number[];
    keyIndex: Map<string, number>;
    // history item id -> layout index of its row
    itemIndex: Map<string, number>;
}

type Anchor =
    | { type: "bottom" }
    | { type: "first" }
    | {
          type: "item";
          key: string;
          // the first history item of the row: the row it is in when the
          // rows change (a response with its command)
          itemId: string | undefined;
          index: number;
          offset: number;
      };

function getLayoutItemId(item: ILayoutItem) {
    return item.row ? getRowItems(item.row)[0].id : item.captionOfItemId;
}

interface IRubberBand {
    // Start point in the scroll content coordinates. Vertical coordinate is
    // relative to the anchor row, so it stays in place when items are
    // loaded (or removed) above it while scrolling.
    startX: number;
    startY: number;
    anchorKey: string | undefined;
    anchorOffsetY: number;

    // last known mouse position in the client coordinates
    clientX: number;
    clientY: number;

    // true when mouse moved far enough from the start point
    active: boolean;

    // with Ctrl or Shift key, items are added to the existing selection
    additive: boolean;
    initialSelection: IHistoryItem[];

    element: HTMLDivElement | undefined;
    animationFrameId: number | undefined;
}

function isSameSelection(a: IHistoryItem[], b: IHistoryItem[]) {
    return a.length == b.length && a.every((item, i) => item === b[i]);
}

export class HistoryListComponentClass extends React.Component<
    {
        appStore: IAppStore;
        history: History;
        jumpToPresentCondition: IObservableValue<boolean>;
        onScroll?: () => void;
        // the grouped view: successive commands and responses in boxes
        groupedView?: boolean;
    },
    { version: number }
> {
    state = { version: 0 };

    ref = React.createRef<HTMLDivElement>();

    // measured heights by row (or day heading) key
    heights = new Map<string, number>();
    // average measured height per row kind, for the estimates
    kindStats = new Map<string, { sum: number; count: number }>();

    // the heights are kept per view (feed, grouped): the measured heights of
    // the other view
    groupedMode = false;
    otherHeights = new Map<string, number>();
    otherKindStats = new Map<string, { sum: number; count: number }>();

    layout: IFeedLayout | undefined;
    // the rendered layout items
    range = { first: 0, last: -1 };

    anchor: Anchor = { type: "bottom" };
    // the scroll position set by the list (its scroll event is not the user's)
    expectedScrollTop: number | undefined;
    // show this item when it is in the layout
    pendingShowItemId: string | undefined;
    pendingShowAttempts = 0;

    loading = false;
    lastEmptyLoad = 0;

    syncRenders = 0;
    syncRendersResetScheduled = false;

    resizeObserver: ResizeObserver | undefined;
    observedElements = new Set<Element>();

    // the row with the keyboard focus stays rendered (an edited note)
    focusedKey: string | undefined;

    centerTimeout: any;
    lastItemInTheCenterId: string | undefined;

    mounted = false;

    get div() {
        return this.ref.current!.parentElement as HTMLElement;
    }

    get isVisible() {
        return !!this.ref.current && this.div.clientHeight > 0;
    }

    constructor(props: any) {
        super(props);

        makeObservable(this, {
            showHistoryItem: action
        });
    }

    componentDidMount() {
        this.mounted = true;
        this.props.history.listViews.add(this);

        const div = this.div;
        // the list keeps its rows in place itself
        div.style.overflowAnchor = "none";
        div.addEventListener("scroll", this.onScroll);
        div.addEventListener("mousedown", this.onRubberBandMouseDown);
        document.addEventListener("copy", this.onCopy);
        this.ref.current!.addEventListener("focusin", this.onFocusIn);
        this.ref.current!.addEventListener("focusout", this.onFocusOut);

        this.resizeObserver = new ResizeObserver(this.onResize);
        this.resizeObserver.observe(div);

        this.afterRender();
    }

    componentDidUpdate(prevProps: { history: History }) {
        if (this.props.history != prevProps.history) {
            prevProps.history.listViews.delete(this);
            this.props.history.listViews.add(this);
            this.anchor = { type: "bottom" };
        }
        this.afterRender();
    }

    componentWillUnmount() {
        this.mounted = false;
        this.props.history.listViews.delete(this);

        const div = this.div;
        div.removeEventListener("scroll", this.onScroll);
        div.removeEventListener("mousedown", this.onRubberBandMouseDown);
        document.removeEventListener("copy", this.onCopy);
        this.ref.current?.removeEventListener("focusin", this.onFocusIn);
        this.ref.current?.removeEventListener("focusout", this.onFocusOut);

        this.resizeObserver?.disconnect();
        this.observedElements.clear();

        if (this.centerTimeout) {
            clearTimeout(this.centerTimeout);
        }

        this.endRubberBand();
    }

    requestUpdate() {
        if (this.mounted) {
            this.setState(state => ({ version: state.version + 1 }));
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // layout

    getHeight(key: string, kind: string) {
        const height = this.heights.get(key);
        if (height != undefined) {
            return height;
        }
        const stats = this.kindStats.get(kind);
        if (stats && stats.count > 0) {
            return stats.sum / stats.count;
        }
        return DEFAULT_HEIGHTS[kind] ?? 60;
    }

    // in the grouped view: the boxes of successive rows (column widths, a
    // caption under a box of several rows) and the boxes of their own
    buildLayout(days: FeedDay[], groupedMode: boolean): IFeedLayout {
        const items: ILayoutItem[] = [];
        const dayStart: number[] = [];
        const dayEnd: number[] = [];
        const keyIndex = new Map<string, number>();
        const itemIndex = new Map<string, number>();

        days.forEach((day, dayIndex) => {
            dayStart.push(items.length);
            const headingKey = "day-" + day.key;
            keyIndex.set(headingKey, items.length);
            items.push({
                key: headingKey,
                kind: "heading",
                dayIndex,
                row: undefined
            });
            const addRow = (
                row: FeedRow,
                kind: string,
                grouped?: IScpiGroupedRowLayout
            ) => {
                keyIndex.set(row.key, items.length);
                for (const item of getRowItems(row)) {
                    itemIndex.set(item.id, items.length);
                }
                items.push({ key: row.key, kind, dayIndex, row, grouped });
            };

            const rows = day.rows;
            let i = 0;
            while (i < rows.length) {
                const row = rows[i];

                if (!groupedMode || !isScpiRow(row)) {
                    addRow(row, getEstimateKind(row));
                    i++;
                    continue;
                }

                if (!isScpiGroupRow(row)) {
                    addRow(row, "solo", { variant: "solo" });
                    i++;
                    continue;
                }

                // a box of successive rows, not more than 30 s apart
                let end = i + 1;
                while (
                    end < rows.length &&
                    isScpiGroupRow(rows[end]) &&
                    getRowDate(rows[end]).getTime() -
                        getRowDate(rows[end - 1]).getTime() <=
                        CONF_SCPI_GROUP_MAX_PAUSE
                ) {
                    end++;
                }
                const groupRows = rows.slice(i, end);
                const widths = getScpiGroupWidths(
                    this.props.appStore,
                    groupRows
                );
                const captioned = groupRows.length > 1;
                groupRows.forEach((groupRow, j) =>
                    addRow(groupRow, "groupRow", {
                        variant: "group",
                        first: j == 0,
                        last: j == groupRows.length - 1,
                        captioned,
                        widths
                    })
                );
                if (captioned) {
                    const lastRow = groupRows[groupRows.length - 1];
                    const captionKey = "caption-" + lastRow.key;
                    keyIndex.set(captionKey, items.length);
                    items.push({
                        key: captionKey,
                        kind: "caption",
                        dayIndex,
                        row: undefined,
                        caption: getScpiGroupCaption(groupRows),
                        captionOfItemId: getRowItems(lastRow)[0].id
                    });
                }
                i = end;
            }
            dayEnd.push(items.length - 1);
        });

        const layout: IFeedLayout = {
            days,
            items,
            tops: new Float64Array(items.length),
            heights: new Float64Array(items.length),
            total: 0,
            dayStart,
            dayEnd,
            keyIndex,
            itemIndex
        };
        this.updatePositions(layout);
        return layout;
    }

    // tops and heights from the measured (or estimated) heights
    updatePositions(layout: IFeedLayout) {
        let top = 0;
        for (let i = 0; i < layout.items.length; i++) {
            const item = layout.items[i];
            const height = this.getHeight(item.key, item.kind);
            layout.tops[i] = top;
            layout.heights[i] = height;
            top += height;
        }
        layout.total = top;
    }

    // index of the layout item at the content position y
    findIndexAt(layout: IFeedLayout, y: number) {
        let low = 0;
        let high = layout.items.length - 1;
        if (high < 0) {
            return -1;
        }
        while (low < high) {
            const mid = (low + high + 1) >> 1;
            if (layout.tops[mid] <= y) {
                low = mid;
            } else {
                high = mid - 1;
            }
        }
        return low;
    }

    // position of the list content in the scroll content
    get contentOffset() {
        const container = this.ref.current;
        if (!container) {
            return 0;
        }
        const div = this.div;
        return (
            container.getBoundingClientRect().top -
            div.getBoundingClientRect().top +
            div.scrollTop
        );
    }

    get viewHeight() {
        const height = this.ref.current ? this.div.clientHeight : 0;
        return height > 0 ? height : 800;
    }

    // the anchor of a "show the first item" request is the first item
    resolveAnchor(layout: IFeedLayout) {
        if (this.anchor.type == "first" && layout.items.length > 0) {
            this.anchor = {
                type: "item",
                key: layout.items[0].key,
                itemId: getLayoutItemId(layout.items[0]),
                index: 0,
                offset: 0
            };
        }
    }

    getAnchorIndex(layout: IFeedLayout, anchor: Anchor & { type: "item" }) {
        const index = layout.keyIndex.get(anchor.key);
        if (index != undefined) {
            return index;
        }
        // the row joined with another: the row with its item
        if (anchor.itemId != undefined) {
            const itemIndex = layout.itemIndex.get(anchor.itemId);
            if (itemIndex != undefined) {
                return itemIndex;
            }
        }
        // the row is gone (deleted, freed): its place
        return Math.max(0, Math.min(anchor.index, layout.items.length - 1));
    }

    // top of the view in the list content, as the anchor wants it
    getAnchorViewTop(layout: IFeedLayout) {
        const anchor = this.anchor;
        if (anchor.type == "bottom") {
            return Math.max(0, layout.total - this.viewHeight + 16);
        }
        if (anchor.type == "first" || layout.items.length == 0) {
            return 0;
        }
        const index = this.getAnchorIndex(layout, anchor);
        return layout.tops[index] - anchor.offset;
    }

    // the layout items to render: the view (as the anchor wants it) and the
    // overscan above and below
    computeRange(layout: IFeedLayout) {
        const n = layout.items.length;
        if (n == 0) {
            return { first: 0, last: -1 };
        }

        const viewHeight = this.viewHeight;
        const overscan = Math.max(CONF_OVERSCAN, viewHeight);
        const viewTop = this.getAnchorViewTop(layout);

        let first = this.findIndexAt(layout, viewTop - overscan);
        let last = this.findIndexAt(layout, viewTop + viewHeight + overscan);

        if (this.focusedKey) {
            const focused = layout.keyIndex.get(this.focusedKey);
            if (focused != undefined) {
                if (focused < first && first - focused < 50) {
                    first = focused;
                } else if (focused > last && focused - last < 50) {
                    last = focused;
                }
            }
        }

        return { first: Math.max(0, first), last: Math.min(n - 1, last) };
    }

    // the rendered rows still cover the view and half of the overscan
    isRangeSufficient() {
        const layout = this.layout;
        if (!layout || layout.items.length == 0) {
            return true;
        }
        const viewHeight = this.viewHeight;
        const margin = Math.max(CONF_OVERSCAN, viewHeight) / 2;
        const viewTop = this.div.scrollTop - this.contentOffset;
        const { first, last } = this.range;
        if (first > last) {
            return false;
        }
        const renderedTop = layout.tops[first];
        const renderedBottom = layout.tops[last] + layout.heights[last];
        return (
            (first == 0 || renderedTop <= viewTop - margin) &&
            (last == layout.items.length - 1 ||
                renderedBottom >= viewTop + viewHeight + margin)
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // measuring and keeping the position

    // heights of the rendered rows, true if one has changed
    measure() {
        const container = this.ref.current;
        if (!container || !this.isVisible || !this.layout) {
            return false;
        }

        let changed = false;
        container
            .querySelectorAll<HTMLElement>("[data-feed-key]")
            .forEach(element => {
                const key = element.dataset.feedKey!;
                const height = element.getBoundingClientRect().height;
                if (height <= 0) {
                    return;
                }
                const previous = this.heights.get(key);
                if (
                    previous == undefined ||
                    Math.abs(previous - height) > 0.5
                ) {
                    this.heights.set(key, height);
                    changed = true;

                    const index = this.layout!.keyIndex.get(key);
                    if (index != undefined && previous == undefined) {
                        const kind = this.layout!.items[index].kind;
                        let stats = this.kindStats.get(kind);
                        if (!stats) {
                            stats = { sum: 0, count: 0 };
                            this.kindStats.set(kind, stats);
                        }
                        stats.sum += height;
                        stats.count++;
                    }
                }
            });

        if (changed) {
            this.updatePositions(this.layout);
        }

        return changed;
    }

    // the scroll position from the anchor
    applyAnchor() {
        const layout = this.layout;
        if (!layout || !this.isVisible) {
            return;
        }

        this.resolveAnchor(layout);

        const anchor = this.anchor;
        if (anchor.type == "item" && !layout.keyIndex.has(anchor.key)) {
            const index = this.getAnchorIndex(layout, anchor);
            if (index < layout.items.length) {
                this.anchor = {
                    ...anchor,
                    key: layout.items[index].key,
                    itemId: getLayoutItemId(layout.items[index]),
                    index
                };
            }
        }

        const div = this.div;
        const max = Math.max(0, div.scrollHeight - div.clientHeight);

        let scrollTop;
        if (this.anchor.type == "bottom") {
            scrollTop = max;
        } else {
            scrollTop = Math.max(
                0,
                Math.min(
                    max,
                    this.contentOffset + this.getAnchorViewTop(layout)
                )
            );
        }

        if (Math.abs(div.scrollTop - scrollTop) >= 1) {
            this.expectedScrollTop = scrollTop;
            div.scrollTop = scrollTop;
        }
    }

    // the anchor from the scroll position (the user scrolled)
    captureAnchor() {
        const layout = this.layout;
        if (!layout || !this.isVisible) {
            return;
        }

        const div = this.div;
        if (
            !this.props.history.navigator.hasNewer &&
            div.scrollTop + div.clientHeight >= div.scrollHeight - 2
        ) {
            this.anchor = { type: "bottom" };
            return;
        }

        if (layout.items.length == 0) {
            this.anchor = { type: "bottom" };
            return;
        }

        const viewTop = div.scrollTop - this.contentOffset;
        let index = this.findIndexAt(layout, viewTop);
        // a row rather than a day heading (it is shown sticky)
        if (
            layout.items[index].kind == "heading" &&
            index + 1 < layout.items.length &&
            layout.items[index + 1].dayIndex == layout.items[index].dayIndex
        ) {
            index++;
        }
        this.anchor = {
            type: "item",
            key: layout.items[index].key,
            itemId: getLayoutItemId(layout.items[index]),
            index,
            offset: layout.tops[index] - viewTop
        };
    }

    // the row (with the item) in view, the nearest edge
    resolvePendingShow() {
        const layout = this.layout;
        const itemId = this.pendingShowItemId;
        if (!layout || itemId == undefined || !this.isVisible) {
            return false;
        }

        const index = layout.itemIndex.get(itemId);
        if (index == undefined) {
            // not in the layout yet, or not shown (a filter)
            if (++this.pendingShowAttempts > 5) {
                this.pendingShowItemId = undefined;
            }
            return false;
        }
        this.pendingShowItemId = undefined;

        const viewHeight = this.viewHeight;
        const viewTop = this.getAnchorViewTop(layout);
        const top = layout.tops[index];
        const height = layout.heights[index];

        const visibleTop = viewTop + CONF_STICKY_HEADING_HEIGHT;
        const visibleBottom = viewTop + viewHeight;
        if (top >= visibleTop && top + height <= visibleBottom) {
            return false;
        }

        let offset;
        if (
            top < visibleTop ||
            height > viewHeight - CONF_STICKY_HEADING_HEIGHT - 12
        ) {
            offset = CONF_STICKY_HEADING_HEIGHT + 4;
        } else {
            offset = viewHeight - height - 8;
        }

        this.anchor = {
            type: "item",
            key: layout.items[index].key,
            itemId: getLayoutItemId(layout.items[index]),
            index,
            offset
        };
        return true;
    }

    afterRender() {
        if (!this.isVisible || !this.layout) {
            return;
        }

        this.observeRenderedElements();

        if (this.syncRenders < CONF_MAX_SYNC_RENDERS) {
            // heights of the new rows: render again with them
            if (this.measure() || this.resolvePendingShow()) {
                this.syncRender();
                return;
            }

            this.applyAnchor();

            // the view is not covered by the rendered rows
            if (!this.isRangeSufficient()) {
                this.syncRender();
                return;
            }
        } else {
            this.applyAnchor();
        }

        this.updateJumpToPresent();
        this.updateDayInView();
        this.scheduleLoad();
    }

    // a render from componentDidUpdate is done before the paint
    syncRender() {
        this.syncRenders++;
        if (!this.syncRendersResetScheduled) {
            this.syncRendersResetScheduled = true;
            requestAnimationFrame(() => {
                this.syncRendersResetScheduled = false;
                this.syncRenders = 0;
            });
        }
        this.requestUpdate();
    }

    observeRenderedElements() {
        const container = this.ref.current;
        const resizeObserver = this.resizeObserver;
        if (!container || !resizeObserver) {
            return;
        }
        const elements = new Set<Element>(
            Array.from(container.querySelectorAll("[data-feed-key]"))
        );
        for (const element of this.observedElements) {
            if (!elements.has(element)) {
                resizeObserver.unobserve(element);
                this.observedElements.delete(element);
            }
        }
        for (const element of elements) {
            if (!this.observedElements.has(element)) {
                resizeObserver.observe(element);
                this.observedElements.add(element);
            }
        }
    }

    // a rendered row changed its height (a chart drawn, an image loaded, a
    // response expanded) or the view was resized: the rows in view stay in
    // place, now, before the paint
    onResize = () => {
        if (!this.isVisible || !this.layout) {
            return;
        }
        this.observeRenderedElements();
        const changed = this.measure();
        this.applyAnchor();
        if (changed || !this.isRangeSufficient()) {
            this.requestUpdate();
        }
        this.updateJumpToPresent();
        this.updateDayInView();
        this.scheduleLoad();
    };

    onScroll = () => {
        if (!this.isVisible) {
            // hiding the view resets the scroll position
            return;
        }

        const div = this.div;
        const own =
            this.expectedScrollTop != undefined &&
            Math.abs(div.scrollTop - this.expectedScrollTop) < 1;
        this.expectedScrollTop = undefined;

        if (!own) {
            this.captureAnchor();
        }

        // the rows coming into view are rendered (and measured) before the
        // paint, the view is never empty while scrolling
        if (!this.isRangeSufficient()) {
            flushSync(() => this.requestUpdate());
        }

        this.updateJumpToPresent();
        this.updateDayInView(!own);
        this.scheduleLoad();
        this.scheduleCenterItem();

        this.props.onScroll?.();
    };

    onFocusIn = (event: FocusEvent) => {
        const element = (event.target as Element | null)?.closest?.(
            "[data-feed-key]"
        ) as HTMLElement | null;
        this.focusedKey = element?.dataset.feedKey;
    };

    onFocusOut = () => {
        this.focusedKey = undefined;
    };

    updateJumpToPresent() {
        const div = this.div;
        const jumpToPresentCondition =
            div.scrollHeight - (div.scrollTop + div.clientHeight) >
            div.clientHeight;
        if (jumpToPresentCondition != this.props.jumpToPresentCondition.get()) {
            runInAction(() =>
                this.props.jumpToPresentCondition.set(jumpToPresentCondition)
            );
        }
    }

    // the day of the first row under the sticky day heading at the top of the
    // view is the selected day of the calendar
    updateDayInView(scrolledByUser = false) {
        const layout = this.layout;
        if (!layout || !this.isVisible) {
            return;
        }
        let day: Date | undefined;
        if (layout.items.length > 0) {
            const y =
                this.div.scrollTop -
                this.contentOffset +
                CONF_STICKY_HEADING_HEIGHT;
            const index = this.findIndexAt(layout, y);
            day = layout.days[layout.items[index].dayIndex].date;
        }
        this.props.history.calendar.setDayInView(day, scrolledByUser);
    }

    // the item in the center of the view
    scheduleCenterItem() {
        if (this.centerTimeout) {
            clearTimeout(this.centerTimeout);
        }
        this.centerTimeout = setTimeout(() => {
            this.centerTimeout = undefined;
            const layout = this.layout;
            if (!layout || !this.isVisible || layout.items.length == 0) {
                return;
            }
            const y =
                this.div.scrollTop -
                this.contentOffset +
                this.div.clientHeight / 2;
            let index = this.findIndexAt(layout, y);
            let row = layout.items[index].row;
            if (!row && index + 1 < layout.items.length) {
                row = layout.items[index + 1].row;
            }
            if (row) {
                const itemId = getRowItems(row)[0].id;
                if (itemId !== this.lastItemInTheCenterId) {
                    this.lastItemInTheCenterId = itemId;
                    this.props.history.setItemInTheCenterOfTheView(itemId);
                }
            }
        }, 100);
    }

    ////////////////////////////////////////////////////////////////////////////
    // loading more items before the view comes to the first or the last one

    scheduleLoad() {
        if (this.loading || !this.isVisible || !this.layout) {
            return;
        }
        if (Date.now() - this.lastEmptyLoad < 1000) {
            return;
        }

        const navigator = this.props.history.navigator;
        const layout = this.layout;
        const viewHeight = this.div.clientHeight;
        const distance = Math.max(CONF_LOAD_DISTANCE, 2 * viewHeight);
        const viewTop = this.div.scrollTop - this.contentOffset;

        if (navigator.hasOlder && viewTop < distance) {
            this.load("older");
        } else if (
            navigator.hasNewer &&
            layout.total - (viewTop + viewHeight) < distance
        ) {
            this.load("newer");
        }
    }

    async load(direction: "older" | "newer") {
        this.loading = true;
        const count = this.props.history.items.length;
        const first = this.props.history.items[0];
        const last = this.props.history.items[count - 1];
        try {
            if (direction == "older") {
                await this.props.history.navigator.loadOlder();
            } else {
                await this.props.history.navigator.loadNewer();
            }
        } catch (err) {
            console.error(err);
        } finally {
            this.loading = false;
        }

        const items = this.props.history.items;
        if (
            items.length == count &&
            items[0] === first &&
            items[items.length - 1] === last
        ) {
            // nothing came: not again right away
            this.lastEmptyLoad = Date.now();
        }

        // the list is rendered again with the new items (that loads more if
        // needed), but not if nothing came
        setTimeout(() => this.scheduleLoad(), 0);
    }

    ////////////////////////////////////////////////////////////////////////////
    // Rubber band selection: drag the mouse over the empty space of the list
    // to select all the items intersecting the rectangle. While dragging, the
    // list scrolls when the mouse is near (or beyond) its top or bottom edge.

    rubberBand: IRubberBand | undefined;

    onRubberBandMouseDown = (event: MouseEvent) => {
        if (
            event.button != 0 ||
            this.rubberBand ||
            this.props.appStore.selectHistoryItemsSpecification
        ) {
            return;
        }

        // not on the rows that can be dragged (to the scrapbook), the controls
        // and the text of the commands and responses (selected with the
        // mouse): elsewhere also on the rows
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }
        const excluded = target.closest(
            '.EezStudio_HistoryItemEnclosure[draggable="true"], button, a, input, textarea, select, [contenteditable], pre'
        );
        if (excluded && this.div.contains(excluded)) {
            return;
        }

        // ignore scrollbars
        const { left, top } = this.getViewportOrigin();
        if (
            event.clientX >= left + this.div.clientWidth ||
            event.clientY >= top + this.div.clientHeight
        ) {
            return;
        }

        // prevent text selection while dragging ...
        event.preventDefault();
        window.getSelection()?.removeAllRanges();
        // ... but still focus the list as before (for keyboard shortcuts)
        const focusable = this.div.closest("[tabindex]");
        if (focusable instanceof HTMLElement) {
            focusable.focus({ preventScroll: true });
        }

        const startY = event.clientY - top + this.div.scrollTop;

        let anchorKey: string | undefined;
        let anchorOffsetY = 0;
        const layout = this.layout;
        if (layout && layout.items.length > 0) {
            const y = startY - this.contentOffset;
            const index = this.findIndexAt(layout, y);
            anchorKey = layout.items[index].key;
            anchorOffsetY = y - layout.tops[index];
        }

        this.rubberBand = {
            startX: event.clientX - left + this.div.scrollLeft,
            startY,
            anchorKey,
            anchorOffsetY,
            clientX: event.clientX,
            clientY: event.clientY,
            active: false,
            additive: event.ctrlKey || event.shiftKey || event.metaKey,
            initialSelection: this.props.history.selection.items.slice(),
            element: undefined,
            animationFrameId: undefined
        };

        window.addEventListener("mousemove", this.onRubberBandMouseMove);
        window.addEventListener("mouseup", this.onRubberBandMouseUp);
        window.addEventListener("keydown", this.onRubberBandKeyDown, true);
        window.addEventListener("blur", this.onRubberBandWindowBlur);
    };

    onRubberBandMouseMove = (event: MouseEvent) => {
        const rubberBand = this.rubberBand;
        if (!rubberBand) {
            return;
        }

        rubberBand.clientX = event.clientX;
        rubberBand.clientY = event.clientY;

        if (!rubberBand.active) {
            const { left, top } = this.getViewportOrigin();
            const dx =
                event.clientX - left + this.div.scrollLeft - rubberBand.startX;
            const dy =
                event.clientY - top + this.div.scrollTop - rubberBand.startY;
            if (
                Math.abs(dx) < CONF_RUBBER_BAND_DRAG_THRESHOLD &&
                Math.abs(dy) < CONF_RUBBER_BAND_DRAG_THRESHOLD
            ) {
                return;
            }

            rubberBand.active = true;

            rubberBand.element = document.createElement("div");
            rubberBand.element.className = "EezStudio_HistoryRubberBand";
            document.body.appendChild(rubberBand.element);

            rubberBand.animationFrameId = requestAnimationFrame(
                this.rubberBandFrame
            );
        }

        this.updateRubberBand();
    };

    onRubberBandMouseUp = (event: MouseEvent) => {
        if (event.button != 0) {
            return;
        }
        if (this.rubberBand?.active) {
            this.suppressNextClick();
        }
        this.endRubberBand();
    };

    onRubberBandKeyDown = (event: KeyboardEvent) => {
        if (event.key == "Escape" && this.rubberBand) {
            event.preventDefault();
            event.stopPropagation();
            // cancel, i.e. restore selection from before the rubber band
            if (this.rubberBand.active) {
                this.props.history.selection.selectItems(
                    this.rubberBand.initialSelection
                );
                this.suppressNextClick();
            }
            this.endRubberBand();
        }
    };

    onRubberBandWindowBlur = () => {
        this.endRubberBand();
    };

    endRubberBand() {
        const rubberBand = this.rubberBand;
        if (!rubberBand) {
            return;
        }
        this.rubberBand = undefined;

        if (rubberBand.animationFrameId != undefined) {
            cancelAnimationFrame(rubberBand.animationFrameId);
        }
        rubberBand.element?.remove();

        window.removeEventListener("mousemove", this.onRubberBandMouseMove);
        window.removeEventListener("mouseup", this.onRubberBandMouseUp);
        window.removeEventListener("keydown", this.onRubberBandKeyDown, true);
        window.removeEventListener("blur", this.onRubberBandWindowBlur);
    }

    // Click that follows the mouse up after rubber band selection would
    // otherwise deselect all items (click on the empty space).
    suppressNextClick() {
        const suppress = (event: MouseEvent) => {
            event.stopPropagation();
            event.preventDefault();
        };
        window.addEventListener("click", suppress, true);
        setTimeout(() => window.removeEventListener("click", suppress, true));
    }

    // auto scroll when mouse is near the top or bottom edge
    rubberBandFrame = () => {
        const rubberBand = this.rubberBand;
        if (!rubberBand) {
            return;
        }

        const { top } = this.getViewportOrigin();
        const height = this.div.clientHeight;
        const edge = Math.min(CONF_RUBBER_BAND_SCROLL_EDGE, height / 4);

        let distance = 0;
        if (rubberBand.clientY < top + edge) {
            distance = rubberBand.clientY - (top + edge);
        } else if (rubberBand.clientY > top + height - edge) {
            distance = rubberBand.clientY - (top + height - edge);
        }

        if (distance != 0 && edge > 0) {
            const speed = Math.max(
                1,
                Math.round(
                    (Math.min(Math.abs(distance), 2 * edge) / (2 * edge)) *
                        CONF_RUBBER_BAND_MAX_SCROLL_SPEED
                )
            );

            this.div.scrollTop =
                this.div.scrollTop + Math.sign(distance) * speed;
        }

        // also handles scrolling with the mouse wheel and loading of more items
        this.updateRubberBand();

        rubberBand.animationFrameId = requestAnimationFrame(
            this.rubberBandFrame
        );
    };

    updateRubberBand() {
        const rubberBand = this.rubberBand;
        const layout = this.layout;
        if (!rubberBand || !rubberBand.active || !rubberBand.element) {
            return;
        }

        const div = this.div;
        const { left, top } = this.getViewportOrigin();
        const width = div.clientWidth;
        const height = div.clientHeight;
        const contentOffset = this.contentOffset;

        if (layout && rubberBand.anchorKey != undefined) {
            const index = layout.keyIndex.get(rubberBand.anchorKey);
            if (index != undefined) {
                rubberBand.startY =
                    contentOffset +
                    layout.tops[index] +
                    rubberBand.anchorOffsetY;
            }
        }

        // current point is clamped to the visible part of the list
        const clamp = (value: number, max: number) =>
            Math.max(0, Math.min(value, max));
        const endX = clamp(rubberBand.clientX - left, width) + div.scrollLeft;
        const endY = clamp(rubberBand.clientY - top, height) + div.scrollTop;

        // rubber band rectangle in the scroll content coordinates
        const x1 = Math.min(rubberBand.startX, endX);
        const x2 = Math.max(rubberBand.startX, endX);
        const y1 = Math.min(rubberBand.startY, endY);
        const y2 = Math.max(rubberBand.startY, endY);

        // draw it clipped to the visible part of the list
        const visibleLeft = clamp(x1 - div.scrollLeft, width);
        const visibleRight = clamp(x2 - div.scrollLeft, width);
        const visibleTop = clamp(y1 - div.scrollTop, height);
        const visibleBottom = clamp(y2 - div.scrollTop, height);
        const style = rubberBand.element.style;
        style.left = left + visibleLeft + "px";
        style.top = top + visibleTop + "px";
        style.width = visibleRight - visibleLeft + "px";
        style.height = visibleBottom - visibleTop + "px";

        // the rows intersecting the rubber band (from the layout: the rows
        // out of the view are not rendered), they span the whole width
        const intersectingItemIds = new Set<string>();
        if (layout && layout.items.length > 0) {
            let index = this.findIndexAt(layout, y1 - contentOffset);
            for (; index < layout.items.length; index++) {
                const rowTop = contentOffset + layout.tops[index];
                if (rowTop > y2) {
                    break;
                }
                const row = layout.items[index].row;
                if (row && rowTop + layout.heights[index] >= y1) {
                    getRowItems(row).forEach(item =>
                        intersectingItemIds.add(item.id)
                    );
                }
            }
        }

        let historyItems = this.props.history.items.filter(historyItem =>
            intersectingItemIds.has(historyItem.id)
        );
        if (rubberBand.additive) {
            historyItems = rubberBand.initialSelection.concat(
                historyItems.filter(
                    historyItem =>
                        rubberBand.initialSelection.indexOf(historyItem) == -1
                )
            );
        }

        if (
            !isSameSelection(historyItems, this.props.history.selection.items)
        ) {
            this.props.history.selection.selectItems(historyItems);
        }
    }

    // top left corner of the list viewport (inside borders) in the client
    // coordinates
    getViewportOrigin() {
        const rect = this.div.getBoundingClientRect();
        return {
            left: rect.left + this.div.clientLeft,
            top: rect.top + this.div.clientTop
        };
    }

    // Ctrl/Cmd+C (or Edit > Copy) fires "copy" event on the focused element,
    // or, if nothing is focused, on the element containing the caret
    onCopy = (event: ClipboardEvent) => {
        if (event.defaultPrevented) {
            return;
        }

        // text selected with the mouse is copied as usual
        const domSelection = window.getSelection();
        if (domSelection && !domSelection.isCollapsed) {
            return;
        }

        const target = event.target;
        if (
            !(target instanceof Node) ||
            !this.div.contains(target) ||
            target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            (target instanceof HTMLElement && target.isContentEditable)
        ) {
            return;
        }

        // no need for event.preventDefault(): with no text selected
        // the browser's default copy doesn't touch the clipboard
        copyHistoryItemsToClipboard(this.props.history.selection.items);
    };

    ////////////////////////////////////////////////////////////////////////////
    // used by the history view

    // the end of the list is in view
    isAtBottom() {
        if (!this.ref.current) {
            return true;
        }
        const div = this.div;
        return div.scrollHeight - (div.scrollTop + div.clientHeight) < 16;
    }

    // the first item at the top (a day selected in the calendar)
    moveToTop() {
        this.anchor = { type: "first" };
        this.pendingShowItemId = undefined;
        this.requestUpdate();
    }

    moveToBottom() {
        this.anchor = { type: "bottom" };
        this.pendingShowItemId = undefined;
        this.requestUpdate();
    }

    showHistoryItem(historyItem: IHistoryItem) {
        this.pendingShowItemId = historyItem.id;
        this.pendingShowAttempts = 0;
        this.requestUpdate();
    }

    ////////////////////////////////////////////////////////////////////////////
    // rendering

    getAllItemsBetween = (fromItem: IHistoryItem, toItem: IHistoryItem) =>
        this.props.history.getAllItemsBetween(fromItem, toItem);

    deleteSelectedHistoryItems = () =>
        this.props.history.deleteSelectedHistoryItems();

    // the rows shown: in the selection of the items for a chart only those
    // that can be in the chart
    getDays() {
        const days = buildFeed(this.props.history.items);

        const specification =
            this.props.appStore.selectHistoryItemsSpecification;
        if (specification && specification.historyItemType === "chart") {
            return days
                .map(day => ({
                    ...day,
                    rows: day.rows.filter(
                        row =>
                            row.kind == "item" && row.item.canBePartOfMultiChart
                    )
                }))
                .filter(day => day.rows.length > 0);
        }

        return days;
    }

    renderLayoutItem(item: ILayoutItem) {
        if (!item.row) {
            // the caption of a box (the day heading is rendered by
            // renderRows)
            return (
                <ScpiGroupCaption
                    key={item.key}
                    feedKey={item.key}
                    caption={item.caption ?? ""}
                />
            );
        }
        return this.renderRow(item.row, item.grouped);
    }

    // grouped: a row of the grouped view
    renderRow(row: FeedRow, grouped?: IScpiGroupedRowLayout) {
        const { appStore } = this.props;

        let element: React.ReactNode;
        if (grouped) {
            const { request, answer } = getScpiRowParts(row);
            if (grouped.variant == "group") {
                element = (
                    <ScpiGroupRow
                        appStore={appStore}
                        request={request!}
                        answer={answer}
                        {...grouped.widths!}
                    />
                );
            } else {
                element = (
                    <ScpiSoloBox
                        appStore={appStore}
                        request={request}
                        answer={answer}
                    />
                );
            }
        } else if (row.kind == "item") {
            element = row.item.getListItemElement(appStore, "chat");
        } else {
            element = (
                <ScpiBlock
                    appStore={appStore}
                    request={row.request}
                    answer={row.answer}
                />
            );
        }

        const kindClass = classNames(
            row.kind == "item"
                ? "EezStudio_FeedRow_" + row.item.type.replace(/[^a-z]+/gi, "_")
                : "EezStudio_FeedRow_" + row.kind,
            {
                EezStudio_FeedRow_grouped: !!grouped,
                groupRow: grouped?.variant == "group",
                groupFirst: grouped?.variant == "group" && grouped.first,
                groupLast: grouped?.variant == "group" && grouped.last,
                captioned: grouped?.variant == "group" && grouped.captioned,
                solo: grouped?.variant == "solo",
                // a command and its response as lines of text (the feed)
                EezStudio_FeedRow_scpi: !grouped && isScpiRow(row)
            }
        );

        return (
            <ItemEnclosure
                key={row.key}
                feedKey={row.key}
                appStore={appStore}
                items={getRowItems(row)}
                selection={this.props.history.selection}
                selectHistoryItemsSpecification={
                    appStore.selectHistoryItemsSpecification
                }
                getAllItemsBetween={this.getAllItemsBetween}
                isDeletedItemsHistory={
                    this.props.history === appStore.deletedItemsHistory
                }
                deleteSelectedHistoryItems={this.deleteSelectedHistoryItems}
                viewType="chat"
                draggable={
                    row.kind == "item" && isScrapbookItemType(row.item.type)
                }
                showCheckbox={!!appStore.selectHistoryItemsSpecification}
                className={classNames("EezStudio_FeedRow", kindClass)}
            >
                <div className="EezStudio_FeedRow_Time">
                    {formatFeedTime(getRowDate(row))}
                </div>
                <div className="EezStudio_FeedRow_Content">{element}</div>
            </ItemEnclosure>
        );
    }

    renderRows() {
        const layout = this.layout!;
        const { first, last } = this.range;
        if (first > last) {
            return null;
        }

        const space = (key: string, height: number) =>
            height > 0 ? (
                <div
                    key={key}
                    className="EezStudio_Feed_VSpace"
                    style={{ height }}
                    aria-hidden="true"
                />
            ) : null;

        const bottomOf = (index: number) =>
            layout.tops[index] + layout.heights[index];

        const firstDay = layout.items[first].dayIndex;
        const lastDay = layout.items[last].dayIndex;

        const children: React.ReactNode[] = [];

        // the days before the rendered ones
        children.push(space("before", layout.tops[layout.dayStart[firstDay]]));

        for (let dayIndex = firstDay; dayIndex <= lastDay; dayIndex++) {
            const day = layout.days[dayIndex];
            const start = layout.dayStart[dayIndex];
            const end = layout.dayEnd[dayIndex];

            // the heading is rendered with any row of its day (it is sticky)
            const from = Math.max(first, start + 1);
            const to = Math.min(last, end);

            const rows: React.ReactNode[] = [];
            let spaceBefore = 0;
            let spaceAfter = 0;
            if (start + 1 <= end) {
                if (from <= to) {
                    spaceBefore = layout.tops[from] - layout.tops[start + 1];
                    spaceAfter = bottomOf(end) - bottomOf(to);
                    for (let i = from; i <= to; i++) {
                        rows.push(this.renderLayoutItem(layout.items[i]));
                    }
                } else {
                    spaceAfter = bottomOf(end) - layout.tops[start + 1];
                }
            }

            children.push(
                <section
                    key={day.key}
                    className="EezStudio_Feed_Day"
                    aria-label={formatDayHeading(day.date)}
                >
                    <DayHeading date={day.date} feedKey={"day-" + day.key} />
                    {space("before", spaceBefore)}
                    {rows}
                    {space("after", spaceAfter)}
                </section>
            );
        }

        // the days after the rendered ones
        children.push(
            space("after", layout.total - bottomOf(layout.dayEnd[lastDay]))
        );

        return children;
    }

    render() {
        this.state.version;

        const groupedMode = !!this.props.groupedView;
        if (groupedMode != this.groupedMode) {
            // the row stays in place, not the caption under it (the other
            // view has no captions)
            const layout = this.layout;
            const anchor = this.anchor;
            if (layout && anchor.type == "item") {
                const index = layout.keyIndex.get(anchor.key);
                if (
                    index != undefined &&
                    index > 0 &&
                    layout.items[index].kind == "caption"
                ) {
                    this.anchor = {
                        type: "item",
                        key: layout.items[index - 1].key,
                        itemId: getLayoutItemId(layout.items[index - 1]),
                        index: index - 1,
                        offset: anchor.offset - layout.heights[index - 1]
                    };
                }
            }

            // the other view: its measured heights
            [this.heights, this.otherHeights] = [
                this.otherHeights,
                this.heights
            ];
            [this.kindStats, this.otherKindStats] = [
                this.otherKindStats,
                this.kindStats
            ];
            this.groupedMode = groupedMode;
        }

        const layout = this.buildLayout(this.getDays(), groupedMode);
        this.layout = layout;
        this.resolveAnchor(layout);
        this.range = this.computeRange(layout);

        return (
            <div
                className="EezStudio_HistoryListComponentContainer EezStudio_TermTokens"
                ref={this.ref}
                onClick={event => {
                    if (
                        $(event.target).closest(
                            ".EezStudio_HistoryItemEnclosure"
                        ).length === 0
                    ) {
                        this.props.history.selection.selectItems([]);
                    }
                }}
            >
                {this.renderRows()}
            </div>
        );
    }
}

export const HistoryListComponent = observer(HistoryListComponentClass);
