import {
    getActionDefinition,
    getObjectTypeDefinition,
    getWidgetDefinition
} from "dashboard-runtime/registry";
import "dashboard-runtime/actions";
import "dashboard-runtime/object-types";
import "dashboard-runtime/widgets";

import {
    eezClassToClassNameMap,
    EezClass,
    getClass,
    IEezObject,
    IMessage,
    MessageType
} from "project-editor/core/object";
import { Message, ProjectStore } from "project-editor/store";
import {
    StructureField,
    Variable
} from "project-editor/features/variable/variable";
import { getComponentName } from "project-editor/flow/components/components-registry";
import { ProjectEditor } from "project-editor/project-editor-interface";

////////////////////////////////////////////////////////////////////////////////

// What is not in packages/dashboard-runtime is not available in a standalone
// application.

export function isCheckedForStandaloneApp(projectStore: ProjectStore) {
    return (
        projectStore.projectTypeTraits.isDashboard &&
        !!projectStore.project.settings.build.standaloneApp
    );
}

// The project can have an older name, for example "CheckboxWidget" for
// "CheckboxDashboardWidget".
export function getComponentClassName(componentClass: EezClass) {
    return eezClassToClassNameMap.get(componentClass);
}

// The actions executed by a JavaScript function, the others are executed by the
// engine.
export function isJavaScriptAction(componentClass: EezClass) {
    return (
        componentClass.classInfo.flowComponentId == undefined ||
        // the engine sends the commands to Studio
        getComponentClassName(componentClass) == "SCPIActionComponent"
    );
}

export function isAvailableInStandaloneApp(componentClass: EezClass) {
    const type = getComponentClassName(componentClass) ?? "";
    if (componentClass.prototype instanceof ProjectEditor.WidgetClass) {
        return !!getWidgetDefinition(type);
    }
    return !isJavaScriptAction(componentClass) || !!getActionDefinition(type);
}

export function checkStandaloneApp(object: IEezObject, messages: IMessage[]) {
    const error = (text: string) =>
        messages.push(new Message(MessageType.ERROR, text, object));

    if (object instanceof ProjectEditor.ComponentClass) {
        const componentClass = getClass(object);
        const type = getComponentClassName(componentClass) ?? object.type;

        if (!isAvailableInStandaloneApp(componentClass)) {
            error(
                `${getComponentName(
                    type
                )} is not available in standalone applications`
            );
        }

        if (
            object instanceof ProjectEditor.ContainerDashboardWidgetClass &&
            object.layout == "docking-manager"
        ) {
            error(
                "Docking Manager layout is not available in standalone applications"
            );
        }

        if (type == "PythonRun") {
            messages.push(
                new Message(
                    MessageType.WARNING,
                    "Python must be installed on each computer where the standalone application is used",
                    object
                )
            );
        }
    } else if (object instanceof Variable || object instanceof StructureField) {
        const objectType = /object:\w+/.exec(object.type)?.[0];
        if (objectType && !getObjectTypeDefinition(objectType)) {
            error(
                `Type '${objectType}' is not available in standalone applications`
            );
        }
    }
}
