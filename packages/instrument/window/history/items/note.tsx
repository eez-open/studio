import React from "react";
import { observer } from "mobx-react";

import { beginTransaction, commitTransaction } from "eez-studio-shared/store";

import { Balloon } from "eez-studio-ui/balloon";
import { PropertyList, StaticRichTextProperty } from "eez-studio-ui/properties";

import { logUpdate } from "instrument/window/history/activity-log";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { HistoryItemInstrumentInfo } from "../HistoryItemInstrumentInfo";
import { deleteHistoryItem } from "instrument/window/history/feed";
import { NoteStrip } from "instrument/window/terminal/ui";

////////////////////////////////////////////////////////////////////////////////

// a note on its own: a note strip, edited in place
export const NoteHistoryItemComponent = observer(
    class NoteHistoryItemComponent extends React.Component<
        {
            appStore: IAppStore;
            historyItem: NoteHistoryItem;
        },
        { editing: boolean }
    > {
        state = { editing: false };

        onSave = (note: string | undefined) => {
            this.setState({ editing: false });

            if (note == undefined) {
                // the text removed: the note is deleted
                deleteHistoryItem(this.props.appStore, this.props.historyItem);
                return;
            }

            if (note == this.props.historyItem.message) {
                return;
            }

            beginTransaction("Edit note");
            logUpdate(
                this.props.appStore.history.options.store,
                {
                    id: this.props.historyItem.id,
                    oid: this.props.appStore.history.oid,
                    message: note
                },
                {
                    undoable: true
                }
            );
            commitTransaction();
        };

        render() {
            return (
                <div className="EezStudio_Feed_NoteItem">
                    <HistoryItemInstrumentInfo
                        appStore={this.props.appStore}
                        historyItem={this.props.historyItem}
                    />
                    <NoteStrip
                        note={this.props.historyItem.message}
                        editing={this.state.editing}
                        onEdit={() => this.setState({ editing: true })}
                        onSave={this.onSave}
                        onCancel={() => this.setState({ editing: false })}
                    />
                </div>
            );
        }
    }
);

export class NoteHistoryItem extends HistoryItem {
    get info() {
        return (
            <Balloon>
                <PropertyList>
                    <StaticRichTextProperty value={this.message} />
                </PropertyList>
            </Balloon>
        );
    }

    getClipboardText() {
        // note is stored as a list of Quill delta operations
        try {
            const ops = JSON.parse(this.message);
            if (Array.isArray(ops)) {
                return ops
                    .map(op => (typeof op.insert === "string" ? op.insert : ""))
                    .join("")
                    .trimEnd();
            }
        } catch (err) {}
        return this.message;
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <NoteHistoryItemComponent appStore={appStore} historyItem={this} />
        );
    }
}
