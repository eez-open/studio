import { registerWidget } from "../registry";
import { INPUT_STATES } from "../style-targets";
import { SLIDER_CHANGE_EVENT } from "./events";
import { createFocusState, enableFocus } from "./focus";
import { setClassNames } from "./helpers";

registerWidget({
    type: "NumberInputDashboardWidget",
    ownStyle: true,
    styles: {
        style: { states: INPUT_STATES, isText: true },
        arrowsStyle: {
            selector: "&::-webkit-inner-spin-button",
            states: INPUT_STATES,
            properties: ["opacity", "width", "height", "margin", "cursor"],
            // Shown by the browser only while the mouse is over the field, if
            // there is no opacity. Without the width there are no arrows.
            getCSS: ({ opacity, width, height, margin, cursor }) => ({
                appearance: width && parseFloat(width) == 0 ? "none" : undefined,
                opacity,
                width,
                height,
                margin,
                cursor
            })
        }
    },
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

                setClassNames(
                    input,
                    context.getStyleClassName(),
                    context.getStyleClassName("arrowsStyle"),
                    context.widget.properties.disableDefaultTabHandling
                        ? "eez-studio-disable-default-tab-handling"
                        : "",
                    isInvalid ? "eez-number-input-invalid" : ""
                );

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
