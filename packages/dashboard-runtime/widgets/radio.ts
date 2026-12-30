import { registerWidget } from "../registry";
import { RADIO_CHANGE_EVENT } from "./events";
import { getText, isEnabled, setOpacity, setText } from "./helpers";

registerWidget({
    type: "RadioDashboardWidget",
    ownStyle: true,

    create(context) {
        const div = document.createElement("div");
        context.append(div);

        const input = document.createElement("input");
        input.type = "radio";
        input.id = `r-${crypto.randomUUID()}`;
        div.appendChild(input);

        const labelElement = document.createElement("label");
        labelElement.className = "form-check-label";
        labelElement.htmlFor = input.id;
        div.appendChild(labelElement);

        const label = context.watch("label");
        // the same variable is used by all the radio buttons of the group
        const variable = context.watch("variable");
        const value = context.watch("value");
        const enabled = context.watch("enabled");

        const isChecked = () =>
            variable.isSet &&
            (variable.value ?? true) == (value.value ?? false);

        input.addEventListener("change", () => {
            if (variable.isSet) {
                context.assign("variable", value.value ?? false);
            }
            context.emit("ON_CHANGE", RADIO_CHANGE_EVENT, {
                checked: input.checked
            });
            context.requestUpdate();
        });

        return {
            update() {
                div.className = `form-check ${context.getStyleClassName()}`;
                input.checked = isChecked();
                input.disabled = !isEnabled(enabled);
                setText(labelElement, getText(label.value));
            },

            layout() {
                setOpacity(div, context.opacity);
            }
        };
    }
});
