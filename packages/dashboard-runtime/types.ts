import type { Stream } from "stream";

import type { DashboardServices } from "./host";

// The runtime does not import from the other packages, so it has its own copy
// of the types it shares with eez-studio-types. They must stay compatible, the
// Studio code uses both.

export type BasicType =
    | "integer"
    | "float"
    | "double"
    | "boolean"
    | "string"
    | "date"
    | "blob"
    | "stream"
    | "widget"
    | "json"
    | "event"
    | "any";

export type OtherBasicType =
    | "undefined"
    | "null"
    | `int8`
    | `uint8`
    | `int16`
    | `uint16`
    | `int32`
    | `uint32`
    | `int64`
    | `uint64`
    | `stringasset`
    | `arrayasset`
    | `arrayref`;

export type ValueType =
    | BasicType
    | OtherBasicType
    | `object:${string}`
    | `enum:${string}`
    | `struct:${string}`
    | `dynamic:${string}`
    | `array:${BasicType}`
    | `array:array:${BasicType}`
    | `array:object:${string}`
    | `array:struct:${string}`
    | `array:enum:${string}`
    | `array:dynamic:${string}`
    | `importedProject`;

export type Value =
    | null
    | undefined
    | boolean
    | number
    | string
    | Uint8Array
    | Stream
    | Date
    | ObjectOrArrayValue;

export type ObjectOrArrayValue =
    | undefined
    | Value[]
    | { [fieldName: string]: Value };

export type ValueWithType = {
    value: Value;
    valueType: ValueType;
};

export type ObjectOrArrayValueWithType = {
    value: ObjectOrArrayValue;
    valueType: ValueType;
};

////////////////////////////////////////////////////////////////////////////////

export interface IObjectVariableValueFieldDescription {
    name: string;
    valueType: ValueType | IObjectVariableValueFieldDescription[];
    getFieldValue(objectVariableValue: any): any;
}

export interface IObjectVariableType {
    valueFieldDescriptions: IObjectVariableValueFieldDescription[];
}

////////////////////////////////////////////////////////////////////////////////

export interface IField {
    name: string;
    valueType: ValueType;
}

export interface IObjectType {
    kind: "object";
    valueType: ValueType;
    fields: IField[];
    fieldIndexes: { [key: string]: number };
    open: boolean;
}

export interface IArrayType {
    kind: "array";
    valueType: ValueType;
    elementType: IType;
}

export interface IBasicType {
    kind: "basic";
    valueType: ValueType;
}

export type IType = IArrayType | IObjectType | IBasicType;

// the part of the assets map (made by the Studio build) used by the runtime
export interface AssetsMap {
    flows: {
        flowIndex: number;
        components: {
            componentIndex: number;
            inputIndexes: { [inputName: string]: number };
            outputs: {
                outputName: string;
                actionFlowIndex: number;
                valueTypeIndex: number;
            }[];
            outputIndexes: { [outputName: string]: number };
            properties: { valueTypeIndex: number }[];
            propertyIndexes: { [propertyName: string]: number };
        }[];
    }[];
    actionFlowIndexes: { [actionName: string]: number };
    jsonValues: any[];
    dashboardComponentTypeToNameMap: { [componentType: number]: string };
    types: IType[];
    typeIndexes: { [key: string]: string };
    // names, a value of the type bitmap is the index + 1
    bitmaps: string[];
    displayWidth: number;
    displayHeight: number;
}

////////////////////////////////////////////////////////////////////////////////

// Request from the engine to its owner. The rest of the messages (SCPI
// commands, object variables, LVGL) are not known to the runtime, they are
// passed to the host.
export interface EngineRequest {
    init?: any;
    setDashboardColorTheme?: { themeName: string };
    [name: string]: any;
}

// eez_runtime.wasm
export interface IWasmFlowRuntime {
    // emscripten API
    HEAP8: Uint8Array;
    HEAPU8: Uint8Array;
    HEAP16: Uint8Array;
    HEAPU16: Uint8Array;
    HEAP32: Uint32Array;
    HEAPU32: Uint32Array;

    HEAPF32: Float32Array;
    HEAPF64: Float64Array;

    stringToNewUTF8(str: string): number;
    UTF8ToString(ptr: number): string;

    _malloc(size: number): number;
    _free(ptr: number): void;

    // set by the owner
    wasmModuleId: number;
    assetsMap: AssetsMap;
    postWorkerToRendererMessage: (message: any) => any;

    // An asynchronous action has ended. Not set by all the owners.
    onAsyncExecutionEnd?: () => void;

    getClassByName: (className: string) => any;

    readSettings: (key: string) => any;
    writeSettings: (key: string, value: any) => any;

    hasWidgetHandle: (
        flowStateIndex: number,
        componentIndex: number
    ) => boolean;
    getWidgetHandle: (flowStateIndex: number, componentIndex: number) => number;
    getWidgetHandleInfo: (
        widgetHandle: number
    ) => { flowStateIndex: number; componentIndex: number } | undefined;

    services: DashboardServices;

    // eez-framework API
    _init(
        wasmModuleId: number,
        debuggerMessageSubsciptionFilter: number,
        assets: number,
        assetsSize: number,
        displayWidth: number,
        displayHeight: number,
        darkTheme: boolean,
        timeZone: number,
        screensLifetimeSupport: boolean
    ): void;
    _mainLoop(): boolean;
    _getSyncedBuffer(): number;
    _isRTL(): boolean;

    _onMessageFromDebugger(
        messageData: number,
        messageDataSize: number
    ): void;
    _setDebuggerMessageSubsciptionFilter(filter: number): void;

    _stopScript(): void;
    _flowCleanup(): void;

    _createUndefinedValue(): number;
    _createNullValue(): number;
    _createIntValue(value: number): number;
    _createDoubleValue(value: number): number;
    _createBooleanValue(value: number): number;
    _createStringValue(value: number): number;
    _createArrayValue(arraySize: number, arrayType: number): number;
    _createStreamValue(value: number): number;
    _createDateValue(value: number): number;
    _createBlobValue(bufferPtr: number, bufferLen: number): number;
    _createJsonValue(value: number): number;
    _createErrorValue(): number;

    _arrayValueSetElementValue(
        arrayValuePtr: number,
        elementIndex: number,
        value: number
    ): void;

    _valueFree(valuePtr: number): void;

    _getGlobalVariable(globalVariableIndex: number): number;
    _setGlobalVariable(globalVariableIndex: number, valuePtr: number): void;
    _updateGlobalVariable(globalVariableIndex: number, valuePtr: number): void;

    _getFlowIndex(flowStateIndex: number): number;

    _getComponentExecutionState(
        flowStateIndex: number,
        componentIndex: number
    ): number;
    _allocateDashboardComponentExecutionState(
        flowStateIndex: number,
        componentIndex: number
    ): number;
    _deallocateDashboardComponentExecutionState(
        flowStateIndex: number,
        componentIndex: number
    ): void;

    _getUint8Param(
        flowStateIndex: number,
        componentIndex: number,
        offset: number
    ): number;
    _getUint32Param(
        flowStateIndex: number,
        componentIndex: number,
        offset: number
    ): number;
    _getStringParam(
        flowStateIndex: number,
        componentIndex: number,
        offset: number
    ): number;
    _getExpressionListParam(
        flowStateIndex: number,
        componentIndex: number,
        offset: number
    ): number;
    _freeExpressionListParam(ptr: number): void;

    _getListParamSize(
        flowStateIndex: number,
        componentIndex: number,
        offset: number
    ): number;
    _evalListParamElementExpression(
        flowStateIndex: number,
        componentIndex: number,
        listOffset: number,
        elementIndex: number,
        expressionOffset: number,
        errorMessage: number
    ): number;

    _getInputValue(flowStateIndex: number, inputIndex: number): number;
    _clearInputValue(flowStateIndex: number, inputIndex: number): void;

    _evalProperty(
        flowStateIndex: number,
        componentIndex: number,
        propertyIndex: number,
        iteratorsPtr: number,
        disableThrowError: boolean
    ): number;
    _assignProperty(
        flowStateIndex: number,
        componentIndex: number,
        propertyIndex: number,
        iteratorsPtr: number,
        valuePtr: number
    ): number;
    _setPropertyField(
        flowStateIndex: number,
        componentIndex: number,
        propertyIndex: number,
        fieldIndex: number,
        valuePtr: number
    ): void;

    _propagateValue(
        flowStateIndex: number,
        componentIndex: number,
        outputIndex: number,
        valuePtr: number
    ): void;
    _propagateValueThroughSeqout(
        flowStateIndex: number,
        componentIndex: number
    ): void;

    _onEvent(flowStateIndex: number, flowEvent: number, valuePtr: number): void;

    _startAsyncExecution(
        flowStateIndex: number,
        componentIndex: number
    ): number;
    _endAsyncExecution(flowStateIndex: number, componentIndex: number): void;

    _executeCallAction(
        flowStateIndex: number,
        componentIndex: number,
        flowIndex: number
    ): void;

    _logInfo(
        flowStateIndex: number,
        componentIndex: number,
        infoMessage: number
    ): void;
    _throwError(
        flowStateIndex: number,
        componentIndex: number,
        errorMessage: number
    ): void;

    _onMqttEvent(
        handle: number,
        eventType: number,
        eventDataPtr1: number,
        eventDataPtr2: number
    ): void;

    _onScpiResult(
        errorMessage: number,
        result: number,
        resultLen: number,
        resultIsBlob: number
    ): void;
}
