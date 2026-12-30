import type {
    CompiledDashboard,
    CompiledGlobalVariable
} from "../compiled-dashboard";
import type { DashboardHost } from "../host";
import { getObjectTypeDefinition } from "../registry";
import type { AssetsMap, IWasmFlowRuntime } from "../types";
import { ArrayValue, createJsArrayValue, getValue } from "./values";

////////////////////////////////////////////////////////////////////////////////

// The same key and format as in the runtime settings of a project in Studio
// (<project>.eez-project-runtime-settings).
const PERSISTENT_VARIABLES_KEY = "__persistentVariables";

// Persistent variables and the variables with an object, in the standalone
// application. (Studio does this in WasmRuntime.)
export class GlobalVariables {
    // objects created by load
    private objects = new Map<CompiledGlobalVariable, any>();

    constructor(
        private dashboard: CompiledDashboard,
        private assetsMap: AssetsMap,
        private host: DashboardHost
    ) {}

    // Returns the initial values for the engine. A variable that is not in the
    // result has the default value from the project.
    async load() {
        const result: {
            globalVariableIndex: number;
            value: null | undefined | number | boolean | string | ArrayValue;
        }[] = [];

        const savedValues = this.host.readSetting(PERSISTENT_VARIABLES_KEY) ?? {};

        for (const variable of this.dashboard.globalVariables) {
            const { name, type, persistent, globalVariableIndex } = variable;

            const savedValue = persistent ? savedValues[name] : undefined;

            const objectType = getObjectTypeDefinition(type);
            if (objectType) {
                let constructorParams = savedValue;
                if (
                    constructorParams == undefined &&
                    persistent &&
                    objectType.editConstructorParams
                ) {
                    constructorParams = await objectType.editConstructorParams(
                        { fullName: name, description: variable.description },
                        undefined,
                        this.host.services
                    );
                }

                let value: ArrayValue | null = null;
                if (constructorParams != undefined) {
                    const object = objectType.createValue(
                        constructorParams,
                        true
                    );
                    this.objects.set(variable, object);
                    value = this.createArrayValue(type, object);
                }
                result.push({ globalVariableIndex, value });
            } else if (savedValue != undefined) {
                try {
                    result.push({
                        globalVariableIndex,
                        value:
                            type == "date"
                                ? (new Date(savedValue) as any)
                                : this.isBasicType(type)
                                ? savedValue
                                : this.createArrayValue(type, savedValue)
                    });
                } catch (err) {
                    // saved by a version of the application in which the
                    // variable has another type
                    console.warn(`Saved value of "${name}" is not used`, err);
                }
            }
        }

        return result;
    }

    // must be called before the engine is released
    save(wasm: IWasmFlowRuntime) {
        const values = {
            ...(this.host.readSetting(PERSISTENT_VARIABLES_KEY) ?? {})
        };

        for (const variable of this.dashboard.globalVariables) {
            if (!variable.persistent) {
                continue;
            }

            const { name, type, globalVariableIndex } = variable;

            const value = getObjectTypeDefinition(type)
                ? this.objects.get(variable)?.constructorParams
                : getValue(wasm, wasm._getGlobalVariable(globalVariableIndex))
                      .value;
            if (value != undefined) {
                values[name] = value;
            }
        }

        this.host.writeSetting(PERSISTENT_VARIABLES_KEY, values);
    }

    // must be called before the engine is released
    destroyObjects(wasm: IWasmFlowRuntime) {
        for (const { type, globalVariableIndex } of this.dashboard
            .globalVariables) {
            const objectType = getObjectTypeDefinition(type);
            if (!objectType) {
                continue;
            }

            // the flow can replace the object created by load
            const { value } = getValue(
                wasm,
                wasm._getGlobalVariable(globalVariableIndex)
            );
            const object = objectType.getValue(value);
            if (object) {
                objectType.destroyValue(object);
            }
        }
    }

    private isBasicType(type: string) {
        const typeIndex = this.assetsMap.typeIndexes[type];
        return (
            typeIndex == undefined ||
            this.assetsMap.types[+typeIndex].kind == "basic"
        );
    }

    private createArrayValue(type: string, value: any) {
        return createJsArrayValue(
            +this.assetsMap.typeIndexes[type],
            value,
            this.assetsMap,
            getObjectTypeDefinition
        );
    }
}
