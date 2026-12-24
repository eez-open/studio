// Finds out, from the text only, what is edited at the cursor position of an
// expression. The expression is usually not complete (so it can't be parsed)
// while it is typed.

export type CompletionContext = {
    // the text that is replaced with the selected completion
    from: number;
    to: number;
    // part of the replaced text which is before the cursor
    prefix: string;
} & (
    | {
          type: "identifier";
          // inside of the "[...]"
          insideIndex: boolean;
      }
    | {
          type: "member";
          // expression before the "."
          object: string;
      }
    | {
          // inside of the T"..."
          type: "text-resource";
      }
);

const IDENTIFIER_CHAR = /[\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}$\u200C\u200D]/u;

export function isIdentifierChar(char: string | undefined) {
    return char != undefined && IDENTIFIER_CHAR.test(char);
}

function getIdentifierStart(text: string, position: number, min: number) {
    while (position > min && isIdentifierChar(text[position - 1])) {
        position--;
    }
    return position;
}

function skipWhitespaceBackward(text: string, position: number, min: number) {
    while (position > min && /\s/.test(text[position - 1])) {
        position--;
    }
    return position;
}

////////////////////////////////////////////////////////////////////////////////

// Start of the expression inside of the "...{expression}..." which encloses
// the position.
function getTemplateExpressionStart(text: string, position: number) {
    const start = text.lastIndexOf("{", position - 1);
    if (position == 0 || start == -1) {
        return undefined;
    }
    if (text.substring(start, position).indexOf("}") != -1) {
        return undefined;
    }
    return start + 1;
}

////////////////////////////////////////////////////////////////////////////////

interface CodeScan {
    // opened and not closed: "(", "[", "{", "${" and "`"
    brackets: string[];
    // matching pairs of brackets: position of the closing one -> position of
    // the opening one
    pairs: Map<number, number>;
    // the position is inside of the T"..." that starts here
    textResourceStart?: number;
}

// Returns undefined if there is nothing to complete at the end position:
// inside of the string or the comment.
function scanCode(
    text: string,
    start: number,
    end: number
): CodeScan | undefined {
    const brackets: { bracket: string; position: number }[] = [];
    const pairs = new Map<number, number>();

    let i = start;
    while (i < end) {
        const char = text[i];

        if (brackets[brackets.length - 1]?.bracket == "`") {
            if (char == "\\") {
                i++;
            } else if (char == "`") {
                brackets.pop();
            } else if (char == "$" && text[i + 1] == "{" && i + 1 < end) {
                brackets.push({ bracket: "${", position: i });
                i++;
            }
            i++;
            continue;
        }

        if (char == '"' || char == "'") {
            const stringStart = i + 1;
            i++;
            while (i < end && text[i] != char) {
                i += text[i] == "\\" ? 2 : 1;
            }
            if (i >= end) {
                if (
                    text[stringStart - 2] == "T" &&
                    stringStart - 2 >= start &&
                    !(
                        stringStart - 3 >= start &&
                        isIdentifierChar(text[stringStart - 3])
                    )
                ) {
                    return {
                        brackets: brackets.map(({ bracket }) => bracket),
                        pairs,
                        textResourceStart: stringStart
                    };
                }
                return undefined;
            }
        } else if (char == "`") {
            if (/(^|[^\p{L}\p{Nd}$_])(JSON|json)$/u.test(text.substring(start, i))) {
                i = text.indexOf("`", i + 1);
                if (i == -1 || i >= end) {
                    return undefined;
                }
            } else {
                brackets.push({ bracket: "`", position: i });
            }
        } else if (char == "/" && text[i + 1] == "*") {
            const commentEnd = text.indexOf("*/", i + 2);
            if (commentEnd == -1 || commentEnd + 2 > end) {
                return undefined;
            }
            i = commentEnd + 1;
        } else if (char == "/" && text[i + 1] == "/") {
            i = text.indexOf("\n", i);
            if (i == -1 || i >= end) {
                return undefined;
            }
        } else if (char == "(" || char == "[" || char == "{") {
            brackets.push({ bracket: char, position: i });
        } else if (char == ")" || char == "]" || char == "}") {
            const open = brackets.pop();
            if (open) {
                pairs.set(i, open.position);
            }
        }

        i++;
    }

    if (brackets[brackets.length - 1]?.bracket == "`") {
        return undefined;
    }

    return { brackets: brackets.map(({ bracket }) => bracket), pairs };
}

// Start of the operand that ends at the position, for example:
//    1 + arr[i + 1].field
//        ^               ^
function getOperandStart(
    text: string,
    end: number,
    min: number,
    pairs: Map<number, number>
): number | undefined {
    let position = end;

    while (true) {
        // calls and indexes
        let hasBrackets = false;
        while (
            position > min &&
            (text[position - 1] == ")" || text[position - 1] == "]")
        ) {
            const open = pairs.get(position - 1);
            if (open == undefined) {
                return undefined;
            }
            position = open;
            hasBrackets = true;
        }

        const identifierStart = getIdentifierStart(text, position, min);
        if (identifierStart == position) {
            // (expression) or [array]
            return hasBrackets ? position : undefined;
        }
        position = identifierStart;

        const beforeIdentifier = skipWhitespaceBackward(text, position, min);
        if (beforeIdentifier > min && text[beforeIdentifier - 1] == ".") {
            position = skipWhitespaceBackward(text, beforeIdentifier - 1, min);
        } else {
            return position;
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

export function getCompletionContext(
    text: string,
    selectionStart: number,
    selectionEnd: number,
    isTemplate: boolean
): CompletionContext | undefined {
    let start = 0;
    if (isTemplate) {
        const expressionStart = getTemplateExpressionStart(
            text,
            selectionStart
        );
        if (expressionStart == undefined) {
            return undefined;
        }
        start = expressionStart;
    }

    const scan = scanCode(text, start, selectionStart);
    if (!scan) {
        return undefined;
    }

    if (scan.textResourceStart != undefined) {
        const from = scan.textResourceStart;
        const quote = text[from - 1];
        let to = selectionEnd;
        while (to < text.length && !/[\s"'`(){}\[\],+?:]/.test(text[to])) {
            to++;
        }
        // replace the whole ID only if the string is closed
        if (text[to] != quote) {
            to = selectionEnd;
        }
        return {
            type: "text-resource",
            from,
            to,
            prefix: text.substring(from, selectionStart)
        };
    }

    const from = getIdentifierStart(text, selectionStart, start);
    let to = selectionEnd;
    while (to < text.length && isIdentifierChar(text[to])) {
        to++;
    }
    const prefix = text.substring(from, selectionStart);

    if (/^\p{Nd}/u.test(prefix)) {
        // number
        return undefined;
    }

    const beforePrefix = skipWhitespaceBackward(text, from, start);
    const charBeforePrefix =
        beforePrefix > start ? text[beforePrefix - 1] : undefined;

    if (charBeforePrefix == ".") {
        const objectEnd = skipWhitespaceBackward(text, beforePrefix - 1, start);
        const objectStart = getOperandStart(
            text,
            objectEnd,
            start,
            scan.pairs
        );
        if (objectStart == undefined) {
            return undefined;
        }
        return {
            type: "member",
            from,
            to,
            prefix,
            object: text.substring(objectStart, objectEnd)
        };
    }

    const bracket = scan.brackets[scan.brackets.length - 1];

    if (
        bracket == "{" &&
        (charBeforePrefix == "{" || charBeforePrefix == ",")
    ) {
        // name of the field in the object literal
        return undefined;
    }

    return {
        type: "identifier",
        from,
        to,
        prefix,
        insideIndex: scan.brackets.indexOf("[") != -1
    };
}
