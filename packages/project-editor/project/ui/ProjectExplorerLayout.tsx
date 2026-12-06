import React from "react";
import { action, makeObservable, observable } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { Icon } from "eez-studio-ui/icon";
import { IconAction } from "eez-studio-ui/action";
import { Loader } from "eez-studio-ui/loader";
import { Splitter } from "eez-studio-ui/splitter";
import { settingsController } from "home/settings";

import { LayoutModels, Section, type ProjectStore } from "project-editor/store";
import { ProjectContext } from "project-editor/project/context";
import { Messages } from "project-editor/ui-components/Output";
import { PageStructure } from "project-editor/features/page/PagesNavigation";
import { PropertiesPanel } from "project-editor/project/ui/PropertiesPanel";
import { ProjectExplorer } from "project-editor/project/ui/ProjectExplorer";
import { SearchPanel } from "project-editor/project/ui/SearchPanel";
import { ReferencesPanel } from "project-editor/project/ui/ReferencesPanel";

////////////////////////////////////////////////////////////////////////////////

const OUTPUT_TAB_SECTIONS: { [tabId: string]: Section } = {
    [LayoutModels.CHECKS_TAB_ID]: Section.CHECKS,
    [LayoutModels.OUTPUT_TAB_ID]: Section.OUTPUT,
    [LayoutModels.SEARCH_TAB_ID]: Section.SEARCH,
    [LayoutModels.REFERENCES_TAB_ID]: Section.REFERENCES
};

const OUTPUT_POPUP_DEFAULT_HEIGHT = 300;
const OUTPUT_POPUP_MIN_HEIGHT = 100;

// The icon (or the loader) and the title (with the number of the messages)
// of the Checks, Output, Search and References panel: the tab of the bottom
// border of the "Classic" layout or the button of the bottom bar of the
// "Project Explorer" layout. Undefined for the other tabs.
export function getOutputTabLeadingAndContent(
    projectStore: ProjectStore,
    tabId: string
): { leading: React.ReactNode; content: string } | undefined {
    const sectionType = OUTPUT_TAB_SECTIONS[tabId];
    if (sectionType == undefined) {
        return undefined;
    }

    const section = projectStore.outputSectionsStore.getSection(sectionType);

    if (sectionType == Section.CHECKS || sectionType == Section.OUTPUT) {
        let icon;
        let numMessages;
        if (section.numErrors > 0) {
            icon = <Icon icon="material:error" className="error" />;
            numMessages = section.numErrors;
        } else if (section.numWarnings > 0) {
            icon = <Icon icon="material:warning" className="warning" />;
            numMessages = section.numWarnings;
        } else {
            icon = (
                <Icon
                    icon="material:check"
                    className="info"
                    style={
                        sectionType == Section.OUTPUT &&
                        projectStore.lastSuccessfulBuildRevision ==
                            projectStore.lastRevision
                            ? {
                                  color: settingsController.isDarkTheme
                                      ? "#27FB2C"
                                      : "#00FF21",
                                  fontWeight: "bold"
                              }
                            : undefined
                    }
                />
            );
            numMessages = 0;
        }

        return {
            leading: section.loading ? <Loader size={20} /> : icon,
            content:
                section.name + (numMessages > 0 ? ` (${numMessages})` : "")
        };
    }

    return {
        leading: section.loading ? <Loader size={20} /> : null,
        content:
            section.name +
            (section.messages.searchResults.length > 0
                ? ` (${section.messages.searchResults.length})`
                : "")
    };
}

////////////////////////////////////////////////////////////////////////////////

function PanelTitle({ icon, title }: { icon: string; title: string }) {
    return (
        <div className="EezStudio_PanelTitle">
            <Icon icon={icon} size={20} />
            <span>{title}</span>
        </div>
    );
}

////////////////////////////////////////////////////////////////////////////////

// The "Project Explorer" layout of the project editor in the editor mode: the
// Project Explorer on the left, the editors (FlexLayout) in the middle, the
// Widgets Structure above the Properties on the right, separated by the
// splitters, and the bottom bar which opens the Checks, Output, Search and
// References panels in the popup.
export const ProjectExplorerLayout = observer(
    class ProjectExplorerLayout extends React.Component<{
        editors: React.ReactNode;
    }> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        render() {
            const layoutModels = this.context.layoutModels;
            const storageKeys = LayoutModels.PROJECT_EXPLORER_LAYOUT_STORAGE_KEYS;

            // IEXT projects have no pages, so no widgets structure
            const hasWidgetsStructure =
                !this.context.projectTypeTraits.isIEXT;
            const hasProperties = !layoutModels.isPropertiesDialogUsed;

            const widgetsStructure = hasWidgetsStructure && (
                <PageStructure
                    title={
                        <PanelTitle
                            icon="svg:hierarchy"
                            title="Widgets Structure"
                        />
                    }
                />
            );

            const properties = hasProperties && (
                <PropertiesPanel
                    title={
                        <PanelTitle icon="svg:properties" title="Properties" />
                    }
                />
            );

            let rightPanel;
            if (widgetsStructure && properties) {
                rightPanel = (
                    <Splitter
                        type="vertical"
                        sizes="40%|60%"
                        persistId={storageKeys.rightPanelSplitter}
                        childrenOverflow="hidden|hidden"
                        flexLayoutStyle
                    >
                        {widgetsStructure}
                        {properties}
                    </Splitter>
                );
            } else {
                rightPanel = widgetsStructure || properties;
            }

            return (
                <div
                    // "Reset Layout" restores the default sizes of the panels
                    key={layoutModels.projectExplorerLayoutResetCount}
                    className="EezStudio_ProjectExplorerLayout"
                >
                    <div className="EezStudio_ProjectExplorerLayout_Main">
                        <Splitter
                            type="horizontal"
                            sizes={
                                rightPanel ? "320px|100%|360px" : "320px|100%"
                            }
                            persistId={
                                rightPanel
                                    ? storageKeys.splitter
                                    : storageKeys.splitterWithoutRightPanel
                            }
                            childrenOverflow="hidden|hidden|hidden"
                            flexLayoutStyle
                        >
                            <div className="EezStudio_ProjectExplorerLayout_Panel">
                                <ProjectExplorer />
                            </div>
                            <div className="EezStudio_ProjectExplorerLayout_Editors">
                                {this.props.editors}
                            </div>
                            {rightPanel && (
                                <div className="EezStudio_ProjectExplorerLayout_Panel">
                                    {rightPanel}
                                </div>
                            )}
                        </Splitter>
                        <OutputPopup />
                    </div>
                    <BottomBar />
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const OUTPUT_POPUP_ID = "EezStudio_ProjectExplorerLayout_OutputPopup";

function focusSelectedBottomBarButton() {
    document
        .querySelector<HTMLButtonElement>(
            ".EezStudio_ProjectExplorerLayout_BottomBarButton.selected"
        )
        ?.focus();
}

const BottomBar = observer(
    class BottomBar extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        onKeyDown = (event: React.KeyboardEvent) => {
            if (
                event.key == "Escape" &&
                this.context.layoutModels.outputPopupTabId
            ) {
                event.preventDefault();
                event.stopPropagation();
                this.context.layoutModels.hideOutputPopup();
            }
        };

        render() {
            const layoutModels = this.context.layoutModels;

            return (
                <div
                    className="EezStudio_ProjectExplorerLayout_BottomBar"
                    onKeyDown={this.onKeyDown}
                >
                    {LayoutModels.OUTPUT_TAB_IDS.map(tabId => {
                        const { leading, content } =
                            getOutputTabLeadingAndContent(this.context, tabId)!;

                        const selected = layoutModels.outputPopupTabId == tabId;

                        return (
                            <button
                                key={tabId}
                                className={classNames(
                                    "EezStudio_ProjectExplorerLayout_BottomBarButton",
                                    { selected }
                                )}
                                aria-expanded={selected}
                                aria-controls={
                                    selected ? OUTPUT_POPUP_ID : undefined
                                }
                                onClick={() => {
                                    if (selected) {
                                        layoutModels.hideOutputPopup();
                                    } else {
                                        layoutModels.showOutputPopup(tabId);
                                    }
                                }}
                            >
                                {leading && (
                                    <span className="EezStudio_ProjectExplorerLayout_BottomBarButtonIcon">
                                        {leading}
                                    </span>
                                )}
                                <span>{content}</span>
                            </button>
                        );
                    })}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

function getSavedOutputPopupHeight() {
    const height = parseFloat(
        localStorage.getItem(
            LayoutModels.PROJECT_EXPLORER_LAYOUT_STORAGE_KEYS.outputPopupHeight
        ) ?? ""
    );
    return isFinite(height) && height >= OUTPUT_POPUP_MIN_HEIGHT
        ? height
        : OUTPUT_POPUP_DEFAULT_HEIGHT;
}

// Shows the Checks, Output, Search or References panel above the bottom bar,
// over the other panels. It is closed by the button of the bottom bar, the
// close button, Escape or a click somewhere else in the project editor.
const OutputPopup = observer(
    class OutputPopup extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        divRef = React.createRef<HTMLDivElement>();

        height: number = getSavedOutputPopupHeight();

        constructor(props: {}) {
            super(props);

            makeObservable(this, {
                height: observable,
                setHeight: action
            });
        }

        componentDidMount() {
            document.addEventListener(
                "pointerdown",
                this.onDocumentPointerDown,
                true
            );
        }

        componentWillUnmount() {
            document.removeEventListener(
                "pointerdown",
                this.onDocumentPointerDown,
                true
            );
        }

        setHeight(height: number) {
            this.height = height;
        }

        onDocumentPointerDown = (event: PointerEvent) => {
            const popup = this.divRef.current;
            if (!popup || !(event.target instanceof Element)) {
                return;
            }

            // closed only by a click in the project editor, not in a dialog,
            // a menu, ... opened from the popup
            const layout = popup.closest(".EezStudio_ProjectExplorerLayout");
            if (
                layout &&
                layout.contains(event.target) &&
                !popup.contains(event.target) &&
                !event.target.closest(
                    ".EezStudio_ProjectExplorerLayout_BottomBar"
                )
            ) {
                this.context.layoutModels.hideOutputPopup();
            }
        };

        onKeyDown = (event: React.KeyboardEvent) => {
            if (event.key == "Escape") {
                event.preventDefault();
                event.stopPropagation();
                focusSelectedBottomBarButton();
                this.context.layoutModels.hideOutputPopup();
            }
        };

        onClose = () => {
            focusSelectedBottomBarButton();
            this.context.layoutModels.hideOutputPopup();
        };

        // resizing by dragging the top edge
        onResizerPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
            const popup = this.divRef.current;
            const container = popup?.parentElement;
            if (!popup || !container || event.button != 0) {
                return;
            }

            event.preventDefault();

            const resizer = event.currentTarget;
            resizer.setPointerCapture(event.pointerId);

            const startY = event.clientY;
            const startHeight = popup.getBoundingClientRect().height;
            const maxHeight = Math.max(
                OUTPUT_POPUP_MIN_HEIGHT,
                container.getBoundingClientRect().height - 40
            );

            const onPointerMove = (event: PointerEvent) => {
                this.setHeight(
                    Math.min(
                        Math.max(
                            startHeight + startY - event.clientY,
                            OUTPUT_POPUP_MIN_HEIGHT
                        ),
                        maxHeight
                    )
                );
            };

            const onLostPointerCapture = () => {
                resizer.removeEventListener("pointermove", onPointerMove);
                resizer.removeEventListener(
                    "lostpointercapture",
                    onLostPointerCapture
                );
                localStorage.setItem(
                    LayoutModels.PROJECT_EXPLORER_LAYOUT_STORAGE_KEYS
                        .outputPopupHeight,
                    this.height.toString()
                );
            };

            resizer.addEventListener("pointermove", onPointerMove);
            resizer.addEventListener(
                "lostpointercapture",
                onLostPointerCapture
            );
        };

        renderPanel(tabId: string) {
            if (tabId == LayoutModels.SEARCH_TAB_ID) {
                return <SearchPanel />;
            }

            if (tabId == LayoutModels.REFERENCES_TAB_ID) {
                return <ReferencesPanel />;
            }

            return (
                <Messages
                    section={this.context.outputSectionsStore.getSection(
                        OUTPUT_TAB_SECTIONS[tabId]
                    )}
                />
            );
        }

        render() {
            const tabId = this.context.layoutModels.outputPopupTabId;
            if (!tabId || OUTPUT_TAB_SECTIONS[tabId] == undefined) {
                return null;
            }

            const title = this.context.outputSectionsStore.getSection(
                OUTPUT_TAB_SECTIONS[tabId]
            ).name;

            return (
                <div
                    ref={this.divRef}
                    id={OUTPUT_POPUP_ID}
                    className="EezStudio_ProjectExplorerLayout_OutputPopup"
                    style={{ height: this.height }}
                    role="dialog"
                    aria-label={title}
                    onKeyDown={this.onKeyDown}
                >
                    <div
                        className="EezStudio_ProjectExplorerLayout_OutputPopupResizer"
                        onPointerDown={this.onResizerPointerDown}
                    />
                    <div className="EezStudio_ProjectExplorerLayout_OutputPopupHeader">
                        <span>{title}</span>
                        <IconAction
                            icon="material:close"
                            title="Close"
                            iconSize={16}
                            onClick={this.onClose}
                        />
                    </div>
                    <div className="EezStudio_ProjectExplorerLayout_OutputPopupBody">
                        {this.renderPanel(tabId)}
                    </div>
                </div>
            );
        }
    }
);
