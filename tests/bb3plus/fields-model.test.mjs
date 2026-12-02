// Tests of the field catalogs and values of the slots (packages/instrument/
// bb3plus/fields-model.ts, run as TypeScript by Node 23.6+): the modules in the
// slots 1 - 5 and BB3+ itself in the slot 0 (BB3_SLOT), see FRAME_FIELD_CATALOG
// and FRAME_FIELD_VALUES of eez-bb3plus-cm5-firmware/src/bb3/push/push_protocol.h.
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

// the Studio paths "instrument/..." are packages/instrument/....ts
const PACKAGES = path.resolve(import.meta.dirname, "..", "..", "packages");
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("instrument/")) {
            return nextResolve(pathToFileURL(path.join(PACKAGES, specifier + ".ts")).href, context);
        }
        return nextResolve(specifier, context);
    }
});

const { ModuleFields } = await import("../../packages/instrument/bb3plus/fields-model.ts");
const { BB3_SLOT, NUM_SLOTS, getSlotName } = await import("../../packages/instrument/bb3plus/push-protocol.ts");

const BB3_CATALOG = {
    slot: 0,
    state: "ok",
    moduleName: "BB3+",
    moduleBrand: "Envox",
    firmwareVersion: "1.0",
    serialNumber: "123",
    slotLabel: "BB3+",
    slotColor: "Dark=#7192A2;Light=#415D6A;Legacy=#607D8B",
    fields: [
        {
            index: 0,
            name: "din",
            type: 7,
            direction: 1,
            flags: 2,
            size: 4,
            unit: 0,
            maxSampleRate: 1000000,
            channel: 0,
            label: "DIN",
            bits: 3,
            color: "Dark=#7192A2;Light=#415D6A;Legacy=#607D8B",
            channelLabel: "DIN",
            channelColor: "Dark=#7192A2;Light=#415D6A;Legacy=#607D8B",
            pinLabels: ["DIN1", "DIN2", "DIN3"]
        }
    ]
};

// FRAME_FIELD_VALUES: u8 slot, u16 count, { u16 index, u8 size, value }
function valuesFrame(slot, index, value) {
    const payload = Buffer.alloc(3 + 3 + 4);
    payload[0] = slot;
    payload.writeUInt16LE(1, 1);
    payload.writeUInt16LE(index, 3);
    payload[5] = 4;
    payload.writeInt32LE(value, 6);
    return payload;
}

test("the slots are by their number, BB3+ itself is the slot 0", () => {
    assert.equal(BB3_SLOT, 0);
    assert.equal(getSlotName(BB3_SLOT), "BB3+");
    assert.equal(getSlotName(3), "Slot 3");

    const fields = new ModuleFields();
    assert.equal(fields.slots.length, NUM_SLOTS + 1);

    assert.equal(fields.applyCatalog(JSON.stringify(BB3_CATALOG)), 0);
    const bb3 = fields.slots[BB3_SLOT];
    assert.ok(bb3);
    assert.equal(bb3.moduleName, "BB3+");
    assert.equal(bb3.moduleType, 0);
    assert.equal(bb3.fields[0].name, "din");
    assert.equal(bb3.fields[0].bits, 3);
    assert.deepEqual(bb3.fields[0].pinLabels, ["DIN1", "DIN2", "DIN3"]);

    assert.equal(fields.applyCatalog(JSON.stringify({ slot: 2, state: "empty" })), 2);
    assert.equal(fields.slots[2].state, "empty");
    assert.equal(fields.slots[1], undefined);

    assert.equal(fields.applyValues(valuesFrame(0, 0, 5), 1), true);
    assert.equal(bb3.values[0].readInt32LE(0), 5);
    assert.equal(bb3.changeTimes[0], 0);
    assert.equal(fields.applyValues(valuesFrame(0, 0, 2), 2), true);
    assert.equal(bb3.values[0].readInt32LE(0), 2);
    assert.equal(bb3.changeTimes[0], 2);

    fields.clear();
    assert.equal(fields.slots.length, NUM_SLOTS + 1);
    assert.ok(fields.slots.every(slotFields => slotFields == undefined));
});

test("a catalog or values of a slot that doesn't exist are not valid", () => {
    const fields = new ModuleFields();
    assert.equal(fields.applyCatalog("{"), -1);
    assert.equal(fields.applyCatalog(JSON.stringify({ state: "ok" })), -1);
    assert.equal(fields.applyCatalog(JSON.stringify({ ...BB3_CATALOG, slot: -1 })), -1);
    assert.equal(fields.applyCatalog(JSON.stringify({ ...BB3_CATALOG, slot: NUM_SLOTS + 1 })), -1);
    assert.equal(fields.applyCatalog(JSON.stringify({ ...BB3_CATALOG, slot: 0.5 })), -1);
    assert.ok(fields.slots.every(slotFields => slotFields == undefined));

    assert.equal(fields.applyValues(valuesFrame(NUM_SLOTS + 1, 0, 1), 1), false);
    // a slot without a catalog: valid, the values are not kept
    assert.equal(fields.applyValues(valuesFrame(0, 0, 1), 1), true);
});
