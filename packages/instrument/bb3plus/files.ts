// The files of the BB3+ storage over the push port with the MMEMory commands
// (eez-bb3plus-firmware/src/bb3/scpi/subsystems/mmem.cpp): the quick
// operations (list, new folder, rename) and the jobs, one at a time, with
// their progress: the transfers between the computer and BB3+, copy, move,
// delete.
// Download is BB3+ -> computer (MMEMory:UPLoad?), upload is computer -> BB3+
// (MMEMory:DOWNload), as the user sees them.
// No React or mobx, the Files view listens for the "files" change.

import fs from "fs";
import os from "os";
import path from "path";

import type {
    BB3PlusInstrument,
    ScpiDataResult
} from "instrument/bb3plus/BB3PlusInstrument";
import {
    FileEntry,
    parseCatalog,
    parseStorageInfo,
    joinPath,
    getParentPath,
    getBaseName,
    isPathInside,
    quoteParameter,
    ArbitraryBlockReader
} from "instrument/bb3plus/files-model";
import {
    formatHistoryTime,
    parseScpiValues
} from "instrument/bb3plus/history-data";

// the bytes of a MMEMory:DOWNload:DATA block: the SCPI input buffer of BB3+
// has 5000 bytes for the whole command line
const UPLOAD_BLOCK_SIZE = 4096;
// the blocks sent before the answer of the first one
const UPLOAD_WINDOW = 8;
// a downloaded file is written to the disk in pieces of this size
const WRITE_BUFFER_SIZE = 1024 * 1024;
// the jobs finished are kept in the list this long (ms), the failed ones
// until they are cleared
const DONE_JOB_KEEP_TIME = 8000;
// the temporary folders of the drags out of the window are removed after
// this time (ms): the drop has copied or moved the files
const DRAG_FOLDER_KEEP_TIME = 10 * 60 * 1000;

// The export of the field history: the folder of its temporary file, how
// often its progress is asked for (ms), and the largest file: with the
// shortest period of the samples larger, it has longer rows.
const EXPORT_FOLDER = "/Recordings";
const EXPORT_POLL_INTERVAL = 200;
const MAX_EXPORT_SIZE = 256 * 1024 * 1024;
// the shortest rows (SENSe:HISTory:EXPort)
const MIN_EXPORT_PERIOD = 1e-6;

// the SCPI errors of the MMEMory commands as the user reads them
const ERROR_TEXTS: { [code: number]: string } = {
    [-1]: "BB3+ is not connected",
    [-250]: "Mass storage error (a folder that is not empty can't be removed)",
    [-256]: "File or folder not found",
    [-257]: "File name error",
    [-258]: "The storage is locked",
    [-259]: "The transfer was aborted on BB3+"
};

// the same of SENSe:HISTory:EXPort
const EXPORT_ERROR_TEXTS: { [code: number]: string } = {
    [-113]: "this firmware of BB3+ can't do it",
    [-200]: "BB3+ exports another time range now",
    [-223]: "too many channels (a file has at most 32, each input of a bit field is one)",
    [-224]: "a field is not in the history",
    [-250]: "mass storage error",
    [-254]: "the storage is full"
};

// the values of the fields in the time range (UTC, seconds)
export interface HistoryExportRequest {
    from: number;
    to: number;
    fields: { source: string; name: string }[];
    // bytes of a row of the file
    rowSize: number;
    // all of this recording, instead of the time and the fields (they are the
    // ones of the recording)
    recordingId?: number;
}

export interface HistoryExportResult {
    // a DLOG file, its seconds per row
    data: Buffer;
    period: number;
    // longer than the ones of the samples, the file would be too large
    isReduced: boolean;
}

export class FileOperationError extends Error {
    constructor(
        message: string,
        public code?: number
    ) {
        super(message);
    }
}

function scpiError(errors: number[], what: string) {
    const code = errors[0];
    const text = ERROR_TEXTS[code] ?? `SCPI error ${code}`;
    return new FileOperationError(`${what}: ${text}`, code);
}

function checkResult(result: ScpiDataResult, what: string) {
    if (result.errors.length > 0) {
        throw scpiError(result.errors, what);
    }
    if (result.closed) {
        throw new FileOperationError(
            `${what}: the connection to BB3+ was closed`,
            -1
        );
    }
}

// what to do with a file or a folder that is already there: replace it
// (the folders are merged), skip it, or a copy with another name (a paste
// into the same folder)
export type ConflictPolicy = "replace" | "skip";

export type FileJobKind =
    | "download"
    | "upload"
    | "copy"
    | "move"
    | "delete"
    | "read";

export type FileJobState =
    | "queued"
    | "running"
    | "done"
    | "failed"
    | "cancelled";

// An item of a job: a BB3+ path, or a local path for an upload.
export class FileJob {
    state: FileJobState = "queued";
    error: string | undefined;
    // the file or folder now
    detail = "";
    totalBytes = 0;
    doneBytes = 0;
    totalItems = 0;
    doneItems = 0;
    startTime = 0;
    endTime = 0;
    cancelRequested = false;
    // resolved when it is finished
    finishedPromise: Promise<void>;
    resolveFinished!: () => void;

    constructor(
        public id: number,
        public kind: FileJobKind,
        // "Uploading 3 items to /Recordings"
        public title: string,
        public run: (job: FileJob) => Promise<void>,
        // the BB3+ folders it changes
        public changedFolders: string[]
    ) {
        this.finishedPromise = new Promise<void>(resolve => {
            this.resolveFinished = resolve;
        });
    }

    get finished() {
        return (
            this.state == "done" ||
            this.state == "failed" ||
            this.state == "cancelled"
        );
    }

    // bytes per second while it runs
    get speed() {
        const time = (performance.now() - this.startTime) / 1000;
        return time > 0.5 ? this.doneBytes / time : 0;
    }

    checkCancelled() {
        if (this.cancelRequested) {
            throw new FileOperationError("Cancelled");
        }
    }
}

// a BB3+ item of a job: the path and its catalog entry
export interface FileItem {
    path: string;
    entry: FileEntry;
}

export class BB3PlusFiles {
    jobs: FileJob[] = [];

    // the change number of each folder: a view loaded a folder at a change
    // number, it loads it again when its number is greater
    changeNumber = 0;
    private folderChanges = new Map<string, number>();

    // cut or copied items (Ctrl+X, Ctrl+C), pasted with Ctrl+V
    clipboard: { items: FileItem[]; cut: boolean } | undefined;

    // the files downloaded for a drag out of the window, by the BB3+ path:
    // the local file is used again if the entry didn't change
    private dragCache = new Map<
        string,
        { localPath: string; size: number; modified: string }
    >();
    private dragRoot: string;
    private dragCounter = 0;

    private nextJobId = 1;
    private running: FileJob | undefined;
    private removeTimer: any;
    private progressTimer: any;
    private terminated = false;

    constructor(
        private bb3PlusInstrument: BB3PlusInstrument,
        private emit: () => void
    ) {
        this.dragRoot = path.join(
            os.tmpdir(),
            "eez-studio-bb3plus-drag",
            `${process.pid}-${bb3PlusInstrument.instrument.id}`
        );
    }

    terminate() {
        this.terminated = true;
        for (const job of this.jobs) {
            job.cancelRequested = true;
        }
        if (this.removeTimer) {
            clearTimeout(this.removeTimer);
            this.removeTimer = undefined;
        }
        if (this.progressTimer) {
            clearTimeout(this.progressTimer);
            this.progressTimer = undefined;
        }
        try {
            fs.rmSync(this.dragRoot, { recursive: true, force: true });
        } catch (err) {}
    }

    get connected() {
        return this.bb3PlusInstrument.isPushConnected;
    }

    ////////////////////////////////////////////////////////////////////////////
    // changes

    // the folder changed (its entries), the views show it again
    folderChanged(folder: string) {
        this.folderChanges.set(folder, ++this.changeNumber);
    }

    getFolderChange(folder: string) {
        return this.folderChanges.get(folder) ?? 0;
    }

    // after a reconnect everything can be different
    allChanged() {
        this.folderChanges.clear();
        this.changeNumber++;
        this.dragCache.clear();
    }

    private changed() {
        if (!this.terminated) {
            this.emit();
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // the commands

    private async command(command: string, what: string) {
        const result = await this.bb3PlusInstrument.sendData(
            Buffer.from(command + "\n")
        );
        checkResult(result, what);
        return result.output.toString("utf8");
    }

    async catalog(folder: string): Promise<FileEntry[]> {
        const output = await this.command(
            `MMEMory:CATalog? ${quoteParameter(folder)}`,
            `Listing ${folder}`
        );
        return parseCatalog(output);
    }

    // the catalog of a folder that may not exist yet: empty then
    private async catalogIfExists(folder: string) {
        try {
            return await this.catalog(folder);
        } catch (err) {
            if (err instanceof FileOperationError && err.code == -256) {
                return [];
            }
            throw err;
        }
    }

    async getStorageInfo() {
        const output = await this.command(
            "MMEMory:INFOrmation?",
            "Storage information"
        );
        return parseStorageInfo(output);
    }

    async isLocked() {
        const output = await this.command("MMEMory:LOCK?", "Storage lock");
        return output.trim() == "1";
    }

    async makeFolder(folderPath: string) {
        await this.command(
            `MMEMory:MDIRectory ${quoteParameter(folderPath)}`,
            `Creating ${folderPath}`
        );
        this.folderChanged(getParentPath(folderPath));
        this.changed();
    }

    async rename(itemPath: string, newName: string) {
        const newPath = joinPath(getParentPath(itemPath), newName);
        await this.command(
            `MMEMory:MOVE ${quoteParameter(itemPath)},${quoteParameter(newPath)}`,
            `Renaming ${itemPath}`
        );
        this.folderChanged(getParentPath(itemPath));
        this.folderChanged(itemPath);
        this.changed();
        return newPath;
    }

    private async moveItem(source: string, destination: string) {
        await this.command(
            `MMEMory:MOVE ${quoteParameter(source)},${quoteParameter(destination)}`,
            `Moving ${source}`
        );
    }

    private async copyFile(source: string, destination: string) {
        await this.command(
            `MMEMory:COPY ${quoteParameter(source)},${quoteParameter(destination)}`,
            `Copying ${source}`
        );
    }

    private async deleteFile(filePath: string) {
        await this.command(
            `MMEMory:DELete ${quoteParameter(filePath)}`,
            `Deleting ${filePath}`
        );
    }

    private async removeFolder(folderPath: string) {
        await this.command(
            `MMEMory:RDIRectory ${quoteParameter(folderPath)}`,
            `Removing ${folderPath}`
        );
    }

    // the files of the items, with the files in the folders, and their bytes
    private async countItems(items: FileItem[]) {
        let files = 0;
        let bytes = 0;
        const visit = async (item: FileItem) => {
            if (item.entry.isFolder) {
                for (const entry of await this.catalog(item.path)) {
                    await visit({
                        path: joinPath(item.path, entry.name),
                        entry
                    });
                }
            } else {
                files++;
                bytes += item.entry.size;
            }
        };
        for (const item of items) {
            await visit(item);
        }
        return { files, bytes };
    }

    // The file into the sink, chunk by chunk (MMEMory:UPLoad?). listedSize is
    // its size in job.totalBytes, from the list: BB3+ sends the size it has
    // now, the debug log grows.
    private async readFile(
        job: FileJob,
        filePath: string,
        listedSize: number,
        onData: (data: Uint8Array) => void
    ) {
        let error: any;
        let sizeKnown = false;
        const reader = new ArbitraryBlockReader(
            data => {
                if (!sizeKnown) {
                    sizeKnown = true;
                    job.totalBytes += reader.length! - listedSize;
                }
                if (error || job.cancelRequested) {
                    return;
                }
                try {
                    onData(data);
                } catch (err) {
                    error = err;
                }
                job.doneBytes += data.length;
                this.progressChanged();
            },
            () => {}
        );
        const result = await this.bb3PlusInstrument.sendData(
            Buffer.from(`MMEMory:UPLoad? ${quoteParameter(filePath)}\n`),
            chunk => {
                if (!error) {
                    try {
                        reader.push(chunk);
                    } catch (err) {
                        error = err;
                    }
                }
            }
        );
        job.checkCancelled();
        checkResult(result, `Downloading ${filePath}`);
        if (error) {
            throw error;
        }
        if (!reader.done) {
            throw new FileOperationError(
                `Downloading ${filePath}: the file is not complete`
            );
        }
    }

    // the BB3+ file into a local file: written to "<name>.part", renamed
    // when complete
    private async downloadFile(
        job: FileJob,
        item: FileItem,
        localPath: string
    ) {
        const partPath = localPath + ".part";
        const fd = fs.openSync(partPath, "w");
        let buffers: Buffer[] = [];
        let buffered = 0;
        const flush = () => {
            if (buffered > 0) {
                fs.writeSync(fd, Buffer.concat(buffers, buffered));
                buffers = [];
                buffered = 0;
            }
        };
        let closed = false;
        try {
            await this.readFile(job, item.path, item.entry.size, data => {
                buffers.push(Buffer.from(data));
                buffered += data.length;
                if (buffered >= WRITE_BUFFER_SIZE) {
                    flush();
                }
            });
            flush();
            fs.closeSync(fd);
            closed = true;
            fs.renameSync(partPath, localPath);
        } catch (err) {
            if (!closed) {
                fs.closeSync(fd);
            }
            fs.rmSync(partPath, { force: true });
            throw err;
        }
    }

    // the local file into the BB3+ file (MMEMory:DOWNload): the blocks are
    // sent UPLOAD_WINDOW ahead of their answers
    private async uploadFile(
        job: FileJob,
        localPath: string,
        filePath: string
    ) {
        const fd = fs.openSync(localPath, "r");
        let started = false;
        try {
            const size = fs.fstatSync(fd).size;
            await this.command(
                `MMEMory:DOWNload:FNAMe ${quoteParameter(filePath)}`,
                `Uploading ${filePath}`
            );
            await this.command(
                `MMEMory:DOWNload:SIZE ${size}`,
                `Uploading ${filePath}`
            );
            started = true;

            const sent: { promise: Promise<ScpiDataResult>; size: number }[] =
                [];
            const takeAnswer = async () => {
                const block = sent.shift()!;
                checkResult(await block.promise, `Uploading ${filePath}`);
                job.doneBytes += block.size;
                this.progressChanged();
            };

            const buffer = Buffer.alloc(UPLOAD_BLOCK_SIZE);
            let offset = 0;
            // an empty file is one empty block, the first block creates the
            // file
            do {
                job.checkCancelled();
                const n = fs.readSync(fd, buffer, 0, UPLOAD_BLOCK_SIZE, offset);
                const length = String(n);
                const data = Buffer.concat([
                    Buffer.from(
                        `MMEMory:DOWNload:DATA #${length.length}${length}`
                    ),
                    buffer.subarray(0, n),
                    Buffer.from("\n")
                ]);
                sent.push({
                    promise: this.bb3PlusInstrument.sendData(data),
                    size: n
                });
                offset += n;
                if (sent.length >= UPLOAD_WINDOW) {
                    await takeAnswer();
                }
                if (n == 0) {
                    break;
                }
            } while (offset < size);
            while (sent.length > 0) {
                await takeAnswer();
            }

            // finishes the download
            await this.command(
                'MMEMory:DOWNload:FNAMe ""',
                `Uploading ${filePath}`
            );
        } catch (err) {
            if (started) {
                // the part written is deleted
                await this.bb3PlusInstrument.sendData(
                    Buffer.from("MMEMory:DOWNload:ABORt\n")
                );
            }
            throw err;
        } finally {
            fs.closeSync(fd);
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // the jobs

    private addJob(
        kind: FileJobKind,
        title: string,
        changedFolders: string[],
        run: (job: FileJob) => Promise<void>
    ) {
        const job = new FileJob(
            this.nextJobId++,
            kind,
            title,
            run,
            changedFolders
        );
        this.jobs.push(job);
        this.changed();
        this.runNextJob();
        return job;
    }

    cancelJob(job: FileJob) {
        if (job.state == "queued") {
            job.state = "cancelled";
            job.endTime = performance.now();
            job.resolveFinished();
            this.scheduleRemove();
            this.changed();
        } else if (job.state == "running") {
            job.cancelRequested = true;
            this.changed();
        }
    }

    // the jobs finished
    clearJobs() {
        this.jobs = this.jobs.filter(job => !job.finished);
        this.changed();
    }

    // a job finished, e.g. one that failed
    removeJob(job: FileJob) {
        if (job.finished) {
            this.jobs = this.jobs.filter(other => other != job);
            this.changed();
        }
    }

    private async runNextJob() {
        if (this.running || this.terminated) {
            return;
        }
        const job = this.jobs.find(job => job.state == "queued");
        if (!job) {
            return;
        }
        this.running = job;
        job.state = "running";
        job.startTime = performance.now();
        this.changed();
        try {
            await job.run(job);
            job.state = job.cancelRequested ? "cancelled" : "done";
        } catch (err) {
            if (job.cancelRequested) {
                job.state = "cancelled";
            } else {
                job.state = "failed";
                job.error = err instanceof Error ? err.message : String(err);
            }
        }
        job.endTime = performance.now();
        job.detail = "";
        for (const folder of job.changedFolders) {
            this.folderChanged(folder);
        }
        this.running = undefined;
        job.resolveFinished();
        this.scheduleRemove();
        this.changed();
        this.runNextJob();
    }

    // the jobs done or cancelled go away after a while, the failed ones stay
    private scheduleRemove() {
        if (this.removeTimer) {
            return;
        }
        const check = () => {
            this.removeTimer = undefined;
            const now = performance.now();
            const jobs = this.jobs.filter(
                job =>
                    !(
                        (job.state == "done" || job.state == "cancelled") &&
                        now - job.endTime >= DONE_JOB_KEEP_TIME
                    )
            );
            if (jobs.length != this.jobs.length) {
                this.jobs = jobs;
                this.changed();
            }
            if (
                this.jobs.some(
                    job => job.state == "done" || job.state == "cancelled"
                )
            ) {
                this.removeTimer = setTimeout(check, 1000);
            }
        };
        this.removeTimer = setTimeout(check, 1000);
    }

    // at most a few progress changes a second
    private progressChanged() {
        if (!this.progressTimer) {
            this.progressTimer = setTimeout(() => {
                this.progressTimer = undefined;
                this.changed();
            }, 100);
        }
    }

    private setDetail(job: FileJob, detail: string) {
        job.detail = detail;
        this.progressChanged();
    }

    // the BB3+ items into the local folder (folders with all in them)
    download(items: FileItem[], localFolder: string, policy: ConflictPolicy) {
        return this.addJob(
            "download",
            `Downloading ${describeItems(items)} to ${localFolder}`,
            [],
            async job => {
                const count = await this.countItems(items);
                job.totalItems = count.files;
                job.totalBytes = count.bytes;
                this.changed();
                for (const item of items) {
                    await this.downloadItem(job, item, localFolder, policy);
                }
            }
        );
    }

    // the BB3+ file into the local file (Save as)
    downloadAs(item: FileItem, localPath: string) {
        return this.addJob(
            "download",
            `Downloading "${item.entry.name}" to ${localPath}`,
            [],
            async job => {
                job.totalItems = 1;
                job.totalBytes = item.entry.size;
                this.setDetail(job, item.path);
                await this.downloadFile(job, item, localPath);
                job.doneItems = 1;
            }
        );
    }

    private async downloadItem(
        job: FileJob,
        item: FileItem,
        localFolder: string,
        policy: ConflictPolicy
    ) {
        job.checkCancelled();
        const localPath = path.join(localFolder, item.entry.name);
        if (item.entry.isFolder) {
            fs.mkdirSync(localPath, { recursive: true });
            for (const entry of await this.catalog(item.path)) {
                await this.downloadItem(
                    job,
                    { path: joinPath(item.path, entry.name), entry },
                    localPath,
                    policy
                );
            }
            return;
        }
        if (fs.existsSync(localPath) && policy == "skip") {
            job.doneBytes += item.entry.size;
        } else {
            this.setDetail(job, item.path);
            await this.downloadFile(job, item, localPath);
        }
        job.doneItems++;
        this.progressChanged();
    }

    // The local files and folders into the BB3+ folder. A file or folder
    // that is there: policy (the folders are merged).
    upload(localPaths: string[], folder: string, policy: ConflictPolicy) {
        return this.addJob(
            "upload",
            `Uploading ${describeLocalPaths(localPaths)} to ${folder}`,
            [folder],
            async job => {
                const count = countLocal(localPaths);
                job.totalItems = count.files;
                job.totalBytes = count.bytes;
                this.changed();
                const existing = new Set(
                    (await this.catalogIfExists(folder)).map(
                        entry => entry.name
                    )
                );
                for (const localPath of localPaths) {
                    await this.uploadItem(
                        job,
                        localPath,
                        folder,
                        existing,
                        policy
                    );
                }
            }
        );
    }

    private async uploadItem(
        job: FileJob,
        localPath: string,
        folder: string,
        existing: Set<string>,
        policy: ConflictPolicy
    ) {
        job.checkCancelled();
        const name = path.basename(localPath);
        const filePath = joinPath(folder, name);
        const stat = fs.statSync(localPath);
        if (stat.isDirectory()) {
            let entries: Set<string>;
            if (existing.has(name)) {
                entries = new Set(
                    (await this.catalogIfExists(filePath)).map(
                        entry => entry.name
                    )
                );
            } else {
                await this.command(
                    `MMEMory:MDIRectory ${quoteParameter(filePath)}`,
                    `Creating ${filePath}`
                );
                entries = new Set();
            }
            for (const child of fs.readdirSync(localPath)) {
                await this.uploadItem(
                    job,
                    path.join(localPath, child),
                    filePath,
                    entries,
                    policy
                );
            }
            return;
        }
        if (existing.has(name) && policy == "skip") {
            job.doneBytes += stat.size;
        } else {
            this.setDetail(job, localPath);
            await this.uploadFile(job, localPath, filePath);
        }
        job.doneItems++;
        this.progressChanged();
    }

    // The items copied (move: moved) into the folder. A name that is there:
    // a copy into the same folder gets a new name (newNames), else policy.
    transfer(
        items: FileItem[],
        folder: string,
        move: boolean,
        policy: ConflictPolicy,
        newNames?: Map<string, string>
    ) {
        for (const item of items) {
            if (item.entry.isFolder && isPathInside(folder, item.path)) {
                throw new FileOperationError(
                    `"${item.entry.name}" can't be ${
                        move ? "moved" : "copied"
                    } into itself`
                );
            }
        }
        const sourceFolders = Array.from(
            new Set(items.map(item => getParentPath(item.path)))
        );
        return this.addJob(
            move ? "move" : "copy",
            `${move ? "Moving" : "Copying"} ${describeItems(items)} to ${folder}`,
            move
                ? [folder, ...sourceFolders, ...items.map(item => item.path)]
                : [folder],
            async job => {
                if (!move) {
                    const count = await this.countItems(items);
                    job.totalItems = count.files;
                    job.totalBytes = count.bytes;
                } else {
                    job.totalItems = items.length;
                }
                this.changed();
                const existing = new Set(
                    (await this.catalog(folder)).map(entry => entry.name)
                );
                for (const item of items) {
                    const name = newNames?.get(item.path) ?? item.entry.name;
                    if (move) {
                        await this.moveInto(
                            job,
                            item,
                            folder,
                            name,
                            existing,
                            policy
                        );
                        job.doneItems++;
                        this.progressChanged();
                    } else {
                        await this.copyInto(
                            job,
                            item,
                            folder,
                            name,
                            existing,
                            policy
                        );
                    }
                }
            }
        );
    }

    private async copyInto(
        job: FileJob,
        item: FileItem,
        folder: string,
        name: string,
        existing: Set<string>,
        policy: ConflictPolicy
    ) {
        job.checkCancelled();
        const destination = joinPath(folder, name);
        if (item.entry.isFolder) {
            let entries: Set<string>;
            if (existing.has(name)) {
                if (policy == "skip") {
                    const count = await this.countItems([item]);
                    job.doneItems += count.files;
                    job.doneBytes += count.bytes;
                    return;
                }
                entries = new Set(
                    (await this.catalog(destination)).map(entry => entry.name)
                );
            } else {
                await this.command(
                    `MMEMory:MDIRectory ${quoteParameter(destination)}`,
                    `Creating ${destination}`
                );
                entries = new Set();
            }
            for (const entry of await this.catalog(item.path)) {
                await this.copyInto(
                    job,
                    { path: joinPath(item.path, entry.name), entry },
                    destination,
                    entry.name,
                    entries,
                    policy
                );
            }
            return;
        }
        if (!(existing.has(name) && policy == "skip")) {
            this.setDetail(job, item.path);
            await this.copyFile(item.path, destination);
        }
        job.doneBytes += item.entry.size;
        job.doneItems++;
        this.progressChanged();
    }

    private async moveInto(
        job: FileJob,
        item: FileItem,
        folder: string,
        name: string,
        existing: Set<string>,
        policy: ConflictPolicy
    ) {
        job.checkCancelled();
        const destination = joinPath(folder, name);
        this.setDetail(job, item.path);
        if (!existing.has(name)) {
            await this.moveItem(item.path, destination);
            return;
        }
        if (policy == "skip") {
            return;
        }
        if (!item.entry.isFolder) {
            // the file there is replaced
            await this.moveItem(item.path, destination);
            return;
        }
        // folders are merged: what is in it moved into the folder there,
        // then it is removed
        const entries = new Set(
            (await this.catalog(destination)).map(entry => entry.name)
        );
        for (const entry of await this.catalog(item.path)) {
            await this.moveInto(
                job,
                { path: joinPath(item.path, entry.name), entry },
                destination,
                entry.name,
                entries,
                policy
            );
        }
        await this.removeFolder(item.path);
    }

    // the items, the folders with all in them
    delete(items: FileItem[]) {
        return this.addJob(
            "delete",
            `Deleting ${describeItems(items)}`,
            [
                ...new Set(items.map(item => getParentPath(item.path))),
                ...items.map(item => item.path)
            ],
            async job => {
                job.totalItems = items.length;
                this.changed();
                for (const item of items) {
                    await this.deleteItem(job, item);
                    job.doneItems++;
                    this.progressChanged();
                }
            }
        );
    }

    private async deleteItem(job: FileJob, item: FileItem) {
        job.checkCancelled();
        this.setDetail(job, item.path);
        if (item.entry.isFolder) {
            for (const entry of await this.catalog(item.path)) {
                await this.deleteItem(job, {
                    path: joinPath(item.path, entry.name),
                    entry
                });
            }
            await this.removeFolder(item.path);
        } else {
            await this.deleteFile(item.path);
        }
    }

    // The DLOG file at the path; undefined if it was cancelled.
    readDlogFile(
        filePath: string,
        title: string,
        onProgress: (stage: "read", progress: number) => void
    ) {
        let result: Buffer | undefined;
        const job = this.addJob("read", title, [], async job => {
            const entry = (await this.catalog(getParentPath(filePath))).find(
                entry => entry.name == getBaseName(filePath)
            );
            if (entry && entry.size > MAX_EXPORT_SIZE) {
                throw new FileOperationError(
                    `${filePath} is too large for a DLOG chart`
                );
            }
            job.totalItems = 1;
            job.totalBytes = entry?.size ?? 0;
            result = await this.readWithProgress(job, filePath, onProgress);
            job.doneItems = 1;
        });
        return this.waitJob(job, () => result);
    }

    private async readWithProgress(
        job: FileJob,
        filePath: string,
        onProgress: (stage: "read", progress: number) => void
    ) {
        this.setDetail(job, filePath);
        const buffers: Buffer[] = [];
        await this.readFile(job, filePath, job.totalBytes, data => {
            buffers.push(Buffer.from(data));
            if (job.totalBytes > 0) {
                onProgress("read", job.doneBytes / job.totalBytes);
            }
        });
        return Buffer.concat(buffers);
    }

    // the result of the job, undefined if it was cancelled
    private waitJob<T>(job: FileJob, getResult: () => T | undefined) {
        const wait = async () => {
            await job.finishedPromise;
            if (job.state == "failed") {
                throw new FileOperationError(job.error ?? "Failed");
            }
            return job.state == "done" ? getResult() : undefined;
        };
        return { result: wait(), cancel: () => this.cancelJob(job) };
    }

    // The contents of a file, for the preview and the history: undefined
    // if the job was cancelled.
    async readContents(item: FileItem, title: string) {
        let result: Buffer | undefined;
        const job = this.addJob("read", title, [], async job => {
            job.totalItems = 1;
            job.totalBytes = item.entry.size;
            this.setDetail(job, item.path);
            const buffers: Buffer[] = [];
            await this.readFile(job, item.path, item.entry.size, data =>
                buffers.push(Buffer.from(data))
            );
            result = Buffer.concat(buffers);
            job.doneItems = 1;
        });
        await job.finishedPromise;
        if (job.state == "failed") {
            throw new FileOperationError(job.error ?? "Failed");
        }
        return job.state == "done" ? result : undefined;
    }

    // The field history, or a recording, as a DLOG file: BB3+ writes it into a
    // temporary file (SENSe:HISTory:EXPort), then it is read. The result is
    // undefined if the job was cancelled.
    exportHistory(
        request: HistoryExportRequest,
        // 0 - 1 of BB3+, then of the reading
        onProgress: (stage: "export" | "read", progress: number) => void
    ) {
        let result: HistoryExportResult | undefined;
        const job = this.addJob(
            "read",
            request.recordingId
                ? "Exporting a recording"
                : "Exporting the field history",
            [EXPORT_FOLDER],
            async job => {
                const now = new Date();
                const filePath = joinPath(
                    EXPORT_FOLDER,
                    `History-${now.toISOString().replace(/[^0-9]/g, "")}.dlog`
                );
                this.setDetail(job, "BB3+ writes the file");
                const minPeriod =
                    ((request.to - request.from) * request.rowSize) /
                    MAX_EXPORT_SIZE;
                let period: number | undefined;
                try {
                    period = await this.startHistoryExport(
                        request,
                        filePath,
                        0
                    );
                } catch (err) {
                    // larger than a file or the free space can be (or too
                    // many channels: again the same error)
                    if (
                        !(err instanceof FileOperationError) ||
                        (err.code != -223 && err.code != -254)
                    ) {
                        throw err;
                    }
                }
                const isReduced = period == undefined || period < minPeriod;
                if (period == undefined || isReduced) {
                    if (period != undefined) {
                        await this.command(
                            "SENSe:HISTory:EXPort:ABORt",
                            "Exporting"
                        );
                    }
                    period = await this.startHistoryExport(
                        request,
                        filePath,
                        getLongerPeriod(
                            Math.max(minPeriod, MIN_EXPORT_PERIOD)
                        )
                    );
                }

                await this.waitHistoryExport(job, progress =>
                    onProgress("export", progress)
                );
                try {
                    job.checkCancelled();
                    const entry = (await this.catalog(EXPORT_FOLDER)).find(
                        entry => entry.name == getBaseName(filePath)
                    );
                    job.totalItems = 1;
                    job.totalBytes = entry?.size ?? 0;
                    result = {
                        data: await this.readWithProgress(
                            job,
                            filePath,
                            onProgress
                        ),
                        period,
                        isReduced
                    };
                    job.doneItems = 1;
                } finally {
                    if (this.connected) {
                        await this.deleteFile(filePath);
                    }
                }
            }
        );
        return this.waitJob(job, () => result);
    }

    // period: 0 = of the samples; returns the period of the rows
    private async startHistoryExport(
        { from, to, fields, recordingId }: HistoryExportRequest,
        filePath: string,
        period: number
    ) {
        const { errors } = await this.bb3PlusInstrument.sendCommand(
            recordingId
                ? `SENSe:HISTory:RECording:EXPort ${recordingId},${quoteParameter(filePath)},${period}`
                : `SENSe:HISTory:EXPort ${[
                      formatHistoryTime(from),
                      formatHistoryTime(to),
                      quoteParameter(filePath),
                      period,
                      ...fields.flatMap(({ source, name }) => [
                          quoteParameter(source),
                          quoteParameter(name)
                      ])
                  ].join(",")}`
        );
        if (errors.length > 0) {
            const text = EXPORT_ERROR_TEXTS[errors[0]];
            throw text
                ? new FileOperationError(`Exporting: ${text}`, errors[0])
                : scpiError(errors, "Exporting");
        }
        return (await this.getHistoryExportStatus()).period;
    }

    private async getHistoryExportStatus() {
        const [state, progress, period] = parseScpiValues(
            await this.command("SENSe:HISTory:EXPort?", "Exporting")
        );
        return {
            state,
            progress: parseFloat(progress),
            period: parseFloat(period)
        };
    }

    // until BB3+ has written the file
    private async waitHistoryExport(
        job: FileJob,
        onProgress: (progress: number) => void
    ) {
        while (true) {
            const { state, progress } = await this.getHistoryExportStatus();
            if (state == "DONE") {
                return;
            }
            if (state != "RUNNING") {
                throw new FileOperationError(
                    state == "ABORTED"
                        ? "Exporting: it was aborted on BB3+"
                        : "Exporting: BB3+ couldn't write the file"
                );
            }
            if (job.cancelRequested) {
                await this.command("SENSe:HISTory:EXPort:ABORt", "Exporting");
                job.checkCancelled();
            }
            onProgress(progress);
            await new Promise(resolve =>
                setTimeout(resolve, EXPORT_POLL_INTERVAL)
            );
        }
    }

    ////////////////////////////////////////////////////////////////////////////
    // a drag out of the window

    // The items as local files and folders in a new temporary folder, for a
    // native drag: the paths when they are all there, undefined if it was
    // cancelled.
    async prepareDrag(
        items: FileItem[],
        isCancelled: () => boolean
    ): Promise<string[] | undefined> {
        this.removeOldDragFolders();
        const folder = path.join(this.dragRoot, String(++this.dragCounter));
        fs.mkdirSync(folder, { recursive: true });

        // the files already downloaded for an earlier drag
        const cached = (item: FileItem) => {
            const entry = this.dragCache.get(item.path);
            return entry &&
                entry.size == item.entry.size &&
                entry.modified == item.entry.modified &&
                fs.existsSync(entry.localPath) &&
                fs.statSync(entry.localPath).size == entry.size
                ? entry.localPath
                : undefined;
        };
        const missing = items.filter(
            item => item.entry.isFolder || !cached(item)
        );

        if (missing.length > 0) {
            const job = this.addJob(
                "download",
                `Preparing ${describeItems(missing)} for the drag`,
                [],
                async job => {
                    const count = await this.countItems(missing);
                    job.totalItems = count.files;
                    job.totalBytes = count.bytes;
                    this.changed();
                    for (const item of missing) {
                        if (isCancelled()) {
                            job.cancelRequested = true;
                        }
                        await this.downloadItem(job, item, folder, "replace");
                    }
                }
            );
            const timer = setInterval(() => {
                if (isCancelled()) {
                    this.cancelJob(job);
                }
            }, 50);
            try {
                await job.finishedPromise;
            } finally {
                clearInterval(timer);
            }
            if (job.state != "done") {
                if (job.state == "failed") {
                    throw new FileOperationError(job.error ?? "Failed");
                }
                return undefined;
            }
        }

        // The files dragged are copies of the cached files: a drop can move
        // them away. A file downloaded now is cached for the next drag.
        const paths: string[] = [];
        for (const item of items) {
            const localPath = path.join(folder, item.entry.name);
            if (!item.entry.isFolder) {
                const cachedPath = cached(item);
                if (cachedPath) {
                    fs.copyFileSync(cachedPath, localPath);
                } else {
                    const cachePath = path.join(
                        this.dragRoot,
                        "cache",
                        `${this.dragCounter}-${item.entry.name}`
                    );
                    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
                    fs.copyFileSync(localPath, cachePath);
                    const previous = this.dragCache.get(item.path);
                    if (previous) {
                        fs.rmSync(previous.localPath, { force: true });
                    }
                    this.dragCache.set(item.path, {
                        localPath: cachePath,
                        size: item.entry.size,
                        modified: item.entry.modified
                    });
                }
            }
            paths.push(localPath);
        }
        return paths;
    }

    // a path of a drag out of the window (a drop back into the view)
    isDragPath(localPath: string) {
        return localPath.startsWith(this.dragRoot + path.sep);
    }

    private removeOldDragFolders() {
        let names: string[];
        try {
            names = fs.readdirSync(this.dragRoot);
        } catch (err) {
            return;
        }
        const now = Date.now();
        for (const name of names) {
            if (name == "cache") {
                continue;
            }
            const folder = path.join(this.dragRoot, name);
            try {
                if (now - fs.statSync(folder).mtimeMs > DRAG_FOLDER_KEEP_TIME) {
                    fs.rmSync(folder, { recursive: true, force: true });
                }
            } catch (err) {}
        }
    }
}

// at least the period: 1, 2 or 5 times a power of 10
function getLongerPeriod(period: number) {
    const unit = Math.pow(10, Math.floor(Math.log10(period)));
    const factor = [1, 2, 5, 10].find(n => n * unit >= period) ?? 10;
    // (a power below 1 is not exact)
    return +(factor * unit).toPrecision(3);
}

// "a.txt", "3 items"
export function describeItems(items: { path: string }[]) {
    return items.length == 1
        ? `"${getBaseName(items[0].path)}"`
        : `${items.length} items`;
}

function describeLocalPaths(localPaths: string[]) {
    return localPaths.length == 1
        ? `"${path.basename(localPaths[0])}"`
        : `${localPaths.length} items`;
}

// the files of the local paths, with the files in the folders, and their
// bytes
function countLocal(localPaths: string[]) {
    let files = 0;
    let bytes = 0;
    const visit = (localPath: string) => {
        const stat = fs.statSync(localPath);
        if (stat.isDirectory()) {
            for (const child of fs.readdirSync(localPath)) {
                visit(path.join(localPath, child));
            }
        } else {
            files++;
            bytes += stat.size;
        }
    };
    for (const localPath of localPaths) {
        visit(localPath);
    }
    return { files, bytes };
}
