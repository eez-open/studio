// The display of BB3+ from the FRAME_DISPLAY frames of the push port
// (eez-bb3plus-firmware/src/bb3/push/push_protocol.h): the image the
// rectangles of the frames build and the rectangles that changed since the
// view drew it.

import {
    DISPLAY_HEADER_SIZE,
    DISPLAY_RECT_HEADER_SIZE,
    DISPLAY_ENCODING_RAW,
    DISPLAY_ENCODING_QOI
} from "instrument/bb3plus/push-protocol";

export interface DisplayRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

// more changed rectangles not drawn: the whole image is drawn
const MAX_DIRTY_RECTS = 1000;

const QOI_HEADER_SIZE = 14;
const QOI_END_MARKER = [0, 0, 0, 0, 0, 0, 0, 1];

// Decodes a QOI image (https://qoiformat.org) of 3 channels, w x h pixels,
// into the RGBA pixels of an image width pixels wide at x, y. False if it is
// not such an image.
export function decodeQoiInto(
    data: Uint8Array,
    pixels: Uint8ClampedArray,
    width: number,
    x: number,
    y: number,
    w: number,
    h: number
) {
    if (
        data.length < QOI_HEADER_SIZE + QOI_END_MARKER.length ||
        data[0] != 0x71 || // "qoif"
        data[1] != 0x6f ||
        data[2] != 0x69 ||
        data[3] != 0x66 ||
        readU32BigEndian(data, 4) != w ||
        readU32BigEndian(data, 8) != h ||
        data[12] != 3
    ) {
        return false;
    }
    const end = data.length - QOI_END_MARKER.length;
    for (let i = 0; i < QOI_END_MARKER.length; i++) {
        if (data[end + i] != QOI_END_MARKER[i]) {
            return false;
        }
    }

    // the seen pixels, R, G, B, A
    const index = new Uint8Array(64 * 4);
    let p = QOI_HEADER_SIZE;
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 255;
    let run = 0;
    for (let row = 0; row < h; row++) {
        let d = ((y + row) * width + x) * 4;
        for (let column = 0; column < w; column++, d += 4) {
            if (run > 0) {
                run--;
            } else {
                if (p >= end) {
                    return false;
                }
                const b1 = data[p++];
                if (b1 == 0xfe) {
                    r = data[p++];
                    g = data[p++];
                    b = data[p++];
                } else if (b1 == 0xff) {
                    r = data[p++];
                    g = data[p++];
                    b = data[p++];
                    a = data[p++];
                } else {
                    const tag = b1 & 0xc0;
                    if (tag == 0x00) {
                        r = index[b1 * 4];
                        g = index[b1 * 4 + 1];
                        b = index[b1 * 4 + 2];
                        a = index[b1 * 4 + 3];
                    } else if (tag == 0x40) {
                        r = (r + ((b1 >> 4) & 3) - 2) & 0xff;
                        g = (g + ((b1 >> 2) & 3) - 2) & 0xff;
                        b = (b + (b1 & 3) - 2) & 0xff;
                    } else if (tag == 0x80) {
                        const b2 = data[p++];
                        const dg = (b1 & 0x3f) - 32;
                        r = (r + dg - 8 + (b2 >> 4)) & 0xff;
                        g = (g + dg) & 0xff;
                        b = (b + dg - 8 + (b2 & 0x0f)) & 0xff;
                    } else {
                        run = b1 & 0x3f;
                    }
                }
                const k = ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4;
                index[k] = r;
                index[k + 1] = g;
                index[k + 2] = b;
                index[k + 3] = a;
            }
            pixels[d] = r;
            pixels[d + 1] = g;
            pixels[d + 2] = b;
            pixels[d + 3] = 255;
        }
    }
    return p == end;
}

function readU32BigEndian(data: Uint8Array, offset: number) {
    return (
        ((data[offset] << 24) |
            (data[offset + 1] << 16) |
            (data[offset + 2] << 8) |
            data[offset + 3]) >>>
        0
    );
}

// w x h raw pixels (R, G, B) into the RGBA pixels of an image width pixels
// wide at x, y
function copyRawInto(
    data: Uint8Array,
    pixels: Uint8ClampedArray,
    width: number,
    x: number,
    y: number,
    w: number,
    h: number
) {
    let s = 0;
    for (let row = 0; row < h; row++) {
        let d = ((y + row) * width + x) * 4;
        for (let column = 0; column < w; column++) {
            pixels[d++] = data[s++];
            pixels[d++] = data[s++];
            pixels[d++] = data[s++];
            pixels[d++] = 255;
        }
    }
}

// What a view of the display has to draw: all of the image or the rectangles
// that changed since it drew last
export class DisplayDirty {
    all = true;
    rects: DisplayRect[] = [];

    add(rect: DisplayRect) {
        if (this.all) {
            return;
        }
        this.rects.push(rect);
        // not drawn for a while: all of it
        if (this.rects.length > MAX_DIRTY_RECTS) {
            this.setAll();
        }
    }

    setAll() {
        this.all = true;
        this.rects = [];
    }

    take(): { all: boolean; rects: DisplayRect[] } {
        const result = { all: this.all, rects: this.rects };
        this.all = false;
        this.rects = [];
        return result;
    }
}

export class DisplayImage {
    width = 0;
    height = 0;
    // RGBA, width * height * 4 bytes
    pixels = new Uint8ClampedArray(0);
    // the number of the last frame (0: none) and its flags (DISPLAY_FLAG_...)
    frame = 0;
    flags = 0;
    // the frames and their bytes received, never reset (the rates are the
    // differences)
    framesReceived = 0;
    bytesReceived = 0;
    // a frame wasn't valid
    error: string | undefined;

    // one for every view that draws the image: each takes its own rectangles
    private dirtyViews = new Set<DisplayDirty>();

    // The rectangles of FRAME_DISPLAY into the image. A frame that is not
    // valid is not applied (the error says why).
    apply(payload: Buffer) {
        this.framesReceived++;
        this.bytesReceived += payload.length;

        const error = this.applyFrame(payload);
        this.error = error ? `Display frame not valid: ${error}` : undefined;
    }

    private applyFrame(payload: Buffer) {
        if (payload.length < DISPLAY_HEADER_SIZE) {
            return "too short";
        }
        const width = payload.readUInt16LE(0);
        const height = payload.readUInt16LE(2);
        const frame = payload.readUInt32LE(4);
        const flags = payload[8];
        const count = payload.readUInt16LE(9);
        if (width == 0 || height == 0) {
            return "no size";
        }

        // the rectangles first, nothing changes if one is not valid
        const rects: (DisplayRect & { encoding: number; data: Buffer })[] = [];
        let offset = DISPLAY_HEADER_SIZE;
        for (let i = 0; i < count; i++) {
            if (offset + DISPLAY_RECT_HEADER_SIZE > payload.length) {
                return "the rectangles end too early";
            }
            const rect = {
                x: payload.readUInt16LE(offset),
                y: payload.readUInt16LE(offset + 2),
                w: payload.readUInt16LE(offset + 4),
                h: payload.readUInt16LE(offset + 6),
                encoding: payload[offset + 8],
                data: payload
            };
            const size = payload.readUInt32LE(offset + 9);
            offset += DISPLAY_RECT_HEADER_SIZE;
            if (offset + size > payload.length) {
                return "the data of a rectangle ends too early";
            }
            if (rect.x + rect.w > width || rect.y + rect.h > height) {
                return "a rectangle is outside of the display";
            }
            if (
                rect.encoding == DISPLAY_ENCODING_RAW
                    ? size != rect.w * rect.h * 3
                    : rect.encoding != DISPLAY_ENCODING_QOI
            ) {
                return `a rectangle has the encoding ${rect.encoding} and ${size} bytes`;
            }
            rect.data = payload.subarray(offset, offset + size);
            offset += size;
            rects.push(rect);
        }

        if (width != this.width || height != this.height) {
            this.width = width;
            this.height = height;
            this.pixels = new Uint8ClampedArray(width * height * 4);
            for (const dirty of this.dirtyViews) {
                dirty.setAll();
            }
        }

        let error: string | undefined;
        for (const rect of rects) {
            if (rect.encoding == DISPLAY_ENCODING_RAW) {
                copyRawInto(
                    rect.data,
                    this.pixels,
                    width,
                    rect.x,
                    rect.y,
                    rect.w,
                    rect.h
                );
            } else if (
                !decodeQoiInto(
                    rect.data,
                    this.pixels,
                    width,
                    rect.x,
                    rect.y,
                    rect.w,
                    rect.h
                )
            ) {
                error = "a QOI image is not valid";
            }
            const changed = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
            for (const dirty of this.dirtyViews) {
                dirty.add(changed);
            }
        }

        this.frame = frame;
        this.flags = flags;
        return error;
    }

    // A view starts drawing the image: what it has to draw, all of it first.
    // The rectangles of a view are its own, so a view that didn't draw for a
    // while (hidden) never misses what another view drew.
    addDirtyView() {
        const dirty = new DisplayDirty();
        this.dirtyViews.add(dirty);
        return dirty;
    }

    removeDirtyView(dirty: DisplayDirty) {
        this.dirtyViews.delete(dirty);
    }
}
