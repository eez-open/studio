import { IViewGroup, registerWidget } from "../registry";
import { createClickArea } from "./events";

registerWidget({
    type: "SelectDashboardWidget",

    create(context) {
        const area = createClickArea(context);

        const data = context.watch("data");

        // only the selected widget exists
        let selectedIndex = -1;
        let selected: IViewGroup | undefined;

        return {
            update() {
                const { value } = data;
                const index =
                    typeof value == "number"
                        ? value
                        : typeof value == "boolean"
                        ? Number(value)
                        : -1;
                if (index == selectedIndex) {
                    return;
                }
                selectedIndex = index;

                selected?.destroy();
                selected = undefined;

                const widget = context.widget.children?.[index];
                if (widget) {
                    selected = context.createChildren(
                        area.element,
                        [widget],
                        "static"
                    );
                }
            },

            layout(width, height) {
                area.layout(width, height);
                selected?.layout(width, height);
            }
        };
    }
});
