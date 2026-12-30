import type { WidgetContext } from "../registry";

export const CLICK_EVENT = "struct:$ClickEvent";
export const CHECKBOX_CHANGE_EVENT = "struct:$CheckboxChangeEvent";
export const DROP_DOWN_LIST_CHANGE_EVENT = "struct:$DropDownListChangeEvent";
export const RADIO_CHANGE_EVENT = "struct:$RadioChangeEvent";
export const SLIDER_CHANGE_EVENT = "struct:$SliderChangeEvent";
export const TERMINAL_DATA_EVENT = "struct:$TerminalWidgetOnDataParams";
export const TEXT_INPUT_CHANGE_EVENT = "struct:$TextInputChangeEvent";

// A widget without the handler doesn't stop the event, so it gets to the
// container.
export function handleClick(element: HTMLElement, context: WidgetContext) {
    if (!context.hasEvent("CLICKED")) {
        return;
    }

    element.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        context.emit("CLICKED", CLICK_EVENT);
    });
}

// Parent element for the children of a container. If the click is handled that
// is another element inside of the widget.
export function createClickArea(context: WidgetContext) {
    if (!context.hasEvent("CLICKED")) {
        return { element: context.element, layout() {} };
    }

    const element = document.createElement("div");
    context.append(element);
    handleClick(element, context);

    return {
        element,
        layout(width: number, height: number) {
            element.style.width = `${width}px`;
            element.style.height = `${height}px`;
        }
    };
}
