import type { TabulatorExecutionState } from "../widgets/tabulator-state";
import { registerAction } from "../registry";
import { getWidgetExecutionState } from "./widget-state";

registerAction({
    type: "TabulatorAction",
    execute(context) {
        const executionState = getWidgetExecutionState<TabulatorExecutionState>(context);
        if (!executionState) {
            return;
        }

        const tabulatorAction = context.getStringParam(0);

        if (tabulatorAction == "getSheetData") {
            const lookup = context.evalProperty<string>("lookup");
            if (lookup != undefined && typeof lookup != "string") {
                context.throwError(
                    `Invalid Lookup property value, should be string or empty`
                );
            }

            if (!executionState.getSheetData) {
                context.throwError(`Widget doesn't support getSheetData`);
                return;
            }

            const data = executionState.getSheetData(lookup ?? "");

            context.propagateValue("data", data);
        } else if (tabulatorAction == "download") {
            const fileName = context.evalProperty<string>("fileName");
            if (fileName == undefined) {
                context.throwError(`Invalid File name property`);
                return;
            }

            const downloadType = context.getStringParam(4);

            if (!executionState.download) {
                context.throwError(`Widget doesn't support download`);
                return;
            }

            executionState.download(
                downloadType as any,
                fileName,
                downloadType == "html" ? { style: true } : undefined,
                undefined
            );
        }

        context.propagateValueThroughSeqout();
    }
});
