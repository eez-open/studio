import React from "react";
import ReactDOM from "react-dom";
import { action, makeObservable, observable, runInAction } from "mobx";
import { observer } from "mobx-react";

import { BoundingRectBuilder } from "eez-studio-shared/geometry";
import { isDark } from "eez-studio-shared/color";
import { closest } from "eez-studio-shared/dom";
import { IconAction } from "eez-studio-ui/action";
import { Icon } from "eez-studio-ui/icon";

import { ProjectContext } from "project-editor/project/context";
import { ProjectEditor } from "project-editor/project-editor-interface";
import type { FlowTabState } from "project-editor/flow/flow-tab-state";
import type { Page } from "project-editor/features/page/page";
import type { PageTabState } from "project-editor/features/page/PageEditor";
import { TOOLBAR_ICONS } from "project-editor/ui-components/icons";
import { ThemedColorInput } from "project-editor/ui-components/PropertyGrid/ThemedColorInput";

////////////////////////////////////////////////////////////////////////////////

const ICON_SIZE = 18;

const ZOOM_LEVELS = [10, 25, 50, 75, 100, 150, 200, 400, 800, 1600];

// the space around the page or the components after "Zoom to fit"
const ZOOM_TO_FIT_MARGIN = 32;

////////////////////////////////////////////////////////////////////////////////

// The controls of the view of a page or an action (front/back face, timeline,
// component descriptions and zoom) floating in the bottom right corner of the
// editor. Put inside an element with "position: relative" or absolute.
export const FlowViewControls = observer(
    class FlowViewControls extends React.Component<{
        tabState: FlowTabState;
    }> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        zoomButtonRef = React.createRef<HTMLButtonElement>();
        dropDownRef = React.createRef<HTMLDivElement>();

        dropDownOpen = false;
        dropDownRight = 0;
        dropDownBottom = 0;

        zoomInput: string | undefined;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                dropDownOpen: observable,
                dropDownRight: observable,
                dropDownBottom: observable,
                zoomInput: observable
            });
        }

        componentWillUnmount() {
            document.removeEventListener(
                "pointerdown",
                this.onDocumentPointerDown,
                true
            );
        }

        get isPage() {
            return this.props.tabState.flow instanceof ProjectEditor.PageClass;
        }

        setFrontFace = action((frontFace: boolean) => {
            this.props.tabState.frontFace = frontFace;
        });

        toggleShowTimeline = action(() => {
            const timeline = this.props.tabState.timeline;
            if (timeline) {
                timeline.isEditorActive = !timeline.isEditorActive;
            }
        });

        toggleShowComponentDescriptions = action(() => {
            const uiStateStore = this.context.uiStateStore;
            uiStateStore.showComponentDescriptions =
                !uiStateStore.showComponentDescriptions;
        });

        ////////////////////////////////////////
        // zoom

        get zoom() {
            return this.props.tabState.transform.scale;
        }

        // the point in the middle of the view stays where it is
        setZoom(scale: number) {
            const { tabState } = this.props;

            const transform = tabState.transform.clone();
            const ratio = scale / transform.scale;
            transform.translate = {
                x: transform.translate.x * ratio,
                y: transform.translate.y * ratio
            };
            transform.scale = scale;

            runInAction(() => {
                tabState.transform = transform;
            });
        }

        zoomIn = () => {
            this.setZoom(this.props.tabState.transform.nextScale);
        };

        zoomOut = () => {
            this.setZoom(this.props.tabState.transform.previousScale);
        };

        // the whole page and, on its back face and in an action, all the
        // components in the view, not bigger than 100%
        zoomToFit = () => {
            const { tabState } = this.props;
            const flow = tabState.flow;

            const rectBuilder = new BoundingRectBuilder();

            if (this.isPage) {
                rectBuilder.addRect(flow.pageRect);
            }

            for (const component of flow.components) {
                if (
                    this.isPage &&
                    tabState.frontFace &&
                    !(component instanceof ProjectEditor.WidgetClass)
                ) {
                    continue;
                }
                rectBuilder.addRect(component.rect);
            }

            if (rectBuilder.minX == undefined) {
                return;
            }

            const rect = rectBuilder.getRect();
            const clientRect = tabState.transform.clientRect;

            const scale = Math.max(
                Math.min(
                    (clientRect.width - 2 * ZOOM_TO_FIT_MARGIN) / rect.width,
                    (clientRect.height - 2 * ZOOM_TO_FIT_MARGIN) / rect.height,
                    1
                ),
                0.05
            );

            const transform = tabState.transform.clone();
            transform.scale = scale;
            transform.translate = {
                x: -(rect.left + rect.width / 2) * scale,
                y: -(rect.top + rect.height / 2) * scale
            };

            runInAction(() => {
                tabState.transform = transform;
            });
        };

        // the same zoom for all the pages
        get globalZoom() {
            return this.context.uiStateStore.globalFlowZoom;
        }

        set globalZoom(value: boolean) {
            const { tabState } = this.props;

            runInAction(() => {
                if (value) {
                    this.context.uiStateStore.flowZoom = this.zoom;
                } else {
                    for (const page of this.context.project.pages) {
                        if (page == tabState.flow) {
                            const newTransform = tabState.transform.clone();
                            newTransform.scale = this.zoom;
                            tabState.transform = newTransform;
                        } else {
                            let uiState =
                                this.context.uiStateStore.getObjectUIState(
                                    page,
                                    "flow-state"
                                );

                            if (!uiState) {
                                uiState = {};
                            }

                            uiState.transform = {
                                translate: uiState.transform?.translate,
                                scale: this.zoom
                            };

                            this.context.uiStateStore.updateObjectUIState(
                                page,
                                "flow-state",
                                uiState
                            );
                        }
                    }
                }

                this.context.uiStateStore.globalFlowZoom = value;
            });
        }

        ////////////////////////////////////////
        // the menu of the zoom levels, opened above the zoom level

        toggleDropDown = action(() => {
            if (this.dropDownOpen) {
                this.closeDropDown();
                return;
            }

            const buttonEl = this.zoomButtonRef.current;
            if (!buttonEl) {
                return;
            }

            const rect = buttonEl.getBoundingClientRect();
            this.dropDownRight = window.innerWidth - rect.right;
            this.dropDownBottom = window.innerHeight - rect.top + 8;
            this.dropDownOpen = true;

            document.addEventListener(
                "pointerdown",
                this.onDocumentPointerDown,
                true
            );
        });

        closeDropDown = action(() => {
            this.dropDownOpen = false;
            this.zoomInput = undefined;

            document.removeEventListener(
                "pointerdown",
                this.onDocumentPointerDown,
                true
            );
        });

        onDocumentPointerDown = (event: PointerEvent) => {
            if (
                !closest(
                    event.target,
                    el =>
                        this.zoomButtonRef.current == el ||
                        this.dropDownRef.current == el
                )
            ) {
                event.preventDefault();
                event.stopPropagation();
                this.closeDropDown();
            }
        };

        renderDropDown() {
            return ReactDOM.createPortal(
                <div
                    ref={this.dropDownRef}
                    className="dropdown-menu EezStudio_PageZoomButton_DropdownContent shadow rounded"
                    style={{
                        display: this.dropDownOpen ? "block" : "none",
                        position: "fixed",
                        left: "auto",
                        top: "auto",
                        right: this.dropDownRight,
                        bottom: this.dropDownBottom,
                        width: 150
                    }}
                >
                    <ul>
                        <div className="EezStudio_PageZoomButton_DropdownContent_ZoomInput">
                            <input
                                type="text"
                                className="form-control"
                                value={
                                    this.zoomInput ??
                                    `${Math.round(this.zoom * 100)}%`
                                }
                                onChange={action(event => {
                                    this.zoomInput = event.target.value;
                                })}
                                onKeyDown={event => {
                                    if (event.key === "Enter") {
                                        let value = parseInt(
                                            (this.zoomInput ?? "").replace(
                                                "%",
                                                ""
                                            )
                                        );
                                        if (value) {
                                            if (value < 5) value = 5;
                                            else if (value > 1600) value = 1600;

                                            this.setZoom(value / 100);
                                        }
                                        this.closeDropDown();
                                    }
                                }}
                            />
                        </div>
                        <hr className="dropdown-divider" />
                        {ZOOM_LEVELS.map(zoom => (
                            <li
                                key={zoom}
                                className="EezStudio_PageZoomButton_DropdownContent_MenuItem"
                                onClick={() => {
                                    this.setZoom(zoom / 100);
                                    this.closeDropDown();
                                }}
                            >
                                Zoom to {zoom}%
                            </li>
                        ))}
                        {this.isPage && (
                            <>
                                <hr className="dropdown-divider" />
                                <li
                                    className="EezStudio_PageZoomButton_DropdownContent_Checkmark"
                                    onClick={() => {
                                        this.globalZoom = !this.globalZoom;
                                        this.closeDropDown();
                                    }}
                                >
                                    {this.globalZoom ? (
                                        <Icon
                                            icon="material:check_box"
                                            size={20}
                                        />
                                    ) : (
                                        <Icon
                                            icon="material:check_box_outline_blank"
                                            size={20}
                                        />
                                    )}
                                    <span style={{ paddingLeft: 2 }}>
                                        Global zoom
                                    </span>
                                </li>
                            </>
                        )}
                    </ul>
                </div>,
                document.body
            );
        }

        ////////////////////////////////////////

        render() {
            const projectStore = this.context;
            const { tabState } = this.props;

            // as the editor buttons of the toolbar: not in the Run mode and
            // not when the project runs as a dashboard
            const runtime = projectStore.runtime;
            if (
                projectStore.context.type == "run-tab" ||
                projectStore.project._isDashboardBuild ||
                (runtime && !runtime.isDebuggerActive)
            ) {
                return null;
            }

            const hasFlowSupport = projectStore.projectTypeTraits.hasFlowSupport;
            const isPage = this.isPage;

            const groups: React.ReactNode[] = [];

            if (hasFlowSupport && isPage) {
                groups.push(
                    <React.Fragment key="face">
                        <IconAction
                            title="Show front face"
                            icon={TOOLBAR_ICONS.frontFace}
                            iconSize={ICON_SIZE}
                            onClick={() => this.setFrontFace(true)}
                            selected={tabState.frontFace}
                        />
                        <IconAction
                            title="Show back face"
                            icon={TOOLBAR_ICONS.backFace}
                            iconSize={ICON_SIZE}
                            onClick={() => this.setFrontFace(false)}
                            selected={!tabState.frontFace}
                        />
                    </React.Fragment>
                );
            }

            const timeline = tabState.timeline;
            if (hasFlowSupport && isPage && timeline && !tabState.flowState) {
                groups.push(
                    <IconAction
                        key="timeline"
                        title="Show timeline"
                        icon={TOOLBAR_ICONS.timeline}
                        iconSize={ICON_SIZE}
                        onClick={this.toggleShowTimeline}
                        selected={timeline.isEditorActive}
                    />
                );
            }

            // the descriptions are shown below the action components, which
            // are not on the front face
            if (hasFlowSupport && (!isPage || !tabState.frontFace)) {
                groups.push(
                    <IconAction
                        key="descriptions"
                        title="Show component descriptions"
                        icon={TOOLBAR_ICONS.componentDescriptions}
                        iconSize={ICON_SIZE}
                        onClick={this.toggleShowComponentDescriptions}
                        selected={
                            projectStore.uiStateStore.showComponentDescriptions
                        }
                    />
                );
            }

            if (
                isPage &&
                (tabState.flow as Page).isUsedAsUserWidget
            ) {
                groups.push(
                    <PreviewBackgroundColor
                        key="background"
                        pageTabState={tabState as PageTabState}
                    />
                );
            }

            groups.push(
                <React.Fragment key="zoom">
                    <IconAction
                        title="Zoom out"
                        icon={TOOLBAR_ICONS.zoomOut}
                        iconSize={ICON_SIZE}
                        onClick={this.zoomOut}
                    />
                    <button
                        ref={this.zoomButtonRef}
                        className="EezStudio_FlowViewControls_ZoomLevel"
                        title="Zoom level"
                        onClick={this.toggleDropDown}
                    >
                        {Math.round(this.zoom * 100)}%
                    </button>
                    <IconAction
                        title="Zoom in"
                        icon={TOOLBAR_ICONS.zoomIn}
                        iconSize={ICON_SIZE}
                        onClick={this.zoomIn}
                    />
                </React.Fragment>
            );

            groups.push(
                <IconAction
                    key="fit"
                    title="Zoom to fit"
                    icon={TOOLBAR_ICONS.zoomToFit}
                    iconSize={ICON_SIZE}
                    onClick={this.zoomToFit}
                />
            );

            return (
                <div className="EezStudio_FlowViewControls">
                    {groups.map((group, i) => (
                        <React.Fragment key={i}>
                            {i > 0 && (
                                <div className="EezStudio_FlowViewControls_Divider" />
                            )}
                            {group}
                        </React.Fragment>
                    ))}
                    {this.renderDropDown()}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// the background color of the page used as a user widget, only for this
// editor session
const PreviewBackgroundColor = observer(
    class PreviewBackgroundColor extends React.Component<{
        pageTabState: PageTabState;
    }> {
        onChange = action((newValue: any) => {
            this.props.pageTabState.previewBackgroundColor = newValue;
        });

        onReset = action(() => {
            this.props.pageTabState.previewBackgroundColor = undefined;
        });

        render() {
            const { previewBackgroundColor } = this.props.pageTabState;

            const iconColor = previewBackgroundColor
                ? isDark(previewBackgroundColor)
                    ? "#fff"
                    : "#000"
                : undefined;

            return (
                <div
                    className="EezStudio_FlowViewControls_PreviewBackgroundColor"
                    title="Preview background color (this editor session only)"
                >
                    <div className="EezStudio_FlowViewControls_PreviewBackgroundColor_Swatch">
                        <ThemedColorInput
                            value={previewBackgroundColor}
                            onChange={this.onChange}
                            readOnly={false}
                            simpleMode={true}
                        />
                        <Icon
                            icon={TOOLBAR_ICONS.previewBackgroundColor}
                            size={ICON_SIZE}
                            className="EezStudio_FlowViewControls_PreviewBackgroundColor_Icon"
                            style={iconColor ? { color: iconColor } : undefined}
                        />
                    </div>

                    {previewBackgroundColor && (
                        <IconAction
                            title="Reset preview background color"
                            icon={TOOLBAR_ICONS.close}
                            iconSize={16}
                            onClick={this.onReset}
                        />
                    )}
                </div>
            );
        }
    }
);
