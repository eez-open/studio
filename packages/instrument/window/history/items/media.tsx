import React from "react";
import { observer } from "mobx-react";
import { dialog, getCurrentWindow } from "@electron/remote";

import { formatBytes } from "eez-studio-shared/formatBytes";
import { writeBinaryData } from "eez-studio-shared/util-electron";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { MediaPlayer, PreventDraggable } from "../helper";
import { AttachmentCard } from "instrument/window/history/feed";
import { showToast } from "instrument/window/terminal/ui";

////////////////////////////////////////////////////////////////////////////////

export const MediaHistoryItemComponent = observer(
    class MediaHistoryItemComponent extends React.Component<
        {
            appStore: IAppStore;
            historyItem: MediaHistoryItem;
        },
        {}
    > {
        get data() {
            return this.props.historyItem.data as Uint8Array;
        }

        onSave = async () => {
            const mimeType =
                this.props.historyItem.mediaHistoryItemMessage.mimeType;
            const extension = (mimeType.split("/")[1] ?? "webm").split(";")[0];
            const result = await dialog.showSaveDialog(getCurrentWindow(), {
                filters: [
                    {
                        name: extension.toUpperCase() + " Files",
                        extensions: [extension]
                    },
                    { name: "All Files", extensions: ["*"] }
                ]
            });
            let filePath = result.filePath;
            if (filePath) {
                if (!filePath.toLowerCase().endsWith("." + extension)) {
                    filePath += "." + extension;
                }
                await writeBinaryData(filePath, Buffer.from(this.data));
                showToast(`Saved as "${filePath}"`);
            }
        };

        render() {
            const mimeType =
                this.props.historyItem.mediaHistoryItemMessage.mimeType;

            const isVideo = mimeType.startsWith("video");

            return (
                <AttachmentCard
                    appStore={this.props.appStore}
                    historyItem={this.props.historyItem}
                    icon={isVideo ? "video" : "mic"}
                    tint="media"
                    title={isVideo ? "Video recording" : "Audio recording"}
                    subtitle={`${mimeType.split(";")[0]} · ${formatBytes(
                        this.data.length
                    )}`}
                    preview={
                        <PreventDraggable
                            tag="div"
                            className="EezStudio_Feed_CardMedia"
                        >
                            <MediaPlayer data={this.data} mimeType={mimeType} />
                        </PreventDraggable>
                    }
                    actions={[
                        { label: "Save", icon: "save", onClick: this.onSave }
                    ]}
                />
            );
        }
    }
);

interface MediaHistoryItemMessage {
    mimeType: string;
}

export class MediaHistoryItem extends HistoryItem {
    get mediaHistoryItemMessage() {
        return this.messageObject as MediaHistoryItemMessage;
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <MediaHistoryItemComponent appStore={appStore} historyItem={this} />
        );
    }
}
