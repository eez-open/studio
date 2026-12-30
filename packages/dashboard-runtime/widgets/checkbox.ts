import { registerWidget } from "../registry";
import { CHECKBOX_CHANGE_EVENT } from "./events";
import { getText, isEnabled, setOpacity, setText } from "./helpers";

registerWidget({
    type: "CheckboxDashboardWidget",
    ownStyle: true,

    create(context) {
        const div = document.createElement("div");
        context.append(div);

        const input = document.createElement("input");
        input.type = "checkbox";
        input.id = `c-${crypto.randomUUID()}`;
        div.appendChild(input);

        const labelElement = document.createElement("label");
        labelElement.className = "form-check-label";
        labelElement.htmlFor = input.id;
        div.appendChild(labelElement);

        const data = context.watch("data");
        const label = context.watch("label");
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
                div.className = `form-check ${context.getStyleClassName()}`;
                input.checked = !!data.value;
                input.disabled = !isEnabled(enabled);
                setText(labelElement, getText(label.value));
            },

            layout() {
                setOpacity(div, context.opacity);
            }
        };
    }
});
