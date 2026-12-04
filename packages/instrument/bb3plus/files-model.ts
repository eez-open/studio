// The files of the BB3+ storage as the MMEMory commands give them
// (eez-bb3plus-cm5-firmware/src/bb3/scpi/subsystems/mmem.cpp): the entries
// of MMEMory:CATalog?, the paths, the names BB3+ accepts, the arbitrary
// block of MMEMory:UPLoad?.
// No imports, so Node runs it (tests/bb3plus/files-model.test.mjs).

// the type of an entry, as MMEMory:CATalog? names it
export type FileEntryType =
    | "FOLD"
    | "LIST"
    | "PROF"
    | "DLOG"
    | "IMG"
    | "MP"
    | "APP"
    | "HEX"
    | "BIN";

export interface FileEntry {
    name: string;
    type: FileEntryType;
    isFolder: boolean;
    // bytes, 0 for a folder
    size: number;
    // the time of the last change, BB3+ local time "2026-12-04T13:45:10",
    // "" if not known
    modified: string;
}

const ENTRY_TYPES = new Set<string>([
    "FOLD",
    "LIST",
    "PROF",
    "DLOG",
    "IMG",
    "MP",
    "APP",
    "HEX",
    "BIN"
]);

const MODIFIED_PATTERN = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)?$/;

// the longest path BB3+ accepts (MAX_PATH_LENGTH)
export const MAX_PATH_LENGTH = 255;

// The quoted strings of a SCPI response: "a","b""c" -> ["a", "b\"c"].
export function parseQuotedStrings(text: string): string[] {
    const result: string[] = [];
    let i = 0;
    const n = text.length;
    while (i < n) {
        const c = text[i];
        if (c == '"') {
            let value = "";
            i++;
            while (i < n) {
                if (text[i] == '"') {
                    if (text[i + 1] == '"') {
                        value += '"';
                        i += 2;
                        continue;
                    }
                    i++;
                    break;
                }
                value += text[i++];
            }
            result.push(value);
        } else {
            i++;
        }
    }
    return result;
}

// One entry of MMEMory:CATalog?: "<name>,<type>,<size>,<modified>". The name
// can have commas, so the fields are taken from the right; undefined if it
// isn't an entry.
export function parseCatalogEntry(text: string): FileEntry | undefined {
    const parts = text.split(",");
    if (parts.length < 4) {
        return undefined;
    }
    const modified = parts[parts.length - 1];
    const sizeText = parts[parts.length - 2];
    const type = parts[parts.length - 3];
    if (
        !MODIFIED_PATTERN.test(modified) ||
        !/^\d+$/.test(sizeText) ||
        !ENTRY_TYPES.has(type)
    ) {
        return undefined;
    }
    const name = parts.slice(0, parts.length - 3).join(",");
    if (!name) {
        return undefined;
    }
    return {
        name,
        type: type as FileEntryType,
        isFolder: type == "FOLD",
        size: type == "FOLD" ? 0 : parseInt(sizeText),
        modified
    };
}

// The entries of the MMEMory:CATalog? response (an empty folder gives one
// empty string).
export function parseCatalog(response: string): FileEntry[] {
    const entries: FileEntry[] = [];
    for (const text of parseQuotedStrings(response)) {
        const entry = parseCatalogEntry(text);
        if (entry) {
            entries.push(entry);
        }
    }
    return entries;
}

// "12345678 87654321" (MMEMory:INFOrmation?): the used and the free bytes
export function parseStorageInfo(
    response: string
): { used: number; free: number } | undefined {
    const values = response
        .split(/[\s,]+/)
        .filter(value => value != "")
        .map(value => Number(value));
    if (values.length < 2 || values.some(value => !isFinite(value))) {
        return undefined;
    }
    return { used: values[0], free: values[1] };
}

////////////////////////////////////////////////////////////////////////////////
// paths: absolute, "/" is the root, no "/" at the end

export function joinPath(folder: string, name: string) {
    return folder == "/" ? "/" + name : folder + "/" + name;
}

export function getParentPath(path: string) {
    const i = path.lastIndexOf("/");
    return i <= 0 ? "/" : path.substring(0, i);
}

export function getBaseName(path: string) {
    return path.substring(path.lastIndexOf("/") + 1);
}

// the folders from the root to the path: "/a/b" -> ["/", "/a", "/a/b"]
export function getPathChain(path: string) {
    const chain = ["/"];
    if (path == "/") {
        return chain;
    }
    let current = "";
    for (const name of path.substring(1).split("/")) {
        current += "/" + name;
        chain.push(current);
    }
    return chain;
}

// the path is the folder or in it
export function isPathInside(path: string, folder: string) {
    return (
        path == folder ||
        folder == "/" ||
        path.startsWith(folder.endsWith("/") ? folder : folder + "/")
    );
}

// a quoted string parameter of a SCPI command
export function quoteParameter(text: string) {
    return '"' + text.replace(/"/g, '""') + '"';
}

// The reason a name is not accepted, undefined if it is a valid file or
// folder name.
export function checkFileName(name: string): string | undefined {
    if (name.trim() == "") {
        return "Enter a name.";
    }
    if (/[\\/:*?"<>|]/.test(name)) {
        return 'A name cannot have any of the characters \\ / : * ? " < > |';
    }
    if (/[\x00-\x1f]/.test(name)) {
        return "A name cannot have control characters.";
    }
    if (name == "." || name == "..") {
        return "This name is not allowed.";
    }
    if (name != name.trim()) {
        return "A name cannot start or end with a space.";
    }
    return undefined;
}

// A name not in the names: "a.txt" -> "a - Copy.txt", "a - Copy (2).txt", ...
// (a folder keeps its dots).
export function getCopyName(
    name: string,
    isFolder: boolean,
    names: Set<string>
) {
    const dot = isFolder ? -1 : name.lastIndexOf(".");
    const base = dot > 0 ? name.substring(0, dot) : name;
    const ext = dot > 0 ? name.substring(dot) : "";
    for (let i = 1; ; i++) {
        const candidate = `${base} - Copy${i > 1 ? ` (${i})` : ""}${ext}`;
        if (!names.has(candidate)) {
            return candidate;
        }
    }
}

// the extension in lower case without the dot, "" if none
export function getExtension(name: string) {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.substring(dot + 1).toLowerCase() : "";
}

////////////////////////////////////////////////////////////////////////////////
// sorting and display

export type FileSortColumn = "name" | "size" | "type" | "modified";

const nameCollator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base"
});

export function compareNames(a: string, b: string) {
    return nameCollator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

// the folders first, then by the column (the name if equal)
export function sortEntries(
    entries: FileEntry[],
    column: FileSortColumn,
    descending: boolean
) {
    const sign = descending ? -1 : 1;
    return entries.slice().sort((a, b) => {
        if (a.isFolder != b.isFolder) {
            return a.isFolder ? -1 : 1;
        }
        let result = 0;
        if (column == "size") {
            result = a.size - b.size;
        } else if (column == "type") {
            result = compareNames(getTypeName(a), getTypeName(b));
        } else if (column == "modified") {
            result =
                a.modified < b.modified ? -1 : a.modified > b.modified ? 1 : 0;
        }
        return sign * (result || compareNames(a.name, b.name));
    });
}

const TYPE_NAMES: { [type in FileEntryType]: string } = {
    FOLD: "Folder",
    LIST: "List",
    PROF: "Profile",
    DLOG: "Data log",
    IMG: "Image",
    MP: "Python script",
    APP: "App script",
    HEX: "Firmware",
    BIN: "File"
};

// "Profile", or for a file BB3+ has no type for its extension: "TXT file"
export function getTypeName(entry: FileEntry) {
    if (entry.type == "BIN") {
        const ext = getExtension(entry.name);
        return ext ? `${ext.toUpperCase()} file` : "File";
    }
    return TYPE_NAMES[entry.type];
}

// 1 KB = 1024 bytes, as the file managers show them
export function formatSize(bytes: number) {
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    const units = ["KB", "MB", "GB", "TB"];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

// "2026-12-04 13:45", "" if not known
export function formatModified(modified: string) {
    return modified ? modified.substring(0, 16).replace("T", " ") : "";
}

////////////////////////////////////////////////////////////////////////////////
// MMEMory:UPLoad?

// The definite length arbitrary block of the response ("#<n><length><data>"),
// as it comes in pieces: the data goes to onData, then onEnd. The output before
// the block (e.g. "**ERROR" lines) is skipped.
export class ArbitraryBlockReader {
    // the bytes of the data, known after the header
    length: number | undefined;
    received = 0;
    done = false;
    private header = "";
    private headerStarted = false;
    private onData: (data: Uint8Array) => void;
    private onEnd: () => void;

    // no parameter properties, Node strips the types only
    constructor(onData: (data: Uint8Array) => void, onEnd: () => void) {
        this.onData = onData;
        this.onEnd = onEnd;
    }

    push(chunk: Uint8Array) {
        let offset = 0;
        while (offset < chunk.length && !this.done) {
            if (this.length == undefined) {
                const c = String.fromCharCode(chunk[offset++]);
                if (!this.headerStarted) {
                    if (c == "#") {
                        this.headerStarted = true;
                    }
                    continue;
                }
                this.header += c;
                const digits = parseInt(this.header[0]);
                if (!(digits > 0)) {
                    // "#0" (indefinite length) or not a block
                    throw new Error("Not a definite length block");
                }
                if (this.header.length == digits + 1) {
                    this.length = parseInt(this.header.substring(1));
                    if (!(this.length >= 0)) {
                        throw new Error("Not a definite length block");
                    }
                    if (this.length == 0) {
                        this.done = true;
                        this.onEnd();
                    }
                }
                continue;
            }
            const n = Math.min(
                chunk.length - offset,
                this.length - this.received
            );
            this.onData(chunk.subarray(offset, offset + n));
            this.received += n;
            offset += n;
            if (this.received == this.length) {
                this.done = true;
                this.onEnd();
            }
        }
    }
}

// the line feeds of the data: the push port executes the input line by line
// and sends FRAME_SCPI_DONE for each one
export function countLineFeeds(data: Uint8Array) {
    let count = 0;
    for (let i = 0; i < data.length; i++) {
        if (data[i] == 10) {
            count++;
        }
    }
    return count;
}
