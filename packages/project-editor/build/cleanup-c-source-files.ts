/**
 * Cleanup C preprocessor definitions from source files.
 *
 * This module provides functionality to simplify C source files by evaluating
 * preprocessor conditionals (#if/#ifdef/#ifndef/#elif/#else/#endif) based on
 * a set of defined macros.
 */

type DirectiveType =
    | "if"
    | "ifdef"
    | "ifndef"
    | "elif"
    | "else"
    | "endif";

interface Directive {
    type: DirectiveType;
    condition?: string;
    lineIndex: number;
}

interface ConditionalBlock {
    directives: Directive[];
    startLine: number;
    endLine: number;
}

/**
 * A line as the C preprocessor sees it. It is more than one line of the file if
 * there is \ at the end or a comment that goes on in the next line.
 */
interface SourceLine {
    source: string;
    // without the comments
    code: string;
}

// a string, a character, a comment, \ at the end of the line, or the end of the line
const LINE_PART =
    /"(?:\\\r?[^]|[^"\\\n])*"|'(?:\\\r?[^]|[^'\\\n])*'|(\/\/(?:\\[^\S\n]*\n|[^\n])*|\/\*[^]*?(?:\*\/|$))|(\\[^\S\n]*\n)|(\n)/g;

function parseLines(content: string): SourceLine[] {
    const lines: SourceLine[] = [];
    let source = "";
    let code = "";
    let position = 0;

    for (const match of content.matchAll(LINE_PART)) {
        const [text, comment, continued, end] = match;
        const before = content.substring(position, match.index);
        position = match.index! + text.length;

        if (end) {
            lines.push({ source: source + before, code: code + before });
            source = "";
            code = "";
        } else {
            source += before + text;
            code += before + (comment ? " " : continued ? "" : text);
        }
    }

    const rest = content.substring(position);
    lines.push({ source: source + rest, code: code + rest });
    return lines;
}

/**
 * Parses defines array into a Map of macro name → value.
 * Supports both "MACRO" (value defaults to "1") and "MACRO=VALUE" syntax.
 */
function parseDefines(defines: string[]): Map<string, string> {
    const result = new Map<string, string>();
    for (const def of defines) {
        const eqIndex = def.indexOf("=");
        if (eqIndex !== -1) {
            const name = def.substring(0, eqIndex);
            const value = def.substring(eqIndex + 1);
            result.set(name, value);
        } else {
            result.set(def, "1");
        }
    }
    return result;
}

// a space to skip, a number, true, false or unknown, or an operator
const TOKEN =
    /\s+|(0[xX][0-9a-fA-F]+|0[bB][01]+|\d+)[uUlL]*(?!\w)|(true|false|unknown)(?!\w)|(&&|\|\||[=!<>]=|<<|>>|[-+*/%<>&^|!~()?:])/y;

// from the lowest to the highest precedence
const BINARY_OPERATORS = [
    ["||"],
    ["&&"],
    ["|"],
    ["^"],
    ["&"],
    ["==", "!="],
    ["<", ">", "<=", ">="],
    ["<<", ">>"],
    ["+", "-"],
    ["*", "/", "%"]
];

function calculate(operator: string, a: bigint, b: bigint): bigint {
    switch (operator) {
        case "|":
            return a | b;
        case "^":
            return a ^ b;
        case "&":
            return a & b;
        case "==":
            return BigInt(a == b);
        case "!=":
            return BigInt(a != b);
        case "<":
            return BigInt(a < b);
        case ">":
            return BigInt(a > b);
        case "<=":
            return BigInt(a <= b);
        case ">=":
            return BigInt(a >= b);
        case "+":
            return a + b;
        case "-":
            return a - b;
        case "*":
            return a * b;
        case "/":
            return a / b;
        case "%":
            return a % b;
    }
    // << and >>
    if (b < 0n || b > 63n) {
        throw new Error("Invalid shift");
    }
    return operator == "<<" ? a << b : a >> b;
}

/**
 * Calculates a constant integer expression as the C preprocessor does. The
 * expression comes from the project file, so it is parsed here and never run as
 * JavaScript. Throws an error if there is anything else in it.
 *
 * "unknown" in the expression can be any number. The result is undefined if it
 * depends on that number.
 */
function evaluateExpression(expr: string): boolean | undefined {
    const tokens: string[] = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < expr.length) {
        const match = TOKEN.exec(expr);
        if (!match) {
            throw new Error("Unexpected character");
        }
        const token = match[1] ?? match[2] ?? match[3];
        if (token) {
            tokens.push(token);
        }
    }

    let position = 0;

    const accept = (...expected: string[]) =>
        expected.includes(tokens[position]) ? tokens[position++] : undefined;

    const expect = (expected: string) => {
        if (!accept(expected)) {
            throw new Error(`${expected} expected`);
        }
    };

    // The parsed parts are functions, because the part that && || and ?: skip
    // must not be calculated: it can be a division by zero. They return
    // undefined if the value is not known.
    type Value = () => bigint | undefined;

    const parseConditional = (): Value => {
        const condition = parseBinary(0);
        if (!accept("?")) {
            return condition;
        }
        const a = parseConditional();
        expect(":");
        const b = parseConditional();
        return () => {
            const value = condition();
            return value === undefined ? undefined : value ? a() : b();
        };
    };

    const parseBinary = (level: number): Value => {
        if (level == BINARY_OPERATORS.length) {
            return parseUnary();
        }
        let result = parseBinary(level + 1);
        let operator: string | undefined;
        while ((operator = accept(...BINARY_OPERATORS[level]))) {
            const op = operator;
            const a = result;
            const b = parseBinary(level + 1);
            if (op == "||" || op == "&&") {
                // 1 || unknown is 1 and 0 && unknown is 0
                const decisive = op == "||";
                result = () => {
                    const x = a();
                    if (x !== undefined && !!x == decisive) {
                        return BigInt(decisive);
                    }
                    const y = b();
                    if (y !== undefined && !!y == decisive) {
                        return BigInt(decisive);
                    }
                    return x === undefined || y === undefined
                        ? undefined
                        : BigInt(!decisive);
                };
            } else {
                result = () => {
                    const x = a();
                    const y = b();
                    return x === undefined || y === undefined
                        ? undefined
                        : calculate(op, x, y);
                };
            }
        }
        return result;
    };

    const parseUnary = (): Value => {
        const operator = accept("!", "~", "-", "+");
        if (operator) {
            const a = parseUnary();
            return () => {
                const x = a();
                if (x === undefined) {
                    return undefined;
                }
                switch (operator) {
                    case "!":
                        return BigInt(!x);
                    case "~":
                        return ~x;
                    case "-":
                        return -x;
                }
                return x;
            };
        }

        if (accept("(")) {
            const result = parseConditional();
            expect(")");
            return result;
        }

        const token = tokens[position++];
        if (token == "true" || token == "false") {
            return () => BigInt(token == "true");
        }
        if (token == "unknown") {
            return () => undefined;
        }
        if (!/^\d/.test(token)) {
            throw new Error("Number expected");
        }
        // 010 is an octal number in C
        const value = BigInt(token.replace(/^0(?=\d)/, "0o"));
        return () => value;
    };

    const result = parseConditional();
    if (position != tokens.length) {
        throw new Error("End of the expression expected");
    }
    const value = result();
    return value === undefined ? undefined : !!value;
}

/**
 * Evaluates a preprocessor condition expression given a map of defined macros.
 * Macros in the defines map are considered defined (true) and substituted with their values.
 * Macros in the notDefinedSet are considered NOT defined (false).
 * Other macros are UNKNOWN - we cannot determine their value.
 *
 * @param condition - The condition expression (e.g., "defined(FOO) || defined(BAR)")
 * @param definesMap - Map of macro names to their values
 * @param notDefinedSet - Set of macro names that are explicitly not defined
 * @returns true/false if fully determinable, undefined if unknown macros are involved
 */
function evaluateCondition(
    condition: string,
    definesMap: Map<string, string>,
    notDefinedSet: Set<string>
): boolean | undefined {
    // Normalize whitespace
    let expr = condition.trim();

    // Handle defined(MACRO) and defined MACRO
    // Replace with "1" if in defines, "0" if in notDefined, "unknown" otherwise
    expr = expr.replace(/defined\s*\(\s*(\w+)\s*\)/g, (_, macro) => {
        if (definesMap.has(macro)) {
            return "1";
        } else if (notDefinedSet.has(macro)) {
            return "0";
        } else {
            return "unknown";
        }
    });
    expr = expr.replace(/defined\s+(\w+)/g, (_, macro) => {
        if (definesMap.has(macro)) {
            return "1";
        } else if (notDefinedSet.has(macro)) {
            return "0";
        } else {
            return "unknown";
        }
    });

    // Check if there are any remaining identifiers (macros used directly without defined())
    // Substitute with their values if known, "0" if in notDefined, otherwise mark as unknown
    const remainingIdentifiers = expr.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g);
    if (remainingIdentifiers) {
        for (const id of remainingIdentifiers) {
            if (!["true", "false", "unknown"].includes(id) && !/^\d+$/.test(id)) {
                if (definesMap.has(id)) {
                    // Substitute with the macro's value
                    expr = expr.replace(new RegExp(`\\b${id}\\b`, "g"), definesMap.get(id)!);
                } else if (notDefinedSet.has(id)) {
                    // Macro is explicitly not defined, treat as 0
                    expr = expr.replace(new RegExp(`\\b${id}\\b`, "g"), "0");
                } else {
                    expr = expr.replace(new RegExp(`\\b${id}\\b`, "g"), "unknown");
                }
            }
        }
    }

    // Now we have an expression with only numbers, operators and "unknown"
    // Evaluate the expression
    try {
        return evaluateExpression(expr);
    } catch {
        return undefined;
    }
}

/**
 * Parses preprocessor directives from source lines. Each directive must be
 * recognized, otherwise #endif is matched with a wrong #if.
 */
function parseDirective(line: SourceLine, lineIndex: number): Directive | null {
    const trimmed = line.code.trim();
    if (!trimmed.startsWith("#")) {
        return null;
    }

    // Match preprocessor directives
    const ifMatch = trimmed.match(/^#\s*if\b\s*(.*)$/);
    if (ifMatch) {
        return { type: "if", condition: ifMatch[1], lineIndex };
    }

    const ifdefMatch = trimmed.match(/^#\s*ifdef\s+(\w+)/);
    if (ifdefMatch) {
        return {
            type: "ifdef",
            condition: ifdefMatch[1],
            lineIndex
        };
    }

    const ifndefMatch = trimmed.match(/^#\s*ifndef\s+(\w+)/);
    if (ifndefMatch) {
        return {
            type: "ifndef",
            condition: ifndefMatch[1],
            lineIndex
        };
    }

    const elifdefMatch = trimmed.match(/^#\s*elif(n?)def\s+(\w+)/);
    if (elifdefMatch) {
        const [, not, macro] = elifdefMatch;
        return {
            type: "elif",
            condition: `${not ? "!" : ""}defined(${macro})`,
            lineIndex
        };
    }

    const elifMatch = trimmed.match(/^#\s*elif\b\s*(.*)$/);
    if (elifMatch) {
        return {
            type: "elif",
            condition: elifMatch[1],
            lineIndex
        };
    }

    if (/^#\s*else\b/.test(trimmed)) {
        return { type: "else", lineIndex };
    }

    if (/^#\s*endif\b/.test(trimmed)) {
        return { type: "endif", lineIndex };
    }

    return null;
}

/**
 * Finds matching conditional blocks (if/ifdef/ifndef with their elif/else/endif).
 */
function findConditionalBlocks(lines: SourceLine[]): ConditionalBlock[] {
    const blocks: ConditionalBlock[] = [];
    const stack: Directive[][] = [];

    for (let i = 0; i < lines.length; i++) {
        const directive = parseDirective(lines[i], i);
        if (!directive) continue;

        if (
            directive.type === "if" ||
            directive.type === "ifdef" ||
            directive.type === "ifndef"
        ) {
            stack.push([directive]);
        } else if (
            directive.type === "elif" ||
            directive.type === "else"
        ) {
            if (stack.length > 0) {
                stack[stack.length - 1].push(directive);
            }
        } else if (directive.type === "endif") {
            if (stack.length > 0) {
                const directives = stack.pop()!;
                directives.push(directive);
                blocks.push({
                    directives,
                    startLine: directives[0].lineIndex,
                    endLine: directive.lineIndex
                });
            }
        }
    }

    return blocks;
}

/**
 * Finds the first line with #undef of a given macro or with #define that gives
 * it another value. The value is not known after that line.
 */
function findChangedMacros(
    lines: SourceLine[],
    definesMap: Map<string, string>,
    notDefinedSet: Set<string>
): Map<string, number> {
    const result = new Map<string, number>();
    lines.forEach((line, lineIndex) => {
        const match = line.code.match(/^\s*#\s*(?:undef|define)\s+(\w+)(.*)/);
        if (!match || result.has(match[1])) {
            return;
        }
        const [text, macro, value] = match;
        const isUndef = /^\s*#\s*undef/.test(text);
        if (
            isUndef
                ? definesMap.has(macro)
                : notDefinedSet.has(macro) ||
                  (definesMap.has(macro) &&
                      definesMap.get(macro) !== value.trim())
        ) {
            result.set(macro, lineIndex);
        }
    });
    return result;
}

/**
 * Processes a single conditional block and returns the resulting lines.
 * Returns null if the block should be kept as-is (cannot be simplified).
 */
function processBlock(
    lines: SourceLine[],
    block: ConditionalBlock,
    allDefinesMap: Map<string, string>,
    allNotDefinedSet: Set<string>,
    changedMacros: Map<string, number>
): SourceLine[] | null {
    const { directives } = block;

    // Build sections: each section has a condition evaluation, directive info, and line range
    interface Section {
        directive: Directive;
        conditionResult: boolean | undefined;
        startLine: number;
        endLine: number;
    }

    const sections: Section[] = [];
    let previousBranchTaken = false;

    for (let i = 0; i < directives.length - 1; i++) {
        const current = directives[i];
        const next = directives[i + 1];

        let conditionResult: boolean | undefined;

        // Macros that are still known in this line
        const isKnown = (macro: string) => {
            const changed = changedMacros.get(macro);
            return changed === undefined || changed > current.lineIndex;
        };
        const definesMap = new Map(
            [...allDefinesMap].filter(([macro]) => isKnown(macro))
        );
        const notDefinedSet = new Set([...allNotDefinedSet].filter(isKnown));

        if (current.type === "if") {
            conditionResult = evaluateCondition(current.condition!, definesMap, notDefinedSet);
        } else if (current.type === "ifdef") {
            // For #ifdef MACRO: true if in defines, false if in notDefined, undefined if unknown
            const macro = current.condition!;
            if (definesMap.has(macro)) {
                conditionResult = true;
            } else if (notDefinedSet.has(macro)) {
                conditionResult = false;
            } else {
                conditionResult = undefined;
            }
        } else if (current.type === "ifndef") {
            // For #ifndef MACRO: false if in defines, true if in notDefined, undefined if unknown
            const macro = current.condition!;
            if (definesMap.has(macro)) {
                conditionResult = false;
            } else if (notDefinedSet.has(macro)) {
                conditionResult = true;
            } else {
                conditionResult = undefined;
            }
        } else if (current.type === "elif") {
            if (previousBranchTaken) {
                conditionResult = false;
            } else {
                conditionResult = evaluateCondition(current.condition!, definesMap, notDefinedSet);
            }
        } else if (current.type === "else") {
            conditionResult = !previousBranchTaken;
        }

        sections.push({
            directive: current,
            conditionResult,
            startLine: current.lineIndex + 1,
            endLine: next.lineIndex
        });

        if (conditionResult === true) {
            previousBranchTaken = true;
        }
    }

    // Check if we can simplify this block
    const definitelyTrueSection = sections.find(s => s.conditionResult === true);
    const allDefinitelyFalse = sections.every(s => s.conditionResult === false);
    const anyUndefined = sections.some(s => s.conditionResult === undefined);

    if (definitelyTrueSection && !anyUndefined) {
        // All conditions are known and one is true - return only that section's content
        return lines.slice(definitelyTrueSection.startLine, definitelyTrueSection.endLine);
    } else if (allDefinitelyFalse) {
        // All conditions are definitely false - remove the entire block
        return [];
    } else if (anyUndefined) {
        // Partial simplification: remove definitely-false branches, keep undefined ones,
        // and if there's a definitely-true branch, make it the else

        // Filter to get non-false sections (undefined or true)
        const nonFalseSections = sections.filter(s => s.conditionResult !== false);

        if (nonFalseSections.length === 0) {
            // Shouldn't happen, but safety check
            return [];
        }

        // Check if we removed any sections (otherwise no simplification needed)
        if (nonFalseSections.length === sections.length) {
            return null; // No simplification possible
        }

        // Build the new conditional block. The directives that stay are not
        // changed, so they keep their comments.
        const result: SourceLine[] = [];

        const indentation = lines[block.startLine].code.match(/^\s*/)![0];
        const addDirective = (text: string) => {
            const line = indentation + text;
            result.push({ source: line, code: line });
        };

        // Find the first true section (if any) - this becomes the else branch
        const trueSectionIndex = nonFalseSections.findIndex(s => s.conditionResult === true);

        // Get undefined sections (these stay as conditions)
        const undefinedSections = nonFalseSections.filter(s => s.conditionResult === undefined);

        if (undefinedSections.length === 0 && trueSectionIndex !== -1) {
            // Only a true section remains - just return its content
            return lines.slice(nonFalseSections[trueSectionIndex].startLine, nonFalseSections[trueSectionIndex].endLine);
        }

        // Build the new #if/#elif/#else/#endif structure
        for (let i = 0; i < undefinedSections.length; i++) {
            const section = undefinedSections[i];
            const directive = section.directive;

            if (i === 0 && directive.type === "elif") {
                // #elif without the sections before it becomes #if
                addDirective(`#if ${directive.condition}`);
            } else {
                result.push(lines[directive.lineIndex]);
            }

            // Add the section content
            for (let j = section.startLine; j < section.endLine; j++) {
                result.push(lines[j]);
            }
        }

        // If there's a true section, add it as #else
        if (trueSectionIndex !== -1) {
            const trueSection = nonFalseSections[trueSectionIndex];
            if (trueSection.directive.type === "else") {
                result.push(lines[trueSection.directive.lineIndex]);
            } else {
                addDirective("#else");
            }
            for (let j = trueSection.startLine; j < trueSection.endLine; j++) {
                result.push(lines[j]);
            }
        }

        result.push(lines[block.endLine]);

        return result;
    }

    // Cannot simplify - keep as-is
    return null;
}

/**
 * Removes #include directives that match any of the given prefixes.
 * Matches both #include <prefix...> and #include "prefix..." forms.
 *
 * @param lines - Array of source lines
 * @param prefixes - Array of prefixes to match (e.g., ["eez/"])
 * @returns Array of lines with matching includes removed
 */
function removeIncludes(lines: string[], prefixes: string[]): string[] {
    if (prefixes.length === 0) {
        return lines;
    }

    return lines.filter(line => {
        const trimmed = line.trim();

        // Match #include <...> or #include "..."
        const includeMatch = trimmed.match(/^#\s*include\s*[<"]([^>"]+)[>"]/)
        if (!includeMatch) {
            return true; // Not an include, keep the line
        }

        const includePath = includeMatch[1];

        // Check if the include path starts with any of the prefixes
        for (const prefix of prefixes) {
            if (includePath.startsWith(prefix)) {
                return false; // Remove this line
            }
        }

        return true; // Keep the line
    });
}

/**
 * Normalizes empty lines in the content:
 * - Replaces consecutive empty lines with a single empty line (the line after
 *   them keeps its indentation)
 * - Removes leading and trailing empty lines
 *
 * @param content - The source content
 * @returns The content with normalized empty lines
 */
function normalizeEmptyLines(content: string): string {
    // Replace consecutive empty lines with a single empty line
    // An empty line is one that contains only whitespace
    let result = content.replace(/\r?\n(?:[^\S\n]*\n){2,}/g, "\n\n");

    // Remove leading empty lines
    result = result.replace(/^(\s*\r?\n)+/, "");

    // Remove trailing empty lines
    result = result.replace(/(\r?\n\s*)+$/, "");

    return result;
}

/**
 * Cleans up C preprocessor definitions from a source file.
 *
 * @param content - The source file content
 * @param defines - Array of macro definitions. Supports both "MACRO" and "MACRO=VALUE" syntax.
 * @param notDefined - Array of macro names that are explicitly not defined (optional)
 * @param removeIncludePrefixes - Array of include path prefixes to remove (optional)
 * @returns The cleaned up source file content
 */
export function cleanupSourceFile(
    content: string,
    defines: string[],
    notDefined: string[] = [],
    removeIncludePrefixes: string[] = []
): string {
    const definesMap = parseDefines(defines);
    const notDefinedSet = new Set(notDefined);

    // Remove includes with matching prefixes
    let lines = parseLines(
        removeIncludes(content.split("\n"), removeIncludePrefixes).join("\n")
    );

    // Process blocks from innermost to outermost (by processing in reverse order of discovery)
    // This handles nested conditionals correctly
    let changed = true;
    while (changed) {
        changed = false;
        const blocks = findConditionalBlocks(lines);
        const changedMacros = findChangedMacros(lines, definesMap, notDefinedSet);

        // Sort by start line descending to process from bottom to top
        // This ensures line indices remain valid after modifications
        blocks.sort((a, b) => b.startLine - a.startLine);

        for (const block of blocks) {
            const result = processBlock(
                lines,
                block,
                definesMap,
                notDefinedSet,
                changedMacros
            );
            if (result !== null) {
                // Replace the block with the result
                const before = lines.slice(0, block.startLine);
                const after = lines.slice(block.endLine + 1);
                lines = [...before, ...result, ...after];
                changed = true;
                break; // Restart since line indices changed
            }
        }
    }

    // Normalize empty lines
    return normalizeEmptyLines(lines.map(line => line.source).join("\n"));
}
