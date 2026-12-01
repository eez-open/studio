// A screenshot of the scope: the plot as drawn, under it the scales (the time
// and the values per division) and the measurements, the EEZ Studio logo at
// the right; on the background of the plot card, in device pixels.

// a value under the plot, with its label above it
export interface ScreenshotItem {
    label: string;
    value: string;
    // the color of the value (of a trace), else the text color
    color?: string;
    // a bar in the color before the label and the value (a trace)
    bar?: boolean;
}

// the items under a title on the left (they wrap into more lines)
export interface ScreenshotGroup {
    title: string;
    items: ScreenshotItem[];
}

// around the image; between the plot and the line above the groups, under
// that line (px)
const MARGIN = 10;
const DIVIDER_GAP = 6;
const FOOTER_PADDING = 10;

// a line of items, between the lines of a group, between the groups, between
// the items, between the titles and the items (px)
const LINE_HEIGHT = 34;
const LINE_GAP = 8;
const GROUP_GAP = 12;
const ITEM_GAP = 26;
const TITLE_GAP = 22;

// the bar of a trace and the gap after it, the top of the value in a line
// (px)
const BAR_WIDTH = 4;
const BAR_GAP = 8;
const VALUE_TOP = 15;

// as in the measure bar
const LABEL_FONT = "11px Roboto, sans-serif";
const VALUE_FONT = "600 14px Roboto, sans-serif";
const TITLE_FONT = "600 11px Roboto, sans-serif";
const TITLE_LETTER_SPACING = "0.66px";

// the logo for a light and a dark background (relative to the page of the
// window), its height (px)
const LOGO_LIGHT = "../eez-studio-ui/_images/eez_studio_logo_with_title.png";
const LOGO_DARK =
    "../eez-studio-ui/_images/eez_studio_logo_with_title_dark.png";
const LOGO_HEIGHT = 20;

const logos = new Map<string, Promise<HTMLImageElement | undefined>>();

// the logo for the theme (loaded once), undefined if it doesn't load
export function loadScreenshotLogo(dark: boolean) {
    const src = dark ? LOGO_DARK : LOGO_LIGHT;
    let logo = logos.get(src);
    if (!logo) {
        const image = new Image();
        image.src = src;
        logo = image.decode().then(
            () => image,
            () => undefined
        );
        logos.set(src, logo);
    }
    return logo;
}

// The plot canvas (as drawn, used right away) on the background of the card
// with a margin, under it a line and the groups, the logo at the right of
// the first line (the items of that line end before it); the colors of the
// card (the text, --bb3plus-muted, --bb3plus-border). A PNG image.
export function composeScreenshot(
    plot: HTMLCanvasElement,
    card: HTMLElement,
    groups: ScreenshotGroup[],
    logo: HTMLImageElement | undefined
) {
    const style = getComputedStyle(card);
    const textColor = style.color;
    const mutedColor =
        style.getPropertyValue("--bb3plus-muted").trim() || textColor;
    const borderColor =
        style.getPropertyValue("--bb3plus-border").trim() || mutedColor;

    // the plot on device pixels, the rest in px
    const ratio = window.devicePixelRatio || 1;
    const margin = Math.round(MARGIN * ratio);
    const width = (plot.width + 2 * margin) / ratio;
    const dividerY = (margin + plot.height) / ratio + DIVIDER_GAP;

    const measure = document.createElement("canvas").getContext("2d")!;
    const textWidth = (font: string, text: string) => {
        measure.font = font;
        return measure.measureText(text).width;
    };
    measure.letterSpacing = TITLE_LETTER_SPACING;
    const shown = groups.filter(group => group.items.length > 0);
    const titleWidth = Math.max(
        0,
        ...shown.map(group => textWidth(TITLE_FONT, group.title.toUpperCase()))
    );
    measure.letterSpacing = "0px";
    const itemsLeft = MARGIN + (titleWidth > 0 ? titleWidth + TITLE_GAP : 0);
    const logoWidth = logo
        ? (LOGO_HEIGHT * logo.naturalWidth) / logo.naturalHeight
        : 0;

    // the lines: a group starts a new one, an item that doesn't fit goes
    // to the next one
    const firstLineY = dividerY + 1 + FOOTER_PADDING;
    const titles: { title: string; y: number }[] = [];
    const placed: { item: ScreenshotItem; x: number; y: number }[] = [];
    let y = firstLineY;
    for (const group of shown) {
        titles.push({ title: group.title.toUpperCase(), y });
        let x = itemsLeft;
        for (const item of group.items) {
            const textLeft = item.bar ? BAR_WIDTH + BAR_GAP : 0;
            const itemWidth =
                textLeft +
                Math.max(
                    textWidth(LABEL_FONT, item.label),
                    textWidth(VALUE_FONT, item.value)
                );
            const right =
                width -
                MARGIN -
                (y == firstLineY && logo ? logoWidth + ITEM_GAP : 0);
            if (x > itemsLeft && x + itemWidth > right) {
                x = itemsLeft;
                y += LINE_HEIGHT + LINE_GAP;
            }
            placed.push({ item, x, y });
            x += itemWidth + ITEM_GAP;
        }
        y += LINE_HEIGHT + GROUP_GAP;
    }
    // at least the line of the logo
    const footerBottom = Math.max(y - GROUP_GAP, firstLineY + LINE_HEIGHT);
    const height = footerBottom + MARGIN;

    const image = document.createElement("canvas");
    image.width = plot.width + 2 * margin;
    image.height = Math.ceil(height * ratio);
    const ctx = image.getContext("2d")!;
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, image.width, image.height);
    ctx.drawImage(plot, margin, margin);

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = borderColor;
    ctx.fillRect(MARGIN, dividerY, width - 2 * MARGIN, 1);

    ctx.font = TITLE_FONT;
    ctx.letterSpacing = TITLE_LETTER_SPACING;
    ctx.fillStyle = mutedColor;
    ctx.textBaseline = "middle";
    for (const title of titles) {
        ctx.fillText(title.title, MARGIN, title.y + LINE_HEIGHT / 2);
    }
    ctx.letterSpacing = "0px";

    ctx.textBaseline = "top";
    for (const { item, x, y } of placed) {
        let textX = x;
        if (item.bar && item.color) {
            ctx.fillStyle = item.color;
            ctx.beginPath();
            ctx.roundRect(x, y + 2, BAR_WIDTH, LINE_HEIGHT - 4, BAR_WIDTH / 2);
            ctx.fill();
            textX += BAR_WIDTH + BAR_GAP;
        }
        ctx.font = LABEL_FONT;
        ctx.fillStyle = mutedColor;
        ctx.fillText(item.label, textX, y + 1);
        ctx.font = VALUE_FONT;
        ctx.fillStyle = item.color ?? textColor;
        ctx.fillText(item.value, textX, y + VALUE_TOP);
    }

    if (logo) {
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(
            logo,
            width - MARGIN - logoWidth,
            firstLineY + (LINE_HEIGHT - LOGO_HEIGHT) / 2,
            logoWidth,
            LOGO_HEIGHT
        );
    }

    const url = image.toDataURL("image/png");
    return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
}
