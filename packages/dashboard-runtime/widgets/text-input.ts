import { registerWidget } from "../registry";
import {
    FIELD_TARGET,
    INPUT_PARENT_STATES,
    PLACEHOLDER_TARGET
} from "../style-targets";
import { TEXT_INPUT_CHANGE_EVENT } from "./events";
import { createFocusState, enableFocus } from "./focus";
import { setClassNames } from "./helpers";

registerWidget({
    type: "TextInputWidget",
    staticProperties: ["password"],
    styles: {
        style: { states: INPUT_PARENT_STATES },
        fieldStyle: FIELD_TARGET,
        placeholderStyle: PLACEHOLDER_TARGET
    },

    create(context) {
        const input = document.createElement("input");
        input.type = context.widget.properties.password ? "password" : "text";
        context.append(input);

        const data = context.watch("data");
        const readOnly = context.watch("readOnly");
        const placeholder = context.watch("placehoder");

        // The entered text is shown until the value in the flow is changed.
        let enteredText: string | undefined;
        let lastValue: any;

        const emitChange = () =>
            context.emit("ON_CHANGE", TEXT_INPUT_CHANGE_EVENT, {
                value: data.evaluate() ?? ""
            });

        const onInput = () => {
            enteredText = input.value;
            if (data.isSet) {
                context.assign("data", enteredText);
            }
            context.emit("ON_INPUT", TEXT_INPUT_CHANGE_EVENT, {
                value: enteredText
            });
        };

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Enter") {
                emitChange();
            }
        };

        input.addEventListener("input", onInput);
        input.addEventListener("blur", emitChange);
        input.addEventListener("keydown", onKeyDown);

        enableFocus(input, context);

        return {
            update() {
                setClassNames(
                    input,
                    context.getStyleClassName("fieldStyle"),
                    context.getStyleClassName("placeholderStyle")
                );

                const value = data.value ?? "";
                if (value != lastValue) {
                    lastValue = value;
                    enteredText = undefined;
                }

                const text = enteredText ?? value.toString();
                // the assignment moves the cursor to the end
                if (input.value !== text) {
                    input.value = text;
                }

                input.readOnly = !!readOnly.value;
                input.placeholder = placeholder.value ?? "";
            },

            mounted() {
                context.takeFocus(input);
            },

            destroy() {
                // it is not a change when a focused element is removed
                input.removeEventListener("blur", emitChange);
            }
        };
    },

    execute: createFocusState
});
