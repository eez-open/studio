import { registerWidget } from "../registry";

registerWidget({
    type: "MarkdownWidget",

    create(context) {
        const div = document.createElement("div");
        // made and sanitized by the build
        div.innerHTML = context.widget.properties.html;
        context.append(div);
        return {};
    }
});
