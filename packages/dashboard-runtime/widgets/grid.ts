import { registerWidget } from "../registry";

registerWidget({
    type: "GridDashboardWidget",
    staticProperties: ["gridFlow"],

    create(context) {
        const { properties, children } = context.widget;
        const itemWidget = children?.[0];
        if (!itemWidget) {
            return {};
        }

        const { rect } = itemWidget;

        const items = context.createItems(
            context.element,
            (i, width, height) => {
                let row;
                let col;
                if (properties.gridFlow == "column") {
                    const rows = Math.floor(height / rect.height);
                    row = i % rows;
                    col = Math.floor(i / rows);
                } else {
                    const cols = Math.floor(width / rect.width);
                    row = Math.floor(i / cols);
                    col = i % cols;
                }
                return { left: col * rect.width, top: row * rect.height };
            }
        );

        const data = context.watch("data");

        return {
            update() {
                const { value } = data;
                items.setItems(
                    itemWidget,
                    Array.isArray(value)
                        ? value.length
                        : value == undefined
                        ? 0
                        : 1
                );
            },

            layout(width, height) {
                items.layout(width, height);
            }
        };
    }
});
