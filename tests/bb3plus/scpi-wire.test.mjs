// Tests of the SCPI helpers of a BB3+ module project
// (packages/project-editor/features/scpi/scpi-wire.ts, run as TypeScript by
// Node 23.6+): the short forms of a command header, the enums BB3+ itself
// reads and the names of the generated C enums.
//     node --test "tests/bb3plus/*.test.mjs"

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    BB3_STANDARD_ENUMS,
    findBB3RuntimeCommandHeader,
    findBB3StandardEnum,
    findBB3StandardEnumMember,
    getBB3ModuleCWords,
    getBB3ModuleScpiEnumMemberName,
    getBB3ModuleScpiEnumMemberValue,
    getBB3ModuleScpiEnumTypeName,
    getScpiShortForms
} from "../../packages/project-editor/features/scpi/scpi-wire.ts";

test("short forms: one for each choice of the optional parts", () => {
    assert.deepEqual(getScpiShortForms("OUTPut:PROTection:CLEar"), ["OUTP:PROT:CLE"]);
    assert.deepEqual(getScpiShortForms("SYSTem:EVENt[:NEXT]?"), ["SYST:EVEN?", "SYST:EVEN:NEXT?"]);
    assert.deepEqual(getScpiShortForms("[SOURce#]:VOLTage:MODE"), ["VOLT:MODE", "SOUR:VOLT:MODE"]);
    assert.deepEqual(getScpiShortForms("[SOURce[<n>]]:VOLTage:MODE?"), ["VOLT:MODE?", "SOUR:VOLT:MODE?"]);
    assert.deepEqual(getScpiShortForms("TRIGger[:SEQuence]:EXIT:CONDition"), [
        "TRIG:EXIT:COND",
        "TRIG:SEQ:EXIT:COND"
    ]);
    assert.deepEqual(getScpiShortForms("MEASure[:SCALar]:VOLTage[:DC]?"), [
        "MEAS:VOLT?",
        "MEAS:VOLT:DC?",
        "MEAS:SCAL:VOLT?",
        "MEAS:SCAL:VOLT:DC?"
    ]);
});

test("runtime commands are found by any of their forms", () => {
    assert.equal(findBB3RuntimeCommandHeader("SYSTem:EVENt?"), "SYSTem:EVENt[:NEXT]?");
    assert.equal(findBB3RuntimeCommandHeader("SYSTem:EVENt:NEXT?"), "SYSTem:EVENt[:NEXT]?");
    assert.equal(findBB3RuntimeCommandHeader("INITiate"), "INITiate[:IMMediate]");
    assert.equal(findBB3RuntimeCommandHeader("*RST"), "*RST");
    assert.equal(findBB3RuntimeCommandHeader("SYSTem:EVENt:COUNt?"), undefined);
    assert.equal(findBB3RuntimeCommandHeader("OUTPut[:STATe]"), undefined);
});

test("standard enums: the commands BB3+ sends and their queries", () => {
    const cType = header => findBB3StandardEnum(header)?.cType;

    assert.equal(cType("[SOURce#]:VOLTage:MODE"), "bb3_trigger_mode_t");
    assert.equal(cType("[SOURce#]:CURRent:MODE?"), "bb3_trigger_mode_t");
    assert.equal(cType("SOURce:DIGital:MODE?"), "bb3_trigger_mode_t");
    assert.equal(cType("TRIGger[:SEQuence]:EXIT:CONDition?"), "bb3_list_stop_t");
    assert.equal(cType("[SOURce#]:VOLTage:FUNCtion:SHAPe"), "bb3_waveform_shape_t");
    assert.equal(cType("SOURce:DIGital:FUNCtion:SHAPe?"), "bb3_waveform_shape_t");

    // SOURce:FUNCtion has the names only
    const sourceFunction = findBB3StandardEnum("SOURce:FUNCtion[:ON]?");
    assert.ok(sourceFunction);
    assert.equal(sourceFunction.cType, undefined);
    assert.ok(sourceFunction.members.every(member => member.value == undefined));

    assert.equal(findBB3StandardEnum("OUTPut:MODE?"), undefined);
    assert.equal(findBB3StandardEnum("[SOURce#]:VOLTage:PROTection:TYPE?"), undefined);
    assert.equal(findBB3StandardEnum("SENSe:FUNCtion[:ON]?"), undefined);
    assert.equal(findBB3StandardEnum("[SOURce#]:VOLTage:FUNCtion:FREQuency?"), undefined);
});

test("standard enums: a member by its short or its long form", () => {
    const triggerMode = BB3_STANDARD_ENUMS.find(standardEnum => standardEnum.cType == "bb3_trigger_mode_t");
    const value = name => findBB3StandardEnumMember(triggerMode, name)?.value;

    assert.equal(value("FIXed"), 0);
    assert.equal(value("FIX"), 0);
    assert.equal(value("LIST"), 1);
    assert.equal(value("STEP"), 2);
    assert.equal(value("FUNCgen"), 3);
    assert.equal(value("FUNCtion"), 3);
    assert.equal(value("func"), 3);

    assert.equal(value("FGEN"), undefined);
    assert.equal(value("FIXED"), undefined);
    assert.equal(value("Fixed"), undefined);
    assert.equal(value(""), undefined);

    const waveform = BB3_STANDARD_ENUMS.find(standardEnum => standardEnum.cType == "bb3_waveform_shape_t");
    assert.equal(findBB3StandardEnumMember(waveform, "SAWTooth").value, 8);
    assert.equal(findBB3StandardEnumMember(waveform, "HALFrectified").value, 3);
    assert.equal(findBB3StandardEnumMember(waveform, "SAW"), undefined);
});

test("generated C enums: the names and the values", () => {
    assert.equal(getBB3ModuleCWords("DigitalRange"), "digital_range");
    assert.equal(getBB3ModuleCWords("Channel_trigger_mode"), "channel_trigger_mode");
    assert.equal(getBB3ModuleCWords("Function generator"), "function_generator");
    assert.equal(getBB3ModuleCWords("Current [0 - 5 A]"), "current_0_5_a");
    assert.equal(getBB3ModuleCWords("OutputEnabled"), "output_enabled");
    assert.equal(getBB3ModuleCWords("CV"), "cv");

    const scpiEnum = { name: "TriggerMode" };
    assert.equal(getBB3ModuleScpiEnumTypeName(scpiEnum), "scpi_trigger_mode_t");
    assert.equal(getBB3ModuleScpiEnumMemberName(scpiEnum, { name: "FUNCgen" }), "SCPI_TRIGGER_MODE_FUNCGEN");
    assert.equal(getBB3ModuleScpiEnumMemberName({ name: "AcPair" }, { name: "P1" }), "SCPI_AC_PAIR_P1");

    assert.equal(getBB3ModuleScpiEnumMemberValue({ value: "3" }), 3);
    assert.equal(getBB3ModuleScpiEnumMemberValue({ value: " -1 " }), -1);
    assert.equal(getBB3ModuleScpiEnumMemberValue({ value: "0x10" }), undefined);
    assert.equal(getBB3ModuleScpiEnumMemberValue({ value: "" }), undefined);
    assert.equal(getBB3ModuleScpiEnumMemberValue({}), undefined);
});
