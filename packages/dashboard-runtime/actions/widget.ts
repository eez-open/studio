import { registerAction } from "../registry";
import type { TabulatorExecutionState } from "../widgets/tabulator-state";
import { getWidgetExecutionState } from "./widget-state";

registerAction({
    type: "PrintToPDFActionComponent",
    execute(context) {
        const executionState =
            getWidgetExecutionState<TabulatorExecutionState>(context);
        if (!executionState) {
            return;
        }

        if (!executionState.getPrintHtml) {
            context.throwError(`Widget doesn't support printing`);
            return;
        }

        const options = context.evalProperty<any>("options");
        if (options != undefined && typeof options != "object") {
            context.throwError(`Invalid Options property`);
            return;
        }

        context.WasmFlowRuntime.services.printToPDF(
            executionState.getPrintHtml(),
            options ?? {}
        );

        context.propagateValueThroughSeqout();
    }
});

registerAction({
    type: "FocusWidgetActionComponent",
    execute(context) {
        const executionState = getWidgetExecutionState<any>(context);
        if (!executionState) {
            return;
        }

        if (!executionState.focus) {
            context.throwError(`Widget doesn't support focus`);
            return;
        }

        executionState.focus();

        context.propagateValueThroughSeqout();
    }
});
