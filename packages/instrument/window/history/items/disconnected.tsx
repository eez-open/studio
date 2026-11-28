import React from "react";
import { computed, makeObservable } from "mobx";
import { observer } from "mobx-react";

import { formatDuration } from "eez-studio-shared/util";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { HistoryItemInstrumentInfo } from "../HistoryItemInstrumentInfo";
import {
    ConnectionDivider,
    formatConnectionDuration
} from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

export const DisconnectedHistoryItemComponent = observer(
    class DisconnectedHistoryItemComponent extends React.Component<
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
            error?: string;
            duration?: number;
        } {
            if (!this.props.historyItem.message) {
                return {};
            }

            try {
                return JSON.parse(this.props.historyItem.message);
            } catch (err) {
                return {
                    error: this.props.historyItem.message
                };
            }
        }

        render() {
            return (
                <div className="EezStudio_Feed_DividerItem">
                    <HistoryItemInstrumentInfo
                        appStore={this.props.appStore}
                        historyItem={this.props.historyItem}
                    />
                    <ConnectionDivider
                        kind="disconnected"
                        text={
                            "Disconnected" +
                            (this.message.duration !== undefined
                                ? " · connection lasted " +
                                  formatConnectionDuration(
                                      this.message.duration
                                  )
                                : "")
                        }
                        error={this.message.error}
                    />
                </div>
            );
        }
    }
);

export class DisconnectedHistoryItem extends HistoryItem {
    getClipboardText() {
        let message: { error?: string; duration?: number } = {};
        if (this.message) {
            try {
                message = JSON.parse(this.message);
            } catch (err) {
                message = { error: this.message };
            }
        }

        let text = "Disconnected";
        if (message.duration !== undefined) {
            text += " after " + formatDuration(message.duration);
        }
        if (message.error) {
            text += " / " + message.error;
        }
        return text;
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <DisconnectedHistoryItemComponent
                appStore={appStore}
                historyItem={this}
            />
        );
    }
}
