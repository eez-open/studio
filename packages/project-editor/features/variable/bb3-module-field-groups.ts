// BB3 module field groups: a module field variable whose type is a BB3 field
// structure (a structure with the "BB3 field structure" switch on), an array
// of one, or an array of a scalar type. The build flattens a group into
// ordinary module fields, one per scalar in it, with consecutive indices. The
// name of such a field is its path in the group (funcgen[0].frequency,
// boards[1].ch[2].value). The wire, the module metadata and BB3+ see only the
// flat fields; the generated C has the structures and arrays.
//
// The module field properties of a field in a group come from the member of
// its structure (for an array of a scalar: from the variable), and the
// variable can set any of them per field (bb3ModuleFieldValues, by path).

import type { EezObject } from "project-editor/core/object";
import type { Project } from "project-editor/project/project";
import type {
    Enum,
    EnumMember,
    Structure,
    StructureField,
    Variable
} from "project-editor/features/variable/variable";
import { getBB3ModuleCWords } from "project-editor/features/scpi/scpi-wire";
import {
    getArrayElementTypeFromType,
    getStructureFromType,
    isArrayType,
    isBB3ModuleFieldFloatType,
    isBB3ModuleFieldType,
    isIntegerType
} from "project-editor/features/variable/value-type";
import {
    hasBB3ModuleFieldChannel,
    isBB3ModuleField,
    isBB3ModuleFieldSampledType,
    isBB3ModuleFieldTrace,
    isBB3ModuleFieldTraceAllowed
} from "project-editor/features/variable/bb3-module-field-unit";
import { getName, NamingConvention } from "project-editor/project/assets";

// The module field properties, the ones a field in a group can have per field.
export const BB3_MODULE_FIELD_ELEMENT_PROPERTIES = [
    "bb3ModuleFieldDirection",
    "bb3ModuleFieldUnit",
    "bb3ModuleFieldResolution",
    "bb3ModuleFieldMin",
    "bb3ModuleFieldMax",
    "bb3ModuleFieldUpdatePeriod",
    "persistent",
    "defaultValue",
    "bb3ModuleFieldSampled",
    "bb3ModuleFieldMaxSampleRate",
    "bb3ModuleFieldLabel",
    "bb3ModuleFieldColor",
    "bb3ModuleFieldBits",
    "bb3ModuleFieldChannel",
    "bb3ModuleFieldTrackingRole",
    "bb3ModuleFieldCoupling",
    "bb3ModuleFieldTrace",
    "bb3ModuleFieldTracePoints"
] as const;

export type BB3ModuleFieldElementProperty =
    (typeof BB3_MODULE_FIELD_ELEMENT_PROPERTIES)[number];

// What a module field has: a variable outside a group, or a field of a group.
export interface BB3ModuleField {
    // a field of a group: its path
    name: string;
    // a scalar type (BB3_MODULE_FIELD_TYPES)
    type: string;
    bb3ModuleField: boolean | undefined;
    defaultValue: string;
    persistent: boolean;
    bb3ModuleFieldDirection: "input" | "output" | "input-output" | undefined;
    bb3ModuleFieldUnit: string | undefined;
    bb3ModuleFieldResolution: number | undefined;
    bb3ModuleFieldSampled: boolean | undefined;
    bb3ModuleFieldMaxSampleRate: number | undefined;
    bb3ModuleFieldLabel: string | undefined;
    bb3ModuleFieldColor: string | undefined;
    bb3ModuleFieldBits: number | undefined;
    bb3ModuleFieldTrackingRole: string | undefined;
    bb3ModuleFieldChannel: number | undefined;
    bb3ModuleFieldMin: number | undefined;
    bb3ModuleFieldMax: number | undefined;
    bb3ModuleFieldUpdatePeriod: number | undefined;
    bb3ModuleFieldCoupling: string | undefined;
    bb3ModuleFieldTrace: boolean | undefined;
    bb3ModuleFieldTracePoints: number | undefined;
    // a field of a group: the group variable, undefined for a variable outside
    // a group (the field is the variable)
    group?: Variable;
    // a field of a group: the member of the structure it is made from (the
    // variable for an array of a scalar), with the properties not set per field
    member?: Variable | StructureField;
    // a field of a group: the object each property comes from, the member or
    // the values of the field set in the variable
    sources?: Record<BB3ModuleFieldElementProperty, EezObject>;
}

// The values the module field properties of a field depend on (type: the
// scalar type).
export interface BB3ModuleFieldRuleValues {
    type: string;
    bb3ModuleFieldDirection: string | undefined;
    bb3ModuleFieldSampled: boolean | undefined;
    bb3ModuleFieldMaxSampleRate: number | undefined;
    bb3ModuleFieldTrackingRole: string | undefined;
    bb3ModuleFieldTrace: boolean | undefined;
}

// A module field property the field doesn't use with these values (e.g. the
// unit of an integer field, the label of a field that isn't sampled): the
// property grid and the per-field values of a group don't show it.
export function isBB3ModuleFieldPropertyUnused(
    field: BB3ModuleFieldRuleValues,
    propertyName: string
) {
    const traceOn = isBB3ModuleFieldTrace(field);
    const sampledUnused =
        field.bb3ModuleFieldDirection == "input" ||
        !isBB3ModuleFieldSampledType(field.type) ||
        traceOn;
    const sampledOn = !sampledUnused && !!field.bb3ModuleFieldSampled;

    switch (propertyName) {
        case "bb3ModuleFieldUnit":
        case "bb3ModuleFieldResolution":
            return !isBB3ModuleFieldFloatType(field.type);
        case "bb3ModuleFieldMin":
        case "bb3ModuleFieldMax":
            return (
                field.bb3ModuleFieldDirection == "output" ||
                field.type == "boolean" ||
                !isBB3ModuleFieldType(field.type)
            );
        case "bb3ModuleFieldUpdatePeriod":
            return field.bb3ModuleFieldDirection == "input" || traceOn;
        case "bb3ModuleFieldSampled":
            return sampledUnused;
        case "bb3ModuleFieldMaxSampleRate":
            return sampledUnused || !field.bb3ModuleFieldSampled;
        case "bb3ModuleFieldLabel":
            return !sampledOn;
        case "bb3ModuleFieldColor":
            return !sampledOn && !traceOn;
        case "bb3ModuleFieldTrace":
            return !isBB3ModuleFieldTraceAllowed(field);
        case "bb3ModuleFieldTracePoints":
            return !traceOn;
        case "bb3ModuleFieldBits":
            return !sampledOn || !isIntegerType(field.type);
        case "bb3ModuleFieldChannel":
            return !(
                sampledOn ||
                hasBB3ModuleFieldChannel({ ...field, bb3ModuleField: true })
            );
        case "bb3ModuleFieldTrackingRole":
            return field.bb3ModuleFieldDirection == "output";
        case "bb3ModuleFieldCoupling":
            return field.bb3ModuleFieldDirection != "input-output";
        default:
            return false;
    }
}

// a structure with the "BB3 field structure" switch on: the type of a group or
// of a member of another BB3 field structure
export function isBB3ModuleFieldStructure(structure: Structure | undefined) {
    return structure?.bb3ModuleFieldStructure === true;
}

// the BB3 field structure of a struct type, undefined if it is not one
export function getBB3ModuleFieldStructure(project: Project, type: string) {
    const structure = getStructureFromType(project, type) as
        | Structure
        | undefined;
    return structure && isBB3ModuleFieldStructure(structure)
        ? structure
        : undefined;
}

// A scalar or a group type: a scalar module field type, a BB3 field structure,
// or an array of one of these (not an array of an array).
export function isBB3ModuleFieldGroupOrScalarType(
    project: Project,
    type: string
) {
    if (isBB3ModuleFieldType(type)) {
        return true;
    }
    if (getBB3ModuleFieldStructure(project, type)) {
        return true;
    }
    const elementType = isArrayType(type)
        ? getArrayElementTypeFromType(type)
        : null;
    return (
        !!elementType &&
        (isBB3ModuleFieldType(elementType) ||
            !!getBB3ModuleFieldStructure(project, elementType))
    );
}

// the scalar type of a scalar or an array of a scalar, undefined for the
// other types
export function getBB3ModuleFieldScalarType(type: string) {
    if (isBB3ModuleFieldType(type)) {
        return type;
    }
    const elementType = isArrayType(type)
        ? getArrayElementTypeFromType(type)
        : null;
    return elementType && isBB3ModuleFieldType(elementType)
        ? elementType
        : undefined;
}

// a module field variable that is a group
export function isBB3ModuleFieldGroup(variable: Variable) {
    return isBB3ModuleField(variable) && !isBB3ModuleFieldType(variable.type);
}

// the number of elements of an array: the size of the variable or of the
// member, 0 if it is not an integer greater than 0 (the check reports it)
export function getBB3ModuleFieldArrayCount(size: number | undefined) {
    return Number.isInteger(size) && size! > 0 ? size! : 0;
}

////////////////////////////////////////////////////////////////////////////////

// The fields of a module field variable: the variable itself, or the fields of
// the group in the order of the members and elements.
export function getBB3ModuleFieldsOfVariable(
    project: Project,
    variable: Variable
): BB3ModuleField[] {
    if (!isBB3ModuleFieldGroup(variable)) {
        return [variable];
    }

    const values = new Map<string, any>();
    for (const value of variable.bb3ModuleFieldValues ?? []) {
        values.set(value.path, value);
    }

    const fields: BB3ModuleField[] = [];
    addFields(
        project,
        variable,
        variable.type,
        variable.size,
        variable,
        variable.name,
        values,
        fields,
        new Set()
    );
    return fields;
}

// the fields of a value of the type (an array: its size), the properties from
// the source (the variable or the member of the structure)
function addFields(
    project: Project,
    variable: Variable,
    type: string,
    size: number | undefined,
    source: Variable | StructureField,
    path: string,
    values: Map<string, any>,
    fields: BB3ModuleField[],
    structures: Set<Structure>
) {
    if (isArrayType(type)) {
        const elementType = getArrayElementTypeFromType(type)!;
        const count = getBB3ModuleFieldArrayCount(size);
        for (let i = 0; i < count; i++) {
            addElementFields(
                project,
                variable,
                elementType,
                source,
                `${path}[${i}]`,
                values,
                fields,
                structures
            );
        }
    } else {
        addElementFields(
            project,
            variable,
            type,
            source,
            path,
            values,
            fields,
            structures
        );
    }
}

function addElementFields(
    project: Project,
    variable: Variable,
    type: string,
    source: Variable | StructureField,
    path: string,
    values: Map<string, any>,
    fields: BB3ModuleField[],
    structures: Set<Structure>
) {
    if (isBB3ModuleFieldType(type)) {
        const value = values.get(path);
        const field: any = {
            name: path,
            type,
            bb3ModuleField: true,
            group: variable,
            member: source,
            sources: {}
        };
        for (const property of BB3_MODULE_FIELD_ELEMENT_PROPERTIES) {
            const object =
                value && value[property] !== undefined ? value : source;
            field[property] = object[property];
            field.sources[property] = object;
        }
        fields.push(field);
        return;
    }

    // not a BB3 field structure, an array of an array or a structure that
    // has itself: the check reports it
    const structure = getBB3ModuleFieldStructure(project, type);
    if (!structure || structures.has(structure)) {
        return;
    }

    structures.add(structure);
    for (const member of structure.fields) {
        addFields(
            project,
            variable,
            member.type,
            member.size,
            member,
            `${path}.${member.name}`,
            values,
            fields,
            structures
        );
    }
    structures.delete(structure);
}

// the number of module fields in one value of the type
export function getBB3ModuleFieldCountOfType(
    project: Project,
    type: string,
    size: number | undefined
): number {
    if (isArrayType(type)) {
        const elementType = getArrayElementTypeFromType(type)!;
        return (
            getBB3ModuleFieldArrayCount(size) *
            getBB3ModuleFieldCountOfType(project, elementType, undefined)
        );
    }
    if (isBB3ModuleFieldType(type)) {
        return 1;
    }
    const structure = getBB3ModuleFieldStructure(project, type);
    return structure ? getBB3ModuleFieldCountOfStructure(project, structure) : 0;
}

export function getBB3ModuleFieldCountOfStructure(
    project: Project,
    structure: Structure,
    structures = new Set<Structure>()
): number {
    if (structures.has(structure)) {
        return 0;
    }
    structures.add(structure);
    let count = 0;
    for (const member of structure.fields) {
        if (isArrayType(member.type)) {
            const elementType = getArrayElementTypeFromType(member.type)!;
            const elementStructure = getBB3ModuleFieldStructure(
                project,
                elementType
            );
            count +=
                getBB3ModuleFieldArrayCount(member.size) *
                (elementStructure
                    ? getBB3ModuleFieldCountOfStructure(
                          project,
                          elementStructure,
                          structures
                      )
                    : isBB3ModuleFieldType(elementType)
                    ? 1
                    : 0);
        } else {
            const memberStructure = getBB3ModuleFieldStructure(
                project,
                member.type
            );
            count += memberStructure
                ? getBB3ModuleFieldCountOfStructure(
                      project,
                      memberStructure,
                      structures
                  )
                : isBB3ModuleFieldType(member.type)
                ? 1
                : 0;
        }
    }
    structures.delete(structure);
    return count;
}

// a structure that has itself, directly or through other structures
export function isBB3ModuleFieldStructureRecursive(
    project: Project,
    structure: Structure,
    path = new Set<Structure>()
): boolean {
    if (path.has(structure)) {
        return true;
    }
    path.add(structure);
    for (const member of structure.fields) {
        const type = isArrayType(member.type)
            ? getArrayElementTypeFromType(member.type)!
            : member.type;
        const memberStructure = getBB3ModuleFieldStructure(project, type);
        if (
            memberStructure &&
            isBB3ModuleFieldStructureRecursive(project, memberStructure, path)
        ) {
            return true;
        }
    }
    path.delete(structure);
    return false;
}

////////////////////////////////////////////////////////////////////////////////
// The names in the generated C (build/bb3-module-fields.ts).

// a field outside a group: MODULE_FIELD_<NAME>, its index
export function getBB3ModuleFieldIndexName(name: string) {
    return getName("MODULE_FIELD_", name, NamingConvention.UnderscoreUpperCase);
}

// a group: MODULE_FIELD_<NAME>_FIRST, _LAST, _COUNT (an array) and the index
// macro MODULE_FIELD_<NAME>
export function getBB3ModuleFieldGroupName(variable: Variable) {
    return getBB3ModuleFieldIndexName(variable.name);
}

// a structure: module_<name>_t
export function getBB3ModuleFieldStructureTypeName(structure: Structure) {
    return getName("module_", structure.name, NamingConvention.UnderscoreLowerCase) + "_t";
}

// a member of a structure: MODULE_<STRUCTURE>_<MEMBER>, the position of its
// (first) field in one element of the structure; the structure has
// MODULE_<STRUCTURE>_NUM_FIELDS
export function getBB3ModuleFieldMemberName(
    structure: Structure,
    member: StructureField | string
) {
    return getName(
        getName("MODULE_", structure.name, NamingConvention.UnderscoreUpperCase) + "_",
        typeof member == "string" ? member : member.name,
        NamingConvention.UnderscoreUpperCase
    );
}

// the BB3 field structures the groups use, a structure after the ones it has
export function getBB3ModuleFieldStructures(
    project: Project,
    groups: Variable[]
) {
    const result: Structure[] = [];

    const add = (type: string) => {
        const elementType = isArrayType(type)
            ? getArrayElementTypeFromType(type)!
            : type;
        const structure = getBB3ModuleFieldStructure(project, elementType);
        if (!structure || result.includes(structure)) {
            return;
        }
        if (isBB3ModuleFieldStructureRecursive(project, structure)) {
            return;
        }
        for (const member of structure.fields) {
            add(member.type);
        }
        result.push(structure);
    };

    for (const group of groups) {
        add(group.type);
    }

    return result;
}

// The names the generated C declares for the module fields, for the check
// that two of them are not the same. Each name with what it is for.
export function getBB3ModuleFieldCNames(project: Project, variables: Variable[]) {
    const names: { name: string; object: Variable | Structure | Enum }[] = [];

    const groups: Variable[] = [];
    for (const variable of variables) {
        if (isBB3ModuleFieldGroup(variable)) {
            groups.push(variable);
            const name = getBB3ModuleFieldGroupName(variable);
            names.push({ name, object: variable });
            names.push({ name: name + "_FIRST", object: variable });
            names.push({ name: name + "_LAST", object: variable });
            if (isArrayType(variable.type)) {
                names.push({ name: name + "_COUNT", object: variable });
            }
        } else {
            names.push({
                name: getBB3ModuleFieldIndexName(variable.name),
                object: variable
            });
        }
    }

    for (const structure of getBB3ModuleFieldStructures(project, groups)) {
        names.push({
            name: getBB3ModuleFieldStructureTypeName(structure),
            object: structure
        });
        names.push({
            name: getBB3ModuleFieldMemberName(structure, "NUM_FIELDS"),
            object: structure
        });
        for (const member of structure.fields) {
            const name = getBB3ModuleFieldMemberName(structure, member);
            names.push({ name, object: structure });
            if (isArrayType(member.type)) {
                names.push({ name: name + "_COUNT", object: structure });
            }
        }
    }

    for (const enumObject of getBB3ModuleCEnums(project)) {
        names.push({
            name: getBB3ModuleEnumTypeName(enumObject),
            object: enumObject
        });
        for (const member of enumObject.members) {
            names.push({
                name: getBB3ModuleEnumMemberName(enumObject, member),
                object: enumObject
            });
        }
    }

    return names;
}

////////////////////////////////////////////////////////////////////////////////
// The enums of the project (Variables) in the generated C: the values of the
// fields that hold one, the same values the flows of the project use
// (e.g. Channel_status.OutputEnabled).

// an enum: module_enum_<enum>_t
export function getBB3ModuleEnumTypeName(enumObject: Enum) {
    return `module_enum_${getBB3ModuleCWords(enumObject.name)}_t`;
}

// a member: MODULE_ENUM_<ENUM>_<MEMBER>
export function getBB3ModuleEnumMemberName(
    enumObject: Enum,
    member: EnumMember
) {
    return `MODULE_ENUM_${getBB3ModuleCWords(enumObject.name)}_${getBB3ModuleCWords(
        member.name || ""
    )}`.toUpperCase();
}

// The enums the generated C declares: the enums of the project itself (not of
// its master project) with members that all have an integer value.
export function getBB3ModuleCEnums(project: Project) {
    return project.variables.enums.filter(
        enumObject =>
            enumObject.members.length > 0 &&
            enumObject.members.every(member => Number.isInteger(member.value))
    );
}
