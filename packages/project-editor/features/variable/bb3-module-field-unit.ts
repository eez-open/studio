import { isIntegerType } from "project-editor/features/variable/value-type";

// The properties of a variable that say what kind of BB3 module field it is.
interface BB3ModuleFieldProperties {
    type: string;
    bb3ModuleField: boolean | undefined;
    bb3ModuleFieldSampled: boolean | undefined;
    bb3ModuleFieldMaxSampleRate: number | undefined;
    bb3ModuleFieldTrackingRole: string | undefined;
    bb3ModuleFieldTrace: boolean | undefined;
    bb3ModuleFieldProduct: string | undefined;
}

// The "Module field" switch is on.
export function isBB3ModuleField(variable: { bb3ModuleField: boolean | undefined }) {
    return variable.bb3ModuleField === true;
}

// The most points of a trace (BB3_TRACE_MAX_POINTS in bb3-protocol.h).
export const BB3_MODULE_FIELD_TRACE_MAX_POINTS = 2048;

// A field that can be a trace: an uint32 field. BB3+ sets its value to the
// number of the capture it shows.
export function isBB3ModuleFieldTraceAllowed(field: { type: string }) {
    return field.type == "uint32";
}

// A trace field (BB3_FIELD_FLAG_TRACE): the Trace switch is on in a field that
// can be a trace. The module sends a trace of it with each capture, not its
// value, and the Chart widget draws it.
export function isBB3ModuleFieldTrace(field: {
    type: string;
    bb3ModuleFieldTrace: boolean | undefined;
}) {
    return field.bb3ModuleFieldTrace === true && isBB3ModuleFieldTraceAllowed(field);
}

// The type of a field that can be sampled: float, or an integer for the bit
// field of the digital input pins.
export function isBB3ModuleFieldSampledType(type: string) {
    return type == "float" || isIntegerType(type);
}

// A sampled integer field is a bit field (e.g. the digital input pins, bit 0 is
// the first pin) with this many bits at most: the stream sends 8 bits.
export const BB3_MODULE_FIELD_MAX_BITS = 8;

// The longest label of a sampled field, with the bit number of a bit field.
export const BB3_MODULE_FIELD_LABEL_MAX_LENGTH = 10;

// The labels a sampled field is known by in BB3+ (data logging items, legends,
// the Studio Scope): the label, or <label>1 to <label><bits> for a bit field.
export function getBB3ModuleFieldItemLabels(variable: {
    type: string;
    bb3ModuleFieldLabel: string | undefined;
    bb3ModuleFieldBits: number | undefined;
}) {
    const label = variable.bb3ModuleFieldLabel ?? "";
    if (!label) {
        return [];
    }
    if (!isIntegerType(variable.type)) {
        return [label];
    }
    const labels: string[] = [];
    for (let bit = 1; bit <= (variable.bb3ModuleFieldBits ?? BB3_MODULE_FIELD_MAX_BITS); bit++) {
        labels.push(label + bit);
    }
    return labels;
}

// The module streams the samples of the field: the Sampled switch is on, the
// field is not a trace, it has a type that can be sampled and the max sample
// rate is set (the check reports Sampled without it).
export function isBB3ModuleFieldSampled(variable: BB3ModuleFieldProperties) {
    return (
        isBB3ModuleField(variable) &&
        variable.bb3ModuleFieldSampled === true &&
        !isBB3ModuleFieldTrace(variable) &&
        isBB3ModuleFieldSampledType(variable.type) &&
        variable.bb3ModuleFieldMaxSampleRate != undefined &&
        variable.bb3ModuleFieldMaxSampleRate > 0
    );
}

// A field that can be a product: a float field that is not sampled.
export function isBB3ModuleFieldProductAllowed(field: {
    type: string;
    bb3ModuleFieldSampled: boolean | undefined;
}) {
    return field.type == "float" && !field.bb3ModuleFieldSampled;
}

// A product field: the product of two sampled fields of the module, e.g. the
// power. The module sends its value as of any other field, and BB3+ computes it
// from every reading of the two fields for the history.
export function isBB3ModuleFieldProduct(field: {
    type: string;
    bb3ModuleFieldSampled: boolean | undefined;
    bb3ModuleFieldProduct: string | undefined;
}) {
    return !!field.bb3ModuleFieldProduct && isBB3ModuleFieldProductAllowed(field);
}

// the names of the two fields ("u.mon, i.mon"), undefined if there are not two
export function getBB3ModuleFieldProductFields(product: string | undefined) {
    const names = (product ?? "").split(",").map(name => name.trim());
    return names.length == 2 && names[0] && names[1] ? names : undefined;
}

// Unit of a float BB3 module field: BB3+ gives the value with this unit to the flows
// (e.g. displayed as "1.5 V" or "250 mA"). Value is the eez-framework Unit
// enum value.
export const BB3_MODULE_FIELD_UNITS = [
    { id: "volt", label: "Volt (V)", value: 1 },
    { id: "amper", label: "Amper (A)", value: 3 },
    { id: "watt", label: "Watt (W)", value: 6 },
    { id: "second", label: "Second (s)", value: 8 },
    { id: "celsius", label: "Celsius (°C)", value: 10 },
    { id: "ohm", label: "Ohm (Ω)", value: 12 },
    { id: "percent", label: "Percent (%)", value: 15 },
    { id: "hertz", label: "Hertz (Hz)", value: 16 },
    { id: "degree", label: "Degree (°)", value: 29 }
];

// UNIT_UNKNOWN
const BB3_MODULE_FIELD_UNIT_NONE = 255;

export function getBB3ModuleFieldUnitValue(bb3ModuleFieldUnit: string | undefined) {
    const unit = BB3_MODULE_FIELD_UNITS.find(unit => unit.id == bb3ModuleFieldUnit);
    return unit ? unit.value : BB3_MODULE_FIELD_UNIT_NONE;
}

// Tracking role of a power channel BB3 module field, BB3_TRACKING_ROLE_... in
// bb3-protocol.h: BB3+ tracking (OUTPut:TRACk) merges the fields of the
// channels in the group by the role and sets a field set on one channel to
// the field with the same role of the others.
export const BB3_MODULE_FIELD_TRACKING_ROLES = [
    { id: "none", label: "None", value: 0 },
    { id: "refused", label: "Refused while tracked", value: 1 },
    { id: "u_set", label: "Voltage set value", value: 2 },
    { id: "i_set", label: "Current set value", value: 3 },
    { id: "u_limit", label: "Voltage limit", value: 4 },
    { id: "i_limit", label: "Current limit", value: 5 },
    { id: "p_limit", label: "Power limit", value: 6 },
    { id: "ovp_state", label: "OVP state", value: 7 },
    { id: "ovp_type", label: "OVP type (0 software, 1 hardware)", value: 8 },
    { id: "ovp_level", label: "OVP level", value: 9 },
    { id: "ovp_delay", label: "OVP delay", value: 10 },
    { id: "ocp_state", label: "OCP state", value: 11 },
    { id: "ocp_delay", label: "OCP delay", value: 12 },
    { id: "opp_state", label: "OPP state", value: 13 },
    { id: "opp_level", label: "OPP level", value: 14 },
    { id: "opp_delay", label: "OPP delay", value: 15 },
    { id: "u_ramp_duration", label: "Voltage ramp duration", value: 16 },
    { id: "i_ramp_duration", label: "Current ramp duration", value: 17 },
    { id: "output_delay", label: "Output delay", value: 18 },
    { id: "u_trigger_mode", label: "Voltage trigger mode", value: 19 },
    { id: "i_trigger_mode", label: "Current trigger mode", value: 20 },
    { id: "u_trigger_level", label: "Voltage trigger level", value: 21 },
    { id: "i_trigger_level", label: "Current trigger level", value: 22 },
    { id: "output_enable", label: "Output enable", value: 23 },
    { id: "remote_sense", label: "Remote sense", value: 24 },
    { id: "remote_programming", label: "Remote programming", value: 25 },
    { id: "otp_state", label: "OTP state", value: 26 },
    { id: "otp_level", label: "OTP level", value: 27 },
    { id: "otp_delay", label: "OTP delay", value: 28 },
    { id: "trigger_output_state", label: "Output state at the trigger", value: 29 },
    { id: "trigger_on_list_stop", label: "Exit condition of the lists", value: 30 },
    { id: "u_func_waveform", label: "Voltage function waveform", value: 31 },
    { id: "u_func_frequency", label: "Voltage function frequency", value: 32 },
    { id: "u_func_phase_shift", label: "Voltage function phase shift", value: 33 },
    { id: "u_func_amplitude", label: "Voltage function amplitude", value: 34 },
    { id: "u_func_offset", label: "Voltage function offset", value: 35 },
    { id: "u_func_duty", label: "Voltage function duty cycle", value: 36 },
    { id: "i_func_waveform", label: "Current function waveform", value: 37 },
    { id: "i_func_frequency", label: "Current function frequency", value: 38 },
    { id: "i_func_phase_shift", label: "Current function phase shift", value: 39 },
    { id: "i_func_amplitude", label: "Current function amplitude", value: 40 },
    { id: "i_func_offset", label: "Current function offset", value: 41 },
    { id: "i_func_duty", label: "Current function duty cycle", value: 42 }
];

export function getBB3ModuleFieldTrackingRoleValue(role: string | undefined) {
    const item = BB3_MODULE_FIELD_TRACKING_ROLES.find(item => item.id == role);
    return item ? item.value : 0;
}

// a sampled field, a product field or a field with a tracking role belongs to a
// module channel
export function hasBB3ModuleFieldChannel(variable: BB3ModuleFieldProperties) {
    const hasTrackingRole =
        isBB3ModuleField(variable) &&
        !!variable.bb3ModuleFieldTrackingRole &&
        variable.bb3ModuleFieldTrackingRole != "none";
    return (
        isBB3ModuleFieldSampled(variable) ||
        (isBB3ModuleField(variable) && isBB3ModuleFieldProduct(variable)) ||
        hasTrackingRole
    );
}
