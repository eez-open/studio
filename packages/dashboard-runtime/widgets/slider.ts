import { registerWidget } from "../registry";
import { SLIDER_CHANGE_EVENT } from "./events";
import { isEnabled } from "./helpers";

const CHANGE_PERIOD = 20; // ms

registerWidget({
    type: "SliderDashboardWidget",
    ownStyle: true,

    create(context) {
        const input = document.createElement("input");
        input.type = "range";
        context.append(input);

        const value = context.watch("value");
        const min = context.watch("min");
        const max = context.watch("max");
        const step = context.watch("step");
        const viewMin = context.watch("viewMin");
        const viewMax = context.watch("viewMax");
        const enabled = context.watch("enabled");

        const getRange = () => ({
            min: min.value ?? 0,
            max: max.value ?? 100
        });

        // moved by the user and not sent to the flow yet
        let currentValue: number | undefined;
        let changeTimeout: any;

        const sendChange = () => {
            changeTimeout = undefined;
            const newValue = currentValue!;
            if (value.isSet) {
                context.assign("value", newValue);
                currentValue = undefined;
            }
            context.emit("ON_CHANGE", SLIDER_CHANGE_EVENT, { value: newValue });
            context.requestUpdate();
        };

        input.addEventListener("input", () => {
            const range = getRange();
            currentValue = Math.min(
                Math.max(parseFloat(input.value), range.min),
                range.max
            );
            context.requestUpdate();
            changeTimeout ??= setTimeout(sendChange, CHANGE_PERIOD);
        });

        return {
            update() {
                const range = getRange();

                input.className = context.getStyleClassName();

                input.min = Math.min(
                    viewMin.value ?? range.min,
                    range.min
                ).toString();
                input.max = Math.max(
                    viewMax.value ?? range.max,
                    range.max
                ).toString();
                input.step = step.value ?? 1;

                const shownValue = (
                    currentValue ??
                    value.value ??
                    25
                ).toString();
                if (input.value != shownValue) {
                    input.value = shownValue;
                }

                input.disabled = !isEnabled(enabled);
            },

            destroy() {
                clearTimeout(changeTimeout);
            }
        };
    }
});
