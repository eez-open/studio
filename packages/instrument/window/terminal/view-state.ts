// The state of the Terminal view of one instrument: side panel open and its
// tab, the search text. Kept per instrument in the local storage (not the
// search text).

import { action, makeObservable, observable } from "mobx";

export type SidePanelTab = "calendar" | "sessions" | "scrapbook";

interface IPersistedState {
    sidePanelOpen: boolean;
    sidePanelTab: SidePanelTab;
}

export class TerminalViewState {
    sidePanelOpen = true;
    sidePanelTab: SidePanelTab = "sessions";

    searchText = "";

    // incremented to focus the "Find session" field
    focusSessionSearchRequest = 0;

    // new instrument items came while the feed was not at the end
    newItemsPending = false;

    constructor(public oid: string) {
        makeObservable(this, {
            sidePanelOpen: observable,
            sidePanelTab: observable,
            searchText: observable,
            focusSessionSearchRequest: observable,
            newItemsPending: observable,
            setSidePanelOpen: action,
            setSidePanelTab: action,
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
            sidePanelTab: this.sidePanelTab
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
