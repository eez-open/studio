// The per-field values of a BB3 module field group in the property panel of
// the group variable: on the left the tree of the elements and fields of the
// group (a field or an element with values set per field is bold, with their
// number), on the right the module field properties of the selected field.
// A property not set per field shows the value of the member of the structure
// (for an array of a scalar: of the variable), inherited as in the property
// grid of a style: editing it sets it per field, the property menu shows which
// it is and resets it. The values are in the variable (bb3ModuleFieldValues,
// one object per field with only the set properties).

import React from "react";
import { computed, makeObservable, observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import {
    ClassInfo,
    EezObject,
    IEezObject,
    PropertyInfo,
    PropertyProps,
    PropertyType,
    getParent,
    setParent
} from "project-editor/core/object";
import { createObject } from "project-editor/store";
import { ProjectContext } from "project-editor/project/context";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { ITreeNode, Tree } from "eez-studio-ui/tree";
import { PropertyMenu } from "project-editor/ui-components/PropertyGrid/PropertyMenu";
import {
    BB3_MODULE_FIELD_ELEMENT_PROPERTIES,
    type BB3ModuleField,
    getBB3ModuleFieldsOfVariable,
    isBB3ModuleFieldPropertyUnused
} from "project-editor/features/variable/bb3-module-field-groups";
import {
    BB3ModuleFieldValue,
    makeBB3ModuleFieldProperties,
    type Structure,
    StructureField,
    type Variable
} from "project-editor/features/variable/variable";

// the selected field of each group variable (objID -> path) while Studio runs
const selectedPaths = observable.map<string, string>();

// The tree scrolls when it is higher than the property grid, less this space
// above and below.
const TREE_MAX_HEIGHT_PADDING = 16;

// The element the property grid scrolls in: of the ancestors that can scroll,
// the lowest one (the others grow with their content, e.g. the property grid
// in the properties panel body).
function getScrollParent(element: HTMLElement) {
    let result: HTMLElement | undefined;
    for (
        let parent = element.parentElement;
        parent;
        parent = parent.parentElement
    ) {
        const overflowY = getComputedStyle(parent).overflowY;
        if (
            (overflowY == "auto" || overflowY == "scroll") &&
            (!result || parent.clientHeight < result.clientHeight)
        ) {
            result = parent;
        }
    }
    return result;
}

// the properties of a field, in the order of a member of a structure,
// inherited from the member
let valuePropertyInfos: PropertyInfo[] | undefined;

function getValuePropertyInfos() {
    if (!valuePropertyInfos) {
        valuePropertyInfos = [
            {
                name: "defaultValue",
                displayName: "Default value",
                type: PropertyType.String,
                monospaceFont: true
            },
            {
                name: "persistent",
                displayName: "Persistent",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            ...makeBB3ModuleFieldProperties().map(propertyInfo => ({
                ...propertyInfo,
                disabled: undefined,
                propertyGridGroup: undefined
            }))
        ].map(propertyInfo => ({ ...propertyInfo, inheritable: true }));
    }
    return valuePropertyInfos;
}

// What the property menu says a property is inherited from: the member as
// <structure>.<member> (e.g. ain.value), or the variable of an array of a
// scalar.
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

// The property of a field for the property editor and the property menu: the
// value set per field (undefined if not set) and the one of the member it
// inherits. A transient object in the variable, so the editors find the
// project (e.g. the colors of a themed color).
class BB3ModuleFieldValueHolder extends EezObject {
    [propertyName: string]: any;

    static classInfo: ClassInfo = {
        properties: [],
        getInheritedValue: (holder: BB3ModuleFieldValueHolder) => ({
            value: holder._inheritedValue,
            source: holder._inheritedFrom
        })
    };

    constructor(
        variable: Variable,
        propertyName: string,
        value: any,
        public _inheritedValue: any,
        public _inheritedFrom: IEezObject | undefined
    ) {
        super();
        this[propertyName] = value;
        setParent(this, variable);
    }
}

type TreeNodeData = string | undefined;

export const BB3ModuleFieldValuesProperty = observer(
    class BB3ModuleFieldValuesProperty extends React.Component<PropertyProps> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        rootRef = React.createRef<HTMLDivElement>();
        resizeObserver: ResizeObserver | undefined;
        // the height of the property grid, less the padding; undefined until
        // it is known
        treeMaxHeight: number | undefined = undefined;

        constructor(props: PropertyProps) {
            super(props);

            makeObservable(this, {
                fields: computed,
                values: computed,
                selectedPath: computed,
                rootNode: computed,
                treeMaxHeight: observable
            });
        }

        componentDidMount() {
            const scrollParent =
                this.rootRef.current && getScrollParent(this.rootRef.current);
            if (scrollParent) {
                this.resizeObserver = new ResizeObserver(() => {
                    runInAction(() => {
                        this.treeMaxHeight = Math.max(
                            scrollParent.clientHeight -
                                2 * TREE_MAX_HEIGHT_PADDING,
                            0
                        );
                    });
                });
                this.resizeObserver.observe(scrollParent);
            }
        }

        componentWillUnmount() {
            this.resizeObserver?.disconnect();
        }

        get variable() {
            return this.props.objects[0] as Variable;
        }

        get fields() {
            return getBB3ModuleFieldsOfVariable(
                this.context.project,
                this.variable
            );
        }

        get values() {
            const values = new Map<string, BB3ModuleFieldValue>();
            for (const value of this.variable.bb3ModuleFieldValues ?? []) {
                values.set(value.path, value);
            }
            return values;
        }

        get selectedPath() {
            const path = selectedPaths.get(this.variable.objID);
            return path && this.fields.some(field => field.name == path)
                ? path
                : this.fields[0]?.name;
        }

        getNumValues(path: string) {
            const value = this.values.get(path);
            return value
                ? BB3_MODULE_FIELD_ELEMENT_PROPERTIES.filter(
                      propertyName => value[propertyName] !== undefined
                  ).length
                : 0;
        }

        // A node for each element ("ain[1]", a member with its index "ch[2]")
        // and each field (the member name, or "x[3]" in an array of a scalar).
        get rootNode(): ITreeNode<TreeNodeData> {
            const variable = this.variable;

            const root: ITreeNode<TreeNodeData> = {
                id: "",
                label: "",
                children: [],
                selected: false,
                expanded: true
            };
            const labels = new Map<ITreeNode, string>();
            const nodes = new Map<string, ITreeNode<TreeNodeData>>();

            for (const field of this.fields) {
                const tokens =
                    field.name
                        .substring(variable.name.length)
                        .match(/\[\d+\]|\.[A-Za-z_][A-Za-z0-9_]*/g) ?? [];

                let parent = root;
                let path = variable.name;
                let i = 0;
                while (i < tokens.length) {
                    let label: string;
                    if (tokens[i].startsWith("[")) {
                        label = variable.name + tokens[i];
                    } else {
                        label = tokens[i].substring(1);
                    }
                    path += tokens[i++];
                    while (i < tokens.length && tokens[i].startsWith("[")) {
                        label += tokens[i];
                        path += tokens[i++];
                    }

                    let node = nodes.get(path);
                    if (!node) {
                        node = {
                            id: path,
                            label,
                            children: [],
                            selected: false,
                            expanded: true
                        };
                        labels.set(node, label);
                        nodes.set(path, node);
                        parent.children.push(node);
                    }
                    parent = node;
                }

                parent.data = field.name;
            }

            const decorate = (node: ITreeNode<TreeNodeData>) => {
                let numValues = node.data ? this.getNumValues(node.data) : 0;
                for (const child of node.children) {
                    numValues += decorate(child);
                }
                const label = labels.get(node);
                node.label = numValues > 0 ? `${label} (${numValues})` : label;
                node.className = classNames(node.data ? "field" : "element", {
                    modified: numValues > 0
                });
                node.selectable = node.data != undefined;
                node.selected =
                    node.data != undefined && node.data == this.selectedPath;
                return numValues;
            };
            root.children.forEach(decorate);

            return root;
        }

        selectNode = (node: ITreeNode<TreeNodeData>) => {
            const path = node.data;
            if (path != undefined) {
                runInAction(() => {
                    selectedPaths.set(this.variable.objID, path);
                });
            }
        };

        // the property set per field, one undo step
        setValue(path: string, propertyName: string, value: any) {
            const projectStore = this.context;
            const variable = this.variable;

            projectStore.undoManager.setCombineCommands(true);
            try {
                const existing = this.values.get(path);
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
                projectStore.undoManager.setCombineCommands(false);
            }
        }

        // the property back to the value of the member: the values of a field
        // without any set property go, and the list without any field
        resetValue(path: string, propertyName: string) {
            const projectStore = this.context;
            const variable = this.variable;

            const existing = this.values.get(path);
            if (!existing) {
                return;
            }

            const others = BB3_MODULE_FIELD_ELEMENT_PROPERTIES.filter(
                name => name != propertyName && existing[name] !== undefined
            );

            projectStore.undoManager.setCombineCommands(true);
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
                projectStore.undoManager.setCombineCommands(false);
            }
        }

        renderProperty(field: BB3ModuleField, propertyInfo: PropertyInfo) {
            const readOnly = this.props.readOnly;
            const value = this.values.get(field.name);
            const valueOfField =
                value != undefined
                    ? (value as any)[propertyInfo.name]
                    : undefined;
            const member = field.member;

            const propertyProps: PropertyProps = {
                propertyInfo,
                objects: [
                    new BB3ModuleFieldValueHolder(
                        this.variable,
                        propertyInfo.name,
                        valueOfField,
                        member ? (member as any)[propertyInfo.name] : undefined,
                        member ? getMemberName(member) : undefined
                    )
                ],
                // Reset of the property menu: undefined
                updateObject: (propertyValues: Object) => {
                    const newValue = (propertyValues as any)[propertyInfo.name];
                    if (newValue === undefined) {
                        this.resetValue(field.name, propertyInfo.name);
                    } else {
                        this.setValue(field.name, propertyInfo.name, newValue);
                    }
                },
                readOnly
            };

            return (
                <div
                    key={propertyInfo.name}
                    className={classNames(
                        "EezStudio_BB3ModuleFieldValues_Property",
                        { modified: valueOfField !== undefined }
                    )}
                >
                    <div className="EezStudio_BB3ModuleFieldValues_Name">
                        {propertyInfo.displayName as string}
                    </div>
                    <div className="EezStudio_BB3ModuleFieldValues_Value">
                        <ProjectEditor.Property {...propertyProps} />
                    </div>
                    {!readOnly && <PropertyMenu {...propertyProps} />}
                </div>
            );
        }

        render() {
            if (this.props.objects.length != 1) {
                return null;
            }

            const field = this.fields.find(
                field => field.name == this.selectedPath
            );

            return (
                <div className="EezStudio_BB3ModuleFieldValues" ref={this.rootRef}>
                    <div style={{ maxHeight: this.treeMaxHeight }}>
                        <Tree
                            showOnlyChildren={true}
                            rootNode={this.rootNode}
                            selectNode={this.selectNode}
                            collapsable={true}
                            rowPadding={5}
                        />
                    </div>
                    <div>
                        {field && (
                            <>
                                <div className="EezStudio_BB3ModuleFieldValues_Path">
                                    {field.name}
                                    <span>{field.type}</span>
                                </div>
                                {getValuePropertyInfos()
                                    .filter(
                                        propertyInfo =>
                                            !isBB3ModuleFieldPropertyUnused(
                                                field,
                                                propertyInfo.name
                                            )
                                    )
                                    .map(propertyInfo =>
                                        this.renderProperty(field, propertyInfo)
                                    )}
                            </>
                        )}
                    </div>
                </div>
            );
        }
    }
);
