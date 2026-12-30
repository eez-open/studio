import { registerWidget } from "../registry";
import { PlotlyChart } from "./plotly-chart";

registerWidget({
    type: "GaugeWidget",
    dependencies: ["plotly.js-dist-min"],
    staticProperties: ["title", "color"],

    create(context) {
        const { title, color, margin } = context.widget.properties;

        const data = context.watch("data");
        const minRange = context.watch("minRange");
        const maxRange = context.watch("maxRange");

        const chart = new PlotlyChart(context, () => ({
            data: [
                {
                    domain: { x: [0, 1], y: [0, 1] },
                    value: data.value,
                    title: { text: title },
                    type: "indicator",
                    mode: "gauge+number",
                    gauge: {
                        bar: { color },
                        axis: {
                            range: [minRange.value, maxRange.value],
                            color
                        }
                    },
                    number: { valueformat: "f" }
                }
            ],
            layout: {
                margin: {
                    t: margin.top,
                    r: margin.right,
                    b: margin.bottom,
                    l: margin.left
                }
            },
            config: { displayModeBar: false, autosizable: false }
        }));

        return {
            update() {
                chart.draw();
            },

            destroy() {
                chart.destroy();
            }
        };
    }
});
