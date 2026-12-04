// Generates the SCPI commands of a module (no libscpi needed):
//   BB3_MODULE_SCPI_DECL - the enums of the SCPI section and the handler
//                          prototypes
//   BB3_MODULE_SCPI_DEF  - command ids, the tables of their suffixes and
//                          parameters, and the dispatch
// The runtime (request reassembly, decoding, response encoding) is in
// bb3-module.c. The module implements one handler per command, BB3+ does all
// the SCPI text parsing and formatting. Wire format is described in
// modules/interface/docs/module_protocol.md of eez-bb3plus-cm5-firmware.

import type { Project } from "project-editor/project/project";
import type { ScpiCommand } from "project-editor/features/scpi/scpi";
import { getCommandFuncName } from "project-editor/build/scpi";
import {
    SCPI_WIRE_TYPE_BLOCK,
    SCPI_WIRE_TYPE_BOOL,
    SCPI_WIRE_TYPE_CHANNEL_LIST,
    SCPI_WIRE_TYPE_CHOICE,
    SCPI_WIRE_TYPE_INT32,
    SCPI_WIRE_TYPE_NUMBER,
    SCPI_WIRE_TYPE_RAW,
    SCPI_WIRE_TYPE_STRING,
    ScpiAddressingInfo,
    getBB3ModuleScpiCEnums,
    getBB3ModuleScpiCommands,
    getBB3ModuleScpiEnumMemberName,
    getBB3ModuleScpiEnumMemberValue,
    getBB3ModuleScpiEnumTypeName,
    getEnumeration,
    getScpiAddressing,
    getScpiCommandNumSuffixes,
    getScpiCommandPattern,
    getSpecialValuesMask,
    getWireTypeMask
} from "project-editor/features/scpi/scpi-wire";

const DEFAULT_SCPI_MAX_MESSAGE_SIZE = 1024;

const WIRE_TYPES: {
    [wireType: number]: { name: string; cType: string; field: string };
} = {
    [SCPI_WIRE_TYPE_INT32]: { name: "INT32", cType: "int32_t", field: "int32" },
    [SCPI_WIRE_TYPE_NUMBER]: {
        name: "NUMBER",
        cType: "bb3_scpi_number_t",
        field: "number"
    },
    [SCPI_WIRE_TYPE_BOOL]: { name: "BOOL", cType: "bool", field: "boolean" },
    [SCPI_WIRE_TYPE_CHOICE]: {
        name: "CHOICE",
        cType: "int32_t",
        field: "choice"
    },
    [SCPI_WIRE_TYPE_STRING]: {
        name: "STRING",
        cType: "bb3_scpi_string_t",
        field: "string"
    },
    [SCPI_WIRE_TYPE_BLOCK]: {
        name: "BLOCK",
        cType: "bb3_scpi_block_t",
        field: "block"
    },
    [SCPI_WIRE_TYPE_CHANNEL_LIST]: {
        name: "CHANNEL_LIST",
        cType: "bb3_scpi_channel_list_t",
        field: "channel_list"
    },
    [SCPI_WIRE_TYPE_RAW]: {
        name: "RAW",
        cType: "bb3_scpi_string_t",
        field: "string"
    }
};

const C_KEYWORDS = new Set([
    "auto", "break", "case", "char", "const", "continue", "default", "do",
    "double", "else", "enum", "extern", "float", "for", "goto", "if", "int",
    "long", "register", "return", "short", "signed", "sizeof", "static",
    "struct", "switch", "typedef", "union", "unsigned", "void", "volatile",
    "while", "bool", "inline", "restrict", "req", "channel"
]);

function getWireTypes(mask: number) {
    const wireTypes: number[] = [];
    for (let wireType = 1; wireType < 16; wireType++) {
        if (mask & (1 << wireType)) {
            wireTypes.push(wireType);
        }
    }
    return wireTypes;
}

function toCIdentifier(name: string, used: Set<string>) {
    let identifier = (name || "param")
        .trim()
        .replace(/[^A-Za-z0-9_]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "");
    if (!identifier) {
        identifier = "param";
    }
    if (/^[0-9]/.test(identifier)) {
        identifier = "p_" + identifier;
    }
    if (C_KEYWORDS.has(identifier)) {
        identifier = identifier + "_";
    }
    let unique = identifier;
    for (let i = 2; used.has(unique); i++) {
        unique = identifier + "_" + i;
    }
    used.add(unique);
    return unique;
}

function getCommandIdName(command: ScpiCommand) {
    const funcName = getCommandFuncName(command).replace(/^scpi_cmd_/, "");
    return (
        "MODULE_SCPI_CMD_" +
        funcName
            .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
            .replace(/[^A-Za-z0-9_]/g, "_")
            .toUpperCase()
    );
}

function hasChannelArg(addressing: ScpiAddressingInfo) {
    return (
        addressing.kind == "power-channel-param" ||
        addressing.kind == "power-channel-suffix" ||
        addressing.kind == "selected"
    );
}

function isAddressingSuffix(addressing: ScpiAddressingInfo, index: number) {
    return (
        (addressing.kind == "power-channel-suffix" ||
            addressing.kind == "slot-suffix") &&
        addressing.index == index
    );
}

function isAddressingParam(addressing: ScpiAddressingInfo, index: number) {
    return addressing.kind == "power-channel-param" && addressing.index == index;
}

function isAddressingChannelList(addressing: ScpiAddressingInfo, index: number) {
    return addressing.kind == "channel-list-param" && addressing.index == index;
}

interface ParamInfo {
    // index of the parameter on the wire
    index: number;
    // C name, undefined if not passed to the handler
    cName?: string;
    wireTypes: number[];
    // the C type of the enum of a CHOICE, undefined if the enum is not declared
    enumTypeName?: string;
    // not always sent to the module
    isOptional: boolean;
    isList: boolean;
    // the addressing channel list the user may leave out: BB3+ sends the
    // selected channel then, so the module always gets it
    selectedIfNotGiven: boolean;
}

interface CommandInfo {
    command: ScpiCommand;
    id: number;
    idName: string;
    funcName: string;
    pattern: string;
    addressing: ScpiAddressingInfo;
    suffixes: { index: number; cName: string }[];
    numWireSuffixes: number;
    params: ParamInfo[];
}

function getCommandInfo(
    command: ScpiCommand,
    id: number,
    enumTypeNames: Map<string, string>
): CommandInfo {
    const addressing = getScpiAddressing(command);
    const used = new Set<string>();

    const suffixes: { index: number; cName: string }[] = [];
    const numSuffixes = getScpiCommandNumSuffixes(command);
    for (let i = 0; i < numSuffixes; i++) {
        if (!isAddressingSuffix(addressing, i)) {
            suffixes.push({ index: i, cName: toCIdentifier(`suffix${i + 1}`, used) });
        }
    }

    const params = (command.parameters || []).map((parameter, index) => {
        const specialMask = getSpecialValuesMask(parameter.specialValues);
        const addressingChannelList = isAddressingChannelList(addressing, index);
        return {
            index,
            // the calibration password is checked by BB3+ and not sent
            cName:
                isAddressingParam(addressing, index) ||
                parameter.isCalibrationPassword
                    ? undefined
                    : toCIdentifier(parameter.name, used),
            wireTypes: getWireTypes(
                getWireTypeMask(parameter.type, specialMask != 0)
            ),
            enumTypeName: enumTypeNames.get(
                getEnumeration(parameter.type) ?? ""
            ),
            isOptional: !!parameter.isOptional && !addressingChannelList,
            isList: parameter.repeat == "list",
            selectedIfNotGiven: !!parameter.isOptional && addressingChannelList
        };
    });

    return {
        command,
        id,
        idName: getCommandIdName(command),
        funcName: getCommandFuncName(command),
        pattern: getScpiCommandPattern(command),
        addressing,
        suffixes,
        numWireSuffixes: suffixes.length,
        params
    };
}

function getParamCType(param: ParamInfo) {
    if (param.isList) {
        return "bb3_scpi_list_t";
    }
    if (param.wireTypes.length != 1) {
        return "const bb3_scpi_value_t *";
    }
    const cType = WIRE_TYPES[param.wireTypes[0]].cType;
    return param.isOptional ? `const ${cType} *` : cType;
}

function getHandlerPrototype(info: CommandInfo) {
    const args = ["bb3_scpi_req_t *req"];
    if (hasChannelArg(info.addressing)) {
        args.push("uint8_t channel");
    }
    for (const suffix of info.suffixes) {
        args.push(`int32_t ${suffix.cName}`);
    }
    for (const param of info.params) {
        if (param.cName) {
            const cType = getParamCType(param);
            args.push(
                cType.endsWith("*")
                    ? `${cType}${param.cName}`
                    : `${cType} ${param.cName}`
            );
        }
    }
    return `bb3_scpi_result_t ${info.funcName}(${args.join(", ")})`;
}

function getHandlerComment(info: CommandInfo) {
    const lines = [`// ${info.pattern}`];
    if (hasChannelArg(info.addressing)) {
        lines.push(
            `//   channel: module channel index, BB3_SCPI_NO_CHANNEL if none`
        );
    }
    for (const param of info.params) {
        if (!param.cName) {
            continue;
        }
        const types = param.wireTypes
            .map(wireType =>
                wireType == SCPI_WIRE_TYPE_CHOICE && param.enumTypeName
                    ? `${WIRE_TYPES[wireType].name} (${param.enumTypeName})`
                    : WIRE_TYPES[wireType].name
            )
            .join(" | ");
        let description = types;
        if (param.isList) {
            description = `list of ${types}`;
        } else if (param.wireTypes.length != 1) {
            description = `one of ${types}`;
        }
        if (param.isOptional) {
            description += param.isList
                ? ", optional (count 0 if not given)"
                : ", optional (NULL if not given)";
        } else if (param.selectedIfNotGiven) {
            description += ", the selected channel if not given";
        }
        lines.push(`//   ${param.cName}: ${description}`);
    }
    return lines.join("\n");
}

////////////////////////////////////////////////////////////////////////////////

// The enums of the SCPI section: the values a handler gets for a CHOICE
// parameter and gives to bb3_scpi_result_choice.
function buildEnums(project: Project) {
    const enums = getBB3ModuleScpiCEnums(project);
    if (enums.length == 0) {
        return "";
    }

    return `// The enums of the SCPI section of the project: a handler gets a CHOICE
// parameter as the value of the member, and a query gives the value of the
// member to bb3_scpi_result_choice.
${enums
    .map(
        scpiEnum => `typedef enum {
${scpiEnum.members
    .map(
        member =>
            `    ${getBB3ModuleScpiEnumMemberName(
                scpiEnum,
                member
            )} = ${getBB3ModuleScpiEnumMemberValue(member)}`
    )
    .join(",\n")}
} ${getBB3ModuleScpiEnumTypeName(scpiEnum)};`
    )
    .join("\n\n")}

`;
}

function buildDecl(project: Project, infos: CommandInfo[]) {
    const maxMessageSize =
        (project.bb3ModuleMetadata &&
            project.bb3ModuleMetadata.scpiMaxMessageSize) ||
        DEFAULT_SCPI_MAX_MESSAGE_SIZE;

    return `#define MODULE_SCPI_MAX_MESSAGE_SIZE ${maxMessageSize}

${buildEnums(project)}// Called by bb3_tick (bb3-module.c) for a received command: reads its
// parameters and calls its handler.
bb3_scpi_result_t module_scpi_dispatch(bb3_scpi_req_t *req, bb3_scpi_command_t *command);

// Command handlers, implemented by the module, see "SCPI handlers" in
// bb3-module.h. They return BB3_SCPI_RESULT_OK, or BB3_SCPI_RESULT_ERROR after
// they pushed the error. A query handler puts the items of its response with
// bb3_scpi_result_..., in order.
${infos
    .map(info => `${getHandlerComment(info)}\n${getHandlerPrototype(info)};`)
    .join("\n\n")}
`;
}

////////////////////////////////////////////////////////////////////////////////

// The BB3_SCPI_PARAM bits of a parameter: the wire types it may have.
function getParamTypes(param: ParamInfo) {
    const bits: string[] = [];
    if (!param.cName) {
        // the channel of the command or the calibration password, BB3+
        // checks it
        bits.push("BB3_SCPI_PARAM_ANY");
    } else if (!param.isList) {
        for (const wireType of param.wireTypes) {
            bits.push(`BB3_SCPI_PARAM(${WIRE_TYPES[wireType].name})`);
        }
    }
    if (param.isList) {
        bits.push("BB3_SCPI_PARAM(LIST)");
    }
    if (param.isOptional) {
        bits.push("BB3_SCPI_PARAM_OPTIONAL");
    }
    return bits.join(" | ");
}

// The argument of the handler for a parameter, from v (bb3_scpi_read_params).
function getParamArg(param: ParamInfo) {
    const v = `v[${param.index}]`;
    if (param.isList) {
        // an optional list that is not given is empty
        return `${v}.value.list`;
    }
    if (param.wireTypes.length != 1) {
        return param.isOptional
            ? `${v}.type != BB3_SCPI_WIRE_TYPE_NONE ? &${v} : NULL`
            : `&${v}`;
    }
    const field = WIRE_TYPES[param.wireTypes[0]].field;
    return param.isOptional
        ? `BB3_SCPI_OPTIONAL(${v}, ${field})`
        : `${v}.value.${field}`;
}

// Puts the parameter types of a command into the table, where they are not
// in it yet. Returns the index of the first one.
function addParamTypes(table: string[], types: string[]) {
    if (types.length == 0) {
        return 0;
    }
    for (let i = 0; i + types.length <= table.length; i++) {
        if (types.every((type, j) => table[i + j] == type)) {
            return i;
        }
    }
    // the end of the table is the start of types
    for (
        let overlap = Math.min(types.length - 1, table.length);
        overlap > 0;
        overlap--
    ) {
        const first = table.length - overlap;
        if (types.slice(0, overlap).every((type, j) => table[first + j] == type)) {
            table.push(...types.slice(overlap));
            return first;
        }
    }
    const first = table.length;
    table.push(...types);
    return first;
}

function buildDispatchCase(info: CommandInfo) {
    const args = ["req"];
    if (hasChannelArg(info.addressing)) {
        args.push("command->channel");
    }
    info.suffixes.forEach((suffix, i) => args.push(`command->suffixes[${i}]`));
    for (const param of info.params) {
        if (param.cName) {
            args.push(getParamArg(param));
        }
    }
    return `    case ${info.idName}:
        return ${info.funcName}(${args.join(", ")});`;
}

function buildDef(infos: CommandInfo[]) {
    const commandIds = `enum ModuleScpiCommandId {
${infos.map(info => `    ${info.idName} = ${info.id}, // ${info.pattern}`).join("\n")}
    MODULE_SCPI_NUM_COMMANDS = ${infos.length}
};
`;

    if (infos.length == 0) {
        return `${commandIds}
bb3_scpi_result_t module_scpi_dispatch(bb3_scpi_req_t *req, bb3_scpi_command_t *command) {
    (void)req;
    (void)command;
    return BB3_SCPI_RESULT_UNKNOWN_COMMAND;
}
`;
    }

    // the commands with more parameters first, the shorter ones are often in
    // them
    const paramTypes: string[] = [];
    const firstParams = new Map<CommandInfo, number>();
    [...infos]
        .sort((a, b) => b.params.length - a.params.length)
        .forEach(info =>
            firstParams.set(
                info,
                addParamTypes(paramTypes, info.params.map(getParamTypes))
            )
        );

    const maxParams = Math.max(1, ...infos.map(info => info.params.length));

    return `${commandIds}
// The parameter types of the commands, see bb3_scpi_command_def_t.
static const uint16_t module_scpi_param_types[] = {
${
    paramTypes.length > 0
        ? paramTypes.map((types, i) => `    ${types}, // ${i}`).join("\n")
        : "    0 // no command has parameters"
}
};

// By command id: the number of suffixes, the number of parameters, the index
// of the first in module_scpi_param_types.
static const bb3_scpi_command_def_t module_scpi_command_defs[MODULE_SCPI_NUM_COMMANDS] = {
${infos
    .map(
        info =>
            `    { ${info.numWireSuffixes}, ${info.params.length}, ${firstParams.get(
                info
            )} }, // ${info.pattern}`
    )
    .join("\n")}
};

// The most parameters of a command
#define MODULE_SCPI_MAX_PARAMS ${maxParams}

bb3_scpi_result_t module_scpi_dispatch(bb3_scpi_req_t *req, bb3_scpi_command_t *command) {
    if (command->id >= MODULE_SCPI_NUM_COMMANDS) {
        return BB3_SCPI_RESULT_UNKNOWN_COMMAND;
    }

    bb3_scpi_value_t v[MODULE_SCPI_MAX_PARAMS];
    if (!bb3_scpi_read_params(command, &module_scpi_command_defs[command->id], module_scpi_param_types, v)) {
        return BB3_SCPI_RESULT_DECODE_ERROR;
    }

    switch (command->id) {
${infos.map(buildDispatchCase).join("\n")}
    }
    return BB3_SCPI_RESULT_UNKNOWN_COMMAND;
}
`;
}

////////////////////////////////////////////////////////////////////////////////

export function buildBB3ModuleScpi(project: Project, sectionNames: string[] | undefined) {
    const result: { [sectionName: string]: string } = {};

    const wantDecl =
        !sectionNames || sectionNames.indexOf("BB3_MODULE_SCPI_DECL") !== -1;
    const wantDef = !sectionNames || sectionNames.indexOf("BB3_MODULE_SCPI_DEF") !== -1;

    if (!wantDecl && !wantDef) {
        return result;
    }

    const enumTypeNames = new Map(
        getBB3ModuleScpiCEnums(project).map(scpiEnum => [
            scpiEnum.name,
            getBB3ModuleScpiEnumTypeName(scpiEnum)
        ])
    );

    const infos = getBB3ModuleScpiCommands(project).map((command, id) =>
        getCommandInfo(command, id, enumTypeNames)
    );

    if (wantDecl) {
        result.BB3_MODULE_SCPI_DECL = buildDecl(project, infos);
    }

    if (wantDef) {
        result.BB3_MODULE_SCPI_DEF = buildDef(infos);
    }

    return result;
}
