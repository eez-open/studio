// The flow refers to a widget by its handle: a number, 0 is no widget.
export class WidgetHandles {
    private handles: { flowStateIndex: number; componentIndex: number }[] = [];

    has(flowStateIndex: number, componentIndex: number) {
        return this.handles.some(
            handle =>
                handle.flowStateIndex == flowStateIndex &&
                handle.componentIndex == componentIndex
        );
    }

    add(flowStateIndex: number, componentIndex: number) {
        this.handles.push({ flowStateIndex, componentIndex });
        return this.handles.length;
    }

    get(widgetHandle: number) {
        return this.handles[widgetHandle - 1];
    }
}
