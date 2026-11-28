import React from "react";
import { observer } from "mobx-react";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { HistoryItemInstrumentInfo } from "../HistoryItemInstrumentInfo";
import { ConnectionDivider } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

export const CreatedHistoryItemComponent = observer(
    class CreatedHistoryItemComponent extends React.Component<
        {
            appStore: IAppStore;
            historyItem: HistoryItem;
        },
        {}
    > {
        get type() {
            if (this.props.historyItem.type === "instrument/restored") {
                return "restored";
            }
            if (this.props.historyItem.type === "instrument/deleted") {
                return "deleted";
            }
            return "created";
        }

        render() {
            return (
                <div className="EezStudio_Feed_DividerItem">
                    <HistoryItemInstrumentInfo
                        appStore={this.props.appStore}
                        historyItem={this.props.historyItem}
                    />
                    <ConnectionDivider
                        kind="created"
                        text={`Instrument ${this.type}`}
                    />
                </div>
            );
        }
    }
);

export class CreatedHistoryItem extends HistoryItem {
    getClipboardText() {
        if (this.type === "instrument/restored") {
            return "Instrument restored!";
        }
        if (this.type === "instrument/deleted") {
            return "Instrument deleted!";
        }
        return "Instrument created!";
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <CreatedHistoryItemComponent
                appStore={appStore}
                historyItem={this}
            />
        );
    }
}
