// Tests of the display image built from the FRAME_DISPLAY frames (packages/
// instrument/bb3plus/display-model.ts, run as TypeScript by Node 23.6+): the
// rectangles each view of the display has to draw, see FRAME_DISPLAY of
// eez-bb3plus-firmware/src/bb3/push/push_protocol.h.
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

// the Studio paths "instrument/..." are packages/instrument/....ts
const PACKAGES = path.resolve(import.meta.dirname, "..", "..", "packages");
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("instrument/")) {
            return nextResolve(pathToFileURL(path.join(PACKAGES, specifier + ".ts")).href, context);
        }
        return nextResolve(specifier, context);
    }
});

const { DisplayImage } = await import("../../packages/instrument/bb3plus/display-model.ts");
const { DISPLAY_HEADER_SIZE, DISPLAY_RECT_HEADER_SIZE, DISPLAY_ENCODING_RAW } = await import(
    "../../packages/instrument/bb3plus/push-protocol.ts"
);

const WIDTH = 64;
const HEIGHT = 32;

// a FRAME_DISPLAY payload of width x height with raw rectangles of one color
function makeFrame(frame, rects, width = WIDTH, height = HEIGHT) {
    const parts = [];
    const header = Buffer.alloc(DISPLAY_HEADER_SIZE);
    header.writeUInt16LE(width, 0);
    header.writeUInt16LE(height, 2);
    header.writeUInt32LE(frame, 4);
    header[8] = 1;
    header.writeUInt16LE(rects.length, 9);
    parts.push(header);
    for (const rect of rects) {
        const rectHeader = Buffer.alloc(DISPLAY_RECT_HEADER_SIZE);
        rectHeader.writeUInt16LE(rect.x, 0);
        rectHeader.writeUInt16LE(rect.y, 2);
        rectHeader.writeUInt16LE(rect.w, 4);
        rectHeader.writeUInt16LE(rect.h, 6);
        rectHeader[8] = DISPLAY_ENCODING_RAW;
        rectHeader.writeUInt32LE(rect.w * rect.h * 3, 9);
        parts.push(rectHeader, Buffer.alloc(rect.w * rect.h * 3, rect.color));
    }
    return Buffer.concat(parts);
}

const ALL = { x: 0, y: 0, w: WIDTH, h: HEIGHT, color: 0 };
const A = { x: 0, y: 0, w: 16, h: 16, color: 10 };
const B = { x: 16, y: 16, w: 16, h: 16, color: 20 };

function bounds(rects) {
    return rects.map(({ x, y, w, h }) => ({ x, y, w, h }));
}

test("a view draws all of the image first, then the rectangles that changed", () => {
    const display = new DisplayImage();
    display.apply(makeFrame(1, [ALL]));
    assert.equal(display.error, undefined);

    const view = display.addDirtyView();
    assert.deepEqual(view.take(), { all: true, rects: [] });

    display.apply(makeFrame(2, [A]));
    display.apply(makeFrame(3, [B]));
    assert.deepEqual(view.take(), { all: false, rects: bounds([A, B]) });
    assert.deepEqual(view.take(), { all: false, rects: [] });
});

test("two views: one taking its rectangles doesn't take them from the other", () => {
    const display = new DisplayImage();
    display.apply(makeFrame(1, [ALL]));

    // e.g. the Display section and the docked display, one of them hidden
    const shown = display.addDirtyView();
    const other = display.addDirtyView();
    shown.take();
    other.take();

    display.apply(makeFrame(2, [A]));
    assert.deepEqual(shown.take(), { all: false, rects: bounds([A]) });
    display.apply(makeFrame(3, [B]));
    assert.deepEqual(shown.take(), { all: false, rects: bounds([B]) });

    assert.deepEqual(other.take(), { all: false, rects: bounds([A, B]) });
});

test("a removed view gets nothing, a new size is all of the image", () => {
    const display = new DisplayImage();
    display.apply(makeFrame(1, [ALL]));
    const view = display.addDirtyView();
    view.take();

    display.removeDirtyView(view);
    display.apply(makeFrame(2, [A]));
    assert.deepEqual(view.take(), { all: false, rects: [] });

    const next = display.addDirtyView();
    next.take();
    display.apply(makeFrame(3, [{ ...ALL, w: 32 }], 32, HEIGHT));
    assert.deepEqual(next.take(), { all: true, rects: [] });
});

test("too many rectangles not drawn: all of the image", () => {
    const display = new DisplayImage();
    display.apply(makeFrame(1, [ALL]));
    const view = display.addDirtyView();
    view.take();
    for (let i = 0; i < 1001; i++) {
        display.apply(makeFrame(2 + i, [A]));
    }
    assert.deepEqual(view.take(), { all: true, rects: [] });
});
