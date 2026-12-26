import { dialog, getCurrentWindow } from "@electron/remote";
import React from "react";
import {
    observable,
    computed,
    action,
    runInAction,
    makeObservable
} from "mobx";
import { observer } from "mobx-react";
import { clipboard, nativeImage, SaveDialogOptions } from "electron";

import { formatTransferSpeed } from "eez-studio-shared/util";
import {
    writeBinaryData,
    getFileName,
    getFileNameWithoutExtension,
    getTempDirPath,
    fileExists
} from "eez-studio-shared/util-electron";
import { formatBytes } from "eez-studio-shared/formatBytes";

import * as notification from "eez-studio-ui/notification";

import type { IStore } from "eez-studio-shared/store";
import { SAMPLING_RATE_UNIT, TIME_UNIT } from "eez-studio-shared/units";

import pdfToPng from "pdf-services/pdf-to-png";

import { IActivityLogEntry } from "instrument/window/history/activity-log";

import { FileState } from "instrument/connection/file-state";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { HistoryItemPreview } from "instrument/window/history/item-preview";
import {
    RowType,
    getRowType,
    type IDlogXAxis
} from "instrument/window/waveform/dlog-file";

import {
    AttachmentCard,
    CardAction,
    CardTag,
    CardTint,
    getThemeColor,
    openFileExternally
} from "instrument/window/history/feed";
import { IconName, showToast } from "instrument/window/terminal/ui";

////////////////////////////////////////////////////////////////////////////////

const ImagePreview = observer(
    class ImagePreview extends React.Component<{
        src: string;
    }> {
        zoom: boolean = false;

        constructor(props: { src: string }) {
            super(props);

            makeObservable(this, {
                zoom: observable,
                toggleZoom: action.bound
            });
        }

        toggleZoom() {
            this.zoom = !this.zoom;
        }

        render() {
            return (
                <HistoryItemPreview
                    className="EezStudio_ImagePreview"
                    zoom={this.zoom}
                    toggleZoom={this.toggleZoom}
                    enableUnzoomWithEsc={true}
                >
                    <img
                        src={this.props.src}
                        onClick={this.zoom ? this.toggleZoom : undefined}
                        draggable="false"
                    />
                </HistoryItemPreview>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// TODO create temp dir in main process
let getPdfTempDirPathPromise = getTempDirPath();

const PdfPreview = observer(
    class PdfPreview extends React.Component<{
        historyItem: HistoryItem;
    }> {
        thumbnail: string;
        url: string;
        zoom: boolean = false;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                thumbnail: observable,
                url: observable,
                zoom: observable,
                toggleZoom: action.bound
            });
        }

        toggleZoom() {
            this.zoom = !this.zoom;
        }

        update() {
            if (this.zoom) {
                if (!this.url) {
                    (async () => {
                        const [tempDirPath] = await getPdfTempDirPathPromise;
                        const tempFilePath =
                            tempDirPath +
                            "/" +
                            this.props.historyItem.id +
                            ".pdf";
                        let exists = await fileExists(tempFilePath);
                        if (!exists) {
                            await writeBinaryData(
                                tempFilePath,
                                this.props.historyItem.data
                            );
                        }
                        return new URL(`file:///${tempFilePath}`).href;
                    })().then(
                        action((url: string) => {
                            this.url = url;
                        })
                    );
                }
            } else {
                if (!this.thumbnail) {
                    pdfToPng(this.props.historyItem.data)
                        .then(result => {
                            runInAction(() => (this.thumbnail = result));
                        })
                        .catch(error => {
                            console.error("PDF to PNG error", error);
                        });
                }
            }
        }

        componentDidMount() {
            this.update();
        }

        componentDidUpdate() {
            this.update();
        }

        render() {
            let content;

            if (this.zoom) {
                content = this.url && (
                    <webview
                        src={
                            "../../libs/pdfjs/web/viewer.html?file=" +
                            encodeURIComponent(this.url)
                        }
                        tabIndex={this.zoom ? 0 : undefined}
                    />
                );
            } else {
                content = (
                    <img
                        src={this.thumbnail || "../instrument/_images/pdf.png"}
                    />
                );
            }

            return (
                <HistoryItemPreview
                    className="EezStudio_PdfPreview"
                    zoom={this.zoom}
                    toggleZoom={this.toggleZoom}
                    enableUnzoomWithEsc={true}
                >
                    {content}
                </HistoryItemPreview>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const FileHistoryItemComponent = observer(
    class FileHistoryItemComponent extends React.Component<
        {
            appStore: IAppStore;
            historyItem: FileHistoryItem;
        },
        {}
    > {
        setVisibleTimeoutId: any;

        onAbortFileTransfer = () => {
            this.props.appStore.instrument.connection.abortLongOperation();
        };

        onSave = async () => {
            let filters = [];

            let fileExtension = this.props.historyItem.fileExtension;

            if (fileExtension) {
                fileExtension = fileExtension.toLowerCase();
                filters.push({
                    name: fileExtension.toUpperCase() + " Files",
                    extensions: [fileExtension]
                });
            }

            filters.push({ name: "All Files", extensions: ["*"] });

            let options: SaveDialogOptions = { filters };
            if (this.props.historyItem.sourceFilePath) {
                options.defaultPath = getFileName(
                    this.props.historyItem.sourceFilePath
                );
            }

            const result = await dialog.showSaveDialog(
                getCurrentWindow(),
                options
            );

            let filePath = result.filePath;
            if (filePath) {
                if (
                    fileExtension &&
                    !filePath.toLowerCase().endsWith(fileExtension)
                ) {
                    filePath += "." + fileExtension;
                }

                await writeBinaryData(filePath, this.props.historyItem.data);
                notification.success(`Saved as "${filePath}"`);
            }
        };

        onSaveAsCsvInProgress = false;

        onSaveAsCsv = async () => {
            const convertToCsv = this.props.historyItem.convertToCsv;
            if (!convertToCsv) {
                return;
            }

            if (this.onSaveAsCsvInProgress) {
                return;
            }

            runInAction(() => (this.onSaveAsCsvInProgress = true));

            let data = await convertToCsv();

            if (!data) {
                notification.error(`Failed to convert to CSV!`);
                runInAction(() => (this.onSaveAsCsvInProgress = false));
                return;
            }

            let options: SaveDialogOptions = {
                filters: [
                    {
                        name: "CSV Files",
                        extensions: ["csv"]
                    },
                    { name: "All Files", extensions: ["*"] }
                ]
            };
            if (this.props.historyItem.sourceFilePath) {
                options.defaultPath = getFileNameWithoutExtension(
                    this.props.historyItem.sourceFilePath
                );
            }

            const result = await dialog.showSaveDialog(
                getCurrentWindow(),
                options
            );

            let filePath = result.filePath;
            if (filePath) {
                if (!filePath.toLowerCase().endsWith("csv")) {
                    filePath += ".csv";
                }

                try {
                    await writeBinaryData(filePath, data);
                    notification.success(`Saved as "${filePath}"`);
                } catch (err: any) {
                    console.error(err);
                    notification.error(err.toString());
                }
            }

            runInAction(() => (this.onSaveAsCsvInProgress = false));
        };

        onCopy = () => {
            const image = this.props.historyItem.getClipboardImage();
            if (image) {
                clipboard.writeImage(image);
                showToast("Image copied to the clipboard");
            } else if (this.props.historyItem.isText) {
                clipboard.writeText(this.props.historyItem.data.toString());
                showToast("Text copied to the clipboard");
            }
        };

        constructor(props: {
            appStore: IAppStore;
            historyItem: FileHistoryItem;
        }) {
            super(props);

            makeObservable(this, {
                onSaveAsCsvInProgress: observable
            });
        }

        getDirectionInfo() {
            if (this.props.historyItem.direction === "upload") {
                return "Sending file ...";
            } else if (this.props.historyItem.direction === "download") {
                return "Receiving file ...";
            } else if (this.props.historyItem.direction === "plotter") {
                return "Waiting for data ...";
            } else {
                return "Attaching file ...";
            }
        }

        onOpenExternally = () => {
            const historyItem = this.props.historyItem;
            const fileName =
                (historyItem.sourceFilePath &&
                    getFileName(historyItem.sourceFilePath)) ||
                historyItem.id +
                    (historyItem.fileExtension
                        ? "." + historyItem.fileExtension
                        : "");
            openFileExternally(fileName, historyItem.data);
        };

        render() {
            const historyItem = this.props.historyItem;
            const appStore = this.props.appStore;

            const info = getFileCardInfo(historyItem);

            let body: React.ReactNode;
            let preview: React.ReactNode;
            let actions: CardAction[] = [];
            let tint = info.tint;
            let canOpen = false;
            let onOpen: (() => void) | undefined;
            let finished = false;

            if (
                !historyItem.state ||
                historyItem.state === "init" ||
                historyItem.state === "upload-filesize" ||
                historyItem.state === "upload-start"
            ) {
                body = (
                    <div className="EezStudio_Feed_CardStatus">
                        {this.getDirectionInfo()}
                    </div>
                );
            } else if (historyItem.state === "progress") {
                let percent = historyItem.expectedDataLength
                    ? Math.floor(
                          (100 * historyItem.dataLength) /
                              historyItem.expectedDataLength
                      )
                    : 0;
                let progress;
                if (historyItem.expectedDataLength) {
                    let transferSpeed = formatTransferSpeed(
                        historyItem.transferSpeed
                    );
                    progress = `${percent}% (${historyItem.dataLength} of ${historyItem.expectedDataLength}) ${transferSpeed}`;
                } else {
                    progress = `${historyItem.dataLength} bytes`;
                }
                body = (
                    <div className="EezStudio_Feed_CardStatus">
                        <div>{this.getDirectionInfo()}</div>
                        <div>{progress}</div>
                        {historyItem.expectedDataLength ? (
                            <div
                                className="EezStudio_Feed_CardProgress"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={percent}
                            >
                                <div style={{ width: percent + "%" }} />
                            </div>
                        ) : null}
                    </div>
                );
                if (historyItem.direction === "upload") {
                    actions.push({
                        label: "Abort",
                        icon: "abort",
                        title: "Abort file transfer",
                        onClick: this.onAbortFileTransfer
                    });
                }
            } else if (
                historyItem.state === "error" ||
                historyItem.state === "upload-error" ||
                historyItem.state === "timeout" ||
                historyItem.state === "abort"
            ) {
                tint = "error";
                body = (
                    <div className="EezStudio_Feed_CardStatus error">
                        <div>
                            {historyItem.state === "timeout"
                                ? "Timeout!"
                                : historyItem.state === "abort"
                                  ? "Aborted!"
                                  : "Failed!"}
                        </div>
                        {historyItem.error && <div>{historyItem.error}</div>}
                    </div>
                );
            } else if (historyItem.transferSucceeded) {
                finished = historyItem.state !== "live";

                if (historyItem.fileType) {
                    preview = historyItem.getPreviewElement(appStore);
                }

                if (historyItem.description && !info.isDlog) {
                    body = (
                        <div className="EezStudio_Feed_CardDescription">
                            {historyItem.description}
                        </div>
                    );
                }

                if (finished) {
                    if (preview) {
                        canOpen = true;
                    } else if (historyItem.direction != "plotter") {
                        canOpen = true;
                        onOpen = this.onOpenExternally;
                    }

                    if (historyItem.direction != "plotter") {
                        actions.push({
                            label: "Save",
                            icon: "save",
                            title: "Save file",
                            onClick: this.onSave
                        });
                    }
                    if (historyItem.convertToCsv) {
                        actions.push({
                            label: "Export CSV",
                            icon: "file",
                            title: "Save as CSV file",
                            onClick: this.onSaveAsCsv,
                            disabled: this.onSaveAsCsvInProgress
                        });
                    }
                    if (historyItem.isImage || historyItem.isText) {
                        actions.push({
                            label: "Copy",
                            icon: "copy",
                            title: "Copy to clipboard",
                            onClick: this.onCopy
                        });
                    }
                }
            } else {
                body = (
                    <div className="EezStudio_Feed_CardStatus">
                        {historyItem.state}
                    </div>
                );
            }

            return (
                <AttachmentCard
                    appStore={appStore}
                    historyItem={historyItem}
                    icon={info.icon}
                    tint={tint}
                    title={info.title}
                    titleTooltip={info.titleTooltip}
                    subtitle={info.subtitle}
                    tags={finished ? info.tags : undefined}
                    body={body}
                    preview={preview}
                    previewHeight={info.previewHeight}
                    openWithPreview={canOpen && !onOpen}
                    onOpen={canOpen ? onOpen : undefined}
                    actions={actions}
                    audioNote={finished}
                    noNote={!finished && historyItem.note == undefined}
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const imageSizes = new Map<string, { width: number; height: number }>();

function getImageSize(historyItem: FileHistoryItem) {
    const key = historyItem.id + "/" + historyItem.fileLength;
    let size = imageSizes.get(key);
    if (!size) {
        try {
            const image = historyItem.getClipboardImage();
            if (image) {
                size = image.getSize();
                imageSizes.set(key, size);
            }
        } catch (err) {}
    }
    return size;
}

function getNoteText(note: string | undefined) {
    if (!note) {
        return "";
    }
    try {
        const ops = JSON.parse(note);
        if (Array.isArray(ops)) {
            return ops
                .map(op => (typeof op.insert == "string" ? op.insert : ""))
                .join("")
                .trim();
        }
    } catch (err) {}
    return note;
}

function getFormatName(historyItem: FileHistoryItem) {
    const fileType = historyItem.fileType;
    if (!fileType) {
        return "unknown";
    }
    const mime = typeof fileType === "string" ? fileType : fileType.mime;
    return mime.replace(/^(application|image|text|audio|video)\//, "");
}

// The title, subtitle and tags of the card: readable names from the type,
// the file name for the generic files.
function getFileCardInfo(historyItem: FileHistoryItem): {
    icon: IconName;
    tint: CardTint;
    title: string;
    titleTooltip?: string;
    subtitle: string;
    tags: CardTag[];
    isDlog: boolean;
    previewHeight?: number;
} {
    const fileName = historyItem.sourceFilePath
        ? getFileName(historyItem.sourceFilePath)
        : undefined;

    const subtitleParts = [getFormatName(historyItem)];
    if (historyItem.fileLength) {
        subtitleParts.push(formatBytes(historyItem.fileLength));
    }
    if (historyItem.direction == "download") {
        subtitleParts.push("Downloaded from instrument");
    } else if (historyItem.direction == "upload") {
        subtitleParts.push(
            "Uploaded to instrument" +
                (historyItem.destinationFilePath
                    ? ": " + historyItem.destinationFilePath
                    : "")
        );
    }
    const subtitle = subtitleParts.join(" · ");

    const titleTooltip =
        historyItem.sourceFilePath +
        (historyItem.destinationFilePath
            ? " -> " + historyItem.destinationFilePath
            : "");

    const tags: CardTag[] = [];

    if (historyItem.direction == "plotter") {
        return {
            icon: "chart",
            tint: "chart",
            title: "Plotter",
            subtitle,
            tags,
            isDlog: false
        };
    }

    // a DLOG recording (duck typed, see waveform/dlog.tsx)
    const dlog = (historyItem as any).dlog as
        | {
              xAxis: IDlogXAxis<any>;
              yAxes: {
                  label?: string;
                  unit: any;
                  fieldColor?: string;
                  channelColor?: string;
              }[];
              length: number;
          }
        | undefined;
    if (
        historyItem.fileType &&
        typeof historyItem.fileType != "string" &&
        historyItem.fileType.mime == "application/eez-dlog" &&
        dlog
    ) {
        if (dlog.xAxis.step > 0 && dlog.length > 0) {
            if (dlog.xAxis.unit?.name == TIME_UNIT.name) {
                tags.push({
                    label: SAMPLING_RATE_UNIT.formatValue(
                        1 / dlog.xAxis.step,
                        3
                    ),
                    title: "Sample rate"
                });
            }
            tags.push({
                label: dlog.xAxis.unit.formatValue(
                    (getRowType(dlog.xAxis) == RowType.INTERVAL
                        ? dlog.length
                        : dlog.length - 1) * dlog.xAxis.step,
                    3
                ),
                title: "Duration"
            });
        }
        dlog.yAxes.forEach(yAxis => {
            tags.push({
                label:
                    yAxis.label ||
                    yAxis.unit?.unitSymbol ||
                    yAxis.unit?.name ||
                    "?",
                color: getThemeColor(yAxis.fieldColor ?? yAxis.channelColor),
                title: "Channel"
            });
        });

        return {
            icon: "wave",
            tint: "wave",
            title: fileName
                ? `${fileName} · waveform data`
                : "Scope capture · waveform data",
            titleTooltip: fileName ? titleTooltip : undefined,
            subtitle,
            tags,
            isDlog: true
        };
    }

    if (historyItem.isImage) {
        const size = getImageSize(historyItem);

        // a screenshot of the scope: "Scope screenshot, rate, span" (or legacy "BB3+ scope screenshot, ...")
        const scopeMatch = getNoteText(historyItem.note).match(
            /^(?:BB3\+ )?[Ss]cope screenshot, ([^,]+), (.+)$/m
        );
        if (scopeMatch) {
            tags.push({ label: scopeMatch[1], title: "Sample rate" });
            tags.push({ label: scopeMatch[2], title: "Time shown" });
        }
        if (size) {
            tags.push({
                label: `${size.width} × ${size.height}`,
                title: "Pixel size"
            });
        }

        return {
            icon: "image",
            tint: "image",
            title: scopeMatch
                ? "Screenshot · Scope"
                : (fileName ?? "Screenshot"),
            titleTooltip: fileName ? titleTooltip : undefined,
            subtitle,
            tags,
            isDlog: false
        };
    }

    // a waveform (raw samples, CSV)
    if ((historyItem as any).waveformDefinition) {
        return {
            icon: "wave",
            tint: "wave",
            title: fileName ? `${fileName} · waveform data` : "Waveform data",
            titleTooltip: fileName ? titleTooltip : undefined,
            subtitle,
            tags,
            isDlog: false
        };
    }

    return {
        icon: "file",
        tint: "file",
        title:
            fileName ??
            (historyItem.isPdf
                ? "PDF document"
                : historyItem.isText
                  ? "Text file"
                  : "File"),
        titleTooltip: fileName ? titleTooltip : undefined,
        subtitle,
        tags,
        isDlog: false
    };
}

export class FileHistoryItem extends HistoryItem {
    constructor(store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);

        makeObservable(this, {
            fileState: computed,
            fileLength: computed,
            fileType: computed,
            fileTypeAsDisplayString: computed,
            sourceFilePath: computed,
            destinationFilePath: computed,
            isImage: computed,
            isPdf: computed,
            isText: computed,
            direction: computed,
            state: computed,
            transferSucceeded: computed,
            expectedDataLength: computed,
            dataLength: computed,
            transferSpeed: computed,
            error: computed,
            description: computed
        });
    }

    get info() {
        return (
            <React.Fragment>
                {this.fileTypeAsDisplayString && (
                    <div className="plain-text">
                        {this.fileTypeAsDisplayString + " file"}
                    </div>
                )}
                {this.renderNoteInfo()}
            </React.Fragment>
        );
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <FileHistoryItemComponent appStore={appStore!} historyItem={this} />
        );
    }

    getClipboardText() {
        if (this.isText && this.transferSucceeded && this.data) {
            return this.data.toString();
        }

        const lines: string[] = [];
        if (this.sourceFilePath) {
            lines.push(
                this.sourceFilePath +
                    (this.destinationFilePath
                        ? " -> " + this.destinationFilePath
                        : "")
            );
        }
        lines.push(
            (this.fileTypeAsDisplayString
                ? this.fileTypeAsDisplayString + ", "
                : "") + formatBytes(this.fileLength)
        );
        if (this.fileState.description) {
            lines.push(this.fileState.description);
        }
        return lines.join("\n");
    }

    getClipboardImage() {
        if (!this.isImage || !this.transferSucceeded || !this.data) {
            return undefined;
        }
        const image = nativeImage.createFromBuffer(
            Buffer.from(this.data, "binary")
        );
        // nativeImage supports only PNG and JPEG
        return image.isEmpty() ? undefined : image;
    }

    get cardTitle() {
        return getFileCardInfo(this).title;
    }

    get cardIcon() {
        return getFileCardInfo(this).icon;
    }

    getThumbnailElement(appStore: IAppStore): React.ReactNode {
        if (!this.transferSucceeded || !this.data) {
            return undefined;
        }
        if (this.isImage) {
            return (
                <img
                    src={
                        "data:image/" +
                        this.fileExtension +
                        ";base64," +
                        Buffer.from(this.data, "binary").toString("base64")
                    }
                    draggable="false"
                    alt=""
                />
            );
        }
        // the chart previews don't scale down to a thumbnail: the card icon
        return undefined;
    }

    getPreviewElement(appStore: IAppStore): JSX.Element | null {
        if (!this.data) {
            return null;
        }

        if (this.isImage) {
            let imageData =
                "data:image/" +
                this.fileExtension +
                ";base64," +
                Buffer.from(this.data, "binary").toString("base64");
            return <ImagePreview src={imageData} />;
        } else if (this.isPdf) {
            return <PdfPreview historyItem={this} />;
        }
        return null;
    }

    get fileState() {
        return this.messageObject as FileState;
    }

    get fileLength() {
        if (typeof this.fileState.dataLength === "number") {
            return this.fileState.dataLength;
        }

        if (this.data) {
            return this.data.length;
        }

        return 0;
    }

    get fileType() {
        return this.fileState.fileType;
    }

    get fileTypeAsDisplayString() {
        if (!this.fileType) {
            return "unknown";
        }

        if (typeof this.fileType === "string") {
            return this.fileType;
        }

        if (this.direction === "plotter") {
            return undefined;
        }

        return this.fileType.mime;
    }

    get fileExtension() {
        let fileExtension;
        if (typeof this.fileType === "string") {
            if (this.fileType === "image") {
                fileExtension = "png";
            } else if (this.fileType.startsWith("image/")) {
                fileExtension = this.fileType.slice("image/".length);
            } else if (this.fileType === "CSV") {
                fileExtension = "csv";
            }
        } else {
            fileExtension = this.fileType.ext;
        }
        return fileExtension;
    }

    get sourceFilePath() {
        return this.fileState.sourceFilePath;
    }

    get destinationFilePath() {
        return this.fileState.destinationFilePath;
    }

    get isImage() {
        if (!this.fileType) {
            return false;
        }

        if (typeof this.fileType === "string") {
            return this.fileType.startsWith("image");
        }

        return this.fileType.mime.startsWith("image");
    }

    get isPdf() {
        if (!this.fileType) {
            return false;
        }

        if (typeof this.fileType === "string") {
            return this.fileType.startsWith("application/pdf");
        }

        return this.fileType.mime.startsWith("application/pdf");
    }

    get isText() {
        if (!this.fileType) {
            return false;
        }

        if (typeof this.fileType === "string") {
            return this.fileType === "CSV";
        }

        return this.fileType.mime.startsWith("text");
    }

    get direction() {
        if (this.type === "instrument/file-download") {
            return "download";
        }
        if (this.type === "instrument/file-upload") {
            return "upload";
        }
        if (this.type === "instrument/plotter") {
            return "plotter";
        }
        return "attachment";
    }

    get state() {
        return this.fileState.state;
    }

    get transferSucceeded() {
        return (
            this.state === "success" ||
            this.state === "upload-finish" ||
            this.state == "live"
        );
    }

    get expectedDataLength() {
        return this.fileState.expectedDataLength;
    }

    get dataLength() {
        return this.fileState.dataLength;
    }

    get transferSpeed() {
        return this.fileState.transferSpeed;
    }

    get error() {
        return this.fileState.error;
    }

    get description() {
        if (!this.fileState.description) {
            return null;
        }

        let index = this.fileState.description.indexOf(", Preamble:");
        if (index === -1) {
            return <p>{this.fileState.description}</p>;
        }

        let firstRow = this.fileState.description.slice(0, index);

        try {
            // add unit to sample rate
            firstRow = firstRow.replace(
                /(.*Sampling rate: )(.*)/,
                (match, a, b) => {
                    return (
                        a +
                        SAMPLING_RATE_UNIT.formatValue(parseFloat(b), 0, " ")
                    );
                }
            );
        } catch (err) {
            console.error(err);
        }

        let secondRow = this.fileState.description
            .slice(index + 2)
            .split(",")
            .join(", ");

        return (
            <React.Fragment>
                <p>{firstRow}</p>
                <p>{secondRow}</p>
            </React.Fragment>
        );
    }

    convertToCsv?: () => Promise<string | Buffer | undefined> | undefined =
        undefined;
}
