import { getActionExecute } from "dashboard-runtime/actions";

import { registerActionComponents } from "project-editor/flow/component";
import { JSON_ICON } from "project-editor/ui-components/icons";

////////////////////////////////////////////////////////////////////////////////

const componentHeaderColor = "#FFDFD3";

registerActionComponents("Dashboard Specific", [
    {
        name: "JSONParse",
        componentPaletteLabel: "JSONParse",
        icon: JSON_ICON as any,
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
                    type: "json"
                }
            ],
            value: "text"
        },
        properties: [
            {
                name: "value",
                type: "expression",
                valueType: "string"
            }
        ],
        execute: getActionExecute("JSONParse")
    },
    {
        name: "JSONStringify",
        componentPaletteLabel: "JSONStringify",
        icon: JSON_ICON as any,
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
            indentation: "2"
        },
        properties: [
            {
                name: "value",
                type: "expression",
                valueType: "any"
            },
            {
                name: "indentation",
                type: "expression",
                valueType: "integer"
            }
        ],
        bodyPropertyName: "value",
        execute: getActionExecute("JSONStringify")
    }
]);
