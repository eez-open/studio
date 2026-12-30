import { registerWidget } from "../registry";
import { CHECKBOX_CHANGE_EVENT } from "./events";
import { isEnabled, setOpacity } from "./helpers";

registerWidget({
    type: "SwitchDashboardWidget",
    ownStyle: true,

    create(context) {
        const div = document.createElement("div");
        context.append(div);

        const input = document.createElement("input");
        input.type = "checkbox";
        input.className = "form-check-input";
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
                div.className = `form-check form-switch ${context.getStyleClassName()}`;
                input.checked = !!data.value;
                input.disabled = !isEnabled(enabled);
            },

            layout() {
                setOpacity(div, context.opacity);
            }
        };
    }
});
