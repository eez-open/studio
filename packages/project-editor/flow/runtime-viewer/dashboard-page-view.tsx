import React from "react";
import { observer } from "mobx-react";

import type { DashboardRuntime } from "dashboard-runtime/runtime";
import type { DashboardView } from "dashboard-runtime/view/view";

import { getObjectPathAsString } from "project-editor/store";
import type { Page } from "project-editor/features/page/page";
import type { WasmRuntime } from "project-editor/flow/runtime/wasm-runtime";
import type { RuntimeFlowContext } from "project-editor/flow/runtime-viewer/context";
import { getStudioWidgetDefinition } from "project-editor/flow/runtime-viewer/studio-widget";

// Page shown by packages/dashboard-runtime. React only gives it an empty
// element.
export const DashboardPageView = observer(
    class DashboardPageView extends React.Component<{
        dashboardRuntime: DashboardRuntime;
        page: Page;
        flowContext: RuntimeFlowContext;
    }> {
        divRef = React.createRef<HTMLDivElement>();
        view: DashboardView | undefined;

        updateViewportSize() {
            const { width, height } =
                this.props.flowContext.viewState.transform.clientRect;
            this.view?.setViewportSize(width, height);
        }

        componentDidMount() {
            const { dashboardRuntime, page, flowContext } = this.props;
            const runtime = flowContext.projectStore.runtime as WasmRuntime;
            this.view = dashboardRuntime.createView(this.divRef.current!, {
                flowIndex:
                    runtime.assetsMap.flowIndexes[getObjectPathAsString(page)],
                getWidgetDefinition: type =>
                    getStudioWidgetDefinition(type, flowContext)
            });
            this.updateViewportSize();
        }

        componentDidUpdate() {
            this.updateViewportSize();
        }

        componentWillUnmount() {
            this.view?.destroy();
            this.view = undefined;
        }

        render() {
            // update when the size is changed
            const { projectStore, viewState } = this.props.flowContext;
            const { clientRect } = viewState.transform;
            clientRect.width;
            clientRect.height;

            return (
                <>
                    {
                        // for the widgets rendered by React (studio-widget.tsx)
                        projectStore.openProjectsManager.styles.map(style =>
                            style.render()
                        )
                    }
                    <div
                        ref={this.divRef}
                        style={{ position: "absolute" }}
                    ></div>
                </>
            );
        }
    }
);
