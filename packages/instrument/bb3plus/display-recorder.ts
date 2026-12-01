// A recording of the display of BB3+ as an animated GIF (the Display view).
// The first frame is all of the display, then each frame is the box of the
// pixels that changed since the frame before. A frame is shown until the next
// one comes: it is encoded when the next one comes, or at the stop. Frames
// less than MIN_DELAY apart are one frame (browsers show shorter GIF delays
// slower).

import type {
    DisplayImage,
    DisplayRect
} from "instrument/bb3plus/display-model";
import { GifEncoder } from "instrument/bb3plus/gif-encoder";

// hundredths of a second, the GIF delay unit
const MIN_DELAY = 2;

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

export class DisplayRecorder {
    private encoder: GifEncoder;
    private width: number;
    private height: number;
    // the image as the frames show it so far, RGBA
    private shown: Uint8ClampedArray;
    // the frame waiting for its delay: its time (hundredths of a second from
    // the start), its box and pixels
    private pending: { time: number; box: Box; rgba: Uint8ClampedArray };

    constructor(
        display: DisplayImage,
        private startTime: number
    ) {
        this.width = display.width;
        this.height = display.height;
        this.encoder = new GifEncoder(this.width, this.height);
        this.shown = display.pixels.slice();
        const box = { x: 0, y: 0, w: this.width, h: this.height };
        this.pending = { time: 0, box, rgba: this.copy(display, box) };
    }

    // frames, the pending one too
    get frames() {
        return this.encoder.frames + 1;
    }

    get byteLength() {
        return this.encoder.byteLength + this.pending.rgba.length / 8;
    }

    // seconds since the start
    duration(now: number) {
        return (now - this.startTime) / 1000;
    }

    // the display changed in the rectangles (all of it if undefined) at now
    // (performance.now()); false if the display has another size now
    onFrame(
        display: DisplayImage,
        rects: DisplayRect[] | undefined,
        now: number
    ) {
        if (display.width != this.width || display.height != this.height) {
            return false;
        }
        const box = this.changedBox(
            display,
            rects ?? [{ x: 0, y: 0, w: this.width, h: this.height }]
        );
        if (!box) {
            return true;
        }

        const time = Math.round((now - this.startTime) / 10);
        if (time - this.pending.time < MIN_DELAY) {
            // one frame with the pending one: the union, as the display is now
            const pendingBox = this.pending.box;
            const x1 = Math.min(box.x, pendingBox.x);
            const y1 = Math.min(box.y, pendingBox.y);
            const x2 = Math.max(box.x + box.w, pendingBox.x + pendingBox.w);
            const y2 = Math.max(box.y + box.h, pendingBox.y + pendingBox.h);
            const union = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
            this.pending = {
                time: this.pending.time,
                box: union,
                rgba: this.copy(display, union)
            };
        } else {
            this.encodePending(time - this.pending.time);
            this.pending = { time, box, rgba: this.copy(display, box) };
        }
        this.copyToShown(display, box);
        return true;
    }

    // the GIF, the last frame shown until now
    stop(now: number) {
        const time = Math.round((now - this.startTime) / 10);
        this.encodePending(Math.max(time - this.pending.time, MIN_DELAY));
        return this.encoder.finish();
    }

    private encodePending(delay: number) {
        const { box, rgba } = this.pending;
        this.encoder.addFrame(box.x, box.y, box.w, box.h, rgba, delay);
    }

    // The box of the pixels in the rectangles that differ from the image
    // shown, undefined if none.
    private changedBox(display: DisplayImage, rects: DisplayRect[]) {
        const pixels = display.pixels;
        const shown = this.shown;
        const width = this.width;
        let x1 = width;
        let y1 = this.height;
        let x2 = -1;
        let y2 = -1;
        for (const rect of rects) {
            for (let y = rect.y; y < rect.y + rect.h; y++) {
                let p = (y * width + rect.x) * 4;
                for (let x = rect.x; x < rect.x + rect.w; x++, p += 4) {
                    if (
                        pixels[p] != shown[p] ||
                        pixels[p + 1] != shown[p + 1] ||
                        pixels[p + 2] != shown[p + 2]
                    ) {
                        x1 = Math.min(x1, x);
                        x2 = Math.max(x2, x);
                        y1 = Math.min(y1, y);
                        y2 = Math.max(y2, y);
                    }
                }
            }
        }
        if (x2 < 0) {
            return undefined;
        }
        return { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
    }

    // the pixels of the box of the display, RGBA
    private copy(display: DisplayImage, box: Box) {
        const rgba = new Uint8ClampedArray(box.w * box.h * 4);
        for (let row = 0; row < box.h; row++) {
            const start = ((box.y + row) * this.width + box.x) * 4;
            rgba.set(
                display.pixels.subarray(start, start + box.w * 4),
                row * box.w * 4
            );
        }
        return rgba;
    }

    private copyToShown(display: DisplayImage, box: Box) {
        for (let row = 0; row < box.h; row++) {
            const start = ((box.y + row) * this.width + box.x) * 4;
            this.shown.set(
                display.pixels.subarray(start, start + box.w * 4),
                start
            );
        }
    }
}
