import type { WidgetContext } from "../registry";

// the part of the library used here
interface Plotly {
    newPlot(
        element: HTMLElement,
        data: any,
        layout: any,
        config: any
    ): Promise<any>;
    react(
        element: HTMLElement,
        data: any,
        layout: any,
        config: any
    ): Promise<any>;
    purge(element: HTMLElement): void;
}

// loaded when the first chart is shown
function getPlotly() {
    return require("plotly.js-dist-min/plotly.min.js") as Plotly;
}

export interface Chart {
    // the chart is not created until there is some data
    data: any;
    layout: any;
    config: any;
}

// Chart of the size of the widget. The arrays and the objects of the chart must
// be new each time, because Plotly changes them and a changed array is
// recognized only if it is another array.
export class PlotlyChart {
    private element = document.createElement("div");

    private width = 0;
    private height = 0;
    private resizeObserver: ResizeObserver;

    private isCreated = false;
    private isDestroyed = false;

    // Plotly must not be called before the previous call is finished
    private isDrawing = false;
    private isChanged = false;

    constructor(
        private context: WidgetContext,
        private getChart: () => Chart
    ) {
        this.element.className = "EezStudio_Plotly";
        this.element.classList.toggle("interactive", context.isRunning);
        context.append(this.element);

        // called also at the start and when a hidden widget is shown
        this.resizeObserver = new ResizeObserver(this.onResize);
        this.resizeObserver.observe(context.element);
    }

    async draw() {
        this.isChanged = true;

        if (this.isDrawing) {
            return;
        }
        this.isDrawing = true;

        while (this.isChanged && !this.isDestroyed) {
            this.isChanged = false;
            try {
                await this.drawChart();
            } catch (err) {
                // error in the data entered by the user
                console.error(err);
            }
        }

        this.isDrawing = false;

        if (this.isDestroyed) {
            this.purge();
        }
    }

    destroy() {
        this.isDestroyed = true;
        this.resizeObserver.disconnect();
        if (!this.isDrawing) {
            this.purge();
        }
    }

    private async drawChart() {
        const { element, width, height } = this;
        if (width == 0 || height == 0) {
            return;
        }

        const { data, layout, config } = this.getChart();
        if (!data && !this.isCreated) {
            return;
        }

        const plotly = getPlotly();
        const draw = this.isCreated ? plotly.react : plotly.newPlot;
        this.isCreated = true;
        await draw(element, data ?? [], { ...layout, width, height }, config);
    }

    private purge() {
        if (this.isCreated) {
            this.isCreated = false;
            getPlotly().purge(this.element);
        }
    }

    private onResize = () => {
        // without the border
        const { clientWidth, clientHeight } = this.context.element;
        if (clientWidth == this.width && clientHeight == this.height) {
            return;
        }
        this.width = clientWidth;
        this.height = clientHeight;
        this.element.style.width = `${clientWidth}px`;
        this.element.style.height = `${clientHeight}px`;
        this.draw();
    };
}

////////////////////////////////////////////////////////////////////////////////

// Execution state used by the actions that add the chart to the history of an
// instrument.
export interface ChartExecutionState {
    getInstrumentItemData?: () => {
        itemType: string;
        message: Chart;
    };
}

export function enableInstrumentItem(
    executionState: ChartExecutionState,
    getChart: () => Chart
) {
    // it is also used after the widget is destroyed
    executionState.getInstrumentItemData = () => ({
        itemType: "instrument/plotly",
        message: getChart()
    });
}
