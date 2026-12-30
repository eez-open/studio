import { registerWidget } from "../registry";

registerWidget({
    type: "SpinnerWidget",

    create(context) {
        const spinner = document.createElement("div");
        spinner.className = "EezStudio_Loader";
        context.append(spinner);

        return {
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
