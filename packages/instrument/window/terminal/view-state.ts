// The state of the Terminal view of one instrument: side panel open and its
// tab, feed or table view, the search text. Kept per instrument in the local
// storage (not the search text).

import { action, makeObservable, observable } from "mobx";

export type SidePanelTab = "calendar" | "sessions" | "scrapbook";

// "feed": every command with its response as a block, "table": the
// successive commands and responses in two columns
export type HistoryViewMode = "feed" | "table";

// the width of the command column of the table view, a part of the table
export const DEFAULT_COMMAND_COLUMN = 0.4;
const MIN_COMMAND_COLUMN = 0.15;
const MAX_COMMAND_COLUMN = 0.85;

interface IPersistedState {
    sidePanelOpen: boolean;
    sidePanelTab: SidePanelTab;
    viewMode: HistoryViewMode;
    commandColumn: number;
}

export class TerminalViewState {
    sidePanelOpen = true;
    sidePanelTab: SidePanelTab = "sessions";

    viewMode: HistoryViewMode = "feed";
    commandColumn = DEFAULT_COMMAND_COLUMN;

    searchText = "";

    // incremented to focus the "Find session" field
    focusSessionSearchRequest = 0;

    // new instrument items came while the feed was not at the end
    newItemsPending = false;

    constructor(public oid: string) {
        makeObservable(this, {
            sidePanelOpen: observable,
            sidePanelTab: observable,
            viewMode: observable,
            commandColumn: observable,
            searchText: observable,
            focusSessionSearchRequest: observable,
            newItemsPending: observable,
            setSidePanelOpen: action,
            setSidePanelTab: action,
            setViewMode: action,
            setCommandColumn: action,
            setSearchText: action,
            openSessions: action,
            setNewItemsPending: action
        });

        try {
            const json = window.localStorage.getItem(this.storageKey);
            if (json) {
                const state: Partial<IPersistedState> = JSON.parse(json);
                if (typeof state.sidePanelOpen == "boolean") {
                    this.sidePanelOpen = state.sidePanelOpen;
                }
                if (
                    state.sidePanelTab == "calendar" ||
                    state.sidePanelTab == "sessions" ||
                    state.sidePanelTab == "scrapbook"
                ) {
                    this.sidePanelTab = state.sidePanelTab;
                }
                if (state.viewMode == "feed" || state.viewMode == "table") {
                    this.viewMode = state.viewMode;
                }
                if (typeof state.commandColumn == "number") {
                    this.commandColumn = clampCommandColumn(
                        state.commandColumn
                    );
                }
            }
        } catch (err) {
            console.error(err);
        }
    }

    get storageKey() {
        return `instrument/${this.oid}/window/terminal/view`;
    }

    save() {
        const state: IPersistedState = {
            sidePanelOpen: this.sidePanelOpen,
            sidePanelTab: this.sidePanelTab,
            viewMode: this.viewMode,
            commandColumn: this.commandColumn
        };
        try {
            window.localStorage.setItem(this.storageKey, JSON.stringify(state));
        } catch (err) {
            console.error(err);
        }
    }

    setSidePanelOpen(open: boolean) {
        this.sidePanelOpen = open;
        this.save();
    }

    setSidePanelTab(tab: SidePanelTab) {
        this.sidePanelTab = tab;
        this.save();
    }

    setViewMode(mode: HistoryViewMode) {
        this.viewMode = mode;
        this.save();
    }

    // while the column border is dragged: saved only at the end
    setCommandColumn(value: number, save = true) {
        this.commandColumn = clampCommandColumn(value);
        if (save) {
            this.save();
        }
    }

    setSearchText(text: string) {
        this.searchText = text;
    }

    // the side panel on the Sessions tab, its search field focused
    openSessions() {
        this.sidePanelOpen = true;
        this.sidePanelTab = "sessions";
        this.focusSessionSearchRequest++;
        this.save();
    }

    setNewItemsPending(value: boolean) {
        this.newItemsPending = value;
    }
}

function clampCommandColumn(value: number) {
    if (!isFinite(value)) {
        return DEFAULT_COMMAND_COLUMN;
    }
    return Math.max(MIN_COMMAND_COLUMN, Math.min(MAX_COMMAND_COLUMN, value));
}
