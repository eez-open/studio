import { registerWidget } from "../registry";
import { cloneJSON } from "../engine/clone-json";
import {
    ChartExecutionState,
    enableInstrumentItem,
    PlotlyChart
} from "./plotly-chart";

registerWidget({
    type: "PlotlyWidget",
    dependencies: ["plotly.js-dist-min"],

    create(context) {
        const data = context.watch("plotlyData");
        const layout = context.watch("layout");
        const config = context.watch("config");

        const getChart = () => ({
            data: cloneJSON(data.value),
            layout: cloneJSON(layout.value),
            config: cloneJSON(config.value)
        });

        enableInstrumentItem(
            context.getExecutionState<ChartExecutionState>(() => ({})),
            getChart
        );

        const chart = new PlotlyChart(context, getChart);

        return {
            update() {
                chart.draw();
            },

            destroy() {
                chart.destroy();
            }
        };
    },

    execute(context) {
        if (!context.getComponentExecutionState<ChartExecutionState>()) {
            context.setComponentExecutionState<ChartExecutionState>({});
        }
    }
});
