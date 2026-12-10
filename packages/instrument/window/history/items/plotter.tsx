import React from "react";
import { computed, makeObservable } from "mobx";
import { observer } from "mobx-react";

import { IStore } from "eez-studio-shared/store";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { IActivityLogEntry } from "instrument/window/history/activity-log";
import { AttachmentCard } from "instrument/window/history/feed";
import { DlogWaveform } from "instrument/window/waveform/dlog";
import {
    EMPTY_DLOG,
    IDlog,
    decodeDlog
} from "instrument/window/waveform/dlog-file";
import { IUnit } from "eez-studio-shared/units";
import { dlogUnitToStudioUnit } from "instrument/connection/file-type-utils";
import {
    isDlogBytes,
    convertPlotterToDlog
} from "instrument/window/waveform/convert-to-dlog";

////////////////////////////////////////////////////////////////////////////////

interface IPlotterHistoryItemMessage {
    variableNames: string[];
    numPoints: number;
    rate: number;
}

////////////////////////////////////////////////////////////////////////////////
// Plotly based plotter

export const PlotterHistoryItemComponent = observer(
    class PlotterHistoryItemComponent extends React.Component<{
        appStore: IAppStore;
        historyItem: PlotterHistoryItemWithPlotly;
    }> {
        chartDivRef = React.createRef<HTMLDivElement>();
        plotlyInitialized = false;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                variableNames: computed,
                isVariableNamesReady: computed,
                chartData: computed,
                chartLayout: computed,
                chartConfig: computed
            });
        }

        get startTime() {
            const data: Buffer = this.props.historyItem.data;
            return data.readDoubleLE(0);
        }

        get endTime() {
            const data: Buffer = this.props.historyItem.data;
            return data.readDoubleLE(
                data.length - (1 + this.variableNames.length) * 8
            );
        }

        get variableNames() {
            return this.props.historyItem.plotterMessage.variableNames;
        }

        get isVariableNamesReady() {
            return (
                this.variableNames &&
                Array.isArray(this.variableNames) &&
                this.variableNames.length > 0
            );
        }

        get numPoints() {
            return this.props.historyItem.plotterMessage.numPoints;
        }

        get rate() {
            return this.props.historyItem.plotterMessage.rate;
        }

        get chartData(): Plotly.Data[] {
            this.props.historyItem.loadData();

            if (
                !this.isVariableNamesReady ||
                !this.props.historyItem.data ||
                this.props.historyItem.data.length == 0
            ) {
                return [
                    {
                        type: "scatter",
                        x: [],
                        y: []
                    }
                ];
            }

            let x: Date[] = [];
            let y: number[][] = this.variableNames.map(() => []);

            const data: Buffer = this.props.historyItem.data;

            let duration = this.endTime - this.startTime;
            if (duration == 0) {
                duration = 1;
            }

            let offset = 0;
            for (let i = 0; offset + 8 <= data.length; i++) {
                x[i] = new Date(
                    this.startTime + (i / this.numPoints) * duration
                );
                offset += 8;

                for (
                    let j = 0;
                    j < this.variableNames.length && offset + 8 <= data.length;
                    j++
                ) {
                    y[j][i] = data.readDoubleLE(offset);
                    offset += 8;
                }
            }

            return this.variableNames.map((variableName, i) => ({
                type: "scatter",
                name: variableName,
                x,
                y: y[i]
            }));
        }

        get chartLayout() {
            return {
                width: 900,
                height: 540
            };
        }

        get chartConfig() {
            return {};
        }

        updateChart() {
            if (this.chartDivRef.current) {
                if (!this.plotlyInitialized) {
                    const Plotly =
                        require("plotly.js-dist-min") as typeof import("plotly.js-dist-min");

                    this.plotlyInitialized = true;

                    Plotly.newPlot(
                        this.chartDivRef.current!,
                        this.chartData,
                        this.chartLayout,
                        this.chartConfig
                    );
                } else {
                    const Plotly =
                        require("plotly.js-dist-min") as typeof import("plotly.js-dist-min");

                    Plotly.react(
                        this.chartDivRef.current!,
                        this.chartData,
                        this.chartLayout,
                        this.chartConfig
                    );
                }
            } else {
                this.plotlyInitialized = false;
            }
        }

        componentDidMount() {
            this.updateChart();
        }

        componentDidUpdate() {
            this.updateChart();
        }

        componentWillUnmount() {}

        render() {
            this.chartData;
            this.chartLayout;
            this.chartConfig;

            let body;
            if (!this.variableNames) {
                body = <p>Waiting for data ...</p>;
            } else {
                const numPoints = (
                    <p>
                        <span>Num points: </span>
                        {this.numPoints}
                    </p>
                );

                const rate = (
                    <p>
                        <span>Rate: </span>
                        {Math.round(this.rate)} points/sec
                    </p>
                );

                body = (
                    <>
                        {numPoints}
                        {rate}
                        <div ref={this.chartDivRef}></div>
                    </>
                );
            }

            return (
                <AttachmentCard
                    appStore={this.props.appStore}
                    historyItem={this.props.historyItem}
                    icon="chart"
                    tint="chart"
                    title="Plotter"
                    body={body}
                    noNote={true}
                />
            );
        }
    }
);

class PlotterHistoryItemWithPlotly extends HistoryItem {
    constructor(public store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);

        makeObservable(this, {
            plotterMessage: computed
        });
    }

    get plotterMessage() {
        return JSON.parse(this.message) as IPlotterHistoryItemMessage;
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <PlotterHistoryItemComponent
                appStore={appStore}
                historyItem={this}
            />
        );
    }
}

////////////////////////////////////////////////////////////////////////////////
// EEZ-Chart based plotter.
// Based on DLOG.

class PlotterHistoryItemWithEezChart extends DlogWaveform {
    constructor(public store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);
    }

    get plotterMessage() {
        return this.messageObject as IPlotterHistoryItemMessage;
    }

    override getDlogData(): Buffer | undefined {
        const data = this.data;
        if (!data) {
            return undefined;
        }
        const buf = Buffer.isBuffer(data)
            ? data
            : data instanceof Uint8Array
              ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
              : typeof data === "string"
                ? Buffer.from(data, "binary")
                : undefined;
        if (buf && isDlogBytes(buf)) {
            return buf;
        }
        return convertPlotterToDlog(this.plotterMessage, buf, this.date);
    }

    override get dlog(): IDlog<IUnit> {
        const dlogData = this.getDlogData();
        if (!dlogData) {
            return EMPTY_DLOG;
        }
        return decodeDlog(dlogData, dlogUnitToStudioUnit) ?? EMPTY_DLOG;
    }
}

////////////////////////////////////////////////////////////////////////////////
// EEZ-Chart plotter is used.

export const PlotterHistoryItem = true
    ? PlotterHistoryItemWithEezChart
    : PlotterHistoryItemWithPlotly;
