import React from "react";
import { action, computed, observable, runInAction, makeObservable } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { IUnit } from "eez-studio-shared/units";
import { Point, pointDistance } from "eez-studio-shared/geometry";
import { guid } from "eez-studio-shared/guid";
import { clamp } from "eez-studio-shared/util";

import { settingsController } from "home/settings";
import { formatNumber } from "instrument/window/waveform/ui/format";
import {
    getTickStep,
    getTicksWithStep,
    getTimeUnit,
    withSign
} from "instrument/window/waveform/ui/scope-common";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItemPreview } from "instrument/window/history/item-preview";
import type { ChartsDisplayOption } from "instrument/window/lists/common-tools";

////////////////////////////////////////////////////////////////////////////////

export const CONF_CURSOR_RADIUS = 8;

const AXIS_WIDTH = 56;
const PLOT_TOP = 24;
const PLOT_BOTTOM_GAP = 8;
const PLOT_RIGHT_PAD = 14;
const X_AXIS_HEIGHT = 26;
const WHEEL_ZOOM = 1.15;

export type ZoomMode = "default" | "all" | "custom";
export type ChartMode = "editable" | "interactive" | "preview";

export interface IAxisModel {
    unit: IUnit;

    minValue: number;
    maxValue: number;

    dynamic: {
        zoomMode: ZoomMode;
        from: number;
        to: number;
    };

    label: string;
    color: string;
}

export interface ITick {
    px: number;
    value: number;
    label: string;
}

export interface ICursor {
    visible: boolean;
    lineController?: ILineController;
    time: number;
    value: number;
    valueIndex: number;
    addPoint: boolean;
    error?: string;
    fillColor: string;
    strokeColor: string;
}

export interface MouseHandler {
    cursor: string;
    down(point: Point, event: PointerEvent): void;
    move(point: Point, event: PointerEvent): void;
    up(
        point: Point | undefined,
        event: PointerEvent | undefined,
        cancel: boolean
    ): void;
    updateCursor(event: PointerEvent | undefined, cursor: ICursor): void;
    render(): JSX.Element | null;
}

export interface ILineController {
    id: string;
    xAxisController: IAxisController;
    xMin: number;
    xMax: number;
    yAxisController: IAxisController;
    yMin: number;
    yMax: number;
    label: string;
    getNearestValuePoint(point: Point): Point;
    updateCursor(cursor: ICursor, point: Point, event: PointerEvent): void;
    addPoint(chartView: IChartView, cursor: ICursor): MouseHandler | undefined;
    onDragStart(
        chartView: IChartView,
        event: PointerEvent
    ): MouseHandler | undefined;
    render(clipId: string): JSX.Element;
    closestPoint(point: Point): Point | undefined;
}

export interface IAxisController {
    position: "x" | "y" | "yRight";
    from: number;
    to: number;
    range: number;
    scale: number;
    distance: number;
    distancePx: number;
    unit: IUnit;
    step: number;
    ticks: ITick[];
    chartsController: IChartsController;
    axisModel: IAxisModel;
    chartController: IChartController | undefined;
    minValue: number;
    maxValue: number;
    valueToPx(value: number): number;
    pxToValue(px: number): number;
    zoom(from: number, to: number): void;
    zoomAll(): void;
    zoomAroundValue(pivotValue: number, factor: number): void;
    panByDelta(deltaValue: number): void;
}

export interface IChartController {
    id: string;
    xAxisController: IAxisController;
    yAxisController: IAxisController;
    yAxisControllerOnRightSide?: IAxisController;
    chartsController: IChartsController;
    lineControllers: ILineController[];
    chartView: IChartView | undefined;
    chartViews: IChartView[];
    zoomAll(): void;
    onDragStart(
        chartView: IChartView,
        event: PointerEvent
    ): MouseHandler | undefined;
    customRender(): JSX.Element | null;
}

export interface IChartView {
    svg: SVGSVGElement | null;
    clipId: string;
    transformEventPoint(event: { clientX: number; clientY: number }): Point;
}

export interface IChartsController {
    mode: ChartMode;
    xAxisController: IAxisController;
    xAxisModel: IAxisModel;
    chartControllers: IChartController[];
    chartLeft: number;
    chartTop: number;
    chartRight: number;
    chartBottom: number;
    chartWidth: number;
    chartHeight: number;
    chartViewWidth: number | undefined;
    chartViewHeight: number | undefined;
    hasRightAxis: boolean;
    zoomAll(): void;
    destroy(): void;
}

////////////////////////////////////////////////////////////////////////////////

function getThemeColors() {
    const dark = settingsController.isDarkTheme;
    return dark
        ? {
              dark: true,
              gridColor: "rgba(160, 160, 160, 0.22)",
              frameColor: "rgba(160, 160, 160, 0.35)",
              textColor: "#e5e7eb",
              mutedColor: "#9ca3af",
              zoomFill: "rgba(110, 168, 254, 0.18)",
              zoomStroke: "rgba(110, 168, 254, 0.85)",
              readoutBg: "rgba(38, 42, 48, 0.94)",
              readoutBorder: "rgba(255, 255, 255, 0.16)",
              readoutText: "#f3f4f6",
              errorBg: "rgba(180, 35, 24, 0.94)",
              errorText: "#ffffff"
          }
        : {
              dark: false,
              gridColor: "rgba(128, 128, 128, 0.25)",
              frameColor: "rgba(128, 128, 128, 0.45)",
              textColor: "#1f2937",
              mutedColor: "#6b7280",
              zoomFill: "rgba(13, 110, 253, 0.14)",
              zoomStroke: "rgba(13, 110, 253, 0.8)",
              readoutBg: "rgba(24, 24, 27, 0.9)",
              readoutBorder: "rgba(0, 0, 0, 0.15)",
              readoutText: "#ffffff",
              errorBg: "rgba(180, 35, 24, 0.94)",
              errorText: "#ffffff"
          };
}

////////////////////////////////////////////////////////////////////////////////

export class AxisController implements IAxisController {
    constructor(
        public position: "x" | "y" | "yRight",
        public chartsController: IChartsController,
        public chartController: IChartController | undefined,
        public axisModel: IAxisModel
    ) {
        makeObservable(this, {
            minValue: computed,
            maxValue: computed,
            from: computed,
            to: computed,
            range: computed,
            distance: computed,
            distancePx: computed,
            scale: computed,
            step: computed,
            ticks: computed,
            zoom: action,
            zoomAll: action,
            zoomAroundValue: action,
            panByDelta: action
        });
    }

    get unit() {
        return this.axisModel.unit;
    }

    get minValue(): number {
        return this.axisModel.minValue;
    }

    get maxValue(): number {
        const max = this.axisModel.maxValue;
        return max > this.minValue ? max : this.minValue + 1;
    }

    get from(): number {
        const dyn = this.axisModel.dynamic;
        if (dyn.zoomMode === "custom" && dyn.to > dyn.from) {
            return clamp(dyn.from, this.minValue, this.maxValue);
        }
        return this.minValue;
    }

    get to(): number {
        const dyn = this.axisModel.dynamic;
        if (dyn.zoomMode === "custom" && dyn.to > dyn.from) {
            const clampedTo = clamp(dyn.to, this.minValue, this.maxValue);
            return clampedTo > this.from ? clampedTo : this.maxValue;
        }
        return this.maxValue;
    }

    get range(): number {
        return Math.max(1e-12, this.maxValue - this.minValue);
    }

    get distance(): number {
        return Math.max(1e-12, this.to - this.from);
    }

    get distancePx(): number {
        return this.position === "x"
            ? this.chartsController.chartWidth
            : this.chartsController.chartHeight;
    }

    get scale(): number {
        return this.distancePx / this.distance;
    }

    get step(): number {
        const targetTicks =
            this.position === "x"
                ? Math.max(2, this.distancePx / 100)
                : Math.max(2, this.distancePx / 40);
        return getTickStep(this.from, this.to, targetTicks);
    }

    get ticks(): ITick[] {
        const values = getTicksWithStep(this.from, this.to, this.step);
        if (this.position === "x") {
            const largest = Math.max(Math.abs(this.from), Math.abs(this.to));
            const timeUnit = getTimeUnit(largest);
            return values.map(value => ({
                value,
                px: this.valueToPx(value),
                label: withSign(
                    formatNumber(value * timeUnit.scale, 4),
                    value,
                    false
                )
            }));
        }
        return values.map(value => ({
            value,
            px: this.valueToPx(value),
            label: withSign(formatNumber(value, 4), value, false)
        }));
    }

    valueToPx(value: number): number {
        return (value - this.from) * this.scale;
    }

    pxToValue(px: number): number {
        return this.from + px / this.scale;
    }

    zoom(from: number, to: number) {
        const minSpan = Math.max(1e-9, this.range * 1e-5);
        let nextFrom = Math.min(from, to);
        let nextTo = Math.max(from, to);

        if (nextTo - nextFrom < minSpan) {
            const mid = (nextFrom + nextTo) / 2;
            nextFrom = mid - minSpan / 2;
            nextTo = mid + minSpan / 2;
        }

        if (nextFrom < this.minValue) {
            nextTo = Math.min(this.maxValue, nextTo + (this.minValue - nextFrom));
            nextFrom = this.minValue;
        }
        if (nextTo > this.maxValue) {
            nextFrom = Math.max(
                this.minValue,
                nextFrom - (nextTo - this.maxValue)
            );
            nextTo = this.maxValue;
        }

        if (
            nextFrom <= this.minValue + this.range * 1e-6 &&
            nextTo >= this.maxValue - this.range * 1e-6
        ) {
            this.zoomAll();
            return;
        }

        this.axisModel.dynamic.zoomMode = "custom";
        this.axisModel.dynamic.from = nextFrom;
        this.axisModel.dynamic.to = nextTo;
    }

    zoomAll() {
        this.axisModel.dynamic.zoomMode = "all";
        this.axisModel.dynamic.from = this.minValue;
        this.axisModel.dynamic.to = this.maxValue;
    }

    zoomAroundValue(pivotValue: number, factor: number) {
        const currentSpan = this.distance;
        const minSpan = Math.max(1e-9, this.range * 1e-5);
        const newSpan = clamp(currentSpan * factor, minSpan, this.range);
        const ratio = clamp((pivotValue - this.from) / currentSpan, 0, 1);
        const newFrom = pivotValue - ratio * newSpan;
        const newTo = newFrom + newSpan;
        this.zoom(newFrom, newTo);
    }

    panByDelta(deltaValue: number) {
        const span = this.distance;
        if (span >= this.range - this.range * 1e-6) {
            return;
        }
        const newFrom = clamp(
            this.from + deltaValue,
            this.minValue,
            this.maxValue - span
        );
        this.zoom(newFrom, newFrom + span);
    }
}

////////////////////////////////////////////////////////////////////////////////

export abstract class LineController implements ILineController {
    private _yAxisController: IAxisController;

    constructor(public id: string, yAxisController: IAxisController) {
        makeObservable(this, {
            xMin: computed,
            xMax: computed
        });
        this._yAxisController = yAxisController;
    }

    get xAxisController() {
        return this.yAxisController.chartsController.xAxisController;
    }

    get xMin(): number {
        return this.xAxisController.axisModel.minValue;
    }

    get xMax(): number {
        return this.xAxisController.axisModel.maxValue;
    }

    get yAxisController() {
        return this._yAxisController;
    }

    abstract get yMin(): number;
    abstract get yMax(): number;

    get label() {
        return this.yAxisController.axisModel.label;
    }

    abstract getNearestValuePoint(point: Point): Point;

    updateCursor(
        cursor: ICursor | undefined,
        point: Point,
        _event: PointerEvent
    ): void {
        if (cursor) {
            const { x, y } = this.getNearestValuePoint(point);
            if (!isNaN(x) && !isNaN(y)) {
                cursor.visible = true;
                cursor.lineController = this;
                cursor.time = x;
                cursor.value = y;
            }
        }
    }

    addPoint(_chartView: IChartView, _cursor: ICursor): MouseHandler | undefined {
        return undefined;
    }

    onDragStart(
        _chartView: IChartView,
        _event: PointerEvent
    ): MouseHandler | undefined {
        return undefined;
    }

    abstract render(clipId: string): JSX.Element;

    closestPoint(point: Point): Point | undefined {
        const { x, y } = this.getNearestValuePoint(point);
        return {
            x: this.xAxisController.valueToPx(x),
            y: this.yAxisController.valueToPx(y)
        };
    }
}

////////////////////////////////////////////////////////////////////////////////

export class ChartController implements IChartController {
    yAxisController: IAxisController;
    yAxisControllerOnRightSide?: IAxisController;
    lineControllers: ILineController[] = [];
    chartViews: IChartView[] = [];

    constructor(public chartsController: IChartsController, public id: string) {
        makeObservable(this, {
            zoomAll: action
        });
    }

    get xAxisController() {
        return this.chartsController.xAxisController;
    }

    createYAxisController(model: IAxisModel) {
        this.yAxisController = new AxisController(
            "y",
            this.chartsController,
            this,
            model
        );
    }

    createYAxisControllerOnRightSide(model: IAxisModel) {
        this.yAxisControllerOnRightSide = new AxisController(
            "yRight",
            this.chartsController,
            this,
            model
        );
    }

    get chartView(): IChartView | undefined {
        for (const cv of this.chartViews) {
            if (cv.svg) {
                const r = cv.svg.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) {
                    return cv;
                }
            }
        }
        return this.chartViews[0];
    }

    onDragStart(
        chartView: IChartView,
        event: PointerEvent
    ): MouseHandler | undefined {
        for (const lc of this.lineControllers) {
            const handler = lc.onDragStart(chartView, event);
            if (handler) {
                return handler;
            }
        }
        return undefined;
    }

    zoomAll() {
        this.yAxisController.zoomAll();
        if (this.yAxisControllerOnRightSide) {
            this.yAxisControllerOnRightSide.zoomAll();
        }
    }

    customRender(): JSX.Element | null {
        return null;
    }
}

////////////////////////////////////////////////////////////////////////////////

export class ChartsController implements IChartsController {
    xAxisController: IAxisController;
    chartControllers: IChartController[] = [];
    chartViewWidth: number | undefined = undefined;
    chartViewHeight: number | undefined = undefined;

    constructor(public mode: ChartMode, public xAxisModel: IAxisModel) {
        makeObservable(this, {
            chartControllers: observable.shallow,
            chartViewWidth: observable,
            chartViewHeight: observable,
            hasRightAxis: computed,
            chartLeft: computed,
            chartRight: computed,
            chartTop: computed,
            chartBottom: computed,
            chartWidth: computed,
            chartHeight: computed,
            zoomAll: action.bound
        });

        this.xAxisController = new AxisController(
            "x",
            this,
            undefined,
            xAxisModel
        );
    }

    get hasRightAxis(): boolean {
        return this.chartControllers.some(c => !!c.yAxisControllerOnRightSide);
    }

    get chartLeft(): number {
        return AXIS_WIDTH;
    }

    get chartRight(): number {
        const w = this.chartViewWidth ?? 400;
        return Math.max(
            this.chartLeft + 10,
            w - (this.hasRightAxis ? AXIS_WIDTH : PLOT_RIGHT_PAD)
        );
    }

    get chartWidth(): number {
        return Math.max(10, this.chartRight - this.chartLeft);
    }

    get chartTop(): number {
        return PLOT_TOP;
    }

    get chartBottom(): number {
        const h = this.chartViewHeight ?? 200;
        return Math.max(this.chartTop + 10, h - PLOT_BOTTOM_GAP);
    }

    get chartHeight(): number {
        return Math.max(10, this.chartBottom - this.chartTop);
    }

    zoomAll() {
        this.xAxisController.zoomAll();
        for (const c of this.chartControllers) {
            c.zoomAll();
        }
    }

    destroy() {}
}

////////////////////////////////////////////////////////////////////////////////
// Snap to grid helper (snaps to half-step or tick multiples unless Shift held)

export function getSnapToValue(
    event: PointerEvent | undefined,
    value: number,
    axisController: IAxisController
): number {
    if (event && event.shiftKey) {
        return value;
    }
    const step = axisController.step;
    if (!(step > 0)) {
        return value;
    }
    const snapStep = step / 2;
    const snapped = Math.round(value / snapStep) * snapStep;
    return clamp(
        +snapped.toPrecision(12),
        axisController.minValue,
        axisController.maxValue
    );
}

////////////////////////////////////////////////////////////////////////////////
// Mouse handlers (box zoom & pan, matching ScopeView gestures)

class BoxZoomMouseHandler implements MouseHandler {
    cursor = "crosshair";
    x0 = 0;
    y0 = 0;
    x1 = 0;
    y1 = 0;

    constructor(private chartController: IChartController) {
        makeObservable(this, {
            x0: observable,
            y0: observable,
            x1: observable,
            y1: observable,
            down: action,
            move: action
        });
    }

    down(point: Point) {
        this.x0 = this.x1 = point.x;
        this.y0 = this.y1 = point.y;
    }

    move(point: Point) {
        this.x1 = point.x;
        this.y1 = point.y;
    }

    up(
        _point: Point | undefined,
        _event: PointerEvent | undefined,
        cancel: boolean
    ) {
        if (cancel) {
            return;
        }
        const dx = Math.abs(this.x1 - this.x0);
        const dy = Math.abs(this.y1 - this.y0);
        if (dx < 5 && dy < 5) {
            return;
        }
        const xAxis = this.chartController.xAxisController;
        const yAxis = this.chartController.yAxisController;
        const yRight = this.chartController.yAxisControllerOnRightSide;

        runInAction(() => {
            if (dx >= 5) {
                xAxis.zoom(
                    xAxis.pxToValue(Math.min(this.x0, this.x1)),
                    xAxis.pxToValue(Math.max(this.x0, this.x1))
                );
            }
            if (dy >= 5) {
                yAxis.zoom(
                    yAxis.pxToValue(Math.min(this.y0, this.y1)),
                    yAxis.pxToValue(Math.max(this.y0, this.y1))
                );
                if (yRight) {
                    yRight.zoom(
                        yRight.pxToValue(Math.min(this.y0, this.y1)),
                        yRight.pxToValue(Math.max(this.y0, this.y1))
                    );
                }
            }
        });
    }

    updateCursor(_event: PointerEvent | undefined, cursor: ICursor) {
        cursor.visible = false;
    }

    render() {
        const dx = Math.abs(this.x1 - this.x0);
        const dy = Math.abs(this.y1 - this.y0);
        if (dx < 3 && dy < 3) {
            return null;
        }
        const cc = this.chartController.chartsController;
        const colors = getThemeColors();
        const x = cc.chartLeft + Math.min(this.x0, this.x1);
        const y = cc.chartBottom - Math.max(this.y0, this.y1);
        return (
            <rect
                x={x}
                y={y}
                width={dx}
                height={dy}
                fill={colors.zoomFill}
                stroke={colors.zoomStroke}
                strokeWidth={1}
                style={{ pointerEvents: "none" }}
            />
        );
    }
}

class PanPlotMouseHandler implements MouseHandler {
    cursor = "grabbing";
    private lastClientX = 0;
    private lastClientY = 0;

    constructor(private chartController: IChartController) {}

    down(_point: Point, event: PointerEvent) {
        this.lastClientX = event.clientX;
        this.lastClientY = event.clientY;
    }

    move(_point: Point, event: PointerEvent) {
        const dx = event.clientX - this.lastClientX;
        const dy = event.clientY - this.lastClientY;
        this.lastClientX = event.clientX;
        this.lastClientY = event.clientY;

        const xAxis = this.chartController.xAxisController;
        const yAxis = this.chartController.yAxisController;
        const yRight = this.chartController.yAxisControllerOnRightSide;

        runInAction(() => {
            if (dx !== 0) {
                xAxis.panByDelta(-dx / xAxis.scale);
            }
            if (dy !== 0) {
                yAxis.panByDelta(dy / yAxis.scale);
                if (yRight) {
                    yRight.panByDelta(dy / yRight.scale);
                }
            }
        });
    }

    up() {}

    updateCursor(_event: PointerEvent | undefined, cursor: ICursor) {
        cursor.visible = false;
    }

    render() {
        return null;
    }
}

class PanAxisMouseHandler implements MouseHandler {
    cursor: string;
    private lastClient = 0;

    constructor(private axisController: IAxisController) {
        this.cursor =
            axisController.position === "x" ? "ew-resize" : "ns-resize";
    }

    down(_point: Point, event: PointerEvent) {
        this.lastClient =
            this.axisController.position === "x"
                ? event.clientX
                : event.clientY;
    }

    move(_point: Point, event: PointerEvent) {
        const cur =
            this.axisController.position === "x"
                ? event.clientX
                : event.clientY;
        const deltaPx = cur - this.lastClient;
        this.lastClient = cur;
        if (deltaPx === 0) {
            return;
        }
        const deltaVal =
            this.axisController.position === "x"
                ? -deltaPx / this.axisController.scale
                : deltaPx / this.axisController.scale;
        this.axisController.panByDelta(deltaVal);
    }

    up() {}

    updateCursor(_event: PointerEvent | undefined, cursor: ICursor) {
        cursor.visible = false;
    }

    render() {
        return null;
    }
}

////////////////////////////////////////////////////////////////////////////////
// Single chart SVG view (grid, Y axes, traces, interactive editing & zoom)

const ChartView = observer(
    class ChartView
        extends React.Component<{
            chartController: IChartController;
            isFirst: boolean;
        }>
        implements IChartView
    {
        svg: SVGSVGElement | null = null;
        clipId = "clip_" + guid();
        resizeObserver: ResizeObserver | undefined;

        mouseHandler: MouseHandler | undefined = undefined;
        activePointerId: number | undefined = undefined;
        suppressContextMenu = false;

        cursor: ICursor = {
            visible: false,
            lineController: undefined,
            time: 0,
            value: 0,
            valueIndex: -1,
            addPoint: false,
            error: undefined,
            fillColor: "",
            strokeColor: ""
        };

        hoverZone: "plot" | "yLeft" | "yRight" | "none" = "none";

        constructor(props: any) {
            super(props);
            makeObservable(this, {
                mouseHandler: observable.ref,
                cursor: observable,
                hoverZone: observable
            });
        }

        componentDidMount() {
            this.props.chartController.chartViews.push(this);
            if (this.svg) {
                this.svg.addEventListener("wheel", this.onWheel, {
                    passive: false
                });
                if (this.props.isFirst) {
                    this.resizeObserver = new ResizeObserver(entries => {
                        for (const entry of entries) {
                            const { width, height } = entry.contentRect;
                            if (width > 0 && height > 0) {
                                runInAction(() => {
                                    this.props.chartController.chartsController.chartViewWidth =
                                        width;
                                    this.props.chartController.chartsController.chartViewHeight =
                                        height;
                                });
                            }
                        }
                    });
                    this.resizeObserver.observe(this.svg);
                }
            }
        }

        componentWillUnmount() {
            const idx = this.props.chartController.chartViews.indexOf(this);
            if (idx !== -1) {
                this.props.chartController.chartViews.splice(idx, 1);
            }
            if (this.svg) {
                this.svg.removeEventListener("wheel", this.onWheel);
            }
            if (this.resizeObserver) {
                this.resizeObserver.disconnect();
                this.resizeObserver = undefined;
            }
            document.removeEventListener("keydown", this.onDocumentKeyDown, true);
        }

        // Convert client coords to plot-local (x from chartLeft, y from chartBottom upward)
        transformEventPoint(event: { clientX: number; clientY: number }): Point {
            if (!this.svg) {
                return { x: 0, y: 0 };
            }
            const rect = this.svg.getBoundingClientRect();
            const cc = this.props.chartController.chartsController;
            return {
                x: event.clientX - rect.left - cc.chartLeft,
                y: cc.chartBottom - (event.clientY - rect.top)
            };
        }

        private hitZone(event: {
            clientX: number;
            clientY: number;
        }): "plot" | "yLeft" | "yRight" | "none" {
            if (!this.svg) {
                return "none";
            }
            const rect = this.svg.getBoundingClientRect();
            const sx = event.clientX - rect.left;
            const sy = event.clientY - rect.top;
            const cc = this.props.chartController.chartsController;

            if (sy < cc.chartTop || sy > cc.chartBottom) {
                return "none";
            }
            if (sx < cc.chartLeft) {
                return "yLeft";
            }
            if (
                sx > cc.chartRight &&
                this.props.chartController.yAxisControllerOnRightSide
            ) {
                return "yRight";
            }
            if (sx >= cc.chartLeft && sx <= cc.chartRight) {
                return "plot";
            }
            return "none";
        }

        onWheel = (event: WheelEvent) => {
            const cc = this.props.chartController.chartsController;
            if (cc.mode === "preview") {
                return;
            }
            const zone = this.hitZone(event);
            if (zone === "none") {
                return;
            }
            event.preventDefault();

            const delta =
                event.deltaY *
                (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 300 : 1);
            const factor = Math.pow(WHEEL_ZOOM, delta / 100);
            const pt = this.transformEventPoint(event);
            const xAxis = this.props.chartController.xAxisController;
            const yAxis = this.props.chartController.yAxisController;
            const yRight = this.props.chartController.yAxisControllerOnRightSide;

            runInAction(() => {
                if (zone === "yLeft") {
                    yAxis.zoomAroundValue(yAxis.pxToValue(pt.y), factor);
                } else if (zone === "yRight" && yRight) {
                    yRight.zoomAroundValue(yRight.pxToValue(pt.y), factor);
                } else if (event.ctrlKey || event.metaKey) {
                    yAxis.zoomAroundValue(yAxis.pxToValue(pt.y), factor);
                    if (yRight) {
                        yRight.zoomAroundValue(yRight.pxToValue(pt.y), factor);
                    }
                } else {
                    xAxis.zoomAroundValue(xAxis.pxToValue(pt.x), factor);
                }
            });
        };

        private updateHoverCursor(event: PointerEvent) {
            const cc = this.props.chartController.chartsController;
            if (cc.mode !== "editable") {
                runInAction(() => {
                    this.cursor.visible = false;
                });
                return;
            }
            const zone = this.hitZone(event);
            if (zone !== "plot") {
                runInAction(() => {
                    this.cursor.visible = false;
                });
                return;
            }

            const point = this.transformEventPoint(event);
            const lines = this.props.chartController.lineControllers;
            let bestLine: ILineController | undefined;
            let minDist = Infinity;
            for (const lc of lines) {
                const cp = lc.closestPoint(point);
                if (cp) {
                    const d = pointDistance(point, cp);
                    if (d < minDist) {
                        minDist = d;
                        bestLine = lc;
                    }
                }
            }
            if (!bestLine) {
                bestLine = lines[0];
            }

            runInAction(() => {
                this.cursor.visible = false;
                this.cursor.addPoint = false;
                this.cursor.error = undefined;
                if (bestLine) {
                    bestLine.updateCursor(this.cursor, point, event);
                }
            });
        }

        private onDocumentKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape" && this.mouseHandler) {
                event.preventDefault();
                event.stopPropagation();
                this.finishDrag(undefined, undefined, true);
            }
        };

        private finishDrag(
            point: Point | undefined,
            event: PointerEvent | undefined,
            cancel: boolean
        ) {
            const handler = this.mouseHandler;
            if (!handler) {
                return;
            }
            document.removeEventListener(
                "keydown",
                this.onDocumentKeyDown,
                true
            );
            if (
                this.svg &&
                this.activePointerId !== undefined &&
                this.svg.hasPointerCapture(this.activePointerId)
            ) {
                try {
                    this.svg.releasePointerCapture(this.activePointerId);
                } catch {}
            }
            this.activePointerId = undefined;

            runInAction(() => {
                this.mouseHandler = undefined;
                handler.up(point, event, cancel);
            });
        }

        onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
            const cc = this.props.chartController.chartsController;
            if (cc.mode === "preview") {
                return;
            }

            const nativeEvent = event.nativeEvent;
            const zone = this.hitZone(nativeEvent);
            if (zone === "none") {
                return;
            }

            let handler: MouseHandler | undefined;

            if (zone === "yLeft") {
                handler = new PanAxisMouseHandler(
                    this.props.chartController.yAxisController
                );
            } else if (
                zone === "yRight" &&
                this.props.chartController.yAxisControllerOnRightSide
            ) {
                handler = new PanAxisMouseHandler(
                    this.props.chartController.yAxisControllerOnRightSide
                );
            } else if (
                nativeEvent.shiftKey ||
                nativeEvent.button === 1 ||
                nativeEvent.button === 2
            ) {
                if (nativeEvent.button === 2) {
                    this.suppressContextMenu = true;
                }
                handler = new PanPlotMouseHandler(this.props.chartController);
            } else if (nativeEvent.button === 0) {
                handler = this.props.chartController.onDragStart(
                    this,
                    nativeEvent
                );

                if (
                    !handler &&
                    cc.mode === "editable" &&
                    this.cursor.visible &&
                    this.cursor.addPoint &&
                    this.cursor.lineController
                ) {
                    handler = this.cursor.lineController.addPoint(
                        this,
                        this.cursor
                    );
                }

                if (!handler && cc.mode === "interactive") {
                    handler = new BoxZoomMouseHandler(
                        this.props.chartController
                    );
                }
            }

            if (!handler) {
                return;
            }

            const point = this.transformEventPoint(nativeEvent);
            this.activePointerId = nativeEvent.pointerId;
            try {
                this.svg?.setPointerCapture(nativeEvent.pointerId);
            } catch {}
            document.addEventListener("keydown", this.onDocumentKeyDown, true);

            runInAction(() => {
                this.mouseHandler = handler;
                handler!.down(point, nativeEvent);
                handler!.updateCursor(nativeEvent, this.cursor);
            });

            event.preventDefault();
        };

        onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
            const cc = this.props.chartController.chartsController;
            if (cc.mode === "preview") {
                return;
            }
            const nativeEvent = event.nativeEvent;
            const point = this.transformEventPoint(nativeEvent);

            if (this.mouseHandler) {
                runInAction(() => {
                    this.mouseHandler!.move(point, nativeEvent);
                    this.mouseHandler!.updateCursor(nativeEvent, this.cursor);
                });
                return;
            }

            const zone = this.hitZone(nativeEvent);
            if (zone !== this.hoverZone) {
                runInAction(() => {
                    this.hoverZone = zone;
                });
            }
            this.updateHoverCursor(nativeEvent);
        };

        onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
            if (this.mouseHandler) {
                const nativeEvent = event.nativeEvent;
                this.finishDrag(
                    this.transformEventPoint(nativeEvent),
                    nativeEvent,
                    false
                );
                this.updateHoverCursor(nativeEvent);
            }
        };

        onPointerCancel = (event: React.PointerEvent<SVGSVGElement>) => {
            if (this.mouseHandler) {
                this.finishDrag(undefined, event.nativeEvent, true);
            }
        };

        onPointerLeave = () => {
            if (!this.mouseHandler) {
                runInAction(() => {
                    this.hoverZone = "none";
                    this.cursor.visible = false;
                });
            }
        };

        onDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
            const cc = this.props.chartController.chartsController;
            if (cc.mode === "preview") {
                return;
            }
            const zone = this.hitZone(event.nativeEvent);
            if (zone === "yLeft") {
                this.props.chartController.yAxisController.zoomAll();
            } else if (
                zone === "yRight" &&
                this.props.chartController.yAxisControllerOnRightSide
            ) {
                this.props.chartController.yAxisControllerOnRightSide.zoomAll();
            } else if (zone === "plot" && cc.mode === "interactive") {
                cc.zoomAll();
            }
        };

        onContextMenu = (event: React.MouseEvent<SVGSVGElement>) => {
            if (this.suppressContextMenu) {
                this.suppressContextMenu = false;
                event.preventDefault();
            }
        };

        private renderCursor(colors: ReturnType<typeof getThemeColors>) {
            const c = this.cursor;
            if (!c.visible || !c.lineController) {
                return null;
            }
            const cc = this.props.chartController.chartsController;
            const xAxis = c.lineController.xAxisController;
            const yAxis = c.lineController.yAxisController;
            const cx = cc.chartLeft + xAxis.valueToPx(c.time);
            const cy = cc.chartBottom - yAxis.valueToPx(c.value);
            const traceColor = yAxis.axisModel.color;

            const timeText = xAxis.unit.formatValue(c.time);
            const valText = yAxis.unit.formatValue(c.value);
            const labelText = c.error
                ? c.error
                : `${timeText}, ${valText}`;

            const approxWidth = Math.max(72, labelText.length * 6.8 + 14);
            const boxHeight = 20;
            let bx = cx + 12;
            if (bx + approxWidth > cc.chartRight - 2) {
                bx = cx - approxWidth - 12;
            }
            bx = clamp(bx, cc.chartLeft + 2, Math.max(cc.chartLeft + 2, cc.chartRight - approxWidth - 2));
            let by = cy - boxHeight - 8;
            if (by < cc.chartTop + 2) {
                by = cy + 12;
            }

            return (
                <g className="EezStudio_ChartView_Cursor">
                    {c.addPoint && !c.error && (
                        <>
                            <circle
                                cx={cx}
                                cy={cy}
                                r={CONF_CURSOR_RADIUS}
                                fill={colors.dark ? "#1e1e1e" : "#ffffff"}
                                stroke={traceColor}
                                strokeWidth={2}
                            />
                            <line
                                x1={cx - 4}
                                y1={cy}
                                x2={cx + 4}
                                y2={cy}
                                stroke={traceColor}
                                strokeWidth={1.5}
                            />
                            <line
                                x1={cx}
                                y1={cy - 4}
                                x2={cx}
                                y2={cy + 4}
                                stroke={traceColor}
                                strokeWidth={1.5}
                            />
                        </>
                    )}
                    {c.error && (
                        <circle
                            cx={cx}
                            cy={cy}
                            r={CONF_CURSOR_RADIUS}
                            fill={colors.errorBg}
                            stroke={colors.errorBg}
                            strokeWidth={2}
                        />
                    )}
                    <rect
                        x={bx}
                        y={by}
                        width={approxWidth}
                        height={boxHeight}
                        rx={4}
                        fill={c.error ? colors.errorBg : colors.readoutBg}
                        stroke={c.error ? colors.errorBg : colors.readoutBorder}
                        strokeWidth={1}
                    />
                    <text
                        x={bx + approxWidth / 2}
                        y={by + boxHeight / 2 + 1}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={c.error ? colors.errorText : colors.readoutText}
                        fontSize={11}
                    >
                        {labelText}
                    </text>
                </g>
            );
        }

        render() {
            const chartController = this.props.chartController;
            const cc = chartController.chartsController;
            const xAxis = chartController.xAxisController;
            const yAxis = chartController.yAxisController;
            const yRight = chartController.yAxisControllerOnRightSide;
            const colors = getThemeColors();

            const cursorStyle = this.mouseHandler
                ? this.mouseHandler.cursor
                : this.hoverZone === "yLeft" || this.hoverZone === "yRight"
                  ? "ns-resize"
                  : this.cursor.visible && this.cursor.addPoint && !this.cursor.error
                    ? "copy"
                    : "default";

            const yTitle = yAxis.unit.unitSymbol
                ? `${yAxis.axisModel.label} (${yAxis.unit.unitSymbol})`
                : yAxis.axisModel.label;

            const yRightTitle =
                yRight &&
                (yRight.unit.unitSymbol
                    ? `${yRight.axisModel.label} (${yRight.unit.unitSymbol})`
                    : yRight.axisModel.label);

            return (
                <div className="EezStudio_ChartContainer">
                    <svg
                        ref={ref => (this.svg = ref)}
                        className="EezStudio_Chart"
                        style={{ cursor: cursorStyle }}
                        onPointerDown={this.onPointerDown}
                        onPointerMove={this.onPointerMove}
                        onPointerUp={this.onPointerUp}
                        onPointerCancel={this.onPointerCancel}
                        onPointerLeave={this.onPointerLeave}
                        onDoubleClick={this.onDoubleClick}
                        onContextMenu={this.onContextMenu}
                    >
                        <defs>
                            <clipPath id={this.clipId}>
                                <rect
                                    x={cc.chartLeft}
                                    y={cc.chartTop}
                                    width={cc.chartWidth}
                                    height={cc.chartHeight}
                                />
                            </clipPath>
                        </defs>

                        {/* Grid lines (X vertical + primary Y horizontal) */}
                        <g className="EezStudio_Chart_Grid">
                            {xAxis.ticks.map((tick, i) => {
                                const x = Math.round(cc.chartLeft + tick.px) + 0.5;
                                return (
                                    <line
                                        key={`gx-${i}`}
                                        x1={x}
                                        y1={cc.chartTop}
                                        x2={x}
                                        y2={cc.chartBottom}
                                        stroke={colors.gridColor}
                                        strokeWidth={1}
                                    />
                                );
                            })}
                            {yAxis.ticks.map((tick, i) => {
                                const y = Math.round(cc.chartBottom - tick.px) + 0.5;
                                return (
                                    <line
                                        key={`gy-${i}`}
                                        x1={cc.chartLeft}
                                        y1={y}
                                        x2={cc.chartRight}
                                        y2={y}
                                        stroke={colors.gridColor}
                                        strokeWidth={1}
                                    />
                                );
                            })}
                            {/* Plot frame */}
                            <rect
                                x={cc.chartLeft + 0.5}
                                y={cc.chartTop + 0.5}
                                width={Math.max(0, cc.chartWidth - 1)}
                                height={Math.max(0, cc.chartHeight - 1)}
                                fill="none"
                                stroke={colors.frameColor}
                                strokeWidth={1}
                            />
                        </g>

                        {/* Left Y-axis title & tick labels */}
                        <g className="EezStudio_ChartView_Labels">
                            <text
                                x={6}
                                y={cc.chartTop - 6}
                                fill={yAxis.axisModel.color}
                                fontSize={12}
                                fontWeight={600}
                                textAnchor="start"
                            >
                                {yTitle}
                            </text>
                            {yAxis.ticks.map((tick, i) => {
                                const y = clamp(
                                    Math.round(cc.chartBottom - tick.px) + 0.5,
                                    cc.chartTop + 6,
                                    cc.chartBottom - 6
                                );
                                return (
                                    <text
                                        key={`yl-${i}`}
                                        x={cc.chartLeft - 6}
                                        y={y}
                                        textAnchor="end"
                                        dominantBaseline="middle"
                                        fill={colors.mutedColor}
                                        fontSize={11}
                                    >
                                        {tick.label}
                                    </text>
                                );
                            })}
                        </g>

                        {/* Right Y-axis title & tick labels (when Display = Both) */}
                        {yRight && (
                            <g className="EezStudio_ChartView_Labels">
                                <text
                                    x={(cc.chartViewWidth ?? cc.chartRight + AXIS_WIDTH) - 6}
                                    y={cc.chartTop - 6}
                                    fill={yRight.axisModel.color}
                                    fontSize={12}
                                    fontWeight={600}
                                    textAnchor="end"
                                >
                                    {yRightTitle}
                                </text>
                                {yRight.ticks.map((tick, i) => {
                                    const y = clamp(
                                        Math.round(cc.chartBottom - tick.px) + 0.5,
                                        cc.chartTop + 6,
                                        cc.chartBottom - 6
                                    );
                                    return (
                                        <text
                                            key={`yr-${i}`}
                                            x={cc.chartRight + 6}
                                            y={y}
                                            textAnchor="start"
                                            dominantBaseline="middle"
                                            fill={yRight.axisModel.color}
                                            fontSize={11}
                                        >
                                            {tick.label}
                                        </text>
                                    );
                                })}
                            </g>
                        )}

                        {/* Custom background overlays (e.g. invalid region, selected table row) */}
                        {chartController.customRender()}

                        {/* Trace lines & interactive points */}
                        {chartController.lineControllers.map(lc =>
                            lc.render(this.clipId)
                        )}

                        {/* Active drag overlay (box zoom) */}
                        {this.mouseHandler?.render()}

                        {/* Hover cursor & readout */}
                        {this.renderCursor(colors)}
                    </svg>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////
// Shared bottom X-axis (time scale) with wheel zoom, drag pan, double-click reset

const XAxisView = observer(
    class XAxisView extends React.Component<{
        chartsController: IChartsController;
    }> {
        svg: SVGSVGElement | null = null;
        panHandler: PanAxisMouseHandler | undefined = undefined;
        activePointerId: number | undefined = undefined;

        componentDidMount() {
            if (this.svg) {
                this.svg.addEventListener("wheel", this.onWheel, {
                    passive: false
                });
            }
        }

        componentWillUnmount() {
            if (this.svg) {
                this.svg.removeEventListener("wheel", this.onWheel);
            }
        }

        onWheel = (event: WheelEvent) => {
            const cc = this.props.chartsController;
            if (cc.mode === "preview" || !this.svg) {
                return;
            }
            event.preventDefault();
            const rect = this.svg.getBoundingClientRect();
            const px = event.clientX - rect.left - cc.chartLeft;
            const delta =
                event.deltaY *
                (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 300 : 1);
            const factor = Math.pow(WHEEL_ZOOM, delta / 100);
            const xAxis = cc.xAxisController;
            xAxis.zoomAroundValue(xAxis.pxToValue(px), factor);
        };

        onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
            const cc = this.props.chartsController;
            if (cc.mode === "preview" || event.button !== 0) {
                return;
            }
            this.panHandler = new PanAxisMouseHandler(cc.xAxisController);
            this.activePointerId = event.nativeEvent.pointerId;
            try {
                this.svg?.setPointerCapture(this.activePointerId);
            } catch {}
            this.panHandler.down({ x: 0, y: 0 }, event.nativeEvent);
            event.preventDefault();
        };

        onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
            if (this.panHandler) {
                this.panHandler.move({ x: 0, y: 0 }, event.nativeEvent);
            }
        };

        onPointerUp = () => {
            if (this.panHandler) {
                if (
                    this.svg &&
                    this.activePointerId !== undefined &&
                    this.svg.hasPointerCapture(this.activePointerId)
                ) {
                    try {
                        this.svg.releasePointerCapture(this.activePointerId);
                    } catch {}
                }
                this.activePointerId = undefined;
                this.panHandler = undefined;
            }
        };

        onDoubleClick = () => {
            if (this.props.chartsController.mode !== "preview") {
                this.props.chartsController.xAxisController.zoomAll();
            }
        };

        render() {
            const cc = this.props.chartsController;
            const xAxis = cc.xAxisController;
            const colors = getThemeColors();
            const largest = Math.max(Math.abs(xAxis.from), Math.abs(xAxis.to));
            const timeUnit = getTimeUnit(largest);

            return (
                <svg
                    ref={ref => (this.svg = ref)}
                    className="EezStudio_Chart_XAxis"
                    height={X_AXIS_HEIGHT}
                    style={{
                        cursor: cc.mode === "preview" ? "default" : "ew-resize"
                    }}
                    onPointerDown={this.onPointerDown}
                    onPointerMove={this.onPointerMove}
                    onPointerUp={this.onPointerUp}
                    onPointerCancel={this.onPointerUp}
                    onDoubleClick={this.onDoubleClick}
                >
                    <g className="EezStudio_ChartView_Labels">
                        {xAxis.ticks.map((tick, i) => {
                            const x = cc.chartLeft + tick.px;
                            if (x < cc.chartLeft - 2 || x > cc.chartRight + 2) {
                                return null;
                            }
                            return (
                                <text
                                    key={i}
                                    x={x}
                                    y={14}
                                    textAnchor="middle"
                                    dominantBaseline="middle"
                                    fill={colors.mutedColor}
                                    fontSize={11}
                                >
                                    {tick.label}
                                </text>
                            );
                        })}
                        <text
                            x={cc.chartRight + 6}
                            y={14}
                            textAnchor="start"
                            dominantBaseline="middle"
                            fill={colors.mutedColor}
                            fontSize={11}
                        >
                            {timeUnit.name}
                        </text>
                    </g>
                </svg>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const ChartsView = observer(
    class ChartsView extends React.Component<{
        chartsController: IChartsController;
        tabIndex?: number;
    }> {
        render() {
            const cc = this.props.chartsController;
            return (
                <div
                    className={classNames("EezStudio_ChartView", {
                        EezStudio_ChartView_Preview: cc.mode === "preview"
                    })}
                    tabIndex={this.props.tabIndex}
                >
                    {cc.chartControllers.map((chartController, i) => (
                        <ChartView
                            key={chartController.id}
                            chartController={chartController}
                            isFirst={i === 0}
                        />
                    ))}
                    <XAxisView chartsController={cc} />
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export interface ListChartData {
    isZoomable: boolean;
    renderToolbar: (chartsController: IChartsController) => React.ReactNode;
    createChartsController: (
        appStore: IAppStore,
        displayOption: ChartsDisplayOption,
        mode: ChartMode
    ) => IChartsController;
}

export const ListChartPreview = observer(
    class ListChartPreview extends React.Component<{
        children?: React.ReactNode;
        appStore: IAppStore;
        data: ListChartData;
        className?: string;
    }> {
        zoom: boolean = false;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                zoom: observable,
                toggleZoom: action.bound,
                chartsController: computed
            });
        }

        toggleZoom() {
            if (this.props.data.isZoomable) {
                this.zoom = !this.zoom;
            }
        }

        get chartsController() {
            return this.props.data.createChartsController(
                this.props.appStore,
                "split",
                this.zoom ? "interactive" : "preview"
            );
        }

        render() {
            const className = classNames(
                "EezStudio_ChartPreview",
                {
                    EezStudio_ChartPreview_Zoomable: this.props.data.isZoomable
                },
                this.props.className
            );

            let toolbarWhenZoomed;
            if (this.zoom || this.props.data.isZoomable) {
                toolbarWhenZoomed = this.props.data.renderToolbar(
                    this.chartsController
                );
            }

            return (
                <HistoryItemPreview
                    className={className}
                    toolbarWhenZoomed={toolbarWhenZoomed}
                    zoom={this.zoom}
                    toggleZoom={this.toggleZoom}
                    enableUnzoomWithEsc={false}
                >
                    <ChartsView
                        chartsController={this.chartsController}
                        tabIndex={this.zoom ? 0 : undefined}
                    />
                </HistoryItemPreview>
            );
        }
    }
);
