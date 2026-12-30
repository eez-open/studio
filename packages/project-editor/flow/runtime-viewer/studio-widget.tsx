import React from "react";
import { createRoot, Root } from "react-dom/client";
import { action, makeObservable, observable } from "mobx";
import { observer } from "mobx-react";

import type {
    WidgetContext,
    WidgetDefinition,
    WidgetView
} from "dashboard-runtime/registry";

import { getObjectFromStringPath } from "project-editor/store";
import { ProjectContext } from "project-editor/project/context";
import type { Widget } from "project-editor/flow/component";
import type { IFlowContext } from "project-editor/flow/flow-interfaces";
import type { WasmRuntime } from "project-editor/flow/runtime/wasm-runtime";
import type { RuntimeFlowContext } from "project-editor/flow/runtime-viewer/context";

////////////////////////////////////////////////////////////////////////////////

// The widgets that are not in packages/dashboard-runtime, because they need
// Studio: EEZ Chart, Instrument Terminal, Embedded Dashboard, the Docking Manager
// layout and the widgets from the extensions. They are rendered by React inside
// of the page shown by that runtime.
export function getStudioWidgetDefinition(
    type: string,
    pageFlowContext: RuntimeFlowContext
): WidgetDefinition {
    return {
        type,
        create: context => new StudioWidgetView(context, pageFlowContext)
    };
}

class StudioWidgetView implements WidgetView {
    private runtime: WasmRuntime;
    private widget: Widget;
    private flowContext: IFlowContext;

    private root: Root | undefined;

    width = 0;
    height = 0;

    constructor(
        private context: WidgetContext,
        pageFlowContext: RuntimeFlowContext
    ) {
        makeObservable(this, {
            width: observable,
            height: observable,
            layout: action
        });

        const { projectStore } = pageFlowContext;
        const runtime = projectStore.runtime as WasmRuntime;
        this.runtime = runtime;

        const { flowIndex, flowState } = runtime.flowStateMap.get(
            context.flowStateIndex
        )!;

        this.widget = getObjectFromStringPath(
            projectStore.project,
            runtime.assetsMap.flows[flowIndex].components[
                context.widget.componentIndex
            ].path
        ) as Widget;

        this.flowContext = pageFlowContext.createForWidget(
            flowState,
            context.iterators
        );
    }

    layout(width: number, height: number) {
        this.width = width;
        this.height = height;
    }

    mounted() {
        this.root = createRoot(this.context.element);
        this.root.render(
            <ProjectContext.Provider value={this.flowContext.projectStore}>
                <StudioWidget
                    runtime={this.runtime}
                    widget={this.widget}
                    flowContext={this.flowContext}
                    size={this}
                />
            </ProjectContext.Provider>
        );
    }

    destroy() {
        // the page can be destroyed by React, a root can't be unmounted then
        setTimeout(() => this.root?.unmount());
    }
}

const StudioWidget = observer(
    ({
        runtime,
        widget,
        flowContext,
        size
    }: {
        runtime: WasmRuntime;
        widget: Widget;
        flowContext: IFlowContext;
        size: { width: number; height: number };
    }) =>
        // stopped, but not unmounted yet
        flowContext.projectStore.runtime != runtime ? null : (
            <>
                {widget.styles.map(style => style.render())}
                {widget.render(flowContext, size.width, size.height)}
            </>
        )
);
