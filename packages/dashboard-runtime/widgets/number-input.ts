import { registerWidget } from "../registry";
import { SLIDER_CHANGE_EVENT } from "./events";
import { createFocusState, enableFocus } from "./focus";

registerWidget({
    type: "NumberInputDashboardWidget",
    ownStyle: true,
    staticProperties: ["disableDefaultTabHandling"],

    create(context) {
        const input = document.createElement("input");
        input.type = "number";
        context.append(input);

        const value = context.watch("value");
        const min = context.watch("min");
        const max = context.watch("max");
        const step = context.watch("step");

        // The entered text is shown until the value in the flow is changed.
        let enteredText: string | undefined;
        let lastValue: any;

        const isValid = (number: number) =>
            !isNaN(number) &&
            number >= (min.value ?? 0) &&
            number <= (max.value ?? 100);

        input.addEventListener("input", () => {
            enteredText = input.value;
            context.requestUpdate();

            const number = parseFloat(enteredText);
            if (!isValid(number)) {
                return;
            }

            if (value.isSet) {
                context.assign("value", number);
            }
            context.emit("ON_CHANGE", SLIDER_CHANGE_EVENT, { value: number });
        });

        enableFocus(input, context);

        return {
            update() {
                const flowValue = value.value ?? 0;
                if (flowValue != lastValue) {
                    lastValue = flowValue;
                    enteredText = undefined;
                }

                const shownValue = enteredText ?? flowValue;
                const isInvalid = !isValid(parseFloat(shownValue));

                input.className = context.getStyleClassName();
                input.classList.toggle(
                    "eez-studio-disable-default-tab-handling",
                    !!context.widget.properties.disableDefaultTabHandling
                );
                input.classList.toggle("eez-number-input-invalid", isInvalid);

                input.min = min.value ?? 0;
                input.max = max.value ?? 100;
                input.step = step.value ?? 1;

                // Compared as numbers, so "5.0" is not replaced with "5" while
                // it is being entered.
                if (
                    input.value != shownValue ||
                    (input.value == "" && shownValue === 0)
                ) {
                    input.value = shownValue;
                }

                input.ariaInvalid = isInvalid.toString();
                if (isInvalid) {
                    input.title = `Value must be between ${input.min} and ${input.max}`;
                } else {
                    input.removeAttribute("title");
                }
            },

            mounted() {
                context.takeFocus(input);
            }
        };
    },

    execute: createFocusState
});
