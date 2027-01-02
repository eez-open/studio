// Tests of the #if evaluation in the generated C files
// (packages/project-editor/build/cleanup-c-source-files.ts, run as TypeScript
// by Node 23.6+).
//     node --test "tests/build/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import { cleanupSourceFile } from "../../packages/project-editor/build/cleanup-c-source-files.ts";

// true or false, or undefined if the #if stays in the file
function evaluate(condition, defines = [], notDefined = []) {
    const source = `#if ${condition}\nYES\n#else\nNO\n#endif`;
    const result = cleanupSourceFile(source, defines, notDefined);
    if (result == source) {
        return undefined;
    }
    assert.ok(result == "YES" || result == "NO", result);
    return result == "YES";
}

test("numbers and operators as in C", () => {
    for (const condition of [
        "1",
        "true",
        "!0",
        "!!5",
        "-1",
        "~0",
        "+1",
        "2 + 3 * 4 == 14",
        "(2 + 3) * 4 == 20",
        "10 - 4 - 3 == 3",
        "7 / 2 == 3",
        "-7 / 2 == -3",
        "7 % 4 == 3",
        "1 << 4 == 16",
        "1 << 40 > 0",
        "0x1F == 31",
        "0b101 == 5",
        "010 == 8",
        "199901L >= 199901UL",
        "3 != 4",
        "!(3 == 4)",
        "(2 && 3) == 1",
        "1 || 0 && 0",
        "1 | 0 == 1",
        "(6 & 3) == 2",
        "(6 ^ 3) == 5",
        "0 ? 0 : 1",
        "1 ? 1 : 0 ? 0 : 0",
        "1 || 1 / 0",
        "1 /* a comment */"
    ]) {
        assert.equal(evaluate(condition), true, condition);
        assert.equal(evaluate(`!(${condition})`), false, `!(${condition})`);
    }
});

test("macros", () => {
    const defines = ["A", "VERSION=9", "OFF=0"];
    const notDefined = ["B"];
    const check = (condition, expected) =>
        assert.equal(evaluate(condition, defines, notDefined), expected, condition);

    check("defined(A)", true);
    check("defined A && !defined(B)", true);
    check("defined(B)", false);
    check("A", true);
    check("B", false);
    check("OFF", false);
    check("VERSION >= 9", true);
    check("VERSION != 9", false);
    check("VERSION > 9 || (VERSION == 9 && A)", true);

    // X is not known
    check("defined(X)", undefined);
    check("X > 1", undefined);
    check("defined(X) || defined(A)", true);
    check("defined(X) && defined(B)", false);
    check("defined(X) && defined(A)", undefined);
});

test("a macro that isn't known can be any number", () => {
    // B is not defined, X and Y are not known
    const check = (condition, expected) =>
        assert.equal(evaluate(condition, ["A"], ["B"]), expected, condition);

    for (const condition of [
        "X",
        "!X",
        "(X) > 1",
        "1 < (X)",
        "(X > 1)",
        "X + 0 > 1",
        "X - 2",
        "X / 2",
        "X & 2",
        "(X & 2) == 2",
        "~X",
        "-(X) < -1",
        "(X ? 2 : 3) > 2",
        "(X * 100 + Y) >= 406",
        "defined(X) && !defined(Y)",
        "defined(X) && !(defined(Y) || defined(B))",
        "(X) > 1 && A",
        "(X) > 1 || B",
        "X && 1 / 0",
        "X(1) > 1"
    ]) {
        check(condition, undefined);
    }

    // the same result for each number
    check("(X) > 1 || A", true);
    check("A || (X) > 1", true);
    check("(X) > 1 && B", false);
    check("B && (X) > 1", false);
    check("!((X) > 1 && B)", true);
    check("!defined(A) && !defined(X)", false);
    check("A ? 1 : X", true);
});

test("the code under an unknown condition stays", () => {
    const source = [
        "#if (X) > 1",
        "one",
        "#elif defined(B)",
        "two",
        "#else",
        "three",
        "#endif"
    ];
    assert.equal(
        cleanupSourceFile(source.join("\n"), [], ["B"]),
        ["#if (X) > 1", "one", "#else", "three", "#endif"].join("\n")
    );
});

test("#ifdef and #ifndef stay as they are when an #elif is removed", () => {
    const clean = (...lines) =>
        cleanupSourceFile(lines.join("\n"), ["A"], ["B"]).split("\n");

    // X is not known
    for (const first of ["#ifdef X", "#ifndef X", "#if X"]) {
        assert.deepEqual(
            clean(first, "one", "#elif defined(B)", "two", "#endif"),
            [first, "one", "#endif"]
        );
        assert.deepEqual(
            clean(first, "one", "#elif A", "two", "#else", "three", "#endif"),
            [first, "one", "#else", "two", "#endif"]
        );
        assert.deepEqual(
            clean(first, "one", "#elif B", "two", "#elif Y", "three", "#endif"),
            [first, "one", "#elif Y", "three", "#endif"]
        );
    }

    // the first #elif that stays becomes #if
    assert.deepEqual(
        clean("#ifdef B", "one", "#elif X", "two", "#endif"),
        ["#if X", "two", "#endif"]
    );
});

test("comments after the directives", () => {
    const clean = (...lines) =>
        cleanupSourceFile(lines.join("\n"), ["A"], ["B"]).split("\n");

    for (const comment of ["", " // B", "// B", " /* B */", "/* B */", " B"]) {
        // X is not known
        assert.deepEqual(
            clean(
                "#ifdef X",
                "one",
                `#ifdef B${comment && " " + comment}`,
                "two",
                `#else${comment}`,
                "three",
                `#endif${comment}`,
                "four",
                "#endif"
            ),
            ["#ifdef X", "one", "three", "four", "#endif"],
            comment
        );

        const unknown = [
            `#ifndef X${comment && " " + comment}`,
            "one",
            `#else${comment}`,
            "two",
            `#endif${comment}`
        ];
        assert.deepEqual(clean(...unknown), unknown, comment);
        assert.deepEqual(clean("#if A", ...unknown, "#endif"), unknown, comment);
    }
});

test("#if and #elif without a space", () => {
    const clean = (...lines) =>
        cleanupSourceFile(lines.join("\n"), ["A"], ["B"]).split("\n");

    assert.deepEqual(
        clean("#ifdef X", "#if(B)", "one", "#elif!B", "two", "#endif", "#endif"),
        ["#ifdef X", "two", "#endif"]
    );
});

test("comments before the directives and over more lines", () => {
    const clean = source => cleanupSourceFile(source, ["A"], ["B"]);

    assert.equal(clean("#ifdef A /* one\ntwo */\nthree\n#endif"), "three");
    assert.equal(clean("#ifdef B\none\n#else /* two\n*/\nthree\n#endif"), "three");
    assert.equal(clean("#ifdef B\none\n#endif /* two\n*/\nthree"), "three");
    assert.equal(clean("/* one */ #ifdef A\ntwo\n/**/#endif"), "two");
    assert.equal(clean("#ifdef A // /*\none\n#endif"), "one");
    assert.equal(clean("#ifdef A /* // */\none\n#endif"), "one");
    assert.equal(clean("#if A && /* B */ 1 // B\none\n#endif"), "one");

    // X is not known
    for (const source of [
        "#ifdef X /* one\ntwo */\nthree\n#else /* four\n*/\nfive\n#endif // X",
        "/* one */ #if X\ntwo\n/* three */ #endif"
    ]) {
        assert.equal(clean(source), source);
    }
    assert.equal(
        clean("  #if X // one\ntwo\n  #elif B\nthree\n  #else // four\nfive\n  #endif // six"),
        "  #if X // one\ntwo\n  #else // four\nfive\n  #endif // six"
    );
    assert.equal(
        clean("  #if B\none\n  #elif X // two\nthree\n  #elif A\nfour\n  #endif"),
        "  #if X\nthree\n  #else\nfour\n  #endif"
    );
});

test("text in comments and strings is not a directive or a comment", () => {
    for (const text of [
        "/*\n#else\n*/",
        "/*\n # else use this\n # endif closes it\n # if you need it\n*/",
        "// one \\\n#else",
        'x = "/*";',
        'x = "\\"/*";',
        "x = '\"'; y = '\\''; // it's",
        'x = "one \\\n#else";',
        "// don't /*"
    ]) {
        for (const end of ["\n", "\r\n"]) {
            const body = text.replaceAll("\n", end);
            assert.equal(
                cleanupSourceFile(`#ifdef A${end}${body}${end}#else${end}two${end}#endif`, ["A"]).trimEnd(),
                body,
                text
            );
        }
    }
});

test("directives over more lines", () => {
    const clean = source => cleanupSourceFile(source, ["A"], ["B"]);

    assert.equal(clean("#ifdef X\n#ifdef \\\n  B\none\n#endif\ntwo\n#endif"), "#ifdef X\ntwo\n#endif");
    assert.equal(clean("#if A && \\\n  !B\none\n#else\ntwo\n#endif"), "one");
    assert.equal(clean("#if A && \\\r\n  B\r\none\r\n#endif\r\ntwo"), "two");
    assert.equal(
        clean("#if X && \\\n  A\none\n#elif B\ntwo\n#endif"),
        "#if X && \\\n  A\none\n#endif"
    );
});

test("#elifdef and #elifndef", () => {
    const clean = (...lines) =>
        cleanupSourceFile(lines.join("\n"), ["A"], ["B"]).split("\n");

    assert.deepEqual(clean("#ifdef A", "one", "#elifdef X", "two", "#endif"), ["one"]);
    assert.deepEqual(clean("#ifdef B", "one", "#elifdef A", "two", "#endif"), ["two"]);
    assert.deepEqual(clean("#ifdef B", "one", "#elifndef A", "two", "#endif"), [""]);

    // X and Y are not known
    assert.deepEqual(
        clean("#ifdef B", "one", "#elifndef X", "two", "#endif"),
        ["#if !defined(X)", "two", "#endif"]
    );
    assert.deepEqual(
        clean("#ifdef X", "one", "#elifndef A", "two", "#elifdef Y", "three", "#endif"),
        ["#ifdef X", "one", "#elifdef Y", "three", "#endif"]
    );
});

test("a macro is not known after #undef or another #define", () => {
    const clean = (...lines) =>
        cleanupSourceFile(lines.join("\n"), ["A", "V=2"], ["B"]).split("\n");
    const block = macro => [`#if ${macro}`, "one", "#endif"];

    for (const [line, macro] of [
        ["#undef A", "A"],
        ["#define A 0", "A"],
        ["# define V 3 // 2", "V"],
        ["#define B", "B"]
    ]) {
        assert.deepEqual(clean(line, ...block(macro)), [line, ...block(macro)]);
        assert.deepEqual(
            clean(...block(macro), line),
            macro == "B" ? [line] : ["one", line]
        );
    }

    // the same value, or a #define that is removed
    assert.deepEqual(clean("#define V 2 // two", ...block("V")), ["#define V 2 // two", "one"]);
    assert.deepEqual(clean("#undef B", ...block("B")), ["#undef B"]);
    assert.deepEqual(
        clean("#ifndef V", "#define V 1", "#endif", ...block("V == 2")),
        ["one"]
    );
});

test("empty lines", () => {
    const clean = source => cleanupSourceFile(source, []);

    assert.equal(clean("one\n\n\n    two"), "one\n\n    two");
    assert.equal(clean("one\n  \n\t\n\n\ttwo"), "one\n\n\ttwo");
    assert.equal(clean("one\r\n\r\n\r\n  two"), "one\n\n  two");
    assert.equal(clean("one\n\n  two\n  three"), "one\n\n  two\n  three");
    assert.equal(clean("\n\n\n  one\n\n\n"), "  one");
});

test("what isn't a C expression stays in the file", () => {
    for (const condition of [
        "1 +",
        "(1",
        "1)",
        "1 2",
        "()",
        "10abc",
        "09",
        "1.5",
        "1 = 1",
        "1 === 1",
        "1 ? 2",
        "1 / 0",
        "1 << 64",
        "1, 1",
        "'a'",
        '"a" == "a"',
        "`a`",
        "[] + 1",
        '__has_include("lvgl.h")',
        "1 \\",
        "(".repeat(100000)
    ]) {
        assert.equal(evaluate(condition), undefined, condition.slice(0, 50));
    }
});

// github.com/eez-open/bb3plus-development/issues/98
test("a condition is never run as JavaScript", () => {
    const octal = text =>
        [...text]
            .map(c => "\\" + c.charCodeAt(0).toString(8).padStart(3, "0"))
            .join("");
    const constructor = `["${octal("constructor")}"]`;
    const call = `[]${constructor}${constructor}("${octal("globalThis.wasRun = true")}")()`;

    for (const condition of [
        `0),${call} ,(0`,
        call,
        `1 || ${call}`,
        `defined(X) || ${call}`
    ]) {
        assert.equal(evaluate(condition), undefined);
        assert.equal(evaluate("A", [`A=${condition}`]), undefined);
    }
    assert.equal(globalThis.wasRun, undefined);
});
