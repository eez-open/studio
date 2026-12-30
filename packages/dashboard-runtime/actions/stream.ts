import { Duplex, Readable } from "stream";

import { registerAction } from "../registry";

registerAction({
    type: "CollectStream",
    execute(context) {
        const streamValue = context.evalProperty("stream");

        if (streamValue) {
            if (
                streamValue instanceof Readable ||
                streamValue instanceof Duplex
            ) {
                context.startAsyncExecution();

                streamValue.on("data", (data: Buffer) => {
                    context.propagateValue("data", data.toString());
                });

                let isDone = false;
                const onDone = (data: Buffer) => {
                    if (!isDone) {
                        isDone = true;
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    }
                };

                streamValue.on("end", onDone);
                streamValue.on("close", onDone);
            } else {
                //context.throwError("not a readable stream");
            }
        }

        return undefined;
    }
});

registerAction({
    type: "CloseStream",
    execute(context) {
        const streamValue = context.evalProperty("stream");

        if (streamValue) {
            if (
                streamValue instanceof Readable ||
                streamValue instanceof Duplex
            ) {
                streamValue.destroy();
                context.propagateValueThroughSeqout();
            } else {
                //context.throwError("not a readable stream");
            }
        }

        return undefined;
    }
});
