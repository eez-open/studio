import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import { PassThrough } from "stream";

import { onWasmFlowRuntimeTerminate } from "../engine/modules";
import { registerAction } from "../registry";
import type { IWasmFlowRuntime } from "../types";

////////////////////////////////////////////////////////////////////////////////

const activeExecuteProcesses = new Map<
    number,
    ChildProcessWithoutNullStreams[]
>();

onWasmFlowRuntimeTerminate((wasmFlowRuntime: IWasmFlowRuntime) => {
    const processes = activeExecuteProcesses.get(wasmFlowRuntime.wasmModuleId);
    if (processes) {
        processes.forEach(process => {
            process.kill();
        });
        activeExecuteProcesses.delete(wasmFlowRuntime.wasmModuleId);
    }
});

function registerProcess(
    wasmFlowRuntime: IWasmFlowRuntime,
    process: ChildProcessWithoutNullStreams
) {
    let processes = activeExecuteProcesses.get(wasmFlowRuntime.wasmModuleId);
    if (!processes) {
        processes = [];
        activeExecuteProcesses.set(wasmFlowRuntime.wasmModuleId, processes);
    }
    processes.push(process);
}

function unregisterProcess(
    wasmFlowRuntime: IWasmFlowRuntime,
    process: ChildProcessWithoutNullStreams
) {
    let processes = activeExecuteProcesses.get(wasmFlowRuntime.wasmModuleId);
    if (processes) {
        const index = processes.indexOf(process);
        if (index != -1) {
            processes.splice(index, 1);
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

registerAction({
    type: "ExecuteCommand",
    execute(context) {
        const commandValue: any = context.evalProperty("command");
        if (typeof commandValue != "string") {
            context.throwError("command is not a string");
            return;
        }
        const argsValue: any = context.evalProperty("arguments");
        if (!Array.isArray(argsValue)) {
            context.throwError("arguments is not an array");
            return;
        }

        const i = argsValue.findIndex((arg: any) => typeof arg != "string");
        if (i != -1) {
            context.throwError(
                `argument at position ${i + 1} is not a string`
            );
            return;
        }

        try {
            let childProcess = spawn(commandValue, argsValue);

            const passThroughStdout = new PassThrough();
            childProcess.stdout.pipe(passThroughStdout);
            context.propagateValue("stdout", passThroughStdout);

            const passThroughStderr = new PassThrough();
            childProcess.stderr.pipe(passThroughStderr);
            context.propagateValue("stderr", passThroughStderr);

            let processFinished = false;
            context = context.startAsyncExecution();
            registerProcess(context.WasmFlowRuntime, childProcess);

            function endAsyncExecution() {
                context.endAsyncExecution();
                processFinished = true;
                unregisterProcess(context.WasmFlowRuntime, childProcess);
            }

            childProcess.on("exit", code => {
                if (!processFinished) {
                    context.propagateValue("finished", code);
                    endAsyncExecution();
                }
            });

            childProcess.on("error", err => {
                if (!processFinished) {
                    context.throwError(err.toString());
                    endAsyncExecution();
                }
            });

            childProcess.on("close", code => {
                if (!processFinished) {
                    context.propagateValue("finished", code);
                    endAsyncExecution();
                }
            });
            childProcess.on("disconnect", () => {
                if (!processFinished) {
                    context.propagateValue("finished", -1);
                    endAsyncExecution();
                }
            });

            context.propagateValueThroughSeqout();
        } catch (err: any) {
            context.throwError(err.toString());
        }
    }
});
