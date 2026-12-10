import type * as I10nModule from "eez-studio-shared/i10n";
import { IUnit, UNITS } from "eez-studio-shared/units";
import { Unit as DlogUnit, IDlog } from "instrument/window/waveform/dlog-file";

export function dlogUnitToStudioUnit(unit: DlogUnit): IUnit {
    switch (unit) {
        case DlogUnit.UNIT_VOLT:
        case DlogUnit.UNIT_MILLI_VOLT:
        case DlogUnit.UNIT_VOLT_PP:
        case DlogUnit.UNIT_MILLI_VOLT_PP:
            return UNITS.volt;
        case DlogUnit.UNIT_AMPER:
        case DlogUnit.UNIT_MILLI_AMPER:
        case DlogUnit.UNIT_MICRO_AMPER:
        case DlogUnit.UNIT_AMPER_PP:
        case DlogUnit.UNIT_MILLI_AMPER_PP:
        case DlogUnit.UNIT_MICRO_AMPER_PP:
            return UNITS.ampere;
        case DlogUnit.UNIT_WATT:
        case DlogUnit.UNIT_MILLI_WATT:
        case DlogUnit.UNIT_VOLT_AMPERE:
        case DlogUnit.UNIT_VOLT_AMPERE_REACTIVE:
            return UNITS.watt;
        case DlogUnit.UNIT_SECOND:
        case DlogUnit.UNIT_MILLI_SECOND:
        case DlogUnit.UNIT_MICRO_SECOND:
        case DlogUnit.UNIT_NANO_SECOND:
        case DlogUnit.UNIT_MINUTE:
            return UNITS.time;
        case DlogUnit.UNIT_JOULE:
            return UNITS.joule;
        case DlogUnit.UNIT_CELSIUS:
            return UNITS.celsius;
        case DlogUnit.UNIT_OHM:
        case DlogUnit.UNIT_KOHM:
        case DlogUnit.UNIT_MOHM:
            return UNITS.ohm;
        case DlogUnit.UNIT_HERTZ:
        case DlogUnit.UNIT_MILLI_HERTZ:
        case DlogUnit.UNIT_KHERTZ:
        case DlogUnit.UNIT_MHERTZ:
            return UNITS.frequency;
        case DlogUnit.UNIT_FARAD:
        case DlogUnit.UNIT_MILLI_FARAD:
        case DlogUnit.UNIT_MICRO_FARAD:
        case DlogUnit.UNIT_NANO_FARAD:
        case DlogUnit.UNIT_PICO_FARAD:
            return UNITS.farad;
        default:
            return UNITS.unknown;
    }
}

export function studioUnitToDlogUnit(unitName: string | undefined): DlogUnit {
    if (!unitName) {
        return DlogUnit.UNIT_NONE;
    }
    switch (unitName.toLowerCase()) {
        case "volt":
        case "voltage":
            return DlogUnit.UNIT_VOLT;
        case "amp":
        case "amperage":
        case "ampere":
        case "current":
            return DlogUnit.UNIT_AMPER;
        case "watt":
        case "wattage":
        case "power":
            return DlogUnit.UNIT_WATT;
        case "time":
        case "second":
            return DlogUnit.UNIT_SECOND;
        case "frequency":
        case "hertz":
            return DlogUnit.UNIT_HERTZ;
        case "joule":
            return DlogUnit.UNIT_JOULE;
        case "ohm":
        case "resistance":
            return DlogUnit.UNIT_OHM;
        case "farad":
        case "capacitance":
            return DlogUnit.UNIT_FARAD;
        case "celsius":
            return DlogUnit.UNIT_CELSIUS;
        case "percent":
            return DlogUnit.UNIT_PERCENT;
        case "degree":
            return DlogUnit.UNIT_DEGREE;
        case "rpm":
            return DlogUnit.UNIT_RPM;
        case "unknown":
        case "unkn":
        default:
            return DlogUnit.UNIT_NONE;
    }
}

export function convertDlogToCsv(dlog: IDlog<IUnit>) {
    if (!dlog) {
        return undefined;
    }

    const { getLocale } =
        require("eez-studio-shared/i10n") as typeof I10nModule;

    const locale = getLocale();

    // determine CSV separator depending of locale usage of ","
    let separator;
    if ((0.1).toLocaleString(locale).indexOf(",") != -1) {
        separator = ";";
    } else {
        separator = ",";
    }

    const numberFormat = new Intl.NumberFormat(locale, {
        useGrouping: false,
        maximumFractionDigits: 9
    });

    // first row contains column names
    let csv = "";

    if (dlog.xAxis.label) {
        csv += dlog.xAxis.label;
    } else {
        csv += dlog.xAxis.unit.name;
    }

    for (let columnIndex = 0; columnIndex < dlog.yAxes.length; columnIndex++) {
        const yAxis = dlog.yAxes[columnIndex];
        csv += separator + (yAxis.name ?? yAxis.unit.name);
    }

    csv += "\n";

    //
    for (let rowIndex = 0; rowIndex < dlog.length; rowIndex++) {
        csv += numberFormat.format(rowIndex * dlog.xAxis.step);
        for (
            let columnIndex = 0;
            columnIndex < dlog.yAxes.length;
            columnIndex++
        ) {
            csv += separator;
            csv += numberFormat.format(dlog.getValue(rowIndex, columnIndex));
        }
        csv += "\n";
    }

    return Buffer.from(csv, "utf8");
}
