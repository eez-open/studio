import { registerWidget } from "../registry";
import { CONTROL_TARGET, makeMarkTarget, PARENT_STATES } from "../style-targets";
import { CHECKBOX_CHANGE_EVENT } from "./events";
import { isEnabled, setClassNames, setOpacity } from "./helpers";

registerWidget({
    type: "SwitchDashboardWidget",
    ownStyle: true,
    styles: {
        style: { states: PARENT_STATES },
        controlStyle: CONTROL_TARGET,
        markStyle: makeMarkTarget(
            "&",
            "-4 -4 8 8",
            color => `<circle r='3' fill='${color}'/>`
        )
    },

    create(context) {
        const div = document.createElement("div");
        context.append(div);

        const input = document.createElement("input");
        input.type = "checkbox";
        input.role = "switch";
        div.appendChild(input);

        const data = context.watch("data");
        const enabled = context.watch("enabled");

        input.addEventListener("change", () => {
            const value = input.checked;
            if (data.isSet) {
                context.assign("data", value);
            }
            context.emit("ON_CHANGE", CHECKBOX_CHANGE_EVENT, { value });
            context.requestUpdate();
        });

        return {
            update() {
                setClassNames(
                    div,
                    "form-check form-switch",
                    context.getStyleClassName()
                );
                setClassNames(
                    input,
                    "form-check-input",
                    context.getStyleClassName("controlStyle"),
                    context.getStyleClassName("markStyle")
                );
                input.checked = !!data.value;
                input.disabled = !isEnabled(enabled);
            },

            layout() {
                setOpacity(div, context.opacity);
            }
        };
    }
});
