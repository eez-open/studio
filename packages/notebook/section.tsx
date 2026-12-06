// The Notebooks of the Home in the design of the Terminal (as Scripts in the
// instrument window): the list of the notebooks on the left, the history of
// the selected notebook on the right.

import { dialog, getCurrentWindow } from "@electron/remote";
import React from "react";
import {
    observable,
    computed,
    action,
    runInAction,
    values,
    toJS,
    autorun,
    makeObservable
} from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { stringCompare } from "eez-studio-shared/string";
import { beginTransaction, commitTransaction } from "eez-studio-shared/store";
import { sendSimpleMessage } from "eez-studio-shared/util-renderer";

import { confirm } from "eez-studio-ui/dialog-electron";
import { showGenericDialog } from "eez-studio-ui/generic-dialog";

import { validators } from "eez-studio-shared/validation";

import {
    IAppStore,
    SelectHistoryItemsSpecification,
    History,
    DeletedItemsHistory,
    IInstrumentObject
} from "instrument/window/history/history";
import { Filters } from "instrument/window/history/filters";
import {
    HistoryTools,
    HistoryView
} from "instrument/window/history/history-view";
import { DeletedHistoryItemsView } from "instrument/window/history/deleted-history-items-view";
import {
    EmptyState,
    ListSearch,
    Page
} from "instrument/window/terminal/panels";
import { Button, IconButton } from "instrument/window/terminal/ui";

import {
    INotebook,
    notebooks,
    addNotebook,
    deleteNotebook,
    updateNotebook,
    deletedNotebooks,
    itemsStore
} from "notebook/store";

import { importNotebook } from "notebook/import";

import { showDeletedNotebooksDialog } from "notebook/deleted-notebooks-dialog";
import type { IUnit } from "eez-studio-shared/units";

////////////////////////////////////////////////////////////////////////////////

class NotebooksHomeSectionStore {
    private _selectedNotebook: INotebook | undefined;
    showDeletedHistoryItems = false;

    constructor() {
        makeObservable<NotebooksHomeSectionStore, "_selectedNotebook">(this, {
            _selectedNotebook: observable,
            showDeletedHistoryItems: observable,
            appStore: computed
        });

        autorun(() => {
            if (
                this.selectedNotebook &&
                !notebooks.get(this.selectedNotebook.id)
            ) {
                runInAction(() => {
                    this._selectedNotebook = undefined;
                });
            }

            if (
                this.appStore &&
                this.appStore.deletedItemsHistory.deletedCount === 0
            ) {
                runInAction(() => {
                    this.showDeletedHistoryItems = false;
                });
            }
        });
    }

    get selectedNotebook() {
        return this._selectedNotebook;
    }

    set selectedNotebook(value: INotebook | undefined) {
        runInAction(() => {
            this._selectedNotebook = value;
            this.showDeletedHistoryItems = false;
        });
    }

    get appStore() {
        if (this._selectedNotebook) {
            return new AppStore(this._selectedNotebook.id);
        }
        return null;
    }
}

const notebooksHomeSectionStore = new NotebooksHomeSectionStore();

////////////////////////////////////////////////////////////////////////////////

// the actions on the notebooks

function addEmptyNotebook() {
    showGenericDialog({
        dialogDefinition: {
            fields: [
                {
                    name: "name",
                    displayName: "Notebook name",
                    type: "string",
                    validators: [
                        validators.required,
                        validators.unique(
                            {},
                            values(notebooks),
                            "Notebook with the same name already exists"
                        )
                    ]
                }
            ]
        },
        values: {
            name: ""
        }
    })
        .then(result => {
            beginTransaction("Add notebook");
            const notebookId = addNotebook(result.values);
            commitTransaction();

            setTimeout(() => {
                notebooksHomeSectionStore.selectedNotebook =
                    notebooks.get(notebookId);

                setTimeout(() => {
                    let element = document.querySelector(
                        `.EezStudio_Notebook_${notebookId}`
                    );
                    if (element) {
                        element.scrollIntoView({ block: "nearest" });
                    }
                }, 10);
            }, 10);
        })
        .catch(() => {});
}

async function importNotebookFromFile() {
    const result = await dialog.showOpenDialog(getCurrentWindow(), {
        properties: ["openFile"],
        filters: [
            {
                name: "EEZ Notebook files",
                extensions: ["eez-notebook"]
            },
            { name: "All Files", extensions: ["*"] }
        ]
    });
    const filePaths = result.filePaths;
    if (filePaths && filePaths[0]) {
        importNotebook(filePaths[0], { showNotebook: true });
    }
}

function removeSelectedNotebook() {
    confirm("Are you sure?", undefined, () => {
        beginTransaction("Remove notebook");
        deleteNotebook(toJS(notebooksHomeSectionStore.selectedNotebook!));
        commitTransaction();
    });
}

function renameSelectedNotebook() {
    showGenericDialog({
        dialogDefinition: {
            fields: [
                {
                    name: "name",
                    displayName: "Name",
                    type: "string",
                    validators: [
                        validators.required,
                        validators.unique(
                            notebooksHomeSectionStore.selectedNotebook,
                            values(notebooks),
                            "Notebook with the same name already exists"
                        )
                    ]
                }
            ]
        },
        values: notebooksHomeSectionStore.selectedNotebook
    })
        .then(result => {
            beginTransaction("Rename notebook");
            updateNotebook(
                Object.assign(
                    {},
                    notebooksHomeSectionStore.selectedNotebook,
                    result.values
                )
            );
            commitTransaction();
        })
        .catch(() => {});
}

////////////////////////////////////////////////////////////////////////////////

class AppStore implements IAppStore {
    constructor(public notebookId: string) {
        makeObservable(this, {
            selectHistoryItemsSpecification: observable,
            selectedHistoryItems: observable,
            selectHistoryItem: action,
            selectHistoryItems: action
        });

        this.history = new History(this, {
            store: itemsStore,
            isSessionsSupported: false,
            oid: this.notebookId
        });
        this.deletedItemsHistory = new DeletedItemsHistory(this, {
            store: itemsStore,
            oid: this.notebookId
        });
    }

    selectHistoryItemsSpecification:
        | SelectHistoryItemsSpecification
        | undefined;
    selectedHistoryItems = new Map<string, boolean>();

    instrument: IInstrumentObject = {
        id: "0",
        connection: {
            abortLongOperation() {
                // @todo
            },
            isConnected: false,
            isPlotterEnabled: false
        },
        listsMinDwellProperty: 0,
        listsMaxDwellProperty: 0,
        firstChannel: undefined,
        getDigits: (unit: IUnit) => 3,
        listsMaxPointsProperty: 0,
        listsCurrentDigitsProperty: 0,
        listsDwellDigitsProperty: 0,
        listsVoltageDigitsProperty: 0,
        commandsProtocol: "SCPI"
    };
    instrumentLists = [];

    filters: Filters = new Filters();

    history: History;
    deletedItemsHistory: DeletedItemsHistory;

    isHistoryItemSelected(id: string): boolean {
        return this.selectedHistoryItems.has(id);
    }

    selectHistoryItem(id: string, selected: boolean): void {
        if (selected) {
            this.selectedHistoryItems.set(id, true);
        } else {
            this.selectedHistoryItems.delete(id);
        }
    }

    selectHistoryItems(
        specification: SelectHistoryItemsSpecification | undefined
    ) {
        this.selectHistoryItemsSpecification = specification;
        this.selectedHistoryItems.clear();
    }

    navigationStore = {
        navigateToHistory() {
            runInAction(
                () =>
                    (notebooksHomeSectionStore.showDeletedHistoryItems = false)
            );
        },
        navigateToDeletedHistoryItems() {
            runInAction(
                () => (notebooksHomeSectionStore.showDeletedHistoryItems = true)
            );
        },
        navigateToSessionsList() {},
        mainHistoryView: undefined,
        selectedListId: undefined,
        async changeSelectedListId() {}
    };

    searchViewSection: "calendar" | "sessions" = "calendar";
    setSearchViewSection(value: "calendar" | "sessions"): void {
        // @todo
    }

    findListIdByName(listName: string): string | undefined {
        // @todo
        return undefined;
    }
}

////////////////////////////////////////////////////////////////////////////////

// the notebooks: a search field, the list, the button to add one and the
// deleted notebooks
const NotebooksList = observer(
    class NotebooksList extends React.Component {
        filter = "";

        constructor(props: {}) {
            super(props);

            makeObservable(this, {
                filter: observable,
                sortedNotebooks: computed
            });
        }

        get sortedNotebooks() {
            return Array.from(notebooks.values()).sort((a, b) =>
                stringCompare(a.name, b.name)
            );
        }

        render() {
            const filter = this.filter.trim().toLowerCase();
            const filteredNotebooks = this.sortedNotebooks.filter(
                notebook =>
                    !filter || notebook.name.toLowerCase().indexOf(filter) != -1
            );
            const selectedNotebook = notebooksHomeSectionStore.selectedNotebook;

            return (
                <section
                    className="EezStudio_Term_Panel EezStudio_Term_ListPanel"
                    aria-label="Notebooks"
                >
                    <div className="EezStudio_Term_PanelHeader">
                        <span className="EezStudio_Term_ToolbarTitle">
                            Notebooks
                            <span className="EezStudio_Term_Badge">
                                {this.sortedNotebooks.length}
                            </span>
                        </span>
                        <IconButton
                            icon="download"
                            label="Import a notebook from a file"
                            className="EezStudio_Term_PushRight"
                            onClick={importNotebookFromFile}
                        />
                        <Button
                            primary
                            compact
                            icon="plus"
                            title="Add an empty notebook"
                            onClick={addEmptyNotebook}
                        >
                            New
                        </Button>
                    </div>
                    <div className="EezStudio_Term_PanelSearch">
                        <ListSearch
                            value={this.filter}
                            onChange={action(value => (this.filter = value))}
                            placeholder="Find notebook"
                        />
                    </div>
                    <div
                        className="EezStudio_Term_ItemList"
                        role="listbox"
                        aria-label="Notebooks"
                    >
                        {filteredNotebooks.map(notebook => {
                            const selected =
                                selectedNotebook != undefined &&
                                notebook.id == selectedNotebook.id;
                            return (
                                <button
                                    key={notebook.id}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    className={classNames(
                                        "EezStudio_Term_ItemRow",
                                        "EezStudio_Notebook_" + notebook.id,
                                        { selected }
                                    )}
                                    title={notebook.name}
                                    onClick={() =>
                                        (notebooksHomeSectionStore.selectedNotebook =
                                            notebook)
                                    }
                                >
                                    <span className="EezStudio_Term_ItemName">
                                        {notebook.name}
                                    </span>
                                </button>
                            );
                        })}
                        {filteredNotebooks.length == 0 && (
                            <div className="EezStudio_Term_Empty">
                                {this.sortedNotebooks.length == 0
                                    ? "No notebooks yet"
                                    : "No notebook found"}
                            </div>
                        )}
                    </div>
                    {deletedNotebooks.size > 0 && (
                        <div className="EezStudio_Notebooks_ListFooter">
                            <Button
                                compact
                                title="Restore the deleted notebooks or delete them permanently"
                                onClick={showDeletedNotebooksDialog}
                            >
                                Deleted notebooks
                                <span className="EezStudio_Term_Badge">
                                    {deletedNotebooks.size}
                                </span>
                            </Button>
                        </div>
                    )}
                </section>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// the name of the selected notebook and its tools, above the toolbar of its
// history: what can be added (a note, audio, video, a file, a chart), the
// deleted items and the notebook renamed or deleted
const NotebookHeader = observer(
    class NotebookHeader extends React.Component<{
        notebook: INotebook;
        appStore: AppStore;
    }> {
        render() {
            const { notebook, appStore } = this.props;
            const deletedCount = appStore.deletedItemsHistory.deletedCount;

            return (
                <div className="EezStudio_Term_PanelHeader EezStudio_Notebooks_Header">
                    <span
                        className="EezStudio_Term_ToolbarTitle EezStudio_Term_Ellipsis"
                        title={notebook.name}
                    >
                        {notebook.name}
                    </span>
                    <IconButton
                        icon="edit"
                        compact
                        label="Rename the notebook"
                        onClick={renameSelectedNotebook}
                    />
                    <span className="EezStudio_Term_PushRight" />
                    <div
                        className="EezStudio_Notebooks_Tools"
                        role="toolbar"
                        aria-label="Add to the notebook"
                    >
                        <HistoryTools
                            appStore={appStore}
                            showDeletedItems={false}
                        />
                    </div>
                    {deletedCount > 0 && (
                        <Button
                            title="Show the deleted items"
                            onClick={
                                appStore.navigationStore
                                    .navigateToDeletedHistoryItems
                            }
                        >
                            Deleted items
                            <span className="EezStudio_Term_Badge">
                                {deletedCount}
                            </span>
                        </Button>
                    )}
                    <IconButton
                        icon="trash"
                        tone="danger"
                        label="Delete the notebook"
                        onClick={removeSelectedNotebook}
                    />
                </div>
            );
        }
    }
);

// the history of the selected notebook (its deleted items when asked), or
// the hint to select one
const NotebookDetails = observer(
    class NotebookDetails extends React.Component {
        render() {
            const notebook = notebooksHomeSectionStore.selectedNotebook;
            const appStore = notebooksHomeSectionStore.appStore;

            if (!notebook || !appStore) {
                return (
                    <section
                        className="EezStudio_Term_Panel EezStudio_Term_DetailPanel"
                        aria-label="Notebook"
                    >
                        <div className="EezStudio_Term_PanelHeader">
                            <span className="EezStudio_Term_ToolbarTitle">
                                Notebook
                            </span>
                        </div>
                        <EmptyState title="Select a notebook or add a new one">
                            <Button
                                primary
                                icon="plus"
                                onClick={addEmptyNotebook}
                            >
                                New notebook
                            </Button>
                        </EmptyState>
                    </section>
                );
            }

            if (notebooksHomeSectionStore.showDeletedHistoryItems) {
                return (
                    <DeletedHistoryItemsView
                        appStore={appStore}
                        persistId={"notebook/deleted-items"}
                        embedded
                    />
                );
            }

            return (
                <HistoryView
                    appStore={appStore}
                    persistId={"notebook/items"}
                    showSideBar={true}
                    design="terminal"
                    header={
                        <NotebookHeader notebook={notebook} appStore={appStore} />
                    }
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const NotebooksHomeSection = observer(
    class NotebooksHomeSection extends React.Component {
        render() {
            return (
                <Page>
                    <div className="EezStudio_Term_MasterDetail">
                        <NotebooksList />
                        <NotebookDetails />
                    </div>
                </Page>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export function showNotebook(notebookId: string) {
    sendSimpleMessage("home/show-section", {
        sectionId: "notebooks",
        itemId: notebookId
    });
}

////////////////////////////////////////////////////////////////////////////////

export function renderContent() {
    return <NotebooksHomeSection />;
}

export function selectItem(itemId: string) {
    runInAction(() => {
        notebooksHomeSectionStore.selectedNotebook = notebooks.get(itemId);
    });
}
