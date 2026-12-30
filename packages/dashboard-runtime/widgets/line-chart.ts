import type { DashboardComponentContext } from "../engine/component-context";
import { registerWidget } from "../registry";
import { getNumber } from "./helpers";
import {
    Chart,
    ChartExecutionState,
    enableInstrumentItem,
    PlotlyChart
} from "./plotly-chart";

// offsets of the expressions in the component, one expression for each line
const LABELS_PARAM = 0;
const VALUES_PARAM = 8;
const VISIBLE_PARAM = 16;

interface Point {
    xValue: any;
    lineValues: any[];
}

// changed by the flow, also when the widget is not visible
interface ExecutionState extends ChartExecutionState {
    // by the index of a line
    labels: string[];
    visible: boolean[];

    // sorted by xValue
    values: Point[];
}

const createExecutionState = (): ExecutionState => ({
    labels: [],
    visible: [],
    values: []
});

registerWidget({
    type: "LineChartWidget",
    dependencies: ["plotly.js-dist-min"],
    styles: {
        // drawn by plotly, see properties.markerStyle
        markerStyle: {
            states: {},
            properties: ["borderColor", "borderSize", "borderStyle"],
            getCSS: () => ({})
        }
    },
    // also lines, margin, backgroundColor and markerStyle, set by the build
    staticProperties: [
        "title",
        "displayModebar",
        "showLegend",
        "showGrid",
        "showZeroLines",
        "showXAxis",
        "xAxisTickSuffix",
        "xAxisRangeOption",
        "showYAxis",
        "yAxisTickSuffix",
        "yAxisRangeOption"
    ],

    create(context) {
        const { properties } = context.widget;

        const xAxisRangeFrom = context.watch("xAxisRangeFrom");
        const xAxisRangeTo = context.watch("xAxisRangeTo");
        const yAxisRangeFrom = context.watch("yAxisRangeFrom");
        const yAxisRangeTo = context.watch("yAxisRangeTo");
        const marker = context.watch("marker");

        const executionState =
            context.getExecutionState<ExecutionState>(createExecutionState);

        const getData = () => {
            const { labels, visible, values } = executionState;
            return (properties.lines as { color: string }[])
                .map(({ color }, i) => ({
                    x: values.map(({ xValue }) => xValue),
                    y: values.map(({ lineValues }) => lineValues[i]),
                    type: "scatter",
                    name: labels[i],
                    showlegend: properties.showLegend,
                    line: { color }
                }))
                .filter((_, i) => visible[i]);
        };

        const getMarkerShapes = () => {
            if (marker.value == undefined) {
                return undefined;
            }
            const { color, width, dash } = properties.markerStyle;
            return [
                {
                    type: "line",
                    x0: marker.value,
                    y0: 0,
                    x1: marker.value,
                    yref: "paper",
                    y1: 100,
                    line: {
                        color: color ? context.getColor(color) : "black",
                        width: width || 1,
                        dash: dash || "solid"
                    }
                }
            ];
        };

        const getLayout = () => {
            const backgroundColor = properties.backgroundColor
                ? context.getColor(properties.backgroundColor)
                : "white";

            const { top, right, bottom, left } = properties.margin;

            return {
                title: properties.title,
                xaxis: {
                    visible: properties.showXAxis,
                    showgrid: properties.showGrid,
                    zeroline: properties.showZeroLines,
                    range:
                        properties.xAxisRangeOption == "fixed"
                            ? [
                                  getNumber(xAxisRangeFrom, 0),
                                  getNumber(xAxisRangeTo, 4)
                              ]
                            : undefined,
                    ticksuffix: properties.xAxisTickSuffix
                },
                yaxis: {
                    visible: properties.showYAxis,
                    showgrid: properties.showGrid,
                    zeroline: properties.showZeroLines,
                    range:
                        properties.yAxisRangeOption == "fixed"
                            ? [
                                  getNumber(yAxisRangeFrom, 0),
                                  getNumber(yAxisRangeTo, 10)
                              ]
                            : undefined,
                    ticksuffix: properties.yAxisTickSuffix
                },
                shapes: getMarkerShapes(),
                margin: { t: top, r: right, b: bottom, l: left },
                plot_bgcolor: backgroundColor,
                paper_bgcolor: backgroundColor
            };
        };

        const getChart = (): Chart => ({
            data: getData(),
            layout: getLayout(),
            config: {
                autosizable: false,
                displayModeBar:
                    properties.displayModebar == "hover"
                        ? "hover"
                        : properties.displayModebar == "always"
            }
        });

        enableInstrumentItem(executionState, getChart);

        const chart = new PlotlyChart(context, getChart);

        const draw = () => {
            chart.draw();
        };

        return {
            update: draw,
            executed: draw,
            themeChanged: draw,

            destroy() {
                chart.destroy();
            }
        };
    },

    execute(context) {
        const executionState =
            context.getComponentExecutionState<ExecutionState>();
        if (!executionState) {
            // the first execution, at the start of the flow
            context.setComponentExecutionState(createExecutionState());
            return;
        }

        const isReset = context.getInputValue("reset") !== undefined;

        executionState.labels = context.getExpressionListParam(LABELS_PARAM);
        executionState.visible = context.getExpressionListParam(VISIBLE_PARAM);

        if (isReset) {
            context.clearInputValue("reset");
            executionState.values = [];
        } else {
            addPoint(context, executionState.values);
        }
    }
});

function addPoint(context: DashboardComponentContext, values: Point[]) {
    const maxPoints = context.evalProperty<number>("maxPoints")!;

    const xValue = context.evalProperty("xValue");
    if (xValue == undefined) {
        return;
    }

    const lineValues: any[] = context.getExpressionListParam(VALUES_PARAM);

    const i = values.findIndex(point => xValue <= point.xValue);
    if (i == -1) {
        values.push({ xValue, lineValues });
    } else if (xValue < values[i].xValue) {
        values.splice(i, 0, { xValue, lineValues });
    } else if (i < values.length - 1) {
        values[i].lineValues = lineValues;
    } else {
        // the last point can be repeated, that is a vertical line
        values.push({ xValue, lineValues });
    }

    if (values.length > maxPoints) {
        values.splice(0, values.length - maxPoints);
    }
}
