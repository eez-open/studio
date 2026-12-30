import deepEqual from "fast-deep-equal";

import type { IWasmFlowRuntime, Value, ValueWithType } from "../types";
import { cloneJSON } from "./clone-json";
import { getJSObjectsRevision, getValue } from "./values";

////////////////////////////////////////////////////////////////////////////////

// max. number of nested lists and grids
export const MAX_ITERATORS = 4;

export interface IEvalProperty {
    flowStateIndex: number;
    componentIndex: number;
    propertyIndex: number;
    propertyValueIndex: number;
    indexes: number[];
}

export function getPropertyValueKey(
    flowStateIndex: number,
    componentIndex: number,
    propertyIndex: number,
    iterators: number[]
) {
    const key = [flowStateIndex, componentIndex, propertyIndex];
    for (let i = 0; i < MAX_ITERATORS; i++) {
        key.push(iterators[i] ?? 0);
    }
    return key.join("/");
}

export interface IPropertyValue {
    propertyValueIndex: number;
    valueWithType: ValueWithType;
}

////////////////////////////////////////////////////////////////////////////////

function isValueEqual(oldValue: any, newValue: any) {
    if (oldValue instanceof Uint8Array && newValue instanceof Uint8Array) {
        if (oldValue.length != newValue.length) {
            return false;
        }
        for (let i = 0; i < oldValue.length; i++) {
            if (newValue[i] != oldValue[i]) {
                return false;
            }
        }
        return true;
    }

    if (typeof oldValue !== typeof newValue) {
        return false;
    }

    if (typeof oldValue == "string" || typeof oldValue == "number") {
        return oldValue == newValue;
    }

    if (Array.isArray(oldValue) && Array.isArray(newValue)) {
        if (oldValue.length != newValue.length) {
            return false;
        }
    }

    return deepEqual(oldValue, newValue);
}

function canChangeInPlace(value: Value) {
    return (
        typeof value == "object" &&
        value !== null &&
        !(value instanceof Uint8Array) &&
        !(value instanceof Date)
    );
}

// Value of a property, to check if the next one is changed.
export class SavedValue {
    // A JS object changed in place is the same object, so it must be compared
    // with its copy. The copy is undefined if it can't be made (circular object).
    private copy: { value: Value } | undefined;

    constructor(readonly valueWithType: ValueWithType) {
        const { value } = valueWithType;
        if (canChangeInPlace(value)) {
            try {
                this.copy = { value: cloneJSON(value) };
            } catch (err) {}
        }
    }

    // jsObjectsChanged is true if any JS object is changed in place
    isEqual(newValue: ValueWithType, jsObjectsChanged: boolean) {
        const { value, valueType } = this.valueWithType;

        if (valueType != newValue.valueType) {
            return false;
        }

        if (jsObjectsChanged && canChangeInPlace(newValue.value)) {
            return (
                this.copy != undefined &&
                isValueEqual(this.copy.value, newValue.value)
            );
        }

        return isValueEqual(value, newValue.value);
    }
}

////////////////////////////////////////////////////////////////////////////////

// Evaluates the expressions of the component properties.
export class PropertyEvaluator {
    private iteratorsPtr = 0;

    private evalProperties: IEvalProperty[] | undefined;
    private savedValues = new Map<number, SavedValue>();
    private jsObjectsRevision = 0;

    constructor(private WasmFlowRuntime: IWasmFlowRuntime) {}

    evalProperty(
        flowStateIndex: number,
        componentIndex: number,
        propertyIndex: number,
        iterators: number[] | undefined
    ): ValueWithType {
        const { WasmFlowRuntime } = this;

        if (iterators) {
            if (!this.iteratorsPtr) {
                this.iteratorsPtr = WasmFlowRuntime._malloc(MAX_ITERATORS * 4);
            }
            const iteratorsOffset = this.iteratorsPtr >> 2;
            for (let i = 0; i < MAX_ITERATORS; i++) {
                WasmFlowRuntime.HEAP32[iteratorsOffset + i] =
                    i < iterators.length ? iterators[i] : 0;
            }
        }

        const valuePtr = WasmFlowRuntime._evalProperty(
            flowStateIndex,
            componentIndex,
            propertyIndex,
            iterators ? this.iteratorsPtr : 0,
            true
        );

        if (!valuePtr) {
            return { value: undefined, valueType: "undefined" };
        }

        const valueWithType = getValue(WasmFlowRuntime, valuePtr);

        WasmFlowRuntime._valueFree(valuePtr);

        return valueWithType;
    }

    // Returns only the values changed since the last call. It must be another
    // array if the properties are not the same any more.
    getChangedValues(evalProperties: IEvalProperty[] | undefined) {
        if (evalProperties != this.evalProperties) {
            this.evalProperties = evalProperties;
            this.savedValues.clear();
        }

        if (!evalProperties) {
            return undefined;
        }

        const jsObjectsRevision = getJSObjectsRevision(
            this.WasmFlowRuntime.wasmModuleId
        );
        const jsObjectsChanged = jsObjectsRevision != this.jsObjectsRevision;
        this.jsObjectsRevision = jsObjectsRevision;

        let changedValues: IPropertyValue[] | undefined;

        // (the array can have holes)
        evalProperties.forEach(evalProperty => {
            const { propertyValueIndex } = evalProperty;

            const valueWithType = this.evalProperty(
                evalProperty.flowStateIndex,
                evalProperty.componentIndex,
                evalProperty.propertyIndex,
                evalProperty.indexes
            );

            if (
                this.savedValues
                    .get(propertyValueIndex)
                    ?.isEqual(valueWithType, jsObjectsChanged)
            ) {
                return;
            }

            this.savedValues.set(
                propertyValueIndex,
                new SavedValue(valueWithType)
            );

            if (!changedValues) {
                changedValues = [];
            }
            changedValues.push({ propertyValueIndex, valueWithType });
        });

        return changedValues;
    }

    dispose() {
        if (this.iteratorsPtr) {
            this.WasmFlowRuntime._free(this.iteratorsPtr);
            this.iteratorsPtr = 0;
        }
    }
}
