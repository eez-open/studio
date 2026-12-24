// Tree nodes for BB3 module field group variables in the Global Variables list.
// Each field group variable expands into its elements and scalar fields;
// selecting a scalar field lets the user edit its per-field specialization
// properties (stored in the parent variable's bb3ModuleFieldValues, inheriting
// unset properties from the associated structure member or parent variable).

import React from "react";
import { computed, makeObservable } from "mobx";
import classNames from "classnames";

import {
    ClassInfo,
    EezObject,
    IEezObject,
    PropertyInfo,
    PropertyType,
    getParent,
    setId,
    setParent
} from "project-editor/core/object";
import type { IMenuItem } from "project-editor/core/menu";
import {
    createObject,
    getProjectStore,
    isObjectExists,
    type IContextMenuContext,
    type ProjectStore
} from "project-editor/store";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { VARIABLE_ICON } from "project-editor/ui-components/icons";
import {
    getArrayElementTypeFromType,
    isArrayType,
    isBB3ModuleFieldType
} from "project-editor/features/variable/value-type";
import {
    isBB3ModuleFieldSampledType,
    isBB3ModuleFieldTrace
} from "project-editor/features/variable/bb3-module-field-unit";
import {
    BB3_MODULE_FIELD_ELEMENT_PROPERTIES,
    type BB3ModuleFieldRuleValues,
    getBB3ModuleFieldArrayCount,
    getBB3ModuleFieldStructure,
    isBB3ModuleFieldGroup,
    isBB3ModuleFieldPropertyUnused
} from "project-editor/features/variable/bb3-module-field-groups";
import {
    BB3ModuleFieldValue,
    isBB3ModuleFieldSwitchDisabled,
    makeBB3ModuleFieldProperties,
    type Structure,
    StructureField,
    Variable
} from "project-editor/features/variable/variable";

////////////////////////////////////////////////////////////////////////////////
// Updating / resetting per-field specialization values on the parent variable

export function setBB3ModuleFieldValue(
    projectStore: ProjectStore,
    variable: Variable,
    path: string,
    propertyName: string,
    value: any
) {
    const wasCombineCommands = projectStore.undoManager.combineCommands;
    if (!wasCombineCommands) {
        projectStore.undoManager.setCombineCommands(true);
    }
    try {
        const existing = variable.bb3ModuleFieldValues?.find(
            v => v.path == path
        );
        if (existing) {
            projectStore.updateObject(existing, {
                [propertyName]: value
            });
        } else {
            if (!variable.bb3ModuleFieldValues) {
                projectStore.updateObject(variable, {
                    bb3ModuleFieldValues: []
                });
            }
            projectStore.addObject(
                variable.bb3ModuleFieldValues!,
                createObject<BB3ModuleFieldValue>(
                    projectStore,
                    { path, [propertyName]: value },
                    BB3ModuleFieldValue
                )
            );
        }
    } finally {
        if (!wasCombineCommands) {
            projectStore.undoManager.setCombineCommands(false);
        }
    }
}

export function resetBB3ModuleFieldValue(
    projectStore: ProjectStore,
    variable: Variable,
    path: string,
    propertyName: string
) {
    const existing = variable.bb3ModuleFieldValues?.find(v => v.path == path);
    if (!existing) {
        return;
    }

    const others = BB3_MODULE_FIELD_ELEMENT_PROPERTIES.filter(
        name => name != propertyName && existing[name] !== undefined
    );

    const wasCombineCommands = projectStore.undoManager.combineCommands;
    if (!wasCombineCommands) {
        projectStore.undoManager.setCombineCommands(true);
    }
    try {
        if (others.length > 0) {
            projectStore.updateObject(existing, {
                [propertyName]: undefined
            });
        } else if (variable.bb3ModuleFieldValues!.length > 1) {
            projectStore.deleteObject(existing);
        } else {
            projectStore.updateObject(variable, {
                bb3ModuleFieldValues: undefined
            });
        }
    } finally {
        if (!wasCombineCommands) {
            projectStore.undoManager.setCombineCommands(false);
        }
    }
}

export function resetBB3ModuleFieldValuesForPaths(
    projectStore: ProjectStore,
    variable: Variable,
    paths: Set<string>
) {
    const values = variable.bb3ModuleFieldValues;
    if (!values || values.length == 0) {
        return;
    }

    const toDelete = values.filter(v => paths.has(v.path));
    if (toDelete.length == 0) {
        return;
    }

    const wasCombineCommands = projectStore.undoManager.combineCommands;
    if (!wasCombineCommands) {
        projectStore.undoManager.setCombineCommands(true);
    }
    try {
        if (toDelete.length == values.length) {
            projectStore.updateObject(variable, {
                bb3ModuleFieldValues: undefined
            });
        } else {
            for (const entry of toDelete) {
                projectStore.deleteObject(entry);
            }
        }
    } finally {
        if (!wasCombineCommands) {
            projectStore.undoManager.setCombineCommands(false);
        }
    }
}

////////////////////////////////////////////////////////////////////////////////
// Inherited source label for PropertyMenu ("<structure>.<member>" or "<var>")

class BB3ModuleFieldMemberName extends EezObject {
    static classInfo: ClassInfo = {
        properties: [],
        label: (object: BB3ModuleFieldMemberName) => object._text
    };

    constructor(public _text: string) {
        super();
    }
}

function getMemberName(member: Variable | StructureField) {
    if (member instanceof StructureField) {
        const structure = getParent(getParent(member)) as Structure;
        return new BB3ModuleFieldMemberName(`${structure.name}.${member.name}`);
    }
    return new BB3ModuleFieldMemberName(member.name);
}

////////////////////////////////////////////////////////////////////////////////
// Specialization PropertyInfos for a scalar field in a field group

let specializationPropertyInfos: PropertyInfo[] | undefined;

function getSpecializationPropertyInfos(): PropertyInfo[] {
    if (!specializationPropertyInfos) {
        specializationPropertyInfos = [
            {
                name: "defaultValue",
                displayName: "Default value",
                type: PropertyType.String,
                monospaceFont: true,
                inheritable: true
            },
            {
                name: "persistent",
                displayName: "Persistent",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                inheritable: true
            },
            ...makeBB3ModuleFieldProperties().map(propertyInfo => ({
                ...propertyInfo,
                inheritable: true,
                propertyGridGroup: undefined,
                disabled: (object: BB3ModuleFieldGroupField) => {
                    const ruleValues = object.effectiveRuleValues;
                    return (
                        !ruleValues ||
                        isBB3ModuleFieldPropertyUnused(
                            ruleValues,
                            propertyInfo.name
                        )
                    );
                }
            }))
        ];
    }
    return specializationPropertyInfos;
}

////////////////////////////////////////////////////////////////////////////////
// Context menu helper ("Reset All Properties") for field group tree nodes

function extendFieldGroupNodeContextMenu(
    _object: IEezObject,
    _context: IContextMenuContext,
    objects: IEezObject[],
    menuItems: IMenuItem[],
    editable: boolean
) {
    if (!editable) {
        return;
    }

    const pathsByVariable = new Map<Variable, Set<string>>();
    let totalModified = 0;

    const collectFieldPaths = (node: BB3ModuleFieldGroupNode) => {
        if (node instanceof BB3ModuleFieldGroupField) {
            if (node.numValues > 0) {
                totalModified += node.numValues;
                let set = pathsByVariable.get(node.variable);
                if (!set) {
                    set = new Set();
                    pathsByVariable.set(node.variable, set);
                }
                set.add(node.path);
            }
        } else if (node instanceof BB3ModuleFieldGroupElement) {
            for (const child of node.childrenNodes) {
                collectFieldPaths(child);
            }
        }
    };

    for (const selected of objects) {
        if (selected instanceof BB3ModuleFieldGroupNode) {
            collectFieldPaths(selected);
        }
    }

    if (totalModified > 0) {
        if (menuItems.length > 0) {
            menuItems.push({ type: "separator" });
        }
        menuItems.push({
            label: "Reset All Properties",
            click: () => {
                const firstVariable = pathsByVariable.keys().next().value!;
                const projectStore = getProjectStore(firstVariable);
                const wasCombineCommands =
                    projectStore.undoManager.combineCommands;
                if (!wasCombineCommands) {
                    projectStore.undoManager.setCombineCommands(true);
                }
                try {
                    for (const [variable, paths] of pathsByVariable) {
                        resetBB3ModuleFieldValuesForPaths(
                            projectStore,
                            variable,
                            paths
                        );
                    }
                } finally {
                    if (!wasCombineCommands) {
                        projectStore.undoManager.setCombineCommands(false);
                    }
                }
            }
        });
    }
}

////////////////////////////////////////////////////////////////////////////////
// Tree node classes

export abstract class BB3ModuleFieldGroupNode extends EezObject {
    constructor(
        public variable: Variable,
        public relativePath: string,
        public token: string,
        public isRootArrayElement: boolean
    ) {
        super();

        makeObservable(this, {
            path: computed,
            label: computed
        });
    }

    get path() {
        return this.variable.name + this.relativePath;
    }

    get label() {
        return this.isRootArrayElement
            ? this.variable.name + this.token
            : this.token;
    }

    abstract get numValues(): number;
    abstract get isValid(): boolean;
}

// Non-leaf container node (e.g. "ain[0]", "ch[1]", or a nested struct member)
export class BB3ModuleFieldGroupElement extends BB3ModuleFieldGroupNode {
    constructor(
        variable: Variable,
        relativePath: string,
        token: string,
        isRootArrayElement: boolean
    ) {
        super(variable, relativePath, token, isRootArrayElement);

        makeObservable(this, {
            childrenNodes: computed,
            numValues: computed,
            isValid: computed
        });
    }

    get childrenNodes(): BB3ModuleFieldGroupNode[] {
        return (
            getTreeState(this.variable).tree.childrenByElement.get(
                this.relativePath
            ) ?? []
        );
    }

    get numValues(): number {
        let count = 0;
        for (const child of this.childrenNodes) {
            count += child.numValues;
        }
        return count;
    }

    get isValid(): boolean {
        return (
            isObjectExists(this.variable) &&
            getTreeState(this.variable).tree.childrenByElement.has(
                this.relativePath
            )
        );
    }

    static classInfo: ClassInfo = {
        properties: [],
        hideInProperties: true,
        notDraggable: true,
        sortChildrenInTree: false,
        icon: VARIABLE_ICON,
        label: (node: BB3ModuleFieldGroupElement) => node.path,
        propertiesPanelLabel: (node: BB3ModuleFieldGroupElement) =>
            `Field group element: ${node.path}`,
        listLabel: (node: BB3ModuleFieldGroupElement) => {
            const numValues = node.numValues;
            return (
                <span className={classNames({ "fw-bold": numValues > 0 })}>
                    {node.label}
                    {numValues > 0 && ` (${numValues})`}
                </span>
            );
        },
        isObjectExists: (node: BB3ModuleFieldGroupElement) => node.isValid,
        extendContextMenu: extendFieldGroupNodeContextMenu
    };
}

// Leaf scalar field node (e.g. "ain[0].value" or "x[0]") whose properties edit
// the per-field specialization on the parent variable.
export class BB3ModuleFieldGroupField extends BB3ModuleFieldGroupNode {
    constructor(
        variable: Variable,
        relativePath: string,
        token: string,
        isRootArrayElement: boolean
    ) {
        super(variable, relativePath, token, isRootArrayElement);

        makeObservable(this, {
            descriptor: computed,
            type: computed,
            member: computed,
            fieldValue: computed,
            numValues: computed,
            isValid: computed,
            effectiveRuleValues: computed,
            effectivePersistent: computed,
            defaultValue: computed,
            persistent: computed,
            bb3ModuleFieldUnit: computed,
            bb3ModuleFieldResolution: computed,
            bb3ModuleFieldMin: computed,
            bb3ModuleFieldMax: computed,
            bb3ModuleFieldUpdatePeriod: computed,
            bb3ModuleFieldSampled: computed,
            bb3ModuleFieldMaxSampleRate: computed,
            bb3ModuleFieldLabel: computed,
            bb3ModuleFieldColor: computed,
            bb3ModuleFieldBits: computed,
            bb3ModuleFieldChannel: computed,
            bb3ModuleFieldTrackingRole: computed,
            bb3ModuleFieldCoupling: computed,
            bb3ModuleFieldTrace: computed,
            bb3ModuleFieldTracePoints: computed,
            bb3ModuleFieldProduct: computed,
            bb3ModuleFieldSetValue: computed
        });
    }

    get descriptor(): BB3ModuleFieldDescriptor | undefined {
        return getTreeState(this.variable).tree.descriptorByField.get(
            this.relativePath
        );
    }

    get type(): string | undefined {
        return this.descriptor?.type;
    }

    get member(): Variable | StructureField | undefined {
        return this.descriptor?.member;
    }

    get fieldValue(): BB3ModuleFieldValue | undefined {
        return this.variable.bb3ModuleFieldValues?.find(
            v => v.path == this.path
        );
    }

    get numValues(): number {
        const value = this.fieldValue;
        if (!value) {
            return 0;
        }
        return BB3_MODULE_FIELD_ELEMENT_PROPERTIES.filter(
            propertyName => value[propertyName] !== undefined
        ).length;
    }

    get isValid(): boolean {
        return isObjectExists(this.variable) && this.descriptor != undefined;
    }

    get effectiveRuleValues(): BB3ModuleFieldRuleValues | undefined {
        const descriptor = this.descriptor;
        if (!descriptor) {
            return undefined;
        }
        const value = this.fieldValue;
        const member = descriptor.member;
        const get = <K extends keyof BB3ModuleFieldRuleValues>(prop: K) =>
            value && (value as any)[prop] !== undefined
                ? (value as any)[prop]
                : (member as any)[prop];
        return {
            type: descriptor.type,
            bb3ModuleFieldSampled: get("bb3ModuleFieldSampled"),
            bb3ModuleFieldMaxSampleRate: get("bb3ModuleFieldMaxSampleRate"),
            bb3ModuleFieldTrackingRole: get("bb3ModuleFieldTrackingRole"),
            bb3ModuleFieldTrace: get("bb3ModuleFieldTrace"),
            bb3ModuleFieldProduct: get("bb3ModuleFieldProduct")
        };
    }

    get effectivePersistent(): boolean {
        const value = this.fieldValue;
        if (value && value.persistent !== undefined) {
            return value.persistent;
        }
        return !!this.member?.persistent;
    }

    get defaultValue() {
        return this.fieldValue?.defaultValue;
    }
    get persistent() {
        return this.fieldValue?.persistent;
    }
    get bb3ModuleFieldUnit() {
        return this.fieldValue?.bb3ModuleFieldUnit;
    }
    get bb3ModuleFieldResolution() {
        return this.fieldValue?.bb3ModuleFieldResolution;
    }
    get bb3ModuleFieldMin() {
        return this.fieldValue?.bb3ModuleFieldMin;
    }
    get bb3ModuleFieldMax() {
        return this.fieldValue?.bb3ModuleFieldMax;
    }
    get bb3ModuleFieldUpdatePeriod() {
        return this.fieldValue?.bb3ModuleFieldUpdatePeriod;
    }
    get bb3ModuleFieldSampled() {
        return this.fieldValue?.bb3ModuleFieldSampled;
    }
    get bb3ModuleFieldMaxSampleRate() {
        return this.fieldValue?.bb3ModuleFieldMaxSampleRate;
    }
    get bb3ModuleFieldLabel() {
        return this.fieldValue?.bb3ModuleFieldLabel;
    }
    get bb3ModuleFieldColor() {
        return this.fieldValue?.bb3ModuleFieldColor;
    }
    get bb3ModuleFieldBits() {
        return this.fieldValue?.bb3ModuleFieldBits;
    }
    get bb3ModuleFieldChannel() {
        return this.fieldValue?.bb3ModuleFieldChannel;
    }
    get bb3ModuleFieldTrackingRole() {
        return this.fieldValue?.bb3ModuleFieldTrackingRole;
    }
    get bb3ModuleFieldCoupling() {
        return this.fieldValue?.bb3ModuleFieldCoupling;
    }
    get bb3ModuleFieldTrace() {
        return this.fieldValue?.bb3ModuleFieldTrace;
    }
    get bb3ModuleFieldTracePoints() {
        return this.fieldValue?.bb3ModuleFieldTracePoints;
    }
    get bb3ModuleFieldProduct() {
        return this.fieldValue?.bb3ModuleFieldProduct;
    }
    get bb3ModuleFieldSetValue() {
        return this.fieldValue?.bb3ModuleFieldSetValue;
    }

    static classInfo: ClassInfo = {
        get properties() {
            return getSpecializationPropertyInfos();
        },
        isPropertyMenuSupported: true,
        notDraggable: true,
        sortChildrenInTree: false,
        icon: VARIABLE_ICON,
        label: (node: BB3ModuleFieldGroupField) => node.path,
        propertiesPanelLabel: (node: BB3ModuleFieldGroupField) =>
            node.type
                ? `Module field: ${node.path} (${node.type})`
                : `Module field: ${node.path}`,
        listLabel: (node: BB3ModuleFieldGroupField) => {
            const numValues = node.numValues;
            const ruleValues = node.effectiveRuleValues;
            const isTraceOn = ruleValues && isBB3ModuleFieldTrace(ruleValues);
            const isSampledOn =
                ruleValues &&
                !isTraceOn &&
                isBB3ModuleFieldSampledType(ruleValues.type) &&
                !!ruleValues.bb3ModuleFieldSampled;

            return (
                <>
                    {node.effectivePersistent && (
                        <span className="EezStudio_ListLabel_Badge">
                            PERSISTENT
                        </span>
                    )}
                    {isSampledOn && (
                        <span className="EezStudio_ListLabel_Badge">
                            SAMPLED
                        </span>
                    )}
                    {isTraceOn && (
                        <span className="EezStudio_ListLabel_Badge">TRACE</span>
                    )}
                    <span className={classNames({ "fw-bold": numValues > 0 })}>
                        {node.label}
                        {numValues > 0 && ` (${numValues})`}
                    </span>
                    {node.type && (
                        <em
                            className="font-monospace"
                            style={{ opacity: 0.5, marginLeft: 8 }}
                        >
                            {node.type}
                        </em>
                    )}
                </>
            );
        },
        getInheritedValue: (
            node: BB3ModuleFieldGroupField,
            propertyName: string
        ) => {
            const member = node.member;
            if (!member) {
                return undefined;
            }
            return {
                value: (member as any)[propertyName],
                source: getMemberName(member)
            };
        },
        updateObject: (node: BB3ModuleFieldGroupField, values: any) => {
            const projectStore = getProjectStore(node.variable);
            const wasCombineCommands =
                projectStore.undoManager.combineCommands;
            if (!wasCombineCommands) {
                projectStore.undoManager.setCombineCommands(true);
            }
            try {
                for (const propertyName in values) {
                    if (Object.prototype.hasOwnProperty.call(values, propertyName)) {
                        const value = values[propertyName];
                        if (value === undefined) {
                            resetBB3ModuleFieldValue(
                                projectStore,
                                node.variable,
                                node.path,
                                propertyName
                            );
                        } else {
                            setBB3ModuleFieldValue(
                                projectStore,
                                node.variable,
                                node.path,
                                propertyName,
                                value
                            );
                        }
                    }
                }
            } finally {
                if (!wasCombineCommands) {
                    projectStore.undoManager.setCombineCommands(false);
                }
            }
        },
        isObjectExists: (node: BB3ModuleFieldGroupField) => node.isValid,
        extendContextMenu: extendFieldGroupNodeContextMenu
    };
}

////////////////////////////////////////////////////////////////////////////////
// Per-variable cached tree state

interface BB3ModuleFieldDescriptor {
    type: string;
    member: Variable | StructureField;
}

class BB3ModuleFieldGroupTreeState {
    private elements = new Map<string, BB3ModuleFieldGroupElement>();
    private fields = new Map<string, BB3ModuleFieldGroupField>();

    constructor(public variable: Variable) {
        makeObservable(this, {
            tree: computed
        });
    }

    private getOrCreateElement(
        parent: IEezObject,
        relativePath: string,
        token: string,
        isRootArrayElement: boolean
    ): BB3ModuleFieldGroupElement {
        let node = this.elements.get(relativePath);
        if (!node) {
            node = new BB3ModuleFieldGroupElement(
                this.variable,
                relativePath,
                token,
                isRootArrayElement
            );
            const projectStore = getProjectStore(this.variable);
            const id = projectStore.getChildId();
            setId(projectStore, node, id);
            node.objID = id;
            this.elements.set(relativePath, node);
        }
        setParent(node, parent);
        return node;
    }

    private getOrCreateField(
        parent: IEezObject,
        relativePath: string,
        token: string,
        isRootArrayElement: boolean
    ): BB3ModuleFieldGroupField {
        let node = this.fields.get(relativePath);
        if (!node) {
            node = new BB3ModuleFieldGroupField(
                this.variable,
                relativePath,
                token,
                isRootArrayElement
            );
            const projectStore = getProjectStore(this.variable);
            const id = projectStore.getChildId();
            setId(projectStore, node, id);
            node.objID = id;
            this.fields.set(relativePath, node);
        }
        setParent(node, parent);
        return node;
    }

    // Builds the tree of elements and scalar fields of the group variable.
    // Depends only on the variable/structure schema (not on bb3ModuleFieldValues)
    // so editing per-field values never rebuilds the tree or resets tree state.
    get tree() {
        const rootChildren: BB3ModuleFieldGroupNode[] = [];
        const childrenByElement = new Map<string, BB3ModuleFieldGroupNode[]>();
        const descriptorByField = new Map<string, BB3ModuleFieldDescriptor>();

        const variable = this.variable;
        const project = ProjectEditor.getProject(variable);
        if (
            !project ||
            isBB3ModuleFieldSwitchDisabled(variable) ||
            !isBB3ModuleFieldGroup(variable)
        ) {
            return { rootChildren, childrenByElement, descriptorByField };
        }

        const addValue = (
            parentObject: IEezObject,
            outChildren: BB3ModuleFieldGroupNode[],
            type: string,
            size: number | undefined,
            source: Variable | StructureField,
            parentRelPath: string,
            memberName: string | undefined,
            visitedStructures: Set<Structure>
        ) => {
            if (isArrayType(type)) {
                const elementType = getArrayElementTypeFromType(type)!;
                const count = getBB3ModuleFieldArrayCount(size);
                for (let i = 0; i < count; i++) {
                    const relPath =
                        memberName != undefined
                            ? `${parentRelPath}.${memberName}[${i}]`
                            : `${parentRelPath}[${i}]`;
                    const token =
                        memberName != undefined
                            ? `${memberName}[${i}]`
                            : `[${i}]`;
                    const isRootArrayElement =
                        memberName == undefined && parentRelPath == "";
                    addElement(
                        parentObject,
                        outChildren,
                        elementType,
                        source,
                        relPath,
                        token,
                        isRootArrayElement,
                        visitedStructures
                    );
                }
            } else if (memberName != undefined) {
                const relPath = `${parentRelPath}.${memberName}`;
                addElement(
                    parentObject,
                    outChildren,
                    type,
                    source,
                    relPath,
                    memberName,
                    false,
                    visitedStructures
                );
            } else {
                const structure = getBB3ModuleFieldStructure(project, type);
                if (!structure || visitedStructures.has(structure)) {
                    return;
                }
                visitedStructures.add(structure);
                for (const member of structure.fields) {
                    addValue(
                        parentObject,
                        outChildren,
                        member.type,
                        member.size,
                        member,
                        parentRelPath,
                        member.name,
                        visitedStructures
                    );
                }
                visitedStructures.delete(structure);
            }
        };

        const addElement = (
            parentObject: IEezObject,
            outChildren: BB3ModuleFieldGroupNode[],
            type: string,
            source: Variable | StructureField,
            relPath: string,
            token: string,
            isRootArrayElement: boolean,
            visitedStructures: Set<Structure>
        ) => {
            if (isBB3ModuleFieldType(type)) {
                if (descriptorByField.has(relPath)) {
                    return;
                }
                const fieldNode = this.getOrCreateField(
                    parentObject,
                    relPath,
                    token,
                    isRootArrayElement
                );
                descriptorByField.set(relPath, { type, member: source });
                outChildren.push(fieldNode);
                return;
            }

            const structure = getBB3ModuleFieldStructure(project, type);
            if (
                !structure ||
                visitedStructures.has(structure) ||
                childrenByElement.has(relPath)
            ) {
                return;
            }

            const elementNode = this.getOrCreateElement(
                parentObject,
                relPath,
                token,
                isRootArrayElement
            );
            const elementChildren: BB3ModuleFieldGroupNode[] = [];

            visitedStructures.add(structure);
            for (const member of structure.fields) {
                addValue(
                    elementNode,
                    elementChildren,
                    member.type,
                    member.size,
                    member,
                    relPath,
                    member.name,
                    visitedStructures
                );
            }
            visitedStructures.delete(structure);

            if (elementChildren.length > 0) {
                childrenByElement.set(relPath, elementChildren);
                outChildren.push(elementNode);
            }
        };

        addValue(
            variable,
            rootChildren,
            variable.type,
            variable.size,
            variable,
            "",
            undefined,
            new Set()
        );

        return { rootChildren, childrenByElement, descriptorByField };
    }
}

const treeStates = new WeakMap<Variable, BB3ModuleFieldGroupTreeState>();

function getTreeState(variable: Variable) {
    let state = treeStates.get(variable);
    if (!state) {
        state = new BB3ModuleFieldGroupTreeState(variable);
        treeStates.set(variable, state);
    }
    return state;
}

export function getGlobalVariableTreeChildren(
    object: IEezObject
): IEezObject[] | undefined {
    if (object instanceof Variable) {
        const children = getTreeState(object).tree.rootChildren;
        return children.length > 0 ? children : undefined;
    }
    if (object instanceof BB3ModuleFieldGroupElement) {
        return object.childrenNodes;
    }
    return undefined;
}
