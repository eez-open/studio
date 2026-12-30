import { registerWidget } from "../registry";
import { PARENT_MOUSE_STATES } from "../style-targets";
import { setClassNames } from "./helpers";

registerWidget({
    type: "SpinnerWidget",
    // the moving part is the top border
    styles: {
        ringStyle: {
            states: PARENT_MOUSE_STATES,
            properties: ["color", "borderSize"],
            getCSS: ({ color, borderSize }) => ({
                "border-right-color": color,
                "border-bottom-color": color,
                "border-left-color": color,
                "border-width": borderSize
            })
        },
        movingPartStyle: {
            states: PARENT_MOUSE_STATES,
            properties: ["color", "animationPeriod"],
            getCSS: ({ color, animationPeriod }) => ({
                "border-top-color": color,
                "animation-duration": animationPeriod
            })
        }
    },

    create(context) {
        const spinner = document.createElement("div");
        context.append(spinner);

        return {
            update() {
                setClassNames(
                    spinner,
                    "EezStudio_Loader",
                    context.getStyleClassName("ringStyle"),
                    context.getStyleClassName("movingPartStyle")
                );
            },

            layout(width, height) {
                const size = `${Math.min(width, height)}px`;
                spinner.style.minWidth = size;
                spinner.style.minHeight = size;
                spinner.style.width = size;
                spinner.style.height = size;
            }
        };
    }
});
