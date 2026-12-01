// An animated GIF (GIF89a) made of frames that are rectangles of the image,
// each with its own color table and drawn over the frames before it
// (disposal "do not dispose"); the animation loops. The color table has all
// the colors of the rectangle if there are at most 256 (the GUI of BB3+ has
// few colors), else 256 colors of a median cut. No other modules: Node.js
// can load it for the tests.

const MAX_COLORS = 256;
const MAX_CODE = 4096;

// bytes appended to a growing buffer
class ByteWriter {
    private buffer = new Uint8Array(1024);
    length = 0;

    private reserve(count: number) {
        if (this.length + count > this.buffer.length) {
            let size = this.buffer.length * 2;
            while (size < this.length + count) {
                size *= 2;
            }
            const buffer = new Uint8Array(size);
            buffer.set(this.buffer.subarray(0, this.length));
            this.buffer = buffer;
        }
    }

    u8(value: number) {
        this.reserve(1);
        this.buffer[this.length++] = value;
    }

    u16(value: number) {
        this.u8(value & 0xff);
        this.u8((value >> 8) & 0xff);
    }

    text(text: string) {
        for (let i = 0; i < text.length; i++) {
            this.u8(text.charCodeAt(i));
        }
    }

    bytes(data: Uint8Array) {
        this.reserve(data.length);
        this.buffer.set(data, this.length);
        this.length += data.length;
    }

    result() {
        return this.buffer.slice(0, this.length);
    }
}

// The colors of count RGBA pixels (alpha not used) as at most 256 colors:
// colors (0xRRGGBB) and the index of each pixel.
export function quantizeRgba(
    rgba: Uint8Array | Uint8ClampedArray,
    count: number
) {
    const histogram = new Map<number, number>();
    let lastKey = -1;
    let lastCount = 0;
    for (let i = 0, p = 0; i < count; i++, p += 4) {
        const key = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
        if (key == lastKey) {
            lastCount++;
            continue;
        }
        if (lastKey != -1) {
            histogram.set(lastKey, (histogram.get(lastKey) ?? 0) + lastCount);
        }
        lastKey = key;
        lastCount = 1;
    }
    histogram.set(lastKey, (histogram.get(lastKey) ?? 0) + lastCount);

    let colors: number[];
    let indexOf: Map<number, number>;
    if (histogram.size <= MAX_COLORS) {
        colors = Array.from(histogram.keys());
        indexOf = new Map(colors.map((color, i) => [color, i]));
    } else {
        ({ colors, indexOf } = medianCut(histogram, MAX_COLORS));
    }

    const indices = new Uint8Array(count);
    lastKey = -1;
    let lastIndex = 0;
    for (let i = 0, p = 0; i < count; i++, p += 4) {
        const key = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
        if (key != lastKey) {
            lastKey = key;
            lastIndex = indexOf.get(key)!;
        }
        indices[i] = lastIndex;
    }
    return { colors, indices };
}

const channelOf = (color: number, channel: number) =>
    (color >> (16 - 8 * channel)) & 0xff;

// The colors of the histogram (color -> number of pixels) in at most
// maxColors boxes: a box is split along its longest channel at the median of
// its pixels, the box with the most pixels times the longest range first.
// The color of a box is the average of its pixels; each color of the
// histogram belongs to one box.
function medianCut(histogram: Map<number, number>, maxColors: number) {
    // a box of colors: its pixels, its longest channel and the range of the
    // colors in it, the score (pixels times range) of its split
    interface Box {
        colors: number[];
        pixels: number;
        channel: number;
        score: number;
    }

    const makeBox = (colors: number[]): Box => {
        let pixels = 0;
        const min = [255, 255, 255];
        const max = [0, 0, 0];
        for (const color of colors) {
            pixels += histogram.get(color)!;
            for (let channel = 0; channel < 3; channel++) {
                const value = channelOf(color, channel);
                if (value < min[channel]) {
                    min[channel] = value;
                }
                if (value > max[channel]) {
                    max[channel] = value;
                }
            }
        }
        let channel = 0;
        for (let i = 1; i < 3; i++) {
            if (max[i] - min[i] > max[channel] - min[channel]) {
                channel = i;
            }
        }
        const range = max[channel] - min[channel];
        return {
            colors,
            pixels,
            channel,
            score: colors.length < 2 ? 0 : pixels * range
        };
    };

    const boxes: Box[] = [makeBox(Array.from(histogram.keys()))];
    while (boxes.length < maxColors) {
        let best = -1;
        for (let i = 0; i < boxes.length; i++) {
            if (
                boxes[i].score > 0 &&
                (best == -1 || boxes[i].score > boxes[best].score)
            ) {
                best = i;
            }
        }
        if (best == -1) {
            break;
        }
        const box = boxes[best];
        const channel = box.channel;
        const sorted = box.colors
            .slice()
            .sort((a, b) => channelOf(a, channel) - channelOf(b, channel));
        // the median of the pixels, both halves not empty
        let split = 0;
        let pixels = 0;
        while (split < sorted.length - 1 && pixels < box.pixels / 2) {
            pixels += histogram.get(sorted[split])!;
            split++;
        }
        split = Math.max(split, 1);
        boxes.splice(
            best,
            1,
            makeBox(sorted.slice(0, split)),
            makeBox(sorted.slice(split))
        );
    }

    const colors: number[] = [];
    const indexOf = new Map<number, number>();
    boxes.forEach((box, i) => {
        const sum = [0, 0, 0];
        for (const color of box.colors) {
            const pixels = histogram.get(color)!;
            for (let channel = 0; channel < 3; channel++) {
                sum[channel] += channelOf(color, channel) * pixels;
            }
            indexOf.set(color, i);
        }
        const [r, g, b] = sum.map(value => Math.round(value / box.pixels));
        colors.push((r << 16) | (g << 8) | b);
    });
    return { colors, indexOf };
}

// The image data of a frame: the LZW minimum code size, the LZW codes in
// sub-blocks of up to 255 bytes, the block terminator.
function writeLzw(out: ByteWriter, indices: Uint8Array, minCodeSize: number) {
    out.u8(minCodeSize);

    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = endCode + 1;
    let table = new Map<number, number>();

    const block = new Uint8Array(255);
    let blockLength = 0;
    let bits = 0;
    let bitCount = 0;
    const flushBlock = () => {
        if (blockLength > 0) {
            out.u8(blockLength);
            out.bytes(block.subarray(0, blockLength));
            blockLength = 0;
        }
    };
    const emit = (code: number) => {
        bits |= code << bitCount;
        bitCount += codeSize;
        while (bitCount >= 8) {
            block[blockLength++] = bits & 0xff;
            bits >>>= 8;
            bitCount -= 8;
            if (blockLength == 255) {
                flushBlock();
            }
        }
    };

    emit(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
        const index = indices[i];
        const key = (prefix << 8) | index;
        const code = table.get(key);
        if (code !== undefined) {
            prefix = code;
            continue;
        }
        emit(prefix);
        if (nextCode == MAX_CODE) {
            emit(clearCode);
            table = new Map();
            codeSize = minCodeSize + 1;
            nextCode = endCode + 1;
        } else {
            // the code size grows when the decoder's table will need it
            if (nextCode >= 1 << codeSize) {
                codeSize++;
            }
            table.set(key, nextCode++);
        }
        prefix = index;
    }
    emit(prefix);
    emit(endCode);
    if (bitCount > 0) {
        block[blockLength++] = bits & 0xff;
        if (blockLength == 255) {
            flushBlock();
        }
    }
    flushBlock();
    out.u8(0);
}

export class GifEncoder {
    private out = new ByteWriter();
    frames = 0;

    constructor(
        public width: number,
        public height: number
    ) {
        const out = this.out;
        out.text("GIF89a");
        out.u16(width);
        out.u16(height);
        // no global color table, 8 bits of color resolution
        out.u8(0x70);
        out.u8(0);
        out.u8(0);
        // NETSCAPE2.0 application extension: the animation loops forever
        out.u8(0x21);
        out.u8(0xff);
        out.u8(11);
        out.text("NETSCAPE2.0");
        out.u8(3);
        out.u8(1);
        out.u16(0);
        out.u8(0);
    }

    get byteLength() {
        return this.out.length;
    }

    // A frame: the rectangle x, y, w, h of the image, rgba w * h pixels row
    // by row (R, G, B, alpha not used), shown for delay hundredths of a
    // second.
    addFrame(
        x: number,
        y: number,
        w: number,
        h: number,
        rgba: Uint8Array | Uint8ClampedArray,
        delay: number
    ) {
        const { colors, indices } = quantizeRgba(rgba, w * h);
        let tableBits = 1;
        while (1 << tableBits < colors.length) {
            tableBits++;
        }

        const out = this.out;
        // graphic control extension: disposal 1 (do not dispose), the delay
        out.u8(0x21);
        out.u8(0xf9);
        out.u8(4);
        out.u8(1 << 2);
        out.u16(Math.max(0, Math.min(0xffff, Math.round(delay))));
        out.u8(0);
        out.u8(0);

        // image descriptor with a local color table of 2 ^ tableBits colors
        out.u8(0x2c);
        out.u16(x);
        out.u16(y);
        out.u16(w);
        out.u16(h);
        out.u8(0x80 | (tableBits - 1));
        for (let i = 0; i < 1 << tableBits; i++) {
            const color = i < colors.length ? colors[i] : 0;
            out.u8((color >> 16) & 0xff);
            out.u8((color >> 8) & 0xff);
            out.u8(color & 0xff);
        }

        writeLzw(out, indices, Math.max(2, tableBits));
        this.frames++;
    }

    // the GIF file, with the trailer
    finish() {
        this.out.u8(0x3b);
        return this.out.result();
    }
}
