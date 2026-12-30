import { registerWidget } from "../registry";
import {
    CONTROL_TARGET,
    LABEL_TARGET,
    makeMarkTarget,
    PARENT_STATES
} from "../style-targets";
import { CHECKBOX_CHANGE_EVENT } from "./events";
import {
    getText,
    isEnabled,
    setClassNames,
    setControlClassNames,
    setOpacity,
    setText
} from "./helpers";

registerWidget({
    type: "CheckboxDashboardWidget",
    ownStyle: true,
    styles: {
        style: { states: PARENT_STATES },
        controlStyle: CONTROL_TARGET,
        markStyle: makeMarkTarget(
            "&:where(:checked)",
            "0 0 20 20",
            color =>
                `<path fill='none' stroke='${color}' stroke-linecap='round' stroke-linejoin='round' stroke-width='3' d='m6 10 3 3 6-6'/>`
        ),
        labelStyle: LABEL_TARGET
    },

    create(context) {
        const div = document.createElement("div");
        context.append(div);

        const input = document.createElement("input");
        input.type = "checkbox";
        input.id = `c-${crypto.randomUUID()}`;
        div.appendChild(input);

        const labelElement = document.createElement("label");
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
                setClassNames(div, "form-check", context.getStyleClassName());
                setControlClassNames(input, context);
                setClassNames(
                    labelElement,
                    "form-check-label",
                    context.getStyleClassName("labelStyle")
                );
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
