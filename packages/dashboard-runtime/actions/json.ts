import { registerAction } from "../registry";

registerAction({
    type: "JSONParse",
    execute(context) {
        const value = context.evalProperty<string>("value");
        if (value == undefined || typeof value != "string") {
            context.throwError(`Invalid value property`);
            return;
        }

        try {
            context.propagateValue("result", JSON.parse(value));
            context.propagateValueThroughSeqout();
        } catch (err: any) {
            context.throwError(err.toString());
        }
    }
});

registerAction({
    type: "JSONStringify",
    execute(context) {
        const value = context.evalProperty("value");
        if (value == undefined) {
            context.throwError(`Invalid value property`);
            return;
        }

        const indentation = context.evalProperty("indentation");

        try {
            const result = JSON.stringify(value, null, indentation);
            context.propagateValue("result", result);
            context.propagateValueThroughSeqout();
        } catch (err: any) {
            context.throwError(err.toString());
        }
    }
});
