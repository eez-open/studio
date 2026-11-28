import React from "react";
import { computed, makeObservable } from "mobx";
import { observer } from "mobx-react";

import { IStore } from "eez-studio-shared/store";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { IActivityLogEntry } from "instrument/window/history/activity-log";
import { AttachmentCard } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

export const ScriptHistoryItemComponent = observer(
    class ScriptHistoryItemComponent extends React.Component<
        {
            appStore: IAppStore;
            historyItem: ScriptHistoryItem;
        },
        {}
    > {
        render() {
            const message = this.props.historyItem.scriptMessage;
            return (
                <AttachmentCard
                    appStore={this.props.appStore}
                    historyItem={this.props.historyItem}
                    icon="script"
                    tint={message.done && message.error ? "error" : "script"}
                    title={`Script · ${message.name}`}
                    subtitle={
                        message.type +
                        (message.done
                            ? message.error
                                ? " · failed"
                                : " · finished"
                            : " · running")
                    }
                    body={
                        message.parameters || message.error ? (
                            <div className="EezStudio_Feed_CardDescription">
                                {message.parameters && (
                                    <div>
                                        Parameters:{" "}
                                        <code>
                                            {JSON.stringify(message.parameters)}
                                        </code>
                                    </div>
                                )}
                                {message.error && (
                                    <div className="EezStudio_Feed_CardStatus error">
                                        {message.error}
                                    </div>
                                )}
                            </div>
                        ) : undefined
                    }
                    noNote={true}
                />
            );
        }
    }
);

export interface IScriptHistoryItemMessage {
    name: string;
    type: string;
    parameters?: any;
    done: boolean;
    error?: string;
}

export class ScriptHistoryItem extends HistoryItem {
    constructor(public store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);

        makeObservable(this, {
            scriptMessage: computed
        });
    }

    get scriptMessage() {
        return JSON.parse(this.message) as IScriptHistoryItemMessage;
    }

    getClipboardText() {
        const { name, type, parameters, done, error } = this.scriptMessage;
        const lines = [`Name: ${name}`, `Type: ${type}`];
        if (parameters) {
            lines.push(`Parameters: ${JSON.stringify(parameters)}`);
        }
        if (done) {
            lines.push(`Result: ${error ? error : "Success"}`);
        }
        return lines.join("\n");
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <ScriptHistoryItemComponent
                appStore={appStore}
                historyItem={this}
            />
        );
    }
}
