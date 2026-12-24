import { makeObservable, observable } from "mobx";
import { keepAliveComputed } from "project-editor/core/keep-alive";
import React from "react";

import {
    ClassInfo,
    EezObject,
    IMessage,
    MessageType,
    PropertyType,
    registerClass
} from "project-editor/core/object";
import {
    Message,
    propertyInvalidValueMessage,
    propertyNotSetMessage
} from "project-editor/store";
import type { ProjectEditorFeature } from "project-editor/store/features";
import { DataBuffer } from "project-editor/build/data-buffer";
import { ProjectEditor } from "project-editor/project-editor-interface";
import {
    BB3_MODULE_FIELD_TYPES,
    isBB3ModuleFieldFloatType,
    isIntegerType,
    type ValueType
} from "project-editor/features/variable/value-type";
import { getValueType } from "project-editor/build/values";
import {
    type BB3ModuleField,
    getBB3ModuleFieldCNames,
    getBB3ModuleFieldsOfVariable
} from "project-editor/features/variable/bb3-module-field-groups";
import {
    BB3_MODULE_FIELD_MAX_BITS,
    hasBB3ModuleFieldChannel,
    getBB3ModuleFieldProductFields,
    getBB3ModuleFieldTrackingRoleValue,
    getBB3ModuleFieldUnitValue,
    isBB3ModuleField,
    isBB3ModuleFieldProduct,
    isBB3ModuleFieldSampled,
    isBB3ModuleFieldTrace
} from "project-editor/features/variable/bb3-module-field-unit";
import {
    getBB3ModuleActionCName,
    getBB3ModuleActions,
    isBB3ModuleActionNameValid
} from "project-editor/features/action/bb3-module-action";
import {
    SCPI_COMMAND_FLAG_QUERY,
    SCPI_COMMAND_FLAG_APPLY_ON_SYNC,
    SCPI_COMMAND_FLAG_TRACKING_GROUP,
    SCPI_COMMAND_FLAG_TRACKING_REFUSED,
    BB3_MODULE_FIELD_FLAG_PERSISTENT,
    BB3_MODULE_FIELD_FLAG_SAMPLED,
    BB3_MODULE_FIELD_FLAG_COUPLING_FROM_LEADER,
    BB3_MODULE_FIELD_FLAG_COUPLING_FROM_FOLLOWER,
    BB3_MODULE_FIELD_FLAG_TRACE,
    BB3_MODULE_FIELD_FLAG_SET_VALUE,
    SCPI_DEFAULT_TIMEOUT_MS,
    SCPI_PARAM_FLAG_CALIBRATION_PASSWORD,
    SCPI_PARAM_FLAG_LIST,
    SCPI_PARAM_FLAG_OPTIONAL,
    SCPI_RESPONSE_ITEM_FLAG_LIST,
    getEnumIndex,
    getEnumeration,
    getBB3ModuleScpiCEnums,
    getBB3ModuleScpiCommands,
    getBB3ModuleScpiEnumMemberName,
    getBB3ModuleScpiEnumTypeName,
    getBB3ModuleScpiEnums,
    getScpiAddressing,
    getScpiAddressingKindValue,
    getScpiCommandPattern,
    getScpiResponseItems,
    getSpecialValuesMask,
    getUnitValue,
    getWireTypeMask
} from "project-editor/features/scpi/scpi-wire";

import {
    BB3ModuleHistoryRule,
    getBB3ModuleHistoryRuleFields
} from "project-editor/features/bb3-module-metadata/history-rule";
import { getBB3ModulePageContractMessages } from "project-editor/features/bb3-module-metadata/bb3-module-contract";

const DEFAULT_SCPI_MAX_MESSAGE_SIZE = 1024;

const BB3_MODULE_METADATA_ICON = (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path
            fill="currentColor"
            d="M9 2a1 1 0 0 1 1 1v1h4V3a1 1 0 1 1 2 0v1h.5A2.5 2.5 0 0 1 19 6.5V7h1a1 1 0 1 1 0 2h-1v2h1a1 1 0 1 1 0 2h-1v2h1a1 1 0 1 1 0 2h-1v.5a2.5 2.5 0 0 1-2.5 2.5H16v1a1 1 0 1 1-2 0v-1h-4v1a1 1 0 1 1-2 0v-1h-.5A2.5 2.5 0 0 1 5 17.5V17H4a1 1 0 1 1 0-2h1v-2H4a1 1 0 1 1 0-2h1V9H4a1 1 0 1 1 0-2h1v-.5A2.5 2.5 0 0 1 7.5 4H8V3a1 1 0 0 1 1-1Zm-1.5 4A0.5 0.5 0 0 0 7 6.5v11a0.5 0.5 0 0 0 0.5.5h9a0.5 0.5 0 0 0 0.5-0.5v-11a0.5 0.5 0 0 0-0.5-0.5h-9Z"
        />
    </svg>
);

////////////////////////////////////////////////////////////////////////////////

export class BB3ModuleMetadata extends EezObject {
    moduleName: string;
    moduleBrand: string;
    moduleType: string;
    moduleRevision: string;
    firmwareVersion: string;
    scpiMaxMessageSize: number;
    // name of the float BB3 module field with the seconds per sample of the slot YT
    // graphs (e.g. yt_view_rate), BB3+ requests the sampled fields at
    // that period
    ytRateField: string | undefined;
    // the coupling types (INSTrument:COUPle:TRACking) the module supports,
    // BB3_COUPLING_FLAG_... in bb3-protocol.h
    couplingCommonGround: boolean;
    couplingSplitRails: boolean;
    couplingParallel: boolean;
    couplingSeries: boolean;
    // the rules BB3+ records the detail of the history by, until the user
    // changes them
    historyRules: BB3ModuleHistoryRule[] | undefined;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "moduleName",
                type: PropertyType.String
            },
            {
                name: "moduleBrand",
                type: PropertyType.String
            },
            {
                name: "moduleType",
                type: PropertyType.String,
                monospaceFont: true
            },
            {
                name: "moduleRevision",
                type: PropertyType.String,
                monospaceFont: true
            },
            {
                name: "firmwareVersion",
                type: PropertyType.String,
                monospaceFont: true
            },
            {
                name: "scpiMaxMessageSize",
                displayName: "SCPI max. message size (bytes)",
                type: PropertyType.Number
            },
            {
                name: "ytRateField",
                displayName: "YT rate field",
                type: PropertyType.Enum,
                enumItems: (object: BB3ModuleMetadata) =>
                    object.bb3ModuleFields
                        .filter(variable => variable.type == "float")
                        .map(variable => ({ id: variable.name }))
            },
            {
                name: "couplingCommonGround",
                displayName: "Coupling: common ground",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            {
                name: "couplingSplitRails",
                displayName: "Coupling: split rails",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            {
                name: "couplingParallel",
                displayName: "Coupling: parallel",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            {
                name: "couplingSeries",
                displayName: "Coupling: series",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            {
                name: "historyRules",
                displayName: "History rules",
                type: PropertyType.Array,
                typeClass: BB3ModuleHistoryRule,
                isOptional: true,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: []
            }
        ],
        defaultValue: {
            scpiMaxMessageSize: DEFAULT_SCPI_MAX_MESSAGE_SIZE
        },
        icon: BB3_MODULE_METADATA_ICON,
        check: (object: BB3ModuleMetadata, messages: IMessage[]) => {
            if (!object.moduleName) {
                messages.push(propertyNotSetMessage(object, "moduleName"));
            }

            if (!object.moduleBrand) {
                messages.push(propertyNotSetMessage(object, "moduleBrand"));
            }

            if (!isValidHex(object.moduleType, 16)) {
                messages.push(
                    propertyInvalidValueMessage(object, "moduleType")
                );
            }

            if (!isValidHex(object.moduleRevision, 16)) {
                messages.push(
                    propertyInvalidValueMessage(object, "moduleRevision")
                );
            }

            if (!isValidHex(object.firmwareVersion, 16)) {
                messages.push(
                    propertyInvalidValueMessage(object, "firmwareVersion")
                );
            }

            if (
                object.scpiMaxMessageSize != undefined &&
                (object.scpiMaxMessageSize < 64 ||
                    object.scpiMaxMessageSize > 65535)
            ) {
                messages.push(
                    propertyInvalidValueMessage(object, "scpiMaxMessageSize")
                );
            }

            if (object.ytRateField) {
                const ytRateField = object.bb3ModuleFields.find(
                    variable => variable.name == object.ytRateField
                );
                if (!ytRateField || ytRateField.type != "float") {
                    messages.push(
                        propertyInvalidValueMessage(object, "ytRateField")
                    );
                }
            }

            const project = ProjectEditor.getProject(object);
            const actions = getBB3ModuleActions(project);
            for (const action of actions) {
                if (!isBB3ModuleActionNameValid(action)) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `The name of a module action must be a C identifier (letters, digits and _)`,
                            action
                        )
                    );
                }
            }

            messages.push(...getBB3ModulePageContractMessages(project));

            // the names the generated C declares for the fields, groups,
            // structures, enums and actions (module_fields.h), and for the
            // SCPI enums (module_scpi.h): a module source includes both
            const names = new Set<string>();
            for (const { name, object: owner } of [
                ...getBB3ModuleFieldCNames(
                    project,
                    object.bb3ModuleFieldVariables
                ),
                ...actions.map(action => ({
                    name: getBB3ModuleActionCName(action),
                    object: action
                })),
                ...getBB3ModuleScpiCEnums(project).flatMap(scpiEnum => [
                    {
                        name: getBB3ModuleScpiEnumTypeName(scpiEnum),
                        object: scpiEnum
                    },
                    ...scpiEnum.members.map(member => ({
                        name: getBB3ModuleScpiEnumMemberName(scpiEnum, member),
                        object: scpiEnum
                    }))
                ])
            ]) {
                if (names.has(name)) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `The generated C name ${name} is declared twice`,
                            owner
                        )
                    );
                }
                names.add(name);
            }
        }
    };

    constructor() {
        super();

        makeObservable(this, {
            bb3ModuleFields: keepAliveComputed(),
            bb3ModuleFieldIndexes: keepAliveComputed()
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            moduleName: observable,
            moduleBrand: observable,
            moduleType: observable,
            moduleRevision: observable,
            firmwareVersion: observable,
            scpiMaxMessageSize: observable,
            ytRateField: observable,
            couplingCommonGround: observable,
            couplingSplitRails: observable,
            couplingParallel: observable,
            couplingSeries: observable,
            historyRules: observable
        });
    }

    get moduleTypeNum() {
        return isValidHex(this.moduleType, 16)
            ? parseInt(this.moduleType, 16)
            : 0;
    }

    get moduleRevisionNum() {
        return isValidHex(this.moduleRevision, 16)
            ? parseInt(this.moduleRevision, 16)
            : 0;
    }

    get firmwareVersionNum() {
        return isValidHex(this.firmwareVersion, 16)
            ? parseInt(this.firmwareVersion, 16)
            : 0;
    }

    // the global variables with the "Module field" switch on
    get bb3ModuleFieldVariables() {
        const project = ProjectEditor.getProject(this);
        return project.variables.globalVariables.filter(globalVariable =>
            isBB3ModuleField(globalVariable)
        );
    }

    // the module fields, index is the field index (its tag on the wire): the
    // module field variables, a group flattened into its fields
    get bb3ModuleFields(): BB3ModuleField[] {
        const project = ProjectEditor.getProject(this);
        return this.bb3ModuleFieldVariables.flatMap(variable =>
            getBB3ModuleFieldsOfVariable(project, variable)
        );
    }

    get bb3ModuleFieldIndexes() {
        const indexes = new Map<string, number>();
        this.bb3ModuleFields.forEach((field, index) => {
            if (!indexes.has(field.name)) {
                indexes.set(field.name, index);
            }
        });
        return indexes;
    }

    // the index of the field with the name (a field of a group: its path), -1
    // if there is none
    getBB3ModuleFieldIndex(name: string) {
        return this.bb3ModuleFieldIndexes.get(name) ?? -1;
    }
}

registerClass("BB3ModuleMetadata", BB3ModuleMetadata);

////////////////////////////////////////////////////////////////////////////////

// The version of the module interface: the layout of the metadata and of the
// assets, and the records of the frames (modules/interface/bb3-protocol.h of
// BB3+). BB3+ starts a module only if it is the number BB3+ knows
// (MODULE_METADATA_VERSION in bb3/module/module-metadata.h): add one when one
// of them changes.
export const BB3_MODULE_METADATA_VERSION = 10;

// the color of a field without one (TRANSPARENT_COLOR_INDEX of eez-framework)
const BB3_MODULE_FIELD_NO_COLOR = 0xffff;

// productFields of a field that is not a product (MODULE_FIELD_NO_PRODUCT)
const BB3_MODULE_FIELD_NO_PRODUCT = 0xffff;

// size of the field value on the wire and in the BB3+ copy, 0 for a type
// that is not supported (the project check reports it)
function getBB3ModuleFieldSize(variable: BB3ModuleField) {
    const bb3ModuleFieldType = BB3_MODULE_FIELD_TYPES[variable.type];
    return bb3ModuleFieldType ? bb3ModuleFieldType.size : 0;
}

// pageNames: names of the pages in the assets (index is page id - 1), BB3+ finds
// the module pages (slot views, settings) by name. getColorIndex: the index of
// a color in the assets (as the widgets have it).
export function writeBB3ModuleMetadata(
    metadata: BB3ModuleMetadata,
    dataBuffer: DataBuffer,
    pageNames: string[],
    getColorIndex: (color: string) => number
) {
    // the color indexes are got now: a color value that is not a theme color
    // becomes a custom color of the assets, and the colors are written before
    // the field records
    const fieldColors = metadata.bb3ModuleFields.map(variable =>
        (isBB3ModuleFieldSampled(variable) ||
            isBB3ModuleFieldProduct(variable) ||
            isBB3ModuleFieldTrace(variable)) &&
        variable.bb3ModuleFieldColor
            ? getColorIndex(variable.bb3ModuleFieldColor)
            : BB3_MODULE_FIELD_NO_COLOR
    );

    dataBuffer.writeObjectOffset(() => {
        // version
        dataBuffer.writeUint16(BB3_MODULE_METADATA_VERSION);
        // moduleType
        dataBuffer.writeUint16(metadata.moduleTypeNum);
        // moduleRevision
        dataBuffer.writeUint16(metadata.moduleRevisionNum);
        // firmwareVersion
        dataBuffer.writeUint16(metadata.firmwareVersionNum);
        // moduleName
        dataBuffer.writeStringPtr(metadata.moduleName);
        // moduleBrand
        dataBuffer.writeStringPtr(metadata.moduleBrand);

        // moduleFields
        let offset = 0;
        dataBuffer.writeArray(metadata.bb3ModuleFields, (variable, fieldIndex) => {
            const sampled = isBB3ModuleFieldSampled(variable);
            const trace = isBB3ModuleFieldTrace(variable);
            const product = isBB3ModuleFieldProduct(variable);

            // valueType
            dataBuffer.writeUint16(getValueType(variable.type as ValueType));

            // flags
            const maxSampleRate = getBB3ModuleFieldMaxSampleRate(variable);
            dataBuffer.writeUint8(
                (variable.persistent ? BB3_MODULE_FIELD_FLAG_PERSISTENT : 0) |
                    (maxSampleRate > 0 ? BB3_MODULE_FIELD_FLAG_SAMPLED : 0) |
                    (variable.bb3ModuleFieldCoupling == "leader"
                        ? BB3_MODULE_FIELD_FLAG_COUPLING_FROM_LEADER
                        : 0) |
                    (variable.bb3ModuleFieldCoupling == "follower"
                        ? BB3_MODULE_FIELD_FLAG_COUPLING_FROM_FOLLOWER
                        : 0) |
                    (trace ? BB3_MODULE_FIELD_FLAG_TRACE : 0) |
                    (variable.bb3ModuleFieldSetValue && !sampled && !trace && !product
                        ? BB3_MODULE_FIELD_FLAG_SET_VALUE
                        : 0)
            );
            // channel: the module channel of a sampled field, a product field
            // or a field with a tracking role
            dataBuffer.writeUint8(
                hasBB3ModuleFieldChannel(variable)
                    ? variable.bb3ModuleFieldChannel ?? 0
                    : 0
            );

            // offset
            dataBuffer.writeUint32(offset);

            // size
            const size = getBB3ModuleFieldSize(variable);
            dataBuffer.writeUint32(size);

            // name
            dataBuffer.writeStringPtr(variable.name);
            // label: the name of a sampled or product field in BB3+ and in its
            // views, empty for the other fields
            dataBuffer.writeStringPtr(sampled || product ? variable.bb3ModuleFieldLabel ?? "" : "");

            // unit
            dataBuffer.writeUint16(getBB3ModuleFieldUnitValue(variable.bb3ModuleFieldUnit));
            // trackingRole (BB3_TRACKING_ROLE_...)
            dataBuffer.writeUint8(
                getBB3ModuleFieldTrackingRoleValue(variable.bb3ModuleFieldTrackingRole)
            );
            // bits: the number of bits of a sampled bit field (an integer
            // field), 0 for the other fields
            dataBuffer.writeUint8(
                sampled && isIntegerType(variable.type)
                    ? variable.bb3ModuleFieldBits ?? BB3_MODULE_FIELD_MAX_BITS
                    : 0
            );

            // maxSampleRate
            dataBuffer.writeFloat(maxSampleRate);

            // resolution: the smallest step of a float field in its unit, 0 if
            // not set (BB3+ shows the values with the decimals of it)
            const resolution =
                isBB3ModuleFieldFloatType(variable.type) &&
                variable.bb3ModuleFieldResolution != undefined &&
                variable.bb3ModuleFieldResolution > 0
                    ? variable.bb3ModuleFieldResolution
                    : 0;
            dataBuffer.writeFloat(resolution);

            // color: the color of a sampled field, a product field or a
            // trace, the index in the assets as the widgets have it
            dataBuffer.writeUint16(fieldColors[fieldIndex]);
            // tracePoints: the number of points of a trace, 0 for the other
            // fields
            dataBuffer.writeUint16(
                trace ? variable.bb3ModuleFieldTracePoints ?? 0 : 0
            );
            // productFields: the indexes of the two fields of a product field
            const names = product
                ? getBB3ModuleFieldProductFields(variable.bb3ModuleFieldProduct)
                : undefined;
            for (let i = 0; i < 2; i++) {
                const index = names
                    ? metadata.getBB3ModuleFieldIndex(names[i])
                    : -1;
                dataBuffer.writeUint16(
                    index >= 0 ? index : BB3_MODULE_FIELD_NO_PRODUCT
                );
            }

            offset += size;
        })

        writeScpiMetadata(metadata, dataBuffer);

        // pageNames
        dataBuffer.writeArray(pageNames, pageName => {
            dataBuffer.writeString(pageName);
        });

        // ytRateField
        dataBuffer.writeStringPtr(metadata.ytRateField || "");

        // couplingFlags (BB3_COUPLING_FLAG_...)
        const BB3_COUPLING_FLAG_COMMON_GROUND = 1 << 0;
        const BB3_COUPLING_FLAG_SPLIT_RAILS = 1 << 1;
        const BB3_COUPLING_FLAG_PARALLEL = 1 << 2;
        const BB3_COUPLING_FLAG_SERIES = 1 << 3;
        dataBuffer.writeUint32(
            (metadata.couplingCommonGround ? BB3_COUPLING_FLAG_COMMON_GROUND : 0) |
                (metadata.couplingSplitRails ? BB3_COUPLING_FLAG_SPLIT_RAILS : 0) |
                (metadata.couplingParallel ? BB3_COUPLING_FLAG_PARALLEL : 0) |
                (metadata.couplingSeries ? BB3_COUPLING_FLAG_SERIES : 0)
        );

        // actionNames: the names of the module actions, index is the action
        // id
        dataBuffer.writeArray(
            getBB3ModuleActions(ProjectEditor.getProject(metadata)),
            action => {
                dataBuffer.writeString(action.name);
            }
        );

        // historyRules
        dataBuffer.writeArray(metadata.historyRules ?? [], rule => {
            // name
            dataBuffer.writeStringPtr(rule.name);
            // fields
            dataBuffer.writeStringPtr(
                getBB3ModuleHistoryRuleFields(rule.fields).join(",")
            );
            // condition
            dataBuffer.writeStringPtr(rule.condition ?? "");
            // period, before, after, keep (seconds)
            dataBuffer.writeFloat(rule.period ?? 0);
            dataBuffer.writeFloat(rule.before ?? 0);
            dataBuffer.writeFloat(rule.after ?? 0);
            dataBuffer.writeFloat(rule.keep ?? 0);
        });
    });
}

// samples per second, 0 if the field is not sampled
function getBB3ModuleFieldMaxSampleRate(variable: BB3ModuleField) {
    return isBB3ModuleFieldSampled(variable)
        ? variable.bb3ModuleFieldMaxSampleRate!
        : 0;
}

function writeScpiMetadata(metadata: BB3ModuleMetadata, dataBuffer: DataBuffer) {
    const project = ProjectEditor.getProject(metadata);
    const commands = getBB3ModuleScpiCommands(project);
    const enums = getBB3ModuleScpiEnums(project);

    // scpiMaxMessageSize
    dataBuffer.writeUint32(
        metadata.scpiMaxMessageSize || DEFAULT_SCPI_MAX_MESSAGE_SIZE
    );

    // scpiCommands, index is the command id on the wire
    dataBuffer.writeArray(commands, command => {
        // pattern
        dataBuffer.writeStringPtr(getScpiCommandPattern(command));
        // flags
        dataBuffer.writeUint16(
            (command.isQuery ? SCPI_COMMAND_FLAG_QUERY : 0) |
                (command.applyOnSync ? SCPI_COMMAND_FLAG_APPLY_ON_SYNC : 0) |
                (!command.isQuery && command.tracking == "group"
                    ? SCPI_COMMAND_FLAG_TRACKING_GROUP
                    : 0) |
                (!command.isQuery && command.tracking == "refused"
                    ? SCPI_COMMAND_FLAG_TRACKING_REFUSED
                    : 0)
        );
        // timeoutMs
        dataBuffer.writeUint16(command.timeoutMs || SCPI_DEFAULT_TIMEOUT_MS);

        // addressing
        const addressing = getScpiAddressing(command);
        dataBuffer.writeUint8(getScpiAddressingKindValue(addressing.kind));
        dataBuffer.writeUint8(addressing.index);
        dataBuffer.writeUint16(0); // reserved

        // params
        dataBuffer.writeArray(command.parameters || [], parameter => {
            const specialMask = getSpecialValuesMask(parameter.specialValues);
            // wireTypeMask
            dataBuffer.writeUint16(
                getWireTypeMask(parameter.type, specialMask != 0)
            );
            // flags
            dataBuffer.writeUint16(
                (parameter.isOptional ? SCPI_PARAM_FLAG_OPTIONAL : 0) |
                    (parameter.repeat == "list" ? SCPI_PARAM_FLAG_LIST : 0) |
                    (parameter.isCalibrationPassword
                        ? SCPI_PARAM_FLAG_CALIBRATION_PASSWORD
                        : 0)
            );
            // unit
            dataBuffer.writeUint16(getUnitValue(parameter.unit));
            // specialMask
            dataBuffer.writeUint16(specialMask);
            // enumIndex
            dataBuffer.writeUint16(
                getEnumIndex(enums, getEnumeration(parameter.type))
            );
            // reserved
            dataBuffer.writeUint16(0);
        });

        // response
        dataBuffer.writeArray(getScpiResponseItems(command), item => {
            // wireTypeMask
            dataBuffer.writeUint16(getWireTypeMask(item.types, false));
            // flags
            dataBuffer.writeUint16(
                item.repeat == "list" ? SCPI_RESPONSE_ITEM_FLAG_LIST : 0
            );
            // unit
            dataBuffer.writeUint16(getUnitValue(item.unit));
            // enumIndex
            dataBuffer.writeUint16(
                getEnumIndex(enums, getEnumeration(item.types))
            );
        });
    });

    // scpiEnums
    dataBuffer.writeArray(enums, scpiEnum => {
        // members
        dataBuffer.writeArray(scpiEnum.members, member => {
            // name
            dataBuffer.writeStringPtr(member.name);
            // value
            dataBuffer.writeInt32(parseInt(member.value) || 0);
        });
    });
}

////////////////////////////////////////////////////////////////////////////////

function isValidHex(value: string | undefined, numBits: number) {
    if (!value) {
        return false;
    }

    if (!/^[0-9a-fA-F]+$/.test(value)) {
        return false;
    }

    return parseInt(value, 16) <= Math.pow(2, numBits) - 1;
}

////////////////////////////////////////////////////////////////////////////////

const feature: ProjectEditorFeature = {
    name: "eezstudio-project-feature-bb3-module-metadata",
    version: "0.1.0",
    description: "BB3+ module metadata",
    author: "EEZ",
    authorLogo: "../eez-studio-ui/_images/eez_logo.png",
    displayName: "BB3+ Module Metadata",
    mandatory: false,
    key: "bb3ModuleMetadata",
    type: PropertyType.Object,
    typeClass: BB3ModuleMetadata,
    icon: BB3_MODULE_METADATA_ICON,
    create: () => ({})
};

export default feature;
