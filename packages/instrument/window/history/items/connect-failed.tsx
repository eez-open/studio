import React from "react";
import { computed, makeObservable } from "mobx";
import { observer } from "mobx-react";

import { getConnectionParametersInfo } from "instrument/connection/connection-renderer";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { HistoryItemInstrumentInfo } from "../HistoryItemInstrumentInfo";
import { ConnectionDivider } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

export const ConnectFailedHistoryItemComponent = observer(
    class ConnectFailedHistoryItemComponent extends React.Component<
        {
            appStore: IAppStore;
            historyItem: HistoryItem;
        },
        {}
    > {
        constructor(props: { appStore: IAppStore; historyItem: HistoryItem }) {
            super(props);

            makeObservable(this, {
                message: computed
            });
        }

        get message(): {
            connectionParameters?: any;
            error?: string;
        } {
            if (!this.props.historyItem.message) {
                return {};
            }

            try {
                return JSON.parse(this.props.historyItem.message);
            } catch (err) {
                return {};
            }
        }

        render() {
            const address = this.message.connectionParameters
                ? getConnectionParametersInfo(this.message.connectionParameters)
                : "";
            return (
                <div className="EezStudio_Feed_DividerItem">
                    <HistoryItemInstrumentInfo
                        appStore={this.props.appStore}
                        historyItem={this.props.historyItem}
                    />
                    <ConnectionDivider
                        kind="failed"
                        text={
                            address
                                ? `Could not connect to ${address}`
                                : "Could not connect"
                        }
                        error={this.message.error}
                    />
                </div>
            );
        }
    }
);

export class ConnectFailedHistoryItem extends HistoryItem {
    getClipboardText() {
        const { connectionParameters, error } = this.messageObject;
        return (
            "CONNECT" +
            (connectionParameters
                ? " to " + getConnectionParametersInfo(connectionParameters)
                : "") +
            " failed" +
            (error ? ": " + error : "")
        );
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <ConnectFailedHistoryItemComponent
                appStore={appStore}
                historyItem={this}
            />
        );
    }
}
