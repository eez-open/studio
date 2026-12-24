import type { ValueType } from "eez-studio-types";

import {
    FlowPropertyType,
    IEezObject,
    PropertyInfo,
    PropertyType
} from "project-editor/core/object";
import type { Project } from "project-editor/project/project";
import type { Component } from "project-editor/flow/component";
import type { ExpressionNode } from "project-editor/flow/expression/node";
import { ProjectEditor } from "project-editor/project-editor-interface";
import {
    FLOW_ITERATOR_INDEXES_VARIABLE,
    FLOW_ITERATOR_INDEX_VARIABLE
} from "project-editor/features/variable/defs";
import { expressionParser } from "project-editor/flow/expression/parser";
import { expandNamedExpressions } from "project-editor/flow/expression/named-expression";
import { findValueTypeInExpressionNode } from "project-editor/flow/expression/type";
import {
    builtInConstants,
    builtInFunctions
} from "project-editor/flow/expression/operations";
import { getCompletionContext } from "project-editor/flow/expression/completion-context";

////////////////////////////////////////////////////////////////////////////////

export type CompletionKind =
    | "input"
    | "output"
    | "parameter"
    | "property"
    | "variable"
    | "field"
    | "expression"
    | "enum"
    | "member"
    | "function"
    | "constant"
    | "namespace"
    | "text";

export interface CompletionItem {
    label: string;
    kind: CompletionKind;
    // type, function arguments, ...
    detail?: string;
    insertText: string;
    // position of the cursor inside the inserted text, by default at the end
    cursorOffset?: number;
}

export interface Completions {
    from: number;
    to: number;
    prefix: string;
    items: CompletionItem[];
}

interface Candidate extends CompletionItem {
    // the prefix is compared with this, by default with the label
    matchText?: string;
    // offered only if it starts with the prefix
    onlyIfTyped?: boolean;
}

// What can be used in the expression
export interface ExpressionScope {
    project: Project;
    // component (or something else inside of the flow) with the expression
    object: IEezObject | undefined;
    flowProperty: FlowPropertyType;
    isConstant: boolean;
    parameterNames: string[];
}

// Returns undefined if the property is not an expression.
export function getExpressionScope(
    project: Project | undefined,
    object: IEezObject,
    propertyInfo: PropertyInfo
): ExpressionScope | undefined {
    if (!project?.projectTypeTraits.hasFlowSupport) {
        return undefined;
    }

    const flowProperty =
        typeof propertyInfo.flowProperty == "function"
            ? propertyInfo.flowProperty(object)
            : propertyInfo.flowProperty;

    if (
        !flowProperty ||
        (propertyInfo.type == PropertyType.ObjectReference &&
            propertyInfo.referencedObjectCollectionPath == "actions")
    ) {
        return undefined;
    }

    return {
        project,
        object: propertyInfo.expressionObject ?? object,
        flowProperty,
        isConstant: propertyInfo.expressionIsConstant === true,
        parameterNames: propertyInfo.expressionParameterNames?.(object) ?? []
    };
}

////////////////////////////////////////////////////////////////////////////////

function getComponent(scope: ExpressionScope): Component | undefined {
    return scope.object && ProjectEditor.getComponent(scope.object);
}

function getFlow(scope: ExpressionScope) {
    return scope.object && ProjectEditor.getFlow(scope.object);
}

// "Math.sin" -> ["Math", "sin"]
function splitName(name: string) {
    const i = name.indexOf(".");
    return [name.substring(0, i), name.substring(i + 1)];
}

function makeCall(
    name: string,
    args: string[],
    isCallAlreadyThere: boolean
): Pick<CompletionItem, "insertText" | "cursorOffset"> {
    if (isCallAlreadyThere) {
        return { insertText: name };
    }
    return {
        insertText: `${name}()`,
        cursorOffset: args.length > 0 ? name.length + 1 : undefined
    };
}

function getFunctions(scope: ExpressionScope) {
    return Object.keys(builtInFunctions)
        .filter(
            name =>
                builtInFunctions[name].enabled?.(scope.project._store) ?? true
        )
        .map(name => ({ name, args: builtInFunctions[name].args }));
}

function getConstants(scope: ExpressionScope) {
    const constants = builtInConstants(scope.project._store);
    return Object.keys(constants).map(name => ({
        name,
        valueType: constants[name].valueType
    }));
}

////////////////////////////////////////////////////////////////////////////////

function getIdentifierCandidates(
    scope: ExpressionScope,
    assignable: boolean,
    isCallAlreadyThere: boolean
) {
    const { project } = scope;

    const candidates: Candidate[] = [];

    function add(kind: CompletionKind, name: string, detail?: string) {
        if (name) {
            candidates.push({ label: name, kind, detail, insertText: name });
        }
    }

    scope.parameterNames.forEach(name => add("parameter", name));

    if (!scope.isConstant) {
        const component = getComponent(scope);

        if (assignable) {
            component?.outputs
                .filter(
                    output =>
                        !output.isSequenceOutput && !output.name.startsWith("@")
                )
                .forEach(output => add("output", output.name, output.type));
        } else {
            component?.inputs
                .filter(
                    input =>
                        !input.isSequenceInput && !input.name.startsWith("@")
                )
                .forEach(input => add("input", input.name, input.type));
        }

        const flow = getFlow(scope);
        flow?.userProperties.forEach(userProperty =>
            add("property", userProperty.name, userProperty.type)
        );
        flow?.localVariables.forEach(variable =>
            add("variable", variable.name, variable.type)
        );

        project.allVisibleGlobalVariables.forEach(variable =>
            add("variable", variable.fullName, variable.type)
        );
    }

    if (assignable) {
        return candidates;
    }

    if (!scope.isConstant) {
        add("variable", FLOW_ITERATOR_INDEX_VARIABLE, "integer");
        add("variable", FLOW_ITERATOR_INDEXES_VARIABLE, "array:integer");

        project.importAsList.forEach(importAs =>
            add("namespace", importAs, "import")
        );
    }

    project.variables?.namedExpressions?.forEach(namedExpression => {
        const { name, parameterNames } = namedExpression;
        if (parameterNames.length > 0) {
            candidates.push({
                label: name,
                kind: "expression",
                detail: `(${parameterNames.join(", ")})`,
                ...makeCall(name, parameterNames, isCallAlreadyThere)
            });
        } else {
            add("expression", name);
        }
    });

    project.variables?.enumsMap.forEach(enumDef => {
        add("enum", enumDef.name, "enum");
        enumDef.members.forEach(member =>
            candidates.push({
                label: `${enumDef.name}.${member.name}`,
                kind: "member",
                insertText: `${enumDef.name}.${member.name}`,
                matchText: member.name,
                onlyIfTyped: true
            })
        );
    });

    const namespaces = new Set<string>();

    getFunctions(scope).forEach(({ name, args }) => {
        const [namespace, functionName] = splitName(name);
        namespaces.add(namespace);
        candidates.push({
            label: name,
            kind: "function",
            detail: `(${args.join(", ")})`,
            ...makeCall(name, args, isCallAlreadyThere),
            matchText: functionName,
            onlyIfTyped: true
        });
    });

    getConstants(scope).forEach(({ name, valueType }) => {
        const [namespace, constantName] = splitName(name);
        namespaces.add(namespace);
        candidates.push({
            label: name,
            kind: "constant",
            detail: valueType,
            insertText: name,
            matchText: constantName,
            onlyIfTyped: true
        });
    });

    namespaces.forEach(namespace => add("namespace", namespace));

    add("constant", "true", "boolean");
    add("constant", "false", "boolean");
    add("constant", "null", "null");

    return candidates;
}

////////////////////////////////////////////////////////////////////////////////

function getMemberCandidates(
    scope: ExpressionScope,
    objectExpression: string,
    isCallAlreadyThere: boolean
) {
    const { project } = scope;

    const candidates: Candidate[] = [];

    const component = getComponent(scope);
    const assignable = scope.flowProperty == "assignable";

    let node: ExpressionNode;
    try {
        node = expandNamedExpressions(
            project,
            component,
            expressionParser.parse(objectExpression),
            objectExpression,
            assignable
        );
        findValueTypeInExpressionNode(project, component, node, assignable);
    } catch (err) {
        // the type is not known
        return candidates;
    }

    if (node.type == "Identifier") {
        const name = node.name;

        if (node.identifierType == "enum") {
            project.variables.enumsMap.get(name)?.members.forEach(member =>
                candidates.push({
                    label: member.name,
                    kind: "member",
                    detail: member.value?.toString(),
                    insertText: member.name
                })
            );
            return candidates;
        }

        if (node.identifierType == "imported-project") {
            project.settings.general.imports
                .find(importDirective => importDirective.importAs == name)
                ?.project?.variables?.globalVariables.forEach(variable =>
                    candidates.push({
                        label: variable.name,
                        kind: "variable",
                        detail: variable.type,
                        insertText: variable.name
                    })
                );
            return candidates;
        }

        if (node.identifierType == "unknown") {
            const prefix = name + ".";

            getFunctions(scope).forEach(({ name, args }) => {
                if (name.startsWith(prefix)) {
                    const functionName = name.substring(prefix.length);
                    candidates.push({
                        label: functionName,
                        kind: "function",
                        detail: `(${args.join(", ")})`,
                        ...makeCall(functionName, args, isCallAlreadyThere)
                    });
                }
            });

            getConstants(scope).forEach(({ name, valueType }) => {
                if (name.startsWith(prefix)) {
                    const constantName = name.substring(prefix.length);
                    candidates.push({
                        label: constantName,
                        kind: "constant",
                        detail: valueType,
                        insertText: constantName
                    });
                }
            });

            return candidates;
        }
    }

    const valueType: ValueType | undefined = node.valueType;

    // "dynamic:" is a group of the fields inside of the object
    if (valueType && /^(struct|object|dynamic):/.test(valueType)) {
        const type = project._store.typesStore.getType(valueType);
        if (type?.kind == "object") {
            type.fields.forEach(field =>
                candidates.push({
                    label: field.name,
                    kind: "field",
                    detail: field.valueType.startsWith("dynamic:")
                        ? undefined
                        : field.valueType,
                    insertText: field.name
                })
            );
        }
    }

    return candidates;
}

////////////////////////////////////////////////////////////////////////////////

// Lower is better, undefined if it doesn't match.
function getMatchRank(candidate: Candidate, prefix: string) {
    const text = candidate.matchText ?? candidate.label;

    if (text.startsWith(prefix)) {
        return candidate.onlyIfTyped ? 2 : 0;
    }

    const lowerCaseText = text.toLowerCase();
    const lowerCasePrefix = prefix.toLowerCase();

    if (lowerCaseText.startsWith(lowerCasePrefix)) {
        return candidate.onlyIfTyped ? 3 : 1;
    }

    if (prefix.length > 1 && lowerCaseText.includes(lowerCasePrefix)) {
        return candidate.onlyIfTyped ? 5 : 4;
    }

    return undefined;
}

// Order of the candidates is kept if they match equally well: what is local to
// the flow is before what is global.
function filterCandidates(
    candidates: Candidate[],
    prefix: string
): CompletionItem[] {
    // the first one hides the others with the same name
    const labels = new Set<string>();

    return candidates
        .filter(candidate => {
            if (
                (candidate.onlyIfTyped && !prefix) ||
                labels.has(candidate.label)
            ) {
                return false;
            }
            labels.add(candidate.label);
            return true;
        })
        .map(candidate => ({
            candidate,
            rank: getMatchRank(candidate, prefix)
        }))
        .filter(({ rank }) => rank != undefined)
        .sort((a, b) => a.rank! - b.rank!)
        .map(({ candidate }) => candidate);
}

export function getCompletions(
    scope: ExpressionScope,
    text: string,
    selectionStart: number,
    selectionEnd: number
): Completions | undefined {
    const context = getCompletionContext(
        text,
        selectionStart,
        selectionEnd,
        scope.flowProperty == "template-literal" ||
            scope.flowProperty == "scpi-template-literal"
    );
    if (!context) {
        return undefined;
    }

    const isCallAlreadyThere = text[context.to] == "(";

    let candidates: Candidate[];
    if (context.type == "text-resource") {
        candidates = (scope.project.texts?.resources ?? []).map(
            textResource => ({
                label: textResource.resourceID,
                kind: "text",
                insertText: textResource.resourceID
            })
        );
    } else if (context.type == "member") {
        candidates = getMemberCandidates(
            scope,
            context.object,
            isCallAlreadyThere
        );
    } else {
        candidates = getIdentifierCandidates(
            scope,
            scope.flowProperty == "assignable" && !context.insideIndex,
            isCallAlreadyThere
        );
    }

    return {
        from: context.from,
        to: context.to,
        prefix: context.prefix,
        items: filterCandidates(candidates, context.prefix)
    };
}
