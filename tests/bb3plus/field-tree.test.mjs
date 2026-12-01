// Tests of the tree of the module field names in the Module Fields view
// (packages/instrument/bb3plus/field-tree.ts, run as TypeScript by Node
// 23.6+):
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    buildFieldTree,
    getFieldPathParts,
    joinFieldPathParts
} from "../../packages/instrument/bb3plus/field-tree.ts";

// a row as text: "  group funcgen (i.funcgen)", "    field frequency"
function rowsText(names) {
    return buildFieldTree(names, name => name).map(row =>
        row.kind == "group"
            ? `${"  ".repeat(row.group.depth)}group ${row.group.label} (${row.group.path})`
            : `${"  ".repeat(row.depth)}field ${row.label}`
    );
}

test("field tree: the parts of a name and back", () => {
    assert.deepEqual(getFieldPathParts("rprog"), ["rprog"]);
    assert.deepEqual(getFieldPathParts("i.funcgen.frequency"), ["i", "funcgen", "frequency"]);
    assert.deepEqual(getFieldPathParts("ain[1].value"), ["ain", "[1]", "value"]);
    assert.deepEqual(getFieldPathParts("values[2]"), ["values", "[2]"]);
    assert.deepEqual(getFieldPathParts("boards[1].ch[2].range"), ["boards", "[1]", "ch", "[2]", "range"]);
    for (const name of ["i.funcgen", "ain[1]", "boards[1].ch[2]", "values"]) {
        assert.equal(joinFieldPathParts(getFieldPathParts(name)), name);
    }
});

test("field tree: flat fields, a structure with a nested structure, then flat again", () => {
    assert.deepEqual(rowsText(["rprog", "i.limit", "i.funcgen.waveform", "i.funcgen.duty", "i.mon", "u.set", "status"]), [
        "field rprog",
        "group i (i)",
        "  field limit",
        "  group funcgen (i.funcgen)",
        "    field waveform",
        "    field duty",
        "  field mon",
        "group u (u)",
        "  field set",
        "field status"
    ]);
});

test("field tree: arrays of structures and of scalars", () => {
    assert.deepEqual(rowsText(["ain[0].value", "ain[0].range", "ain[1].value", "values[0]", "values[1]"]), [
        "group ain (ain)",
        "  group [0] (ain[0])",
        "    field value",
        "    field range",
        "  group [1] (ain[1])",
        "    field value",
        "group values (values)",
        "  field [0]",
        "  field [1]"
    ]);
});

test("field tree: the parent of a field and of a group", () => {
    const rows = buildFieldTree(["boards[1].ch[2].range"], name => name);
    const field = rows.at(-1);
    assert.equal(field.parent.path, "boards[1].ch[2]");
    assert.equal(field.parent.parent.path, "boards[1].ch");
    assert.equal(field.parent.parent.parent.parent.path, "boards");
    assert.equal(field.parent.parent.parent.parent.parent, undefined);
});
