// The deleted history items (the trash), in the design of the Terminal: a
// panel with the toolbar (back, search, restore, delete permanently, empty
// trash) and the feed, the side panel with the calendar and the search
// results.

import React from "react";
import { observable } from "mobx";
import { observer } from "mobx-react";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryListComponent } from "instrument/window/history/list-component";

import { TerminalViewState } from "instrument/window/terminal/view-state";
import { HistorySearchField } from "instrument/window/terminal/history-toolbar";
import { SidePanel } from "instrument/window/terminal/side-panel";
import { Button, IconButton } from "instrument/window/terminal/ui";

////////////////////////////////////////////////////////////////////////////////

const DeletedItemsToolbar = observer(
    class DeletedItemsToolbar extends React.Component<{
        appStore: IAppStore;
        viewState: TerminalViewState;
    }> {
        render() {
            const { appStore, viewState } = this.props;
            const history = appStore.deletedItemsHistory;
            const selected = history.selection.items.length;
            const count = history.deletedCount;

            return (
                <div
                    className="EezStudio_Term_HistoryToolbar"
                    role="toolbar"
                    aria-label="Deleted items"
                >
                    <Button
                        icon="arrowLeft"
                        title="Back to the history"
                        onClick={appStore.navigationStore.navigateToHistory}
                    >
                        Back
                    </Button>

                    <span className="EezStudio_Term_ToolbarTitle">
                        Deleted items
                        <span className="EezStudio_Term_Badge">{count}</span>
                    </span>

                    <HistorySearchField
                        history={history}
                        viewState={viewState}
                    />

                    {selected > 0 ? (
                        <>
                            <span className="EezStudio_Term_Caption">
                                {selected} selected
                            </span>
                            <Button
                                icon="restore"
                                title="Restore the selected items to the history"
                                onClick={history.restoreSelectedHistoryItems}
                            >
                                Restore
                            </Button>
                            <Button
                                danger
                                icon="trash"
                                title="Delete the selected items permanently"
                                onClick={history.deleteSelectedHistoryItems}
                            >
                                Delete permanently
                            </Button>
                        </>
                    ) : (
                        <Button
                            danger
                            icon="trash"
                            title="Delete all the deleted items permanently"
                            disabled={count == 0}
                            onClick={history.emptyTrash}
                        >
                            Empty trash
                        </Button>
                    )}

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
                            viewState.setSidePanelOpen(!viewState.sidePanelOpen)
                        }
                    />
                </div>
            );
        }
    }
);

export const DeletedHistoryItemsView = observer(
    class DeletedHistoryItemsView extends React.Component<{
        appStore: IAppStore;
        persistId: string;
    }> {
        jumpToPresentCondition = observable.box(false);

        _viewState: TerminalViewState | undefined;

        // the side panel open or closed, kept apart from the Terminal's
        get viewState() {
            const oid = this.props.appStore.history.oid + "/deleted";
            if (!this._viewState || this._viewState.oid != oid) {
                this._viewState = new TerminalViewState(oid);
            }
            return this._viewState;
        }

        render() {
            const appStore = this.props.appStore;
            const history = appStore.deletedItemsHistory;
            const viewState = this.viewState;

            const showSidePanel =
                viewState.sidePanelOpen || history.search.searchActive;

            return (
                <div className="EezStudio_Terminal EezStudio_TermTokens">
                    <div className="EezStudio_Terminal_Content">
                        <div className="EezStudio_Terminal_Main">
                            <section
                                className="EezStudio_Terminal_HistoryPanel"
                                aria-label="Deleted items"
                            >
                                <DeletedItemsToolbar
                                    appStore={appStore}
                                    viewState={viewState}
                                />
                                <div className="EezStudio_Terminal_FeedWrap">
                                    <div
                                        className="EezStudio_HistoryBody EezStudio_Terminal_Feed"
                                        onClick={event => {
                                            if (
                                                $(event.target).closest(
                                                    ".EezStudio_HistoryItemEnclosure"
                                                ).length === 0
                                            ) {
                                                // deselect all items
                                                history.selection.selectItems(
                                                    []
                                                );
                                            }
                                        }}
                                        tabIndex={0}
                                    >
                                        <HistoryListComponent
                                            appStore={appStore}
                                            history={history}
                                            jumpToPresentCondition={
                                                this.jumpToPresentCondition
                                            }
                                        />
                                    </div>
                                    {history.deletedCount == 0 &&
                                        history.items.length == 0 && (
                                            <div className="EezStudio_Term_FeedEmpty">
                                                The trash is empty
                                            </div>
                                        )}
                                </div>
                            </section>
                            {showSidePanel && (
                                <SidePanel
                                    appStore={appStore}
                                    viewState={viewState}
                                    history={history}
                                    tabs={["calendar"]}
                                />
                            )}
                        </div>
                    </div>
                </div>
            );
        }
    }
);
