import type {
    WorkerToRenderMessage,
    IPropertyValue,
    IWasmFlowRuntime
} from "eez-studio-types";

import type { RendererToWorkerMessage } from "project-editor/flow/runtime/wasm-worker-interfaces";

import { createWasmValue } from "project-editor/flow/runtime/wasm-value";

import { getLvglWasmFlowRuntimeConstructor } from "project-editor/lvgl/lvgl-versions";
import { LVGLVersion } from "project-editor/project/project";

import { dashboardServices } from "project-editor/flow/runtime/dashboard-services";

import type { DashboardRuntime } from "dashboard-runtime/runtime";
import { PropertyEvaluator } from "dashboard-runtime/engine/evaluator";
import { takeMessageToDebugger } from "dashboard-runtime/engine/engine-functions";
import {
    getWasmFlowRuntime,
    registerWasmFlowRuntime,
    terminateWasmFlowRuntime
} from "dashboard-runtime/engine/modules";

export {
    onWasmFlowRuntimeTerminate,
    offWasmFlowRuntimeTerminate
} from "dashboard-runtime/engine/modules";

export const eez_flow_runtime_constructor = require("project-editor/flow/runtime/wasm/eez_runtime.js");

////////////////////////////////////////////////////////////////////////////////

function getLvglScreenByName(wasmModuleId: number, name: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglScreenByName: { name }
    });
}

function getLvglObjectByName(wasmModuleId: number, name: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglObjectByName: { name }
    });
}

function getLvglGroupByName(wasmModuleId: number, name: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglGroupByName: { name }
    });
}

function getLvglStyleByName(wasmModuleId: number, name: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglStyleByName: { name }
    });
}

function getLvglImageByName(wasmModuleId: number, name: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglImageByName: { name }
    });
}

function getLvglFontByName(wasmModuleId: number, name: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglFontByName: { name }
    });
}

function getLvglObjectNameFromIndex(wasmModuleId: number, index: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    return WasmFlowRuntime.postWorkerToRendererMessage({
        getLvglObjectNameFromIndex: { index }
    });
}

function lvglObjAddStyle(
    wasmModuleId: number,
    targetObj: number,
    styleIndex: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglObjAddStyle: { targetObj, styleIndex }
    });
}

function lvglObjRemoveStyle(
    wasmModuleId: number,
    targetObj: number,
    styleIndex: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglObjRemoveStyle: { targetObj, styleIndex }
    });
}

function lvglSetColorTheme(wasmModuleId: number, themeName: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglSetColorTheme: { themeName }
    });
}

function lvglCreateScreen(wasmModuleId: number, screenIndex: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglCreateScreen: { screenIndex }
    });
}

function lvglDeleteScreen(wasmModuleId: number, screenIndex: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglDeleteScreen: { screenIndex }
    });
}

function lvglScreenTick(wasmModuleId: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglScreenTick: {}
    });
}

function lvglOnEventHandler(
    wasmModuleId: number,
    obj: number,
    eventCode: number,
    event: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    WasmFlowRuntime.postWorkerToRendererMessage({
        lvglOnEventHandler: {
            obj,
            eventCode,
            event
        }
    });
}

////////////////////////////////////////////////////////////////////////////////

(global as any).getLvglScreenByName = getLvglScreenByName;
(global as any).getLvglObjectByName = getLvglObjectByName;
(global as any).getLvglGroupByName = getLvglGroupByName;
(global as any).getLvglStyleByName = getLvglStyleByName;
(global as any).getLvglImageByName = getLvglImageByName;
(global as any).getLvglFontByName = getLvglFontByName;
(global as any).getLvglObjectNameFromIndex = getLvglObjectNameFromIndex;
(global as any).lvglObjAddStyle = lvglObjAddStyle;
(global as any).lvglObjRemoveStyle = lvglObjRemoveStyle;
(global as any).lvglSetColorTheme = lvglSetColorTheme;
(global as any).lvglCreateScreen = lvglCreateScreen;
(global as any).lvglDeleteScreen = lvglDeleteScreen;
(global as any).lvglScreenTick = lvglScreenTick;
(global as any).lvglOnEventHandler = lvglOnEventHandler;

////////////////////////////////////////////////////////////////////////////////

// Returns false if it is not one of the messages that are only passed to the
// engine.
function postMessageToEngine(
    WasmFlowRuntime: IWasmFlowRuntime,
    rendererToWorkerMessage: RendererToWorkerMessage
) {
    if (rendererToWorkerMessage.scpiResult) {
        let errorMessagePtr = 0;
        let resultPtr = 0;
        let resultLen = 0;
        let blob = 0;

        if (rendererToWorkerMessage.scpiResult.errorMessage) {
            errorMessagePtr = WasmFlowRuntime.stringToNewUTF8(
                rendererToWorkerMessage.scpiResult.errorMessage
            );
        } else {
            let result = rendererToWorkerMessage.scpiResult.result!;
            if (result instanceof Uint8Array) {
                resultPtr = WasmFlowRuntime._malloc(result.length);
                WasmFlowRuntime.HEAPU8.set(result, resultPtr);
                resultLen = result.length;
                blob = 1;
            } else {
                const resultArr = new Uint8Array(result);
                resultPtr = WasmFlowRuntime._malloc(resultArr.length + 1);
                WasmFlowRuntime.HEAPU8.set(resultArr, resultPtr);
                WasmFlowRuntime.HEAPU8[resultPtr + resultArr.length] = 0;
                resultLen = resultArr.length;
            }
        }

        WasmFlowRuntime._onScpiResult(
            errorMessagePtr,
            resultPtr,
            resultLen,
            blob
        );

        WasmFlowRuntime._mainLoop();

        return true;
    }

    if (rendererToWorkerMessage.messageFromDebugger) {
        const messageFromDebugger = new Uint8Array(
            rendererToWorkerMessage.messageFromDebugger
        );
        const ptr = WasmFlowRuntime._malloc(messageFromDebugger.length);
        WasmFlowRuntime.HEAPU8.set(messageFromDebugger, ptr);

        WasmFlowRuntime._onMessageFromDebugger(
            ptr,
            messageFromDebugger.length
        );

        WasmFlowRuntime._free(ptr);

        //WasmFlowRuntime._mainLoop();

        return true;
    }

    if (rendererToWorkerMessage.executeWidgetAction) {
        const { flowStateIndex, componentIndex, outputIndex, arrayValue } =
            rendererToWorkerMessage.executeWidgetAction;

        const valuePtr = createWasmValue(WasmFlowRuntime, arrayValue);

        WasmFlowRuntime._propagateValue(
            flowStateIndex,
            componentIndex,
            outputIndex,
            valuePtr
        );

        WasmFlowRuntime._valueFree(valuePtr);

        return true;
    }

    return false;
}

// for the projects that are not dashboards
export function createWasmWorker(
    wasmModuleId: number,
    debuggerMessageSubsciptionFilter: number,
    postWorkerToRenderMessage: (data: WorkerToRenderMessage) => void,
    lvglVersion: LVGLVersion | undefined,
    displayWidth: number,
    displayHeight: number,
    darkTheme: boolean,
    screensLifetimeSupport: boolean,
    getClassByName: (className: string) => any,
    readSettings: (key: string) => any,
    writeSettings: (key: string, value: any) => any,
    hasWidgetHandle: (
        flowStateIndex: number,
        componentIndex: number
    ) => boolean,
    getWidgetHandle: (flowStateIndex: number, componentIndex: number) => number,
    getWidgetHandleInfo: (widgetHandle: number) =>
        | {
              flowStateIndex: number;
              componentIndex: number;
          }
        | undefined
) {
    let WasmFlowRuntime: IWasmFlowRuntime;

    if (lvglVersion != undefined) {
        WasmFlowRuntime = getLvglWasmFlowRuntimeConstructor(lvglVersion)(
            postWorkerToRenderMessage
        );
    } else {
        WasmFlowRuntime = eez_flow_runtime_constructor(
            postWorkerToRenderMessage
        );
    }

    WasmFlowRuntime.wasmModuleId = wasmModuleId;

    WasmFlowRuntime.services = dashboardServices;

    WasmFlowRuntime.getClassByName = getClassByName;
    WasmFlowRuntime.readSettings = readSettings;
    WasmFlowRuntime.writeSettings = writeSettings;
    WasmFlowRuntime.hasWidgetHandle = hasWidgetHandle;
    WasmFlowRuntime.getWidgetHandle = getWidgetHandle;
    WasmFlowRuntime.getWidgetHandleInfo = getWidgetHandleInfo;

    registerWasmFlowRuntime(WasmFlowRuntime);

    const propertyEvaluator = new PropertyEvaluator(WasmFlowRuntime);

    let stopScriptCalled = false;

    const postRendererToWorkerMessage = async function (
        rendererToWorkerMessage: RendererToWorkerMessage
    ) {
        if (stopScriptCalled) {
            return;
        }

        if (postMessageToEngine(WasmFlowRuntime, rendererToWorkerMessage)) {
            return;
        }

        if (rendererToWorkerMessage.stopScript) {
            WasmFlowRuntime._stopScript();
            stopScriptCalled = true;
            return;
        }

        if (rendererToWorkerMessage.init) {
            WasmFlowRuntime.assetsMap = rendererToWorkerMessage.init.assetsMap;

            //
            const assets = rendererToWorkerMessage.init.assetsData;
            var ptr = WasmFlowRuntime._malloc(assets.length);
            WasmFlowRuntime.HEAPU8.set(assets, ptr);

            WasmFlowRuntime._init(
                wasmModuleId,
                debuggerMessageSubsciptionFilter,
                ptr,
                assets.length,
                displayWidth,
                displayHeight,
                darkTheme,
                -(new Date().getTimezoneOffset() / 60) * 100,
                screensLifetimeSupport
            );

            WasmFlowRuntime._free(ptr);
        }

        if (rendererToWorkerMessage.wheel) {
            if (rendererToWorkerMessage.wheel.updated) {
                WasmFlowRuntime._onMouseWheelEvent(
                    rendererToWorkerMessage.wheel.deltaY,
                    rendererToWorkerMessage.wheel.pressed
                );
            }
        }

        if (rendererToWorkerMessage.pointerEvents) {
            for (
                let i = 0;
                i < rendererToWorkerMessage.pointerEvents.length;
                i++
            ) {
                const pointerEvent = rendererToWorkerMessage.pointerEvents[i];
                WasmFlowRuntime._onPointerEvent(
                    pointerEvent.x,
                    pointerEvent.y,
                    pointerEvent.pressed
                );
            }
        }

        if (rendererToWorkerMessage.keysPressed) {
            for (
                let i = 0;
                i < rendererToWorkerMessage.keysPressed.length;
                i++
            ) {
                const key = rendererToWorkerMessage.keysPressed[i];
                WasmFlowRuntime._onKeyPressed(key);
            }
        }

        const workerToRenderMessage: WorkerToRenderMessage = {};

        workerToRenderMessage.propertyValues =
            propertyEvaluator.getChangedValues(
                rendererToWorkerMessage.evalProperties
            ) as IPropertyValue[] | undefined;

        var buf_addr = WasmFlowRuntime._getSyncedBuffer();
        if (buf_addr != 0) {
            workerToRenderMessage.screen = new Uint8ClampedArray(
                WasmFlowRuntime.HEAPU8.subarray(
                    buf_addr,
                    buf_addr +
                        WasmFlowRuntime.assetsMap.displayWidth *
                            WasmFlowRuntime.assetsMap.displayHeight *
                            4
                )
            );
        }

        workerToRenderMessage.isRTL = WasmFlowRuntime._isRTL();

        const messageToDebugger = takeMessageToDebugger(wasmModuleId);
        if (messageToDebugger != undefined) {
            workerToRenderMessage.messageToDebugger = messageToDebugger;
        }

        postWorkerToRenderMessage(workerToRenderMessage);
    };

    return {
        wasm: WasmFlowRuntime,
        postMessage: postRendererToWorkerMessage,
        terminate: () => {
            terminateWasmFlowRuntime(WasmFlowRuntime);
        }
    };
}

// The same interface for the dashboards. packages/dashboard-runtime calls the
// engine by itself, here are only the messages of the debugger, SCPI and of the
// widgets rendered by React.
export function createDashboardRuntimeWorker(
    dashboardRuntime: DashboardRuntime
): ReturnType<typeof createWasmWorker> {
    const wasm = dashboardRuntime.wasm as IWasmFlowRuntime;

    let stopScriptCalled = false;

    return {
        wasm,
        postMessage: async (message: RendererToWorkerMessage) => {
            if (stopScriptCalled) {
                return;
            }
            if (message.stopScript) {
                wasm._stopScript();
                stopScriptCalled = true;
                return;
            }
            postMessageToEngine(wasm, message);
        },
        terminate: () => dashboardRuntime.dispose()
    };
}
