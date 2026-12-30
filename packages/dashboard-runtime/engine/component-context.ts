import type { ValueType, IWasmFlowRuntime, IType } from "../types";
import { createWasmValue, getValue } from "./values";
import { registerDashboardState, getDashboardState } from "./execution-states";
import { MAX_ITERATORS } from "./evaluator";
import { getWasmFlowRuntime } from "./modules";

const isArray = Array.isArray;

// passed to the execute function of a component
export class DashboardComponentContext {
    constructor(
        public WasmFlowRuntime: IWasmFlowRuntime,
        public flowStateIndex: number,
        public componentIndex: number
    ) {}

    // An asynchronous action (process, socket, ...) can call its context also
    // after the dashboard is stopped. The engine must not be called then.
    private get isTerminated() {
        return (
            getWasmFlowRuntime(this.WasmFlowRuntime.wasmModuleId) !=
            this.WasmFlowRuntime
        );
    }

    getFlowIndex(): number {
        return this.WasmFlowRuntime._getFlowIndex(this.flowStateIndex);
    }

    getComponentIndex(): number {
        return this.componentIndex;
    }

    getComponentExecutionState<T>() {
        if (this.isTerminated) {
            return undefined;
        }

        const wasmState = this.WasmFlowRuntime._getComponentExecutionState(
            this.flowStateIndex,
            this.componentIndex
        );
        return getDashboardState(
            this.WasmFlowRuntime.wasmModuleId,
            wasmState
        ) as T | undefined;
    }

    setComponentExecutionState<T>(state: T | undefined) {
        if (this.isTerminated) {
            return;
        }

        if (state) {
            const wasmState =
                this.WasmFlowRuntime._allocateDashboardComponentExecutionState(
                    this.flowStateIndex,
                    this.componentIndex
                );

            if (wasmState) {
                registerDashboardState(
                    this.WasmFlowRuntime.wasmModuleId,
                    wasmState,
                    state
                );
            }
        } else {
            this.WasmFlowRuntime._deallocateDashboardComponentExecutionState(
                this.flowStateIndex,
                this.componentIndex
            );
        }
    }

    getUint8Param(offset: number) {
        return this.WasmFlowRuntime._getUint8Param(
            this.flowStateIndex,
            this.componentIndex,
            offset
        );
    }

    getUint32Param(offset: number) {
        return this.WasmFlowRuntime._getUint32Param(
            this.flowStateIndex,
            this.componentIndex,
            offset
        );
    }

    getStringParam(offset: number) {
        const ptr = this.WasmFlowRuntime._getStringParam(
            this.flowStateIndex,
            this.componentIndex,
            offset
        );
        return this.WasmFlowRuntime.UTF8ToString(ptr);
    }

    getExpressionListParam(offset: number) {
        const ptr = this.WasmFlowRuntime._getExpressionListParam(
            this.flowStateIndex,
            this.componentIndex,
            offset
        );

        const values: any[] = [];

        if (ptr) {
            const count = this.WasmFlowRuntime.HEAPU32[(ptr >> 2) + 0];
            for (let i = 0; i < count; i++) {
                let offset = ptr + 8 + 16 * i;
                values.push(getValue(this.WasmFlowRuntime, offset).value);
            }

            this.WasmFlowRuntime._freeExpressionListParam(ptr);
        }

        return values;
    }

    getListParamSize(offset: number) {
        return this.WasmFlowRuntime._getListParamSize(
            this.flowStateIndex,
            this.componentIndex,
            offset
        );
    }

    evalListParamElementExpression<T = any>(
        listOffset: number,
        elementIndex: number,
        expressionOffset: number,
        errorMesssage: string,
        expectedTypes?: ValueType | ValueType[]
    ) {
        const errorMessagePtr =
            this.WasmFlowRuntime.stringToNewUTF8(errorMesssage);

        const valuePtr = this.WasmFlowRuntime._evalListParamElementExpression(
            this.flowStateIndex,
            this.componentIndex,
            listOffset,
            elementIndex,
            expressionOffset,
            errorMessagePtr
        );

        this.WasmFlowRuntime._free(errorMessagePtr);

        if (!valuePtr) {
            return undefined;
        }

        const result = getValue(this.WasmFlowRuntime, valuePtr);

        this.WasmFlowRuntime._valueFree(valuePtr);

        if (
            expectedTypes &&
            (isArray(expectedTypes)
                ? expectedTypes.indexOf(result.valueType) == -1
                : expectedTypes != result.valueType)
        ) {
            return undefined;
        }

        return result.value as any as T;
    }

    getInputValue<T = any>(inputName: string, expectedTypes?: ValueType[]) {
        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        const inputIndex = component.inputIndexes[inputName];
        if (inputIndex == undefined) {
            this.throwError(`Input "${inputName}" not found`);
            return undefined;
        }

        const valuePtr = this.WasmFlowRuntime._getInputValue(
            this.flowStateIndex,
            inputIndex
        );
        if (!valuePtr) {
            return undefined;
        }
        const result = getValue(this.WasmFlowRuntime, valuePtr);
        if (expectedTypes && expectedTypes.indexOf(result.valueType) == -1) {
            return undefined;
        }
        return result.value as any as T;
    }

    clearInputValue(inputName: string) {
        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        const inputIndex = component.inputIndexes[inputName];
        if (inputIndex == undefined) {
            this.throwError(`Input "${inputName}" not found`);
            return;
        }

        this.WasmFlowRuntime._clearInputValue(this.flowStateIndex, inputIndex);
    }

    evalProperty<T = any>(
        propertyName: string,
        expectedTypes?: ValueType | ValueType[]
    ) {
        if (this.isTerminated) {
            return undefined;
        }

        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        const propertyIndex = component.propertyIndexes[propertyName];
        if (propertyIndex == undefined) {
            this.throwError(`Property "${propertyName}" not found`);
        }

        const valuePtr = this.WasmFlowRuntime._evalProperty(
            this.flowStateIndex,
            this.componentIndex,
            propertyIndex,
            0,
            false
        );

        if (!valuePtr) {
            return undefined;
        }

        const result = getValue(this.WasmFlowRuntime, valuePtr);

        this.WasmFlowRuntime._valueFree(valuePtr);

        if (
            expectedTypes &&
            (isArray(expectedTypes)
                ? expectedTypes.indexOf(result.valueType) == -1
                : expectedTypes != result.valueType)
        ) {
            return undefined;
        }

        return result.value as any as T;
    }

    setPropertyField(propertyName: string, fieldName: string, value: any) {
        if (this.isTerminated) {
            return;
        }

        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        const propertyIndex = component.propertyIndexes[propertyName];
        if (propertyIndex == undefined) {
            this.throwError(`Property "${propertyName}" not found`);
        }
        const valueTypeIndex =
            component.properties[propertyIndex].valueTypeIndex;
        const type = this.WasmFlowRuntime.assetsMap.types[valueTypeIndex];
        if (type.kind != "object") {
            throw `property "${propertyName}" is not object`;
        }

        const fieldIndex = type.fieldIndexes[fieldName];
        if (fieldIndex == undefined) {
            throw `property "${propertyName}" has no field "${fieldName}"`;
        }

        const valuePtr = createWasmValue(
            this.WasmFlowRuntime,
            value,
            valueTypeIndex
        );

        this.WasmFlowRuntime._setPropertyField(
            this.flowStateIndex,
            this.componentIndex,
            propertyIndex,
            fieldIndex,
            valuePtr
        );

        this.WasmFlowRuntime._valueFree(valuePtr);
    }

    assignProperty(
        propertyName: string,
        value: any,
        iterators: number[] | undefined
    ) {
        if (this.isTerminated) {
            return;
        }

        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        const propertyIndex = component.propertyIndexes[propertyName];
        if (propertyIndex == undefined) {
            this.throwError(`Property "${propertyName}" not found`);
        }

        const valueTypeIndex =
            component.properties[propertyIndex].valueTypeIndex;

        const valuePtr = createWasmValue(
            this.WasmFlowRuntime,
            value,
            valueTypeIndex
        );

        let iteratorsPtr = 0;
        if (iterators) {
            // zero padded to MAX_ITERATORS, same as in PropertyEvaluator
            const numIterators = Math.max(iterators.length, MAX_ITERATORS);
            iteratorsPtr = this.WasmFlowRuntime._malloc(numIterators * 4);
            const iteratorsOffset = iteratorsPtr >> 2;
            for (let i = 0; i < numIterators; i++) {
                this.WasmFlowRuntime.HEAP32[iteratorsOffset + i] =
                    i < iterators.length ? iterators[i] : 0;
            }
        }

        this.WasmFlowRuntime._assignProperty(
            this.flowStateIndex,
            this.componentIndex,
            propertyIndex,
            iteratorsPtr,
            valuePtr
        );

        this.WasmFlowRuntime._valueFree(valuePtr);

        if (iteratorsPtr) {
            this.WasmFlowRuntime._free(iteratorsPtr);
        }
    }

    getOutputType(outputName: string): IType | undefined {
        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        const outputIndex = component.outputIndexes[outputName];
        if (outputIndex == undefined) {
            return undefined;
        }
        const output = component.outputs[outputIndex];

        const valueTypeIndex = output.valueTypeIndex;
        if (valueTypeIndex == -1) {
            return undefined;
        }

        return this.WasmFlowRuntime.assetsMap.types[valueTypeIndex];
    }

    propagateValue(outputName: string, value: any) {
        if (this.isTerminated) {
            return;
        }

        const flowIndex = this.getFlowIndex();
        const flow = this.WasmFlowRuntime.assetsMap.flows[flowIndex];
        if (!flow) {
            console.error(
                "Flow not found",
                flowIndex,
                this.getComponentIndex(),
                outputName,
                value,
                this
            );
            this.throwError("Flow not found");
            return;
        }
        const componentIndex = this.getComponentIndex();
        const component = flow.components[componentIndex];
        if (!component) {
            console.error(
                "Component not found",
                flowIndex,
                componentIndex,
                outputName,
                value,
                this
            );
            this.throwError("Component not found");
            return;
        }
        const outputIndex = component.outputIndexes[outputName];
        if (outputIndex == undefined) {
            this.throwError(`Output "${outputName}" not found`);
            return;
        }
        const output = component.outputs[outputIndex];

        const valueTypeIndex = output.valueTypeIndex;
        if (valueTypeIndex == -1) {
            this.throwError("Invalid value");
            return;
        }

        let valuePtr = createWasmValue(
            this.WasmFlowRuntime,
            value,
            valueTypeIndex
        );

        if (!valuePtr) {
            this.throwError("Out of memory");
            return;
        }

        this.WasmFlowRuntime._propagateValue(
            this.flowStateIndex,
            this.componentIndex,
            outputIndex,
            valuePtr
        );
        this.WasmFlowRuntime._valueFree(valuePtr);
    }

    propagateValueThroughSeqout(): void {
        if (this.isTerminated) {
            return;
        }

        this.WasmFlowRuntime._propagateValueThroughSeqout(
            this.flowStateIndex,
            this.componentIndex
        );
    }

    startAsyncExecution() {
        this.WasmFlowRuntime._startAsyncExecution(
            this.flowStateIndex,
            this.componentIndex
        );

        return new DashboardComponentContext(
            this.WasmFlowRuntime,
            this.flowStateIndex,
            this.componentIndex
        );
    }

    endAsyncExecution() {
        if (this.isTerminated) {
            return;
        }

        this.WasmFlowRuntime._endAsyncExecution(
            this.flowStateIndex,
            this.componentIndex
        );

        this.WasmFlowRuntime.onAsyncExecutionEnd?.();
    }

    executeCallAction(flowIndex: number) {
        this.WasmFlowRuntime._executeCallAction(
            this.flowStateIndex,
            this.componentIndex,
            flowIndex
        );
    }

    logInfo(infoMessage: string) {
        if (this.isTerminated) {
            return;
        }

        const infoMessagePtr = this.WasmFlowRuntime.stringToNewUTF8(infoMessage);
        this.WasmFlowRuntime._logInfo(
            this.flowStateIndex,
            this.componentIndex,
            infoMessagePtr
        );
        this.WasmFlowRuntime._free(infoMessagePtr);
    }

    throwError(errorMessage: string) {
        if (this.isTerminated) {
            return;
        }

        const errorMessagePtr = this.WasmFlowRuntime.stringToNewUTF8(errorMessage);
        this.WasmFlowRuntime._throwError(
            this.flowStateIndex,
            this.componentIndex,
            errorMessagePtr
        );
        this.WasmFlowRuntime._free(errorMessagePtr);
    }
}
