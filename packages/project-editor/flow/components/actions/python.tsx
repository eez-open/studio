import React from "react";

import { getActionExecute } from "dashboard-runtime/actions";

import { registerActionComponents } from "project-editor/flow/component";
import { PYTHON_ICON, RightArrow } from "project-editor/ui-components/icons";

const componentHeaderColor = "#BBE4E0";

registerActionComponents("Python", [
    {
        name: "PythonRun",
        icon: PYTHON_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [
            {
                name: "handle",
                type: "integer",
                isSequenceOutput: false,
                isOptionalOutput: true
            },
            {
                name: "message",
                type: "string",
                isSequenceOutput: false,
                isOptionalOutput: true
            }
        ],
        properties: [
            {
                name: "scriptSourceOption",
                type: "enum",
                enumItems: [
                    {
                        id: "inline-script",
                        label: "Inline script"
                    },
                    {
                        id: "inline-script-as-expression",
                        label: "Inline script as expression"
                    },
                    {
                        id: "script-file",
                        label: "Script file"
                    }
                ]
            },
            {
                name: "scriptSourceInline",
                displayName: "Inline script",
                type: "inline-code",
                language: "Python",
                disabled: (...props: string[]) => {
                    return props[0] != "inline-script";
                }
            },
            {
                name: "scriptSourceInlineFromExpression",
                displayName: "Inline script as expression",
                type: "expression",
                valueType: "string",
                disabled: (...props: string[]) => {
                    return props[0] != "inline-script-as-expression";
                }
            },
            {
                name: "scriptSourceFile",
                displayName: "Script file",
                type: "expression",
                valueType: "string",
                disabled: (...props: string[]) => {
                    return props[0] != "script-file";
                }
            },
            {
                name: "pythonPath",
                type: "expression",
                valueType: "string"
            }
        ],
        defaults: {
            scriptSourceOption: "inline-script",
            pythonPath: '""'
        },
        bodyPropertyCallback: (...props: string[]) => {
            if (props[0] == "inline-script") {
                return (
                    <pre
                        style={{
                            maxHeight: 480,
                            overflow: "auto"
                        }}
                    >
                        {props[1]}
                    </pre>
                );
            } else if (props[0] == "inline-script-as-expression") {
                return props[2];
            } else {
                return props[3];
            }
        },
        execute: getActionExecute("PythonRun")
    },
    {
        name: "PythonSendMessage",
        icon: PYTHON_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "handle",
                type: "expression",
                valueType: "integer"
            },
            {
                name: "message",
                type: "expression",
                valueType: "string"
            }
        ],
        bodyPropertyCallback(...props) {
            return (
                <pre>
                    <span
                        style={{ display: "inline-flex", alignItems: "center" }}
                    >
                        {props[1]}
                        <RightArrow />
                        {props[0]}
                    </span>
                </pre>
            );
        },
        defaults: {
            handle: "handle",
            customInputs: [
                {
                    name: "handle",
                    type: "integer"
                }
            ]
        },
        execute: getActionExecute("PythonSendMessage")
    },
    {
        name: "PythonEnd",
        icon: PYTHON_ICON as any,
        componentHeaderColor,
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "handle",
                type: "expression",
                valueType: "integer"
            }
        ],
        defaults: {
            handle: "handle",
            customInputs: [
                {
                    name: "handle",
                    type: "integer"
                }
            ]
        },
        bodyPropertyName: "handle",
        execute: getActionExecute("PythonEnd")
    }
]);
