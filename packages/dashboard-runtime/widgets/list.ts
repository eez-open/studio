import { registerWidget } from "../registry";

registerWidget({
    type: "ListDashboardWidget",
    staticProperties: ["listType", "gap"],

    create(context) {
        const { properties, children } = context.widget;
        const itemWidget = children?.[0];
        if (!itemWidget) {
            return {};
        }

        const isHorizontal = properties.listType == "horizontal";
        const gap = properties.gap || 0;

        const items = context.createItems(context.element, i =>
            isHorizontal
                ? { left: i * (itemWidget.rect.width + gap), top: 0 }
                : { left: 0, top: i * (itemWidget.rect.height + gap) }
        );

        const data = context.watch("data");

        return {
            update() {
                items.setItems(
                    itemWidget,
                    Array.isArray(data.value) ? data.value.length : 1
                );
            },

            layout(width, height) {
                items.layout(width, height);
            }
        };
    }
});
