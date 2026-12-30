import { registerWidget } from "../registry";
import { handleClick } from "./events";
import { getText, setOpacity, setText } from "./helpers";

registerWidget({
    type: "TextDashboardWidget",
    ownStyle: true,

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
