import { registerWidget } from "../registry";
import {
    INPUT_STATES,
    StyleTarget,
    WIDGET_WITH_ICON_PROPERTIES
} from "../style-targets";
import { handleClick } from "./events";
import { getText, isEnabled, setOpacity, setText } from "./helpers";

const BUTTON_TARGET: StyleTarget = {
    states: INPUT_STATES,
    properties: WIDGET_WITH_ICON_PROPERTIES
};

registerWidget({
    type: "ButtonDashboardWidget",
    ownStyle: true,
    styles: {
        style: BUTTON_TARGET,
        disabledStyle: { ...BUTTON_TARGET, replaces: "style" }
    },

    create(context) {
        const button = document.createElement("button");
        context.append(button);

        handleClick(button, context);

        const text = context.watch("data");
        const enabled = context.watch("enabled");

        return {
            update() {
                button.disabled = !isEnabled(enabled);
                button.className = context.getStyleClassName(
                    button.disabled ? "disabledStyle" : "style"
                );
                setText(button, getText(text.value));
            },

            layout() {
                setOpacity(button, context.opacity);
            }
        };
    }
});
