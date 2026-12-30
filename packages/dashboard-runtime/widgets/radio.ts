import { registerWidget } from "../registry";
import {
    CONTROL_TARGET,
    LABEL_TARGET,
    makeMarkTarget,
    PARENT_STATES
} from "../style-targets";
import { RADIO_CHANGE_EVENT } from "./events";
import {
    getText,
    isEnabled,
    setClassNames,
    setControlClassNames,
    setOpacity,
    setText
} from "./helpers";

registerWidget({
    type: "RadioDashboardWidget",
    ownStyle: true,
    styles: {
        style: { states: PARENT_STATES },
        controlStyle: CONTROL_TARGET,
        markStyle: makeMarkTarget(
            "&:where(:checked)",
            "-4 -4 8 8",
            color => `<circle r='2' fill='${color}'/>`
        ),
        labelStyle: LABEL_TARGET
    },

    create(context) {
        const div = document.createElement("div");
        context.append(div);

        const input = document.createElement("input");
        input.type = "radio";
        input.id = `r-${crypto.randomUUID()}`;
        div.appendChild(input);

        const labelElement = document.createElement("label");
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
                setClassNames(div, "form-check", context.getStyleClassName());
                setControlClassNames(input, context);
                setClassNames(
                    labelElement,
                    "form-check-label",
                    context.getStyleClassName("labelStyle")
                );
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
