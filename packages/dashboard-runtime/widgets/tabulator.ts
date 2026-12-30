import deepEqual from "fast-deep-equal";
import type * as LuxonModule from "luxon";
import type * as TabulatorModule from "tabulator-tables";

import { cloneJSON } from "../engine/clone-json";
import { registerWidget } from "../registry";
import {
    MOUSE_STATES,
    StyleTarget,
    TEXT_PART_PROPERTIES
} from "../style-targets";
import type { Value } from "../types";
import { createPartClassNames } from "./helpers";
import { TabulatorExecutionState } from "./tabulator-state";

const EVENTS: {
    eventName: string;
    tabulatorEventName: "dataChanged" | "rowSelected" | "rowDeselected";
    getEventData: (data: any) => object;
}[] = [
    {
        eventName: "ON_DATA_CHANGED",
        tabulatorEventName: "dataChanged",
        getEventData: cloneJSON
    },
    {
        eventName: "ON_ROW_SELECTED",
        tabulatorEventName: "rowSelected",
        getEventData: getRowPosition
    },
    {
        eventName: "ON_ROW_DESELECTED",
        tabulatorEventName: "rowDeselected",
        getEventData: getRowPosition
    }
];

function getRowPosition(row: any) {
    return {
        index: row.getTable().rowManager.rows.indexOf(row._row),
        position: row.getPosition()
    };
}

// loaded when the first table is shown
function getTabulator() {
    // Tabulator finds it here, for the date and time columns
    (window as any).luxon ??= require("luxon") as typeof LuxonModule;

    return require("tabulator-tables") as typeof TabulatorModule.TabulatorFull;
}

function makeRowTarget(selector: string): StyleTarget {
    return {
        selector: `& .tabulator-row${selector}`,
        isItem: true,
        states: MOUSE_STATES,
        properties: [...TEXT_PART_PROPERTIES, "height"]
    };
}

const PARTS: { [stylePropertyName: string]: StyleTarget } = {
    headerStyle: {
        selector: "& .tabulator-header .tabulator-col",
        isItem: true,
        isText: true,
        states: MOUSE_STATES,
        properties: TEXT_PART_PROPERTIES,
        variables: { backgroundColor: "--eez-table-header-color" }
    },
    rowStyle: makeRowTarget(""),
    alternateRowStyle: makeRowTarget(".tabulator-row-even"),
    // repeated, so it has priority over the alternate row
    selectedRowStyle: makeRowTarget(".tabulator-row.tabulator-selected"),
    cellStyle: {
        selector: "& .tabulator-row .tabulator-cell",
        isItem: true,
        isText: true,
        states: MOUSE_STATES,
        properties: TEXT_PART_PROPERTIES
    }
};

registerWidget({
    type: "TabulatorWidget",
    styles: PARTS,
    dependencies: ["luxon", "tabulator-tables"],
    styleSheets: ["tabulator-tables/dist/css/tabulator.min.css"],

    create(context) {
        const { options: basicOptions, columnsByType } =
            context.widget.properties;

        const element = document.createElement("div");
        element.className = "EezStudio_Tabulator";
        element.classList.toggle("interactive", context.isRunning);
        context.append(element);

        const updatePartClassNames = createPartClassNames(
            element,
            context,
            Object.keys(PARTS)
        );

        const data = context.watch("data");
        const configuration = context.watch("configuration");
        const persistance = context.watch("persistance");

        const defaultPersistance = {};
        const getPersistance = () => persistance.value ?? defaultPersistance;

        // what the table read or wrote the last time
        let usedPersistance: object;
        const updateUsedPersistance = () => {
            usedPersistance = cloneJSON(getPersistance());
        };

        const getOptions = () => {
            const options: any = cloneJSON(basicOptions);

            if (Array.isArray(data.value)) {
                options.data = getTableData(data.value);

                const columns = columnsByType?.[data.valueType];
                if (options.autoColumns && columns) {
                    options.autoColumns = false;
                    options.columns = cloneJSON(columns);
                }
            }

            options.persistence = true;
            options.persistenceWriterFunc = (
                id: string,
                type: string,
                data: any
            ) => {
                getPersistance()[type] = data;
                updateUsedPersistance();
            };
            options.persistenceReaderFunc = (id: string, type: string) =>
                getPersistance()[type];

            return Object.assign(options, cloneJSON(configuration.value));
        };

        let isMounted = false;
        let tabulator: any;
        let usedVersions: number[];

        const getVersions = () => [data.version, configuration.version];

        const createTable = () => {
            usedVersions = getVersions();
            updateUsedPersistance();

            const Tabulator = getTabulator();
            tabulator?.destroy();
            tabulator = new Tabulator(element, getOptions());

            for (const event of EVENTS) {
                if (context.hasEvent(event.eventName)) {
                    tabulator.on(event.tabulatorEventName, (data: any) =>
                        context.emit(
                            event.eventName,
                            "json",
                            event.getEventData(data)
                        )
                    );
                }
            }

            const executionState = context.getExecutionState(
                () => new TabulatorExecutionState()
            );
            executionState.getPrintHtml = () => getPrintHtml(tabulator);
            executionState.getSheetData = lookup =>
                tabulator.getSheetData(lookup);
            executionState.getInstrumentItemData = () => ({
                itemType: "instrument/tabulator",
                message: { options: getOptions() }
            });
            executionState.download = (type, fileName, params, filter) =>
                tabulator.download(type, fileName, params, filter);
        };

        return {
            mounted() {
                isMounted = true;
                createTable();
            },

            update() {
                const isLookChanged = updatePartClassNames();

                // a new table loses the selection, the scroll position, ...
                if (
                    isMounted &&
                    !(
                        deepEqual(usedVersions, getVersions()) &&
                        deepEqual(usedPersistance, getPersistance())
                    )
                ) {
                    createTable();
                } else if (isLookChanged) {
                    // the size of the rows can be different
                    tabulator?.redraw(true);
                }
            },

            layout(width, height) {
                element.style.width = `${width}px`;
                element.style.height = `${height}px`;
            },

            destroy() {
                tabulator?.destroy();
            }
        };
    },

    execute(context) {
        if (!context.getComponentExecutionState<TabulatorExecutionState>()) {
            context.setComponentExecutionState(new TabulatorExecutionState());
        }
    }
});

function getTableData(rows: Value[]) {
    return rows.map(row => {
        const result = cloneJSON(row);
        if (result && typeof result == "object") {
            for (const [key, value] of Object.entries(result)) {
                // Tabulator does not know how to work with the Date objects
                if (value instanceof Date) {
                    result[key] = value.toISOString();
                }
            }
        }
        return result;
    });
}

// the same HTML as for the printing in Tabulator
function getPrintHtml(tabulator: any) {
    const { options } = tabulator;

    const printDiv = document.createElement("div");
    printDiv.className = "tabulator-print-fullscreen";

    const addText = (className: string, html: unknown) => {
        if (typeof html == "string") {
            const element = document.createElement("div");
            element.className = className;
            element.innerHTML = html;
            printDiv.appendChild(element);
        }
    };

    addText("tabulator-print-header", options.printHeader);
    printDiv.appendChild(
        tabulator.modules.export.generateTable(
            options.printConfig,
            options.printStyled ?? true,
            options.printRowRange ?? "active",
            "print"
        )
    );
    addText("tabulator-print-footer", options.printFooter);

    return printDiv.outerHTML;
}
