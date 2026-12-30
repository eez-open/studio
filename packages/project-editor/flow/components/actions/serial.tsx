import { getActionExecute } from "dashboard-runtime/actions";

import { registerActionComponents } from "project-editor/flow/component";
import {
    registerSystemStructure,
    ValueType
} from "project-editor/features/variable/value-type";
import { registerRuntimeObjectType } from "project-editor/features/variable/runtime-object-types";
import {
    SERIAL_STATUS_ICON,
    SERIAL_CONNECT_ICON,
    SERIAL_DISCONNECT_ICON,
    SERIAL_READ_ICON,
    SERIAL_WRITE_ICON
} from "project-editor/ui-components/icons";

////////////////////////////////////////////////////////////////////////////////

const componentHeaderColor = "#cca3ba";

const SERIAL_PORT_STRUCT_NAME = "$SerialPort";

registerSystemStructure({
    name: SERIAL_PORT_STRUCT_NAME,
    fields: [
        {
            name: "manufacturer",
            type: "string"
        },
        {
            name: "serialNumber",
            type: "string"
        },
        {
            name: "path",
            type: "string"
        }
    ]
});

registerActionComponents("Serial Port", [
    {
        name: "SerialInit",
        icon: SERIAL_STATUS_ICON as any,
        componentHeaderColor,
        bodyPropertyName: "connection",
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "connection",
                type: "assignable-expression",
                valueType: "object:SerialConnection"
            },

            {
                name: "port",
                type: "expression",
                valueType: "object:string"
            },

            {
                name: "baudRate",
                type: "expression",
                valueType: "object:number"
            },

            {
                name: "dataBits",
                type: "expression",
                valueType: "object:number",
                formText: `5, 6, 7, 8`
            },

            {
                name: "stopBits",
                type: "expression",
                valueType: "object:number",
                formText: `1, 2`
            },

            {
                name: "parity",
                type: "expression",
                valueType: "object:string",
                formText: `"none", "even", "mark", "odd", "space"`
            }
        ],
        defaults: {
            port: `"COM1"`,
            baudRate: "9600",
            dataBits: "8",
            stopBits: "1",
            parity: `"even"`
        },
        execute: getActionExecute("SerialInit")
    },
    {
        name: "SerialConnect",
        icon: SERIAL_CONNECT_ICON as any,
        componentHeaderColor,
        bodyPropertyName: "connection",
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "connection",
                type: "expression",
                valueType: "object:SerialConnection"
            }
        ],
        execute: getActionExecute("SerialConnect")
    },
    {
        name: "SerialDisconnect",
        icon: SERIAL_DISCONNECT_ICON as any,
        componentHeaderColor,
        bodyPropertyName: "connection",
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "connection",
                type: "expression",
                valueType: "object:SerialConnection"
            }
        ],
        execute: getActionExecute("SerialDisconnect")
    },
    {
        name: "SerialRead",
        icon: SERIAL_READ_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [
            {
                name: "data",
                type: "stream",
                isSequenceOutput: false,
                isOptionalOutput: false
            }
        ],
        properties: [
            {
                name: "connection",
                type: "expression",
                valueType: "object:SerialConnection"
            }
        ],
        execute: getActionExecute("SerialRead")
    },
    {
        name: "SerialWrite",
        icon: SERIAL_WRITE_ICON as any,
        componentHeaderColor,
        bodyPropertyName: "data",
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "connection",
                type: "expression",
                valueType: "object:SerialConnection"
            },
            {
                name: "data",
                type: "expression",
                valueType: "string"
            }
        ],
        execute: getActionExecute("SerialWrite")
    },
    {
        name: "SerialListPorts",
        icon: SERIAL_STATUS_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [
            {
                name: "ports",
                type: `array:struct:${SERIAL_PORT_STRUCT_NAME}` as ValueType,
                isSequenceOutput: false,
                isOptionalOutput: false
            }
        ],
        properties: [],
        execute: getActionExecute("SerialListPorts")
    }
]);

////////////////////////////////////////////////////////////////////////////////

registerRuntimeObjectType("SerialConnection");
