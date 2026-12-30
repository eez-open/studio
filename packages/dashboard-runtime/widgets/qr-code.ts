import { registerWidget } from "../registry";
import { getText } from "./helpers";
import QrCode from "./qrcodegen";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const BORDER = 1;

const ERROR_CORRECTIONS: { [name: string]: any } = {
    low: QrCode.Ecc.LOW,
    medium: QrCode.Ecc.MEDIUM,
    quartile: QrCode.Ecc.QUARTILE,
    high: QrCode.Ecc.HIGH
};

registerWidget({
    type: "QRCodeDashboardWidget",
    staticProperties: ["errorCorrection"],

    create(context) {
        const { errorCorrection, color, backgroundColor } =
            context.widget.properties;

        const svg = document.createElementNS(SVG_NAMESPACE, "svg");
        svg.setAttribute("stroke", "none");
        svg.style.objectFit = "contain";
        svg.style.width = "100%";
        svg.style.height = "100%";
        context.append(svg);

        const background = document.createElementNS(SVG_NAMESPACE, "rect");
        background.setAttribute("width", "100%");
        background.setAttribute("height", "100%");
        svg.appendChild(background);

        const modules = document.createElementNS(SVG_NAMESPACE, "path");
        svg.appendChild(modules);

        const data = context.watch("data");

        const setColors = () => {
            const lightColor = context.getColor(backgroundColor);
            // (undefined does not remove the previous color)
            context.element.style.backgroundColor = lightColor ?? "";
            background.setAttribute("fill", lightColor);
            modules.setAttribute("fill", context.getColor(color));
        };
        setColors();

        return {
            update() {
                const code = QrCode.encodeText(
                    getText(data.value),
                    ERROR_CORRECTIONS[errorCorrection] ?? QrCode.Ecc.HIGH
                );

                const size = code.size + 2 * BORDER;
                svg.setAttribute("viewBox", `0 0 ${size} ${size}`);

                const parts: string[] = [];
                for (let y = 0; y < code.size; y++) {
                    for (let x = 0; x < code.size; x++) {
                        if (code.getModule(x, y)) {
                            parts.push(
                                `M${x + BORDER},${y + BORDER}h1v1h-1z`
                            );
                        }
                    }
                }
                modules.setAttribute("d", parts.join(" "));
            },

            themeChanged: setColors
        };
    }
});
