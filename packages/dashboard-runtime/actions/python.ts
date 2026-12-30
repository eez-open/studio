import { unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { sep } from "path";
import type { Options, PythonShell } from "python-shell";

import { onWasmFlowRuntimeTerminate } from "../engine/modules";
import { registerAction } from "../registry";
import type { IWasmFlowRuntime } from "../types";

////////////////////////////////////////////////////////////////////////////////

registerAction({
    type: "PythonRun",
    dependencies: ["python-shell"],
    execute(context) {
        const scriptSourceOption = context.getStringParam(0);

        let scriptSource;
        let isInlineScript: boolean;
        if (scriptSourceOption == "inline-script") {
            scriptSource = context.getStringParam(4);
            isInlineScript = true;
        } else if (scriptSourceOption == "inline-script-as-expression") {
            scriptSource = context.evalProperty<string>(
                "scriptSourceInlineFromExpression"
            );
            isInlineScript = true;
        } else {
            scriptSource = context.evalProperty<string>("scriptSourceFile");
            isInlineScript = false;
        }

        if (scriptSource == undefined) {
            context.throwError(`Invalid script source`);
            return;
        }

        const handle = getNextPythonShellHandle();

        let scriptFilePath: string;
        if (isInlineScript) {
            scriptFilePath =
                tmpdir() +
                sep +
                `eez-runtime-python-script-${process.pid}-${handle}.py`;
            writeFileSync(scriptFilePath, scriptSource);
        } else {
            scriptFilePath = scriptSource;
        }

        let pythonPath = context.evalProperty<string>("pythonPath");
        if (!pythonPath) {
            pythonPath = context.WasmFlowRuntime.services.getPythonPath();
        }

        const options: Options = {
            pythonPath
        };
        const { PythonShell } =
            require("python-shell") as typeof import("python-shell");
        const pythonShell = new PythonShell(scriptFilePath, options);
        addPythonShell(context.WasmFlowRuntime, pythonShell);

        pythonShell.on("message", message => {
            const { wasmFlowRuntimeTerminated } = getPythonShell(handle);
            if (!wasmFlowRuntimeTerminated) {
                context.propagateValue("message", message);
            }
        });

        let wasError = false;

        function cleanup() {
            removePythonShell(handle);

            if (isInlineScript) {
                unlinkSync(scriptFilePath);
            }
        }

        pythonShell.on("close", () => {
            if (!wasError) {
                const { wasmFlowRuntimeTerminated } =
                    getPythonShell(handle);

                if (!wasmFlowRuntimeTerminated) {
                    context.propagateValueThroughSeqout();
                }

                cleanup();
            }
        });

        pythonShell.on("pythonError", err => {
            wasError = true;

            const { wasmFlowRuntimeTerminated } = getPythonShell(handle);
            if (!wasmFlowRuntimeTerminated) {
                context.throwError(err.toString());
            }

            cleanup();
        });

        pythonShell.on("error", err => {
            wasError = true;

            const { wasmFlowRuntimeTerminated } = getPythonShell(handle);
            if (!wasmFlowRuntimeTerminated) {
                context.throwError(err.toString());
            }

            cleanup();
        });

        context.propagateValue("handle", handle);
    }
});

registerAction({
    type: "PythonSendMessage",
    execute(context) {
        const handle = context.evalProperty<number>("handle");
        if (!handle) {
            context.throwError(`Handle not defined`);
            return;
        }
        const { pythonShell } = getPythonShell(handle);
        if (!pythonShell) {
            context.throwError(`Invalid handle ` + handle);
            return;
        }

        const message = context.evalProperty<string>("message");
        if (!message) {
            context.throwError(`Message not defined`);
            return;
        }

        pythonShell.send(message.toString());

        context.propagateValueThroughSeqout();
    }
});

registerAction({
    type: "PythonEnd",
    execute(context) {
        const handle = context.evalProperty<number>("handle");
        if (!handle) {
            context.throwError(`Handle not defined`);
            return;
        }
        const { pythonShell } = getPythonShell(handle);
        if (!pythonShell) {
            context.throwError(`Invalid handle ` + handle);
            return;
        }

        pythonShell.end(() => {
            context.propagateValueThroughSeqout();
        });
    }
});

////////////////////////////////////////////////////////////////////////////////

const handleToPythonShell = new Map<
    number,
    {
        wasmFlowRuntime: IWasmFlowRuntime;
        wasmFlowRuntimeTerminated: boolean;
        pythonShell: PythonShell;
    }
>();
let lastPythonShellHandle = 0;

function getNextPythonShellHandle() {
    return lastPythonShellHandle + 1;
}

function addPythonShell(
    wasmFlowRuntime: IWasmFlowRuntime,
    pythonShell: PythonShell
) {
    lastPythonShellHandle = getNextPythonShellHandle();

    handleToPythonShell.set(lastPythonShellHandle, {
        wasmFlowRuntime,
        wasmFlowRuntimeTerminated: false,
        pythonShell
    });

    return lastPythonShellHandle;
}

function getPythonShell(handle: number) {
    return (
        handleToPythonShell.get(handle) || {
            pythonShell: undefined,
            wasmFlowRuntime: undefined,
            wasmFlowRuntimeTerminated: true
        }
    );
}

function removePythonShell(handle: number) {
    handleToPythonShell.delete(handle);
}

onWasmFlowRuntimeTerminate((wasmFlowRuntime: IWasmFlowRuntime) => {
    for (const item of handleToPythonShell) {
        if (item[1].wasmFlowRuntime == wasmFlowRuntime) {
            item[1].wasmFlowRuntimeTerminated = true;
            // end() only closes stdin, which doesn't stop a running script
            item[1].pythonShell.kill();
        }
    }
});
