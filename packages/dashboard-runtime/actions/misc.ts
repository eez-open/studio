import { registerAction } from "../registry";

registerAction({
    type: "DateNowActionComponent",
    execute(context) {
        context.propagateValue("value", Date.now());
        context.propagateValueThroughSeqout();
    }
});

registerAction({
    type: "DynamicCallActionActionComponent",
    execute(context) {
        const actionName = context.evalProperty<string>("action");

        if (actionName == undefined || typeof actionName != "string") {
            context.throwError(`Invalid action name property`);
            return;
        }

        const flowIndex =
            context.WasmFlowRuntime.assetsMap.actionFlowIndexes[actionName];
        if (flowIndex == undefined) {
            context.throwError(`Invalid action name: ${actionName}`);
            return;
        }

        context.executeCallAction(flowIndex);
    }
});
