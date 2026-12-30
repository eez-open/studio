import { registerWidget } from "../registry";
import { BOX_PART_PROPERTIES, PARENT_MOUSE_STATES } from "../style-targets";
import { setClassNames } from "./helpers";

registerWidget({
    type: "ProgressDashboardWidget",
    staticProperties: ["orientation"],
    styles: {
        trackStyle: {
            states: PARENT_MOUSE_STATES,
            properties: BOX_PART_PROPERTIES
        },
        barStyle: {
            states: PARENT_MOUSE_STATES,
            properties: BOX_PART_PROPERTIES
        }
    },

    create(context) {
        const { orientation } = context.widget.properties;

        const progress = document.createElement("div");
        Object.assign(progress.style, {
            display: "block",
            position: "relative"
        });
        context.append(progress);

        const bar = document.createElement("div");
        bar.role = "progressbar";
        Object.assign(bar.style, {
            display: "block",
            position: "absolute",
            transition: "none",
            left: "0px",
            top: "0px"
        });
        progress.appendChild(bar);

        const data = context.watch("data");
        const min = context.watch("min");
        const max = context.watch("max");

        const getPercent = () => {
            const percent =
                ((data.value - min.value) * 100) / (max.value - min.value);
            return Number.isFinite(percent) ? percent : 0;
        };

        let width = 0;
        let height = 0;

        const updateBar = () => {
            const percent = getPercent();
            if (orientation == "horizontal") {
                bar.style.left = context.isRTL ? `${100 - percent}%` : "0px";
                bar.style.width = `${percent}%`;
                bar.style.height = `${height}px`;
            } else {
                bar.style.top = `${100 - percent}%`;
                bar.style.width = `${width}px`;
                bar.style.height = `${percent}%`;
            }
        };

        return {
            update() {
                setClassNames(
                    progress,
                    "progress",
                    context.getStyleClassName("trackStyle")
                );
                setClassNames(
                    bar,
                    "progress-bar",
                    context.getStyleClassName("barStyle")
                );
                updateBar();
            },

            layout(newWidth, newHeight) {
                width = newWidth;
                height = newHeight;
                updateBar();
            }
        };
    }
});
