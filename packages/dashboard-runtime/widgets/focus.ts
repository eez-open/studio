import type { DashboardComponentContext } from "../engine/component-context";
import type { WidgetContext } from "../registry";

// Execution state used by the Set Focus action.
interface FocusState {
    focus?: () => void;
}

// The focus function is not removed when the widget is destroyed: Set Focus of a
// widget that is not displayed any more does nothing, i.e. it is not an error.
export function enableFocus(input: HTMLElement, context: WidgetContext) {
    context.getExecutionState<FocusState>(() => ({})).focus = () =>
        input.focus();
}

// WidgetDefinition.execute
export function createFocusState(context: DashboardComponentContext) {
    if (!context.getComponentExecutionState<FocusState>()) {
        context.setComponentExecutionState<FocusState>({});
    }
}
