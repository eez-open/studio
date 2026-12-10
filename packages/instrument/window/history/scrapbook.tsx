import React from "react";
import { observable, action, reaction, makeObservable } from "mobx";
import { observer } from "mobx-react";

import {
    VerticalHeaderWithBody,
    ToolbarHeader,
    Body
} from "eez-studio-ui/header-with-body";

import type { IStore } from "eez-studio-shared/store";
import {
    activityLogStore,
    IActivityLogEntry,
    loadData
} from "instrument/window/history/activity-log";

import type { IHistoryItem } from "instrument/window/history/item";
import {
    HistoryItems,
    CLIPBOARD_DATA_TYPE,
    CLIPBOARD_STORE_TYPE
} from "instrument/window/history/list-component";
import { createHistoryItem } from "instrument/window/history/item-factory";
import type { IAppStore, History } from "instrument/window/history/history";

export function isHomeHistoryAppStore(appStore: IAppStore) {
    return appStore.instrument.id === "0";
}

export function getHistoryStoreByName(storeName?: string): IStore {
    if (storeName === "notebook/items") {
        const { itemsStore } =
            require("notebook/store") as typeof import("notebook/store");
        return itemsStore;
    }
    return activityLogStore;
}

export function getScrapbookItemKey(item: IHistoryItem): string {
    return item.store.storeName === activityLogStore.storeName
        ? item.id
        : `${item.store.storeName}:${item.id}`;
}

class Selection {
    items: IHistoryItem[] = [];

    constructor() {
        makeObservable(this, {
            items: observable,
            selectItems: action
        });
    }

    selectItems(historyItems: IHistoryItem[]) {
        this.items.forEach(historyItem => (historyItem.selected = false));
        this.items = historyItems;
        this.items.forEach(historyItem => (historyItem.selected = true));
    }
}

class ScrapbookStore {
    _items: IHistoryItem[] = [];
    thumbnailSize = 240;
    // the cards in the Scrapbook tab of the Terminal side panel: 1, 2 or 3
    columns = 2;
    showAll = true;
    selection = new Selection();

    constructor() {
        makeObservable<ScrapbookStore, "deleteItem">(this, {
            _items: observable,
            thumbnailSize: observable,
            columns: observable,
            showAll: observable,
            deleteItem: action,
            insertBeforeItem: action,
            onUpdateActivityLogEntry: action,
            onActivityLogEntryRemoved: action
        });

        const itemIdsStr = localStorage.getItem(`instrument/scrapbook/items`);
        if (itemIdsStr) {
            const itemIds: string[] = JSON.parse(itemIdsStr);
            if (itemIds) {
                this._items = itemIds
                    .map(rawKey => this.loadScrapbookItem(rawKey))
                    .filter(item => !!item) as IHistoryItem[];

                const migratedKeys = this._items.map(item =>
                    getScrapbookItemKey(item)
                );
                if (
                    migratedKeys.length !== itemIds.length ||
                    migratedKeys.some((k, idx) => k !== itemIds[idx])
                ) {
                    localStorage.setItem(
                        `instrument/scrapbook/items`,
                        JSON.stringify(migratedKeys)
                    );
                }
            }
        }

        reaction(
            () => this._items.map(item => getScrapbookItemKey(item)),
            items =>
                localStorage.setItem(
                    `instrument/scrapbook/items`,
                    JSON.stringify(items)
                )
        );

        //

        const thumbnailSizeStr = localStorage.getItem(
            `instrument/scrapbook/thumbnail-size`
        );
        if (thumbnailSizeStr) {
            this.thumbnailSize = JSON.parse(thumbnailSizeStr);
        }

        reaction(
            () => this.thumbnailSize,
            thumbnailSize =>
                localStorage.setItem(
                    `instrument/scrapbook/thumbnail-size`,
                    JSON.stringify(thumbnailSize)
                )
        );

        //

        const columnsStr = localStorage.getItem(`instrument/scrapbook/columns`);
        if (columnsStr) {
            const columns = JSON.parse(columnsStr);
            if (columns == 1 || columns == 2 || columns == 3) {
                this.columns = columns;
            }
        }

        reaction(
            () => this.columns,
            columns =>
                localStorage.setItem(
                    `instrument/scrapbook/columns`,
                    JSON.stringify(columns)
                )
        );

        //

        const showAllStr = localStorage.getItem(
            `instrument/scrapbook/show-all`
        );
        if (showAllStr) {
            this.showAll = JSON.parse(showAllStr);
        }

        reaction(
            () => this.showAll,
            showAll =>
                localStorage.setItem(
                    `instrument/scrapbook/show-all`,
                    JSON.stringify(showAll)
                )
        );
    }

    private loadScrapbookItem(rawKey: string): IHistoryItem | undefined {
        const sep = rawKey.lastIndexOf(":");
        if (sep !== -1) {
            const storeName = rawKey.slice(0, sep);
            const itemId = rawKey.slice(sep + 1);
            const store = getHistoryStoreByName(storeName);
            const entry = store.findById(itemId);
            return entry ? createHistoryItem(store, entry) : undefined;
        }

        const itemId = rawKey;
        const activityLogEntry = activityLogStore.findById(itemId);
        const notebookStore = getHistoryStoreByName("notebook/items");

        // Recover legacy bare scrapbook IDs that came from Notebooks before
        // scrapbook tracked the source store and collided with old activityLog
        // rows lacking binary data.
        if (
            activityLogEntry &&
            (activityLogEntry.type === "instrument/received" ||
                activityLogEntry.type === "instrument/sent") &&
            !loadData(activityLogStore, itemId)
        ) {
            const notebookEntry = notebookStore.findById(itemId);
            if (
                notebookEntry &&
                (notebookEntry.message === activityLogEntry.message ||
                    (notebookEntry.oid === activityLogEntry.oid &&
                        typeof activityLogEntry.message === "string" &&
                        activityLogEntry.message.startsWith("{")))
            ) {
                return createHistoryItem(notebookStore, notebookEntry);
            }
        }

        if (activityLogEntry) {
            return createHistoryItem(activityLogStore, activityLogEntry);
        }

        const notebookEntry = notebookStore.findById(itemId);
        if (notebookEntry) {
            return createHistoryItem(notebookStore, notebookEntry);
        }

        return undefined;
    }

    items(appStore: IAppStore) {
        return this.showAll || isHomeHistoryAppStore(appStore)
            ? this._items
            : this._items.filter(
                  item =>
                      item.store.storeName === activityLogStore.storeName &&
                      item.oid == appStore.instrument.id
              );
    }

    private findIndexOfItem(
        itemId: string,
        storeName: string = activityLogStore.storeName
    ) {
        return this._items.findIndex(
            item => item.id == itemId && item.store.storeName == storeName
        );
    }

    private deleteItem(
        itemId: string,
        storeName: string = activityLogStore.storeName
    ) {
        const i = this.findIndexOfItem(itemId, storeName);
        if (i != -1) {
            this._items.splice(i, 1);
        }
    }

    insertBeforeItem(
        item: IHistoryItem | undefined,
        activityLogEntry: IActivityLogEntry,
        store: IStore = activityLogStore
    ): void {
        let insertAt = item ? this._items.indexOf(item) : this._items.length;

        const existingIndex = this.findIndexOfItem(
            activityLogEntry.id,
            store.storeName
        );
        if (existingIndex != -1) {
            const existing = this._items[existingIndex];
            if (existingIndex < insertAt) {
                insertAt--;
            }
            this._items.splice(existingIndex, 1);
            this._items.splice(insertAt, 0, existing);
        } else {
            this._items.splice(
                insertAt,
                0,
                createHistoryItem(store, activityLogEntry)
            );
        }
    }

    onUpdateActivityLogEntry(
        activityLogEntry: IActivityLogEntry,
        storeName: string = activityLogStore.storeName
    ) {
        const i = this.findIndexOfItem(activityLogEntry.id, storeName);
        if (i == -1) {
            return;
        }
        if (activityLogEntry.message !== undefined) {
            this._items[i].message = activityLogEntry.message;
        }
        if (activityLogEntry.data !== undefined) {
            this._items[i].setData(activityLogEntry.data);
        }
        if (activityLogEntry.thumbnail !== undefined) {
            this._items[i].setThumbnail(activityLogEntry.thumbnail);
        }
    }

    onActivityLogEntryRemoved(
        activityLogEntry: IActivityLogEntry,
        storeName: string = activityLogStore.storeName
    ) {
        this.deleteItem(activityLogEntry.id, storeName);
    }

    deleteSelectedHistoryItems = action(() => {
        this._items = this._items.filter(
            item => this.selection.items.indexOf(item) == -1
        );
    });

    selectAllItems = action((appStore: IAppStore) => {
        this.selection.selectItems(this.items(appStore).slice());
    });
}

let _theScrapbook: ScrapbookStore;

export function getScrapbookStore() {
    if (!_theScrapbook) {
        _theScrapbook = new ScrapbookStore();
    }
    return _theScrapbook;
}

export const Scrapbook = observer(
    class Scrapbook extends React.Component<{
        appStore: IAppStore;
        history: History;
    }> {
        div: HTMLDivElement;
        insertAt: number | undefined;
        dropMarkLeft: number | undefined;
        dropMarkTop: number;
        dropMarkHeight: number;

        onDragOver = action((event: React.DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();

            event.dataTransfer.dropEffect = "copy";

            const rectContainer = this.div.getBoundingClientRect();

            const itemElements = $(this.div).find(
                ">div.EezStudio_HistoryItemEnclosure"
            );
            let i = 0;
            let x = rectContainer.left + 10;
            let y = rectContainer.top + 10;
            let height = 100;
            for (i = 0; i < itemElements.length; i++) {
                const rect = itemElements[i].getBoundingClientRect();
                if (
                    event.nativeEvent.clientX >= rect.left &&
                    event.nativeEvent.clientX <= rect.right &&
                    event.nativeEvent.clientY >= rect.top &&
                    event.nativeEvent.clientY <= rect.bottom
                ) {
                    x = rect.left;
                    y = rect.top;
                    height = rect.height;
                    break;
                }

                if (i == itemElements.length - 1) {
                    x = rect.right;
                    y = rect.top;
                    height = rect.height;
                }
            }

            this.dropMarkLeft = x - rectContainer.left + this.div.scrollLeft;
            this.dropMarkTop = y - rectContainer.top + this.div.scrollTop;
            this.dropMarkHeight = height;

            this.insertAt = i;
        });

        onDragLeave = action((event: React.DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            this.dropMarkLeft = undefined;
        });

        onDrop = action((event: React.DragEvent<HTMLDivElement>) => {
            event.stopPropagation();
            event.preventDefault();

            if (this.insertAt != undefined) {
                const itemId = event.dataTransfer.getData(CLIPBOARD_DATA_TYPE);
                const storeName =
                    event.dataTransfer.getData(CLIPBOARD_STORE_TYPE);
                const store = getHistoryStoreByName(storeName);
                const activityLogEntry = store.findById(itemId);
                if (activityLogEntry) {
                    const items = getScrapbookStore().items(
                        this.props.appStore
                    );
                    getScrapbookStore().insertBeforeItem(
                        this.insertAt < items.length
                            ? items[this.insertAt]
                            : undefined,
                        activityLogEntry,
                        store
                    );
                }
            }

            this.insertAt = undefined;
            this.dropMarkLeft = undefined;
        });

        getAllItemsBetween = (fromItem: IHistoryItem, toItem: IHistoryItem) => {
            const items = getScrapbookStore().items(this.props.appStore);
            const i = items.indexOf(fromItem);
            const j = items.indexOf(toItem);
            return items.slice(i, j + 1);
        };

        showInHistory = () => {
            this.props.appStore.history.showItem(
                getScrapbookStore().selection.items[0]
            );
        };

        setDiv = (ref: any) => {
            this.div = ref;
        };

        constructor(props: { appStore: IAppStore; history: History }) {
            super(props);

            makeObservable(this, {
                dropMarkLeft: observable,
                dropMarkTop: observable,
                dropMarkHeight: observable
            });
        }

        render() {
            if (location.href.indexOf("home/index.html") == -1) {
                return null;
            }

            const theScrapbook = getScrapbookStore();

            return (
                <VerticalHeaderWithBody
                    style={{
                        position: "absolute",
                        width: "100%",
                        height: "100%"
                    }}
                >
                    <ToolbarHeader className="EezStudio_ScrapbookHeader">
                        <div className="EezStudio_ScrapbookHeaderContainer">
                            {/* do not show this checkbox in Home/History tab */}
                            {isHomeHistoryAppStore(this.props.appStore) ? (
                                <div />
                            ) : (
                                <div className="form-check">
                                    <label className="form-check-label">
                                        <input
                                            type="checkbox"
                                            className="form-check-input"
                                            checked={theScrapbook.showAll}
                                            onChange={action(
                                                event =>
                                                    (theScrapbook.showAll =
                                                        event.target.checked)
                                            )}
                                        />
                                        Show all instruments
                                    </label>
                                </div>
                            )}
                            <div>
                                <span>Thumbnail size</span>
                                <input
                                    type="range"
                                    value={theScrapbook.thumbnailSize}
                                    onChange={action(
                                        event =>
                                            (theScrapbook.thumbnailSize =
                                                parseInt(
                                                    event.currentTarget.value
                                                ))
                                    )}
                                    min={48}
                                    max={480}
                                    className="form-range"
                                />
                            </div>
                        </div>
                    </ToolbarHeader>
                    <Body tabIndex={0}>
                        <div
                            className="EezStudio_ScrapbookContainer"
                            ref={this.setDiv}
                            onDragOver={this.onDragOver}
                            onDragLeave={this.onDragLeave}
                            onDrop={this.onDrop}
                            tabIndex={0}
                            style={{
                                gridTemplateColumns: `repeat(auto-fit, ${
                                    26 + theScrapbook.thumbnailSize
                                }px)`
                            }}
                            onClick={event => {
                                if (
                                    $(event.target).closest(
                                        ".EezStudio_HistoryItemEnclosure"
                                    ).length === 0
                                ) {
                                    theScrapbook.selection.selectItems([]);
                                }
                            }}
                        >
                            <HistoryItems
                                appStore={this.props.appStore}
                                historyItems={theScrapbook.items(
                                    this.props.appStore
                                )}
                                selection={theScrapbook.selection}
                                selectHistoryItemsSpecification={undefined}
                                getAllItemsBetween={this.getAllItemsBetween}
                                isDeletedItemsHistory={false}
                                deleteSelectedHistoryItems={
                                    theScrapbook.deleteSelectedHistoryItems
                                }
                                viewType="thumbs"
                                thumbnailSize={theScrapbook.thumbnailSize}
                                showInHistory={this.showInHistory}
                            />
                            {this.dropMarkLeft != undefined && (
                                <div
                                    className="EezStudio_DropMark"
                                    style={{
                                        left: this.dropMarkLeft,
                                        top: this.dropMarkTop,
                                        height: this.dropMarkHeight
                                    }}
                                >
                                    <div />
                                    <div />
                                </div>
                            )}
                        </div>
                    </Body>
                </VerticalHeaderWithBody>
            );
        }
    }
);
