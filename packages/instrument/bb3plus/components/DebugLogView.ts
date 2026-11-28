import type { BB3PlusInstrument } from "instrument/bb3plus/BB3PlusInstrument";
import {
    LogRecord,
    LogFilter,
    LOG_LEVEL_NAMES,
    SEVERITIES,
    DEFAULT_LOG_FILTER,
    getLogRecordJson,
    getLogRecordSummary,
    getLogRecordTime,
    isLogFilterActive,
    matchesLogFilter
} from "instrument/bb3plus/log-model";
import { NUM_SLOTS } from "instrument/bb3plus/push-protocol";
import {
    h,
    setText,
    setVisible,
    setClass,
    ICONS,
    BB3PlusView,
    PushStatus,
    ErrorText
} from "instrument/bb3plus/components/dom";
import {
    toolbarCard,
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    chipButton,
    createChipSelect,
    createSearchChip
} from "instrument/bb3plus/components/toolbar";

const ROW_HEIGHT = 22;

// how often the receive rates are measured (ms)
const RATE_INTERVAL = 1000;

function formatByteRate(bytesPerSecond: number) {
    if (bytesPerSecond >= 1e6) {
        return `${(bytesPerSecond / 1e6).toFixed(2)} MB/s`;
    }
    if (bytesPerSecond >= 1e3) {
        return `${(bytesPerSecond / 1e3).toFixed(1)} kB/s`;
    }
    return `${Math.round(bytesPerSecond)} B/s`;
}

// rows drawn above and below the visible ones
const OVERSCAN_ROWS = 5;

// The records that pass the filter. The ids of the records are consecutive
// in the array of the instrument (a new array after clear), so only the new
// records are filtered while the filter is the same (the same object, the
// instrument sets a new one on a change), and the oldest records that went
// are removed from the start.
class FilteredRecords {
    private all: LogRecord[] | undefined;
    private filter: LogFilter | undefined;
    private active = false;
    // the id of the newest record filtered
    private lastId = 0;
    records: LogRecord[] = [];

    update(all: LogRecord[], filter: LogFilter) {
        if (all !== this.all || filter !== this.filter) {
            this.all = all;
            this.filter = filter;
            this.active = isLogFilterActive(filter);
            this.lastId = 0;
            this.records = [];
        }

        if (!this.active) {
            this.records = all;
            return all;
        }

        if (all.length == 0) {
            return this.records;
        }

        // the oldest went
        const firstId = all[0].id;
        if (this.records.length > 0 && this.records[0].id < firstId) {
            let low = 0;
            let high = this.records.length;
            while (low < high) {
                const middle = (low + high) >> 1;
                if (this.records[middle].id < firstId) {
                    low = middle + 1;
                } else {
                    high = middle;
                }
            }
            this.records.splice(0, low);
        }

        const lowerText = filter.text.trim().toLowerCase();
        for (
            let i = Math.max(0, this.lastId + 1 - firstId);
            i < all.length;
            i++
        ) {
            if (matchesLogFilter(all[i], filter, lowerText)) {
                this.records.push(all[i]);
            }
        }
        this.lastId = all[all.length - 1].id;
        return this.records;
    }
}

function toggle(list: string[], value: string) {
    return list.indexOf(value) == -1
        ? [...list, value]
        : list.filter(item => item != value);
}

interface Row {
    element: HTMLDivElement;
    time: HTMLSpanElement;
    level: HTMLSpanElement;
    cat: HTMLSpanElement;
    slot: HTMLSpanElement;
    summary: HTMLSpanElement;
    // what is shown
    index: number;
    record: LogRecord | undefined;
}

// a chip that shows or hides a severity or a category: crossed out ("off")
// while hidden
function createFilterChip(
    label: string,
    title: string,
    onclick: () => void,
    dotClass?: string
) {
    return h(
        "button",
        {
            type: "button",
            className:
                "EezStudio_BB3Plus_Chip small EezStudio_BB3Plus_FilterChip",
            title,
            onclick
        },
        dotClass ? h("span", { className: "dot " + dotClass }) : null,
        h("span", { className: "label" }, label)
    );
}

export class DebugLogView extends BB3PlusView {
    private filtered = new FilteredRecords();
    // the records shown: the first recordCount of them, the array can be
    // the one of the instrument, records are added to it between the updates
    private records: LogRecord[] = [];
    private recordCount = 0;
    private selectedId = 0;
    private follow = true;

    // the update runs in the next frame, once for all the changes before it
    private updateFrame = 0;
    // what the controls show: the filter object and the level
    private shownFilter: LogFilter | undefined;
    private shownLogLevel = -1;
    // the categories shown: the set of the instrument and its size
    private shownCategories: Set<string> | undefined;
    private shownCategoriesSize = 0;
    // the height of the list, from the resize observer (reading it would
    // lay out the page)
    private listHeight = 0;
    // the scroll position the rows are drawn for
    private renderedScrollTop = -1;
    // the scroll position the view set, until its scroll event came: that
    // event isn't a scroll of the user
    private ownScrollTop = -1;

    private levelChip;
    private followButton: HTMLButtonElement;
    private countText = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private rateText = h("span", {
        className: "EezStudio_BB3Plus_Muted",
        title: "Log records and bytes received per second (push frames with their headers), before the filter"
    });
    private rateTime = 0;
    private rateRecords = 0;
    private rateBytes = 0;
    private droppedText = h("span", {
        className: "text-warning",
        title: "BB3+ dropped them because they were not read fast enough"
    });
    private pushStatus: PushStatus;
    private logError = new ErrorText();
    private statusSection: HTMLElement;

    private maxLevelChip;
    private slotChip;
    private searchChip;
    private severityChips: HTMLElement;
    private categoryChips = h("span", {
        className: "EezStudio_BB3Plus_FilterChips"
    });
    private categorySection: HTMLElement;
    private resetSection: HTMLElement;

    private list: HTMLDivElement;
    private spacer: HTMLDivElement;
    private rows: Row[] = [];
    private emptyText = h("div", { className: "EezStudio_BB3Plus_LogEmpty" });
    private detailsCard: HTMLElement;
    private detailsTitle = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private details = h("pre", { className: "EezStudio_BB3Plus_LogDetails" });
    private detailsId = -1;

    constructor(bb3PlusInstrument: BB3PlusInstrument) {
        super(bb3PlusInstrument);
        this.element.classList.add(
            "EezStudio_BB3Plus_Page",
            "EezStudio_BB3Plus_Log"
        );

        const setFilter = (changes: Partial<LogFilter>) =>
            bb3PlusInstrument.setLogFilter({
                ...bb3PlusInstrument.settings.logFilter,
                ...changes
            });

        // toolbar: what BB3+ sends, the list

        this.levelChip = createChipSelect<number>(
            "Level",
            "BB3+ sends the debug log records up to this level, independent of the level of its debug log file",
            level => bb3PlusInstrument.setLogLevel(level)
        );
        this.levelChip.setOptions(
            LOG_LEVEL_NAMES.map((name, level) => ({
                value: level,
                label: name
            }))
        );

        this.followButton = chipButton(
            ICONS.follow,
            "Follow",
            "Keep the newest records in view",
            () => {
                this.setFollow(!this.follow);
                if (this.follow) {
                    this.scrollToEnd();
                }
            }
        );
        setClass(this.followButton, "active", this.follow);

        this.pushStatus = new PushStatus(bb3PlusInstrument);
        this.statusSection = toolbarStatusSection(
            this.droppedText,
            this.pushStatus.element,
            this.logError.element
        );

        const toolbar = toolbarCard(
            toolbarSection(groupLabel("Subscribe"), this.levelChip.element),
            toolbarSection(
                chipButton(ICONS.trash, "Clear", "Remove all records", () => {
                    this.selectedId = 0;
                    bb3PlusInstrument.clearLog();
                }),
                this.followButton
            ),
            toolbarSection(this.countText, this.rateText),
            this.statusSection
        );

        // filter: the records shown

        this.maxLevelChip = createChipSelect<number>(
            "Up to",
            "Show the records up to this level",
            maxLevel => setFilter({ maxLevel })
        );
        this.maxLevelChip.setOptions(
            LOG_LEVEL_NAMES.slice(1).map((name, i) => ({
                value: i + 1,
                label: name
            }))
        );

        this.slotChip = createChipSelect<number>(
            "",
            "Show the records of a slot",
            slot => setFilter({ slot })
        );
        this.slotChip.setOptions([
            { value: 0, label: "All slots" },
            { value: -1, label: "No slot" },
            ...Array.from({ length: NUM_SLOTS }, (_, i) => ({
                value: i + 1,
                label: `Slot ${i + 1}`
            }))
        ]);

        this.searchChip = createSearchChip(
            "Filter text",
            "Show only the records with this text (case insensitive)",
            text => setFilter({ text })
        );
        this.searchChip.setValue(bb3PlusInstrument.settings.logFilter.text);

        this.severityChips = h(
            "span",
            { className: "EezStudio_BB3Plus_FilterChips" },
            ...SEVERITIES.map(sev => {
                const chip = createFilterChip(
                    sev,
                    "Show or hide this severity",
                    () =>
                        setFilter({
                            hiddenSeverities: toggle(
                                bb3PlusInstrument.settings.logFilter
                                    .hiddenSeverities,
                                sev
                            )
                        }),
                    sev
                );
                chip.dataset.value = sev;
                return chip;
            })
        );

        this.categorySection = toolbarSection(
            groupLabel("Categories"),
            this.categoryChips
        );

        const resetButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_BB3Plus_LinkButton",
                onclick: () =>
                    bb3PlusInstrument.setLogFilter({ ...DEFAULT_LOG_FILTER })
            },
            "Reset filter"
        );

        this.resetSection = toolbarSection(resetButton);

        const filterBar = toolbarCard(
            toolbarSection(
                groupLabel("Show"),
                this.maxLevelChip.element,
                this.slotChip.element,
                this.searchChip.element
            ),
            toolbarSection(groupLabel("Severity"), this.severityChips),
            this.categorySection,
            this.resetSection
        );

        // list

        this.spacer = h("div", { className: "EezStudio_BB3Plus_LogSpacer" });
        this.list = h(
            "div",
            {
                className: "EezStudio_BB3Plus_LogList",
                onscroll: () => this.onScroll(),
                onclick: (event: MouseEvent) => this.onClick(event)
            },
            this.spacer
        );

        const listCard = h(
            "div",
            { className: "EezStudio_BB3Plus_Card EezStudio_BB3Plus_LogCard" },
            h(
                "div",
                { className: "EezStudio_BB3Plus_LogHeader" },
                h("span", { className: "time" }, "Time"),
                h("span", { className: "level", title: "Level" }, "Lvl"),
                h("span", { className: "cat" }, "Category"),
                h("span", { className: "slot" }, "Slot"),
                h("span", { className: "summary" }, "Record")
            ),
            this.list,
            this.emptyText
        );

        this.detailsCard = h(
            "div",
            {
                className:
                    "EezStudio_BB3Plus_Card EezStudio_BB3Plus_LogDetailsCard"
            },
            h(
                "div",
                { className: "header" },
                groupLabel("Record"),
                this.detailsTitle,
                ghostButton(ICONS.close, "Close", () => this.select(0))
            ),
            this.details
        );

        this.element.append(toolbar, filterBar, listCard, this.detailsCard);

        const resizeObserver = new ResizeObserver(() => {
            this.listHeight = this.list.clientHeight;
            if (this.follow) {
                this.scrollToEnd();
            } else {
                this.renderRows();
            }
        });
        resizeObserver.observe(this.list);
        this.addDisposer(() => resizeObserver.disconnect());

        this.listen(["log"], () => this.requestUpdate());
        this.listen(["status"], () => this.updateStatus());
        this.addDisposer(() => cancelAnimationFrame(this.updateFrame));
        this.update();
        this.updateStatus();

        this.updateRate();
        const rateTimer = setInterval(() => this.updateRate(), RATE_INTERVAL);
        this.addDisposer(() => clearInterval(rateTimer));
    }

    private setFollow(follow: boolean) {
        this.follow = follow;
        setClass(this.followButton, "active", follow);
    }

    // the records and bytes received per second since the last call
    private updateRate() {
        const { logRecordsReceived, logBytesReceived } = this.bb3PlusInstrument;
        const now = performance.now();
        if (this.rateTime) {
            const seconds = (now - this.rateTime) / 1000;
            const records = (logRecordsReceived - this.rateRecords) / seconds;
            const bytes = (logBytesReceived - this.rateBytes) / seconds;
            setText(
                this.rateText,
                `${Math.round(records)} records/s, ${formatByteRate(bytes)}`
            );
        } else {
            setText(this.rateText, "0 records/s, 0 B/s");
        }
        this.rateTime = now;
        this.rateRecords = logRecordsReceived;
        this.rateBytes = logBytesReceived;
    }

    mounted() {
        super.mounted();
        // the list has its size now
        this.listHeight = this.list.clientHeight;
        if (this.follow) {
            this.scrollToEnd();
        } else {
            this.renderRows();
        }
    }

    private updateStatus() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        this.pushStatus.update();
        this.logError.update(bb3PlusInstrument.logError);
        setText(
            this.droppedText,
            `${bb3PlusInstrument.droppedLogRecords} dropped`
        );
        setVisible(this.droppedText, bb3PlusInstrument.droppedLogRecords > 0);
        setVisible(
            this.statusSection,
            [
                this.droppedText,
                this.pushStatus.element,
                this.logError.element
            ].some(element => element.style.display != "none")
        );
    }

    private requestUpdate() {
        if (!this.updateFrame) {
            this.updateFrame = requestAnimationFrame(() => {
                this.updateFrame = 0;
                this.update();
            });
        }
    }

    private update() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const { settings, logRecords } = bb3PlusInstrument;
        const filter = settings.logFilter;

        // controls, when the settings changed
        if (
            filter !== this.shownFilter ||
            settings.logLevel != this.shownLogLevel
        ) {
            this.shownFilter = filter;
            this.shownLogLevel = settings.logLevel;
            this.levelChip.setValue(settings.logLevel);
            this.maxLevelChip.setValue(filter.maxLevel);
            this.slotChip.setValue(filter.slot);
            this.searchChip.setValue(filter.text);
            for (const button of Array.from(this.severityChips.children)) {
                const hidden =
                    filter.hiddenSeverities.indexOf(
                        (button as HTMLElement).dataset.value!
                    ) != -1;
                setClass(button, "off", hidden);
            }
            setVisible(this.resetSection, isLogFilterActive(filter));
            // the hidden categories
            this.shownCategories = undefined;
        }
        this.updateCategories(filter);

        // records; while not following, the record at the top stays there
        // when the oldest went
        const topRecord = this.follow ? undefined : this.getTopRecord();
        this.records = this.filtered.update(logRecords, filter);
        this.recordCount = this.records.length;
        setText(
            this.countText,
            this.recordCount == logRecords.length
                ? `${this.recordCount} records`
                : `${this.recordCount} of ${logRecords.length} records`
        );

        setText(
            this.emptyText,
            this.recordCount > 0
                ? ""
                : logRecords.length > 0
                  ? "No record matches the filter."
                  : bb3PlusInstrument.isPushConnected
                    ? "Waiting for debug log records..."
                    : "No records."
        );
        setVisible(this.emptyText, this.recordCount == 0);

        const height = this.recordCount * ROW_HEIGHT + "px";
        if (this.spacer.style.height != height) {
            this.spacer.style.height = height;
        }
        if (this.follow) {
            this.scrollToEnd();
        } else if (topRecord) {
            const index = this.findRecordIndex(topRecord.id);
            if (index != topRecord.index) {
                this.list.scrollTop += (index - topRecord.index) * ROW_HEIGHT;
                this.ownScrollTop = this.list.scrollTop;
            }
            this.renderRows();
        } else {
            this.renderRows();
        }
        this.updateDetails();
    }

    // the record in the top row and its index
    private getTopRecord() {
        let top: Row | undefined;
        const index = Math.floor(this.list.scrollTop / ROW_HEIGHT);
        for (const row of this.rows) {
            if (row.record && row.index == index) {
                top = row;
            }
        }
        return top ? { id: top.record!.id, index: top.index } : undefined;
    }

    // the index of the first record shown with this id or a newer one
    private findRecordIndex(id: number) {
        let low = 0;
        let high = this.recordCount;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (this.records[middle].id < id) {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        return low;
    }

    // when a category came, the categories were cleared or the filter changed
    private updateCategories(filter: LogFilter) {
        const logCategories = this.bb3PlusInstrument.logCategories;
        if (
            logCategories === this.shownCategories &&
            logCategories.size == this.shownCategoriesSize
        ) {
            return;
        }
        this.shownCategories = logCategories;
        this.shownCategoriesSize = logCategories.size;

        const categories = Array.from(
            new Set([...Array.from(logCategories), ...filter.hiddenCategories])
        ).sort();
        this.categoryChips.replaceChildren(
            ...categories.map(cat => {
                const chip = createFilterChip(
                    cat,
                    "Show or hide this category",
                    () =>
                        this.bb3PlusInstrument.setLogFilter({
                            ...this.bb3PlusInstrument.settings.logFilter,
                            hiddenCategories: toggle(
                                this.bb3PlusInstrument.settings.logFilter
                                    .hiddenCategories,
                                cat
                            )
                        })
                );
                setClass(
                    chip,
                    "off",
                    filter.hiddenCategories.indexOf(cat) != -1
                );
                return chip;
            })
        );
        setVisible(this.categorySection, categories.length > 0);
    }

    // and draws the rows; the end from the record count and the list height,
    // without reading the layout
    private scrollToEnd() {
        const top = Math.max(
            0,
            this.recordCount * ROW_HEIGHT - this.listHeight
        );
        // a scroll of the user whose event didn't come yet stays (the rows
        // are drawn for it then), when the end didn't move
        if (top != this.renderedScrollTop) {
            this.list.scrollTop = top;
            this.ownScrollTop = top;
        }
        this.renderRows(top);
    }

    private onScroll() {
        if (this.list.clientHeight == 0) {
            // hidden, the scroll position is 0 then
            return;
        }
        const scrollTop = this.list.scrollTop;
        const own = scrollTop == this.ownScrollTop;
        this.ownScrollTop = -1;
        if (own) {
            // the scrolling of the view, the rows are drawn
            return;
        }
        // following while at the end
        const atEnd =
            scrollTop + this.listHeight >= (this.recordCount - 1) * ROW_HEIGHT;
        if (atEnd != this.follow) {
            this.setFollow(atEnd);
        }
        this.renderRows(scrollTop);
    }

    private onClick(event: MouseEvent) {
        const element = (event.target as HTMLElement).closest(
            ".EezStudio_BB3Plus_LogRow"
        ) as HTMLElement | null;
        if (!element) {
            return;
        }
        const index = parseInt(element.dataset.index!);
        const record =
            index < this.recordCount ? this.records[index] : undefined;
        if (record) {
            this.select(record.id);
        }
    }

    // the record with the id (0: none) selected, its details shown
    private select(id: number) {
        this.selectedId = id;
        for (const row of this.rows) {
            setClass(row.element, "selected", row.record?.id == id);
        }
        this.updateDetails();
    }

    private createRow(): Row {
        const row: Row = {
            element: h("div", {
                className: "EezStudio_BB3Plus_LogRow",
                style: { display: "none" }
            }),
            time: h("span", { className: "time" }),
            level: h("span", { className: "level" }),
            cat: h("span", { className: "cat" }),
            slot: h("span", { className: "slot" }),
            summary: h("span", { className: "summary" }),
            index: -1,
            record: undefined
        };
        row.element.style.height = ROW_HEIGHT + "px";
        row.element.append(row.time, row.level, row.cat, row.slot, row.summary);
        this.spacer.appendChild(row.element);
        return row;
    }

    private hideRow(row: Row) {
        row.index = -1;
        row.record = undefined;
        setVisible(row.element, false);
    }

    // Only the visible rows are elements. The row of a record is the one of
    // its index modulo the number of rows: a record keeps its row while it is
    // visible, only the rows of the records that came into view change.
    private renderRows(scrollTop = this.list.scrollTop) {
        this.renderedScrollTop = scrollTop;
        const first = Math.max(
            0,
            Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS
        );
        const last = Math.min(
            this.recordCount - 1,
            Math.ceil((scrollTop + this.listHeight) / ROW_HEIGHT) +
                OVERSCAN_ROWS
        );
        const count = Math.max(0, last - first + 1);

        if (this.rows.length < count) {
            // the rows of the indexes change
            for (const row of this.rows) {
                this.hideRow(row);
            }
            while (this.rows.length < count) {
                this.rows.push(this.createRow());
            }
        }

        // the rows that went out of view
        for (const row of this.rows) {
            if (row.index != -1 && (row.index < first || row.index > last)) {
                this.hideRow(row);
            }
        }

        const numRows = this.rows.length;
        for (let index = first; index <= last; index++) {
            const row = this.rows[index % numRows];
            const record = this.records[index];
            if (row.index != index) {
                if (row.index == -1) {
                    setVisible(row.element, true);
                }
                row.index = index;
                row.element.style.transform = `translateY(${
                    index * ROW_HEIGHT
                }px)`;
                row.element.dataset.index = String(index);
            }
            if (row.record !== record) {
                row.record = record;
                setText(row.time, getLogRecordTime(record));
                setText(row.level, String(record.level));
                setText(
                    row.cat,
                    record.type ? `${record.cat}/${record.type}` : record.cat
                );
                setText(row.slot, record.slot ? String(record.slot) : "");
                setText(row.summary, getLogRecordSummary(record));
                setClass(row.element, "error", record.sev == "error");
                setClass(row.element, "warning", record.sev == "warning");
                // a new selection sets the class of all rows (onClick)
                setClass(row.element, "selected", record.id == this.selectedId);
            }
        }
    }

    // the selected record, its JSON
    private updateDetails() {
        const all = this.bb3PlusInstrument.logRecords;
        let selected: LogRecord | undefined;
        if (this.selectedId && all.length > 0) {
            selected = all[this.selectedId - all[0].id];
            if (selected?.id != this.selectedId) {
                selected = undefined;
            }
        }
        const id = selected ? selected.id : 0;
        if (id != this.detailsId) {
            this.detailsId = id;
            let text = "";
            if (selected) {
                const json = getLogRecordJson(selected);
                text = json
                    ? JSON.stringify(json, undefined, 2)
                    : selected.line;
            }
            this.details.textContent = text;
            setText(
                this.detailsTitle,
                selected
                    ? `#${selected.id} · ${getLogRecordTime(selected)}`
                    : ""
            );
            setVisible(this.detailsCard, !!selected);
        }
    }
}
