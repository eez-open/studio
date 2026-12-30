import { ChildrenLayout, registerWidget } from "../registry";
import { createClickArea } from "./events";

registerWidget({
    type: "ContainerDashboardWidget",
    staticProperties: ["layout"],

    create(context) {
        const { widget } = context;

        const area = createClickArea(context);

        const children = context.createChildren(
            area.element,
            widget.children ?? [],
            widget.properties.layout as ChildrenLayout
        );

        return {
            layout(width, height) {
                area.layout(width, height);
                children.layout(width, height);
            }
        };
    }
});
