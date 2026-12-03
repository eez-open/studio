// BB3 module actions: the native actions of a BB3+ module project (a project
// with BB3 module metadata and flow support). A GUI page of the module calls
// one as any action; BB3+ sends it to the module (BB3_RECORD_TAG_ACTION in
// bb3-protocol.h), and the module runs it in its on_action callback
// (bb3-module.h) with the generated MODULE_ACTION_... id.

import type { Action } from "project-editor/features/action/action";
import type { Project } from "project-editor/project/project";
import { ProjectEditor } from "project-editor/project-editor-interface";

// The native action index of module action 0 in the module assets
// (MODULE_ACTION_INDEX_FIRST in bb3/module/module-metadata.h of BB3+). The
// module project also calls the native actions of BB3+ (from its master
// project) by their ids, which stay below it.
export const BB3_MODULE_ACTION_INDEX_FIRST = 0x4000;

const C_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function hasBB3ModuleActions(project: Project) {
    return (
        !!project.bb3ModuleMetadata &&
        project.projectTypeTraits.hasFlowSupport
    );
}

// The module actions of the project, index is the action id (its value on the
// wire and in the generated ModuleActionIndex): the native actions of the
// project in the order of its action list.
export function getBB3ModuleActions(project: Project): Action[] {
    if (!hasBB3ModuleActions(project)) {
        return [];
    }
    return project.actions.filter(
        action => action.implementationType == "native"
    );
}

export function isBB3ModuleAction(action: Action) {
    return (
        action.implementationType == "native" &&
        hasBB3ModuleActions(ProjectEditor.getProject(action))
    );
}

// The name of the action id in the generated C: MODULE_ACTION_ + the action
// name in upper case
export function getBB3ModuleActionCName(action: Action) {
    return "MODULE_ACTION_" + action.name.toUpperCase();
}

// The generated C needs a C identifier
export function isBB3ModuleActionNameValid(action: Action) {
    return C_IDENTIFIER.test(action.name);
}
