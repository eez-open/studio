import { getActionExecute } from "dashboard-runtime/actions";

import { registerActionComponents } from "project-editor/flow/component";
import {
    COLLECT_STREAM_ICON,
    CLOSE_STREAM_ICON
} from "project-editor/ui-components/icons";

////////////////////////////////////////////////////////////////////////////////

const componentHeaderColor = "#F6F6EB";

registerActionComponents("Dashboard Specific", [
    {
        name: "CollectStream",
        icon: COLLECT_STREAM_ICON,
        componentHeaderColor,
        inputs: [],
        outputs: [
            {
                name: "data",
                type: "string",
                isSequenceOutput: false,
                isOptionalOutput: false
            }
        ],
        properties: [
            {
                name: "stream",
                type: "expression",
                valueType: "any"
            }
        ],
        execute: getActionExecute("CollectStream")
    },
    {
        name: "CloseStream",
        icon: CLOSE_STREAM_ICON,
        componentHeaderColor,
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "stream",
                type: "expression",
                valueType: "any"
            }
        ],
        execute: getActionExecute("CloseStream")
    }
]);

////////////////////////////////////////////////////////////////////////////////
