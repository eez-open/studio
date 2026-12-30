import { getActionExecute } from "dashboard-runtime/actions";

import { registerActionComponents } from "project-editor/flow/component";
import { TABULATOR_ICON } from "project-editor/ui-components/icons";
import { humanize } from "eez-studio-shared/string";

const componentHeaderColor = "#DEB887";

registerActionComponents("GUI", [
    {
        name: "TabulatorAction",
        icon: TABULATOR_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: (...props: string[]) =>
            props[1] == "getSheetData"
                ? [
                      {
                          name: "data",
                          type: "json",
                          isSequenceOutput: false,
                          isOptionalOutput: false
                      }
                  ]
                : [],
        properties: [
            {
                name: "widget",
                type: "expression",
                valueType: "widget"
            },
            {
                name: "tabulatorAction",
                type: "enum",
                enumItems: [
                    {
                        id: "getSheetData"
                    },
                    {
                        id: "download"
                    }
                ]
            },
            {
                name: "lookup",
                type: "expression",
                valueType: "string",
                disabled: (...props: string[]) => props[1] != "getSheetData",
                optional: () => true
            },
            {
                name: "fileName",
                type: "expression",
                valueType: "string",
                optional: () => true
            },
            {
                name: "downloadType",
                type: "enum",
                enumItems: [
                    {
                        id: "csv",
                        label: "CSV"
                    },
                    {
                        id: "json",
                        label: "JSON"
                    },
                    {
                        id: "html",
                        label: "HTML"
                    }
                ],
                disabled: (...props: string[]) => props[1] != "download"
            }
        ],
        defaults: {
            tabulatorAction: "download",
            downloadType: "csv"
        },
        bodyPropertyCallback: (...props: string[]) => {
            return (
                humanize(props[1]) +
                (props[1] == "download" ? `: ${props[4]}` : "")
            );
        },
        execute: getActionExecute("TabulatorAction")
    }
]);
