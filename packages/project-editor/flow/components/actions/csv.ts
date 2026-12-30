import { getActionExecute } from "dashboard-runtime/actions";

import { registerActionComponents } from "project-editor/flow/component";
import { CSV_ICON } from "project-editor/ui-components/icons";

////////////////////////////////////////////////////////////////////////////////

const componentHeaderColor = "#FFDFD3";

registerActionComponents("Dashboard Specific", [
    {
        name: "CSVParse",
        componentPaletteLabel: "CSVParse",
        icon: CSV_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [],
        defaults: {
            customInputs: [
                {
                    name: "text",
                    type: "string"
                }
            ],
            customOutputs: [
                {
                    name: "result",
                    type: "any"
                }
            ],
            input: "text",
            delimiter: `","`
        },
        properties: [
            {
                name: "input",
                type: "expression",
                valueType: "string"
            },
            {
                name: "delimiter",
                type: "expression",
                valueType: "string"
            },
            {
                name: "from",
                type: "expression",
                valueType: "integer",
                optional: () => true
            },
            {
                name: "to",
                type: "expression",
                valueType: "integer",
                optional: () => true
            }
        ],
        execute: getActionExecute("CSVParse")
    },
    {
        name: "CSVStringify",
        componentPaletteLabel: "CSVStringify",
        icon: CSV_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [
            {
                name: "result",
                type: "string",
                isSequenceOutput: false,
                isOptionalOutput: false
            }
        ],
        defaults: {
            customInputs: [
                {
                    name: "input",
                    type: "string"
                }
            ],
            input: "input",
            delimiter: `","`,
            header: "true",
            quoted: "true"
        },
        properties: [
            {
                name: "input",
                type: "expression",
                valueType: "any"
            },
            {
                name: "delimiter",
                type: "expression",
                valueType: "string"
            },
            {
                name: "header",
                type: "expression",
                valueType: "boolean"
            },
            {
                name: "quoted",
                type: "expression",
                valueType: "boolean"
            }
        ],
        bodyPropertyName: "input",
        execute: getActionExecute("CSVStringify")
    }
]);
