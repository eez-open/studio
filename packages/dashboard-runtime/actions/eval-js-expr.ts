import { onJSObjectChanged } from "../engine/values";
import { registerAction } from "../registry";

registerAction({
    type: "EvalJSExprActionComponent",
    execute(context) {
        const expression = context.getStringParam(0);
        const expressionValues = context.getExpressionListParam(4);

        const values: any = {};
        for (let i = 0; i < expressionValues.length; i++) {
            const name = `_val${i}`;
            values[name] = expressionValues[i];
        }

        try {
            // The script can change a JS object in place, also if it ends with
            // an error.
            onJSObjectChanged(context.WasmFlowRuntime.wasmModuleId);

            const result = eval(expression);

            context.propagateValue("result", result);
            context.propagateValueThroughSeqout();
        } catch (err: any) {
            console.info(
                "Error in EvalJSExprActionComponent_execute",
                err.toString()
            );
            context.throwError(err.toString());
        }
    }
});
