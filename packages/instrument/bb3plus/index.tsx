// EEZ BB3+ in the instrument window: the views of the data BB3+ sends over
// its push port (eez-bb3plus-cm5-firmware/src/bb3/push/push_protocol.h): the
// display with the front panel input (Display), the samples of the sampled
// module fields (Scope), the files of the storage (Files), the module fields
// and the debug log. The display can also be docked on the right of the
// window, beside the other sections.
//
// React and mobx only where the views meet the rest of Studio (the
// navigation items, the dock, the instrument connection), the views are
// plain DOM.

import React from "react";
import { untracked, observable, runInAction, makeObservable } from "mobx";

import type { InstrumentAppStore } from "instrument/window/app-store";
import type {
    INavigationItem,
    IDockablePanel
} from "instrument/window/navigation";

import { BB3PlusInstrument } from "instrument/bb3plus/BB3PlusInstrument";
import {
    ICONS,
    type BB3PlusViewHost
} from "instrument/bb3plus/components/dom";
import { ScopeView } from "instrument/window/waveform/ui/ScopeView";
import { FieldsView } from "instrument/bb3plus/components/FieldsView";
import { DebugLogView } from "instrument/bb3plus/components/DebugLogView";
import { DisplayView } from "instrument/bb3plus/components/DisplayView";
import { FilesView } from "instrument/bb3plus/components/FilesView";
import { DockedDisplayView } from "instrument/bb3plus/components/DockedDisplayView";

const bb3PlusInstruments = new Map<string, BB3PlusInstrument>();

export function getBB3PlusInstrument(
    appStore: InstrumentAppStore,
    create: boolean
) {
    if (!appStore.instrument) {
        return undefined;
    }
    let bb3PlusInstrument = bb3PlusInstruments.get(appStore.instrument.id);
    if (!bb3PlusInstrument && create) {
        const instrument = appStore.instrument;
        // created in a reaction or a render, it isn't part of them
        bb3PlusInstrument = untracked(() => new BB3PlusInstrument(instrument));
        bb3PlusInstruments.set(instrument.id, bb3PlusInstrument);
    }
    return bb3PlusInstrument;
}

export function terminateBB3PlusInstrument(instrumentId: string) {
    const bb3PlusInstrument = bb3PlusInstruments.get(instrumentId);
    if (bb3PlusInstrument) {
        bb3PlusInstrument.terminate();
        bb3PlusInstruments.delete(instrumentId);
    }
}

type ViewInstance = {
    element: HTMLElement;
    mounted(): void;
    destroy(): void;
};

type ViewClass = new (
    bb3PlusInstrument: BB3PlusInstrument,
    host: BB3PlusViewHost
) => ViewInstance;

// the plain DOM view in the React tree of Studio: made when mounted,
// destroyed when unmounted
class ViewHost extends React.Component<{
    appStore: InstrumentAppStore;
    View: ViewClass;
    host: BB3PlusViewHost;
    className?: string;
}> {
    ref = React.createRef<HTMLDivElement>();
    view: ViewInstance | undefined;

    componentDidMount() {
        const bb3PlusInstrument = getBB3PlusInstrument(
            this.props.appStore,
            true
        );
        if (bb3PlusInstrument && this.ref.current) {
            this.view = new this.props.View(bb3PlusInstrument, this.props.host);
            this.ref.current.appendChild(this.view.element);
            this.view.mounted();
        }
    }

    componentWillUnmount() {
        this.view?.destroy();
        this.view = undefined;
    }

    shouldComponentUpdate() {
        return false;
    }

    render() {
        return (
            <div
                ref={this.ref}
                className={
                    "EezStudio_BB3Plus_Host" +
                    (this.props.className ? " " + this.props.className : "")
                }
            />
        );
    }
}

// an icon of ICONS for the navigation: the svg element itself, Icon of
// Studio sets its size and class
function createNavIcon(path: string) {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={path} />
        </svg>
    );
}

// The display docked on the right of the window, beside every section but
// the Display, which shows it as big as it can; the header of the window
// docks and undocks it. Docked or not is a setting of BB3PlusInstrument,
// observable here for the window.
class DisplayDock implements IDockablePanel, BB3PlusViewHost {
    id = "bb3plus-docked-display";
    name = "display";
    icon = createNavIcon(ICONS.dockRight);
    docked: boolean;
    hiddenWith: INavigationItem | undefined;

    constructor(private appStore: InstrumentAppStore) {
        this.docked =
            getBB3PlusInstrument(appStore, true)?.settings.displayDocked ??
            false;
        makeObservable(this, { docked: observable });
    }

    // docked from the Display section: the section visited before it is
    // shown, the Terminal if there is none
    setDocked(docked: boolean) {
        getBB3PlusInstrument(this.appStore, true)?.setDisplayDock({
            displayDocked: docked
        });
        runInAction(() => {
            this.docked = docked;
        });
        const navigationStore = this.appStore.navigationStore;
        if (
            docked &&
            navigationStore.mainNavigationSelectedItem == this.hiddenWith
        ) {
            const previous = navigationStore.previousMainNavigationSelectedItem;
            navigationStore.changeMainNavigationSelectedItem(
                previous && previous != this.hiddenWith
                    ? previous
                    : navigationStore.terminalNavigationItem
            );
        }
    }

    // the x of the docked display
    dockDisplay(docked: boolean) {
        this.setDocked(docked);
    }

    renderContent() {
        return (
            <ViewHost
                appStore={this.appStore}
                View={DockedDisplayView}
                host={this}
                className="docked"
            />
        );
    }
}

function createNavigationItem(
    appStore: InstrumentAppStore,
    host: BB3PlusViewHost,
    id: string,
    icon: string,
    title: string,
    View: ViewClass
): INavigationItem {
    return {
        id,
        icon: createNavIcon(icon),
        title,
        // the key: another item is another view
        renderContent: () => (
            <ViewHost key={id} appStore={appStore} View={View} host={host} />
        ),
        renderToolbarButtons: () => <div />
    };
}

// the navigation items above and below the Terminal item, Display selected
// when the window opens, the docked display
export function createNavigationItems(appStore: InstrumentAppStore): {
    aboveTerminal: INavigationItem[];
    belowTerminal: INavigationItem[];
    defaultItem: INavigationItem;
    dockablePanel: IDockablePanel;
} {
    const dock = new DisplayDock(appStore);
    const displayItem = createNavigationItem(
        appStore,
        dock,
        "bb3plus-display",
        ICONS.display,
        "Display",
        DisplayView
    );
    dock.hiddenWith = displayItem;
    const aboveTerminal = [
        displayItem,
        createNavigationItem(
            appStore,
            dock,
            "bb3plus-scope",
            ICONS.scope,
            "Scope",
            ScopeView
        ),
        createNavigationItem(
            appStore,
            dock,
            "bb3plus-files",
            ICONS.folder,
            "Files",
            FilesView
        )
    ];
    const belowTerminal = [
        createNavigationItem(
            appStore,
            dock,
            "bb3plus-fields",
            ICONS.fields,
            "Module Fields",
            FieldsView
        ),
        createNavigationItem(
            appStore,
            dock,
            "bb3plus-debug-log",
            ICONS.debugLog,
            "Debug Log",
            DebugLogView
        )
    ];
    return {
        aboveTerminal,
        belowTerminal,
        defaultItem: displayItem,
        dockablePanel: dock
    };
}
