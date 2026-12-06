import React from "react";
import { computed, observable, runInAction, makeObservable } from "mobx";
import { observer } from "mobx-react";
import { ProjectContext } from "project-editor/project/context";
import { FlowEditor } from "project-editor/flow/editor/editor";
import { FlowViewer } from "project-editor/flow/runtime-viewer/viewer";
import {
    TreeAdapter,
    TreeObjectAdapter
} from "project-editor/core/objectAdapter";
import { EditorComponent } from "project-editor/project/ui/EditorComponent";
import { Flow } from "project-editor/flow/flow";
import { FlowTabState } from "project-editor/flow/flow-tab-state";
import { Transform } from "project-editor/flow/editor/transform";
import { IEezObject } from "project-editor/core/object";
import { FlowViewControls } from "project-editor/flow/editor/view-controls";

////////////////////////////////////////////////////////////////////////////////

export const ActionEditor = observer(
    class ActionEditor extends EditorComponent {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                treeAdapter: computed
            });
        }

        get treeAdapter() {
            let flowTabState = this.props.editor.state as ActionFlowTabState;
            return new TreeAdapter(
                flowTabState.widgetContainer,
                undefined,
                undefined,
                true
            );
        }

        render() {
            const tabState = this.props.editor.state as ActionFlowTabState;

            return (
                <div className="EezStudio_FlowViewWithControls">
                    {this.context.runtime ? (
                        <FlowViewer tabState={tabState} />
                    ) : (
                        <FlowEditor tabState={tabState} />
                    )}
                    <FlowViewControls tabState={tabState} />
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export class ActionFlowTabState extends FlowTabState {
    frontFace = false;

    widgetContainer: TreeObjectAdapter;

    _transform: Transform = new Transform({
        translate: { x: 0, y: 0 },
        scale: 1
    });

    constructor(object: IEezObject) {
        super(object as Flow);

        makeObservable(this, {
            _transform: observable
        });

        this.widgetContainer = new TreeObjectAdapter(this.flow);
        this.resetTransform();
        this.loadState();
    }

    get transform() {
        return this._transform;
    }

    set transform(transform: Transform) {
        runInAction(() => (this._transform = transform));
    }

    loadState() {
        if (this.isRuntime) {
            return;
        }

        const state = this.projectStore.uiStateStore.getObjectUIState(
            this.flow,
            "flow-state"
        );

        if (!state) {
            return;
        }

        if (state.selection) {
            this.widgetContainer.loadState(state.selection);
        }

        if (state.transform && state.transform.translate) {
            this._transform = new Transform({
                translate: {
                    x: state.transform.translate.x ?? 0,
                    y: state.transform.translate.y ?? 0
                },
                scale: state.transform.scale ?? 1
            });
        }
    }

    saveState() {
        if (this.isRuntime) {
            return;
        }

        const state = {
            selection: this.widgetContainer.saveState(),
            transform: this._transform
                ? {
                      translate: {
                          x: this._transform.translate.x,
                          y: this._transform.translate.y
                      },
                      scale: this._transform.scale
                  }
                : undefined
        };

        this.projectStore.uiStateStore.updateObjectUIState(
            this.flow,
            "flow-state",
            state
        );

        return undefined;
    }
}
