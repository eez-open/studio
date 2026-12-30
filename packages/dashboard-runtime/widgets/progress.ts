import { registerWidget } from "../registry";

registerWidget({
    type: "ProgressDashboardWidget",
    staticProperties: ["orientation"],

    create(context) {
        const { orientation, color, activeColor } = context.widget.properties;

        const progress = document.createElement("div");
        progress.className = "progress";
        Object.assign(progress.style, {
            display: "block",
            position: "relative",
            backgroundColor: color ?? ""
        });
        context.append(progress);

        const bar = document.createElement("div");
        bar.className = "progress-bar";
        bar.role = "progressbar";
        Object.assign(bar.style, {
            display: "block",
            position: "absolute",
            transition: "none",
            left: "0px",
            top: "0px",
            backgroundColor: activeColor ?? ""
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

        const update = () => {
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
            update,

            layout(newWidth, newHeight) {
                width = newWidth;
                height = newHeight;
                update();
            }
        };
    }
});
