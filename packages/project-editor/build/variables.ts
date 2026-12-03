import type { BuildResult } from "project-editor/store/features";

import { TAB, NamingConvention, getName } from "project-editor/build/helper";

import type { Variable } from "project-editor/features/variable/variable";
import { isBB3ModuleField } from "project-editor/features/variable/bb3-module-field-unit";
import {
    getBB3ModuleFieldsOfVariable,
    isBB3ModuleFieldGroup
} from "project-editor/features/variable/bb3-module-field-groups";
import type { Assets, DataBuffer } from "project-editor/build/assets";

////////////////////////////////////////////////////////////////////////////////

function buildDataEnum(projectVariables: Variable[]) {
    let variables = projectVariables.map(
        (variable, i) =>
            `${TAB}${getName(
                "DATA_ID_",
                variable,
                NamingConvention.UnderscoreUpperCase
            )} = ${i + 1}`
    );

    variables.unshift(`${TAB}DATA_ID_NONE = 0`);

    return `enum DataEnum {\n${variables.join(",\n")}\n};`;
}

function buildDataFuncsDecl(projectVariables: Variable[]) {
    let variables = projectVariables.map(variable => {
        return `void ${getName(
            "data_",
            variable,
            NamingConvention.UnderscoreLowerCase
        )}(DataOperationEnum operation, const WidgetCursor &cursor, Value &value);`;
    });

    return [
        "void data_none(DataOperationEnum operation, const WidgetCursor &cursor, Value &value);"
    ]
        .concat(variables)
        .join("\n");
}

function buildDataArrayDecl() {
    return "typedef void (*DataOperationsFunction)(DataOperationEnum operation, const WidgetCursor &widgetCursor, Value &value);\n\nextern DataOperationsFunction g_dataOperationsFunctions[];";
}

function buildDataArrayDef(projectVariables: Variable[]) {
    let variables = projectVariables.map(
        variable =>
            `${TAB}${getName(
                "data_",
                variable,
                NamingConvention.UnderscoreLowerCase
            )}`
    );

    return `DataOperationsFunction g_dataOperationsFunctions[] = {\n${TAB}data_none,\n${variables.join(
        ",\n"
    )}\n};`;
}

function buildBB3ModuleFieldTags(assets: Assets) {
    let fieldTags = [];

    // the tag is the index in the BB3 module fields of the BB3 module metadata (only
    // the global variables with the "Module field" switch on), see
    // BB3ModuleMetadata.bb3ModuleFields; the fields of a group have no name
    // here, they only take their indexes
    const project = assets.projectStore.project;
    const variables = project.variables.globalVariables;
    let fieldIndex = 0;
    for (let i = 0; i < variables.length; i++) {
        if (!isBB3ModuleField(variables[i])) {
            continue;
        }
        if (isBB3ModuleFieldGroup(variables[i])) {
            fieldIndex += getBB3ModuleFieldsOfVariable(project, variables[i]).length;
            continue;
        }
        fieldTags.push(
            `${TAB}${getName(
                "BB3_RECORD_TAG_MODULE_FIELD_",
                variables[i],
                NamingConvention.UnderscoreUpperCase
            )} = BB3_RECORD_TAG_MODULE_FIELD_START + ${fieldIndex++}`
        );
    }

    if (fieldTags.length == 0) {
        return "";
    }

    return `enum DataEnum {\n${fieldTags.join(",\n")}\n};`;
}

export function buildVariables(
    assets: Assets,
    sectionNames: string[] | undefined
): Promise<BuildResult> {
    return new Promise((resolve, reject) => {
        const result: any = {};

        let projectVariables = assets.globalVariables;

        if (assets.projectStore.projectTypeTraits.hasFlowSupport) {
            // only native
            projectVariables = projectVariables.filter(
                variable =>
                    (assets.option == "buildFiles" ||
                        assets.getAssetId(variable) != undefined) &&
                    variable.native
            );
        }

        if (!sectionNames || sectionNames.indexOf("DATA_ENUM") !== -1) {
            result.DATA_ENUM = buildDataEnum(projectVariables);
        }

        if (!sectionNames || sectionNames.indexOf("DATA_FUNCS_DECL") !== -1) {
            result.DATA_FUNCS_DECL = buildDataFuncsDecl(projectVariables);
        }

        if (!sectionNames || sectionNames.indexOf("DATA_ARRAY_DECL") !== -1) {
            result.DATA_ARRAY_DECL = buildDataArrayDecl();
        }

        if (!sectionNames || sectionNames.indexOf("DATA_ARRAY_DEF") !== -1) {
            result.DATA_ARRAY_DEF = buildDataArrayDef(projectVariables);
        }

        if (assets.projectStore.project.bb3ModuleMetadata) {
            if (!sectionNames || sectionNames.indexOf("BB3_MODULE_FIELD_TAGS") !== -1) {
                result.BB3_MODULE_FIELD_TAGS = buildBB3ModuleFieldTags(assets);
            }
        }

        resolve(result);
    });
}

export function buildVariableNames(assets: Assets, dataBuffer: DataBuffer) {
    dataBuffer.writeArray(
        assets.masterProject ? assets.globalVariables : [],
        variable => {
            dataBuffer.writeString(variable.fullName);
        }
    );
}

export function buildFlowGlobalVariablesEnum(assets: Assets) {
    let variables = assets.globalVariables
        .filter(globalVariable => !globalVariable.native)
        .map(
            (variable, i) =>
                `${TAB}${getName(
                    "FLOW_GLOBAL_VARIABLE_",
                    variable,
                    NamingConvention.UnderscoreUpperCase
                )} = ${i}`
        );

    if (variables.length == 0) {
        variables.push(`${TAB}FLOW_GLOBAL_VARIABLE_NONE`);
    }

    return `enum FlowGlobalVariables {\n${variables.join(",\n")}\n};`;
}
