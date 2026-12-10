// The side panel of the Terminal: tabs Calendar, Sessions and Scrapbook, and
// the search results while the history is searched.

import React from "react";
import {
    action,
    makeObservable,
    observable,
    reaction,
    runInAction
} from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { db } from "eez-studio-shared/db";
import { confirm } from "eez-studio-ui/dialog-electron";
import { Loader } from "eez-studio-ui/loader";

import type { IAppStore, History } from "instrument/window/history/history";
import type { IHistoryItem } from "instrument/window/history/item";
import {
    activityLogStore,
    IActivityLogEntry
} from "instrument/window/history/activity-log";
import { createHistoryItem } from "instrument/window/history/item-factory";
import {
    historySessions,
    IHistorySession,
    SESSION_FREE_ID
} from "instrument/window/history/session/store";
import {
    SessionList,
    showEditSessionNameDialog
} from "instrument/window/history/session/list-view";
import {
    getHistoryStoreByName,
    getScrapbookItemKey,
    getScrapbookStore,
    isHomeHistoryAppStore
} from "instrument/window/history/scrapbook";
import {
    CLIPBOARD_DATA_TYPE,
    CLIPBOARD_STORE_TYPE
} from "instrument/window/history/list-component";
import {
    isScrapbookItemType,
    formatShortTime,
    getUserLocale,
    isSameDay,
    startOfDay
} from "instrument/window/history/feed";
import { instruments } from "instrument/instrument-object";

import {
    Button,
    IconButton,
    PopoverMenu,
    SegmentedControl,
    SegmentedItem,
    SvgIcon
} from "instrument/window/terminal/ui";
import type {
    SidePanelTab,
    TerminalViewState
} from "instrument/window/terminal/view-state";

////////////////////////////////////////////////////////////////////////////////

const ALL_TABS: SegmentedItem[] = [
    { key: "calendar", label: "Calendar", icon: "calendar" },
    { key: "sessions", label: "Sessions", icon: "layers" },
    { key: "scrapbook", label: "Scrapbook", icon: "scrapbook" }
];

export const SidePanel = observer(
    class SidePanel extends React.Component<{
        appStore: IAppStore;
        viewState: TerminalViewState;
        // the history of the list (default: of the instrument)
        history?: History;
        // the tabs shown (default: all)
        tabs?: SidePanelTab[];
    }> {
        render() {
            const { appStore, viewState } = this.props;
            const history = this.props.history ?? appStore.history;

            const tabs = ALL_TABS.filter(
                item =>
                    (!this.props.tabs ||
                        this.props.tabs.indexOf(item.key as SidePanelTab) !=
                            -1) &&
                    (item.key != "sessions" || history.isSessionsSupported)
            );

            let tab = viewState.sidePanelTab;
            if (!tabs.find(item => item.key == tab)) {
                tab = tabs[0].key as SidePanelTab;
            }

            const searching = history.search.searchActive;

            let content;
            if (searching) {
                content = <SearchResultsPane history={history} />;
            } else if (tab == "calendar") {
                content = <CalendarTab history={history} />;
            } else if (tab == "sessions") {
                content = (
                    <SessionsTab appStore={appStore} viewState={viewState} />
                );
            } else {
                content = <ScrapbookTab appStore={appStore} />;
            }

            return (
                <aside
                    className="EezStudio_Term_SidePanel"
                    aria-label="History side panel"
                >
                    <div className="EezStudio_Term_SidePanelTabs">
                        {tabs.length > 1 ? (
                            <SegmentedControl
                                items={tabs}
                                value={searching ? undefined : tab}
                                onChange={key => {
                                    if (searching) {
                                        viewState.setSearchText("");
                                        history.search.search("");
                                    }
                                    viewState.setSidePanelTab(
                                        key as SidePanelTab
                                    );
                                }}
                                mode="tabs"
                                ariaLabel="Side panel"
                                stacked
                            />
                        ) : (
                            <div className="EezStudio_Term_SidePanelTitle">
                                {searching ? "Search results" : tabs[0].label}
                            </div>
                        )}
                        <IconButton
                            icon="close"
                            compact
                            label="Close side panel"
                            onClick={() => viewState.setSidePanelOpen(false)}
                        />
                    </div>
                    <div
                        className="EezStudio_Term_SidePanelContent"
                        role="tabpanel"
                    >
                        {content}
                    </div>
                </aside>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

function formatResultDate(date: Date) {
    const today = new Date();
    if (isSameDay(date, today)) {
        return "Today, " + formatShortTime(date);
    }
    try {
        return new Intl.DateTimeFormat(getUserLocale(), {
            day: "numeric",
            month: "short",
            year:
                date.getFullYear() == today.getFullYear()
                    ? undefined
                    : "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).format(date);
    } catch (err) {
        return date.toLocaleString();
    }
}

const SearchResultsPane = observer(
    class SearchResultsPane extends React.Component<{ history: History }> {
        getInfo(logEntry: IActivityLogEntry) {
            try {
                const historyItem = createHistoryItem(
                    this.props.history.options.store,
                    logEntry
                );
                return historyItem.info;
            } catch (err) {
                return `${logEntry.type}: ${logEntry.message.slice(0, 100)}`;
            }
        }

        render() {
            const search = this.props.history.search;
            const count = search.searchResults.length;

            return (
                <div className="EezStudio_Term_SearchResults">
                    <div className="EezStudio_Term_SearchResultsHeader">
                        <span>
                            {count > 0
                                ? `${count} ${count == 1 ? "match" : "matches"}`
                                : search.searchInProgress
                                  ? "Searching…"
                                  : "No matches"}
                        </span>
                        {search.searchInProgress && <Loader size={16} />}
                        {search.searchInProgress && (
                            <button
                                type="button"
                                className="EezStudio_Term_Link"
                                onClick={() => search.stopSearch()}
                            >
                                Stop
                            </button>
                        )}
                    </div>
                    <div className="EezStudio_Term_SearchResultsList">
                        {search.searchResults.map(searchResult => (
                            <button
                                key={searchResult.logEntry.id}
                                type="button"
                                className={classNames(
                                    "EezStudio_Term_SearchResult",
                                    { selected: searchResult.selected }
                                )}
                                onClick={() =>
                                    search.selectSearchResult(searchResult)
                                }
                            >
                                <span className="EezStudio_Term_SearchResultDate">
                                    {formatResultDate(
                                        searchResult.logEntry.date
                                    )}
                                </span>
                                <span className="EezStudio_Term_SearchResultInfo">
                                    {this.getInfo(searchResult.logEntry)}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

function getFirstDayOfWeek() {
    // 0 = Sunday, ..., 6 = Saturday
    try {
        const locale: any = new Intl.Locale(getUserLocale());
        const weekInfo = locale.getWeekInfo?.() ?? locale.weekInfo;
        if (weekInfo && typeof weekInfo.firstDay == "number") {
            return weekInfo.firstDay % 7;
        }
    } catch (err) {}
    return 1;
}

function getWeekdayInitials(firstDay: number) {
    const format = new Intl.DateTimeFormat(getUserLocale(), {
        weekday: "short"
    });
    const initials: string[] = [];
    for (let i = 0; i < 7; i++) {
        // 2023-01-01 was a Sunday
        const date = new Date(2023, 0, 1 + ((firstDay + i) % 7));
        initials.push(format.format(date).slice(0, 2));
    }
    return initials;
}

function monthOf(date: Date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
}

// the shade of a day in the calendar: 0 no activity, 1-4 more and more
// history items (1-24, 25-74, 75-199, 200 and more)
function getActivityLevel(count: number) {
    if (count <= 0) {
        return 0;
    }
    if (count < 25) {
        return 1;
    }
    if (count < 75) {
        return 2;
    }
    if (count < 200) {
        return 3;
    }
    return 4;
}

// the scroll container of the element shows it: at the end of the view or
// the nearest edge (the calendar caption covers the bottom of the view)
function scrollIntoContainer(element: HTMLElement, block: "end" | "nearest") {
    let container = element.parentElement;
    while (container) {
        const overflowY = getComputedStyle(container).overflowY;
        if (overflowY == "auto" || overflowY == "scroll") {
            break;
        }
        container = container.parentElement;
    }
    if (!container || container.clientHeight == 0) {
        return;
    }

    const caption = container.querySelector<HTMLElement>(
        ".EezStudio_Term_CalendarCaption"
    );
    const bottomSpace = (caption?.offsetHeight ?? 0) + 8;

    const containerRect = container.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const top = rect.top - containerRect.top + container.scrollTop;
    const bottom = top + rect.height;

    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight - bottomSpace;

    if (block == "end" || bottom > viewBottom) {
        container.scrollTop = Math.max(
            0,
            bottom - (container.clientHeight - bottomSpace)
        );
    } else if (top < viewTop) {
        container.scrollTop = top;
    }
}

const CalendarMonth = observer(
    class CalendarMonth extends React.Component<{
        history: History;
        month: Date;
        firstDay: number;
        initials: string[];
    }> {
        ref = React.createRef<HTMLDivElement>();
        wasSelected = false;

        get isSelected() {
            return !!this.props.history.calendar.isSelectedMonth(
                this.props.month
            );
        }

        componentDidMount() {
            this.wasSelected = this.isSelected;
            if (this.wasSelected && this.ref.current) {
                scrollIntoContainer(this.ref.current, "end");
            }
        }

        componentDidUpdate() {
            // the month of the day shown in the feed comes into view
            const selected = this.isSelected;
            if (selected && !this.wasSelected && this.ref.current) {
                scrollIntoContainer(this.ref.current, "nearest");
            }
            this.wasSelected = selected;
        }

        render() {
            const calendar = this.props.history.calendar;
            const { month, firstDay, initials } = this.props;

            const today = startOfDay(new Date());

            let monthLabel;
            try {
                monthLabel = new Intl.DateTimeFormat(getUserLocale(), {
                    month: "long",
                    year: "numeric"
                }).format(month);
            } catch (err) {
                monthLabel = month.toDateString();
            }

            const dayFormat = new Intl.DateTimeFormat(getUserLocale(), {
                dateStyle: "full"
            });

            const cells: React.ReactNode[] = [];
            const offset = (month.getDay() - firstDay + 7) % 7;
            for (let i = 0; i < offset; i++) {
                cells.push(<span key={"e" + i} />);
            }

            const day = new Date(month);
            while (day.getMonth() == month.getMonth()) {
                const date = new Date(day);
                const count = calendar.getActivityCount(date);
                const level = getActivityLevel(count);
                const isToday = isSameDay(date, today);
                const selected = !!calendar.isSelectedDay(date);
                cells.push(
                    <button
                        key={date.getDate()}
                        type="button"
                        className={classNames(
                            "EezStudio_Term_Day",
                            level > 0 && "activity activity-" + level,
                            {
                                today: isToday,
                                selected
                            }
                        )}
                        aria-label={
                            dayFormat.format(date) +
                            (count > 0
                                ? `, ${count} history items`
                                : ", no activity")
                        }
                        aria-current={isToday ? "date" : undefined}
                        aria-disabled={count == 0}
                        title={
                            count > 0 ? `${count} history items` : "No activity"
                        }
                        onClick={action(() => {
                            if (calendar.getActivityCount(date) > 0) {
                                calendar.selectDay(date);
                            }
                        })}
                    >
                        {date.getDate()}
                    </button>
                );
                day.setDate(day.getDate() + 1);
            }

            return (
                <div
                    ref={this.ref}
                    className={classNames("EezStudio_Term_CalendarMonth", {
                        selected: this.isSelected
                    })}
                    role="group"
                    aria-label={monthLabel}
                >
                    <div className="EezStudio_Term_CalendarHeader">
                        {monthLabel}
                    </div>
                    <div className="EezStudio_Term_CalendarGrid">
                        {initials.map((initial, i) => (
                            <span
                                key={"w" + i}
                                className="EezStudio_Term_Weekday"
                                aria-hidden="true"
                            >
                                {initial}
                            </span>
                        ))}
                        {cells}
                    </div>
                </div>
            );
        }
    }
);

// all the months with activity (and the current month), oldest first
const CalendarTab = observer(
    class CalendarTab extends React.Component<{ history: History }> {
        ref = React.createRef<HTMLDivElement>();
        monthsKey = "";

        // months added (the calendar loaded): the selected month in view
        componentDidUpdate() {
            const element = this.ref.current;
            if (!element) {
                return;
            }
            const monthsKey = Array.from(
                element.querySelectorAll(".EezStudio_Term_CalendarMonth")
            )
                .map(month => month.getAttribute("aria-label"))
                .join(",");
            if (monthsKey != this.monthsKey) {
                this.monthsKey = monthsKey;
                const selected = element.querySelector<HTMLElement>(
                    ".EezStudio_Term_CalendarMonth.selected"
                );
                if (selected) {
                    scrollIntoContainer(selected, "end");
                }
            }
        }

        monthHasActivity(month: Date) {
            const calendar = this.props.history.calendar;
            const day = new Date(month);
            while (day.getMonth() == month.getMonth()) {
                if (calendar.getActivityCount(day) > 0) {
                    return true;
                }
                day.setDate(day.getDate() + 1);
            }
            return false;
        }

        render() {
            const history = this.props.history;
            const calendar = history.calendar;

            const firstDay = getFirstDayOfWeek();
            const initials = getWeekdayInitials(firstDay);

            const today = new Date();
            const startMonth = monthOf(calendar.minDate ?? today);
            const endMonth = monthOf(
                calendar.maxDate && calendar.maxDate > today
                    ? calendar.maxDate
                    : today
            );

            const months: React.ReactNode[] = [];
            const month = new Date(startMonth);
            while (month <= endMonth) {
                if (
                    month.getTime() == endMonth.getTime() ||
                    this.monthHasActivity(month)
                ) {
                    months.push(
                        <CalendarMonth
                            key={month.getTime()}
                            history={history}
                            month={new Date(month)}
                            firstDay={firstDay}
                            initials={initials}
                        />
                    );
                }
                month.setMonth(month.getMonth() + 1);
            }

            return (
                <div className="EezStudio_Term_Calendar" ref={this.ref}>
                    {months}
                    <div className="EezStudio_Term_Caption EezStudio_Term_CalendarCaption">
                        <span>Less</span>
                        <span
                            className="EezStudio_Term_ActivityLegend"
                            title="1-24, 25-74, 75-199, 200 and more history items"
                        >
                            {[1, 2, 3, 4].map(level => (
                                <span
                                    key={level}
                                    className={
                                        "EezStudio_Term_ActivitySwatch activity-" +
                                        level
                                    }
                                />
                            ))}
                        </span>
                        <span>More · click a day to jump there</span>
                    </div>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

interface ISessionStats {
    count: number;
    lastActivity: Date | undefined;
}

// the number of items and the last activity of every session, one query,
// made again at most every 2 s while the Sessions tab is shown
class SessionStats {
    stats = new Map<string, ISessionStats>();
    total: ISessionStats = { count: 0, lastActivity: undefined };
    lastUpdate = 0;
    timeout: any;

    constructor() {
        makeObservable(this, {
            stats: observable.ref,
            total: observable.ref
        });
    }

    update() {
        const now = Date.now();
        if (now - this.lastUpdate < 2000) {
            if (!this.timeout) {
                this.timeout = setTimeout(
                    () => {
                        this.timeout = undefined;
                        this.update();
                    },
                    2000 - (now - this.lastUpdate)
                );
            }
            return;
        }
        this.lastUpdate = now;

        try {
            const rows = db
                .prepare(
                    `SELECT sid, count(*) AS count, max(date) AS last FROM "${activityLogStore.storeName}" WHERE NOT deleted GROUP BY sid`
                )
                .all() as any[];

            const stats = new Map<string, ISessionStats>();
            let totalCount = 0;
            let totalLast = 0;
            for (const row of rows) {
                const count = Number(row.count);
                const last = Number(row.last);
                totalCount += count;
                totalLast = Math.max(totalLast, last);
                if (row.sid != null) {
                    stats.set(String(row.sid), {
                        count,
                        lastActivity: last ? new Date(last) : undefined
                    });
                }
            }

            runInAction(() => {
                this.stats = stats;
                this.total = {
                    count: totalCount,
                    lastActivity: totalLast ? new Date(totalLast) : undefined
                };
            });
        } catch (err) {
            console.error(err);
        }
    }

    get(session: IHistorySession): ISessionStats {
        if (session.id == SESSION_FREE_ID) {
            return this.total;
        }
        return (
            this.stats.get(String(session.id)) ?? {
                count: 0,
                lastActivity: undefined
            }
        );
    }

    dispose() {
        if (this.timeout) {
            clearTimeout(this.timeout);
        }
    }
}

function formatLastActivity(date: Date) {
    const today = startOfDay(new Date());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (isSameDay(date, today)) {
        return "Today, " + formatShortTime(date);
    }
    if (isSameDay(date, yesterday)) {
        return "Yesterday, " + formatShortTime(date);
    }
    try {
        return new Intl.DateTimeFormat(getUserLocale(), {
            day: "numeric",
            month: "short",
            year: "numeric"
        }).format(date);
    } catch (err) {
        return date.toDateString();
    }
}

function isValidSessionName(session: IHistorySession, name: string) {
    name = name.trim();
    return (
        name.length > 0 &&
        !historySessions.sessions.find(
            other => other.id != session.id && other.name == name
        )
    );
}

const SessionRow = observer(
    class SessionRow extends React.Component<
        {
            appStore: IAppStore;
            session: IHistorySession;
            stats: ISessionStats;
            active: boolean;
            renaming: boolean;
            onRename: (renaming: boolean) => void;
        },
        { menuAnchor: HTMLElement | undefined; name: string }
    > {
        state = { menuAnchor: undefined, name: "" } as {
            menuAnchor: HTMLElement | undefined;
            name: string;
        };

        rowRef = React.createRef<HTMLDivElement>();
        moreRef = React.createRef<HTMLButtonElement>();

        get isFree() {
            return this.props.session.id == SESSION_FREE_ID;
        }

        componentDidUpdate(prevProps: { renaming: boolean }) {
            if (this.props.renaming && !prevProps.renaming) {
                this.setState({ name: this.props.session.name });
            }
        }

        activate = () => {
            historySessions.activateSession(this.props.session.id);
        };

        startRename = () => {
            if (!this.isFree) {
                this.setState({ name: this.props.session.name });
                this.props.onRename(true);
            }
        };

        finishRename = (save: boolean) => {
            if (save) {
                const name = this.state.name.trim();
                if (
                    name != this.props.session.name &&
                    isValidSessionName(this.props.session, name)
                ) {
                    historySessions.updateSessionName(this.props.session, name);
                }
            }
            this.props.onRename(false);
        };

        delete = () => {
            const session = this.props.session;
            confirm(
                `Delete the session "${session.name}"?`,
                "The session can be restored from the deleted sessions.",
                () => historySessions.deleteSession(session)
            );
        };

        showInHistory = () => {
            historySessions.activateSession(this.props.session.id);
            setTimeout(() => this.props.appStore.history.calendar.showRecent());
        };

        openMenu = (anchor: HTMLElement) => {
            this.setState({ menuAnchor: anchor });
        };

        render() {
            const { session, stats, active } = this.props;

            const line2 =
                stats.lastActivity && stats.count > 0
                    ? formatLastActivity(stats.lastActivity) +
                      ` · ${stats.count} ${stats.count == 1 ? "item" : "items"}`
                    : "No activity";

            return (
                <div
                    ref={this.rowRef}
                    className={classNames("EezStudio_Term_SessionRow", {
                        active,
                        free: this.isFree
                    })}
                    onContextMenu={event => {
                        event.preventDefault();
                        this.openMenu(
                            this.moreRef.current ?? this.rowRef.current!
                        );
                    }}
                >
                    {this.props.renaming ? (
                        <div className="EezStudio_Term_SessionRename">
                            <input
                                className="EezStudio_Term_Input"
                                aria-label="Session name"
                                autoFocus
                                value={this.state.name}
                                aria-invalid={
                                    !isValidSessionName(
                                        session,
                                        this.state.name
                                    )
                                }
                                onChange={event =>
                                    this.setState({ name: event.target.value })
                                }
                                onKeyDown={event => {
                                    if (event.key == "Enter") {
                                        event.preventDefault();
                                        this.finishRename(true);
                                    } else if (event.key == "Escape") {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        this.finishRename(false);
                                    }
                                }}
                                onBlur={() => this.finishRename(true)}
                            />
                            <div className="EezStudio_Term_SessionLine2">
                                Enter saves · Esc cancels
                            </div>
                        </div>
                    ) : (
                        <button
                            type="button"
                            className="EezStudio_Term_SessionButtonRow"
                            title={session.name}
                            aria-current={active ? "true" : undefined}
                            onClick={this.activate}
                            onDoubleClick={this.startRename}
                            onKeyDown={event => {
                                if (event.key == "F2") {
                                    event.preventDefault();
                                    this.startRename();
                                }
                            }}
                        >
                            <span className="EezStudio_Term_SessionLine1">
                                <span className="EezStudio_Term_SessionName">
                                    {session.name}
                                </span>
                                {active && (
                                    <span className="EezStudio_Term_ActiveBadge">
                                        Active
                                    </span>
                                )}
                            </span>
                            <span className="EezStudio_Term_SessionLine2">
                                {line2}
                            </span>
                        </button>
                    )}
                    {!this.props.renaming && (
                        <IconButton
                            buttonRef={this.moreRef}
                            className="EezStudio_Term_SessionMore"
                            icon="more"
                            compact
                            label={`More actions for ${session.name}`}
                            aria-haspopup="menu"
                            onClick={event =>
                                this.openMenu(event.currentTarget)
                            }
                        />
                    )}
                    {this.state.menuAnchor && (
                        <PopoverMenu
                            anchor={this.state.menuAnchor}
                            ariaLabel={`Actions for ${session.name}`}
                            onClose={() =>
                                this.setState({ menuAnchor: undefined })
                            }
                            commands={[
                                {
                                    label: "Rename",
                                    onClick: this.startRename,
                                    disabled: this.isFree
                                },
                                {
                                    label: "Show in history",
                                    onClick: this.showInHistory
                                },
                                {
                                    label: "Delete…",
                                    onClick: this.delete,
                                    danger: true,
                                    disabled: this.isFree
                                }
                            ]}
                        />
                    )}
                </div>
            );
        }
    }
);

const SessionsTab = observer(
    class SessionsTab extends React.Component<{
        appStore: IAppStore;
        viewState: TerminalViewState;
    }> {
        sessionStats = new SessionStats();
        searchRef = React.createRef<HTMLInputElement>();

        filter = "";
        showInactive = false;
        renamingId: string | undefined = undefined;

        disposeReactions: (() => void)[] = [];

        constructor(props: any) {
            super(props);
            makeObservable(this, {
                filter: observable,
                showInactive: observable,
                renamingId: observable
            });
        }

        componentDidMount() {
            this.sessionStats.update();

            this.disposeReactions.push(
                // more items in the history, other sessions
                reaction(
                    () => [
                        this.props.appStore.history.items.length,
                        historySessions.sessions.length,
                        historySessions.activeSession.id
                    ],
                    () => this.sessionStats.update()
                ),
                reaction(
                    () => this.props.viewState.focusSessionSearchRequest,
                    () => this.focusSearch()
                )
            );

            if (this.props.viewState.focusSessionSearchRequest > 0) {
                this.focusSearch();
            }
        }

        componentWillUnmount() {
            this.disposeReactions.forEach(dispose => dispose());
            this.sessionStats.dispose();
        }

        focusSearch() {
            setTimeout(() => this.searchRef.current?.focus());
        }

        newSession = () => {
            showEditSessionNameDialog(undefined, name => {
                historySessions.createNewSession(name);
            });
        };

        render() {
            if (historySessions.showDeleted) {
                return (
                    <div className="EezStudio_Term_DeletedSessions">
                        <SessionList appStore={this.props.appStore} />
                    </div>
                );
            }

            const activeId = historySessions.activeSession.id;
            const filter = this.filter.trim().toLowerCase();

            const sessions = historySessions.sessions
                .filter(
                    session =>
                        !filter ||
                        session.name.toLowerCase().indexOf(filter) != -1
                )
                .map(session => ({
                    session,
                    stats: this.sessionStats.get(session)
                }));

            const withActivity = sessions
                .filter(
                    ({ session, stats }) =>
                        stats.count > 0 || session.id == activeId
                )
                .sort(
                    (a, b) =>
                        (b.stats.lastActivity?.getTime() ?? 0) -
                        (a.stats.lastActivity?.getTime() ?? 0)
                );

            const withoutActivity = sessions
                .filter(
                    ({ session, stats }) =>
                        stats.count == 0 && session.id != activeId
                )
                .sort((a, b) => a.session.name.localeCompare(b.session.name));

            // Recent: the last 12 months, then a section per year
            const recentLimit = new Date();
            recentLimit.setFullYear(recentLimit.getFullYear() - 1);

            const sections: { label: string; rows: typeof sessions }[] = [];
            for (const row of withActivity) {
                const last = row.stats.lastActivity;
                const label =
                    !last || last >= recentLimit
                        ? "Recent"
                        : last.getFullYear().toString();
                let section = sections[sections.length - 1];
                if (!section || section.label != label) {
                    section = { label, rows: [] };
                    sections.push(section);
                }
                section.rows.push(row);
            }

            const renderRow = (row: (typeof sessions)[0]) => (
                <SessionRow
                    key={row.session.id}
                    appStore={this.props.appStore}
                    session={row.session}
                    stats={row.stats}
                    active={row.session.id == activeId}
                    renaming={this.renamingId == row.session.id}
                    onRename={action((renaming: boolean) => {
                        this.renamingId = renaming ? row.session.id : undefined;
                    })}
                />
            );

            return (
                <div className="EezStudio_Term_Sessions">
                    <div className="EezStudio_Term_SessionsTop">
                        <div className="EezStudio_Term_Search compact">
                            <SvgIcon icon="search" size={14} />
                            <input
                                ref={this.searchRef}
                                type="text"
                                aria-label="Find session"
                                placeholder="Find session"
                                value={this.filter}
                                onChange={action(event => {
                                    this.filter = event.target.value;
                                })}
                                onKeyDown={action(event => {
                                    if (event.key == "Escape" && this.filter) {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        this.filter = "";
                                    }
                                })}
                            />
                        </div>
                        <Button
                            primary
                            compact
                            icon="plus"
                            title="Create a new session and make it active"
                            onClick={this.newSession}
                        >
                            New
                        </Button>
                    </div>
                    <div className="EezStudio_Term_SessionsList">
                        {sections.map(section => (
                            <div
                                key={section.label}
                                role="group"
                                aria-label={section.label}
                            >
                                <div className="EezStudio_Term_SectionLabel">
                                    {section.label}
                                </div>
                                {section.rows.map(renderRow)}
                            </div>
                        ))}
                        {withoutActivity.length > 0 && (
                            <>
                                <div className="EezStudio_Term_Collapsed">
                                    <span>
                                        {withoutActivity.length}{" "}
                                        {withoutActivity.length == 1
                                            ? "session"
                                            : "sessions"}{" "}
                                        with no activity
                                    </span>
                                    <button
                                        type="button"
                                        className="EezStudio_Term_Link"
                                        aria-expanded={this.showInactive}
                                        onClick={action(() => {
                                            this.showInactive =
                                                !this.showInactive;
                                        })}
                                    >
                                        {this.showInactive ? "Hide" : "Show"}
                                    </button>
                                </div>
                                {this.showInactive &&
                                    withoutActivity.map(renderRow)}
                            </>
                        )}
                        {sections.length == 0 &&
                            withoutActivity.length == 0 && (
                                <div className="EezStudio_Term_Empty">
                                    No session found
                                </div>
                            )}
                        {historySessions.deletedSessions.length > 0 && (
                            <button
                                type="button"
                                className="EezStudio_Term_Link EezStudio_Term_DeletedLink"
                                onClick={() =>
                                    historySessions.setShowDeleted(true)
                                }
                            >
                                Deleted sessions (
                                {historySessions.deletedSessions.length})
                            </button>
                        )}
                    </div>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const SCRAPBOOK_DATA_TYPE = "application/eez-studio-scrapbook-item";

function getNoteText(note: string | undefined) {
    if (!note) {
        return "";
    }
    try {
        const ops = JSON.parse(note);
        if (Array.isArray(ops)) {
            return ops
                .map(op => (typeof op.insert == "string" ? op.insert : ""))
                .join("")
                .trim();
        }
    } catch (err) {}
    return note;
}

function formatScrapbookTime(date: Date) {
    try {
        return new Intl.DateTimeFormat(getUserLocale(), {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).format(date);
    } catch (err) {
        return date.toLocaleString();
    }
}

const ScrapbookCard = observer(
    class ScrapbookCard extends React.Component<{
        appStore: IAppStore;
        item: IHistoryItem;
        selected: boolean;
        onSelect: () => void;
        onShowInHistory: () => void;
        onRemove: () => void;
    }> {
        state = { menuAnchor: undefined as HTMLElement | undefined };

        render() {
            const { appStore, item } = this.props;
            const historyItem = item as any;

            const thumbnail: React.ReactNode =
                historyItem.getThumbnailElement?.(appStore);
            const title: string = historyItem.cardTitle ?? item.type;
            const sourceName =
                item.store.storeName === activityLogStore.storeName
                    ? instruments.get(item.oid)?.name
                    : item.sid
                      ? item.store.getSourceDescription?.(item.sid)
                      : undefined;
            const note =
                item.type == "activity-log/note"
                    ? getNoteText(item.message)
                    : getNoteText(historyItem.note);

            return (
                <div
                    className={classNames("EezStudio_Term_ScrapCard", {
                        selected: this.props.selected
                    })}
                    data-scrapbook-item-id={item.id}
                    draggable={true}
                    tabIndex={0}
                    aria-label={title}
                    onClick={this.props.onSelect}
                    onKeyDown={event => {
                        if (event.key == "Delete") {
                            this.props.onRemove();
                        }
                    }}
                    onContextMenu={event => {
                        event.preventDefault();
                        this.props.onSelect();
                        this.setState({ menuAnchor: event.currentTarget });
                    }}
                    onDragStart={event => {
                        event.dataTransfer.effectAllowed = "copy";
                        event.dataTransfer.setData(
                            CLIPBOARD_DATA_TYPE,
                            item.id
                        );
                        event.dataTransfer.setData(
                            SCRAPBOOK_DATA_TYPE,
                            item.id
                        );
                        event.dataTransfer.setData(
                            CLIPBOARD_STORE_TYPE,
                            item.store.storeName
                        );
                    }}
                >
                    <div className="EezStudio_Term_ScrapThumb">
                        {thumbnail ?? (
                            <SvgIcon
                                icon={historyItem.cardIcon ?? "file"}
                                size={28}
                            />
                        )}
                    </div>
                    <div className="EezStudio_Term_ScrapTitle" title={title}>
                        {title}
                    </div>
                    <div className="EezStudio_Term_ScrapMeta">
                        {(sourceName ? sourceName + " · " : "") +
                            formatScrapbookTime(item.date)}
                    </div>
                    {note && (
                        <div className="EezStudio_Term_ScrapNote">{note}</div>
                    )}
                    {this.state.menuAnchor && (
                        <PopoverMenu
                            anchor={this.state.menuAnchor}
                            ariaLabel={`Actions for ${title}`}
                            onClose={() =>
                                this.setState({ menuAnchor: undefined })
                            }
                            commands={[
                                ...(item.store.storeName ===
                                appStore.history.options.store.storeName
                                    ? [
                                          {
                                              label: "Show in history",
                                              onClick: this.props.onShowInHistory
                                          }
                                      ]
                                    : []),
                                {
                                    label: "Remove from scrapbook",
                                    onClick: this.props.onRemove,
                                    danger: true
                                }
                            ]}
                        />
                    )}
                </div>
            );
        }
    }
);

interface IScrapbookDrop {
    // the dropped item goes before the card with this index
    index: number;
    // the insertion line, in the grid (undefined: no cards)
    line:
        | { left: number; top: number; width: number; height: number }
        | undefined;
}

const ScrapbookTab = observer(
    class ScrapbookTab extends React.Component<{ appStore: IAppStore }> {
        gridRef = React.createRef<HTMLDivElement>();
        drop: IScrapbookDrop | undefined = undefined;
        leaveTimeout: any;

        constructor(props: any) {
            super(props);
            makeObservable(this, { drop: observable.ref });
        }

        componentWillUnmount() {
            clearTimeout(this.leaveTimeout);
        }

        getCards() {
            return Array.from(
                this.gridRef.current?.querySelectorAll<HTMLElement>(
                    ".EezStudio_Term_ScrapCard"
                ) ?? []
            );
        }

        // the cards in the reading order: before the card the pointer is
        // above (one column: above its middle), or left of in its row
        getDropIndex(event: React.DragEvent, cards: HTMLElement[]) {
            const columns = getScrapbookStore().columns;
            for (let i = 0; i < cards.length; i++) {
                const rect = cards[i].getBoundingClientRect();
                if (event.clientY < rect.top) {
                    return i;
                }
                if (event.clientY <= rect.bottom) {
                    if (
                        columns == 1
                            ? event.clientY < rect.top + rect.height / 2
                            : event.clientX < rect.left + rect.width / 2
                    ) {
                        return i;
                    }
                }
            }
            return cards.length;
        }

        // a line in the gap before the card (after the last one): above it
        // in one column, left of it in more columns
        getDropLine(index: number, cards: HTMLElement[]) {
            const grid = this.gridRef.current;
            if (!grid || cards.length == 0) {
                return undefined;
            }
            const g = grid.getBoundingClientRect();
            const after = index >= cards.length;
            const r =
                cards[after ? cards.length - 1 : index].getBoundingClientRect();
            const thickness = 3;
            if (getScrapbookStore().columns == 1) {
                return {
                    left: r.left - g.left,
                    top:
                        (after ? r.bottom + 4 : r.top - 4) -
                        g.top -
                        thickness / 2,
                    width: r.width,
                    height: thickness
                };
            }
            return {
                left:
                    (after ? r.right + 4 : r.left - 4) - g.left - thickness / 2,
                top: r.top - g.top,
                width: thickness,
                height: r.height
            };
        }

        onDragOver = action((event: React.DragEvent) => {
            if (!event.dataTransfer.types.includes(CLIPBOARD_DATA_TYPE)) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "copy";

            // still over the scrapbook (dragover comes again and again)
            clearTimeout(this.leaveTimeout);

            const cards = this.getCards();
            const index = this.getDropIndex(event, cards);
            if (!this.drop || this.drop.index != index) {
                this.drop = { index, line: this.getDropLine(index, cards) };
            }
        });

        // dragleave comes also when the pointer goes from one element to
        // another inside: cleared only when no dragover follows
        onDragLeave = () => {
            clearTimeout(this.leaveTimeout);
            this.leaveTimeout = setTimeout(
                action(() => {
                    this.drop = undefined;
                }),
                100
            );
        };

        onDrop = action((event: React.DragEvent) => {
            event.preventDefault();
            event.stopPropagation();
            clearTimeout(this.leaveTimeout);

            const itemId = event.dataTransfer.getData(CLIPBOARD_DATA_TYPE);
            const storeName = event.dataTransfer.getData(CLIPBOARD_STORE_TYPE);
            const index =
                this.drop?.index ?? this.getDropIndex(event, this.getCards());
            this.drop = undefined;

            const store = getHistoryStoreByName(storeName);
            const activityLogEntry = store.findById(itemId);
            if (
                activityLogEntry &&
                isScrapbookItemType(activityLogEntry.type)
            ) {
                const items = getScrapbookStore().items(this.props.appStore);
                getScrapbookStore().insertBeforeItem(
                    index < items.length ? items[index] : undefined,
                    activityLogEntry,
                    store
                );
            }
        });

        render() {
            const scrapbook = getScrapbookStore();
            const items = scrapbook.items(this.props.appStore);

            const drop = this.drop;

            return (
                <div
                    className="EezStudio_Term_Scrapbook"
                    onDragOver={this.onDragOver}
                    onDragLeave={this.onDragLeave}
                    onDrop={this.onDrop}
                >
                    <div className="EezStudio_Term_ScrapbookTop">
                        {isHomeHistoryAppStore(this.props.appStore) ? (
                            <span />
                        ) : (
                            <label className="EezStudio_Term_Check">
                                <input
                                    type="checkbox"
                                    className="form-check-input"
                                    checked={scrapbook.showAll}
                                    onChange={action(event => {
                                        scrapbook.showAll =
                                            event.target.checked;
                                    })}
                                />
                                All instruments
                            </label>
                        )}
                        <label className="EezStudio_Term_Size">
                            <span>Size</span>
                            <input
                                type="range"
                                className="form-range"
                                min={1}
                                max={3}
                                step={1}
                                value={4 - scrapbook.columns}
                                aria-valuetext={`${scrapbook.columns} ${
                                    scrapbook.columns == 1
                                        ? "column"
                                        : "columns"
                                }`}
                                onChange={action(event => {
                                    scrapbook.columns =
                                        4 - parseInt(event.target.value);
                                })}
                            />
                        </label>
                    </div>
                    <div
                        ref={this.gridRef}
                        className={classNames(
                            "EezStudio_Term_ScrapGrid",
                            "columns-" + scrapbook.columns,
                            { dragOver: drop != undefined }
                        )}
                    >
                        {items.map(item => (
                            <React.Fragment key={getScrapbookItemKey(item)}>
                                <ScrapbookCard
                                    appStore={this.props.appStore}
                                    item={item}
                                    selected={
                                        scrapbook.selection.items.indexOf(
                                            item
                                        ) != -1
                                    }
                                    onSelect={() =>
                                        scrapbook.selection.selectItems([item])
                                    }
                                    onShowInHistory={() =>
                                        this.props.appStore.history.showItem(
                                            item
                                        )
                                    }
                                    onRemove={() => {
                                        scrapbook.selection.selectItems([item]);
                                        scrapbook.deleteSelectedHistoryItems();
                                    }}
                                />
                            </React.Fragment>
                        ))}
                        {drop?.line && (
                            <div
                                className="EezStudio_Term_ScrapDropMark"
                                style={drop.line}
                            />
                        )}
                        {items.length == 0 && (
                            <div className="EezStudio_Term_Empty">
                                Drag items from the history here to keep them at
                                hand.
                            </div>
                        )}
                    </div>
                    <div className="EezStudio_Term_Caption">
                        Drag an item into the history to reuse it.
                    </div>
                </div>
            );
        }
    }
);
