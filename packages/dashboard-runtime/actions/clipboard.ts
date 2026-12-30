import { clipboard, nativeImage } from "electron";

import { registerAction } from "../registry";

registerAction({
    type: "ClipboardWriteActionComponent",
    execute(context) {
        let data = context.evalProperty<any>("data");

        if (
            data == undefined ||
            !(
                typeof data == "string" ||
                data instanceof Buffer ||
                data instanceof Uint8Array
            )
        ) {
            context.throwError(`Invalid data property`);
            return;
        }

        if (typeof data == "string") {
            clipboard.writeText(data);
        } else {
            let image = nativeImage.createFromBuffer(
                data instanceof Uint8Array ? Buffer.from(data) : data
            );
            clipboard.writeImage(image);
        }

        context.propagateValueThroughSeqout();
    }
});
