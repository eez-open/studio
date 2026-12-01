import type { Component } from "project-editor/flow/component";
import type { Assets, DataBuffer } from "project-editor/build/assets";
import type {
    ExpressionNode,
    IdentifierExpressionNode
} from "project-editor/flow/expression/node";
import {
    binaryOperators,
    builtInConstants,
    builtInFunctions,
    logicalOperators,
    operationIndexes,
    unaryOperators
} from "./operations";
import { expressionParser } from "project-editor/flow/expression/parser";
import {
    FONT_END_CHAR,
    FONT_START_CHAR,
    FONT_START_EXTERNAL_CHAR,
    FONT_TAG_REGEX,
    supportsFontTags
} from "project-editor/flow/expression/helper";
import {
    makePushConstantInstruction,
    makePushInputInstruction,
    makePushLocalVariableInstruction,
    makePushGlobalVariableInstruction,
    makePushOutputInstruction,
    makeArrayElementInstruction,
    makeOperationInstruction,
    makeEndInstruction,
    makeEndInstructionWithType,
    makeJumpInstruction,
    makeJumpIfFalseInstruction,
    makeLogicalAndJumpInstruction,
    makeLogicalOrJumpInstruction
} from "./instructions";
import { FLOW_ITERATOR_INDEX_VARIABLE } from "project-editor/features/variable/defs";
import {
    findValueTypeInExpressionNode,
    checkArity
} from "project-editor/flow/expression/type";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { IMPORT_AS_PREFIX, findVariable } from "project-editor/project/assets";
import { isBB3ModuleField } from "project-editor/features/variable/bb3-module-field-unit";
import {
    getBB3ModuleFieldArrayCount,
    getBB3ModuleFieldCountOfType,
    getBB3ModuleFieldStructure,
    isBB3ModuleFieldGroup
} from "project-editor/features/variable/bb3-module-field-groups";
import {
    getArrayElementTypeFromType,
    isArrayType,
    isBB3ModuleFieldType
} from "project-editor/features/variable/value-type";
import {
    expandNamedExpressions,
    withNamedExpressionContext
} from "project-editor/flow/expression/named-expression";

function convertFontTags(assets: Assets, component: Component, text: string) {
    if (text.indexOf("<") == -1 || !supportsFontTags(component)) {
        return text;
    }

    return text.replace(
        FONT_TAG_REGEX,
        (tag: string, doubleQuoted?: string, singleQuoted?: string) => {
            const fontName = doubleQuoted ?? singleQuoted;
            if (fontName == undefined) {
                return FONT_END_CHAR;
            }

            // in a project with a master project the fonts of the project
            // have a negative font index
            const fontIndex = assets.getFontIndexByName(
                ProjectEditor.getProject(component),
                fontName
            );
            if (!fontIndex) {
                throw `Font '${fontName}' not found`;
            }

            return fontIndex > 0
                ? FONT_START_CHAR + String.fromCodePoint(fontIndex)
                : FONT_START_EXTERNAL_CHAR + String.fromCodePoint(-fontIndex);
        }
    );
}

export function buildExpression(
    assets: Assets,
    dataBuffer: DataBuffer | undefined,
    component: Component,
    expression: string
) {
    if (typeof expression == "string") {
        expression = expression.trim();
    }

    let instructions;
    if (
        expression == undefined ||
        (typeof expression == "string" && expression.length == 0)
    ) {
        instructions = [
            makePushConstantInstruction(assets, undefined, "undefined")
        ];
    } else if (typeof expression == "number") {
        instructions = [
            makePushConstantInstruction(
                assets,
                expression,
                Number.isInteger(expression) &&
                    expression > -2147483648 &&
                    expression < 2147483647
                    ? "integer"
                    : "double"
            )
        ];
    } else {
        let rootNode;
        try {
            rootNode = expressionParser.parse(expression);
        } catch (err) {
            throw `Expression error: ${err}`;
        }
        rootNode = expandNamedExpressions(
            ProjectEditor.getProject(component),
            component,
            rootNode,
            expression
        );
        findValueTypeInExpressionNode(
            ProjectEditor.getProject(component),
            component,
            rootNode,
            false
        );
        instructions = buildExpressionNode(assets, component, rootNode, false);
    }

    instructions.push(makeEndInstruction());

    if (dataBuffer) {
        instructions.forEach(instruction =>
            dataBuffer.writeUint16NonAligned(instruction)
        );
    }

    return instructions;
}

export function buildAssignableExpression(
    assets: Assets,
    dataBuffer: DataBuffer | undefined,
    component: Component,
    expression: string
) {
    if (typeof expression == "string") {
        expression = expression.trim();
    }

    function isAssignableExpression(node: ExpressionNode): boolean {
        if (node.type === "Identifier") {
            return true;
        }
        if (node.type === "ConditionalExpression") {
            return (
                isAssignableExpression(node.consequent) &&
                isAssignableExpression(node.alternate)
            );
        }
        if (node.type === "MemberExpression") {
            return true;
        }
        return false;
    }

    let rootNode;
    try {
        rootNode = expressionParser.parse(expression);
    } catch (err) {
        throw `Expression error: ${err}`;
    }

    rootNode = expandNamedExpressions(
        ProjectEditor.getProject(component),
        component,
        rootNode,
        expression,
        true
    );

    findValueTypeInExpressionNode(
        ProjectEditor.getProject(component),
        component,
        rootNode,
        true
    );

    if (!isAssignableExpression(rootNode)) {
        console.log("Expression is not assignable", rootNode);
        throw `Expression is not assignable`;
    }

    const instructions = buildExpressionNode(assets, component, rootNode, true);

    instructions.push(
        ...makeEndInstructionWithType(assets, rootNode.valueType)
    );

    if (dataBuffer) {
        instructions.forEach(instruction =>
            dataBuffer.writeUint16NonAligned(instruction)
        );
    }

    return instructions;
}

function buildExpressionNode(
    assets: Assets,
    component: Component,
    node: ExpressionNode,
    assignable: boolean
): number[] {
    return withNamedExpressionContext(node, () =>
        buildExpressionNodeImpl(assets, component, node, assignable)
    );
}

// The identifier is a module field group: a global variable of the BB3 module
// project that is a group, not hidden by an input, an output or a local
// variable of the component with the same name.
function isBB3ModuleFieldGroupName(
    assets: Assets,
    component: Component,
    name: string
) {
    const project = assets.projectStore.project;
    if (!project.bb3ModuleMetadata) {
        return false;
    }
    if (
        component.buildInputs.find(input => input.name == name) ||
        component.buildOutputs.find(output => output.name == name) ||
        ProjectEditor.getFlow(component).userPropertiesAndLocalVariables.find(
            localVariable => localVariable.name == name
        )
    ) {
        return false;
    }
    const variable = findVariable(project, name);
    return (
        !!variable &&
        isBB3ModuleField(variable) &&
        isBB3ModuleFieldGroup(variable)
    );
}

// A field of a module field group (funcgen[0].frequency, ain[sel].range,
// boards[i].ch[j].value): the instructions that push its field index and get
// the field (BB3Module.field), undefined if the member expression is not on a
// group. The fixed part of the index is computed here: the first field of the
// group, the positions of the members and the elements with a number as the
// index (checked here). An index computed at run time is checked against the
// number of elements of its array (BB3Module.checkIndex, an error out of
// range, so it can't reach another field) and added times the number of fields
// in one element.
function buildBB3ModuleFieldPath(
    assets: Assets,
    component: Component,
    node: ExpressionNode
): number[] | undefined {
    const parts: ExpressionNode[] = [];
    while (node.type == "MemberExpression") {
        if (!node.computed && node.property.type != "Identifier") {
            return undefined;
        }
        parts.unshift(node);
        node = node.object;
    }

    if (
        node.type != "Identifier" ||
        !isBB3ModuleFieldGroupName(assets, component, node.name)
    ) {
        return undefined;
    }

    const project = assets.projectStore.project;
    const metadata = project.bb3ModuleMetadata;
    const variable = findVariable(project, node.name)!;

    let fixedIndex = metadata.bb3ModuleFields.findIndex(
        field => field.group == variable
    );
    if (fixedIndex == -1) {
        throw `The module field group '${node.name}' has no fields`;
    }

    // the instructions of each index computed at run time: the index times
    // the fields in one element
    const runTimeIndexes: number[][] = [];

    let type: string = variable.type;
    let size: number | undefined = variable.size;
    let path = node.name;

    for (const part of parts) {
        if (part.type != "MemberExpression") {
            continue;
        }

        if (part.computed) {
            if (!isArrayType(type)) {
                throw `'${path}' is not an array`;
            }
            const elementType = getArrayElementTypeFromType(type)!;
            const count = getBB3ModuleFieldArrayCount(size);
            const elementFields = getBB3ModuleFieldCountOfType(
                project,
                elementType,
                undefined
            );

            const property = part.property;
            if (
                property.type == "Literal" &&
                typeof property.value == "number" &&
                Number.isInteger(property.value)
            ) {
                if (property.value < 0 || property.value >= count) {
                    throw `'${path}[${property.value}]': the index is out of range, '${path}' has ${count} elements`;
                }
                fixedIndex += property.value * elementFields;
                path += `[${property.value}]`;
            } else {
                runTimeIndexes.push([
                    makePushConstantInstruction(assets, count, "integer"),
                    ...buildExpressionNode(assets, component, property, false),
                    makeOperationInstruction(
                        operationIndexes["BB3Module.checkIndex"]
                    ),
                    ...(elementFields != 1
                        ? [
                              makePushConstantInstruction(
                                  assets,
                                  elementFields,
                                  "integer"
                              ),
                              makeOperationInstruction(operationIndexes["mul"])
                          ]
                        : [])
                ]);
                path += "[]";
            }

            type = elementType;
            size = undefined;
        } else {
            const name = (part.property as IdentifierExpressionNode).name;
            const structure = getBB3ModuleFieldStructure(project, type);
            if (!structure) {
                throw `'${path}' is not a structure`;
            }

            let position = 0;
            const member = structure.fields.find(member => {
                if (member.name == name) {
                    return true;
                }
                position += getBB3ModuleFieldCountOfType(
                    project,
                    member.type,
                    member.size
                );
                return false;
            });
            if (!member) {
                throw `'${path}' has no member '${name}'`;
            }

            fixedIndex += position;
            type = member.type;
            size = member.size;
            path += `.${name}`;
        }
    }

    if (!isBB3ModuleFieldType(type)) {
        throw `'${path}' is not a module field: a structure or an array`;
    }

    if (
        runTimeIndexes.length == 0 &&
        metadata.getBB3ModuleFieldIndex(path) != fixedIndex
    ) {
        throw `'${path}': the field index ${fixedIndex} is not the one of the module metadata`;
    }

    return [
        makePushConstantInstruction(assets, fixedIndex, "integer"),
        ...runTimeIndexes.flatMap(instructions => [
            ...instructions,
            makeOperationInstruction(operationIndexes["add"])
        ]),
        makeOperationInstruction(operationIndexes["BB3Module.field"])
    ];
}

function buildExpressionNodeImpl(
    assets: Assets,
    component: Component,
    node: ExpressionNode,
    assignable: boolean
): number[] {
    if (node.type == "Literal") {
        let value = node.value;
        if (node.valueType == "string" && typeof value == "string") {
            value = convertFontTags(assets, component, value);
        }
        return [makePushConstantInstruction(assets, value, node.valueType)];
    }

    if (node.type == "TextResource") {
        if (assets.projectStore.projectTypeTraits.isLVGL) {
            // Translated by an external library (e.g. lv_i18n) through the
            // translate hook on the target. The simulator has no hook, so
            // it is given only the text resource ID.
            assets.lvglTranslatedTextIds.add(node.value);
            if (assets.option == "buildFiles") {
                return [
                    makePushConstantInstruction(
                        assets,
                        node.value,
                        node.valueType
                    ),
                    makeOperationInstruction(operationIndexes["Flow.translate"])
                ];
            }
            return [
                makePushConstantInstruction(assets, node.value, node.valueType)
            ];
        }

        if (assets.projectStore.project.texts) {
            return [
                makePushConstantInstruction(
                    assets,
                    assets.projectStore.project.texts.resources.findIndex(
                        textResource => textResource.resourceID == node.value
                    ),
                    "integer"
                ),
                makeOperationInstruction(operationIndexes["Flow.translate"])
            ];
        }
        return [
            makePushConstantInstruction(assets, node.value, node.valueType)
        ];
    }

    if (node.type == "JSONLiteral") {
        return [
            makePushConstantInstruction(
                assets,
                assets.registerJSONValue(JSON.parse(node.value)),
                node.valueType
            ),
            makeOperationInstruction(operationIndexes["JSON.clone"])
        ];
    }

    if (node.type == "Identifier") {
        if (assignable) {
            const outputIndex = component.buildOutputs.findIndex(
                output => output.name === node.name
            );
            if (outputIndex != -1) {
                return [makePushOutputInstruction(outputIndex)];
            }
        }

        const componentInputIndex = component.buildInputs.findIndex(
            input => input.name == node.name
        );
        if (componentInputIndex != -1) {
            const inputIndex = assets.getComponentInputIndex(
                component,
                node.name
            );
            return [makePushInputInstruction(inputIndex)];
        }

        const flow = ProjectEditor.getFlow(component);
        let localVariableIndex = flow.userPropertiesAndLocalVariables.findIndex(
            localVariable => localVariable.name == node.name
        );
        if (localVariableIndex != -1) {
            return [makePushLocalVariableInstruction(localVariableIndex)];
        }

        let globalVariableIndex = assets.getAssetIndexByAssetName(
            component,
            node.name,
            (project, assetName) => {
                const variable = findVariable(project, assetName);
                if (!variable || assets.projectStore.project.bb3ModuleMetadata && isBB3ModuleField(variable)) {
                    return undefined;
                }
                return variable;
            },
            assets.globalVariables
        );

        if (globalVariableIndex != undefined) {
            if (globalVariableIndex < 0) {
                globalVariableIndex = -globalVariableIndex;
            }

            return [makePushGlobalVariableInstruction(globalVariableIndex - 1)];
        }

        if (assets.projectStore.project.bb3ModuleMetadata) {
            let bb3ModuleFieldIndex = assets.projectStore.project.bb3ModuleMetadata.getBB3ModuleFieldIndex(node.name);
            if (bb3ModuleFieldIndex != -1) {
                return [
                    makePushConstantInstruction(assets, bb3ModuleFieldIndex, "integer"),
                    makeOperationInstruction(operationIndexes["BB3Module.field"])
                ]
            }

            if (isBB3ModuleFieldGroupName(assets, component, node.name)) {
                throw `'${node.name}' is a module field group, use one of its fields (e.g. ${node.name}[0].<member>)`;
            }
        }

        if (node.name == FLOW_ITERATOR_INDEX_VARIABLE) {
            return [
                makePushConstantInstruction(assets, 0, "integer"),
                makeOperationInstruction(operationIndexes["Flow.index"])
            ];
        }

        throw `identifier '${node.name}' is neither input or local or global variable`;
    }

    if (node.type == "BinaryExpression") {
        let operator = binaryOperators[node.operator];
        if (!operator) {
            operator = logicalOperators[node.operator];
            if (!operator) {
                throw `Unknown binary operator '${node.operator}'`;
            }
        }

        return [
            ...buildExpressionNode(assets, component, node.left, assignable),
            ...buildExpressionNode(assets, component, node.right, assignable),
            makeOperationInstruction(operationIndexes[operator.name])
        ];
    }

    if (node.type == "LogicalExpression") {
        const operator = logicalOperators[node.operator];
        if (!operator) {
            throw `Unknown logical operator '${node.operator}'`;
        }

        // [left] [AND/OR jump] [right] [operation]: when the left operand
        // decides the result, the right one is not evaluated
        const left = buildExpressionNode(
            assets,
            component,
            node.left,
            assignable
        );
        const right = buildExpressionNode(
            assets,
            component,
            node.right,
            assignable
        );
        const operation = makeOperationInstruction(
            operationIndexes[operator.name]
        );
        const jump =
            node.operator == "&&"
                ? makeLogicalAndJumpInstruction(right.length + 1)
                : makeLogicalOrJumpInstruction(right.length + 1);

        return [...left, ...jump, ...right, operation];
    }

    if (node.type == "UnaryExpression") {
        const operator = unaryOperators[node.operator];
        if (!operator) {
            throw `Unknown unary operator '${node.operator}'`;
        }

        return [
            ...buildExpressionNode(
                assets,
                component,
                node.argument,
                assignable
            ),
            makeOperationInstruction(operationIndexes[operator.name])
        ];
    }

    if (node.type == "ConditionalExpression") {
        // [test] [JUMP_IF_FALSE] [consequent] [JUMP] [alternate]: only the
        // branch that is taken is evaluated. JUMP_IF_FALSE points at the JUMP
        // after the consequent (an error in the test is the result and jumps
        // to the end through it), a false test continues after that JUMP.
        const test = buildExpressionNode(
            assets,
            component,
            node.test,
            assignable
        );
        const consequent = buildExpressionNode(
            assets,
            component,
            node.consequent,
            assignable
        );
        const alternate = buildExpressionNode(
            assets,
            component,
            node.alternate,
            assignable
        );

        return [
            ...test,
            ...makeJumpIfFalseInstruction(consequent.length),
            ...consequent,
            ...makeJumpInstruction(alternate.length),
            ...alternate
        ];
    }

    if (node.type == "CallExpression") {
        if (
            node.callee.type != "MemberExpression" ||
            node.callee.object.type != "Identifier" ||
            node.callee.property.type != "Identifier"
        ) {
            throw "Invalid call expression";
        }

        let functionName = `${node.callee.object.name}.${node.callee.property.name}`;

        const builtInFunction = builtInFunctions[functionName];
        if (builtInFunction == undefined) {
            throw `Unknown function '${functionName}'`;
        }

        if (
            builtInFunction.enabled &&
            !builtInFunction.enabled(assets.projectStore)
        ) {
            throw `Function '${functionName}' not supported`;
        }

        checkArity(functionName, node);

        if (functionName == "Flow.makeValue") {
            node.arguments[0] = {
                type: "Literal",
                value: assets.getTypeIndex(node.valueType),
                valueType: "integer"
            };

            node.arguments[1].valueType = node.valueType;
        } else if (functionName == "Flow.makeArrayValue") {
            if (node.arguments[0].type == "Literal") {
                node.valueType = node.arguments[0].value;
            }

            node.arguments[0] = {
                type: "Literal",
                value: assets.getTypeIndex(node.valueType),
                valueType: "integer"
            };

            // number of init elements is 0
            node.arguments.push({
                type: "Literal",
                value: 0,
                valueType: "integer"
            });
        } else if (functionName == "Flow.translate") {
            const nodeArgument = node.arguments[0];
            if (
                nodeArgument.type != "Literal" ||
                nodeArgument.valueType != "string"
            ) {
                makePushConstantInstruction(assets, "", "string");
            } else {
                if (assets.projectStore.project.texts) {
                    return [
                        makePushConstantInstruction(
                            assets,
                            assets.projectStore.project.texts.resources.findIndex(
                                textResource =>
                                    textResource.resourceID ==
                                    nodeArgument.value
                            ),
                            "integer"
                        ),
                        makeOperationInstruction(
                            operationIndexes["Flow.translate"]
                        )
                    ];
                }
                return [
                    makePushConstantInstruction(
                        assets,
                        nodeArgument.value,
                        "string"
                    )
                ];
            }
        }

        if (functionName == "Crypto.sha256") {
            assets.isUsingCrypyoSha256 = true;
        }

        return [
            ...node.arguments.reduce(
                (instructions, node) => [
                    ...buildExpressionNode(assets, component, node, assignable),
                    ...instructions
                ],
                []
            ),
            ...(typeof builtInFunction.arity == "object"
                ? [
                      makePushConstantInstruction(
                          assets,
                          node.arguments.length,
                          "integer"
                      )
                  ]
                : []),
            makeOperationInstruction(operationIndexes[functionName])
        ];
    }

    if (node.type == "MemberExpression") {
        // a field of a module field group (funcgen[0].frequency,
        // ain[sel].range)
        const bb3ModuleFieldInstructions = buildBB3ModuleFieldPath(
            assets,
            component,
            node
        );
        if (bb3ModuleFieldInstructions != undefined) {
            return bb3ModuleFieldInstructions;
        }

        if (
            node.object.type == "Identifier" &&
            node.property.type == "Identifier"
        ) {
            const enumDef = assets.rootProject.variables.enumsMap.get(
                node.object.name
            );
            if (enumDef) {
                const enumMember = enumDef.membersMap.get(node.property.name);
                if (!enumMember) {
                    throw `Member '${node.property.name}' does not exist in enum '${node.object.name}'`;
                }
                return [
                    makePushConstantInstruction(
                        assets,
                        enumMember.value,
                        "integer"
                    )
                ];
            }

            const builtInConstantName = `${node.object.name}.${node.property.name}`;
            const buildInConstantValue = builtInConstants(assets.projectStore)[
                builtInConstantName
            ];
            if (buildInConstantValue != undefined) {
                return [
                    makePushConstantInstruction(
                        assets,
                        buildInConstantValue.value(assets.projectStore),
                        buildInConstantValue.valueType
                    )
                ];
            }

            if (node.object.valueType == "importedProject") {
                const importAs = node.object.name;
                const variableName = node.property.name;

                let globalVariableIndex = assets.getAssetIndexByAssetName(
                    component,
                    `${importAs}${IMPORT_AS_PREFIX}${variableName}`,
                    findVariable,
                    assets.globalVariables
                );

                if (globalVariableIndex != undefined) {
                    if (globalVariableIndex < 0) {
                        globalVariableIndex = -globalVariableIndex;
                    }
                    return [
                        makePushGlobalVariableInstruction(
                            globalVariableIndex - 1
                        )
                    ];
                }

                throw `Unknown variable '${variableName}' in import '${importAs}'`;
            }
        }

        if (node.computed) {
            if (node.object.valueType == "json") {
                return [
                    ...buildExpressionNode(
                        assets,
                        component,
                        node.property,
                        assignable
                    ),
                    ...buildExpressionNode(
                        assets,
                        component,
                        node.object,
                        assignable
                    ),
                    makeOperationInstruction(operationIndexes["JSON.get"])
                ];
            }

            return [
                ...buildExpressionNode(
                    assets,
                    component,
                    node.object,
                    assignable
                ),
                ...buildExpressionNode(
                    assets,
                    component,
                    node.property,
                    assignable
                ),
                makeArrayElementInstruction()
            ];
        } else {
            const fieldName = (node.property as IdentifierExpressionNode).name;

            if (node.object.valueType == "json") {
                return [
                    makePushConstantInstruction(assets, fieldName, "string"),
                    ...buildExpressionNode(
                        assets,
                        component,
                        node.object,
                        assignable
                    ),
                    makeOperationInstruction(operationIndexes["JSON.get"])
                ];
            }

            const fieldIndex = assets.projectStore.typesStore.getFieldIndex(
                node.object.valueType,
                fieldName
            );

            if (fieldIndex == undefined) {
                throw `field not found: "${node.object.valueType}"."${fieldName}"`;
            }

            return [
                ...buildExpressionNode(
                    assets,
                    component,
                    node.object,
                    assignable
                ),
                makePushConstantInstruction(assets, fieldIndex, "integer"),
                makeArrayElementInstruction()
            ];
        }
    }

    if (node.type == "ArrayExpression") {
        return [
            // elements
            ...node.elements.reduce(
                (instructions, node) => [
                    ...buildExpressionNode(assets, component, node, assignable),
                    ...instructions
                ],
                []
            ),
            // no. of init elements
            makePushConstantInstruction(
                assets,
                node.elements.length,
                "integer"
            ),
            // no. of elements
            makePushConstantInstruction(
                assets,
                node.elements.length,
                "integer"
            ),
            // array type
            makePushConstantInstruction(
                assets,
                assets.getTypeIndex(node.valueType),
                "integer"
            ),
            makeOperationInstruction(operationIndexes["Flow.makeArrayValue"])
        ];
    }

    if (node.type == "ObjectExpression") {
        const type = assets.projectStore.typesStore.getType(node.valueType);
        if (!type || type.kind != "object") {
            if (
                assets.projectStore.projectTypeTraits.isDashboard &&
                type?.valueType == "json"
            ) {
                return [
                    // elements
                    ...node.properties.reduce((instructions, property) => {
                        let propertyName;
                        if (property.key.type == "Identifier") {
                            propertyName = property.key.name;
                        } else if (property.key.type == "Literal") {
                            propertyName = property.key.value;
                        } else {
                            console.log(property);
                            throw `invalid field node "${property.key.type}"`;
                        }

                        return [
                            ...buildExpressionNode(
                                assets,
                                component,
                                property.value,
                                assignable
                            ),
                            makePushConstantInstruction(
                                assets,
                                propertyName,
                                "string"
                            ),
                            ...instructions
                        ];
                    }, []),
                    // no. of init elements
                    makePushConstantInstruction(
                        assets,
                        node.properties.length * 2,
                        "integer"
                    ),
                    // no. of elements
                    makePushConstantInstruction(
                        assets,
                        node.properties.length * 2,
                        "integer"
                    ),
                    // array type
                    makePushConstantInstruction(
                        assets,
                        assets.getTypeIndex(node.valueType),
                        "integer"
                    ),
                    makeOperationInstruction(
                        operationIndexes["Flow.makeArrayValue"]
                    )
                ];
            }

            throw `Can't build ObjectExpression for type: ${node.valueType}`;
        }

        const fieldValues: ExpressionNode[] = [];

        node.properties.forEach(property => {
            let propertyName;
            if (property.key.type == "Identifier") {
                propertyName = property.key.name;
            } else if (property.key.type == "Literal") {
                propertyName = property.key.value;
            } else {
                throw `invalid field node "${property.key.type}"`;
            }

            const fieldIndex = type.fieldIndexes[propertyName];
            if (fieldIndex == undefined) {
                throw `Field ${propertyName} not in ${node.valueType}`;
            }
            fieldValues[fieldIndex] = property.value;
        });

        for (let i = 0; i < type.fields.length; i++) {
            if (fieldValues[i] == undefined) {
                fieldValues[i] = {
                    type: "Literal",
                    value: undefined,
                    valueType: "undefined"
                };
            }
        }

        return [
            // fields
            ...fieldValues.reduce(
                (instructions, node) => [
                    ...buildExpressionNode(assets, component, node, assignable),
                    ...instructions
                ],
                []
            ),
            // no. of init elements is same as no. of fields
            makePushConstantInstruction(assets, type.fields.length, "integer"),
            // no. of elements is same as no. of fields
            makePushConstantInstruction(assets, type.fields.length, "integer")
        ];
    }

    throw `Unknown expression node "${node.type}"`;
}
