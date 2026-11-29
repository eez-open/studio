// The toolbar of the history panel: active session, search, quick filter,
// Filters popover, feed or grouped view and the side panel toggle.

import React from "react";
import { observer } from "mobx-react";

import type { IAppStore, History } from "instrument/window/history/history";
import {
    FILTER_PRESETS,
    FiltersPopoverContent,
    FilterPreset,
    getVisibleFilterKeys
} from "instrument/window/history/filters";
import {
    historySessions,
    SESSION_FREE_ID
} from "instrument/window/history/session/store";

import {
    Button,
    IconButton,
    Popover,
    SegmentedControl,
    SvgIcon
} from "instrument/window/terminal/ui";
import type {
    HistoryViewMode,
    TerminalViewState
} from "instrument/window/terminal/view-state";

// the search of the history: the results are in the side panel
export const HistorySearchField = observer(
    class HistorySearchField extends React.Component<{
        history: History;
        viewState: TerminalViewState;
    }> {
        setSearchText(text: string) {
            this.props.viewState.setSearchText(text);
            this.props.history.search.search(text);
            if (text) {
                this.props.viewState.setSidePanelOpen(true);
            }
        }

        render() {
            const { viewState } = this.props;
            return (
                <div className="EezStudio_Term_Search">
                    <SvgIcon icon="search" size={15} />
                    <input
                        type="text"
                        aria-label="Search history"
                        placeholder="Search commands, responses, notes"
                        value={viewState.searchText}
                        onChange={event =>
                            this.setSearchText(event.target.value)
                        }
                        onKeyDown={event => {
                            if (event.key == "Escape" && viewState.searchText) {
                                event.preventDefault();
                                event.stopPropagation();
                                this.setSearchText("");
                            }
                        }}
                    />
                    {viewState.searchText && (
                        <IconButton
                            icon="close"
                            compact
                            label="Clear search"
                            onClick={() => this.setSearchText("")}
                        />
                    )}
                </div>
            );
        }
    }
);

export const HistoryToolbar = observer(
    class HistoryToolbar extends React.Component<
        {
            appStore: IAppStore;
            viewState: TerminalViewState;
            // false: no session button, search and side panel toggle (they
            // open the side panel)
            withSidePanel: boolean;
        },
        { filtersOpen: boolean }
    > {
        state = { filtersOpen: false };

        filtersButtonRef = React.createRef<HTMLButtonElement>();

        render() {
            const { appStore, viewState } = this.props;

            const filters = appStore.filters;
            const visibleKeys = getVisibleFilterKeys(appStore);
            const preset = filters.getMatchingPreset(visibleKeys);
            const hiddenCount = filters.getHiddenCount(visibleKeys);

            const withSidePanel = this.props.withSidePanel;

            const session =
                withSidePanel && appStore.history.isSessionsSupported
                    ? historySessions.activeSession
                    : undefined;

            return (
                <div
                    className="EezStudio_Term_HistoryToolbar"
                    role="toolbar"
                    aria-label="History"
                >
                    {session && (
                        <button
                            type="button"
                            className="EezStudio_Term_SessionButton"
                            aria-label={`Active session: ${session.name}. Change session`}
                            title={session.name}
                            onClick={() => viewState.openSessions()}
                        >
                            <span className="EezStudio_Term_SessionButtonLabel">
                                Session
                            </span>
                            <span className="EezStudio_Term_SessionDot" />
                            <span
                                className={
                                    "EezStudio_Term_SessionButtonName" +
                                    (session.id == SESSION_FREE_ID
                                        ? " free"
                                        : "")
                                }
                            >
                                {session.name}
                            </span>
                            <SvgIcon icon="chevronDown" size={14} />
                        </button>
                    )}

                    {withSidePanel && (
                        <HistorySearchField
                            history={appStore.history}
                            viewState={viewState}
                        />
                    )}

                    <SegmentedControl
                        items={FILTER_PRESETS.map(preset => ({
                            key: preset.key,
                            label: preset.label
                        }))}
                        value={preset}
                        onChange={key =>
                            filters.applyPreset(
                                key as FilterPreset,
                                visibleKeys
                            )
                        }
                        mode="pressed"
                        ariaLabel="Quick filter"
                    />

                    <Button
                        buttonRef={this.filtersButtonRef}
                        trailingIcon="chevronDown"
                        aria-haspopup="dialog"
                        aria-expanded={this.state.filtersOpen}
                        onClick={() =>
                            this.setState({
                                filtersOpen: !this.state.filtersOpen
                            })
                        }
                    >
                        Filters
                        {hiddenCount > 0 && (
                            <span className="EezStudio_Term_Badge">
                                {hiddenCount} hidden
                            </span>
                        )}
                    </Button>
                    {this.state.filtersOpen &&
                        this.filtersButtonRef.current && (
                            <Popover
                                anchor={this.filtersButtonRef.current}
                                onClose={() =>
                                    this.setState({ filtersOpen: false })
                                }
                                width={340}
                                ariaLabel="Filters"
                            >
                                <FiltersPopoverContent appStore={appStore} />
                            </Popover>
                        )}

                    <SegmentedControl
                        className="EezStudio_Term_ViewSwitch"
                        items={[
                            {
                                key: "feed",
                                label: "Feed view",
                                icon: "list"
                            },
                            {
                                key: "grouped",
                                label: "Grouped view: consecutive commands in boxes",
                                icon: "grouped"
                            }
                        ]}
                        value={viewState.viewMode}
                        onChange={key =>
                            viewState.setViewMode(key as HistoryViewMode)
                        }
                        mode="pressed"
                        ariaLabel="View"
                        iconOnly
                    />

                    {withSidePanel && (
                        <IconButton
                            className="EezStudio_Term_SidePanelToggle"
                            icon="sidePanel"
                            label={
                                viewState.sidePanelOpen
                                    ? "Hide side panel"
                                    : "Show side panel"
                            }
                            pressed={viewState.sidePanelOpen}
                            onClick={() =>
                                viewState.setSidePanelOpen(
                                    !viewState.sidePanelOpen
                                )
                            }
                        />
                    )}
                </div>
            );
        }
    }
);
