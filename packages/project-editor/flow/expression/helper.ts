import { ExpressionNode } from "project-editor/flow/expression/node";
import { identifierParser } from "project-editor/flow/expression/parser";
import type { Component } from "project-editor/flow/component";
import { ProjectEditor } from "project-editor/project-editor-interface";

export function parseIdentifier(identifier: string) {
    try {
        const rootNode: ExpressionNode = identifierParser.parse(identifier);
        return rootNode && rootNode.type === "Identifier";
    } catch (err) {
        return false;
    }
}

export function toStringLiteral(str: string) {
    let result = "";
    for (let i = 0; i < str.length; i++) {
        if (str[i] == '"') {
            result += '\\"';
        } else if (str[i] == "\\") {
            result += "\\\\";
        } else if (str[i] == "\n") {
            result += "\\n";
        } else {
            result += str[i];
        }
    }
    return `"${result}"`;
}

export function templateLiteralToExpressions(templateLiteral: string) {
    const expressions: { start: number; end: number }[] = [];

    const re = /\{([^\s][^\}]+)\}/gm;
    while (true) {
        let result = re.exec(templateLiteral);
        if (!result) {
            break;
        }

        expressions.push({
            start: result.index,
            end: result.index + result[0].length
        });
    }

    return expressions;
}

export function templateLiteralToExpression(templateLiteral: string) {
    let result = "";

    function appendToResult(str: string) {
        if (result) {
            result += ` + ${str}`;
        } else {
            result = str;
        }
    }

    const expressions = templateLiteralToExpressions(templateLiteral);

    let prevEnd = 0;
    for (const expression of expressions) {
        if (prevEnd < expression.start) {
            appendToResult(
                toStringLiteral(
                    templateLiteral.substring(prevEnd, expression.start)
                )
            );
        }

        appendToResult(
            `(${templateLiteral.substring(
                expression.start + 1,
                expression.end - 1
            )})`
        );

        prevEnd = expression.end;
    }

    if (prevEnd < templateLiteral.length) {
        appendToResult(toStringLiteral(templateLiteral.substring(prevEnd)));
    }

    return result;
}

export function* visitExpressionNodes(
    node: ExpressionNode
): IterableIterator<ExpressionNode> {
    yield node;

    if (node.type == "BinaryExpression" || node.type == "LogicalExpression") {
        yield* visitExpressionNodes(node.left);
        yield* visitExpressionNodes(node.right);
    } else if (node.type == "UnaryExpression") {
        yield* visitExpressionNodes(node.argument);
    } else if (node.type == "ConditionalExpression") {
        yield* visitExpressionNodes(node.test);
        yield* visitExpressionNodes(node.consequent);
        yield* visitExpressionNodes(node.alternate);
    } else if (node.type == "ArrayExpression") {
        for (const element of node.elements) {
            yield* visitExpressionNodes(element);
        }
    } else if (node.type == "ObjectExpression") {
        for (const property of node.properties) {
            yield* visitExpressionNodes(property.key);
            yield* visitExpressionNodes(property.value);
        }
    } else if (node.type == "MemberExpression") {
        yield* visitExpressionNodes(node.object);
        yield* visitExpressionNodes(node.property);
    } else if (node.type == "CallExpression") {
        yield* visitExpressionNodes(node.callee);
        for (const argument of node.arguments) {
            yield* visitExpressionNodes(argument);
        }
    }
}

// <font name="..."> or <font name='...'> (fontName is in the 1st or 2nd
// capture group) and </font> (no capture groups)
export const FONT_TAG_REGEX =
    /<font\s+name\s*=\s*(?:"([^"]*)"|'([^']*)')\s*>|<\/font\s*>/g;

export function supportsFontTags(component: Component) {
    return (
        component instanceof ProjectEditor.TextWidgetClass ||
        component instanceof ProjectEditor.MultilineTextWidgetClass ||
        component instanceof ProjectEditor.ButtonWidgetClass ||
        component instanceof ProjectEditor.CheckboxWidgetClass ||
        component instanceof ProjectEditor.RadioWidgetClass ||
        component instanceof ProjectEditor.DropDownListWidgetClass
    );
}

// The string literals in the expressions of Text, MultilineText, Button,
// Checkbox, Radio and DropDownList widgets and the strings of the default
// values of the variables of an EEZ-GUI project can contain font tags:
//
//   Default font. <font name="font2">This is font2.</font> Default font.
//
// <font name="..."> is replaced with FONT_START_CHAR followed by a character
// whose code point is the font index, and </font> is replaced with
// FONT_END_CHAR (back to the default font). In a project with a master project
// the fonts of the project have a negative font index: their tag is
// FONT_START_EXTERNAL_CHAR followed by a character whose code point is minus
// the font index (the master project fonts use FONT_START_CHAR).
export const FONT_START_CHAR = "\uE000";
export const FONT_END_CHAR = "\uE001";
export const FONT_START_EXTERNAL_CHAR = "\uE002";

// Replaces the font tags of the text as described above. getFontIndex gives
// the font index of a font name, 0 if there is no such font.
export function replaceFontTags(
    text: string,
    getFontIndex: (fontName: string) => number
) {
    if (text.indexOf("<") == -1) {
        return text;
    }

    return text.replace(
        FONT_TAG_REGEX,
        (tag: string, doubleQuoted?: string, singleQuoted?: string) => {
            const fontName = doubleQuoted ?? singleQuoted;
            if (fontName == undefined) {
                return FONT_END_CHAR;
            }

            const fontIndex = getFontIndex(fontName);
            if (!fontIndex) {
                throw `Font '${fontName}' not found`;
            }

            return fontIndex > 0
                ? FONT_START_CHAR + String.fromCodePoint(fontIndex)
                : FONT_START_EXTERNAL_CHAR + String.fromCodePoint(-fontIndex);
        }
    );
}
