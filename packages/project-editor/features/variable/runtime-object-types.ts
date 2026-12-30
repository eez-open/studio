import { observable, runInAction } from "mobx";

import {
    getObjectTypeDefinition,
    onObjectCreated
} from "dashboard-runtime/registry";
import "dashboard-runtime/object-types";

import { objectVariableTypes } from "project-editor/features/variable/value-type";
import { dashboardServices } from "project-editor/flow/runtime/dashboard-services";

////////////////////////////////////////////////////////////////////////////////

// Registers in Studio the object type implemented in packages/dashboard-runtime.
export function registerRuntimeObjectType(name: string) {
    const { editConstructorParams, ...definition } = getObjectTypeDefinition(
        `object:${name}`
    )!;

    objectVariableTypes.set(name, {
        ...definition,
        editConstructorParams:
            editConstructorParams &&
            ((variable, constructorParams) =>
                editConstructorParams(
                    variable,
                    constructorParams,
                    dashboardServices
                ))
    });
}

// Studio shows the status of the object
onObjectCreated(object => {
    for (const name of ["isConnected", "error"]) {
        const value = observable.box(object[name]);
        Object.defineProperty(object, name, {
            get: () => value.get(),
            set: newValue => runInAction(() => value.set(newValue)),
            enumerable: true
        });
    }
});
