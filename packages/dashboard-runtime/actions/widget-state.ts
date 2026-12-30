import { DashboardComponentContext } from "../engine/component-context";

// State of the widget (see WidgetContext.getExecutionState) from the property
// "widget" of the action. In case of an error the result is undefined.
export function getWidgetExecutionState<T>(
    context: DashboardComponentContext
): T | undefined {
    const widget = context.evalProperty<number>("widget");
    if (widget == undefined) {
        context.throwError(`Invalid Widget property`);
        return undefined;
    }

    const widgetInfo = context.WasmFlowRuntime.getWidgetHandleInfo(widget);

    if (!widgetInfo) {
        context.throwError(`Invalid Widget handle`);
        return undefined;
    }

    const widgetContext = new DashboardComponentContext(
        context.WasmFlowRuntime,
        widgetInfo.flowStateIndex,
        widgetInfo.componentIndex
    );

    const executionState = widgetContext.getComponentExecutionState<T>();

    if (!executionState) {
        context.throwError(`Widget not initialized`);
        return undefined;
    }

    return executionState;
}
