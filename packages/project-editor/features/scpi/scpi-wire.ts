// Mapping of the SCPI command definitions to the wire format used between
// BB3+ and the modules (see BB3+ docs, "Modular SCPI"). Studio types are
// normalized to the wire types, which the BB3+ parser, the BB3+ serializer and
// the code generated for the module all agree on.

import type {
    ScpiCommand,
    ScpiParameter,
    ScpiParameterType,
    ScpiResponseType
} from "project-editor/features/scpi/scpi";
import type {
    ScpiEnum,
    ScpiEnumMember
} from "project-editor/features/scpi/enum";
import type { Project } from "project-editor/project/project";

////////////////////////////////////////////////////////////////////////////////

export const SCPI_WIRE_TYPE_NONE = 0;
export const SCPI_WIRE_TYPE_INT32 = 1;
export const SCPI_WIRE_TYPE_NUMBER = 2;
export const SCPI_WIRE_TYPE_BOOL = 3;
export const SCPI_WIRE_TYPE_CHOICE = 4;
export const SCPI_WIRE_TYPE_STRING = 5;
export const SCPI_WIRE_TYPE_BLOCK = 6;
export const SCPI_WIRE_TYPE_CHANNEL_LIST = 7;
export const SCPI_WIRE_TYPE_RAW = 8;

export const SCPI_PARAM_FLAG_OPTIONAL = 1 << 0;
export const SCPI_PARAM_FLAG_LIST = 1 << 1;
// BB3+ checks the parameter against its calibration password (error 102 if
// it doesn't match) and doesn't send it to the module
export const SCPI_PARAM_FLAG_CALIBRATION_PASSWORD = 1 << 2;

export const SCPI_RESPONSE_ITEM_FLAG_LIST = 1 << 0;

export const SCPI_COMMAND_FLAG_QUERY = 1 << 0;
// BB3+ sends sync after the command is executed by all the target modules,
// so they apply it (e.g. output enable) at the same time
export const SCPI_COMMAND_FLAG_APPLY_ON_SYNC = 1 << 1;
// BB3+ sends the command to all the power channels of the tracking group of
// the addressed channel (OUTPut:TRACk)
export const SCPI_COMMAND_FLAG_TRACKING_GROUP = 1 << 2;
// BB3+ refuses the command for a power channel in a tracking group (313)
export const SCPI_COMMAND_FLAG_TRACKING_REFUSED = 1 << 3;

// BB3 module field flags in the metadata
// BB3+ saves the field in the profile and restores it on recall
export const BB3_MODULE_FIELD_FLAG_PERSISTENT = 1 << 0;
// the module streams the field samples (YT graphs, data logging), see
// "Field sample streams" in modules/interface/docs/module_protocol.md
export const BB3_MODULE_FIELD_FLAG_SAMPLED = 1 << 1;
// BB3+ copies the field from the leader (or the follower) of a coupling to the
// field with the same name in the other module of the pair
export const BB3_MODULE_FIELD_FLAG_COUPLING_FROM_LEADER = 1 << 4;
export const BB3_MODULE_FIELD_FLAG_COUPLING_FROM_FOLLOWER = 1 << 5;
// a trace field: the module sends a trace of it with each capture, not its
// value, see "Traces" in modules/interface/docs/module_protocol.md
export const BB3_MODULE_FIELD_FLAG_TRACE = 1 << 6;
export const BB3_MODULE_FIELD_FLAG_SET_VALUE = 1 << 7;

export const SCPI_ENUM_INDEX_NONE = 0xffff;

export const SCPI_DEFAULT_TIMEOUT_MS = 1000;

// values are scpi_unit_t from libscpi (types.h)
export const SCPI_UNITS = [
    { id: "none", label: "None", value: 0, cName: "NONE" },
    { id: "volt", label: "Volt (V)", value: 1, cName: "VOLT" },
    { id: "amper", label: "Ampere (A)", value: 2, cName: "AMPER" },
    { id: "ohm", label: "Ohm", value: 3, cName: "OHM" },
    { id: "hertz", label: "Hertz (Hz)", value: 4, cName: "HERTZ" },
    { id: "celsius", label: "Celsius", value: 5, cName: "CELSIUS" },
    { id: "second", label: "Second (s)", value: 6, cName: "SECOND" },
    { id: "farad", label: "Farad (F)", value: 17, cName: "FARAD" },
    { id: "siemens", label: "Siemens (S)", value: 19, cName: "SIEMENS" },
    { id: "joule", label: "Joule (J)", value: 21, cName: "JOULE" },
    { id: "watt", label: "Watt (W)", value: 37, cName: "WATT" },
    { id: "dbm", label: "dBm", value: 38, cName: "DBM" },
    { id: "decibel", label: "Decibel (dB)", value: 45, cName: "DECIBEL" }
];

// bit n of the special values mask is scpi_special_number_t n from libscpi
export const SCPI_SPECIAL_VALUES = [
    { id: "MIN", value: 1 },
    { id: "MAX", value: 2 },
    { id: "DEF", value: 3 },
    { id: "UP", value: 4 },
    { id: "DOWN", value: 5 },
    { id: "NAN", value: 6 },
    { id: "INF", value: 7 },
    { id: "NINF", value: 8 },
    { id: "AUTO", value: 9 }
];

export type ScpiAddressingKind =
    | "auto"
    | "bb3"
    | "channel-list-param"
    | "power-channel-param"
    | "power-channel-suffix"
    | "slot-suffix"
    | "selected"
    | "module";

export const SCPI_ADDRESSING_KINDS: {
    id: ScpiAddressingKind;
    label: string;
    value: number;
}[] = [
    { id: "auto", label: "Auto (inferred)", value: -1 },
    { id: "bb3", label: "BB3+ only", value: 0 },
    { id: "channel-list-param", label: "Channel list parameter", value: 1 },
    { id: "power-channel-param", label: "Power channel parameter", value: 2 },
    { id: "power-channel-suffix", label: "Power channel header suffix", value: 3 },
    { id: "slot-suffix", label: "Slot header suffix", value: 4 },
    { id: "selected", label: "Selected channel", value: 5 },
    { id: "module", label: "Module", value: 6 }
];

// The runtime commands (bb3_runtime_command_t in bb3-protocol.h): the module
// runtime answers them and BB3+ sends them with fixed command ids, so a module
// project doesn't define them.
export const BB3_RUNTIME_COMMAND_HEADERS = [
    "SYSTem:CHANnel:CATalog?",
    "SYSTem:SNO?",
    "*STB?",
    "STATus:INSTrument:ISUMmary?",
    "SYSTem:EVENt[:NEXT]?",
    "INITiate[:IMMediate]",
    "*TRG",
    "ABORt",
    "TRIGger:STATe?",
    "*RST"
];

// The header with each choice of its optional parts, e.g. "SYSTem:EVENt?" and
// "SYSTem:EVENt:NEXT?" for "SYSTem:EVENt[:NEXT]?".
function expandScpiOptionalParts(header: string): string[] {
    const open = header.indexOf("[");
    if (open == -1) {
        return [header];
    }

    let close = -1;
    let depth = 0;
    for (let i = open; i < header.length; i++) {
        if (header[i] == "[") {
            depth++;
        } else if (header[i] == "]" && --depth == 0) {
            close = i;
            break;
        }
    }
    if (close == -1) {
        return [header.replace(/\[/g, "")];
    }

    const before = header.substring(0, open);
    const inside = header.substring(open + 1, close);
    const after = header.substring(close + 1);
    return [
        ...expandScpiOptionalParts(before + after),
        ...expandScpiOptionalParts(before + inside + after)
    ];
}

// The short forms of a header without the suffixes, one for each choice of
// its optional parts, e.g. "SYST:EVEN?" and "SYST:EVEN:NEXT?" for
// "SYSTem:EVENt[:NEXT]?".
export function getScpiShortForms(header: string) {
    return [
        ...new Set(
            expandScpiOptionalParts(header.trim()).map(form =>
                form
                    .replace(/<n>|#/g, "")
                    .replace(/[a-z0-9]/g, "")
                    .replace(/^:/, "")
                    .toUpperCase()
            )
        )
    ];
}

// the runtime command header the command header is, undefined if none
export function findBB3RuntimeCommandHeader(header: string) {
    const forms = getScpiShortForms(header);
    return BB3_RUNTIME_COMMAND_HEADERS.find(runtimeHeader =>
        getScpiShortForms(runtimeHeader).some(form => forms.includes(form))
    );
}

// The enums of the commands BB3+ itself sends (its trigger settings, its
// function generator and its list editor). BB3+ knows a member by the short
// form of its name (TRIGGER_MODE_MNEMONICS and TRIGGER_ON_LIST_STOP_MNEMONICS
// in power_channels.h, WAVEFORM_MNEMONICS and SOURCE_FUNCTIONS in
// function_generator.cpp of BB3+). The values of the members are the ones of
// cType in bb3-protocol.h, which the module runtime uses; an enum without a
// cType has the values the module chooses. The enum of a module has the
// members the module supports. headers: the short forms of the commands, the
// query is the same with '?'.
export interface BB3StandardEnum {
    cType?: string;
    headers: string[];
    members: { name: string; value?: number }[];
}

export const BB3_STANDARD_ENUMS: BB3StandardEnum[] = [
    {
        cType: "bb3_trigger_mode_t",
        headers: ["VOLT:MODE", "CURR:MODE", "SOUR:DIG:MODE"],
        members: [
            { name: "FIX", value: 0 },
            { name: "LIST", value: 1 },
            { name: "STEP", value: 2 },
            { name: "FUNC", value: 3 }
        ]
    },
    {
        cType: "bb3_list_stop_t",
        headers: ["TRIG:EXIT:COND"],
        members: [
            { name: "OFF", value: 0 },
            { name: "FIRS", value: 1 },
            { name: "LAST", value: 2 },
            { name: "STAN", value: 3 }
        ]
    },
    {
        cType: "bb3_waveform_shape_t",
        headers: [
            "VOLT:FUNC:SHAP",
            "CURR:FUNC:SHAP",
            "SOUR:DIG:FUNC:SHAP"
        ],
        members: [
            { name: "NONE", value: 0 },
            { name: "DC", value: 1 },
            { name: "SIN", value: 2 },
            { name: "HALF", value: 3 },
            { name: "FULL", value: 4 },
            { name: "TRI", value: 5 },
            { name: "SQU", value: 6 },
            { name: "PULS", value: 7 },
            { name: "SAWT", value: 8 },
            { name: "ARB", value: 9 }
        ]
    },
    {
        headers: ["SOUR:FUNC"],
        members: [{ name: "VOLT" }, { name: "CURR" }]
    }
];

// the standard enum of the command or of its query, undefined if none
export function findBB3StandardEnum(header: string) {
    const forms = getScpiShortForms(header.trim().replace(/\?$/, ""));
    return BB3_STANDARD_ENUMS.find(standardEnum =>
        standardEnum.headers.some(standardHeader =>
            forms.includes(standardHeader)
        )
    );
}

// the member of the standard enum BB3+ takes the member of a module enum for
// (its short or its long form, as BB3+ matches a mnemonic), undefined if none
export function findBB3StandardEnumMember(
    standardEnum: BB3StandardEnum,
    memberName: string
) {
    const longForm = memberName.trim().toUpperCase();
    const shortForm = memberName.trim().replace(/[a-z]/g, "");
    return standardEnum.members.find(
        member => member.name == shortForm || member.name == longForm
    );
}

const CHANNEL_ENUMS = ["Channel", "ChannelWithAll"];

////////////////////////////////////////////////////////////////////////////////

// libscpi form of the command pattern: '[<n>]' and '<n>' become '#'
export function getScpiCommandPattern(command: ScpiCommand) {
    return command.name
        .trim()
        .replace(/\[\<n\>\]/g, "<n>")
        .replace(/\<n\>/g, "#");
}

export function getScpiCommandNumSuffixes(command: ScpiCommand) {
    return (getScpiCommandPattern(command).match(/#/g) || []).length;
}

function normalizeTypeName(type: string | undefined) {
    // legacy "numeric" type is NR3
    return type == "numeric" ? "nr3" : type;
}

function getTypes(types: (ScpiParameterType | ScpiResponseType)[] | undefined) {
    return (types || []).filter(type => !!normalizeTypeName(type.type));
}

function typeToWireType(
    type: ScpiParameterType | ScpiResponseType,
    hasSpecialValues: boolean
) {
    switch (normalizeTypeName(type.type)) {
        case "nr1":
            return hasSpecialValues
                ? SCPI_WIRE_TYPE_NUMBER
                : SCPI_WIRE_TYPE_INT32;
        case "nr2":
        case "nr3":
            return SCPI_WIRE_TYPE_NUMBER;
        case "boolean":
            return SCPI_WIRE_TYPE_BOOL;
        case "discrete":
            return SCPI_WIRE_TYPE_CHOICE;
        case "quoted-string":
        case "list-of-quoted-string":
            return SCPI_WIRE_TYPE_STRING;
        case "data-block":
        case "non-standard-data-block":
            return SCPI_WIRE_TYPE_BLOCK;
        case "channel-list":
            return SCPI_WIRE_TYPE_CHANNEL_LIST;
        case "any":
        case "arbitrary-ascii":
            return SCPI_WIRE_TYPE_RAW;
    }
    return SCPI_WIRE_TYPE_NONE;
}

export function getWireTypeMask(
    types: (ScpiParameterType | ScpiResponseType)[] | undefined,
    hasSpecialValues: boolean
) {
    let mask = 0;
    for (const type of getTypes(types)) {
        const wireType = typeToWireType(type, hasSpecialValues);
        if (wireType != SCPI_WIRE_TYPE_NONE) {
            mask |= 1 << wireType;
        }
    }
    return mask;
}

export function getEnumeration(
    types: (ScpiParameterType | ScpiResponseType)[] | undefined
) {
    const discrete = getTypes(types).find(type => type.type == "discrete");
    return discrete ? discrete.enumeration : undefined;
}

export function getEnumIndex(enums: ScpiEnum[], enumName: string | undefined) {
    if (!enumName) {
        return SCPI_ENUM_INDEX_NONE;
    }
    const index = enums.findIndex(scpiEnum => scpiEnum.name == enumName);
    return index != -1 ? index : SCPI_ENUM_INDEX_NONE;
}

export function getUnitValue(unit: string | undefined) {
    const scpiUnit = SCPI_UNITS.find(scpiUnit => scpiUnit.id == unit);
    return scpiUnit ? scpiUnit.value : 0;
}

export function parseSpecialValues(specialValues: string | undefined) {
    const result: string[] = [];
    const invalid: string[] = [];
    for (const item of (specialValues || "").split(",")) {
        const value = item.trim().toUpperCase();
        if (!value) {
            continue;
        }
        if (SCPI_SPECIAL_VALUES.find(special => special.id == value)) {
            if (result.indexOf(value) == -1) {
                result.push(value);
            }
        } else {
            invalid.push(item.trim());
        }
    }
    return { result, invalid };
}

export function getSpecialValuesMask(specialValues: string | undefined) {
    let mask = 0;
    for (const value of parseSpecialValues(specialValues).result) {
        const special = SCPI_SPECIAL_VALUES.find(
            special => special.id == value
        )!;
        mask |= 1 << special.value;
    }
    return mask;
}

////////////////////////////////////////////////////////////////////////////////

export interface ScpiResponseItemInfo {
    name: string;
    types: ScpiResponseType[];
    unit?: string;
    repeat?: "once" | "list";
}

// Response items: explicit items list or, as the one item shorthand, the
// response type. Empty list means no response.
export function getScpiResponseItems(
    command: ScpiCommand
): ScpiResponseItemInfo[] {
    const response = command.response;
    if (!response) {
        return [];
    }

    if (response.items && response.items.length > 0) {
        return response.items.map(item => ({
            name: item.name,
            types: item.type,
            unit: item.unit,
            repeat: item.repeat
        }));
    }

    const types = getTypes(response.type) as ScpiResponseType[];
    if (types.length == 0) {
        return [];
    }

    return [
        {
            name: "result",
            types,
            unit: response.unit,
            repeat: types.find(type => type.type == "list-of-quoted-string")
                ? "list"
                : response.repeat
        }
    ];
}

////////////////////////////////////////////////////////////////////////////////

export interface ScpiAddressingInfo {
    kind: Exclude<ScpiAddressingKind, "auto">;
    // parameter index or header suffix index, depends on kind
    index: number;
}

function isChannelEnumParameter(parameter: ScpiParameter) {
    const enumeration = getEnumeration(parameter.type);
    return !!enumeration && CHANNEL_ENUMS.indexOf(enumeration) != -1;
}

function isChannelListParameter(parameter: ScpiParameter) {
    return getTypes(parameter.type).some(
        type => type.type == "channel-list"
    );
}

// Default addressing rule when it is not set in the project
export function inferScpiAddressing(command: ScpiCommand): ScpiAddressingInfo {
    const parameters = command.parameters || [];

    let index = parameters.findIndex(isChannelListParameter);
    if (index != -1) {
        return { kind: "channel-list-param", index };
    }

    index = parameters.findIndex(isChannelEnumParameter);
    if (index != -1) {
        return { kind: "power-channel-param", index };
    }

    if (getScpiCommandNumSuffixes(command) > 0) {
        return { kind: "power-channel-suffix", index: 0 };
    }

    return { kind: "selected", index: 0 };
}

export function getScpiAddressing(command: ScpiCommand): ScpiAddressingInfo {
    const addressing = command.addressing;
    if (!addressing || !addressing.kind || addressing.kind == "auto") {
        return inferScpiAddressing(command);
    }

    let index = 0;
    if (
        addressing.kind == "channel-list-param" ||
        addressing.kind == "power-channel-param"
    ) {
        index = (command.parameters || []).findIndex(
            parameter => parameter.name == addressing.parameter
        );
    } else if (
        addressing.kind == "power-channel-suffix" ||
        addressing.kind == "slot-suffix"
    ) {
        index = addressing.suffixIndex || 0;
    }

    return { kind: addressing.kind, index };
}

export function getScpiAddressingKindValue(kind: ScpiAddressingKind) {
    return SCPI_ADDRESSING_KINDS.find(item => item.id == kind)!.value;
}

export function getScpiAddressingLabel(addressing: ScpiAddressingInfo) {
    const label = SCPI_ADDRESSING_KINDS.find(
        item => item.id == addressing.kind
    )!.label;
    if (
        addressing.kind == "channel-list-param" ||
        addressing.kind == "power-channel-param"
    ) {
        return `${label} #${addressing.index + 1}`;
    }
    if (
        addressing.kind == "power-channel-suffix" ||
        addressing.kind == "slot-suffix"
    ) {
        return `${label} #${addressing.index + 1}`;
    }
    return label;
}

////////////////////////////////////////////////////////////////////////////////

// Commands forwarded to the module, in the order written to the metadata:
// the index in this list is the command id on the wire.
export function getBB3ModuleScpiCommands(project: Project) {
    const commands: ScpiCommand[] = [];
    if (project.scpi) {
        for (const subsystem of project.scpi.subsystems) {
            for (const command of subsystem.commands) {
                if (getScpiAddressing(command).kind != "bb3") {
                    commands.push(command);
                }
            }
        }
    }
    return commands;
}

export function getBB3ModuleScpiEnums(project: Project): ScpiEnum[] {
    return project.scpi ? project.scpi.enums : [];
}

////////////////////////////////////////////////////////////////////////////////
// The names of the SCPI enums in the generated C (build/bb3-module-scpi.ts).

// The words of a project name as the words of a C name in lower case, e.g.
// "digital_range" for "DigitalRange" and "current_0_5_a" for
// "Current [0 - 5 A]".
export function getBB3ModuleCWords(name: string) {
    return name
        .trim()
        .replace(/([a-z\d])([A-Z])/g, "$1_$2")
        .replace(/[^A-Za-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .toLowerCase();
}

// an enum: scpi_<enum>_t
export function getBB3ModuleScpiEnumTypeName(scpiEnum: ScpiEnum) {
    return `scpi_${getBB3ModuleCWords(scpiEnum.name)}_t`;
}

// A member: SCPI_<ENUM>_<MEMBER>, with the long form of the member, e.g.
// SCPI_DIGITAL_RANGE_HIGH and SCPI_TRIGGER_MODE_FUNCGEN ("FUNCgen").
export function getBB3ModuleScpiEnumMemberName(
    scpiEnum: ScpiEnum,
    member: ScpiEnumMember
) {
    return `SCPI_${getBB3ModuleCWords(scpiEnum.name)}_${(member.name || "")
        .trim()
        .replace(/[^A-Za-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")}`.toUpperCase();
}

// the value of a member, undefined if it is not an integer
export function getBB3ModuleScpiEnumMemberValue(member: ScpiEnumMember) {
    const text = (member.value || "").trim();
    return /^[+-]?\d+$/.test(text) ? parseInt(text, 10) : undefined;
}

// The enums the generated C declares: the ones with members that all have an
// integer value (the project check reports the others where they are used).
export function getBB3ModuleScpiCEnums(project: Project) {
    return getBB3ModuleScpiEnums(project).filter(
        scpiEnum =>
            scpiEnum.members.length > 0 &&
            scpiEnum.members.every(
                member => getBB3ModuleScpiEnumMemberValue(member) != undefined
            )
    );
}
