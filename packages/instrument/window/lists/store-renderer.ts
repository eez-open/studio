import { computed, observable, makeObservable } from "mobx";

import { capitalize } from "eez-studio-shared/string";
import {
    IUnit,
    VOLTAGE_UNIT,
    CURRENT_UNIT,
    POWER_UNIT
} from "eez-studio-shared/units";

import { settingsController } from "home/settings";

import type {
    IAxisModel,
    ChartMode,
    ChartsController,
    ListChartData as ChartData
} from "instrument/window/lists/envelope-chart";

import type { InstrumentObject } from "instrument/instrument-object";

import type { ChartsDisplayOption } from "instrument/window/lists/common-tools";
import type {
    IAppStore,
    IInstrumentObject
} from "instrument/window/history/history";

////////////////////////////////////////////////////////////////////////////////

const CONF_MAX_VOLTAGE = 40;
const CONF_MAX_CURRENT = 5;

function getFirstChannel(instrument: IInstrumentObject) {
    return instrument.firstChannel;
}

export function getMaxVoltage(instrument: IInstrumentObject): number {
    let maxVoltage;
    const channel = getFirstChannel(instrument);
    if (channel) {
        maxVoltage = channel.maxVoltage;
    }
    return maxVoltage || CONF_MAX_VOLTAGE;
}

export function getMaxCurrent(instrument: IInstrumentObject): number {
    let maxCurrent;
    const channel = getFirstChannel(instrument);
    if (channel) {
        maxCurrent = channel.maxCurrent;
    }
    return maxCurrent || CONF_MAX_CURRENT;
}

export function getMaxPower(instrument: IInstrumentObject): number {
    let maxPower;
    const channel = getFirstChannel(instrument);
    if (channel) {
        maxPower = channel.maxPower;
    }
    return maxPower || CONF_MAX_VOLTAGE * CONF_MAX_CURRENT;
}

export function getPowerLimitErrorMessage(instrument: IInstrumentObject) {
    return `Power limit of ${POWER_UNIT.formatValue(
        getMaxPower(instrument),
        Math.max(
            instrument.getDigits(VOLTAGE_UNIT),
            instrument.getDigits(CURRENT_UNIT)
        )
    )} exceeded`;
}

export function checkVoltage(voltage: number, instrument: IInstrumentObject) {
    const channel = getFirstChannel(instrument);
    if (channel) {
        const maxVoltage = channel.maxVoltage;
        if (maxVoltage !== undefined) {
            if (voltage > maxVoltage) {
                return false;
            }
        }
    }
    return true;
}

export function checkCurrent(current: number, instrument: InstrumentObject) {
    const channel = getFirstChannel(instrument);
    if (channel) {
        const maxCurrent = channel.maxCurrent;
        if (maxCurrent !== undefined) {
            if (current > maxCurrent) {
                return false;
            }
        }
    }
    return true;
}

export function checkPower(power: number, instrument: IInstrumentObject) {
    const channel = getFirstChannel(instrument);
    if (channel) {
        const maxPower = channel.maxPower;
        if (maxPower !== undefined) {
            if (power > maxPower) {
                return false;
            }
        }
    }
    return true;
}

////////////////////////////////////////////////////////////////////////////////

export class ListAxis {
    dynamic: {
        zoomMode: "default" | "all" | "custom";
        from: number;
        to: number;
    };

    constructor(props?: Partial<ListAxis>) {
        this.dynamic = (props && props.dynamic) || {
            zoomMode: "all",
            from: 0,
            to: 0
        };

        makeObservable(this, {
            dynamic: observable
        });
    }

    applyChanges(changes: any) {
        if ("dynamic" in changes) {
            this.dynamic = changes.dynamic;
        }
    }
}

export class ListAxisModel implements IAxisModel {
    unit: IUnit;

    constructor(
        public appStore: IAppStore,
        public list: BaseList,
        unit: IUnit
    ) {
        makeObservable(this, {
            listAxis: computed
        });

        this.unit = unit.clone();
        this.unit.precision = appStore.instrument.getDigits(unit);
    }

    get listAxis() {
        return this.unit.name == "time"
            ? this.list.data.timeAxis
            : this.unit.name == "voltage"
            ? this.list.data.voltageAxis
            : this.list.data.currentAxis;
    }

    get dynamic() {
        return this.listAxis.dynamic;
    }

    get minValue(): number {
        return 0;
    }

    get maxValue(): number {
        return this.unit.name === "time"
            ? this.list.getMaxTime()
            : this.unit.name === "voltage"
            ? getMaxVoltage(this.appStore.instrument)
            : getMaxCurrent(this.appStore.instrument);
    }

    get label() {
        return capitalize(this.unit.name);
    }

    get color() {
        const dark = settingsController.isDarkTheme;
        if (this.unit.name === "voltage") {
            return dark ? "#f5b82e" : "#bb8100";
        }
        if (this.unit.name === "current") {
            return dark ? "#e86ee8" : "#c830c8";
        }
        return dark ? "#e5e7eb" : this.unit.color;
    }
}

////////////////////////////////////////////////////////////////////////////////

export type IListType = "table" | "envelope";

export interface ITableListData {
    dwell: number[];
    voltage: number[];
    current: number[];
}

export class BaseListData {
    timeAxis: ListAxis;
    voltageAxis: ListAxis;
    currentAxis: ListAxis;

    constructor(_list: BaseList, props: Partial<BaseListData>) {
        makeObservable(this, {
            timeAxis: observable,
            voltageAxis: observable,
            currentAxis: observable
        });

        this.timeAxis = new ListAxis(
            props.timeAxis || (props as any).timeAxisModel
        );
        this.voltageAxis = new ListAxis(
            props.voltageAxis || (props as any).voltageAxisModel
        );
        this.currentAxis = new ListAxis(
            props.currentAxis || (props as any).currentAxisModel
        );
    }

    toJS() {
        return {};
    }

    applyChanges(changes: any) {
        if ("timeAxis" in changes) {
            this.timeAxis.applyChanges(changes.timeAxis);
        }

        if ("voltageAxis" in changes) {
            this.voltageAxis.applyChanges(changes.voltageAxis);
        }

        if ("currentAxis" in changes) {
            this.currentAxis.applyChanges(changes.currentAxis);
        }
    }
}

export abstract class BaseList implements ChartData {
    id: string;
    name: string;
    description: string;
    modifiedAt: Date | null;

    type: string;
    abstract data: BaseListData;

    isZoomable = false;

    constructor(public props: any) {
        makeObservable(this, {
            name: observable,
            description: observable,
            modifiedAt: observable
        });

        this.id = props.id;
        this.name = props.name;
        this.description = props.description;
        this.modifiedAt = props.modifiedAt;
    }

    toJS() {
        return {
            id: this.id,
            name: this.name,
            description: this.description,
            modifiedAt: this.modifiedAt,
            type: this.type,
            data: this.data.toJS()
        };
    }

    applyChanges(changes: any) {
        if ("name" in changes) {
            this.name = changes.name;
        }

        if ("description" in changes) {
            this.description = changes.description;
        }

        if ("data" in changes) {
            this.data.applyChanges(changes.data);
        }

        if ("modifiedAt" in changes) {
            this.modifiedAt = new Date(changes.modifiedAt);
        }
    }

    renderToolbar(_chartsController: ChartsController): React.ReactNode {
        return null;
    }

    abstract getMaxTime(): number;
    abstract getRange(unit: ListAxisModel): { from: number; to: number };

    abstract createChartsController(
        appStore: IAppStore,
        displayOption: ChartsDisplayOption,
        mode: ChartMode
    ): ChartsController;

    abstract renderDetailsView(appStore: IAppStore): React.ReactNode;
}
