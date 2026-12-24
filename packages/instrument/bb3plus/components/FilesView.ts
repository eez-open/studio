// The files of the BB3+ storage (BB3PlusFiles): a folder tree, the list of
// the folder with all the file operations, the transfers to and from the
// computer, drag and drop inside the view and with the computer.
//
// The drag of items is done with pointer events, not HTML drag and drop:
// dropped on a folder of the view it moves (Ctrl: copies) the items; when it
// leaves the window the items are downloaded to a temporary folder and a
// native drag of those files starts (the mouse button has to stay pressed
// until then). Files dropped from the computer are uploaded.

import fs from "fs";
import path from "path";
import { ipcRenderer, webUtils, clipboard } from "electron";
import { app, dialog, getCurrentWindow } from "@electron/remote";

import * as notification from "eez-studio-ui/notification";
import { activityLogStore, log } from "instrument/window/history/activity-log";
import { detectFileType } from "instrument/connection/file-type";

import {
    BB3PlusInstrument,
    FILES_TREE_DEFAULT_WIDTH,
    FILES_TREE_MIN_WIDTH,
    FILES_TREE_MAX_WIDTH
} from "instrument/bb3plus/BB3PlusInstrument";
import {
    BB3PlusFiles,
    FileItem,
    FileJob,
    FileJobKind,
    FileOperationError,
    ConflictPolicy,
    describeItems
} from "instrument/bb3plus/files";
import {
    FileEntry,
    FileSortColumn,
    sortEntries,
    joinPath,
    getParentPath,
    getBaseName,
    getPathChain,
    isPathInside,
    checkFileName,
    getCopyName,
    getExtension,
    getTypeName,
    formatSize,
    formatModified
} from "instrument/bb3plus/files-model";
import {
    h,
    setText,
    setVisible,
    setClass,
    svgIcon,
    ICONS,
    BB3PlusView,
    PushStatus,
    ErrorText,
    showModal
} from "instrument/bb3plus/components/dom";
import {
    toolbarCard,
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    chipButton,
    createSearchChip
} from "instrument/window/waveform/ui/toolbar";
import { PopupMenu, MenuItem } from "instrument/window/waveform/ui/popup-menu";
import { FolderTree } from "instrument/bb3plus/components/files-tree";
import {
    conflictDialog,
} from "instrument/bb3plus/components/files-dialogs";
import {
    confirmDialog,
    dialogButton
} from "instrument/window/waveform/ui/dialogs";

// a press moves this far (px) before it is a drag
const DRAG_THRESHOLD = 5;
// the typed letters select the first name that starts with them, a pause
// this long (ms) starts again
const TYPE_AHEAD_RESET = 800;
// "Loading..." after this long (ms), a quick load doesn't flash it
const LOADING_TEXT_DELAY = 250;
// a larger file is not loaded for the preview
const PREVIEW_MAX_BYTES = 4 * 1024 * 1024;
// the bytes checked for a text preview
const TEXT_CHECK_BYTES = 8192;

const IMAGE_TYPES: { [ext: string]: string } = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    bmp: "image/bmp",
    gif: "image/gif"
};

// the extensions of the text files BB3+ has no type for
const TEXT_EXTENSIONS = new Set([
    "txt",
    "json",
    "jsonl",
    "csv",
    "log",
    "md",
    "ini",
    "cfg",
    "conf",
    "xml",
    "yaml",
    "yml",
    "sh"
]);

// the native drag starts (main process, it waits for the drop)
const START_DRAG_CHANNEL = "bb3plus-files-start-drag";

// the folder of the last download, the next one starts there
let lastDownloadFolder: string | undefined;

// the icon and the color class of an entry
function getEntryIcon(entry: FileEntry): { icon: string; kind: string } {
    if (entry.isFolder) {
        return { icon: ICONS.folder, kind: "folder" };
    }
    switch (entry.type) {
        case "IMG":
            return { icon: ICONS.image, kind: "image" };
        case "MP":
        case "APP":
            return { icon: ICONS.fileCode, kind: "script" };
        case "DLOG":
            return { icon: ICONS.fileChart, kind: "dlog" };
        case "LIST":
            return { icon: ICONS.fileList, kind: "list" };
        case "PROF":
            return { icon: ICONS.fileSettings, kind: "profile" };
    }
    if (TEXT_EXTENSIONS.has(getExtension(entry.name))) {
        return { icon: ICONS.fileText, kind: "text" };
    }
    return { icon: ICONS.file, kind: "file" };
}

function getItemTooltip(entry: FileEntry) {
    const lines = [entry.name, getTypeName(entry)];
    if (!entry.isFolder) {
        lines.push(`${formatSize(entry.size)} (${entry.size} bytes)`);
    }
    if (entry.modified) {
        lines.push(`Modified ${formatModified(entry.modified)}`);
    }
    return lines.join("\n");
}

function getErrorMessage(err: any) {
    return err instanceof Error ? err.message : String(err);
}

// a text file: no NUL in its first bytes and valid UTF-8
function looksLikeText(data: Buffer) {
    const sample = data.subarray(0, TEXT_CHECK_BYTES);
    if (sample.includes(0)) {
        return false;
    }
    try {
        new TextDecoder("utf-8", { fatal: true }).decode(
            data.length > TEXT_CHECK_BYTES ? sample.subarray(0, -4) : sample
        );
        return true;
    } catch (err) {
        return false;
    }
}

// the image of the native drag: the icon of the item (or of a file with the
// number of the items)
function createDragIcon(items: FileItem[]) {
    const canvas = document.createElement("canvas");
    canvas.width = 56;
    canvas.height = 56;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#b4bcc6";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(4.5, 8.5, 40, 40, 8);
    ctx.fill();
    ctx.stroke();
    const icon =
        items.length == 1 ? getEntryIcon(items[0].entry).icon : ICONS.file;
    ctx.save();
    ctx.translate(10.5, 14.5);
    ctx.scale(28 / 24, 28 / 24);
    ctx.strokeStyle = "#3d4552";
    ctx.lineWidth = 1.7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(icon));
    ctx.restore();
    if (items.length > 1) {
        ctx.fillStyle = "#0d6efd";
        ctx.beginPath();
        ctx.arc(44, 12, 11, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
            items.length > 99 ? "99+" : String(items.length),
            44,
            12.5
        );
    }
    return canvas.toDataURL("image/png");
}

// The progress of a job: "45 % · 1.2 MB of 3.4 MB · 850 KB/s".
function describeJobProgress(job: FileJob) {
    if (job.state == "queued") {
        return "Waiting";
    }
    if (job.state == "failed") {
        return job.error ?? "Failed";
    }
    if (job.state == "cancelled") {
        return "Cancelled";
    }
    const parts: string[] = [];
    if (job.state == "done") {
        parts.push("Done");
    } else if (job.cancelRequested) {
        parts.push("Cancelling...");
    } else if (job.totalBytes > 0) {
        parts.push(`${Math.floor((100 * job.doneBytes) / job.totalBytes)} %`);
    }
    if (job.totalBytes > 0) {
        parts.push(
            job.state == "done"
                ? formatSize(job.totalBytes)
                : `${formatSize(job.doneBytes)} of ${formatSize(
                      job.totalBytes
                  )}`
        );
    }
    if (job.totalItems > 1) {
        parts.push(
            job.state == "done"
                ? `${job.totalItems} items`
                : `${job.doneItems} of ${job.totalItems} items`
        );
    }
    if (job.state == "running" && job.speed > 0) {
        parts.push(`${formatSize(job.speed)}/s`);
    }
    if (job.state == "done") {
        const time = (job.endTime - job.startTime) / 1000;
        parts.push(
            time < 10 ? `${time.toFixed(1)} s` : `${Math.round(time)} s`
        );
    }
    return parts.join(" · ");
}

function getJobFraction(job: FileJob) {
    if (job.state == "done") {
        return 1;
    }
    if (job.totalBytes > 0) {
        return job.doneBytes / job.totalBytes;
    }
    if (job.totalItems > 0) {
        return job.doneItems / job.totalItems;
    }
    return 0;
}

const JOB_ICONS: { [kind in FileJobKind]: string } = {
    download: ICONS.download,
    upload: ICONS.upload,
    copy: ICONS.copy,
    move: ICONS.folder,
    delete: ICONS.trash,
    read: ICONS.download
};

// the card of the jobs: what runs, waits, failed; hidden without jobs
class OperationsPanel {
    element: HTMLElement;
    private list = h("div", { className: "jobs" });
    private clearButton: HTMLButtonElement;

    constructor(private files: BB3PlusFiles) {
        this.clearButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_BB3Plus_LinkButton",
                title: "Remove the finished operations from the list",
                onclick: () => files.clearJobs()
            },
            "Clear finished"
        );
        this.element = h(
            "div",
            {
                className: "EezStudio_BB3Plus_Card EezStudio_BB3Plus_FilesJobs"
            },
            h(
                "div",
                { className: "header" },
                groupLabel("Operations"),
                this.clearButton
            ),
            this.list
        );
        this.update();
    }

    update() {
        const jobs = this.files.jobs;
        setVisible(this.element, jobs.length > 0);
        setVisible(
            this.clearButton,
            jobs.some(job => job.finished)
        );
        this.list.replaceChildren(
            ...jobs
                .slice()
                .reverse()
                .map(job => this.renderJob(job))
        );
    }

    private renderJob(job: FileJob) {
        const fraction = getJobFraction(job);
        return h(
            "div",
            { className: `job ${job.state}`, title: job.title },
            h(
                "span",
                { className: "icon" },
                svgIcon(JOB_ICONS[job.kind] ?? ICONS.file, 16)
            ),
            h(
                "div",
                { className: "main" },
                h(
                    "div",
                    { className: "line" },
                    h("span", { className: "title" }, job.title),
                    h(
                        "span",
                        {
                            className: "amount",
                            // the whole error, the line is cut
                            title: job.state == "failed" ? job.error : undefined
                        },
                        describeJobProgress(job)
                    )
                ),
                h(
                    "div",
                    { className: "bar" },
                    h("div", {
                        className: "fill",
                        style: { width: `${(fraction * 100).toFixed(1)}%` }
                    })
                ),
                job.detail
                    ? h("div", { className: "detail" }, job.detail)
                    : null
            ),
            h(
                "button",
                {
                    type: "button",
                    className: "EezStudio_BB3Plus_GhostButton cancel",
                    title: job.finished ? "Remove from the list" : "Cancel",
                    onclick: () =>
                        job.finished
                            ? this.files.removeJob(job)
                            : this.files.cancelJob(job)
                },
                svgIcon(ICONS.close, 14)
            )
        );
    }
}

// a drag of items of the view (see the top of the file)
interface ItemDrag {
    pointerId: number;
    startX: number;
    startY: number;
    // the pointer now
    x: number;
    y: number;
    items: FileItem[];
    // past DRAG_THRESHOLD
    started: boolean;
    ghost: HTMLElement | undefined;
    // the folder under the pointer, undefined if it can't be dropped there
    target: string | undefined;
    copy: boolean;
    // the pointer is out of the window: the native drag is prepared
    prepare: { cancelled: boolean } | undefined;
    // the press on a selected row without a drag selects only it
    selectOnClick: string | undefined;
    // the press with Ctrl on a row without a drag toggles it
    toggleOnClick: string | undefined;
}

export class FilesView extends BB3PlusView {
    private files: BB3PlusFiles;

    // the folder shown, its entries, the entries in the list (sorted and
    // filtered)
    private folder: string;
    private entries: FileEntry[] = [];
    private shown: FileEntry[] = [];
    // BB3PlusFiles.getFolderChange of the folder when the entries were
    // loaded, -1 if they were not
    private loadedChange = -1;
    private loading = false;
    private loadNumber = 0;
    private loadError: string | undefined;
    private filter = "";

    private selected = new Set<string>();
    // the start of a Shift range, the row of the keyboard
    private anchor: string | undefined;
    private focused: string | undefined;

    // the folders visited, Back and Forward
    private history: string[] = [];
    private historyIndex = -1;

    private storage: { used: number; free: number } | undefined;
    private locked = false;
    private wasConnected = false;
    private finishedJobs = 0;
    private shownBefore = false;

    private typeAhead = "";
    private typeAheadTime = 0;
    private editing = false;
    private drag: ItemDrag | undefined;
    // the folder an HTML drag from the computer is over
    private externalTarget: string | undefined;

    // elements
    private backButton: HTMLButtonElement;
    private forwardButton: HTMLButtonElement;
    private upButton: HTMLButtonElement;
    private refreshButton: HTMLButtonElement;
    private newFolderButton: HTMLButtonElement;
    private uploadButton: HTMLButtonElement;
    private downloadButton: HTMLButtonElement;
    private renameButton: HTMLButtonElement;
    private deleteButton: HTMLButtonElement;
    private moreButton: HTMLButtonElement;
    private treeButton: HTMLButtonElement;
    private searchChip;
    private storageText = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private storageFill = h("div", { className: "fill" });
    private storageBar = h(
        "div",
        { className: "EezStudio_BB3Plus_FilesStorageBar" },
        this.storageFill
    );
    private lockPill = h(
        "span",
        {
            className: "EezStudio_BB3Plus_StatusPill compact amber",
            title: "The storage is locked (MMEMory:LOCK): the files can't be changed"
        },
        svgIcon(ICONS.lock, 12),
        "Locked"
    );
    private pushStatus: PushStatus;
    private actionError = new ErrorText();

    private tree: FolderTree;
    private treeCard: HTMLElement;
    private splitter: HTMLElement;
    private pathBar = h("div", { className: "EezStudio_BB3Plus_FilesPath" });
    private header: HTMLElement;
    private listBody: HTMLElement;
    private listRows = h("div", { className: "rows" });
    private emptyText = h("div", { className: "EezStudio_BB3Plus_Empty" });
    private footerText = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private rows = new Map<string, HTMLElement>();
    private operations: OperationsPanel;

    constructor(bb3PlusInstrument: BB3PlusInstrument) {
        super(bb3PlusInstrument);
        this.element.classList.add(
            "EezStudio_BB3Plus_Page",
            "EezStudio_BB3Plus_Files"
        );
        this.files = bb3PlusInstrument.files;
        this.folder = bb3PlusInstrument.settings.filesFolder;

        // toolbar

        this.backButton = ghostButton(ICONS.arrowLeft, "Back (Alt+Left)", () =>
            this.goHistory(-1)
        );
        this.forwardButton = ghostButton(
            ICONS.arrowRight,
            "Forward (Alt+Right)",
            () => this.goHistory(1)
        );
        this.upButton = ghostButton(
            ICONS.arrowUp,
            "Up to the parent folder (Backspace)",
            () => this.goUp()
        );
        this.refreshButton = ghostButton(ICONS.restart, "Refresh (F5)", () =>
            this.refresh()
        );
        this.newFolderButton = chipButton(
            ICONS.folderPlus,
            "New folder",
            "Create a folder here (Ctrl+Shift+N)",
            () => this.startNewFolder()
        );
        this.uploadButton = h(
            "button",
            {
                type: "button",
                className: "EezStudio_BB3Plus_Chip",
                title: "Upload files or folders from the computer into this folder (or drop them here)",
                onclick: () =>
                    PopupMenu.show(this.uploadButton, () =>
                        this.getUploadMenuItems(this.folder)
                    )
            },
            svgIcon(ICONS.upload, 15),
            "Upload",
            svgIcon(ICONS.chevronDown, 13)
        );
        this.downloadButton = chipButton(
            ICONS.download,
            "Download",
            "Download the selected items to the computer (or drag them out of the window)",
            () => this.downloadItems(this.getSelectedItems())
        );
        this.renameButton = ghostButton(ICONS.edit, "Rename (F2)", () =>
            this.startRename()
        );
        this.deleteButton = ghostButton(ICONS.trash, "Delete (Del)", () =>
            this.deleteItems(this.getSelectedItems())
        );
        this.moreButton = ghostButton(ICONS.more, "More", () =>
            PopupMenu.show(this.moreButton, () => this.getMoreMenuItems())
        );
        this.treeButton = ghostButton(
            ICONS.sidePanel,
            "Show or hide the folders",
            () =>
                this.setTreeWidth(
                    this.isTreeShown ? 0 : FILES_TREE_DEFAULT_WIDTH
                )
        );

        this.searchChip = createSearchChip(
            "Filter",
            "Show only the items with this text in the name",
            text => {
                this.filter = text;
                this.renderList();
            }
        );

        this.pushStatus = new PushStatus(bb3PlusInstrument);

        // the tree, the list

        this.tree = new FolderTree(
            this.files,
            folder => this.navigate(folder),
            (folder, event) => this.showFolderMenu(folder, event)
        );
        this.treeCard = h(
            "div",
            {
                className:
                    "EezStudio_BB3Plus_Card EezStudio_BB3Plus_FilesTreeCard"
            },
            this.tree.element
        );
        this.splitter = h("div", {
            className: "EezStudio_BB3Plus_FilesSplitter",
            title: "Drag to resize the folders, double click for the default width"
        });
        this.initSplitter();

        const columnTitle = (
            column: FileSortColumn,
            title: string,
            className: string
        ) =>
            h(
                "span",
                {
                    className: `column ${className}`,
                    "data-column": column,
                    title: `Sort by ${title.toLowerCase()}`,
                    onclick: () => this.sortBy(column)
                },
                title,
                h("span", { className: "sort" }, svgIcon(ICONS.chevronDown, 12))
            );
        this.header = h(
            "div",
            { className: "header" },
            columnTitle("name", "Name", "name"),
            columnTitle("modified", "Modified", "modified"),
            columnTitle("type", "Type", "type"),
            columnTitle("size", "Size", "size")
        );
        this.listBody = h(
            "div",
            {
                className: "EezStudio_BB3Plus_FilesList",
                tabIndex: 0
            },
            this.header,
            this.listRows,
            this.emptyText
        );
        this.initList();

        const listCard = h(
            "div",
            {
                className:
                    "EezStudio_BB3Plus_Card EezStudio_BB3Plus_FilesListCard"
            },
            this.pathBar,
            this.listBody,
            h(
                "div",
                { className: "EezStudio_BB3Plus_FilesFooter" },
                this.footerText,
                this.actionError.element
            )
        );

        this.operations = new OperationsPanel(this.files);

        this.element.append(
            toolbarCard(
                toolbarSection(
                    this.backButton,
                    this.forwardButton,
                    this.upButton,
                    this.refreshButton
                ),
                toolbarSection(
                    this.newFolderButton,
                    this.uploadButton,
                    this.downloadButton
                ),
                toolbarSection(
                    this.renameButton,
                    this.deleteButton,
                    this.moreButton,
                    this.treeButton
                ),
                toolbarSection(this.searchChip.element),
                toolbarSection(
                    groupLabel("Storage"),
                    this.storageBar,
                    this.storageText,
                    this.lockPill
                ),
                toolbarStatusSection(this.pushStatus.element)
            ),
            h(
                "div",
                { className: "EezStudio_BB3Plus_FilesMain" },
                this.treeCard,
                this.splitter,
                listCard
            ),
            this.operations.element
        );

        this.initExternalDrop();

        // the mouse back and forward buttons
        this.element.addEventListener("mouseup", event => {
            if (event.button == 3 || event.button == 4) {
                event.preventDefault();
                this.goHistory(event.button == 3 ? -1 : 1);
            }
        });

        this.applyTreeWidth();
        this.listen(["status"], () => this.onStatus());
        this.listen(["files"], () => this.onFilesChanged());

        this.history = [this.folder];
        this.historyIndex = 0;
        this.renderPath();
        this.renderList();
        this.onStatus();
    }

    destroy() {
        this.endDrag();
        super.destroy();
    }

    // shown again: read again, BB3+ changed the files maybe (the first time
    // the constructor reads them)
    protected onVisibleChanged(visible: boolean) {
        if (visible) {
            if (this.shownBefore && this.files.connected) {
                this.refresh();
            }
            this.shownBefore = true;
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // the changes of BB3PlusInstrument

    private onStatus() {
        this.pushStatus.update();
        const connected = this.files.connected;
        if (connected != this.wasConnected) {
            this.wasConnected = connected;
            if (connected) {
                this.tree.reset();
                this.load(true);
            } else {
                this.entries = [];
                this.loadedChange = -1;
                this.loadError = undefined;
                this.storage = undefined;
                this.locked = false;
                this.tree.clear();
                this.renderList();
                this.updateStorage();
            }
        }
        this.updateActions();
    }

    private onFilesChanged() {
        this.operations.update();
        if (
            this.files.connected &&
            !this.loading &&
            this.files.getFolderChange(this.folder) > this.loadedChange
        ) {
            this.load(true);
        }
        this.tree.refresh();

        const finishedJobs = this.files.jobs.filter(job => job.finished).length;
        if (finishedJobs != this.finishedJobs) {
            if (finishedJobs > this.finishedJobs) {
                this.refreshStorage();
            }
            this.finishedJobs = finishedJobs;
        }

        this.updateCutRows();
        this.updateActions();
    }

    ////////////////////////////////////////////////////////////////////////////
    // the folder

    private navigate(folder: string, addToHistory: boolean = true) {
        if (!this.files.connected) {
            return;
        }
        if (folder == this.folder) {
            this.tree.setCurrent(folder);
            if (this.loadedChange == -1 && !this.loading) {
                this.load(false);
            }
            return;
        }
        this.cancelEdit();
        this.folder = folder;
        this.bb3PlusInstrument.setFilesSettings({ filesFolder: folder });
        if (addToHistory) {
            this.history.splice(this.historyIndex + 1);
            this.history.push(folder);
            this.historyIndex = this.history.length - 1;
        }
        this.entries = [];
        this.loadedChange = -1;
        this.loadError = undefined;
        this.selected.clear();
        this.anchor = undefined;
        this.focused = undefined;
        this.searchChip.setValue("");
        this.filter = "";
        this.renderPath();
        this.renderList();
        this.tree.setCurrent(folder);
        this.load(false);
        this.updateActions();
    }

    private goHistory(delta: number) {
        const index = this.historyIndex + delta;
        if (index >= 0 && index < this.history.length) {
            this.historyIndex = index;
            this.navigate(this.history[index], false);
        }
    }

    private goUp() {
        if (this.folder != "/") {
            const child = getBaseName(this.folder);
            this.navigate(getParentPath(this.folder));
            this.selectAfterLoad = [child];
        }
    }

    // all shown read again from BB3+: it changes files itself too (a
    // screenshot, a data log, a script)
    private refresh() {
        this.files.folderChanged(this.folder);
        this.tree.refresh(true);
        this.load(true);
        this.refreshStorage();
    }

    // the names selected when the folder is loaded
    private selectAfterLoad: string[] | undefined;

    // The entries of the folder. keepSelection: the names still there stay
    // selected.
    private async load(keepSelection: boolean) {
        if (!this.files.connected) {
            return;
        }
        const folder = this.folder;
        const number = ++this.loadNumber;
        const change = this.files.getFolderChange(folder);
        this.loading = true;
        const loadingTimer = setTimeout(() => {
            if (number == this.loadNumber && this.loading) {
                this.renderEmpty();
            }
        }, LOADING_TEXT_DELAY);
        let entries: FileEntry[] | undefined;
        let error: any;
        try {
            entries = await this.files.catalog(folder);
        } catch (err) {
            error = err;
        }
        clearTimeout(loadingTimer);
        if (number != this.loadNumber) {
            return;
        }
        this.loading = false;

        if (error) {
            if (
                error instanceof FileOperationError &&
                error.code == -256 &&
                folder != "/"
            ) {
                // removed or moved: the parent that is there
                this.navigate(getParentPath(folder), false);
                this.history[this.historyIndex] = this.folder;
                return;
            }
            this.entries = [];
            this.loadError = getErrorMessage(error);
            this.loadedChange = change;
            this.renderList();
            return;
        }

        this.entries = entries!;
        this.loadError = undefined;
        this.loadedChange = change;
        if (!keepSelection) {
            this.selected.clear();
        }
        if (this.selectAfterLoad) {
            this.select(this.selectAfterLoad);
            this.selectAfterLoad = undefined;
        }
        this.renderList();
        this.refreshStorage();

        // changed while it was loaded
        if (this.files.getFolderChange(folder) > change) {
            this.load(true);
        }
    }

    private async refreshStorage() {
        if (!this.files.connected) {
            return;
        }
        try {
            this.storage = await this.files.getStorageInfo();
            this.locked = await this.files.isLocked();
        } catch (err) {
            this.storage = undefined;
        }
        this.updateStorage();
        this.updateActions();
    }

    private updateStorage() {
        const storage = this.storage;
        setVisible(this.storageBar, !!storage);
        if (storage) {
            const total = storage.used + storage.free;
            setText(
                this.storageText,
                `${formatSize(storage.free)} free of ${formatSize(total)}`
            );
            this.storageFill.style.width = `${
                total > 0 ? ((100 * storage.used) / total).toFixed(1) : 0
            }%`;
            this.storageBar.title = `Used ${formatSize(storage.used)}`;
        } else {
            setText(this.storageText, "—");
        }
        setVisible(this.lockPill, this.locked);
    }

    ////////////////////////////////////////////////////////////////////////////
    // the path bar

    private renderPath() {
        const segments: HTMLElement[] = [];
        for (const folder of getPathChain(this.folder)) {
            if (folder != "/") {
                segments.push(
                    h(
                        "span",
                        { className: "separator" },
                        svgIcon(ICONS.chevronRight, 12)
                    )
                );
            }
            segments.push(
                h(
                    "button",
                    {
                        type: "button",
                        className:
                            "segment" +
                            (folder == this.folder ? " current" : ""),
                        title: folder,
                        "data-drop-folder": folder,
                        onclick: () => this.navigate(folder)
                    },
                    folder == "/" ? svgIcon(ICONS.storage, 15) : null,
                    folder == "/" ? "BB3+" : getBaseName(folder)
                )
            );
        }
        this.pathBar.replaceChildren(...segments);
        this.pathBar.scrollLeft = this.pathBar.scrollWidth;
    }

    ////////////////////////////////////////////////////////////////////////////
    // the list

    private renderList() {
        const { settings } = this.bb3PlusInstrument;
        let shown = sortEntries(
            this.entries,
            settings.filesSortColumn,
            settings.filesSortDescending
        );
        if (this.filter) {
            const filter = this.filter.toLowerCase();
            shown = shown.filter(entry =>
                entry.name.toLowerCase().includes(filter)
            );
        }
        this.shown = shown;

        this.rows.clear();
        const rows = shown.map(entry => {
            const row = this.createRow(entry);
            this.rows.set(entry.name, row);
            return row;
        });
        this.listRows.replaceChildren(...rows);
        this.listBody.setAttribute("data-drop-folder", this.folder);

        for (const name of Array.from(this.selected)) {
            if (!this.rows.has(name)) {
                this.selected.delete(name);
            }
        }
        if (this.focused && !this.rows.has(this.focused)) {
            this.focused = undefined;
        }

        for (const column of Array.from(
            this.header.querySelectorAll<HTMLElement>(".column")
        )) {
            const sorted = column.dataset.column == settings.filesSortColumn;
            setClass(column, "sorted", sorted);
            setClass(
                column,
                "descending",
                sorted && settings.filesSortDescending
            );
        }

        this.renderEmpty();
        this.updateSelection();
        this.updateCutRows();
    }

    private createRow(entry: FileEntry) {
        const { icon, kind } = getEntryIcon(entry);
        return h(
            "div",
            {
                className: "item" + (entry.isFolder ? " folder" : ""),
                title: getItemTooltip(entry),
                "data-name": entry.name,
                "data-drop-folder": entry.isFolder
                    ? joinPath(this.folder, entry.name)
                    : undefined
            },
            h(
                "span",
                { className: `name kind-${kind}` },
                h("span", { className: "icon" }, svgIcon(icon, 17)),
                h("span", { className: "text" }, entry.name)
            ),
            h(
                "span",
                { className: "modified" },
                formatModified(entry.modified)
            ),
            h("span", { className: "type" }, getTypeName(entry)),
            h(
                "span",
                { className: "size" },
                entry.isFolder ? "" : formatSize(entry.size)
            )
        );
    }

    // the text instead of the rows: not connected, loading, an error, empty
    private renderEmpty() {
        let text = "";
        if (!this.files.connected) {
            text = "Connect to BB3+ over Ethernet to see its files.";
        } else if (this.loadError) {
            text = this.loadError;
        } else if (this.loading && this.entries.length == 0) {
            text = "Loading...";
        } else if (this.loadedChange == -1) {
            text = "";
        } else if (this.entries.length == 0) {
            text =
                "This folder is empty. Drop files here to upload them to BB3+.";
        } else if (this.shown.length == 0) {
            text = "No item matches the filter.";
        }
        setText(this.emptyText, text);
        setVisible(this.emptyText, text != "");
        setClass(this.emptyText, "text-danger", !!this.loadError);
        setVisible(this.header, this.shown.length > 0);
        this.updateFooter();
    }

    private sortBy(column: FileSortColumn) {
        const { settings } = this.bb3PlusInstrument;
        this.bb3PlusInstrument.setFilesSettings(
            column == settings.filesSortColumn
                ? { filesSortDescending: !settings.filesSortDescending }
                : { filesSortColumn: column, filesSortDescending: false }
        );
        this.renderList();
    }

    private updateFooter() {
        if (!this.files.connected || this.loadedChange == -1) {
            setText(this.footerText, "");
            return;
        }
        const count = this.shown.length;
        let text = `${count} ${count == 1 ? "item" : "items"}`;
        if (this.shown.length != this.entries.length) {
            text += ` of ${this.entries.length}`;
        }
        if (this.selected.size > 0) {
            const bytes = this.getSelectedEntries().reduce(
                (sum, entry) => sum + entry.size,
                0
            );
            text += ` · ${this.selected.size} selected`;
            if (bytes > 0) {
                text += ` (${formatSize(bytes)})`;
            }
        }
        setText(this.footerText, text);
    }

    ////////////////////////////////////////////////////////////////////////////
    // the selection

    private getSelectedEntries() {
        return this.shown.filter(entry => this.selected.has(entry.name));
    }

    private getSelectedItems(): FileItem[] {
        return this.getSelectedEntries().map(entry => this.toItem(entry));
    }

    private toItem(entry: FileEntry): FileItem {
        return { path: joinPath(this.folder, entry.name), entry };
    }

    private select(names: string[]) {
        this.selected = new Set(names);
        this.anchor = names[0];
        this.focused = names[names.length - 1];
    }

    private selectOnly(name: string) {
        this.select([name]);
        this.updateSelection();
    }

    private selectRange(name: string) {
        const names = this.shown.map(entry => entry.name);
        const from = this.anchor ? names.indexOf(this.anchor) : -1;
        const to = names.indexOf(name);
        if (from == -1 || to == -1) {
            this.selectOnly(name);
            return;
        }
        this.selected = new Set(
            names.slice(Math.min(from, to), Math.max(from, to) + 1)
        );
        this.focused = name;
        this.updateSelection();
    }

    private toggleSelected(name: string) {
        if (this.selected.has(name)) {
            this.selected.delete(name);
        } else {
            this.selected.add(name);
        }
        this.anchor = name;
        this.focused = name;
        this.updateSelection();
    }

    private selectAll() {
        this.selected = new Set(this.shown.map(entry => entry.name));
        this.updateSelection();
    }

    private updateSelection() {
        for (const [name, row] of this.rows) {
            setClass(row, "selected", this.selected.has(name));
            setClass(row, "focused", name == this.focused);
        }
        this.updateFooter();
        this.updateActions();
    }

    private scrollToFocused() {
        if (this.focused) {
            this.rows.get(this.focused)?.scrollIntoView({ block: "nearest" });
        }
    }

    // the cut items are faded
    private updateCutRows() {
        const clip = this.files.clipboard;
        const cut = new Set(
            clip && clip.cut ? clip.items.map(item => item.path) : []
        );
        for (const [name, row] of this.rows) {
            setClass(row, "cut", cut.has(joinPath(this.folder, name)));
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // the actions

    private get canChange() {
        return this.files.connected && !this.locked;
    }

    private updateActions() {
        const connected = this.files.connected;
        const selected = this.selected.size;
        const canChange = this.canChange;
        this.backButton.disabled = !connected || this.historyIndex <= 0;
        this.forwardButton.disabled =
            !connected || this.historyIndex >= this.history.length - 1;
        this.upButton.disabled = !connected || this.folder == "/";
        this.refreshButton.disabled = !connected;
        this.newFolderButton.disabled = !canChange;
        this.uploadButton.disabled = !canChange;
        this.downloadButton.disabled = !connected || selected == 0;
        this.renameButton.disabled = !canChange || selected == 0;
        this.deleteButton.disabled = !canChange || selected == 0;
        this.moreButton.disabled = !connected;
    }

    // Opens a folder, shows a file.
    private open(entry: FileEntry) {
        if (entry.isFolder) {
            this.navigate(joinPath(this.folder, entry.name));
        } else {
            this.preview(this.toItem(entry));
        }
    }

    private getUploadMenuItems(folder: string): MenuItem[] {
        return [
            {
                label: "Files...",
                icon: ICONS.file,
                description: "Choose files on the computer",
                onClick: () => this.chooseAndUpload(false, folder)
            },
            {
                label: "Folders...",
                icon: ICONS.folder,
                description: "Choose folders, uploaded with all in them",
                onClick: () => this.chooseAndUpload(true, folder)
            }
        ];
    }

    private getMoreMenuItems(): MenuItem[] {
        const items = this.getSelectedItems();
        const files = items.filter(item => !item.entry.isFolder);
        return [
            {
                label: "Preview",
                icon: ICONS.eye,
                shortcut: "Enter",
                disabled: !(items.length == 1 && files.length == 1),
                onClick: () => this.preview(files[0])
            },
            {
                label: "Add to history",
                icon: ICONS.history,
                description: "The files in the history of the instrument",
                disabled: files.length == 0,
                onClick: () => this.addToHistory(files)
            },
            { type: "separator" },
            ...this.getClipboardMenuItems(items, this.folder),
            { type: "separator" },
            {
                label: "Select all",
                shortcut: "Ctrl+A",
                disabled: this.shown.length == 0,
                onClick: () => this.selectAll()
            },
            {
                label: "Copy path",
                icon: ICONS.copy,
                description: items.length == 1 ? items[0].path : this.folder,
                onClick: () =>
                    clipboard.writeText(
                        items.length > 0
                            ? items.map(item => item.path).join("\n")
                            : this.folder
                    )
            }
        ];
    }

    private getClipboardMenuItems(
        items: FileItem[],
        pasteFolder: string
    ): MenuItem[] {
        const clip = this.files.clipboard;
        return [
            {
                label: "Cut",
                icon: ICONS.cut,
                shortcut: "Ctrl+X",
                disabled: items.length == 0 || !this.canChange,
                onClick: () => this.setClipboard(items, true)
            },
            {
                label: "Copy",
                icon: ICONS.copy,
                shortcut: "Ctrl+C",
                disabled: items.length == 0,
                onClick: () => this.setClipboard(items, false)
            },
            {
                label: "Paste",
                icon: ICONS.paste,
                shortcut: "Ctrl+V",
                detail: clip ? describeItems(clip.items) : undefined,
                disabled: !clip || !this.canChange,
                onClick: () => this.paste(pasteFolder)
            }
        ];
    }

    // the menu of the items selected
    private showItemsMenu(event: MouseEvent) {
        const items = this.getSelectedItems();
        const files = items.filter(item => !item.entry.isFolder);
        const single = items.length == 1 ? items[0] : undefined;
        const menuItems: MenuItem[] = [];
        if (single) {
            menuItems.push({
                label: single.entry.isFolder ? "Open" : "Preview",
                icon: single.entry.isFolder ? ICONS.folder : ICONS.eye,
                shortcut: "Enter",
                onClick: () => this.open(single.entry)
            });
        }
        menuItems.push(
            {
                label:
                    single && !single.entry.isFolder
                        ? "Download..."
                        : "Download to...",
                icon: ICONS.download,
                onClick: () => this.downloadItems(items)
            },
            {
                label: "Add to history",
                icon: ICONS.history,
                disabled: files.length == 0,
                onClick: () => this.addToHistory(files)
            },
            { type: "separator" },
            ...this.getClipboardMenuItems(
                items,
                single && single.entry.isFolder ? single.path : this.folder
            ),
            { type: "separator" },
            {
                label: "Rename",
                icon: ICONS.edit,
                shortcut: "F2",
                disabled: !single || !this.canChange,
                onClick: () => this.startRename()
            },
            {
                label: "Delete",
                icon: ICONS.trash,
                shortcut: "Del",
                danger: true,
                disabled: !this.canChange,
                onClick: () => this.deleteItems(items)
            },
            { type: "separator" },
            {
                label: "Copy path",
                icon: ICONS.copy,
                onClick: () =>
                    clipboard.writeText(items.map(item => item.path).join("\n"))
            }
        );
        PopupMenu.showAt(event.clientX, event.clientY, () => menuItems);
    }

    // the menu of a folder: the folder of the list (its background) or a
    // folder of the tree
    private showFolderMenu(folder: string, event: MouseEvent) {
        const isCurrent = folder == this.folder;
        const entry: FileEntry = {
            name: getBaseName(folder),
            type: "FOLD",
            isFolder: true,
            size: 0,
            modified: ""
        };
        const item: FileItem = { path: folder, entry };
        const menuItems: MenuItem[] = [];
        if (!isCurrent) {
            menuItems.push(
                {
                    label: "Open",
                    icon: ICONS.folder,
                    onClick: () => this.navigate(folder)
                },
                { type: "separator" }
            );
        }
        if (isCurrent) {
            menuItems.push({
                label: "New folder",
                icon: ICONS.folderPlus,
                shortcut: "Ctrl+Shift+N",
                disabled: !this.canChange,
                onClick: () => this.startNewFolder()
            });
        }
        menuItems.push(
            {
                label: "Upload",
                icon: ICONS.upload,
                disabled: !this.canChange,
                submenu: () => this.getUploadMenuItems(folder)
            },
            {
                label: "Paste",
                icon: ICONS.paste,
                shortcut: isCurrent ? "Ctrl+V" : undefined,
                detail: this.files.clipboard
                    ? describeItems(this.files.clipboard.items)
                    : undefined,
                disabled: !this.files.clipboard || !this.canChange,
                onClick: () => this.paste(folder)
            }
        );
        if (isCurrent) {
            menuItems.push(
                { type: "separator" },
                {
                    label: "Select all",
                    shortcut: "Ctrl+A",
                    disabled: this.shown.length == 0,
                    onClick: () => this.selectAll()
                },
                {
                    label: "Refresh",
                    icon: ICONS.restart,
                    shortcut: "F5",
                    onClick: () => this.refresh()
                }
            );
        } else if (folder != "/") {
            menuItems.push(
                { type: "separator" },
                {
                    label: "Download to...",
                    icon: ICONS.download,
                    onClick: () => this.downloadItems([item])
                },
                {
                    label: "Delete",
                    icon: ICONS.trash,
                    danger: true,
                    disabled: !this.canChange,
                    onClick: () => this.deleteItems([item])
                }
            );
        }
        menuItems.push(
            { type: "separator" },
            {
                label: "Copy path",
                icon: ICONS.copy,
                onClick: () => clipboard.writeText(folder)
            }
        );
        PopupMenu.showAt(event.clientX, event.clientY, () => menuItems);
    }

    private setClipboard(items: FileItem[], cut: boolean) {
        if (items.length == 0) {
            return;
        }
        this.files.clipboard = { items, cut };
        this.updateCutRows();
        this.updateActions();
    }

    private async paste(folder: string) {
        const clip = this.files.clipboard;
        if (!clip || !this.canChange) {
            return;
        }
        const started = await this.transferItems(clip.items, folder, clip.cut);
        if (started && clip.cut) {
            this.files.clipboard = undefined;
            this.updateCutRows();
        }
    }

    // The items copied or moved into the folder: a copy into its own folder
    // gets a new name, the names that are there asked about. False if
    // nothing was started.
    private async transferItems(
        items: FileItem[],
        folder: string,
        move: boolean
    ) {
        this.actionError.update(undefined);
        if (move) {
            items = items.filter(item => getParentPath(item.path) != folder);
        }
        if (items.length == 0) {
            return false;
        }
        const into = items.find(
            item => item.entry.isFolder && isPathInside(folder, item.path)
        );
        if (into) {
            notification.error(
                `"${into.entry.name}" can't be ${
                    move ? "moved" : "copied"
                } into itself`
            );
            return false;
        }

        let existing: FileEntry[];
        try {
            existing =
                folder == this.folder && this.loadedChange != -1
                    ? this.entries
                    : await this.files.catalog(folder);
        } catch (err) {
            notification.error(getErrorMessage(err));
            return false;
        }
        const names = new Set(existing.map(entry => entry.name));
        const newNames = new Map<string, string>();
        const conflicts: string[] = [];
        for (const item of items) {
            if (getParentPath(item.path) == folder) {
                const name = getCopyName(
                    item.entry.name,
                    item.entry.isFolder,
                    names
                );
                newNames.set(item.path, name);
                names.add(name);
            } else if (names.has(item.entry.name)) {
                conflicts.push(item.entry.name);
            }
        }
        let policy: ConflictPolicy = "replace";
        if (conflicts.length > 0) {
            const answer = await conflictDialog(conflicts, folder);
            if (!answer) {
                return false;
            }
            policy = answer;
        }
        try {
            this.files.transfer(items, folder, move, policy, newNames);
        } catch (err) {
            notification.error(getErrorMessage(err));
            return false;
        }
        if (folder == this.folder) {
            this.selectAfterLoad = items.map(
                item => newNames.get(item.path) ?? item.entry.name
            );
        }
        return true;
    }

    private async deleteItems(items: FileItem[]) {
        if (items.length == 0 || !this.canChange) {
            return;
        }
        const folders = items.filter(item => item.entry.isFolder).length;
        const ok = await confirmDialog(
            "Delete",
            [
                h(
                    "p",
                    null,
                    items.length == 1
                        ? `Delete ${describeItems(items)} from BB3+?`
                        : `Delete these ${items.length} items from BB3+?`
                ),
                items.length > 1
                    ? h(
                          "ul",
                          { className: "EezStudio_BB3Plus_DialogNames" },
                          ...items
                              .slice(0, 8)
                              .map(item => h("li", null, item.entry.name)),
                          items.length > 8
                              ? h(
                                    "li",
                                    { className: "more" },
                                    `and ${items.length - 8} more`
                                )
                              : null
                      )
                    : null,
                h(
                    "p",
                    { className: "EezStudio_BB3Plus_Muted mb-0" },
                    folders > 0
                        ? "The folders are deleted with everything in them. This can't be undone."
                        : "This can't be undone."
                )
            ].filter(Boolean) as HTMLElement[],
            "Delete",
            true
        );
        if (ok) {
            this.files.delete(items);
        }
    }

    // Files or folders chosen on the computer into the folder.
    private async chooseAndUpload(folders: boolean, folder: string) {
        const result = await dialog.showOpenDialog(getCurrentWindow(), {
            title: folders ? "Upload folders to BB3+" : "Upload files to BB3+",
            buttonLabel: "Upload",
            properties: folders
                ? ["openDirectory", "multiSelections"]
                : ["openFile", "multiSelections"]
        });
        if (!result.canceled && result.filePaths.length > 0) {
            await this.uploadPaths(result.filePaths, folder);
        }
    }

    // The local files and folders into the BB3+ folder, the names that are
    // there asked about.
    private async uploadPaths(localPaths: string[], folder: string) {
        this.actionError.update(undefined);
        if (!this.canChange) {
            notification.error(
                this.locked
                    ? "The storage of BB3+ is locked"
                    : "BB3+ is not connected"
            );
            return;
        }
        let existing: FileEntry[];
        try {
            existing =
                folder == this.folder && this.loadedChange != -1
                    ? this.entries
                    : await this.files.catalog(folder);
        } catch (err) {
            notification.error(getErrorMessage(err));
            return;
        }
        const names = new Set(existing.map(entry => entry.name));
        const invalid: string[] = [];
        const conflicts: string[] = [];
        for (const localPath of localPaths) {
            const name = path.basename(localPath);
            if (checkFileName(name)) {
                invalid.push(name);
            } else if (names.has(name)) {
                conflicts.push(name);
            }
        }
        if (invalid.length > 0) {
            notification.error(
                `BB3+ doesn't accept the name ${invalid
                    .map(name => `"${name}"`)
                    .join(", ")}`
            );
            return;
        }
        let policy: ConflictPolicy = "replace";
        if (conflicts.length > 0) {
            const answer = await conflictDialog(conflicts, folder);
            if (!answer) {
                return;
            }
            policy = answer;
        }
        this.files.upload(localPaths, folder, policy);
        if (folder == this.folder) {
            this.selectAfterLoad = localPaths.map(localPath =>
                path.basename(localPath)
            );
        }
    }

    // A file into a file the user chooses, more items or a folder into a
    // folder.
    private async downloadItems(items: FileItem[]) {
        if (items.length == 0) {
            return;
        }
        const defaultFolder = lastDownloadFolder ?? app.getPath("downloads");
        if (items.length == 1 && !items[0].entry.isFolder) {
            const item = items[0];
            const result = await dialog.showSaveDialog(getCurrentWindow(), {
                title: "Download from BB3+",
                defaultPath: path.join(defaultFolder, item.entry.name)
            });
            if (result.canceled || !result.filePath) {
                return;
            }
            lastDownloadFolder = path.dirname(result.filePath);
            this.files.downloadAs(item, result.filePath);
            return;
        }
        const result = await dialog.showOpenDialog(getCurrentWindow(), {
            title: `Download ${describeItems(items)} from BB3+ to`,
            buttonLabel: "Download here",
            defaultPath: defaultFolder,
            properties: ["openDirectory", "createDirectory"]
        });
        const folder = result.filePaths[0];
        if (result.canceled || !folder) {
            return;
        }
        lastDownloadFolder = folder;
        const conflicts = items
            .filter(item => fs.existsSync(path.join(folder, item.entry.name)))
            .map(item => item.entry.name);
        let policy: ConflictPolicy = "replace";
        if (conflicts.length > 0) {
            const answer = await conflictDialog(conflicts, folder);
            if (!answer) {
                return;
            }
            policy = answer;
        }
        this.files.download(items, folder, policy);
    }

    // the files into the history of the instrument, as a file downloaded
    // from it
    private async addToHistory(items: FileItem[]) {
        let added = 0;
        for (const item of items) {
            let data: Buffer | undefined;
            try {
                data = await this.files.readContents(
                    item,
                    `Adding "${item.entry.name}" to the history`
                );
            } catch (err) {
                notification.error(getErrorMessage(err));
                break;
            }
            if (!data) {
                break;
            }
            this.logToHistory(item, data);
            added++;
        }
        if (added > 0) {
            notification.success(
                added == 1
                    ? `"${items[0].entry.name}" added to the history`
                    : `${added} files added to the history`
            );
        }
    }

    // the data of a file read already, e.g. by the preview
    private addDataToHistory(item: FileItem, data: Buffer) {
        this.logToHistory(item, data);
        notification.success(`"${item.entry.name}" added to the history`);
    }

    private logToHistory(item: FileItem, data: Buffer) {
        const fileType = detectFileType(data, item.entry.name);
        let note: string | undefined;
        if (fileType.comment) {
            note = JSON.stringify([{ insert: fileType.comment }]);
            delete fileType.comment;
        }
        log(
            activityLogStore,
            {
                oid: this.bb3PlusInstrument.instrument.id,
                type: "instrument/file-download",
                message: JSON.stringify({
                    state: "success",
                    sourceFilePath: item.path,
                    fileType,
                    dataLength: data.length,
                    note
                }),
                data
            },
            { undoable: false }
        );
    }

    // The file in a dialog: an image, a text; the others with their
    // information only.
    private async preview(item: FileItem) {
        const { entry } = item;
        const ext = getExtension(entry.name);
        const imageType = IMAGE_TYPES[ext];
        const content = h(
            "div",
            { className: "content" },
            h("div", { className: "EezStudio_BB3Plus_Muted" }, "Loading...")
        );
        const body = h(
            "div",
            { className: "modal-body EezStudio_BB3Plus_FilePreview" },
            h(
                "div",
                { className: "info" },
                h("span", null, item.path),
                h(
                    "span",
                    { className: "EezStudio_BB3Plus_Muted" },
                    [
                        getTypeName(entry),
                        formatSize(entry.size),
                        entry.modified
                            ? `Modified ${formatModified(entry.modified)}`
                            : ""
                    ]
                        .filter(Boolean)
                        .join(" · ")
                )
            ),
            content
        );
        let objectUrl: string | undefined;
        let closed = false;
        // the contents, when read
        let data: Buffer | undefined;
        const close = showModal(
            entry.name,
            body,
            "modal-xl modal-dialog-scrollable",
            [
                dialogButton("Add to history", "btn-outline-secondary", () => {
                    close();
                    if (data) {
                        this.addDataToHistory(item, data);
                    } else {
                        this.addToHistory([item]);
                    }
                }),
                dialogButton("Download...", "btn-outline-secondary", () => {
                    close();
                    this.downloadItems([item]);
                }),
                dialogButton("Close", "btn-primary", () => close())
            ],
            () => {
                closed = true;
                if (objectUrl) {
                    URL.revokeObjectURL(objectUrl);
                }
            }
        );

        const noPreview = (text: string) =>
            content.replaceChildren(
                h("div", { className: "EezStudio_BB3Plus_Muted" }, text)
            );
        if (
            entry.type == "DLOG" ||
            entry.type == "HEX" ||
            entry.type == "APP"
        ) {
            noPreview(
                entry.type == "DLOG"
                    ? "Add the data log to the history to see its chart."
                    : "There is no preview of this type of file."
            );
            return;
        }
        if (entry.size > PREVIEW_MAX_BYTES) {
            noPreview(
                `The file is too large for the preview (over ${formatSize(
                    PREVIEW_MAX_BYTES
                )}).`
            );
            return;
        }

        let contents: Buffer | undefined;
        try {
            contents = await this.files.readContents(
                item,
                `Opening "${entry.name}"`
            );
        } catch (err) {
            if (!closed) {
                content.replaceChildren(
                    h("div", { className: "text-danger" }, getErrorMessage(err))
                );
            }
            return;
        }
        if (closed || !contents) {
            return;
        }
        data = contents;
        if (imageType) {
            objectUrl = URL.createObjectURL(
                new Blob([new Uint8Array(data)], { type: imageType })
            );
            content.replaceChildren(
                h("img", {
                    className: "image",
                    src: objectUrl,
                    alt: entry.name
                })
            );
        } else if (looksLikeText(data)) {
            // Not data.toString("utf8"): from about 1 MB on Node gives an
            // external string, and the renderer crashes when it goes into the
            // DOM (Electron 43).
            content.replaceChildren(
                h(
                    "pre",
                    { className: "text" },
                    new TextDecoder("utf-8").decode(data)
                )
            );
        } else {
            noPreview("A binary file, there is no preview.");
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // the names edited in the list: rename, new folder

    // The input in the name cell of the row: Enter commits (onCommit false
    // keeps it open), Esc or leaving it unchanged cancels.
    private editName(
        row: HTMLElement,
        name: string,
        isFolder: boolean,
        onCommit: (newName: string) => Promise<boolean>,
        onCancel: () => void
    ) {
        const text = row.querySelector(".text") as HTMLElement;
        const input = h("input", {
            type: "text",
            className: "rename",
            value: name,
            spellcheck: false
        });
        text.replaceWith(input);
        this.editing = true;
        let finished = false;
        const finish = (cancel: boolean) => {
            if (finished) {
                return;
            }
            finished = true;
            this.editing = false;
            this.actionError.update(undefined);
            if (input.isConnected) {
                input.replaceWith(text);
            }
            if (cancel) {
                onCancel();
            }
            this.listBody.focus();
        };
        const commit = async () => {
            const newName = input.value;
            if (newName == name && !row.classList.contains("new")) {
                finish(true);
                return;
            }
            const error = checkFileName(newName);
            if (error) {
                this.actionError.update(error);
                setClass(input, "invalid", true);
                input.focus();
                return;
            }
            if (
                newName != name &&
                this.entries.some(entry => entry.name == newName)
            ) {
                this.actionError.update(
                    `There is already an item named "${newName}" here.`
                );
                setClass(input, "invalid", true);
                input.focus();
                return;
            }
            input.disabled = true;
            let ok = false;
            try {
                ok = await onCommit(newName);
            } catch (err) {
                this.actionError.update(getErrorMessage(err));
            }
            input.disabled = false;
            if (ok) {
                finish(false);
            } else {
                setClass(input, "invalid", true);
                input.focus();
            }
        };
        input.addEventListener("keydown", event => {
            event.stopPropagation();
            if (event.key == "Enter") {
                event.preventDefault();
                commit();
            } else if (event.key == "Escape") {
                event.preventDefault();
                finish(true);
            }
        });
        input.addEventListener("input", () => {
            setClass(input, "invalid", false);
            this.actionError.update(undefined);
        });
        input.addEventListener("blur", () => {
            if (finished || input.disabled) {
                return;
            }
            if (input.value == name && !row.classList.contains("new")) {
                finish(true);
            } else {
                commit().then(() => {
                    // still invalid: canceled when it lost the focus
                    if (!finished && document.activeElement != input) {
                        finish(true);
                    }
                });
            }
        });
        input.addEventListener("pointerdown", event => event.stopPropagation());
        input.addEventListener("dblclick", event => event.stopPropagation());
        input.focus();
        // the name without the extension selected
        const dot = isFolder ? -1 : name.lastIndexOf(".");
        input.setSelectionRange(0, dot > 0 ? dot : name.length);
        this.cancelEdit = () => finish(true);
    }

    // cancels the name edited, if there is one
    private cancelEdit = () => {};

    private startRename() {
        if (!this.canChange) {
            return;
        }
        const name =
            this.focused && this.selected.has(this.focused)
                ? this.focused
                : this.getSelectedEntries()[0]?.name;
        const entry = this.entries.find(entry => entry.name == name);
        const row = name != undefined ? this.rows.get(name) : undefined;
        if (!entry || !row) {
            return;
        }
        this.selectOnly(entry.name);
        row.scrollIntoView({ block: "nearest" });
        this.editName(
            row,
            entry.name,
            entry.isFolder,
            async newName => {
                await this.files.rename(
                    joinPath(this.folder, entry.name),
                    newName
                );
                this.selectAfterLoad = [newName];
                if (this.focused == entry.name) {
                    this.focused = newName;
                }
                return true;
            },
            () => {}
        );
    }

    private startNewFolder() {
        if (!this.canChange || this.loadedChange == -1) {
            return;
        }
        this.cancelEdit();
        const names = new Set(this.entries.map(entry => entry.name));
        let name = "New folder";
        for (let i = 2; names.has(name); i++) {
            name = `New folder (${i})`;
        }
        const row = this.createRow({
            name,
            type: "FOLD",
            isFolder: true,
            size: 0,
            modified: ""
        });
        row.classList.add("new");
        row.removeAttribute("data-drop-folder");
        this.listRows.prepend(row);
        setVisible(this.emptyText, false);
        setVisible(this.header, true);
        this.listBody.scrollTop = 0;
        this.editName(
            row,
            name,
            true,
            async newName => {
                await this.files.makeFolder(joinPath(this.folder, newName));
                row.remove();
                this.selectAfterLoad = [newName];
                return true;
            },
            () => {
                row.remove();
                this.renderEmpty();
            }
        );
    }

    ////////////////////////////////////////////////////////////////////////////
    // the mouse and the keyboard of the list

    private initList() {
        const listBody = this.listBody;

        listBody.addEventListener("pointerdown", event =>
            this.onListPointerDown(event)
        );

        listBody.addEventListener("dblclick", event => {
            const name = this.getRowName(event.target);
            const entry =
                name != undefined
                    ? this.entries.find(entry => entry.name == name)
                    : undefined;
            if (entry) {
                this.open(entry);
            }
        });

        listBody.addEventListener("contextmenu", event => {
            event.preventDefault();
            if (this.editing) {
                return;
            }
            const name = this.getRowName(event.target);
            if (name != undefined) {
                if (!this.selected.has(name)) {
                    this.selectOnly(name);
                }
                this.showItemsMenu(event);
            } else {
                this.showFolderMenu(this.folder, event);
            }
        });

        listBody.addEventListener("keydown", event => this.onKeyDown(event));
    }

    private getRowName(target: EventTarget | null) {
        const row = (target as HTMLElement | null)?.closest?.(".item");
        if (
            !row ||
            !this.listRows.contains(row) ||
            row.classList.contains("new")
        ) {
            return undefined;
        }
        return row.getAttribute("data-name") ?? undefined;
    }

    private onListPointerDown(event: PointerEvent) {
        if (event.button != 0 || this.editing) {
            return;
        }
        if ((event.target as HTMLElement).closest(".header")) {
            return;
        }
        const name = this.getRowName(event.target);
        const ctrl = event.ctrlKey || event.metaKey;
        if (name == undefined) {
            if (!ctrl && !event.shiftKey) {
                this.selected.clear();
                this.anchor = undefined;
                this.updateSelection();
            }
            return;
        }

        let selectOnClick: string | undefined;
        let toggleOnClick: string | undefined;
        if (event.shiftKey) {
            this.selectRange(name);
        } else if (ctrl) {
            if (!this.selected.has(name)) {
                this.toggleSelected(name);
            } else {
                toggleOnClick = name;
            }
        } else if (!this.selected.has(name)) {
            this.selectOnly(name);
        } else {
            selectOnClick = name;
            this.focused = name;
            this.updateSelection();
        }

        this.drag = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            x: event.clientX,
            y: event.clientY,
            items: this.getSelectedItems(),
            started: false,
            ghost: undefined,
            target: undefined,
            copy: false,
            prepare: undefined,
            selectOnClick,
            toggleOnClick
        };
        window.addEventListener("pointermove", this.onDragPointerMove, true);
        window.addEventListener("pointerup", this.onDragPointerUp, true);
        window.addEventListener("pointercancel", this.onDragCancel, true);
        window.addEventListener("keydown", this.onDragKey, true);
        window.addEventListener("keyup", this.onDragKey, true);
    }

    private onKeyDown(event: KeyboardEvent) {
        if (this.editing) {
            return;
        }
        const ctrl = event.ctrlKey || event.metaKey;
        const key = event.key;
        const names = this.shown.map(entry => entry.name);
        const index = this.focused ? names.indexOf(this.focused) : -1;

        const moveTo = (newIndex: number) => {
            if (names.length == 0) {
                return;
            }
            newIndex = Math.max(0, Math.min(names.length - 1, newIndex));
            const name = names[newIndex];
            if (event.shiftKey) {
                if (!this.anchor) {
                    this.anchor = this.focused ?? name;
                }
                this.selectRange(name);
            } else if (ctrl) {
                this.focused = name;
                this.updateSelection();
            } else {
                this.selectOnly(name);
            }
            this.scrollToFocused();
        };
        const pageRows = Math.max(
            1,
            Math.floor(this.listBody.clientHeight / 28) - 1
        );

        let handled = true;
        if (event.altKey && key == "ArrowLeft") {
            this.goHistory(-1);
        } else if (event.altKey && key == "ArrowRight") {
            this.goHistory(1);
        } else if (
            (event.altKey && key == "ArrowUp") ||
            (key == "Backspace" && !ctrl)
        ) {
            this.goUp();
        } else if (key == "ArrowDown") {
            moveTo(index + 1);
        } else if (key == "ArrowUp") {
            moveTo(index == -1 ? names.length - 1 : index - 1);
        } else if (key == "Home") {
            moveTo(0);
        } else if (key == "End") {
            moveTo(names.length - 1);
        } else if (key == "PageDown") {
            moveTo(index + pageRows);
        } else if (key == "PageUp") {
            moveTo(index - pageRows);
        } else if (key == " " && ctrl && this.focused) {
            this.toggleSelected(this.focused);
        } else if (key == "Enter") {
            const entries = this.getSelectedEntries();
            if (entries.length == 1) {
                this.open(entries[0]);
            } else if (entries.length > 1) {
                const files = entries.filter(entry => !entry.isFolder);
                if (files.length > 0) {
                    this.addToHistory(files.map(entry => this.toItem(entry)));
                }
            }
        } else if (key == "Delete") {
            this.deleteItems(this.getSelectedItems());
        } else if (key == "F2") {
            this.startRename();
        } else if (key == "F5") {
            this.refresh();
        } else if (key == "Escape") {
            if (this.selected.size > 0) {
                this.selected.clear();
                this.updateSelection();
            } else {
                handled = false;
            }
        } else if (ctrl && event.shiftKey && key.toLowerCase() == "n") {
            this.startNewFolder();
        } else if (ctrl && key.toLowerCase() == "a") {
            this.selectAll();
        } else if (ctrl && key.toLowerCase() == "c") {
            this.setClipboard(this.getSelectedItems(), false);
        } else if (ctrl && key.toLowerCase() == "x") {
            if (this.canChange) {
                this.setClipboard(this.getSelectedItems(), true);
            }
        } else if (ctrl && key.toLowerCase() == "v") {
            this.paste(this.folder);
        } else if (key.length == 1 && !ctrl && !event.altKey && key != " ") {
            this.typeAheadSelect(key);
        } else {
            handled = false;
        }
        if (handled) {
            event.preventDefault();
            event.stopPropagation();
        }
    }

    private typeAheadSelect(key: string) {
        const now = performance.now();
        if (now - this.typeAheadTime > TYPE_AHEAD_RESET) {
            this.typeAhead = "";
        }
        this.typeAheadTime = now;
        this.typeAhead += key.toLowerCase();
        const entry = this.shown.find(entry =>
            entry.name.toLowerCase().startsWith(this.typeAhead)
        );
        if (entry) {
            this.selectOnly(entry.name);
            this.scrollToFocused();
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // the drag of items

    private onDragPointerMove = (event: PointerEvent) => {
        const drag = this.drag;
        if (!drag || event.pointerId != drag.pointerId) {
            return;
        }
        if (!drag.started) {
            if (
                Math.hypot(
                    event.clientX - drag.startX,
                    event.clientY - drag.startY
                ) < DRAG_THRESHOLD ||
                drag.items.length == 0
            ) {
                return;
            }
            drag.started = true;
            drag.ghost = h("div", {
                className: "EezStudio_BB3Plus_FilesDragGhost"
            });
            document.body.append(drag.ghost);
            try {
                this.listBody.setPointerCapture(drag.pointerId);
            } catch (err) {}
        }
        drag.copy = event.ctrlKey || event.metaKey;
        drag.x = event.clientX;
        drag.y = event.clientY;
        this.updateDrag();
    };

    private onDragPointerUp = (event: PointerEvent) => {
        const drag = this.drag;
        if (!drag || event.pointerId != drag.pointerId) {
            return;
        }
        if (!drag.started) {
            if (drag.toggleOnClick != undefined) {
                this.toggleSelected(drag.toggleOnClick);
            } else if (drag.selectOnClick != undefined) {
                this.selectOnly(drag.selectOnClick);
            }
            this.endDrag();
            return;
        }
        const { items, target, copy, prepare } = drag;
        this.endDrag();
        if (prepare) {
            notification.info(
                "The files were not ready for the drag yet: keep the mouse button pressed until the drag starts, or use Download."
            );
            return;
        }
        if (target != undefined) {
            this.transferItems(items, target, !copy);
        }
    };

    private onDragCancel = (event: PointerEvent) => {
        if (this.drag && event.pointerId == this.drag.pointerId) {
            this.endDrag();
        }
    };

    private onDragKey = (event: KeyboardEvent) => {
        const drag = this.drag;
        if (!drag) {
            return;
        }
        if (event.key == "Escape" && event.type == "keydown") {
            event.preventDefault();
            event.stopPropagation();
            this.endDrag();
            return;
        }
        if (event.key == "Control" || event.key == "Meta") {
            drag.copy = event.type == "keydown";
            if (drag.started) {
                this.updateDrag();
            }
        }
    };

    // the drop target under the pointer, the ghost; out of the window the
    // native drag is prepared
    private updateDrag() {
        const drag = this.drag!;
        const { x, y } = drag;
        const outside =
            x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight;

        if (outside) {
            this.setDragTarget(undefined);
            setVisible(drag.ghost!, false);
            if (!drag.prepare) {
                this.prepareNativeDrag(drag);
            }
            return;
        }
        if (drag.prepare) {
            // back in the window
            drag.prepare.cancelled = true;
            drag.prepare = undefined;
        }

        let target: string | undefined;
        const element = document.elementFromPoint(x, y) as HTMLElement | null;
        const dropElement = element?.closest?.("[data-drop-folder]");
        if (dropElement && this.element.contains(dropElement)) {
            target = dropElement.getAttribute("data-drop-folder") ?? undefined;
            if (target != undefined && !this.canDropOn(drag, target)) {
                target = undefined;
            }
        }
        this.setDragTarget(target);
        drag.target = target;

        const ghost = drag.ghost!;
        setVisible(ghost, true);
        ghost.style.left = `${x + 14}px`;
        ghost.style.top = `${y + 16}px`;
        const icon =
            drag.items.length == 1
                ? getEntryIcon(drag.items[0].entry).icon
                : ICONS.file;
        const action =
            target != undefined
                ? `${drag.copy ? "Copy" : "Move"} to ${
                      target == "/" ? "BB3+" : getBaseName(target)
                  }`
                : "Drag out of the window to download";
        ghost.replaceChildren(
            h("span", { className: "icon" }, svgIcon(icon, 16)),
            h(
                "span",
                { className: "label" },
                drag.items.length == 1
                    ? drag.items[0].entry.name
                    : `${drag.items.length} items`
            ),
            h(
                "span",
                {
                    className: "action" + (target != undefined ? " drop" : "")
                },
                action
            )
        );
    }

    private canDropOn(drag: ItemDrag, folder: string) {
        if (!this.canChange) {
            return false;
        }
        for (const item of drag.items) {
            if (item.entry.isFolder && isPathInside(folder, item.path)) {
                return false;
            }
        }
        // a move into the folder the items are in does nothing
        if (
            !drag.copy &&
            drag.items.every(item => getParentPath(item.path) == folder)
        ) {
            return false;
        }
        return true;
    }

    private setDragTarget(folder: string | undefined) {
        for (const element of Array.from(
            this.element.querySelectorAll(".drop-target")
        )) {
            element.classList.remove("drop-target");
        }
        if (folder != undefined) {
            for (const element of Array.from(
                this.element.querySelectorAll<HTMLElement>("[data-drop-folder]")
            )) {
                if (element.getAttribute("data-drop-folder") == folder) {
                    element.classList.add("drop-target");
                }
            }
        }
    }

    // The items downloaded to a temporary folder; then, if the pointer is
    // still out of the window, the native drag of those files.
    private async prepareNativeDrag(drag: ItemDrag) {
        const prepare = { cancelled: false };
        drag.prepare = prepare;
        let paths: string[] | undefined;
        try {
            paths = await this.files.prepareDrag(
                drag.items,
                () => prepare.cancelled
            );
        } catch (err) {
            if (this.drag == drag) {
                this.endDrag();
            }
            notification.error(getErrorMessage(err));
            return;
        }
        if (!paths || prepare.cancelled || this.drag != drag) {
            return;
        }
        const icon = createDragIcon(drag.items);
        this.endDrag();
        ipcRenderer.send(START_DRAG_CHANNEL, paths, icon);
    }

    private endDrag() {
        const drag = this.drag;
        if (!drag) {
            return;
        }
        this.drag = undefined;
        if (drag.prepare) {
            drag.prepare.cancelled = true;
        }
        drag.ghost?.remove();
        try {
            if (this.listBody.hasPointerCapture(drag.pointerId)) {
                this.listBody.releasePointerCapture(drag.pointerId);
            }
        } catch (err) {}
        this.setDragTarget(undefined);
        window.removeEventListener("pointermove", this.onDragPointerMove, true);
        window.removeEventListener("pointerup", this.onDragPointerUp, true);
        window.removeEventListener("pointercancel", this.onDragCancel, true);
        window.removeEventListener("keydown", this.onDragKey, true);
        window.removeEventListener("keyup", this.onDragKey, true);
    }

    ////////////////////////////////////////////////////////////////////////////
    // files dropped from the computer (HTML drag and drop)

    private initExternalDrop() {
        const isFileDrag = (event: DragEvent) =>
            !!event.dataTransfer &&
            Array.from(event.dataTransfer.types).includes("Files");

        const getTarget = (event: DragEvent) => {
            const element = (event.target as HTMLElement | null)?.closest?.(
                "[data-drop-folder]"
            );
            return element && this.element.contains(element)
                ? (element.getAttribute("data-drop-folder") ?? undefined)
                : undefined;
        };

        this.element.addEventListener("dragover", event => {
            if (!isFileDrag(event)) {
                return;
            }
            const target = this.canChange ? getTarget(event) : undefined;
            event.preventDefault();
            event.dataTransfer!.dropEffect =
                target != undefined ? "copy" : "none";
            if (target != this.externalTarget) {
                this.externalTarget = target;
                this.setDragTarget(target);
            }
        });

        this.element.addEventListener("dragleave", event => {
            const related = event.relatedTarget as Node | null;
            if (!related || !this.element.contains(related)) {
                this.externalTarget = undefined;
                this.setDragTarget(undefined);
            }
        });

        this.element.addEventListener("drop", event => {
            if (!isFileDrag(event)) {
                return;
            }
            event.preventDefault();
            // not the drop of the files to the extensions (home/drag-and-drop)
            event.stopPropagation();
            const target = getTarget(event);
            this.externalTarget = undefined;
            this.setDragTarget(undefined);
            if (target == undefined || !this.canChange) {
                return;
            }
            const localPaths = Array.from(event.dataTransfer!.files)
                .map(file => webUtils.getPathForFile(file))
                .filter(localPath => !!localPath);
            // a drag out of this window that came back: the files are
            // already on BB3+
            if (
                localPaths.length == 0 ||
                localPaths.every(localPath => this.files.isDragPath(localPath))
            ) {
                return;
            }
            this.uploadPaths(localPaths, target);
        });
    }

    ////////////////////////////////////////////////////////////////////////////
    // the width of the folder tree

    private get isTreeShown() {
        return this.bb3PlusInstrument.settings.filesTreeWidth > 0;
    }

    private applyTreeWidth() {
        const width = this.bb3PlusInstrument.settings.filesTreeWidth;
        setVisible(this.treeCard, width > 0);
        setVisible(this.splitter, width > 0);
        this.treeCard.style.width = `${width}px`;
        setClass(this.treeButton, "active", width > 0);
    }

    private setTreeWidth(width: number) {
        this.bb3PlusInstrument.setFilesSettings({ filesTreeWidth: width });
        this.applyTreeWidth();
    }

    private initSplitter() {
        this.splitter.addEventListener("pointerdown", event => {
            if (event.button != 0) {
                return;
            }
            event.preventDefault();
            const startX = event.clientX;
            const startWidth = this.treeCard.offsetWidth;
            this.splitter.setPointerCapture(event.pointerId);
            setClass(this.splitter, "active", true);
            const onMove = (moveEvent: PointerEvent) => {
                const width = Math.round(
                    Math.max(
                        FILES_TREE_MIN_WIDTH,
                        Math.min(
                            FILES_TREE_MAX_WIDTH,
                            startWidth + moveEvent.clientX - startX
                        )
                    )
                );
                this.treeCard.style.width = `${width}px`;
            };
            const onUp = () => {
                this.splitter.removeEventListener("pointermove", onMove);
                this.splitter.removeEventListener("pointerup", onUp);
                this.splitter.removeEventListener("pointercancel", onUp);
                setClass(this.splitter, "active", false);
                this.setTreeWidth(this.treeCard.offsetWidth);
            };
            this.splitter.addEventListener("pointermove", onMove);
            this.splitter.addEventListener("pointerup", onUp);
            this.splitter.addEventListener("pointercancel", onUp);
        });
        this.splitter.addEventListener("dblclick", () =>
            this.setTreeWidth(FILES_TREE_DEFAULT_WIDTH)
        );
    }
}
