import React from "react";
import { observable, makeObservable, runInAction, computed } from "mobx";
import type { NativeImage } from "electron";

import { formatDuration } from "eez-studio-shared/util";
import {
    beginTransaction,
    commitTransaction,
    type IStore
} from "eez-studio-shared/store";

import {
    activityLogStore,
    IActivityLogEntry,
    loadData,
    loadThumbnail,
    logDelete,
    logUpdate
} from "instrument/window/history/activity-log";
import type { IAppStore } from "instrument/window/history/history";
import { Balloon } from "eez-studio-ui/balloon";
import {
    MediaPlayer,
    PreventDraggable
} from "instrument/window/history/helper";
import { PropertyList, StaticRichTextProperty } from "eez-studio-ui/properties";
import { IconAction } from "eez-studio-ui/action";
import { showAddAudioDialog } from "instrument/window/media-dialogs";

////////////////////////////////////////////////////////////////////////////////

export interface IHistoryItem {
    store: IStore;
    id: string;
    sid: string | null;
    oid: string;
    date: Date;
    type: string;
    message: string;
    data: string;
    deleted: boolean;
    temporary: boolean;
    selected: boolean;
    getListItemElement(
        appStore: IAppStore,
        viewType: "chat" | "thumbs"
    ): React.ReactNode;
    canBePartOfMultiChart: boolean;
    setData(data: any): void;
    setThumbnail(thumbnail: Buffer | undefined): void;
    // plain text representation of the item, used when it is copied to the
    // clipboard, undefined if item can't be represented as text
    getClipboardText(): string | undefined;
    // used when item is copied to the clipboard as an image
    getClipboardImage(): NativeImage | undefined;
    dispose(): void;
}

////////////////////////////////////////////////////////////////////////////////

interface IMediaNote {
    mimeType: string;
    data: string;
}

export class HistoryItem implements IHistoryItem {
    id: string;
    sid: string | null;
    oid: string;
    date: Date;
    type: string;
    message: string;
    _data: any;
    _dataUpdated: number = 0;
    _thumbnail: Buffer | undefined;
    _thumbnailLoaded: boolean = false;
    _thumbnailUpdated: number = 0;
    selected: boolean;
    deleted: boolean;
    temporary: boolean;
    canBePartOfMultiChart = false;

    constructor(public store: IStore, activityLogEntry: IActivityLogEntry) {
        makeObservable(this, {
            message: observable,
            selected: observable,
            _dataUpdated: observable,
            _thumbnailUpdated: observable,
            temporary: observable,

            mediaNoteData: computed
        });

        this.id = activityLogEntry.id;
        this.sid = activityLogEntry.sid;
        this.oid = activityLogEntry.oid;
        if (activityLogEntry.date instanceof Date) {
            this.date = activityLogEntry.date;
        } else {
            this.date = new Date(activityLogEntry.date);
        }

        this.type = activityLogEntry.type;
        this.message = activityLogEntry.message;
        this._data = activityLogEntry.data;
        if (activityLogEntry.thumbnail !== undefined) {
            this._thumbnail = activityLogEntry.thumbnail;
            this._thumbnailLoaded = true;
        }
        this.deleted = activityLogEntry.deleted;
        this.temporary = activityLogEntry.temporary;
    }

    deleteLog() {
        logDelete(
            activityLogStore,
            {
                id: this.id,
                sid: this.sid,
                oid: this.oid,
                type: this.type
            },
            {
                undoable: false
            }
        );
    }

    get messageObject() {
        try {
            return this.message ? JSON.parse(this.message) : ({} as any);
        } catch (err) {
            return {} as any;
        }
    }

    get note(): string | undefined {
        return this.messageObject.note;
    }

    get mediaNote(): IMediaNote | undefined {
        return this.messageObject.mediaNote;
    }

    get data() {
        this._dataUpdated;
        if (this._data !== undefined) {
            return this._data;
        }
        this.loadData();
        return this._data;
    }

    setData(data: any) {
        this._data = data;

        runInAction(() => this._dataUpdated++);
    }

    loadData() {
        this._data = loadData(this.store, this.id);
        runInAction(() => this._dataUpdated++);
    }

    get thumbnail(): Buffer | undefined {
        this._thumbnailUpdated;
        if (this._thumbnailLoaded) {
            return this._thumbnail;
        }
        this._thumbnail = loadThumbnail(this.store, this.id);
        this._thumbnailLoaded = true;
        return this._thumbnail;
    }

    setThumbnail(thumbnail: Buffer | undefined) {
        this._thumbnail = thumbnail;
        this._thumbnailLoaded = true;
        runInAction(() => this._thumbnailUpdated++);
    }

    get info(): string | JSX.Element {
        let text;
        const type = this.type.slice("instrument/".length);
        if (this.message) {
            let message = this.message;
            if (type === "connected") {
                try {
                    let messageJs = JSON.parse(message);
                    message = messageJs.sessionName || "";
                } catch (err) {}
            } else if (type === "disconnected") {
                try {
                    let messageJs = JSON.parse(message);
                    message = formatDuration(messageJs.duration);
                } catch (err) {
                    message = "";
                }
            } else if (type === "answer") {
                message = message.slice(0, 128);
            }
            text = `${type}: ${message}`;
        } else {
            text = type;
        }
        return <div className="plain-text">{text}</div>;
    }

    getListItemElement(
        appStore: IAppStore,
        viewType: "chat" | "thumbs"
    ): React.ReactNode {
        return null;
    }

    getClipboardText(): string | undefined {
        return undefined;
    }

    getClipboardImage(): NativeImage | undefined {
        return undefined;
    }

    // the title of the item in a card (Scrapbook)
    get cardTitle(): string {
        const titles: { [type: string]: string } = {
            "activity-log/note": "Note",
            "activity-log/media": "Recording",
            "instrument/chart": "Chart",
            "instrument/plotly": "Chart",
            "instrument/plotter": "Plotter",
            "instrument/tabulator": "Table",
            "instrument/list": "List",
            "instrument/script": "Script",
            "instrument/request": "Command",
            "instrument/answer": "Response"
        };
        return titles[this.type] ?? this.type.replace(/^.*\//, "");
    }

    get cardIcon(): string {
        const icons: { [type: string]: string } = {
            "activity-log/note": "note",
            "activity-log/media": "mic",
            "instrument/chart": "chart",
            "instrument/plotly": "chart",
            "instrument/plotter": "chart",
            "instrument/tabulator": "table",
            "instrument/list": "list",
            "instrument/script": "script"
        };
        return icons[this.type] ?? "file";
    }

    // a small picture of the item (Scrapbook), undefined: the card icon
    getThumbnailElement(appStore: IAppStore): React.ReactNode {
        return undefined;
    }

    getSourceDescriptionElement(appStore: IAppStore) {
        if (this.sid && appStore.history.options.store.getSourceDescription) {
            const source = appStore.history.options.store.getSourceDescription(
                this.sid
            );
            if (source) {
                return (
                    <p>
                        <small className="EezStudio_HistoryItemDate">{`Source: ${source}`}</small>
                    </p>
                );
            }
        }
        return null;
    }

    setNote(appStore: IAppStore, value: string | undefined) {
        let messageObject = JSON.parse(this.message);

        messageObject.note = value;

        logUpdate(
            this.store,
            {
                id: this.id,
                oid: appStore.history.oid,
                message: JSON.stringify(messageObject)
            },
            {
                undoable: true
            }
        );
    }

    renderNoteInfo() {
        if (!this.note) {
            return null;
        }

        return (
            <Balloon>
                <PropertyList>
                    <StaticRichTextProperty value={this.note} />
                </PropertyList>
            </Balloon>
        );
    }

    setMediaNote(appStore: IAppStore, value: IMediaNote | undefined) {
        let messageObject = JSON.parse(this.message);

        messageObject.mediaNote = value;

        logUpdate(
            this.store,
            {
                id: this.id,
                oid: appStore.history.oid,
                message: JSON.stringify(messageObject)
            },
            {
                undoable: true
            }
        );
    }

    onAddMediaNote(appStore: IAppStore) {
        showAddAudioDialog(mediaNote => {
            beginTransaction("Add audio note");

            const mimeType = JSON.parse(mediaNote.message).mimeType;
            const data = mediaNote.data.toString("base64");

            this.setMediaNote(appStore, {
                mimeType,
                data
            });

            commitTransaction();
        });
    }

    onDeleteMediaNote(appStore: IAppStore) {
        beginTransaction("Delete audio note");
        this.setMediaNote(appStore, undefined);
        commitTransaction();
    }

    get mediaNoteData() {
        if (this.mediaNote == undefined) {
            return undefined;
        }

        return Buffer.from(this.mediaNote.data, "base64");
    }

    renderMediaNote(appStore: IAppStore) {
        if (!this.mediaNote || !this.mediaNoteData) {
            return null;
        }

        return (
            <PreventDraggable
                tag="div"
                className="d-inline-flex align-items-center"
            >
                <MediaPlayer
                    data={this.mediaNoteData}
                    mimeType={this.mediaNote.mimeType}
                />

                <IconAction
                    icon="material:delete"
                    title="Delete audio note"
                    onClick={() => this.onDeleteMediaNote(appStore)}
                />
            </PreventDraggable>
        );
    }

    dispose() {}
}
