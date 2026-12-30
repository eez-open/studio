import type { IWasmFlowRuntime } from "../types";

////////////////////////////////////////////////////////////////////////////////

// loaded WASM modules by their ID
const wasmFlowRuntimes = new Map<number, IWasmFlowRuntime>();

export function registerWasmFlowRuntime(WasmFlowRuntime: IWasmFlowRuntime) {
    wasmFlowRuntimes.set(WasmFlowRuntime.wasmModuleId, WasmFlowRuntime);
}

export function getWasmFlowRuntime(wasmModuleId: number) {
    return wasmFlowRuntimes.get(wasmModuleId)!;
}

export function terminateWasmFlowRuntime(WasmFlowRuntime: IWasmFlowRuntime) {
    wasmFlowRuntimes.delete(WasmFlowRuntime.wasmModuleId);
    fireTerminateEvent(WasmFlowRuntime);
}

////////////////////////////////////////////////////////////////////////////////

type WasmFlowRuntimeTerminateCallback = (
    WasmFlowRuntime: IWasmFlowRuntime
) => void;

const wasmFlowRuntimeTerminateCallbacks: WasmFlowRuntimeTerminateCallback[] =
    [];

export function onWasmFlowRuntimeTerminate(
    callback: WasmFlowRuntimeTerminateCallback
) {
    wasmFlowRuntimeTerminateCallbacks.push(callback);
}

export function offWasmFlowRuntimeTerminate(
    callback: WasmFlowRuntimeTerminateCallback
) {
    const i = wasmFlowRuntimeTerminateCallbacks.indexOf(callback);
    if (i != -1) {
        wasmFlowRuntimeTerminateCallbacks.splice(i, 1);
    }
}

function fireTerminateEvent(WasmFlowRuntime: IWasmFlowRuntime) {
    for (const callback of wasmFlowRuntimeTerminateCallbacks) {
        callback(WasmFlowRuntime);
    }
}
