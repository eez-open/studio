import { registerWidget } from "../registry";

registerWidget({
    type: "UserWidgetDashboardWidget",

    create(context) {
        const page = context.createUserWidgetPage(context.element);

        return {
            layout(width, height) {
                page.layout(width, height);
            }
        };
    }
});
