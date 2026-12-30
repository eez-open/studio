import { registerWidget } from "../registry";
import { handleClick } from "./events";
import { getText, isEnabled, setOpacity, setText } from "./helpers";

registerWidget({
    type: "ButtonDashboardWidget",
    ownStyle: true,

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
