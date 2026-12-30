import { registerWidget } from "../registry";
import { BOX_PART_PROPERTIES, PARENT_MOUSE_STATES } from "../style-targets";
import { setClassNames } from "./helpers";

registerWidget({
    type: "BitmapDashboardWidget",
    styles: {
        imageStyle: {
            states: PARENT_MOUSE_STATES,
            properties: [...BOX_PART_PROPERTIES, "objectFit"]
        }
    },

    create(context) {
        const { widget } = context;

        const data = context.watch("data");

        const img = document.createElement("img");

        let blob: Uint8Array | undefined;
        let blobURL: string | undefined;

        const revokeBlobURL = () => {
            if (blobURL) {
                URL.revokeObjectURL(blobURL);
                blobURL = undefined;
            }
        };

        const getURL = () => {
            // set by the build
            if (widget.properties.bitmap) {
                return context.getBitmap(widget.properties.bitmap);
            }

            const { value } = data;

            if (value instanceof Uint8Array) {
                if (value != blob) {
                    revokeBlobURL();
                    blob = value;
                    // the browser detects the type of the image
                    blobURL = URL.createObjectURL(new Blob([value.slice()]));
                }
                return blobURL;
            }

            if (typeof value == "string" && value.startsWith("data:image/")) {
                return value;
            }

            return typeof value == "string" || typeof value == "number"
                ? context.getBitmap(value)
                : undefined;
        };

        return {
            update() {
                const url = getURL();
                setClassNames(img, context.getStyleClassName("imageStyle"));
                if (url) {
                    if (img.getAttribute("src") != url) {
                        img.src = url;
                    }
                    if (!img.parentElement) {
                        context.append(img);
                    }
                } else {
                    img.remove();
                }
            },

            destroy: revokeBlobURL
        };
    }
});
