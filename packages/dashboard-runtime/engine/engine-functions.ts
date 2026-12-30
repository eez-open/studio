import type { EngineRequest } from "../types";
import {
    getValue,
    getArrayValue,
    createWasmValue,
    getJSObjectFromID,
    jsObjectIncRef,
    jsObjectDecRef,
    onJSObjectChanged
} from "./values";
import { getWasmFlowRuntime } from "./modules";
import { DashboardComponentContext } from "./component-context";

// The functions in this file are called from eez_runtime.wasm by their name, so
// they are global. The first parameter is the ID of the WASM module.

////////////////////////////////////////////////////////////////////////////////

const wasmModuleToMessageToDebugger = new Map<number, Uint8Array>();

// messages of the engine to the debugger since the last call
export function takeMessageToDebugger(wasmModuleId: number) {
    const messageToDebugger = wasmModuleToMessageToDebugger.get(wasmModuleId);
    wasmModuleToMessageToDebugger.delete(wasmModuleId);
    return messageToDebugger;
}

function startToDebuggerMessage(wasmModuleId: number) {}

function writeDebuggerBuffer(wasmModuleId: number, buffer: any) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    let newMessageToDebugger = new Uint8Array(buffer);

    let currentMessagesToDebugger =
        wasmModuleToMessageToDebugger.get(wasmModuleId);

    let messageToDebugger;

    if (currentMessagesToDebugger) {
        // merge
        messageToDebugger = new Uint8Array(
            currentMessagesToDebugger.length + newMessageToDebugger.length
        );
        messageToDebugger.set(currentMessagesToDebugger);
        messageToDebugger.set(
            newMessageToDebugger,
            currentMessagesToDebugger.length
        );
    } else {
        messageToDebugger = newMessageToDebugger;
    }

    wasmModuleToMessageToDebugger.set(wasmModuleId, messageToDebugger);
}

function finishToDebuggerMessage(wasmModuleId: number) {}

////////////////////////////////////////////////////////////////////////////////

function executeScpi(
    wasmModuleId: number,
    instrumentPtr: number,
    arr: any,
    isQuery: number,
    timeout: number,
    delay: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    const result = getArrayValue(WasmFlowRuntime, instrumentPtr, [
        "object:Instrument"
    ]);
    if (!result) {
        WasmFlowRuntime._onScpiResult(
            WasmFlowRuntime.stringToNewUTF8("Invalid instrument"),
            0,
            0,
            0
        );
        return;
    }

    const instrument = result.value as any as {
        id: string;
    };

    const data: EngineRequest = {
        scpiCommand: {
            instrumentId: instrument.id,
            command: new Uint8Array(arr),
            isQuery: isQuery ? true : false,
            timeout,
            delay
        }
    };

    setTimeout(() => WasmFlowRuntime.postWorkerToRendererMessage(data));
}

function executeDashboardComponent(
    wasmModuleId: number,
    componentType: number,
    flowStateIndex: number,
    componentIndex: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    const dashboardComponentContext = new DashboardComponentContext(
        WasmFlowRuntime,
        flowStateIndex,
        componentIndex
    );

    const componentName =
        WasmFlowRuntime.assetsMap.dashboardComponentTypeToNameMap[
            componentType
        ];

    let aClass = WasmFlowRuntime.getClassByName(componentName);
    if (!aClass) {
        aClass = WasmFlowRuntime.getClassByName(componentName + "Widget");
    }
    if (!aClass) {
        aClass = WasmFlowRuntime.getClassByName(
            componentName + "ActionComponent"
        );
    }

    if (aClass && aClass.classInfo.execute) {
        aClass.classInfo.execute(dashboardComponentContext);
    } else {
        dashboardComponentContext.throwError(
            `Unknown component ${componentName}`
        );
    }
}

function operationJsonGet(
    wasmModuleId: number,
    jsObjectID: number,
    propertyName: string
) {
    let value = undefined;

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        value = getJSObjectFromID(jsObjectID, wasmModuleId);

        const path = [];
        let part = "";

        for (let i = 0; i < propertyName.length; i++) {
            const ch = propertyName[i];
            if (ch == "\\") {
                i++;
                if (i < propertyName.length) {
                    part += propertyName[i];
                }
            } else if (ch == ".") {
                path.push(part);
                part = "";
            } else {
                part += ch;
            }
        }
        path.push(part);

        for (let i = 0; value && i < path.length; i++) {
            value = value[path[i]];
        }
    }

    return createWasmValue(WasmFlowRuntime, value);
}

function operationJsonSet(
    wasmModuleId: number,
    jsObjectID: number,
    property: string,
    valuePtr: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        let value = getJSObjectFromID(jsObjectID, wasmModuleId);
        const propertyParts = property.split(".");
        for (let i = 0; value && i < propertyParts.length - 1; i++) {
            value = value[propertyParts[i]];
        }

        if (value) {
            value[propertyParts[propertyParts.length - 1]] = getValue(
                WasmFlowRuntime,
                valuePtr
            ).value;
            onJSObjectChanged(wasmModuleId);

            return 0; // success
        }
    }

    return 1; // error
}

function operationJsonArrayLength(wasmModuleId: number, jsObjectID: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        let value = getJSObjectFromID(jsObjectID, wasmModuleId);
        if (value && Array.isArray(value)) {
            return value.length; // success
        }
    }

    return -1; // error
}

function operationJsonArraySlice(
    wasmModuleId: number,
    jsObjectID: number,
    from: number,
    to: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        let array = getJSObjectFromID(jsObjectID, wasmModuleId);
        if (array && Array.isArray(array)) {
            if (to == -1) {
                to = array.length;
            }

            return createWasmValue(WasmFlowRuntime, array.slice(from, to));
        }
    }

    return createWasmValue(WasmFlowRuntime, Error()); // error
}

function operationJsonArrayAppend(
    wasmModuleId: number,
    jsObjectID: number,
    valuePtr: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        let array = getJSObjectFromID(jsObjectID, wasmModuleId);
        if (array && Array.isArray(array)) {
            return createWasmValue(WasmFlowRuntime, [
                ...array,
                getValue(WasmFlowRuntime, valuePtr).value
            ]);
        }
    }

    return createWasmValue(WasmFlowRuntime, Error()); // error
}

function operationJsonArrayInsert(
    wasmModuleId: number,
    jsObjectID: number,
    position: number,
    valuePtr: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        let array = getJSObjectFromID(jsObjectID, wasmModuleId);
        if (array && Array.isArray(array)) {
            if (position < 0) {
                position = 0;
            } else if (position > array.length) {
                position = array.length;
            }

            const newArray = [
                ...array.slice(0, position),
                getValue(WasmFlowRuntime, valuePtr).value,
                ...array.slice(position)
            ];

            return createWasmValue(WasmFlowRuntime, newArray);
        }
    }

    return createWasmValue(WasmFlowRuntime, Error()); // error
}

function operationJsonArrayRemove(
    wasmModuleId: number,
    jsObjectID: number,
    position: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        let array = getJSObjectFromID(jsObjectID, wasmModuleId);
        if (array && Array.isArray(array)) {
            if (position >= 0 && position < array.length) {
                const newArray = [
                    ...array.slice(0, position),
                    ...array.slice(position + 1)
                ];

                return createWasmValue(WasmFlowRuntime, newArray);
            }
        }
    }

    return createWasmValue(WasmFlowRuntime, Error()); // error
}

function operationJsonClone(wasmModuleId: number, jsObjectID: number) {
    let value = undefined;

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        value = getJSObjectFromID(jsObjectID, wasmModuleId);
        if (value) {
            value = JSON.parse(JSON.stringify(value));
        }
    }

    return createWasmValue(WasmFlowRuntime, value);
}

function operationJsonMake(wasmModuleId: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    return createWasmValue(WasmFlowRuntime, {});
}

function operationStringFormat(
    wasmModuleId: number,
    format: string,
    paramValuePtr: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        const param = getValue(WasmFlowRuntime, paramValuePtr).value;
        try {
            const result = (window as any).d3.format(format)(param);
            return createWasmValue(WasmFlowRuntime, result);
        } catch (err) {}
    }

    return createWasmValue(WasmFlowRuntime, Error()); // error
}

function operationStringFormatPrefix(
    wasmModuleId: number,
    format: string,
    valueValuePtr: number,
    paramValuePtr: number
) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        console.log(format);
        const value = getValue(WasmFlowRuntime, valueValuePtr).value;
        console.log(value);
        const param = getValue(WasmFlowRuntime, paramValuePtr).value;
        console.log(param);
        try {
            const result = (window as any).d3.formatPrefix(
                format,
                value
            )(param);
            console.log(result);
            return createWasmValue(WasmFlowRuntime, result);
        } catch (err) {
            console.error(err);
        }
    }

    return createWasmValue(WasmFlowRuntime, Error()); // error
}

function convertFromJson(
    wasmModuleId: number,
    jsObjectID: number,
    toValueTypeIndex: number
) {
    let value = undefined;

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        value = getJSObjectFromID(jsObjectID, wasmModuleId);
    }

    return createWasmValue(WasmFlowRuntime, value, toValueTypeIndex);
}

function convertToJson(wasmModuleId: number, valuePtr: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);

    return createWasmValue(
        WasmFlowRuntime,
        getValue(WasmFlowRuntime, valuePtr).value,
        +WasmFlowRuntime.assetsMap.typeIndexes["json"]
    );
}

function getObjectVariableMemberValue(
    wasmModuleId: number,
    arrayValuePtr: number,
    memberIndex: number
) {
    let value = undefined;

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        value = WasmFlowRuntime.postWorkerToRendererMessage({
            getObjectVariableMemberValue: { arrayValuePtr, memberIndex }
        });
    }

    return createWasmValue(WasmFlowRuntime, value);
}

function operationBlobToString(
    wasmModuleId: number,
    blobPtr: number,
    len: number
) {
    let value = undefined;

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        value = Buffer.from(
            WasmFlowRuntime.HEAP8.buffer,
            blobPtr,
            len
        ).toString("utf8");
    }

    return createWasmValue(WasmFlowRuntime, value);
}

function dashboardObjectValueIncRef(wasmModuleId: number, jsObjectID: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        jsObjectIncRef(jsObjectID, wasmModuleId);
    }
}

function dashboardObjectValueDecRef(wasmModuleId: number, jsObjectID: number) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        jsObjectDecRef(jsObjectID, wasmModuleId);
    }
}

function onObjectArrayValueFree(wasmModuleId: number, ptr: number) {
    console.log("onObjectArrayValueFree", wasmModuleId, ptr);

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (!WasmFlowRuntime) {
        return;
    }

    const arrayValue = getArrayValue(WasmFlowRuntime, ptr);
    const data: EngineRequest = {
        freeArrayValue: arrayValue
    };

    setTimeout(() => WasmFlowRuntime.postWorkerToRendererMessage(data));
}

function getBitmapAsDataURL(wasmModuleId: number, name: string) {
    let dataURL: string | null = null;

    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        dataURL = WasmFlowRuntime.postWorkerToRendererMessage({
            getBitmapAsDataURL: { name }
        });
    }

    return createWasmValue(WasmFlowRuntime, dataURL);
}

function setDashboardColorTheme(wasmModuleId: number, themeName: string) {
    const WasmFlowRuntime = getWasmFlowRuntime(wasmModuleId);
    if (WasmFlowRuntime) {
        WasmFlowRuntime.postWorkerToRendererMessage({
            setDashboardColorTheme: { themeName }
        });
    }
}

////////////////////////////////////////////////////////////////////////////////

(global as any).startToDebuggerMessage = startToDebuggerMessage;
(global as any).writeDebuggerBuffer = writeDebuggerBuffer;
(global as any).finishToDebuggerMessage = finishToDebuggerMessage;
(global as any).executeDashboardComponent = executeDashboardComponent;
(global as any).operationJsonGet = operationJsonGet;
(global as any).operationJsonSet = operationJsonSet;
(global as any).operationJsonArrayLength = operationJsonArrayLength;
(global as any).operationJsonArraySlice = operationJsonArraySlice;
(global as any).operationJsonArrayAppend = operationJsonArrayAppend;
(global as any).operationJsonArrayInsert = operationJsonArrayInsert;
(global as any).operationJsonArrayRemove = operationJsonArrayRemove;
(global as any).operationJsonClone = operationJsonClone;
(global as any).operationJsonMake = operationJsonMake;
(global as any).operationStringFormat = operationStringFormat;
(global as any).operationStringFormatPrefix = operationStringFormatPrefix;
(global as any).convertFromJson = convertFromJson;
(global as any).convertToJson = convertToJson;
(global as any).getObjectVariableMemberValue = getObjectVariableMemberValue;
(global as any).operationBlobToString = operationBlobToString;
(global as any).dashboardObjectValueIncRef = dashboardObjectValueIncRef;
(global as any).dashboardObjectValueDecRef = dashboardObjectValueDecRef;
(global as any).onObjectArrayValueFree = onObjectArrayValueFree;
(global as any).getBitmapAsDataURL = getBitmapAsDataURL;
(global as any).setDashboardColorTheme = setDashboardColorTheme;
(global as any).executeScpi = executeScpi;
