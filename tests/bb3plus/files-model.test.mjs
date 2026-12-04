// Tests of the files of the BB3+ storage as the MMEMory commands give them
// (packages/instrument/bb3plus/files-model.ts, run as TypeScript by Node
// 23.6+):
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    parseQuotedStrings,
    parseCatalogEntry,
    parseCatalog,
    parseStorageInfo,
    joinPath,
    getParentPath,
    getBaseName,
    getPathChain,
    isPathInside,
    quoteParameter,
    checkFileName,
    getCopyName,
    sortEntries,
    getTypeName,
    formatSize,
    formatModified,
    ArbitraryBlockReader,
    countLineFeeds
} from "../../packages/instrument/bb3plus/files-model.ts";

test("files: the quoted strings of a response", () => {
    assert.deepEqual(parseQuotedStrings('"a","b"'), ["a", "b"]);
    assert.deepEqual(parseQuotedStrings('"a ""b"" c"'), ['a "b" c']);
    assert.deepEqual(parseQuotedStrings('""'), [""]);
    assert.deepEqual(parseQuotedStrings(""), []);
    assert.deepEqual(parseQuotedStrings('"x,y"\r\n'), ["x,y"]);
});

test("files: a catalog entry, the name can have commas", () => {
    assert.deepEqual(
        parseCatalogEntry("a.dlog,DLOG,1234,2026-12-04T13:45:10"),
        {
            name: "a.dlog",
            type: "DLOG",
            isFolder: false,
            size: 1234,
            modified: "2026-12-04T13:45:10"
        }
    );
    assert.deepEqual(
        parseCatalogEntry("Recordings,FOLD,0,2026-01-02T03:04:05"),
        {
            name: "Recordings",
            type: "FOLD",
            isFolder: true,
            size: 0,
            modified: "2026-01-02T03:04:05"
        }
    );
    assert.equal(
        parseCatalogEntry("a, b,c.txt,BIN,7,2026-12-04T13:45:10").name,
        "a, b,c.txt"
    );
    // the time not known
    assert.equal(parseCatalogEntry("x.py,MP,5,").modified, "");
    // not an entry
    assert.equal(parseCatalogEntry(""), undefined);
    assert.equal(parseCatalogEntry("x.py,MP,5"), undefined);
    assert.equal(parseCatalogEntry("x.py,XX,5,"), undefined);
    assert.equal(parseCatalogEntry(",BIN,5,"), undefined);
});

test("files: the catalog of a folder", () => {
    const entries = parseCatalog(
        '"Lists,FOLD,0,2026-12-01T10:00:00","a.list,LIST,100,2026-12-02T11:30:00"\r\n'
    );
    assert.deepEqual(
        entries.map(entry => entry.name),
        ["Lists", "a.list"]
    );
    // an empty folder: one empty string
    assert.deepEqual(parseCatalog('""\r\n'), []);
});

test("files: the storage information", () => {
    assert.deepEqual(parseStorageInfo("1000,2000\r\n"), {
        used: 1000,
        free: 2000
    });
    assert.deepEqual(parseStorageInfo("1000 2000"), { used: 1000, free: 2000 });
    assert.equal(parseStorageInfo(""), undefined);
    assert.equal(parseStorageInfo("x,1"), undefined);
});

test("files: the paths", () => {
    assert.equal(joinPath("/", "a"), "/a");
    assert.equal(joinPath("/a", "b"), "/a/b");
    assert.equal(getParentPath("/a/b"), "/a");
    assert.equal(getParentPath("/a"), "/");
    assert.equal(getParentPath("/"), "/");
    assert.equal(getBaseName("/a/b.txt"), "b.txt");
    assert.deepEqual(getPathChain("/"), ["/"]);
    assert.deepEqual(getPathChain("/a/b"), ["/", "/a", "/a/b"]);
    assert.ok(isPathInside("/a/b", "/a"));
    assert.ok(isPathInside("/a", "/a"));
    assert.ok(isPathInside("/a", "/"));
    assert.ok(!isPathInside("/ab", "/a"));
    assert.ok(!isPathInside("/a", "/a/b"));
    assert.equal(quoteParameter('a "b"'), '"a ""b"""');
});

test("files: the names BB3+ accepts", () => {
    assert.equal(checkFileName("a.txt"), undefined);
    assert.equal(checkFileName("New folder (2)"), undefined);
    assert.ok(checkFileName(""));
    assert.ok(checkFileName("   "));
    assert.ok(checkFileName("a/b"));
    assert.ok(checkFileName('a"b'));
    assert.ok(checkFileName("a:b"));
    assert.ok(checkFileName(".."));
    assert.ok(checkFileName(" a"));
});

test("files: the name of a copy", () => {
    assert.equal(
        getCopyName("a.txt", false, new Set(["a.txt"])),
        "a - Copy.txt"
    );
    assert.equal(
        getCopyName("a.txt", false, new Set(["a.txt", "a - Copy.txt"])),
        "a - Copy (2).txt"
    );
    assert.equal(getCopyName("v1.2", true, new Set()), "v1.2 - Copy");
    assert.equal(getCopyName(".hidden", false, new Set()), ".hidden - Copy");
});

test("files: the order of the list, the folders first", () => {
    const entries = [
        parseCatalogEntry("file10.txt,BIN,30,2026-12-03T00:00:00"),
        parseCatalogEntry("file2.txt,BIN,10,2026-12-01T00:00:00"),
        parseCatalogEntry("Zeta,FOLD,0,2026-12-05T00:00:00"),
        parseCatalogEntry("alpha,FOLD,0,2026-12-04T00:00:00"),
        parseCatalogEntry("b.py,MP,20,2026-12-02T00:00:00")
    ];
    const names = (column, descending) =>
        sortEntries(entries, column, descending).map(entry => entry.name);
    assert.deepEqual(names("name", false), [
        "alpha",
        "Zeta",
        "b.py",
        "file2.txt",
        "file10.txt"
    ]);
    assert.deepEqual(names("name", true), [
        "Zeta",
        "alpha",
        "file10.txt",
        "file2.txt",
        "b.py"
    ]);
    assert.deepEqual(names("size", false), [
        "alpha",
        "Zeta",
        "file2.txt",
        "b.py",
        "file10.txt"
    ]);
    assert.deepEqual(names("modified", true), [
        "Zeta",
        "alpha",
        "file10.txt",
        "b.py",
        "file2.txt"
    ]);
});

test("files: the texts shown", () => {
    assert.equal(getTypeName(parseCatalogEntry("a.txt,BIN,1,")), "TXT file");
    assert.equal(getTypeName(parseCatalogEntry("a,BIN,1,")), "File");
    assert.equal(
        getTypeName(parseCatalogEntry("a.profile,PROF,1,")),
        "Profile"
    );
    assert.equal(formatSize(0), "0 B");
    assert.equal(formatSize(1023), "1023 B");
    assert.equal(formatSize(1536), "1.5 KB");
    assert.equal(formatSize(20 * 1024 * 1024), "20 MB");
    assert.equal(formatModified("2026-12-04T13:45:10"), "2026-12-04 13:45");
    assert.equal(formatModified(""), "");
});

test("files: the arbitrary block of MMEMory:UPLoad?, in pieces", () => {
    const data = Buffer.from("hello\nworld");
    const response = Buffer.concat([
        Buffer.from('**ERROR: -200,"x"\r\n#211'),
        data,
        Buffer.from("\r\n")
    ]);
    for (let size = 1; size <= response.length; size++) {
        const received = [];
        let ended = 0;
        const reader = new ArbitraryBlockReader(
            chunk => received.push(Buffer.from(chunk)),
            () => ended++
        );
        for (let i = 0; i < response.length; i += size) {
            reader.push(response.subarray(i, i + size));
        }
        assert.equal(
            Buffer.concat(received).toString(),
            "hello\nworld",
            `size ${size}`
        );
        assert.equal(ended, 1);
        assert.ok(reader.done);
        assert.equal(reader.length, 11);
    }

    // an empty file
    let ended = 0;
    const reader = new ArbitraryBlockReader(
        () => assert.fail("no data"),
        () => ended++
    );
    reader.push(Buffer.from("#10\r\n"));
    assert.equal(ended, 1);

    // not a definite length block
    assert.throws(() =>
        new ArbitraryBlockReader(
            () => {},
            () => {}
        ).push(Buffer.from("#0abc"))
    );
});

test("files: the line feeds of a block", () => {
    assert.equal(countLineFeeds(Buffer.from("a\nb\n\n")), 3);
    assert.equal(countLineFeeds(Buffer.from("")), 0);
});
