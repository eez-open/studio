// The font files of the vector fonts (Font.vector), read again only when they
// change: their data for the assets (build/fonts.ts) and the parsed font that
// measures texts in the editor (vector-font-measure.ts) come from one read.
//
// Kept per ProjectStore (a master project is loaded into the store of the
// project that uses it), not in a module-level map: the map never dropped its
// files, so every font file read in a session stayed in memory after its
// project was closed.

import fs from "fs";
import { parse, Font as OpenTypeFont } from "opentype.js";

import type { ProjectStore } from "project-editor/store";

interface FontFile {
    mtimeMs: number;
    data: Buffer;
    // parsed when it is first needed, null if it can't be parsed
    openTypeFont?: OpenTypeFont | null;
}

const projectFontFiles = new WeakMap<ProjectStore, Map<string, FontFile>>();

function getFontFile(projectStore: ProjectStore, filePath: string) {
    let fontFiles = projectFontFiles.get(projectStore);
    if (!fontFiles) {
        fontFiles = new Map();
        projectFontFiles.set(projectStore, fontFiles);
    }
    try {
        const stat = fs.statSync(filePath);
        let fontFile = fontFiles.get(filePath);
        if (!fontFile || fontFile.mtimeMs != stat.mtimeMs) {
            fontFile = {
                mtimeMs: stat.mtimeMs,
                data: fs.readFileSync(filePath)
            };
            fontFiles.set(filePath, fontFile);
        }
        return fontFile;
    } catch (err) {
        fontFiles.delete(filePath);
        return undefined;
    }
}

export function readVectorFontFile(
    projectStore: ProjectStore,
    filePath: string
) {
    return getFontFile(projectStore, filePath)?.data;
}

export function getOpenTypeFont(projectStore: ProjectStore, filePath: string) {
    const fontFile = getFontFile(projectStore, filePath);
    if (!fontFile) {
        return undefined;
    }
    if (fontFile.openTypeFont === undefined) {
        // the parsed font keeps the data it was parsed from: the buffer of the
        // file itself when the data is all of it, not a copy
        const data = fontFile.data;
        const isWholeBuffer =
            data.byteOffset == 0 && data.byteLength == data.buffer.byteLength;
        try {
            fontFile.openTypeFont = parse(
                isWholeBuffer
                    ? data.buffer
                    : data.buffer.slice(
                          data.byteOffset,
                          data.byteOffset + data.byteLength
                      )
            );
        } catch (err) {
            fontFile.openTypeFont = null;
        }
    }
    return fontFile.openTypeFont ?? undefined;
}
