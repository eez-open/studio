import { registerAction } from "../registry";

registerAction({
    type: "ReadSettingActionComponent",
    execute(context) {
        let key = context.evalProperty<string>("key");

        if (
            key == undefined ||
            typeof key != "string" ||
            key.trim() == ""
        ) {
            context.throwError(`Invalid key property`);
            return;
        }

        key = key.trim();

        context.propagateValue(
            "value",
            context.WasmFlowRuntime.readSettings(key) || null
        );

        context.propagateValueThroughSeqout();
    }
});

registerAction({
    type: "WriteSettingsActionComponent",
    execute(context) {
        let key = context.evalProperty<string>("key");

        if (
            key == undefined ||
            typeof key != "string" ||
            key.trim() == ""
        ) {
            context.throwError(`Invalid key property`);
            return;
        }

        key = key.trim();

        let value = context.evalProperty<any>("value");

        context.WasmFlowRuntime.writeSettings(key, value);

        context.propagateValueThroughSeqout();
    }
});
