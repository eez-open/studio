import type { IWasmFlowRuntime } from "../types";
import { createWasmValue } from "./values";

const FLOW_EVENT_KEYDOWN = 2;

// Sends the key to the Keydown event of the page. The keys used by the input
// fields are not sent.
export function sendKeyDownEvent(
    wasm: IWasmFlowRuntime,
    flowStateIndex: number,
    event: KeyboardEvent
) {
    const { key: eventKey, target } = event;

    if (eventKey == "Shift" || eventKey == "Control" || eventKey == "Alt") {
        return;
    }

    const key =
        (event.ctrlKey ? "Control" : "") +
        (event.altKey ? "Alt" : "") +
        (event.shiftKey ? "Shift" : "") +
        eventKey;

    const alwaysSent = (key.startsWith("F") && key.length > 1) || key == "Escape";
    if (!alwaysSent) {
        if (
            target instanceof HTMLSelectElement ||
            target instanceof HTMLTextAreaElement
        ) {
            return;
        }

        if (
            target instanceof HTMLInputElement &&
            ((key != "Tab" && key != "ShiftTab") ||
                !target.classList.contains(
                    "eez-studio-disable-default-tab-handling"
                ))
        ) {
            return;
        }
    }

    const valuePtr = createWasmValue(wasm, key);
    wasm._onEvent(flowStateIndex, FLOW_EVENT_KEYDOWN, valuePtr);
    wasm._valueFree(valuePtr);
}
