import React from "react";
import { computed, action, makeObservable } from "mobx";
import { observer } from "mobx-react";

import { IActivityLogEntry } from "instrument/window/history/activity-log";

import { checkMime, MIME_EEZ_LIST } from "instrument/connection/file-type";

import { ListChartPreview as ChartPreview } from "instrument/window/lists/envelope-chart";

import {
    createTableListFromData,
    createTableListFromHistoryItem
} from "instrument/window/lists/factory";
import { saveTableListData } from "instrument/window/lists/lists";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { getTableListData } from "instrument/window/lists/table-data";
import { AttachmentCard } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

export const ListHistoryItemComponent = observer(
    class ListHistoryItemComponent extends React.Component<
        {
            historyItem: ListHistoryItem;
            appStore: IAppStore;
        },
        {}
    > {
        constructor(props: {
            historyItem: ListHistoryItem;
            appStore: IAppStore;
        }) {
            super(props);

            makeObservable(this, {
                message: computed,
                list: computed,
                listId: computed,
                onOpen: action.bound
            });
        }

        get message() {
            return JSON.parse(this.props.historyItem.message);
        }

        get list() {
            if (
                this.message.listData &&
                this.message.listData.length > 0 &&
                this.props.appStore.instrument
            ) {
                return createTableListFromData(
                    Object.assign({}, this.message.listData[0])
                );
            }

            if (this.props.historyItem.data && this.props.appStore.instrument) {
                return createTableListFromHistoryItem(this.props.historyItem);
            }

            return null;
        }

        get listId() {
            return this.props.appStore.findListIdByName(this.message.listName);
        }

        onOpen() {
            if (this.listId) {
                this.props.appStore.navigationStore.changeSelectedListId(
                    this.listId
                );
            }
        }

        onSave = () => {
            if (this.list) {
                const tableListData = getTableListData(
                    this.list!,
                    this.props.appStore.instrument
                );

                saveTableListData(
                    this.props.appStore.instrument,
                    this.message.listName,
                    tableListData
                );
            }
        };

        render() {
            const operation = this.message.operation
                ? this.message.operation === "get"
                    ? `Instrument list saved as "${this.message.listName}"`
                    : `List "${this.message.listName}" sent to instrument`
                : undefined;

            const actions = [];
            if (this.listId) {
                actions.push({
                    label: "Open in editor",
                    icon: "edit" as const,
                    onClick: this.onOpen
                });
            }
            if (this.list) {
                actions.push({
                    label: "Save",
                    icon: "save" as const,
                    onClick: this.onSave
                });
            }

            return (
                <AttachmentCard
                    appStore={this.props.appStore}
                    historyItem={this.props.historyItem}
                    icon="list"
                    tint="list"
                    title={
                        this.message.listName
                            ? `List · ${this.message.listName}`
                            : "List"
                    }
                    subtitle={operation}
                    body={
                        this.message.error ? (
                            <div className="EezStudio_Feed_CardStatus error">
                                {this.message.error}
                            </div>
                        ) : undefined
                    }
                    preview={
                        this.list ? (
                            <ChartPreview
                                appStore={this.props.appStore}
                                data={this.list}
                            />
                        ) : undefined
                    }
                    openWithPreview={true}
                    actions={actions}
                    noNote={true}
                />
            );
        }

        isZoomable: false;
    }
);

export class ListHistoryItem extends HistoryItem {
    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <ListHistoryItemComponent historyItem={this} appStore={appStore} />
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

export function isTableList(activityLogEntry: IActivityLogEntry) {
    return checkMime(activityLogEntry.message, [MIME_EEZ_LIST]);
}
