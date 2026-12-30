import { registerWidget } from "../registry";
import { MOUSE_STATES, WIDGET_WITH_ICON_PROPERTIES } from "../style-targets";
import { handleClick } from "./events";
import { getText, setOpacity, setText } from "./helpers";

registerWidget({
    type: "TextDashboardWidget",
    ownStyle: true,
    styles: {
        style: {
            states: MOUSE_STATES,
            properties: WIDGET_WITH_ICON_PROPERTIES
        }
    },

    create(context) {
        context.element.style.textAlign =
            context.getStyle()?.alignHorizontal ?? "";

        const span = document.createElement("span");
        context.append(span);

        handleClick(span, context);

        const text = context.watch("data");

        return {
            update() {
                span.className = context.getStyleClassName();
                setText(span, getText(text.value));
            },

            layout() {
                setOpacity(span, context.opacity);
            }
        };
    }
});
