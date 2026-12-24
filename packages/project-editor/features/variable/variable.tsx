import { clipboard } from "electron";
import React from "react";
import {
    computed,
    action,
    observable,
    runInAction,
    toJS,
    makeObservable
} from "mobx";
import { keepAliveComputed } from "project-editor/core/keep-alive";

import { validators } from "eez-studio-shared/validation";
import { validators as validatorsRenderer } from "eez-studio-shared/validation-renderer";

import { showGenericDialog } from "eez-studio-ui/generic-dialog";

import {
    ClassInfo,
    registerClass,
    IEezObject,
    EezObject,
    PropertyType,
    MessageType,
    IMessage,
    PropertyInfo,
    getProperty,
    PropertyProps,
    isPropertyDisabled,
    getParent,
    type IPropertyGridGroupDefinition
} from "project-editor/core/object";
import { makeTagsProperty } from "project-editor/core/tags";
import {
    getChildOfObject,
    Message,
    propertyNotSetMessage,
    createObject,
    findPropertyByNameInObject
} from "project-editor/store";
import {
    isDashboardProject,
    hasFlowSupport,
    isLVGLProject,
    isEezGuiLiteProject
} from "project-editor/project/project-type-traits";
import {
    Project,
    findVariableDeep,
    getAssetFullName
} from "project-editor/project/project";
import type {
    IDataContext,
    IVariable
} from "project-editor/flow/flow-interfaces";
import { getProjectStore } from "project-editor/store";
import { checkIds, isIdHidden } from "project-editor/project/ids";
import {
    evalConstantExpression,
    parseIdentifier
} from "project-editor/flow//expression";
import {
    builtInConstants,
    builtInFunctions
} from "project-editor/flow/expression/operations";
import {
    INamedExpression,
    checkNamedExpressionDefinition,
    namedExpressionSignature,
    parseNamedExpressionParameters
} from "project-editor/flow/expression/named-expression";
import {
    variableTypeProperty,
    migrateType,
    VariableTypeFieldComponent,
    isObjectType,
    isIntegerVariable,
    isEnumVariable,
    getEnumValues,
    isValueTypeOf,
    ValueType,
    getObjectVariableTypeFromType,
    SYSTEM_STRUCTURES,
    isValidType,
    getSystemEnums,
    isEnumType,
    getEnumTypeNameFromType,
    isArrayType,
    getArrayElementTypeFromType,
    isIntegerType,
    isStructType
} from "project-editor/features/variable/value-type";
import {
    FLOW_ITERATOR_INDEXES_VARIABLE,
    FLOW_ITERATOR_INDEX_VARIABLE
} from "project-editor/features/variable/defs";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { checkModuleColorProperty } from "project-editor/features/style/theme";
import { generalGroup } from "project-editor/ui-components/PropertyGrid/groups";
import { RenderVariableStatusPropertyUI } from "project-editor/features/variable/global-variable-status";
import { VARIABLE_ICON } from "project-editor/ui-components/icons";
import type { ProjectEditorFeature } from "project-editor/store/features";
import type { UserProperty } from "project-editor/flow/user-property";
import { observer } from "mobx-react";
import { ProjectContext } from "project-editor/project/context";
import { Build, getName, NamingConvention } from "project-editor/build/helper";
import { IconAction } from "eez-studio-ui/action";
import { CodeEditor } from "eez-studio-ui/code-editor";
import { Icon } from "eez-studio-ui/icon";
import {
    BB3_MODULE_FIELD_LABEL_MAX_LENGTH,
    BB3_MODULE_FIELD_MAX_BITS,
    BB3_MODULE_FIELD_TRACE_MAX_POINTS,
    BB3_MODULE_FIELD_TRACKING_ROLES,
    BB3_MODULE_FIELD_UNITS,
    getBB3ModuleFieldItemLabels,
    isBB3ModuleField,
    isBB3ModuleFieldSampledType,
    getBB3ModuleFieldProductFields,
    isBB3ModuleFieldProduct,
    isBB3ModuleFieldTrace
} from "project-editor/features/variable/bb3-module-field-unit";
import {
    BB3_MODULE_FIELD_ELEMENT_PROPERTIES,
    type BB3ModuleField,
    getBB3ModuleFieldArrayCount,
    getBB3ModuleFieldsOfVariable,
    isBB3ModuleFieldGroup,
    isBB3ModuleFieldGroupOrScalarType,
    isBB3ModuleFieldStructure,
    isBB3ModuleFieldStructureRecursive,
    isBB3ModuleFieldPropertyUnused
} from "project-editor/features/variable/bb3-module-field-groups";

import { BB3ModuleFieldValuesProperty } from "project-editor/features/variable/BB3ModuleFieldValuesProperty";

// The longest name of a module field: BB3+ keeps the module field values in
// the profiles by name and reads at most this many characters of a name.
const BB3_MODULE_FIELD_NAME_MAX_LENGTH = 99;

////////////////////////////////////////////////////////////////////////////////

function isGlobalVariable(object: IEezObject) {
    return !ProjectEditor.getFlow(object);
}

export function uniqueForVariableAndUserProperty(
    object: Variable | UserProperty,
    parent: IEezObject,
    propertyInfo?: PropertyInfo
) {
    const flow = ProjectEditor.getFlow(parent);
    if (!flow) {
        return validators.unique(object, parent);
    }

    const oldIdentifier =
        object && propertyInfo
            ? getProperty(object, propertyInfo.name)
            : undefined;

    return (object: any, ruleName: string) => {
        const newIdentifer = object[ruleName];
        if (oldIdentifier != undefined && newIdentifer == oldIdentifier) {
            return null;
        }

        const userPropertyOrLocalVariable =
            flow.userPropertiesAndLocalVariables.find(
                userPropertyOrLocalVariable =>
                    userPropertyOrLocalVariable != object &&
                    userPropertyOrLocalVariable.name === newIdentifer
            );

        if (!userPropertyOrLocalVariable) {
            return null;
        }

        if (userPropertyOrLocalVariable instanceof Variable) {
            return "Local variable with this name already exists";
        } else {
            return "User property with this name already exists";
        }
    };
}

////////////////////////////////////////////////////////////////////////////////

export const NativeVariableImplementationInfoPropertyUI = observer(
    class NativeVariableImplementationInfoPropertyUI extends React.Component<PropertyProps> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        codeEditorRef = React.createRef<CodeEditor>();

        componentDidMount() {
            this.codeEditorRef.current?.resize();
        }

        componentDidUpdate() {
            this.codeEditorRef.current?.resize();
        }

        get projectStore() {
            return ProjectEditor.getProjectStore(this.variable);
        }

        get implementationLanguage() {
            return this.projectStore.uiStateStore.implementationLanguage;
        }

        set implementationLanguage(value: string) {
            runInAction(() => {
                this.projectStore.uiStateStore.implementationLanguage = value;
            });
        }

        get hasFlowSupport() {
            return this.projectStore.projectTypeTraits.hasFlowSupport;
        }

        get variable() {
            return this.props.objects[0] as Variable;
        }

        get code() {
            const variable = this.variable;

            const variableName = getName(
                "",
                variable.name,
                NamingConvention.UnderscoreLowerCase
            );

            let nativeType;

            if (variable.type == "integer") {
                nativeType = "int32_t ";
            } else if (variable.type == "float") {
                nativeType = "float ";
            } else if (variable.type == "double") {
                nativeType = "double ";
            } else if (variable.type == "boolean") {
                nativeType = "bool ";
            } else if (variable.type == "string") {
                nativeType = "const char *";
            } else if (isEnumType(variable.type)) {
                const enumType = getEnumTypeNameFromType(variable.type);
                nativeType = `${enumType} `;
            } else {
            }

            const build = new Build();
            build.startBuild();

            if (variable.type == "string") {
                if (this.implementationLanguage == "C") {
                    build.line(`#include <string.h>`);
                } else {
                    build.line(`#include <string>`);
                }
            }

            build.line(`#include "vars.h"`);

            build.line("");

            build.line(
                `${
                    variable.type == "string"
                        ? this.implementationLanguage == "C"
                            ? "char "
                            : "std::string "
                        : nativeType
                }${variableName}${
                    variable.type == "string" &&
                    this.implementationLanguage == "C"
                        ? "[100] = { 0 }"
                        : ""
                };`
            );

            build.line("");

            build.line(
                `${
                    this.implementationLanguage == "C++" ? `extern "C" ` : ""
                }${nativeType}${"get_var_" + variableName}() {`
            );
            build.indent();
            build.line(
                `return ${variableName}${
                    variable.type == "string" &&
                    this.implementationLanguage == "C++"
                        ? ".c_str()"
                        : ""
                };`
            );
            build.unindent();
            build.line(`}`);

            build.line("");

            build.line(
                `${
                    this.implementationLanguage == "C++" ? `extern "C" ` : ""
                }void ${"set_var_" + variableName}(${nativeType}value) {`
            );
            build.indent();
            if (
                variable.type == "string" &&
                this.implementationLanguage == "C"
            ) {
                build.line(
                    `strncpy(${variableName}, value, sizeof(${variableName}) / sizeof(char));`
                );
                build.line(
                    `${variableName}[sizeof(${variableName}) / sizeof(char) - 1] = 0;`
                );
            } else {
                build.line(`${variableName} = value;`);
            }
            build.unindent();
            build.line(`}`);

            return build.result;
        }

        render() {
            const code = this.code;

            return (
                <div className="EezStudio_PropertyGrid_TipBox">
                    <div className="EezStudio_PropertyGrid_TipBox_Description">
                        <div className="EezStudio_PropertyGrid_TipBox_Header">
                            <Icon icon="material:lightbulb_outline" />
                            <span>TIP</span>
                        </div>
                        <div className="EezStudio_PropertyGrid_TipBox_DescriptionText">
                            {this.hasFlowSupport
                                ? "For native variable "
                                : "For variable "}
                            you must provide implementation of get and set
                            functions. Below is a basic implementation code for
                            such functions. You can copy and paste it into some
                            source file in your project.
                        </div>
                        <div className="EezStudio_PropertyGrid_TipBox_Toolbar">
                            <select
                                className="form-select"
                                value={this.implementationLanguage}
                                onChange={event =>
                                    (this.implementationLanguage =
                                        event.target.value)
                                }
                            >
                                <option value="C">C</option>
                                <option value="C++">C++</option>
                            </select>
                            <IconAction
                                icon="material:content_copy"
                                iconSize={20}
                                title="Copy to Clipboard"
                                onClick={() => {
                                    clipboard.writeText(code);
                                }}
                            />
                        </div>
                    </div>
                    <CodeEditor
                        ref={this.codeEditorRef}
                        mode="c_cpp"
                        value={code}
                        onChange={() => {}}
                        readOnly={true}
                        className="form-control"
                        minLines={2}
                        maxLines={50}
                    />
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// The BB3 module field properties of a global variable in a project with BB3
// module metadata, and of a member of a BB3 field structure. No position:
// after the properties without a group.
const bb3ModuleFieldPropertyGridGroup: IPropertyGridGroupDefinition = {
    id: "bb3-module-field",
    title: "BB3+ Module Field"
};

// A module field variable or a member of a BB3 field structure: the objects
// with the module field properties.
type BB3ModuleFieldObject = Variable | StructureField;

// the "Module field" switch is shown for the global variables of a project
// with BB3 module metadata
export function isBB3ModuleFieldSwitchDisabled(variable: Variable) {
    return (
        !isGlobalVariable(variable) ||
        !ProjectEditor.getProject(variable).bb3ModuleMetadata
    );
}

// the structure of a member
function getStructureOfField(field: StructureField) {
    return getParent(getParent(field)) as Structure;
}

// a member of a BB3 field structure in a project with BB3 module metadata
function isMemberOfBB3ModuleFieldStructure(field: StructureField) {
    return (
        !!ProjectEditor.getProject(field).bb3ModuleMetadata &&
        isBB3ModuleFieldStructure(getStructureOfField(field))
    );
}

// a structure or an array of a structure: the module field properties are in
// the members of the structure
function isBB3ModuleFieldStructType(type: string) {
    const elementType = isArrayType(type)
        ? getArrayElementTypeFromType(type)
        : type;
    return !!elementType && !!isStructType(elementType);
}

// the type of the fields of the object: the element type of an array
function getBB3ModuleFieldObjectType(object: BB3ModuleFieldObject) {
    return isArrayType(object.type)
        ? getArrayElementTypeFromType(object.type) ?? object.type
        : object.type;
}

// The other module field properties are shown while the switch is on, and in
// a member of a BB3 field structure. Not in a structure or an array of a
// structure (a group of the structure): its members have them.
function isBB3ModuleFieldPropertyDisabled(object: BB3ModuleFieldObject) {
    if (object instanceof StructureField) {
        return (
            !isMemberOfBB3ModuleFieldStructure(object) ||
            isBB3ModuleFieldStructType(object.type)
        );
    }
    return (
        isBB3ModuleFieldSwitchDisabled(object) ||
        !isBB3ModuleField(object) ||
        isBB3ModuleFieldStructType(object.type)
    );
}

// a module field variable that is an array (a group): its size is the
// number of elements
function isBB3ModuleFieldArray(variable: Variable) {
    return (
        !isBB3ModuleFieldSwitchDisabled(variable) &&
        isBB3ModuleField(variable) &&
        isArrayType(variable.type)
    );
}

// a module field variable of a structure or an array of a structure: the
// default values, Persistent and the other module field properties are in the
// members of the structure
function isBB3ModuleFieldStructGroup(variable: Variable) {
    return (
        !isBB3ModuleFieldSwitchDisabled(variable) &&
        isBB3ModuleField(variable) &&
        isBB3ModuleFieldStructType(variable.type)
    );
}

// Sampled: a field with a type that can be sampled, not a trace
function isBB3ModuleFieldSampledDisabled(object: BB3ModuleFieldObject) {
    return (
        isBB3ModuleFieldPropertyDisabled(object) ||
        !isBB3ModuleFieldSampledType(getBB3ModuleFieldObjectType(object)) ||
        isBB3ModuleFieldTraceOn(object)
    );
}

// the Trace switch is on in a field that can be a trace
function isBB3ModuleFieldTraceOn(object: BB3ModuleFieldObject) {
    return (
        !isBB3ModuleFieldPropertyDisabled(object) &&
        isBB3ModuleFieldTrace({
            type: getBB3ModuleFieldObjectType(object),
            bb3ModuleFieldTrace: object.bb3ModuleFieldTrace
        })
    );
}

// The module field properties, of a variable and of a member of a BB3 field
// structure (the defaults of the fields of a group); the per-field values of a
// group show the same ones. Shown as long as the object has the module field
// properties and the field uses the property (isBB3ModuleFieldPropertyUnused).
export function makeBB3ModuleFieldProperties(): PropertyInfo[] {
    const disabled = (propertyName: string) => (object: BB3ModuleFieldObject) =>
        isBB3ModuleFieldPropertyDisabled(object) ||
        isBB3ModuleFieldPropertyUnused(
            {
                type: getBB3ModuleFieldObjectType(object),
                    bb3ModuleFieldSampled: object.bb3ModuleFieldSampled,
                bb3ModuleFieldMaxSampleRate: object.bb3ModuleFieldMaxSampleRate,
                bb3ModuleFieldTrackingRole: object.bb3ModuleFieldTrackingRole,
                bb3ModuleFieldTrace: object.bb3ModuleFieldTrace,
                bb3ModuleFieldProduct: object.bb3ModuleFieldProduct
            },
            propertyName
        );

    return [
        {
            name: "bb3ModuleFieldUnit",
            displayName: "Unit",
            type: PropertyType.Enum,
            enumItems: BB3_MODULE_FIELD_UNITS.map(unit => ({
                id: unit.id,
                label: unit.label
            })),
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldUnit")
        },
        {
            name: "bb3ModuleFieldResolution",
            displayName: "Resolution",
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldResolution")
        },
        {
            name: "bb3ModuleFieldMin",
            displayName: "Min",
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldMin")
        },
        {
            name: "bb3ModuleFieldMax",
            displayName: "Max",
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldMax")
        },
        {
            name: "bb3ModuleFieldUpdatePeriod",
            displayName: "Update period (ms)",
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldUpdatePeriod")
        },
        {
            name: "bb3ModuleFieldSampled",
            displayName: "Sampled",
            type: PropertyType.Boolean,
            checkboxStyleSwitch: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldSampled")
        },
        {
            name: "bb3ModuleFieldMaxSampleRate",
            displayName: "Max sample rate (S/s)",
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldMaxSampleRate")
        },
        {
            name: "bb3ModuleFieldLabel",
            displayName: "Label",
            type: PropertyType.String,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldLabel")
        },
        {
            name: "bb3ModuleFieldColor",
            displayName: "Color",
            type: PropertyType.ThemedColor,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldColor")
        },
        {
            name: "bb3ModuleFieldBits",
            displayName: `Bits (1 - ${BB3_MODULE_FIELD_MAX_BITS})`,
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldBits")
        },
        {
            name: "bb3ModuleFieldChannel",
            displayName: "Channel (module channel index)",
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldChannel")
        },
        {
            name: "bb3ModuleFieldTrackingRole",
            displayName: "Tracking role",
            type: PropertyType.Enum,
            enumItems: BB3_MODULE_FIELD_TRACKING_ROLES.map(role => ({
                id: role.id,
                label: role.label
            })),
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldTrackingRole")
        },
        {
            name: "bb3ModuleFieldCoupling",
            displayName: "Coupling (copied to the coupled module)",
            type: PropertyType.Enum,
            enumItems: [
                { id: "leader", label: "Written by the leader" },
                { id: "follower", label: "Written by the follower" }
            ],
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldCoupling")
        },
        {
            name: "bb3ModuleFieldTrace",
            displayName: "Trace (drawn by the Chart widget)",
            type: PropertyType.Boolean,
            checkboxStyleSwitch: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldTrace")
        },
        {
            name: "bb3ModuleFieldTracePoints",
            displayName: `Trace points (2 - ${BB3_MODULE_FIELD_TRACE_MAX_POINTS})`,
            type: PropertyType.Number,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldTracePoints")
        },
        {
            name: "bb3ModuleFieldProduct",
            displayName: "Product of two sampled fields (e.g. u.mon, i.mon)",
            type: PropertyType.String,
            isOptional: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldProduct")
        },
        {
            name: "bb3ModuleFieldSetValue",
            displayName: "Set value (its changes are in the history)",
            type: PropertyType.Boolean,
            checkboxStyleSwitch: true,
            propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
            disabled: disabled("bb3ModuleFieldSetValue")
        }
    ];
}

// The checks of a module field fails with the text of the problem and the
// property it is in (notSet: the property is not set).
type BB3ModuleFieldReport = (
    text: string,
    propertyName: string,
    notSet?: boolean
) => void;

// the Sampled switch is on in the field and the field can be sampled
function isBB3ModuleFieldSampledOnInField(field: BB3ModuleField) {
    return (
        !!field.bb3ModuleFieldSampled &&
        isBB3ModuleFieldSampledType(field.type) &&
        !isBB3ModuleFieldTrace(field)
    );
}

// the checks of the Trace points and Color of a trace field
function checkBB3ModuleFieldTrace(
    field: BB3ModuleField,
    report: BB3ModuleFieldReport,
    checkColor: (messages: IMessage[]) => void
) {
    const points = field.bb3ModuleFieldTracePoints;
    if (points == undefined) {
        report("Trace points not set", "bb3ModuleFieldTracePoints", true);
    } else if (
        !(
            Number.isInteger(points) &&
            points >= 2 &&
            points <= BB3_MODULE_FIELD_TRACE_MAX_POINTS
        )
    ) {
        report(
            `Trace points must be an integer from 2 to ${BB3_MODULE_FIELD_TRACE_MAX_POINTS}`,
            "bb3ModuleFieldTracePoints"
        );
    }

    if (!field.bb3ModuleFieldColor) {
        report("Color not set", "bb3ModuleFieldColor", true);
    } else {
        const messages: IMessage[] = [];
        checkColor(messages);
        for (const message of messages) {
            report(message.text, "bb3ModuleFieldColor");
        }
    }
}

// The checks of the module field properties of a field: a variable outside a
// group or a field of a group.
function checkBB3ModuleFieldProperties(
    project: Project,
    field: BB3ModuleField,
    report: BB3ModuleFieldReport,
    checkColor: (messages: IMessage[]) => void
) {
    if (field.name.length > BB3_MODULE_FIELD_NAME_MAX_LENGTH) {
        report(
            `A module field name can have at most ${BB3_MODULE_FIELD_NAME_MAX_LENGTH} characters`,
            "name"
        );
    }

    if (
        isBB3ModuleFieldSampledOnInField(field) &&
        !(
            field.bb3ModuleFieldMaxSampleRate != undefined &&
            field.bb3ModuleFieldMaxSampleRate > 0
        )
    ) {
        report(
            `A sampled BB3 module field needs a max sample rate greater than 0`,
            "bb3ModuleFieldMaxSampleRate"
        );
    }

    if (isBB3ModuleFieldSampledOnInField(field)) {
        checkBB3ModuleFieldSampled(project, field, report, checkColor);
    }

    if (isBB3ModuleFieldTrace(field)) {
        checkBB3ModuleFieldTrace(field, report, checkColor);
    }

    if (isBB3ModuleFieldProduct(field)) {
        checkBB3ModuleFieldProduct(project, field, report, checkColor);
    }

    if (
        field.bb3ModuleFieldMin != undefined &&
        field.bb3ModuleFieldMax != undefined &&
        field.bb3ModuleFieldMin > field.bb3ModuleFieldMax
    ) {
        report(`BB3 module field min is greater than max`, "bb3ModuleFieldMin");
    }
}

// the checks of the two fields of a product field, and of its Label, Color and
// Channel
function checkBB3ModuleFieldProduct(
    project: Project,
    field: BB3ModuleField,
    report: BB3ModuleFieldReport,
    checkColor: (messages: IMessage[]) => void
) {
    const names = getBB3ModuleFieldProductFields(field.bb3ModuleFieldProduct);
    if (!names) {
        report(
            "A product needs the names of two fields, separated by a comma",
            "bb3ModuleFieldProduct"
        );
    }
    for (const name of names ?? []) {
        const factor = project.bb3ModuleMetadata?.bb3ModuleFields.find(
            other => other.name == name
        );
        if (
            !factor ||
            factor.type != "float" ||
            !isBB3ModuleFieldSampledOnInField(factor)
        ) {
            report(
                `"${name}" is not a sampled float field`,
                "bb3ModuleFieldProduct"
            );
        }
    }
    checkBB3ModuleFieldSampled(project, field, report, checkColor);
}

// the checks of the Label, Color, Bits and Channel of a sampled field
function checkBB3ModuleFieldSampled(
    project: Project,
    field: BB3ModuleField,
    report: BB3ModuleFieldReport,
    checkColor: (messages: IMessage[]) => void
) {
    const label = field.bb3ModuleFieldLabel;
    if (!label) {
        report("Label not set", "bb3ModuleFieldLabel", true);
    } else {
        const isBitField = isIntegerType(field.type);
        const bits = field.bb3ModuleFieldBits ?? BB3_MODULE_FIELD_MAX_BITS;
        const length = label.length + (isBitField ? String(bits).length : 0);
        if (!/^[A-Za-z0-9_]+$/.test(label)) {
            report(
                `A label can have only letters, digits and "_"`,
                "bb3ModuleFieldLabel"
            );
        } else if (length > BB3_MODULE_FIELD_LABEL_MAX_LENGTH) {
            report(
                `A label can have at most ${BB3_MODULE_FIELD_LABEL_MAX_LENGTH} characters` +
                    (isBitField ? `, with the bit number` : ""),
                "bb3ModuleFieldLabel"
            );
        } else {
            const others = getBB3ModuleFieldLabelsOfChannel(project, field);
            const same = getBB3ModuleFieldItemLabels(field).find(itemLabel =>
                others.has(itemLabel.toUpperCase())
            );
            if (same) {
                report(
                    `Another field of channel ${
                        field.bb3ModuleFieldChannel ?? "(not set)"
                    } has the label "${same}"`,
                    "bb3ModuleFieldLabel"
                );
            }
        }
    }

    if (!field.bb3ModuleFieldColor) {
        report("Color not set", "bb3ModuleFieldColor", true);
    } else {
        const messages: IMessage[] = [];
        checkColor(messages);
        for (const message of messages) {
            report(message.text, "bb3ModuleFieldColor");
        }
    }

    if (
        isIntegerType(field.type) &&
        field.bb3ModuleFieldBits != undefined &&
        !(
            Number.isInteger(field.bb3ModuleFieldBits) &&
            field.bb3ModuleFieldBits >= 1 &&
            field.bb3ModuleFieldBits <= BB3_MODULE_FIELD_MAX_BITS
        )
    ) {
        report(
            `Bits must be an integer from 1 to ${BB3_MODULE_FIELD_MAX_BITS}`,
            "bb3ModuleFieldBits"
        );
    }

    if (field.bb3ModuleFieldChannel == undefined) {
        report("Channel not set", "bb3ModuleFieldChannel", true);
    }
}

// The labels that must differ from the labels of the field: of the other
// sampled and product fields of the same module channel
function getBB3ModuleFieldLabelsOfChannel(
    project: Project,
    field: BB3ModuleField
) {
    const labels = new Set<string>();
    for (const other of project.bb3ModuleMetadata?.bb3ModuleFields ?? []) {
        if (
            other.name != field.name &&
            (isBB3ModuleFieldSampledOnInField(other) ||
                isBB3ModuleFieldProduct(other)) &&
            other.bb3ModuleFieldChannel == field.bb3ModuleFieldChannel
        ) {
            for (const label of getBB3ModuleFieldItemLabels(other)) {
                labels.add(label.toUpperCase());
            }
        }
    }
    return labels;
}

// The checks of a module field variable that is a group: its type and size,
// the module field properties of each of its fields (reported on the
// variable, with the path of the field) and its per-field values.
function checkBB3ModuleFieldGroup(variable: Variable, messages: IMessage[]) {
    const project = ProjectEditor.getProject(variable);
    const projectStore = getProjectStore(variable);

    if (
        isArrayType(variable.type) &&
        getBB3ModuleFieldArrayCount(variable.size) == 0
    ) {
        messages.push(
            new Message(
                MessageType.ERROR,
                `Array size must be an integer greater than zero`,
                getChildOfObject(variable, "size")
            )
        );
    }

    const fields = getBB3ModuleFieldsOfVariable(project, variable);
    if (fields.length == 0) {
        messages.push(
            new Message(
                MessageType.ERROR,
                `The group has no module fields`,
                variable
            )
        );
    }

    for (const field of fields) {
        const report: BB3ModuleFieldReport = text => {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    `${field.name}: ${text}`,
                    variable
                )
            );
        };

        checkBB3ModuleFieldProperties(project, field, report, messages => {
            const source = field.sources?.bb3ModuleFieldColor;
            if (source) {
                checkModuleColorProperty(source, "bb3ModuleFieldColor", messages);
            }
        });

        // the default value of a field of a structure or set per field (the
        // default value of an array of a scalar is checked as the one of a
        // variable)
        if (
            field.defaultValue &&
            projectStore.projectTypeTraits.hasFlowSupport &&
            isBB3ModuleFieldStructType(variable.type)
        ) {
            try {
                const { value, valueType } = evalConstantExpression(
                    project,
                    field.defaultValue
                );
                const error = isValueTypeOf(
                    project,
                    value,
                    valueType,
                    field.type
                );
                if (error) {
                    report(`Default value: ${error}`, "defaultValue");
                }
            } catch (err: any) {
                report(`Default value: ${err.toString()}`, "defaultValue");
            }
        }
    }

    const paths = new Set(fields.map(field => field.name));
    const set = new Set<string>();
    for (const value of variable.bb3ModuleFieldValues ?? []) {
        if (!paths.has(value.path)) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    `Per-field values of "${value.path}": the group has no such field`,
                    value
                )
            );
        } else if (set.has(value.path)) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    `Per-field values of "${value.path}" set twice`,
                    value
                )
            );
        }
        set.add(value.path);
    }
}

// The native flag of a global variable in a project with flow. A project
// with a master project has no native variables, except a BB3+ Script
// project: the script serves its native variables. type: the type of the
// variable (beforeLoadHook gives the one being loaded).
function isNativeVariableDisabled(
    variable: Variable,
    type: ValueType = variable.type
) {
    const project = ProjectEditor.getProject(variable);
    if (!project.projectTypeTraits) {
        return false;
    }
    return (
        !isGlobalVariable(variable) ||
        !hasFlowSupport(variable) ||
        !project.projectTypeTraits.isVariableTypeSupportedAsNative(type) ||
        (!!project.settings.general.masterProject &&
            !project.projectTypeTraits.isBB3Script)
    );
}

// The BB3+ script properties of a script variable (features/bb3-script),
// like the ones of a BB3 module field. No position: after the properties
// without a group.
const bb3ScriptVariableGroup: IPropertyGridGroupDefinition = {
    id: "bb3-script-variable",
    title: "BB3+ Script Variable"
};

// A script variable: a global variable of a BB3+ Script project that is
// native (all of them in a project without flow), the script serves its
// value.
export function isBB3ScriptVariable(variable: Variable) {
    if (!isGlobalVariable(variable)) {
        return false;
    }
    const project = ProjectEditor.getProject(variable);
    return (
        !!project.projectTypeTraits &&
        project.projectTypeTraits.isBB3Script &&
        (!project.projectTypeTraits.hasFlowSupport || variable.native)
    );
}

export function isBB3ScriptVariableFloat(variable: Variable) {
    return variable.type == "float" || variable.type == "double";
}

// a number: the range (min, max)
export function isBB3ScriptVariableNumber(variable: Variable) {
    return variable.type == "integer" || isBB3ScriptVariableFloat(variable);
}

////////////////////////////////////////////////////////////////////////////////

// The module field properties of one field of a group (path, e.g.
// "ain[1].value") that differ from the member of the structure: only the set
// ones are saved.
export class BB3ModuleFieldValue extends EezObject {
    path: string;
    bb3ModuleFieldUnit: string | undefined;
    bb3ModuleFieldResolution: number | undefined;
    bb3ModuleFieldMin: number | undefined;
    bb3ModuleFieldMax: number | undefined;
    bb3ModuleFieldUpdatePeriod: number | undefined;
    persistent: boolean | undefined;
    defaultValue: string | undefined;
    bb3ModuleFieldSampled: boolean | undefined;
    bb3ModuleFieldMaxSampleRate: number | undefined;
    bb3ModuleFieldLabel: string | undefined;
    bb3ModuleFieldColor: string | undefined;
    bb3ModuleFieldBits: number | undefined;
    bb3ModuleFieldChannel: number | undefined;
    bb3ModuleFieldTrackingRole: string | undefined;
    bb3ModuleFieldCoupling: string | undefined;
    bb3ModuleFieldTrace: boolean | undefined;
    bb3ModuleFieldTracePoints: number | undefined;
    bb3ModuleFieldProduct: string | undefined;
    bb3ModuleFieldSetValue: boolean | undefined;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "path",
                type: PropertyType.String
            },
            ...BB3_MODULE_FIELD_ELEMENT_PROPERTIES.map(name => ({
                name,
                type:
                    name == "persistent" ||
                    name == "bb3ModuleFieldSampled" ||
                    name == "bb3ModuleFieldTrace" ||
                    name == "bb3ModuleFieldSetValue"
                        ? PropertyType.Boolean
                        : name == "defaultValue" ||
                          name == "bb3ModuleFieldLabel" ||
                          name == "bb3ModuleFieldProduct"
                        ? PropertyType.String
                        : name == "bb3ModuleFieldColor"
                        ? PropertyType.ThemedColor
                        : name == "bb3ModuleFieldUnit" ||
                          name == "bb3ModuleFieldTrackingRole" ||
                          name == "bb3ModuleFieldCoupling"
                        ? PropertyType.Enum
                        : PropertyType.Number,
                isOptional: true
            }))
        ],
        listLabel: (value: BB3ModuleFieldValue) => value.path
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            path: observable,
            bb3ModuleFieldUnit: observable,
            bb3ModuleFieldResolution: observable,
            bb3ModuleFieldMin: observable,
            bb3ModuleFieldMax: observable,
            bb3ModuleFieldUpdatePeriod: observable,
            persistent: observable,
            defaultValue: observable,
            bb3ModuleFieldSampled: observable,
            bb3ModuleFieldMaxSampleRate: observable,
            bb3ModuleFieldLabel: observable,
            bb3ModuleFieldColor: observable,
            bb3ModuleFieldBits: observable,
            bb3ModuleFieldChannel: observable,
            bb3ModuleFieldTrackingRole: observable,
            bb3ModuleFieldCoupling: observable,
            bb3ModuleFieldTrace: observable,
            bb3ModuleFieldTracePoints: observable,
            bb3ModuleFieldProduct: observable,
            bb3ModuleFieldSetValue: observable
        });
    }
}

registerClass("BB3ModuleFieldValue", BB3ModuleFieldValue);

////////////////////////////////////////////////////////////////////////////////

export class Variable extends EezObject {
    id: number | undefined;
    name: string;
    tags?: string;
    description?: string;
    type: ValueType;
    size: number;
    defaultValue: string;
    defaultValueList: string;
    usedIn?: string[];
    persistent: boolean;
    native: boolean;
    // the "Module field" switch: the variable is a BB3 module field
    bb3ModuleField: boolean | undefined;
    // who changes the field, required while the switch is on
    bb3ModuleFieldUnit: string | undefined;
    // the smallest step of a float field in its unit: BB3+ shows its values
    // with the decimals of it (0.005 -> 3), the default of the widgets that
    // have no precision (eez-framework getValueInUnit)
    bb3ModuleFieldResolution: number | undefined;
    // the module streams the field samples (YT graphs, data logging) at the
    // rate BB3+ asks for, up to the max sample rate (samples per second)
    bb3ModuleFieldSampled: boolean | undefined;
    bb3ModuleFieldMaxSampleRate: number | undefined;
    // the name of a sampled field in BB3+ (data logging items, legends, the
    // Studio Scope), unique among the sampled fields of its module channel; a
    // bit field gives the names <label>1 to <label><bits>
    bb3ModuleFieldLabel: string | undefined;
    // the color of a sampled field in the YT graphs, the data logging and the
    // Studio Scope, a theme color
    bb3ModuleFieldColor: string | undefined;
    // the number of bits (pins) of a sampled bit field, 1 to 8 (8 if not set)
    bb3ModuleFieldBits: number | undefined;
    // what the field is for a power channel in a BB3+ tracking group
    // (OUTPut:TRACk), BB3_TRACKING_ROLE_... in bb3-protocol.h
    bb3ModuleFieldTrackingRole: string | undefined;
    // the module channel index of a sampled field or a field with a tracking
    // role
    bb3ModuleFieldChannel: number | undefined;
    // range of an input field, the module (bb3-module.c) clamps the
    // received values to it
    bb3ModuleFieldMin: number | undefined;
    bb3ModuleFieldMax: number | undefined;
    // ms, an output field that changes continuously (a measurement) is sent
    // to BB3+ at most this often, 0 or not set: whenever it changes
    bb3ModuleFieldUpdatePeriod: number | undefined;
    // an input-output field that BB3+ copies, while the modules are the
    // leader and the follower of a coupling (series, parallel), from the
    // module with this role ("leader" or "follower") to the field with the
    // same name in the other one (BB3_FIELD_FLAG_COUPLING_FROM_...)
    bb3ModuleFieldCoupling: string | undefined;
    // an uint32 output field that is a trace (BB3_FIELD_FLAG_TRACE): the module
    // sends a trace of this many points with each capture, not its value; BB3+
    // sets the value to the number of the capture it shows
    bb3ModuleFieldTrace: boolean | undefined;
    bb3ModuleFieldTracePoints: number | undefined;
    bb3ModuleFieldProduct: string | undefined;
    bb3ModuleFieldSetValue: boolean | undefined;
    // a group: the module field properties set per field (the others come
    // from the members of the structure, for an array of a scalar from the
    // variable)
    bb3ModuleFieldValues: BB3ModuleFieldValue[] | undefined;
    // the name of a script variable shown by BB3+ (e.g. the title of its
    // keypad), its name if not set
    bb3ScriptLabel: string | undefined;
    // the unit and the resolution of a float script variable, as of a BB3
    // module field
    bb3ScriptUnit: string | undefined;
    bb3ScriptResolution: number | undefined;
    // the range of a number script variable: BB3+ refuses a value out of it
    // that the user enters
    bb3ScriptMin: number | undefined;
    bb3ScriptMax: number | undefined;

    constructor() {
        super();

        makeObservable(this, {
            fullName: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            id: observable,
            name: observable,
            tags: observable,
            description: observable,
            type: observable,
            size: observable,
            defaultValue: observable,
            defaultValueList: observable,
            usedIn: observable,
            persistent: observable,
            native: observable,
            bb3ModuleField: observable,
            bb3ModuleFieldUnit: observable,
            bb3ModuleFieldResolution: observable,
            bb3ModuleFieldSampled: observable,
            bb3ModuleFieldMaxSampleRate: observable,
            bb3ModuleFieldLabel: observable,
            bb3ModuleFieldColor: observable,
            bb3ModuleFieldBits: observable,
            bb3ModuleFieldTrackingRole: observable,
            bb3ModuleFieldChannel: observable,
            bb3ModuleFieldMin: observable,
            bb3ModuleFieldMax: observable,
            bb3ModuleFieldUpdatePeriod: observable,
            bb3ModuleFieldCoupling: observable,
            bb3ModuleFieldTrace: observable,
            bb3ModuleFieldTracePoints: observable,
            bb3ModuleFieldProduct: observable,
            bb3ModuleFieldSetValue: observable,
            bb3ModuleFieldValues: observable,
            bb3ScriptLabel: observable,
            bb3ScriptUnit: observable,
            bb3ScriptResolution: observable,
            bb3ScriptMin: observable,
            bb3ScriptMax: observable
        });
    }

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "id",
                type: PropertyType.Number,
                isOptional: true,
                unique: true,
                propertyGridGroup: generalGroup,
                disabled: (variable: Variable) =>
                    !isGlobalVariable(variable) ||
                    isLVGLProject(variable) ||
                    isEezGuiLiteProject(variable) ||
                    isIdHidden(variable)
            },
            {
                name: "name",
                type: PropertyType.String,
                uniqueIdentifier: uniqueForVariableAndUserProperty
            },
            makeTagsProperty(),
            {
                name: "description",
                type: PropertyType.MultilineText
            },
            variableTypeProperty,
            {
                name: "size",
                displayName: (variable: Variable) => {
                    const project = ProjectEditor.getProject(variable);
                    if (isBB3ModuleFieldArray(variable)) {
                        return "Array size";
                    }
                    if (project.projectTypeTraits.isEezFlowLite) {
                        if (variable.type == "string") {
                            return "String length";
                        }
                        if (isArrayType(variable.type)) {
                            return "Array size";
                        }
                    }
                    return "size";
                },
                type: PropertyType.Number,
                disabled: (variable: Variable) => {
                    const project = ProjectEditor.getProject(variable);
                    if (isBB3ModuleFieldArray(variable)) {
                        return false;
                    }
                    if (!project.projectTypeTraits.isEezFlowLite) {
                        return true;
                    }
                    if (
                        variable.type != "string" &&
                        !isArrayType(variable.type)
                    ) {
                        return true;
                    }
                    return false;
                }
            },
            {
                name: "defaultValue",
                type: PropertyType.MultilineText,
                expressionType: "any",
                expressionIsConstant: true,
                flowProperty: "input",
                monospaceFont: true,
                disabled: (object: Variable) => {
                    const project = ProjectEditor.getProject(object);
                    return (
                        (project.projectTypeTraits.isLVGL &&
                            !project.projectTypeTraits.hasFlowSupport) ||
                        isBB3ModuleFieldStructGroup(object)
                    );
                }
            },
            {
                name: "native",
                type: PropertyType.Boolean,
                disabled: (variable: Variable) =>
                    isNativeVariableDisabled(variable),
                checkboxStyleSwitch: true
            },
            {
                name: "nativeImplementationInfo",
                type: PropertyType.Any,
                computed: true,
                propertyGridRowComponent:
                    NativeVariableImplementationInfoPropertyUI,
                skipSearch: true,
                hideInPropertyGrid: (variable: Variable) => {
                    const projectStore = getProjectStore(variable);
                    return !(
                        isLVGLProject(variable) &&
                        isGlobalVariable(variable) &&
                        (!projectStore.projectTypeTraits.hasFlowSupport ||
                            variable.native)
                    );
                }
            },
            {
                name: "defaultValueList",
                type: PropertyType.MultilineText,
                disabled: object =>
                    isLVGLProject(object) || hasFlowSupport(object),
                monospaceFont: true
            },
            {
                name: "usedIn",
                type: PropertyType.ConfigurationReference,
                referencedObjectCollectionPath: "settings/build/configurations",
                disabled: object =>
                    isDashboardProject(object) || isLVGLProject(object)
            },
            {
                name: "persistent",
                type: PropertyType.Boolean,
                disabled: (variable: Variable) =>
                    isBB3ModuleFieldStructGroup(variable) ||
                    isLVGLProject(variable) ||
                    isEezGuiLiteProject(variable) ||
                    !isGlobalVariable(variable) ||
                    variable.native ||
                    (isObjectType(variable.type) &&
                        !getObjectVariableTypeFromType(
                            ProjectEditor.getProjectStore(variable),
                            variable.type
                        )?.editConstructorParams) ||
                    variable.type == "object:TCPSocket",
                checkboxStyleSwitch: true
            },
            {
                name: "persistedValue",
                type: PropertyType.Any,
                computed: true,
                propertyGridRowComponent: RenderVariableStatusPropertyUI,
                skipSearch: true,
                hideInPropertyGrid: (variable: Variable) =>
                    isLVGLProject(variable) ||
                    !variable.persistent ||
                    !isGlobalVariable(variable) ||
                    variable.type == "object:TCPSocket" ||
                    !!variable.bb3ModuleField
            },
            {
                name: "bb3ModuleField",
                displayName: "Module field",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
                disabled: isBB3ModuleFieldSwitchDisabled
            },
            ...makeBB3ModuleFieldProperties(),
            {
                // the module field properties of the fields of a group set
                // per field, by path (shown by the group, not by the property
                // grid)
                name: "bb3ModuleFieldValues",
                type: PropertyType.Array,
                typeClass: BB3ModuleFieldValue,
                isOptional: true,
                enumerable: false,
                hideInPropertyGrid: true
            },
            {
                // the tree of the fields of a group and the properties of the
                // selected one, set per field or from the member
                name: "bb3ModuleFieldValuesEditor",
                displayName: "Per-field values",
                type: PropertyType.Any,
                computed: true,
                propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
                propertyGridRowComponent: BB3ModuleFieldValuesProperty,
                skipSearch: true,
                hideInPropertyGrid: (variable: Variable) =>
                    isBB3ModuleFieldSwitchDisabled(variable) ||
                    !isBB3ModuleField(variable) ||
                    !isBB3ModuleFieldGroup(variable)
            },
            {
                name: "bb3ScriptLabel",
                displayName: "Label",
                type: PropertyType.String,
                propertyGridGroup: bb3ScriptVariableGroup,
                disabled: (variable: Variable) => !isBB3ScriptVariable(variable)
            },
            {
                name: "bb3ScriptUnit",
                displayName: "Unit",
                type: PropertyType.Enum,
                enumItems: BB3_MODULE_FIELD_UNITS.map(unit => ({
                    id: unit.id,
                    label: unit.label
                })),
                propertyGridGroup: bb3ScriptVariableGroup,
                disabled: (variable: Variable) =>
                    !isBB3ScriptVariable(variable) ||
                    !isBB3ScriptVariableFloat(variable)
            },
            {
                name: "bb3ScriptResolution",
                displayName: "Resolution",
                type: PropertyType.Number,
                isOptional: true,
                propertyGridGroup: bb3ScriptVariableGroup,
                disabled: (variable: Variable) =>
                    !isBB3ScriptVariable(variable) ||
                    !isBB3ScriptVariableFloat(variable)
            },
            {
                name: "bb3ScriptMin",
                displayName: "Min",
                type: PropertyType.Number,
                isOptional: true,
                propertyGridGroup: bb3ScriptVariableGroup,
                disabled: (variable: Variable) =>
                    !isBB3ScriptVariable(variable) ||
                    !isBB3ScriptVariableNumber(variable)
            },
            {
                name: "bb3ScriptMax",
                displayName: "Max",
                type: PropertyType.Number,
                isOptional: true,
                propertyGridGroup: bb3ScriptVariableGroup,
                disabled: (variable: Variable) =>
                    !isBB3ScriptVariable(variable) ||
                    !isBB3ScriptVariableNumber(variable)
            }
        ],
        icon: VARIABLE_ICON,
        sortChildrenInTree: false,
        listLabel: (variable: Variable) => {
            return (
                <>
                    {!isPropertyDisabled(
                        variable,
                        findPropertyByNameInObject(variable, "native")!
                    ) &&
                        variable.native && (
                            <span className="EezStudio_ListLabel_Badge">
                                NATIVE
                            </span>
                        )}
                    {!isBB3ModuleFieldSwitchDisabled(variable) &&
                        isBB3ModuleField(variable) && (
                            <span className="EezStudio_ListLabel_Badge">
                                {(isBB3ModuleFieldStructGroup(variable)
                                    ? "field group"
                                    : "module field"
                                ).toUpperCase()}
                            </span>
                        )}
                    {!isPropertyDisabled(
                        variable,
                        findPropertyByNameInObject(variable, "persistent")!
                    ) &&
                        variable.persistent && (
                            <span className="EezStudio_ListLabel_Badge">
                                PERSISTENT
                            </span>
                        )}
                    {!isBB3ModuleFieldSampledDisabled(variable) &&
                        variable.bb3ModuleFieldSampled && (
                            <span className="EezStudio_ListLabel_Badge">
                                SAMPLED
                            </span>
                        )}
                    {isBB3ModuleFieldTraceOn(variable) && (
                        <span className="EezStudio_ListLabel_Badge">TRACE</span>
                    )}
                    <span>{variable.name}</span>
                    <em
                        className="font-monospace"
                        style={{ opacity: 0.5, marginLeft: 8 }}
                    >
                        {variable.type}
                    </em>
                </>
            );
        },
        propertiesPanelLabel: (variable: Variable) => {
            return `${
                ProjectEditor.getFlow(variable) ? "Local" : "Global"
            } variable: ${variable.name}`;
        },
        beforeLoadHook: (object: Variable, objectJS: any) => {
            migrateType(objectJS);

            if (isNativeVariableDisabled(object, objectJS.type)) {
                objectJS.native = false;
            }
        },
        newItem: async (parent: IEezObject) => {
            const project = ProjectEditor.getProject(parent);

            function isNativeFlagEnabled(values: any) {
                return (
                    isGlobalVariable(parent) &&
                    hasFlowSupport(parent) &&
                    ProjectEditor.getProject(
                        parent
                    ).projectTypeTraits.isVariableTypeSupportedAsNative(
                        values.type
                    ) &&
                    (project.masterProject == null ||
                        project.projectTypeTraits.isBB3Script)
                );
            }

            const result = await showGenericDialog({
                dialogDefinition: {
                    title: ProjectEditor.getFlow(parent)
                        ? "New Local Variable"
                        : "New Global Variable",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validatorsRenderer.identifierValidator,
                                uniqueForVariableAndUserProperty(
                                    {} as any,
                                    parent
                                )
                            ]
                        },
                        {
                            name: "type",
                            type: VariableTypeFieldComponent,
                            validators: [validators.required]
                        },
                        {
                            name: "stringLength",
                            displayName: "String length",
                            type: "number",
                            validators: [validators.required],
                            visible: (values: any) =>
                                project.projectTypeTraits.isEezFlowLite &&
                                values.type == "string" &&
                                !values.native
                        },
                        {
                            name: "arraySize",
                            displayName: "Array size",
                            type: "number",
                            validators: [validators.required],
                            visible: (values: any) =>
                                project.projectTypeTraits.isEezFlowLite &&
                                isArrayType(values.type) &&
                                !values.native
                        },
                        {
                            name: "defaultValue",
                            type: "string",
                            validators: [validators.required],
                            visible: () =>
                                !project.projectTypeTraits.isLVGL ||
                                project.projectTypeTraits.hasFlowSupport
                        },
                        {
                            name: "native",
                            type: "boolean",
                            visible: isNativeFlagEnabled
                        }
                    ]
                },
                values: {},
                dialogContext: ProjectEditor.getProject(parent),
                modal: true,
                backdrop: "static"
            });

            let persistent =
                !ProjectEditor.getFlow(parent) &&
                isObjectType(result.values.type) &&
                result.values.type != "object:TCPSocket";

            const variableProperties: Partial<Variable> = {
                name: result.values.name,
                type: result.values.type,
                size:
                    result.values.type == "string"
                        ? result.values.stringLength
                        : isArrayType(result.values.type)
                          ? result.values.arraySize
                          : undefined,
                defaultValue: result.values.defaultValue,
                persistent,
                native: isNativeFlagEnabled(result.values)
                    ? result.values.native
                    : false
            };

            const variable = createObject<Variable>(
                project._store,
                variableProperties,
                Variable
            );

            return variable;
        },
        check: (variable: Variable, messages: IMessage[]) => {
            const projectStore = getProjectStore(variable);

            if (isGlobalVariable(variable)) {
                ProjectEditor.checkAssetId(
                    projectStore,
                    "variables/globalVariables",
                    variable,
                    messages
                );
            }

            if (!variable.type) {
                messages.push(propertyNotSetMessage(variable, "type"));
            }

            if (projectStore.projectTypeTraits.isEezFlowLite) {
                if (variable.type == "string") {
                    if (
                        !Number.isInteger(Number(variable.size)) ||
                        variable.size <= 0
                    ) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                `String length must be an integer greater than zero`,
                                getChildOfObject(variable, "size")
                            )
                        );
                    }
                } else if (isArrayType(variable.type)) {
                    const elementType = getArrayElementTypeFromType(
                        variable.type
                    );
                    if (elementType && isArrayType(elementType)) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                `Type '${variable.type}' not supported`,
                                getChildOfObject(variable, "type")
                            )
                        );
                    }

                    if (
                        !Number.isInteger(Number(variable.size)) ||
                        variable.size <= 0
                    ) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                `Array size must be an integer greater than zero`,
                                getChildOfObject(variable, "size")
                            )
                        );
                    }
                }
            }

            // if (
            //     projectStore.projectTypeTraits.hasFlowSupport &&
            //     (variable.type === "any" || variable.type === "array:any")
            // ) {
            //     messages.push(
            //         new Message(MessageType.WARNING, `Any type used`, variable)
            //     );
            // }

            if (!isValidType(projectStore.project, variable.type)) {
                messages.push(
                    new Message(MessageType.ERROR, `Invalid type`, variable)
                );
            }

            if (
                !isBB3ModuleFieldSwitchDisabled(variable) &&
                isBB3ModuleField(variable)
            ) {
                if (
                    !isBB3ModuleFieldGroupOrScalarType(
                        projectStore.project,
                        variable.type
                    )
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `A BB3 module field must be a boolean, integer or floating point type, a BB3 field structure or an array of one of these`,
                            getChildOfObject(variable, "type")
                        )
                    );
                } else if (isBB3ModuleFieldGroup(variable)) {
                    checkBB3ModuleFieldGroup(variable, messages);
                } else {
                    checkBB3ModuleFieldProperties(
                        projectStore.project,
                        variable,
                        (text, propertyName, notSet) =>
                            messages.push(
                                notSet
                                    ? propertyNotSetMessage(
                                          variable,
                                          propertyName
                                      )
                                    : new Message(
                                          MessageType.ERROR,
                                          text,
                                          getChildOfObject(
                                              variable,
                                              propertyName
                                          )
                                      )
                            ),
                        messages =>
                            checkModuleColorProperty(
                                variable,
                                "bb3ModuleFieldColor",
                                messages
                            )
                    );
                }
            }

            if (isBB3ScriptVariable(variable)) {
                if (
                    !projectStore.projectTypeTraits.isVariableTypeSupportedAsNative(
                        variable.type
                    )
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `A script variable must be a boolean, integer, float, double, string or enum`,
                            getChildOfObject(variable, "type")
                        )
                    );
                }
                if (
                    isBB3ScriptVariableNumber(variable) &&
                    variable.bb3ScriptMin != undefined &&
                    variable.bb3ScriptMax != undefined &&
                    variable.bb3ScriptMin > variable.bb3ScriptMax
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Script variable min is greater than max`,
                            getChildOfObject(variable, "bb3ScriptMin")
                        )
                    );
                }
                if (
                    isBB3ScriptVariableFloat(variable) &&
                    variable.bb3ScriptResolution != undefined &&
                    !(variable.bb3ScriptResolution > 0)
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Script variable resolution must be greater than 0`,
                            getChildOfObject(variable, "bb3ScriptResolution")
                        )
                    );
                }
            }

            if (isBB3ModuleFieldStructGroup(variable)) {
                // the default values are in the members of the structure
            } else if (!variable.defaultValue) {
                messages.push(propertyNotSetMessage(variable, "defaultValue"));
            } else {
                if (projectStore.projectTypeTraits.hasFlowSupport) {
                    try {
                        const { value, valueType } = evalConstantExpression(
                            projectStore.project,
                            variable.defaultValue
                        );

                        // an array of a scalar that is a module field group:
                        // the default value of each element
                        const error = isValueTypeOf(
                            projectStore.project,
                            value,
                            valueType,
                            isBB3ModuleFieldArray(variable)
                                ? getArrayElementTypeFromType(variable.type) ??
                                      variable.type
                                : variable.type
                        );
                        if (error) {
                            messages.push(
                                new Message(
                                    MessageType.ERROR,
                                    error,
                                    getChildOfObject(variable, "defaultValue")
                                )
                            );
                        }
                    } catch (err: any) {
                        messages.push(
                            new Message(
                                MessageType.ERROR,
                                err.toString(),
                                getChildOfObject(variable, "defaultValue")
                            )
                        );
                    }
                }
            }
        },

        addObjectHook: (variable: Variable, parent: IEezObject) => {
            if (
                ProjectEditor.getProject(parent).projectTypeTraits.isDashboard
            ) {
                variable.native = false;
            }
        }
    };

    get fullName() {
        return getAssetFullName<Variable>(this);
    }
}

registerClass("Variable", Variable);

////////////////////////////////////////////////////////////////////////////////

export class DataContext implements IDataContext {
    project: Project;
    parentDataContext: DataContext | undefined;
    defaultValueOverrides: any;
    localVariables: Map<string, IVariable> | undefined = undefined;
    runtimeValues: Map<string, any>;

    constructor(
        project: Project,
        parentDataContext?: DataContext,
        defaultValueOverrides?: any,
        localVariables?: Map<string, IVariable>
    ) {
        makeObservable(this, {
            runtimeValues: observable,
            clear: action
        });

        this.project = project;
        this.parentDataContext = parentDataContext;
        this.defaultValueOverrides = defaultValueOverrides;

        this.runtimeValues = new Map<string, any>();

        this.localVariables = localVariables;
        if (this.localVariables) {
            this.localVariables.forEach(variable => {
                if (this.project._store.runtime) {
                    this.runtimeValues.set(
                        variable.fullName,
                        variable.defaultValue
                    );
                } else {
                    try {
                        const { value } = evalConstantExpression(
                            project,
                            variable.defaultValue
                        );
                        this.runtimeValues.set(variable.fullName, value);
                    } catch (err) {
                        if (project._store.runtime) {
                            throw err;
                        }
                        this.runtimeValues.set(variable.fullName, undefined);
                    }
                }
            });
        }

        if (!this.parentDataContext) {
            this.initGlobalVariables();
        }
    }

    initGlobalVariables() {
        if (this.project.variables) {
            this.project.allGlobalVariables.forEach(variable => {
                try {
                    // the default value is written in the project of the
                    // variable (an imported or the master project has its
                    // own enums)
                    const { value } = evalConstantExpression(
                        ProjectEditor.getProject(variable),
                        variable.defaultValue
                    );
                    this.runtimeValues.set(variable.fullName, value);
                } catch (err) {
                    if (this.project._store.runtime) {
                        throw err;
                    }
                    if (!this.project.projectTypeTraits.hasFlowSupport) {
                        const value = this.project._assets.maps[
                            "name"
                        ].allAssets.get(variable.defaultValue);
                        if (value) {
                            this.runtimeValues.set(variable.fullName, value);
                        } else {
                            this.runtimeValues.set(
                                variable.fullName,
                                variable.defaultValue
                            );
                        }
                    } else {
                        this.runtimeValues.set(variable.fullName, null);
                    }
                }
            });
        }
    }

    createWithDefaultValueOverrides(defaultValueOverrides: any): IDataContext {
        return new DataContext(this.project, this, defaultValueOverrides);
    }

    createWithLocalVariables(variablesArray: IVariable[]) {
        const localVariables = new Map<string, any>();
        variablesArray.forEach(variable => {
            localVariables.set(variable.fullName, variable);
        });
        return new DataContext(this.project, this, undefined, localVariables);
    }

    getDefaultValue(variableName: string): any {
        if (this.defaultValueOverrides) {
            const value = this.defaultValueOverrides[variableName];
            if (value != undefined) {
                return value;
            }
        }
        if (this.parentDataContext) {
            return this.parentDataContext.getDefaultValue(variableName);
        }
        return undefined;
    }

    getRuntimeValue(variable: IVariable | undefined): {
        hasValue: boolean;
        value: any;
    } {
        if (variable) {
            if (this.defaultValueOverrides) {
                const value = this.defaultValueOverrides[variable.fullName];
                if (value != undefined) {
                    return {
                        hasValue: true,
                        value
                    };
                }
            }

            if (this.runtimeValues.has(variable.fullName)) {
                return {
                    hasValue: this.runtimeValues.has(variable.fullName),
                    value: this.runtimeValues.get(variable.fullName)
                };
            }

            if (this.parentDataContext) {
                return this.parentDataContext.getRuntimeValue(variable);
            }
        }

        return { hasValue: false, value: undefined };
    }

    setRuntimeValue(variableName: string, value: any) {
        if (this.localVariables && this.localVariables.has(variableName)) {
            this.runtimeValues.set(variableName, value);
        } else {
            if (this.parentDataContext) {
                this.parentDataContext.setRuntimeValue(variableName, value);
            } else {
                const variable = findVariableDeep(this.project, variableName);
                if (variable) {
                    this.runtimeValues.set(variableName, value);
                } else {
                    throw `variable "${variableName}" not found`;
                }
            }
        }
    }

    clear() {
        this.runtimeValues.clear();
        this.initGlobalVariables();
    }

    set(variableName: string, value: any) {
        // const oldValue = this.get(variableName);
        // if (oldValue) {
        //     const variable = this.findVariable(variableName);
        //     if (variable) {
        //         const objectVariableType = getObjectVariableTypeFromType(
        //             this.project._store,
        //             variable.type
        //         );
        //         if (objectVariableType) {
        //             objectVariableType.destroyValue(oldValue, value);
        //         }
        //     }
        // }

        runInAction(() => this.setRuntimeValue(variableName, value));
    }

    findVariableDefaultValue(variableName: string): any {
        if (this.defaultValueOverrides) {
            const defaultValue = this.defaultValueOverrides[variableName];
            if (defaultValue != undefined) {
                return defaultValue;
            }
        }
        if (this.parentDataContext) {
            return this.parentDataContext.findVariableDefaultValue(
                variableName
            );
        }
        return undefined;
    }

    findVariable(variableName: string): IVariable | undefined {
        let variable: IVariable | undefined;

        // find local variable
        if (this.localVariables && this.localVariables.has(variableName)) {
            variable = this.localVariables.get(variableName);
        }

        if (!variable) {
            if (this.parentDataContext) {
                return this.parentDataContext.findVariable(variableName);
            }
        }

        if (!variable) {
            // find global variable
            variable = findVariableDeep(this.project, variableName);
        }

        return variable;
    }

    has(variableName: string) {
        if (
            variableName == FLOW_ITERATOR_INDEX_VARIABLE ||
            variableName == FLOW_ITERATOR_INDEXES_VARIABLE
        ) {
            return this.get(variableName) !== undefined;
        }
        return !!this.findVariable(variableName);
    }

    get(variableName: string): any {
        if (
            variableName == FLOW_ITERATOR_INDEX_VARIABLE ||
            variableName == FLOW_ITERATOR_INDEXES_VARIABLE
        ) {
            return this.getDefaultValue(variableName);
        }

        if (!variableName) {
            return undefined;
        }

        if (variableName === undefined) {
            return undefined;
        }

        let value: any = undefined;

        const variable = this.findVariable(variableName);
        const { hasValue, value: value_ } = this.getRuntimeValue(variable);

        if (variable) {
            if (hasValue) {
                value = value_;
            } else {
                let defaultValue = this.findVariableDefaultValue(variableName);
                if (defaultValue == undefined) {
                    defaultValue = variable.defaultValue;
                }

                if (defaultValue !== undefined) {
                    if (isIntegerVariable(variable)) {
                        value = parseInt(defaultValue);
                        if (isNaN(value)) {
                            console.error(
                                "Invalid integer default value",
                                variable
                            );
                        }
                    } else if (isEnumVariable(variable)) {
                        // TODO this is invalid check
                        value = defaultValue;
                        if (getEnumValues(variable).indexOf(value) == -1) {
                            console.error(
                                "Invalid enum default value",
                                variable
                            );
                        }
                    } else if (variable.type == "float") {
                        value = parseFloat(defaultValue);
                        if (isNaN(value)) {
                            value = defaultValue;
                            console.error(
                                "Invalid float default value",
                                variable
                            );
                        }
                    } else if (variable.type == "boolean") {
                        defaultValue = defaultValue
                            .toString()
                            .trim()
                            .toLowerCase();
                        if (defaultValue == "1" || defaultValue == "true") {
                            value = true;
                        } else if (
                            defaultValue == "0" ||
                            defaultValue == "false"
                        ) {
                            value = false;
                        } else {
                            value = undefined;
                        }
                    } else if (variable.type == "array") {
                        try {
                            value =
                                typeof defaultValue === "string"
                                    ? JSON.parse(defaultValue)
                                    : defaultValue;
                        } catch (err) {
                            value = [];
                            console.error(
                                "Invalid array default value",
                                variable,
                                err
                            );
                        }
                    } else {
                        value = defaultValue;
                    }
                } else {
                    value = undefined;
                }
            }
        }

        return value;
    }

    getBool(variableName: string): boolean {
        let value = this.get(variableName);

        if (typeof value === "boolean") {
            return value;
        }

        if (typeof value === "number" && Number.isInteger(value)) {
            return value ? true : false;
        }

        return false;
    }

    getEnumValue(variableName: string): number {
        let value = this.get(variableName);

        if (typeof value === "boolean") {
            return value ? 1 : 0;
        } else if (typeof value === "number" && Number.isInteger(value)) {
            return value;
        } else if (typeof value === "string") {
            let variable = this.findVariable(variableName);
            if (variable && isEnumVariable(variable)) {
                // TODO this is invalid check
                value = getEnumValues(variable).indexOf(value);
                if (value == -1) {
                    console.error("Invalid enum value", variable);
                    return 0;
                } else {
                    return value;
                }
            }
        }

        return 0;
    }

    getValueList(variableName: string): string[] {
        let variable = this.findVariable(variableName);
        if (variable) {
            try {
                return JSON.parse(variable.defaultValueList);
            } catch (err) {
                console.error("Invalid value list", variable, err);
                return [];
            }
        }

        return [];
    }

    get debugInfo(): any {
        const runtimeValues: any = {};
        for (const [name, value] of this.runtimeValues) {
            try {
                const valueJS = toJS(value);
                JSON.stringify(valueJS);
                runtimeValues[name] = valueJS;
            } catch (err) {}
        }

        return {
            runtimeValues
        };
    }

    set debugInfo(debugInfo: any) {
        runInAction(() => {
            for (const name in debugInfo.runtimeValues) {
                this.runtimeValues.set(name, debugInfo.runtimeValues[name]);
            }
        });
    }
}

////////////////////////////////////////////////////////////////////////////////

export interface IStructureField {
    name: string;
    type: ValueType;
}

export class StructureField extends EezObject implements IStructureField {
    name: string;
    description?: string;
    type: ValueType;
    // a member of a BB3 field structure: the number of elements of an array,
    // the default value and the module field properties of its fields (the
    // defaults, a group can set them per field)
    size: number | undefined;
    defaultValue: string;
    persistent: boolean;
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
    bb3ModuleFieldProduct: string | undefined;
    bb3ModuleFieldSetValue: boolean | undefined;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                uniqueIdentifier: true
            },
            {
                name: "description",
                type: PropertyType.MultilineText
            },
            variableTypeProperty,
            {
                name: "size",
                displayName: "Array size",
                type: PropertyType.Number,
                disabled: (field: StructureField) =>
                    !isMemberOfBB3ModuleFieldStructure(field) ||
                    !isArrayType(field.type)
            },
            {
                name: "defaultValue",
                displayName: "Default value",
                type: PropertyType.String,
                monospaceFont: true,
                propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
                disabled: isBB3ModuleFieldPropertyDisabled
            },
            {
                name: "persistent",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                propertyGridGroup: bb3ModuleFieldPropertyGridGroup,
                disabled: isBB3ModuleFieldPropertyDisabled
            },
            ...makeBB3ModuleFieldProperties()
        ],
        listLabel: (field: StructureField, collapsed: boolean) =>
            collapsed ? (
                <span>
                    {field.name}: <i>{field.type}</i>
                </span>
            ) : (
                ""
            ),

        check: (structureField: StructureField, messages: IMessage[]) => {
            if (!structureField.name) {
                messages.push(propertyNotSetMessage(structureField, "name"));
            }

            if (!structureField.type) {
                messages.push(propertyNotSetMessage(structureField, "type"));
            }

            // if (
            //     structureField.type === "any" ||
            //     structureField.type === "array:any"
            // ) {
            //     messages.push(
            //         new Message(
            //             MessageType.WARNING,
            //             `Any type used`,
            //             getChildOfObject(structureField, "type")
            //         )
            //     );
            // }

            const projectStore = getProjectStore(structureField);
            if (!isValidType(projectStore.project, structureField.type)) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Invalid type`,
                        structureField
                    )
                );
            }

            // the properties of the fields are checked by the groups that
            // have the structure (with the values set per field)
            if (isMemberOfBB3ModuleFieldStructure(structureField)) {
                if (
                    !isBB3ModuleFieldGroupOrScalarType(
                        projectStore.project,
                        structureField.type
                    )
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `A member of a BB3 field structure must be a boolean, integer or floating point type, a BB3 field structure or an array of one of these`,
                            getChildOfObject(structureField, "type")
                        )
                    );
                } else if (
                    isArrayType(structureField.type) &&
                    getBB3ModuleFieldArrayCount(structureField.size) == 0
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Array size must be an integer greater than zero`,
                            getChildOfObject(structureField, "size")
                        )
                    );
                }
            }
        },
        beforeLoadHook: (object: Variable, objectJS: any) => {
            migrateType(objectJS);
        },
        defaultValue: {},
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Structure Field",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validatorsRenderer.identifierValidator,
                                validators.unique({}, parent)
                            ]
                        },
                        {
                            name: "type",
                            type: VariableTypeFieldComponent,
                            validators: [validators.required]
                        }
                    ]
                },
                values: {},
                dialogContext: ProjectEditor.getProject(parent),
                modal: true,
                backdrop: "static"
            });

            const structureFieldProperties: Partial<StructureField> = {
                name: result.values.name,
                type: result.values.type
            };

            const project = ProjectEditor.getProject(parent);

            const structureField = createObject<StructureField>(
                project._store,
                structureFieldProperties,
                StructureField
            );

            return structureField;
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            description: observable,
            type: observable,
            size: observable,
            defaultValue: observable,
            persistent: observable,
            bb3ModuleFieldUnit: observable,
            bb3ModuleFieldResolution: observable,
            bb3ModuleFieldSampled: observable,
            bb3ModuleFieldMaxSampleRate: observable,
            bb3ModuleFieldLabel: observable,
            bb3ModuleFieldColor: observable,
            bb3ModuleFieldBits: observable,
            bb3ModuleFieldTrackingRole: observable,
            bb3ModuleFieldChannel: observable,
            bb3ModuleFieldMin: observable,
            bb3ModuleFieldMax: observable,
            bb3ModuleFieldUpdatePeriod: observable,
            bb3ModuleFieldCoupling: observable,
            bb3ModuleFieldTrace: observable,
            bb3ModuleFieldTracePoints: observable,
            bb3ModuleFieldProduct: observable,
            bb3ModuleFieldSetValue: observable
        });
    }
}

registerClass("StructureField", StructureField);

////////////////////////////////////////////////////////////////////////////////

export interface IStructure {
    name: string;
    fields: IStructureField[];
    get fieldsMap(): Map<string, IStructureField>;
}

export class Structure extends EezObject implements IStructure {
    name: string;
    tags?: string;
    // the structure of BB3 module field groups (in a project with BB3 module
    // metadata): its members have the module field properties
    bb3ModuleFieldStructure: boolean | undefined;
    fields: StructureField[];

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                uniqueIdentifier: true
            },
            makeTagsProperty(),
            {
                name: "bb3ModuleFieldStructure",
                displayName: "BB3+ field structure",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: (structure: Structure) =>
                    !ProjectEditor.getProject(structure).bb3ModuleMetadata
            },
            {
                name: "fields",
                type: PropertyType.Array,
                typeClass: StructureField
            }
        ],
        propertiesPanelLabel: (structure: Structure) => {
            return `Structure: ${structure.name}`;
        },
        check: (structure: Structure, messages: IMessage[]) => {
            const project = ProjectEditor.getProject(structure);
            if (
                project.bb3ModuleMetadata &&
                isBB3ModuleFieldStructure(structure) &&
                isBB3ModuleFieldStructureRecursive(project, structure)
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `A BB3 field structure can't have itself`,
                        structure
                    )
                );
            }
        },
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Structure",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validatorsRenderer.identifierValidator,
                                validators.unique({}, parent)
                            ]
                        }
                    ]
                },
                values: {},
                modal: true,
                backdrop: "static"
            });

            const structureProperties: Partial<Structure> = {
                name: result.values.name
            };

            const project = ProjectEditor.getProject(parent);

            const structure = createObject<Structure>(
                project._store,
                structureProperties,
                Structure
            );

            return structure;
        },
        // the structure with its fields
        icon: (
            <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <rect x="3" y="2.5" width="8" height="6" rx="1.5" />
                <rect x="13" y="9.5" width="8" height="5.5" rx="1.5" />
                <rect x="13" y="16.5" width="8" height="5.5" rx="1.5" />
                <path d="M7 8.5v10.75h6M7 12.25h6" />
            </svg>
        )
    };

    constructor() {
        super();

        makeObservable(this, {
            fieldsMap: keepAliveComputed()
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            tags: observable,
            bb3ModuleFieldStructure: observable,
            fields: observable
        });
    }

    get fieldsMap() {
        const fieldsMap = new Map<string, IStructureField>();
        this.fields.forEach(field => fieldsMap.set(field.name, field));
        return fieldsMap;
    }
}

registerClass("Structure", Structure);

////////////////////////////////////////////////////////////////////////////////

export interface IEnumMember {
    name: string;
    value: number;
}

export class EnumMember extends EezObject implements IEnumMember {
    name: string;
    automaticValue: boolean;
    specificValue: number;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                uniqueIdentifier: true
            },
            {
                name: "automaticValue",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            {
                name: "specificValue",
                displayName: "Value",
                type: PropertyType.Number,
                disabled: (enumMember: EnumMember) => enumMember.automaticValue
            },
            {
                name: "value",
                displayName: "Value",
                type: PropertyType.Number,
                computed: true,
                readOnlyInPropertyGrid: true,
                disabled: (enumMember: EnumMember) => !enumMember.automaticValue
            }
        ],
        listLabel: (member: EnumMember, collapsed: boolean) =>
            collapsed ? `${member.name}: ${member.value}` : "",
        check: (enumMember: EnumMember, messages: IMessage[]) => {
            if (!enumMember.name) {
                messages.push(propertyNotSetMessage(enumMember, "name"));
            }

            if (!enumMember.automaticValue && enumMember.value == undefined) {
                messages.push(propertyNotSetMessage(enumMember, "value"));
            }
        },
        defaultValue: {},
        beforeLoadHook(object, jsObject, project) {
            if (jsObject.value !== undefined) {
                jsObject.specificValue = jsObject.value;
                delete jsObject.value;
            }

            if (jsObject.automaticValue === undefined) {
                jsObject.automaticValue = false;
            }
        },
        updateObjectValueHook: (enumMember: EnumMember, values: any) => {
            const project = ProjectEditor.getProject(enumMember);
            if (!values.automaticValue && values.specificValue == undefined) {
                project._store.updateObject(enumMember, {
                    specificValue: enumMember.value
                });
            } else if (
                values.automaticValue &&
                values.specificValue != undefined
            ) {
                project._store.updateObject(enumMember, {
                    specificValue: undefined
                });
            }
        },
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Enum Member",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validatorsRenderer.identifierValidator,
                                validators.unique({}, parent)
                            ]
                        }
                    ]
                },
                values: {},
                modal: true,
                backdrop: "static"
            });

            const enumMemberProperties: Partial<EnumMember> = {
                name: result.values.name,
                specificValue: undefined,
                automaticValue: true
            };

            const project = ProjectEditor.getProject(parent);

            const enumMember = createObject<EnumMember>(
                project._store,
                enumMemberProperties,
                EnumMember
            );

            return enumMember;
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            automaticValue: observable,
            specificValue: observable,
            value: computed
        });
    }

    get value(): number {
        if (!this.automaticValue) {
            return this.specificValue;
        }
        const parentArray = getParent(this) as EnumMember[];
        const index = parentArray.indexOf(this);
        if (index > 0) {
            return parentArray[index - 1].value + 1;
        }
        return 0;
    }
}

registerClass("EnumMember", EnumMember);

////////////////////////////////////////////////////////////////////////////////

export interface IEnum {
    name: string;
    members: IEnumMember[];
    get membersMap(): Map<string, IEnumMember>;
}

export class Enum extends EezObject implements IEnum {
    name: string;
    tags?: string;
    members: EnumMember[];

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                uniqueIdentifier: true
            },
            makeTagsProperty(),
            {
                name: "members",
                type: PropertyType.Array,
                typeClass: EnumMember
            }
        ],
        // the list of the enum members
        icon: (
            <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M3 6h.01M3 12h.01M3 18h.01M8 6h13M8 12h13M8 18h13" />
            </svg>
        ),
        propertiesPanelLabel: (enumObject: Enum) => {
            return `Enum: ${enumObject.name}`;
        },
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Enum",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validatorsRenderer.identifierValidator,
                                validators.unique({}, parent)
                            ]
                        }
                    ]
                },
                values: {},
                modal: true,
                backdrop: "static"
            });

            const enumProperties: Partial<Enum> = {
                name: result.values.name
            };

            const project = ProjectEditor.getProject(parent);

            const enumObject = createObject<Enum>(
                project._store,
                enumProperties,
                Enum
            );

            return enumObject;
        }
    };

    constructor() {
        super();

        makeObservable(this, {
            membersMap: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            tags: observable,
            members: observable
        });
    }

    get membersMap() {
        const map = new Map<string, EnumMember>();
        for (const member of this.members) {
            map.set(member.name, member);
        }
        return map;
    }
}

registerClass("Enum", Enum);

////////////////////////////////////////////////////////////////////////////////

// Names which are not allowed as the named expression name, because the same
// name is already used for something else in the expressions.
function getNamedExpressionNameConflict(
    namedExpression: NamedExpression,
    name: string
) {
    const project = ProjectEditor.getProject(namedExpression);

    if (
        project.allGlobalVariables.find(
            globalVariable => globalVariable.fullName == name
        )
    ) {
        return "global variable";
    }

    if (project.variables.enumsMap.get(name)) {
        return "enum";
    }

    if (project.importAsList.indexOf(name) != -1) {
        return "import";
    }

    const prefix = name + ".";

    if (
        Object.keys(builtInFunctions).find(functionName =>
            functionName.startsWith(prefix)
        )
    ) {
        return "built-in function namespace";
    }

    if (
        Object.keys(builtInConstants(project._store)).find(constantName =>
            constantName.startsWith(prefix)
        )
    ) {
        return "built-in constant namespace";
    }

    return undefined;
}

const NAMED_EXPRESSION_PARAMETERS_FORM_TEXT =
    'Comma separated parameter names, e.g. "a, b". Leave empty if there are no parameters. A named expression with parameters is used like a function call with the same number of arguments, e.g. add(1, 2), and one without parameters is used by its name only, e.g. IMPORTANT_NUMBER.';

export class NamedExpression extends EezObject implements INamedExpression {
    name: string;
    tags?: string;
    description?: string;
    parameters?: string;
    expression: string;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                uniqueIdentifier: true
            },
            makeTagsProperty(),
            {
                name: "description",
                type: PropertyType.MultilineText
            },
            {
                name: "parameters",
                type: PropertyType.String,
                monospaceFont: true,
                formText: NAMED_EXPRESSION_PARAMETERS_FORM_TEXT
            },
            {
                name: "expression",
                type: PropertyType.MultilineText,
                // for the search, find usages and rename
                expressionType: "any",
                flowProperty: "input",
                expressionParameterNames: (namedExpression: NamedExpression) =>
                    namedExpression.parameterNames,
                monospaceFont: true
            }
        ],
        icon: "material:functions",
        listLabel: (namedExpression: NamedExpression) =>
            namedExpressionSignature(namedExpression),
        propertiesPanelLabel: (namedExpression: NamedExpression) => {
            return `Named Expression: ${namedExpressionSignature(
                namedExpression
            )}`;
        },
        defaultValue: {
            expression: ""
        },
        check: (namedExpression: NamedExpression, messages: IMessage[]) => {
            if (!namedExpression.name) {
                messages.push(propertyNotSetMessage(namedExpression, "name"));
            } else {
                const conflict = getNamedExpressionNameConflict(
                    namedExpression,
                    namedExpression.name
                );
                if (conflict) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Duplicate name: ${conflict} with the name '${namedExpression.name}' already exists`,
                            getChildOfObject(namedExpression, "name")
                        )
                    );
                }
            }

            const parameterNames = namedExpression.parameterNames;
            for (let i = 0; i < parameterNames.length; i++) {
                const parameterName = parameterNames[i];
                if (
                    !parseIdentifier(parameterName) ||
                    parameterName.startsWith("$")
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Invalid parameter name '${parameterName}'`,
                            getChildOfObject(namedExpression, "parameters")
                        )
                    );
                } else if (parameterNames.indexOf(parameterName) != i) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Duplicate parameter name '${parameterName}'`,
                            getChildOfObject(namedExpression, "parameters")
                        )
                    );
                }
            }

            if (!namedExpression.expression?.trim()) {
                messages.push(
                    propertyNotSetMessage(namedExpression, "expression")
                );
            } else {
                try {
                    checkNamedExpressionDefinition(
                        ProjectEditor.getProject(namedExpression),
                        namedExpression
                    );
                } catch (err) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Invalid expression: ${err}`,
                            getChildOfObject(namedExpression, "expression")
                        )
                    );
                }
            }
        },
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Named Expression",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validatorsRenderer.identifierValidator,
                                validators.unique({}, parent)
                            ]
                        },
                        {
                            name: "parameters",
                            type: "string",
                            formText: NAMED_EXPRESSION_PARAMETERS_FORM_TEXT
                        },
                        {
                            name: "expression",
                            type: "string",
                            validators: [validators.required]
                        }
                    ]
                },
                values: {},
                modal: true,
                backdrop: "static"
            });

            const namedExpressionProperties: Partial<NamedExpression> = {
                name: result.values.name,
                parameters:
                    parseNamedExpressionParameters(
                        result.values.parameters
                    ).join(", ") || undefined,
                expression: result.values.expression
            };

            const project = ProjectEditor.getProject(parent);

            const namedExpression = createObject<NamedExpression>(
                project._store,
                namedExpressionProperties,
                NamedExpression
            );

            return namedExpression;
        }
    };

    constructor() {
        super();

        makeObservable(this, {
            parameterNames: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            tags: observable,
            description: observable,
            parameters: observable,
            expression: observable
        });
    }

    get parameterNames() {
        return parseNamedExpressionParameters(this.parameters);
    }
}

registerClass("NamedExpression", NamedExpression);

////////////////////////////////////////////////////////////////////////////////

export class ProjectVariables extends EezObject {
    globalVariables: Variable[];
    structures: Structure[];
    enums: Enum[];
    namedExpressions: NamedExpression[];

    static classInfo: ClassInfo = {
        label: () => "Variables",
        properties: [
            {
                name: "globalVariables",
                type: PropertyType.Array,
                typeClass: Variable,
                hideInPropertyGrid: true,
                // (the check of the variables feature is not called: the
                // variables object has no property info)
                check: (globalVariables: IEezObject, messages: IMessage[]) =>
                    checkIds(
                        getProjectStore(globalVariables),
                        "global variable",
                        globalVariables,
                        messages
                    )
            },
            {
                name: "structures",
                type: PropertyType.Array,
                typeClass: Structure,
                hideInPropertyGrid: true
            },
            {
                name: "enums",
                type: PropertyType.Array,
                typeClass: Enum,
                hideInPropertyGrid: true
            },
            {
                name: "namedExpressions",
                type: PropertyType.Array,
                typeClass: NamedExpression,
                hideInPropertyGrid: true
            }
        ],
        icon: VARIABLE_ICON,
        defaultValue: {
            globalVariables: [],
            structures: [],
            enums: [],
            namedExpressions: []
        },
        beforeLoadHook(object, jsObject) {
            if (!jsObject.namedExpressions) {
                jsObject.namedExpressions = [];
            }
        }
    };

    constructor() {
        super();

        makeObservable(this, {
            enumsMap: keepAliveComputed(),
            structsMap: keepAliveComputed(),
            namedExpressionsMap: keepAliveComputed()
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            globalVariables: observable,
            structures: observable,
            enums: observable,
            namedExpressions: observable
        });
    }

    get namedExpressionsMap() {
        const map = new Map<string, INamedExpression>();
        for (const namedExpression of this.namedExpressions ?? []) {
            if (namedExpression.name) {
                map.set(namedExpression.name, namedExpression);
            }
        }
        return map;
    }

    get enumsMap() {
        const map = new Map<string, IEnum>();

        for (const enumDef of this.enums) {
            map.set(enumDef.name, enumDef);
        }

        const projectStore = ProjectEditor.getProjectStore(this);
        const systemEnums = getSystemEnums(projectStore);
        for (const enumDef of systemEnums) {
            map.set(enumDef.name, enumDef);
        }
        return map;
    }

    get structsMap() {
        const map = new Map<string, IStructure>();
        for (const structure of this.structures) {
            map.set(structure.name, structure);
        }
        for (const structure of SYSTEM_STRUCTURES) {
            map.set(structure.name, structure);
        }
        return map;
    }
}

registerClass("ProjectVariables", ProjectVariables);

////////////////////////////////////////////////////////////////////////////////

const feature: ProjectEditorFeature = {
    name: "eezstudio-project-feature-variables",
    version: "0.1.0",
    description: "Variables, Structures and Enums",
    author: "EEZ",
    authorLogo: "../eez-studio-ui/_images/eez_logo.png",
    displayName: "Variables",
    mandatory: true,
    key: "variables",
    type: PropertyType.Object,
    typeClass: ProjectVariables,
    icon: VARIABLE_ICON,
    create: () => {
        return {
            globalVariables: [],
            structures: [],
            enums: [],
            namedExpressions: []
        };
    },
    check: (projectStore, object: EezObject[], messages: IMessage[]) => {
        if (object.length > 32000) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    "Max. 32000 global variables are supported",
                    object
                )
            );
        }
    }
};

export default feature;
