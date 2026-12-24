// Tests of the condition of a history rule of a BB3+ module
// (packages/project-editor/features/bb3-module-metadata/history-condition.ts),
// the same cases as in the unit tests of BB3+ (history_condition_parse).
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import { parseBB3HistoryCondition } from "../../packages/project-editor/features/bb3-module-metadata/history-condition.ts";

test("history condition: valid", () => {
    assert.deepEqual(parseBB3HistoryCondition(""), []);
    assert.deepEqual(parseBB3HistoryCondition("oe=1 and i.mon > 1e-2 OFF 0.008"), [
        { field: "oe", bit: undefined },
        { field: "i.mon", bit: undefined }
    ]);
    assert.deepEqual(parseBB3HistoryCondition("ain[0].value<-5 OR din#3 != 0"), [
        { field: "ain[0].value", bit: undefined },
        { field: "din", bit: 3 }
    ]);
});

test("history condition: not valid", () => {
    for (const condition of [
        "a", "a >", "a > b", "> 1", "a > 1 b < 2", "a > 1 AND", "a = 1 AND b = 1 OR c = 1", "a ~ 1", "a > 1 OFF",
        "a > 1 OFF 2", "a < 1 OFF 0", "a = 1 OFF 0", "a#9 = 1", "a#0 = 1", "a = nan"
    ]) {
        assert.equal(parseBB3HistoryCondition(condition), undefined, condition);
    }
});
