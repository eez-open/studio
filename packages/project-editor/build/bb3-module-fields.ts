// Generates the BB3 module fields of a BB3 module: the global variables of the
// project with the "Module field" switch on, exchanged with BB3+ as module
// fields (the record tag BB3_RECORD_TAG_MODULE_FIELD_START + index). A variable
// whose type is a BB3 field structure or an array (a group) is many fields, one
// per scalar in it, with consecutive indices
// (features/variable/bb3-module-field-groups.ts). The
// module firmware passes these definitions to the generic runtime bb3-module.c
// (eez-bb3plus-cm5-firmware/modules/interface) in bb3_config_t with
// MODULE_PROJECT_CONFIG, see BB3_FIELDS_CONFIG and BB3_FIRMWARE_INFO_INIT in
// bb3-module.h.
//   BB3_MODULE_FIELDS_DECL - identity of the module and the declaration of
//                     module_firmware_info (the description of the
//                     firmware), index enum, the structures and the index
//                     macros of the groups, the enums of the project,
//                     module_fields_t (one member per
//                     variable), the declarations of module_fields and
//                     module_field_defs, the ids of the module actions
//                     (features/action/bb3-module-action.ts), and
//                     MODULE_PROJECT_CONFIG (the members of bb3_config_t for
//                     all the generated files)
//   BB3_MODULE_FIELDS_DEF  - module_firmware_info, module_fields with the
//                     default values of the fields and module_field_defs
//                     (type, direction, flags, offset, update period, min, max
//                     of each field)

import type { Project } from "project-editor/project/project";
import type {
    Structure,
    StructureField,
    Variable
} from "project-editor/features/variable/variable";
import { TAB } from "project-editor/build/helper";
import {
    BB3_MODULE_FIELD_TYPES,
    getArrayElementTypeFromType,
    isArrayType
} from "project-editor/features/variable/value-type";
import { evalConstantExpression } from "project-editor/flow/expression";
import { BB3_MODULE_METADATA_VERSION } from "project-editor/features/bb3-module-metadata";
import {
    isBB3ModuleFieldSampled,
    isBB3ModuleFieldTrace
} from "project-editor/features/variable/bb3-module-field-unit";
import {
    type BB3ModuleField,
    getBB3ModuleCEnums,
    getBB3ModuleEnumMemberName,
    getBB3ModuleEnumTypeName,
    getBB3ModuleFieldArrayCount,
    getBB3ModuleFieldCountOfStructure,
    getBB3ModuleFieldGroupName,
    getBB3ModuleFieldIndexName,
    getBB3ModuleFieldMemberName,
    getBB3ModuleFieldStructure,
    getBB3ModuleFieldStructureTypeName,
    getBB3ModuleFieldStructures,
    getBB3ModuleFieldsOfVariable,
    isBB3ModuleFieldGroup
} from "project-editor/features/variable/bb3-module-field-groups";
import {
    getBB3ModuleActionCName,
    getBB3ModuleActions
} from "project-editor/features/action/bb3-module-action";

function getDirectionName(field: BB3ModuleField) {
    return field.bb3ModuleFieldDirection == "input"
        ? "INPUT"
        : field.bb3ModuleFieldDirection == "output"
        ? "OUTPUT"
        : "INPUT_OUTPUT";
}

// C literal of the value in the type of the field
function getCLiteral(type: string, value: any) {
    if (type == "boolean") {
        return value ? "true" : "false";
    }

    let number = typeof value == "boolean" ? (value ? 1 : 0) : Number(value);
    if (!Number.isFinite(number)) {
        number = 0;
    }

    if (type == "float") {
        return Number.isInteger(number) ? `${number}.0f` : `${number}f`;
    }

    if (type == "double") {
        return Number.isInteger(number) ? `${number}.0` : `${number}`;
    }

    const integer = Math.trunc(number);
    if (type == "int64") {
        return `INT64_C(${integer})`;
    }
    if (type == "uint64") {
        return `UINT64_C(${integer})`;
    }
    if (type == "uint32") {
        return `${integer}U`;
    }
    if (integer == -2147483648) {
        return "INT32_MIN";
    }
    return `${integer}`;
}

function getDefaultValue(project: Project, field: BB3ModuleField) {
    try {
        const { value } = evalConstantExpression(project, field.defaultValue);
        return value;
    } catch (err) {
        return 0;
    }
}

function getFieldComment(field: BB3ModuleField) {
    const parts: string[] = [];
    parts.push(field.bb3ModuleFieldDirection ?? "input-output");
    if (field.persistent) {
        parts.push("persistent");
    }
    let type = field.type;
    if (field.bb3ModuleFieldUnit) {
        type += ` [${field.bb3ModuleFieldUnit}]`;
    }
    parts.push(type);
    if (field.bb3ModuleFieldMin != undefined || field.bb3ModuleFieldMax != undefined) {
        parts.push(
            `${field.bb3ModuleFieldMin != undefined ? field.bb3ModuleFieldMin : ""} .. ${
                field.bb3ModuleFieldMax != undefined ? field.bb3ModuleFieldMax : ""
            }`
        );
    }
    if (field.bb3ModuleFieldUpdatePeriod) {
        parts.push(`every ${field.bb3ModuleFieldUpdatePeriod} ms`);
    }
    if (isBB3ModuleFieldSampled(field)) {
        parts.push(`sampled up to ${field.bb3ModuleFieldMaxSampleRate} S/s`);
    }
    if (isBB3ModuleFieldTrace(field)) {
        parts.push(`trace of ${field.bb3ModuleFieldTracePoints} points`);
    }
    return parts.join(", ");
}

function getHex16(value: number | undefined) {
    return "0x" + (value ?? 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

// C string literal, at most maxLength characters
function getCString(text: string | undefined, maxLength: number) {
    return JSON.stringify((text ?? "").replace(/[^\x20-\x7e]/g, "?").substring(0, maxLength));
}

// the length of the names in bb3_firmware_info_t (bb3-protocol.h), without the
// ending zero
const FIRMWARE_INFO_NAME_MAX_LENGTH = 23;

function buildIdentity(project: Project) {
    const metadata = project.bb3ModuleMetadata;
    return `// The identity of the module, for the description in the firmware image
// (bb3_firmware_info_t).
#define MODULE_INFO_TYPE ${getHex16(metadata.moduleTypeNum)}
#define MODULE_INFO_REVISION ${getHex16(metadata.moduleRevisionNum)}
#define MODULE_INFO_FIRMWARE_VERSION ${getHex16(metadata.firmwareVersionNum)}
#define MODULE_INFO_METADATA_VERSION ${BB3_MODULE_METADATA_VERSION}
#define MODULE_INFO_NAME ${getCString(metadata.moduleName, FIRMWARE_INFO_NAME_MAX_LENGTH)}
#define MODULE_INFO_BRAND ${getCString(metadata.moduleBrand, FIRMWARE_INFO_NAME_MAX_LENGTH)}

// The description of the firmware, from the identity (BB3_FIRMWARE_INFO_INIT).
extern const bb3_firmware_info_t module_firmware_info;`;
}

////////////////////////////////////////////////////////////////////////////////

// the C type of a value of the type: a scalar or a BB3 field structure (an
// array: of its element)
function getCType(project: Project, type: string) {
    const elementType = isArrayType(type) ? getArrayElementTypeFromType(type)! : type;
    const structure = getBB3ModuleFieldStructure(project, elementType);
    if (structure) {
        return getBB3ModuleFieldStructureTypeName(structure);
    }
    return BB3_MODULE_FIELD_TYPES[elementType]?.cType ?? "int32_t";
}

// A BB3 field structure: the number of elements of its array members, the
// typedef, the position of each member in one element (the first field of a
// member that is an array or a structure, with a macro for the fields in it)
// and the number of fields in one element.
function buildStructure(project: Project, structure: Structure) {
    const lines: string[] = [];

    const countName = (member: StructureField) =>
        getBB3ModuleFieldMemberName(structure, member) + "_COUNT";

    lines.push(`// structure ${structure.name}`);

    for (const member of structure.fields) {
        if (isArrayType(member.type)) {
            lines.push(
                `#define ${countName(member)} ${getBB3ModuleFieldArrayCount(member.size)}`
            );
        }
    }

    lines.push("typedef struct {");
    for (const member of structure.fields) {
        const cType = getCType(project, member.type);
        lines.push(
            isArrayType(member.type)
                ? `${TAB}${cType} ${member.name}[${countName(member)}];`
                : `${TAB}${cType} ${member.name};`
        );
    }
    lines.push(`} ${getBB3ModuleFieldStructureTypeName(structure)};`);

    let position = 0;
    for (const member of structure.fields) {
        const name = getBB3ModuleFieldMemberName(structure, member);
        const elementType = isArrayType(member.type)
            ? getArrayElementTypeFromType(member.type)!
            : member.type;
        const memberStructure = getBB3ModuleFieldStructure(project, elementType);
        const elementCount = memberStructure
            ? getBB3ModuleFieldCountOfStructure(project, memberStructure)
            : 1;
        const elementCountName = memberStructure
            ? getBB3ModuleFieldMemberName(memberStructure, "NUM_FIELDS")
            : "";

        if (isArrayType(member.type)) {
            lines.push(
                memberStructure
                    ? `#define ${name}(j, field) (${position} + (j) * ${elementCountName} + (field))`
                    : `#define ${name}(j) (${position} + (j))`
            );
            position += getBB3ModuleFieldArrayCount(member.size) * elementCount;
        } else {
            lines.push(
                memberStructure
                    ? `#define ${name}(field) (${position} + (field))`
                    : `#define ${name} ${position}`
            );
            position += elementCount;
        }
    }
    lines.push(
        `#define ${getBB3ModuleFieldMemberName(structure, "NUM_FIELDS")} ${position}`
    );

    return lines.join("\n");
}

// A group: the index of its first field, the number of elements of an array,
// the index macro of its fields and the index of its last field.
function buildGroup(project: Project, variable: Variable, first: number, count: number) {
    const name = getBB3ModuleFieldGroupName(variable);
    const lines: string[] = [];

    lines.push(`// ${variable.name}: ${variable.type}`);
    lines.push(`#define ${name}_FIRST ${first}`);

    if (isArrayType(variable.type)) {
        lines.push(
            `#define ${name}_COUNT ${getBB3ModuleFieldArrayCount(variable.size)}`
        );
        const structure = getBB3ModuleFieldStructure(
            project,
            getArrayElementTypeFromType(variable.type)!
        );
        lines.push(
            structure
                ? `#define ${name}(i, field) (${name}_FIRST + (i) * ${getBB3ModuleFieldMemberName(
                      structure,
                      "NUM_FIELDS"
                  )} + (field))`
                : `#define ${name}(i) (${name}_FIRST + (i))`
        );
    } else {
        lines.push(`#define ${name}(field) (${name}_FIRST + (field))`);
    }

    lines.push(`#define ${name}_LAST ${first + count - 1}`);

    return lines.join("\n");
}

function buildDecl(project: Project, variables: Variable[]) {
    const indexes: string[] = [];
    const members: string[] = [];
    const groups: string[] = [];

    let index = 0;
    for (const variable of variables) {
        const fields = getBB3ModuleFieldsOfVariable(project, variable);

        if (isBB3ModuleFieldGroup(variable)) {
            for (const field of fields) {
                indexes.push(`${TAB}// ${index++} ${field.name}: ${getFieldComment(field)}`);
            }

            groups.push(buildGroup(project, variable, index - fields.length, fields.length));

            const cType = getCType(project, variable.type);
            members.push(
                isArrayType(variable.type)
                    ? `${TAB}${cType} ${variable.name}[${getBB3ModuleFieldGroupName(
                          variable
                      )}_COUNT];`
                    : `${TAB}${cType} ${variable.name};`
            );
        } else {
            indexes.push(
                `${TAB}${getBB3ModuleFieldIndexName(variable.name)} = ${index++}, // ${getFieldComment(
                    variable
                )}`
            );

            members.push(
                `${TAB}${BB3_MODULE_FIELD_TYPES[variable.type]?.cType ?? "int32_t"} ${
                    variable.name
                };`
            );
        }
    }

    const groupVariables = variables.filter(variable => isBB3ModuleFieldGroup(variable));
    const structures = getBB3ModuleFieldStructures(project, groupVariables).map(structure =>
        buildStructure(project, structure)
    );

    const hasIndexEnum = groupVariables.length < variables.length;

    return `////////////////////////////////////////////////////////////////////////////////
// Module fields: the global variables of the project with "BB3 module field" set, in
// the order of the module metadata. BB3+ has a copy of them: it sends the
// input fields it changes (e.g. from the module GUI pages) and the module
// sends the fields it changes back, see bb3-module.h for the runtime.
// Generated by EEZ Studio.

${buildIdentity(project)}

// index of each field, its tag on the wire is BB3_RECORD_TAG_MODULE_FIELD(index)${
        groups.length > 0 ? `; the fields of a group are\n// in the comments, see the index macro of the group` : ""
    }
${
    hasIndexEnum
        ? `enum ModuleFieldIndex {
${indexes.join("\n")}
};`
        : indexes.map(line => line.substring(TAB.length)).join("\n")
}

#define MODULE_NUM_FIELDS ${index}
${
    structures.length > 0
        ? `
// The BB3 field structures of the groups. MODULE_<STRUCTURE>_<MEMBER> is the
// position of the member in one element (the field index of a field in a
// group is the index of the element plus the position), a member that is an
// array or a structure has a macro with the positions of the fields in it.

${structures.join("\n\n")}
`
        : ""
}${
        groups.length > 0
            ? `
// The groups: the index of the first and the last field, the number of
// elements of an array and the index macro of the fields, e.g.
// MODULE_FIELD_<GROUP>(i, MODULE_<STRUCTURE>_<MEMBER>).

${groups.join("\n\n")}
`
            : ""
    }
${buildEnums(project)}typedef struct {
${members.join("\n")}
} module_fields_t;

// The field values. The module writes the output fields (and the
// input-output fields when it changes them on its own), the runtime stores
// the input fields received from BB3+ (after the on_field_set callback) and
// sends every change to BB3+.
extern module_fields_t module_fields;

// type, direction, flags, size, offset, update period, min and max of each
// field, for the runtime
extern const bb3_field_def_t module_field_defs[MODULE_NUM_FIELDS];${buildActions(
        project
    )}${buildProjectConfig(project)}`;
}

// The enums of the project, only if it has them
function buildEnums(project: Project) {
    const enums = getBB3ModuleCEnums(project);
    if (enums.length == 0) {
        return "";
    }

    return `// The enums of the project (Variables): the values of the fields that hold
// one, the same values the flows of the project use.

${enums
    .map(
        enumObject => `typedef enum {
${enumObject.members
    .map(
        member =>
            `${TAB}${getBB3ModuleEnumMemberName(enumObject, member)} = ${
                member.value
            }`
    )
    .join(",\n")}
} ${getBB3ModuleEnumTypeName(enumObject)};`
    )
    .join("\n\n")}

`;
}

// The ids of the module actions, only if the project has them
function buildActions(project: Project) {
    const actions = getBB3ModuleActions(project);
    if (actions.length == 0) {
        return "";
    }

    return `

////////////////////////////////////////////////////////////////////////////////
// Module actions: the native actions of the project. A GUI page of the module
// runs one, and the runtime calls the on_action callback with its id (see
// bb3-module.h).

enum ModuleActionIndex {
${actions
    .map((action, id) => `${TAB}${getBB3ModuleActionCName(action)} = ${id},`)
    .join("\n")}
};

#define MODULE_NUM_ACTIONS ${actions.length}`;
}

// module_scpi.h and module_scpi.c are generated: the project has the SCPI
// feature and its build files have their sections
function hasModuleScpi(project: Project) {
    if (!project.scpi) {
        return false;
    }
    const templates = project.settings.build.files
        .map(buildFile => buildFile.template)
        .join("\n");
    return (
        templates.includes("BB3_MODULE_SCPI_DECL") &&
        templates.includes("BB3_MODULE_SCPI_DEF")
    );
}

// The members of bb3_config_t for all the generated files
function buildProjectConfig(project: Project) {
    const scpi = hasModuleScpi(project);

    const members = [
        ".firmware_info = &module_firmware_info",
        ".assets = assets",
        ".assets_size = sizeof(assets)",
        "BB3_FIELDS_CONFIG(fields_storage)"
    ];
    if (scpi) {
        members.push(
            ".scpi_dispatch = module_scpi_dispatch",
            ".scpi_max_message_size = MODULE_SCPI_MAX_MESSAGE_SIZE"
        );
    }

    const what = scpi
        ? `// the firmware description, the assets (module_assets.h), the fields with the
// storage of the runtime (BB3_FIELDS_STORAGE) and the SCPI commands
// (module_scpi.h).`
        : `// the firmware description, the assets (module_assets.h) and the fields with
// the storage of the runtime (BB3_FIELDS_STORAGE). The project has no SCPI
// commands: the module sets scpi_max_message_size, see
// BB3_SCPI_RUNTIME_MESSAGE_SIZE.`;

    return `

////////////////////////////////////////////////////////////////////////////////
// The members of bb3_config_t for what EEZ Studio generates from the project:
${what}
//   const bb3_config_t config = { ..., MODULE_PROJECT_CONFIG(fields_storage) };
#define MODULE_PROJECT_CONFIG(fields_storage) \\
${members.map(member => `${TAB}${member}`).join(", \\\n")}`;
}

function buildDef(project: Project, fields: BB3ModuleField[]) {
    const values = fields.map(
        field =>
            `${TAB}.${field.name} = ${getCLiteral(
                field.type,
                getDefaultValue(project, field)
            )},`
    );

    const defs = fields.map(field => {
        const bb3ModuleFieldType = BB3_MODULE_FIELD_TYPES[field.type] ?? BB3_MODULE_FIELD_TYPES.integer;

        const flags: string[] = [];
        if (field.persistent) {
            flags.push("BB3_FIELD_FLAG_PERSISTENT");
        }
        if (isBB3ModuleFieldSampled(field)) {
            flags.push("BB3_FIELD_FLAG_SAMPLED");
        }
        const trace = isBB3ModuleFieldTrace(field);
        if (trace) {
            flags.push("BB3_FIELD_FLAG_TRACE");
        }
        const hasMin = field.bb3ModuleFieldMin != undefined && field.type != "boolean";
        const hasMax = field.bb3ModuleFieldMax != undefined && field.type != "boolean";
        if (hasMin) {
            flags.push("BB3_FIELD_FLAG_HAS_MIN");
        }
        if (hasMax) {
            flags.push("BB3_FIELD_FLAG_HAS_MAX");
        }

        const min = hasMin
            ? `{ .${bb3ModuleFieldType.valueMember} = ${getCLiteral(
                  field.type,
                  field.bb3ModuleFieldMin
              )} }`
            : "{ 0 }";
        const max = hasMax
            ? `{ .${bb3ModuleFieldType.valueMember} = ${getCLiteral(
                  field.type,
                  field.bb3ModuleFieldMax
              )} }`
            : "{ 0 }";

        const period =
            !trace && field.bb3ModuleFieldUpdatePeriod && field.bb3ModuleFieldUpdatePeriod > 0
                ? Math.round(field.bb3ModuleFieldUpdatePeriod)
                : 0;

        // MSVC warns that the size_t of offsetof with an array index
        // (funcgen[0].frequency) may not fit in the uint16_t offset
        const offset = `offsetof(module_fields_t, ${field.name})`;

        return `${TAB}/* ${field.name} */ { BB3_FIELD_TYPE_${
            bb3ModuleFieldType.bb3Type
        }, BB3_FIELD_DIRECTION_${getDirectionName(field)}, ${
            flags.length > 0 ? flags.join(" | ") : "0"
        }, sizeof(${bb3ModuleFieldType.cType}), ${
            field.name.includes("[") ? `(uint16_t)${offset}` : offset
        }, ${period}, ${min}, ${max} },`;
    });

    return `////////////////////////////////////////////////////////////////////////////////
// Generated by EEZ Studio (see the declarations)

// In the CMake build of the firmware (stm32-firmware.cmake) this file gets
// BB3_FIRMWARE_BUILD from git.
const bb3_firmware_info_t module_firmware_info = BB3_FIRMWARE_INFO_INIT();

module_fields_t module_fields = {
${values.join("\n")}
};

const bb3_field_def_t module_field_defs[MODULE_NUM_FIELDS] = {
${defs.join("\n")}
};`;
}

////////////////////////////////////////////////////////////////////////////////

export function buildBB3ModuleFields(
    project: Project,
    sectionNames: string[] | undefined
) {
    const result: { [sectionName: string]: string } = {};

    const wantDecl =
        !sectionNames || sectionNames.indexOf("BB3_MODULE_FIELDS_DECL") !== -1;
    const wantDef =
        !sectionNames || sectionNames.indexOf("BB3_MODULE_FIELDS_DEF") !== -1;

    if (!wantDecl && !wantDef) {
        return result;
    }

    const metadata = project.bb3ModuleMetadata;

    if (wantDecl) {
        result.BB3_MODULE_FIELDS_DECL = buildDecl(
            project,
            metadata.bb3ModuleFieldVariables
        );
    }

    if (wantDef) {
        result.BB3_MODULE_FIELDS_DEF = buildDef(project, metadata.bb3ModuleFields);
    }

    return result;
}
