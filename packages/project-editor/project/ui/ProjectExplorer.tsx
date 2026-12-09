import React from "react";
import { action, computed, makeObservable } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { Icon } from "eez-studio-ui/icon";
import { Splitter } from "eez-studio-ui/splitter";

import { LayoutModels, NavigationStore, ProjectStore } from "project-editor/store";
import { ProjectContext } from "project-editor/project/context";
import { ListNavigation } from "project-editor/ui-components/ListNavigation";
import { PROJECT_EXPLORER_ICONS } from "project-editor/ui-components/icons";

import { Page } from "project-editor/features/page/page";
import { PageStructure } from "project-editor/features/page/PagesNavigation";
import { Action } from "project-editor/features/action/action";
import {
    Enum,
    NamedExpression,
    Structure
} from "project-editor/features/variable/variable";
import { getGlobalVariableTreeChildren } from "project-editor/features/variable/bb3-module-field-tree";
import { StylesTab } from "project-editor/features/style/StylesNavigation";
import { FontsTab } from "project-editor/features/font/FontsNavigation";
import { BitmapsTab } from "project-editor/features/bitmap/BitmapsNavigation";
import { ThemesSideView } from "project-editor/features/style/theme";
import { TextsTab } from "project-editor/features/texts/navigation";
import { ScpiTab } from "project-editor/features/scpi/ScpiNavigation";
import { InstrumentCommandsList } from "project-editor/features/instrument-commands/InstrumentCommandsNavigation";
import { ExtensionDefinitionsTab } from "project-editor/features/extension-definitions/extension-definitions";
import { ChangesTab } from "project-editor/features/changes/navigation";
import { LVGLGroupsTab } from "project-editor/lvgl/groups";
import { BreakpointsPanel } from "project-editor/flow/debugger/BreakpointsPanel";
import { ComponentsPalette } from "project-editor/flow/editor/ComponentsPalette";

////////////////////////////////////////////////////////////////////////////////

// related groups, listed together in the groups navigation
type ProjectExplorerMenuId = "variables" | "resources" | "other";

export interface IProjectExplorerGroup {
    // id of the tab which shows the same items in the "Classic" layout
    tabId: string;
    // Variables tab is split into multiple groups
    variablesSubNavigationItem?: string;

    title: string;
    // the label in the navigation, on a single line (the title is its
    // tooltip), if the title doesn't fit
    shortTitle?: string;
    icon: React.ReactNode;

    menu?: ProjectExplorerMenuId;

    isAvailable: (projectStore: ProjectStore) => boolean;
    render: (projectStore: ProjectStore) => React.ReactNode;
}

const isNotIEXT = (projectStore: ProjectStore) =>
    !projectStore.projectTypeTraits.isIEXT;

const hasFlowSupport = (projectStore: ProjectStore) =>
    projectStore.projectTypeTraits.hasFlowSupport &&
    !projectStore.projectTypeTraits.isIEXT;

// the title on the left of the header of a panel of the "Project Explorer"
// layout (Widgets Structure and Properties)
export function PanelTitle({ icon, title }: { icon: string; title: string }) {
    return (
        <div className="EezStudio_PanelTitle">
            <Icon icon={icon} size={20} />
            <span>{title}</span>
        </div>
    );
}

// the list of the pages or of the user widgets above the Widgets Structure of
// the page or of the user widget in the active editor, separated by the
// splitter
function ListWithWidgetsStructure({ list }: { list: React.ReactNode }) {
    return (
        <Splitter
            type="vertical"
            sizes="50%|50%"
            persistId={
                LayoutModels.PROJECT_EXPLORER_LAYOUT_STORAGE_KEYS
                    .widgetsStructureSplitter
            }
            childrenOverflow="hidden|hidden"
            flexLayoutStyle
        >
            {list}
            <PageStructure
                title={
                    <PanelTitle
                        icon="svg:hierarchy"
                        title="Widgets Structure"
                    />
                }
            />
        </Splitter>
    );
}

function getLocalVariables(projectStore: ProjectStore) {
    const editor = projectStore.editorsStore.activeEditor;
    if (editor) {
        const object = editor.object;
        if (object instanceof Page || object instanceof Action) {
            return object.localVariables;
        }
    }
    return undefined;
}

const PROJECT_EXPLORER_GROUPS: IProjectExplorerGroup[] = [
    {
        tabId: LayoutModels.PAGES_TAB_ID,
        title: "Pages",
        icon: PROJECT_EXPLORER_ICONS.pages,
        isAvailable: isNotIEXT,
        render: projectStore => (
            <ListWithWidgetsStructure
                list={
                    <ListNavigation
                        id="pages"
                        navigationObject={projectStore.project.userPages}
                        selectedObject={
                            projectStore.navigationStore.selectedUserPageObject
                        }
                        editable={!projectStore.runtime}
                        externalCollection={project => project.userPages}
                    />
                }
            />
        )
    },
    {
        tabId: LayoutModels.USER_WIDGETS_TAB_ID,
        title: "User Widgets",
        icon: PROJECT_EXPLORER_ICONS.userWidgets,
        isAvailable: isNotIEXT,
        render: projectStore => (
            <ListWithWidgetsStructure
                list={
                    <ListNavigation
                        id="widgets"
                        navigationObject={projectStore.project.userWidgets}
                        selectedObject={
                            projectStore.navigationStore
                                .selectedUserWidgetObject
                        }
                        editable={!projectStore.runtime}
                        externalCollection={project => project.userWidgets}
                    />
                }
            />
        )
    },
    {
        tabId: LayoutModels.ACTIONS_TAB_ID,
        title: "User Actions",
        icon: "material:code",
        isAvailable: isNotIEXT,
        render: projectStore => (
            <ListNavigation
                id="actions"
                navigationObject={projectStore.project.actions}
                selectedObject={
                    projectStore.navigationStore.selectedActionObject
                }
                editable={!projectStore.runtime}
                externalCollection={project => project.actions}
            />
        )
    },
    {
        tabId: LayoutModels.COMPONENTS_PALETTE_TAB_ID,
        title: "Components Palette",
        shortTitle: "Comp. Palette",
        icon: "svg:components",
        isAvailable: isNotIEXT,
        render: () => <ComponentsPalette />
    },
    {
        tabId: LayoutModels.VARIABLES_TAB_ID,
        variablesSubNavigationItem:
            NavigationStore.VARIABLES_SUB_NAVIGATION_ITEM_GLOBAL,
        title: "Global Variables",
        shortTitle: "Global Vars",
        menu: "variables",
        icon: PROJECT_EXPLORER_ICONS.globalVariables,
        isAvailable: isNotIEXT,
        render: projectStore => (
            <ListNavigation
                id="global-variables"
                navigationObject={
                    projectStore.project.variables.globalVariables
                }
                selectedObject={
                    projectStore.navigationStore.selectedGlobalVariableObject
                }
                externalCollection={project =>
                    project.variables?.globalVariables
                }
                getTreeChildren={getGlobalVariableTreeChildren}
            />
        )
    },
    {
        tabId: LayoutModels.VARIABLES_TAB_ID,
        variablesSubNavigationItem:
            NavigationStore.VARIABLES_SUB_NAVIGATION_ITEM_LOCAL,
        title: "Local Variables",
        shortTitle: "Local Vars",
        menu: "variables",
        icon: PROJECT_EXPLORER_ICONS.localVariables,
        isAvailable: hasFlowSupport,
        render: () => <LocalVariables />
    },
    {
        tabId: LayoutModels.VARIABLES_TAB_ID,
        variablesSubNavigationItem:
            NavigationStore.VARIABLES_SUB_NAVIGATION_ITEM_STRUCTS,
        title: "Structures",
        menu: "variables",
        get icon() {
            return Structure.classInfo.icon;
        },
        isAvailable: hasFlowSupport,
        render: projectStore => (
            <ListNavigation
                id="structs"
                navigationObject={projectStore.project.variables.structures}
                selectedObject={
                    projectStore.navigationStore.selectedStructureObject
                }
            />
        )
    },
    {
        tabId: LayoutModels.VARIABLES_TAB_ID,
        variablesSubNavigationItem:
            NavigationStore.VARIABLES_SUB_NAVIGATION_ITEM_ENUMS,
        title: "Enums",
        menu: "variables",
        get icon() {
            return Enum.classInfo.icon;
        },
        isAvailable: isNotIEXT,
        render: projectStore => (
            <ListNavigation
                id="enums"
                navigationObject={projectStore.project.variables.enums}
                selectedObject={projectStore.navigationStore.selectedEnumObject}
            />
        )
    },
    {
        tabId: LayoutModels.VARIABLES_TAB_ID,
        variablesSubNavigationItem:
            NavigationStore.VARIABLES_SUB_NAVIGATION_ITEM_NAMED_EXPRESSIONS,
        title: "Named Expressions",
        shortTitle: "Named Expr.",
        menu: "variables",
        get icon() {
            return NamedExpression.classInfo.icon;
        },
        isAvailable: hasFlowSupport,
        render: projectStore => (
            <ListNavigation
                id="named-expressions"
                navigationObject={
                    projectStore.project.variables.namedExpressions
                }
                selectedObject={
                    projectStore.navigationStore.selectedNamedExpressionObject
                }
            />
        )
    },
    {
        tabId: LayoutModels.STYLES_TAB_ID,
        title: "Styles",
        menu: "resources",
        icon: PROJECT_EXPLORER_ICONS.styles,
        isAvailable: projectStore =>
            projectStore.project.styles != undefined ||
            projectStore.project.lvglStyles != undefined,
        render: () => <StylesTab />
    },
    {
        tabId: LayoutModels.FONTS_TAB_ID,
        title: "Fonts",
        menu: "resources",
        icon: PROJECT_EXPLORER_ICONS.fonts,
        isAvailable: projectStore => projectStore.project.fonts != undefined,
        render: () => <FontsTab />
    },
    {
        tabId: LayoutModels.BITMAPS_TAB_ID,
        title: "Bitmaps",
        menu: "resources",
        icon: PROJECT_EXPLORER_ICONS.bitmaps,
        isAvailable: projectStore => projectStore.project.bitmaps != undefined,
        render: () => <BitmapsTab />
    },
    {
        tabId: LayoutModels.THEMES_TAB_ID,
        title: "Themes",
        menu: "resources",
        icon: PROJECT_EXPLORER_ICONS.themes,
        isAvailable: isNotIEXT,
        render: () => <ThemesSideView />
    },
    {
        tabId: LayoutModels.TEXTS_TAB_ID,
        title: "Texts",
        menu: "resources",
        icon: "svg:language",
        isAvailable: projectStore => projectStore.project.texts != undefined,
        render: () => <TextsTab />
    },
    {
        tabId: LayoutModels.LVGL_GROUPS_TAB_ID,
        title: "Groups",
        menu: "resources",
        icon: "material:view_compact",
        isAvailable: projectStore =>
            projectStore.project.lvglGroups != undefined,
        render: () => <LVGLGroupsTab />
    },
    {
        tabId: LayoutModels.SCPI_TAB_ID,
        title: "SCPI",
        menu: "other",
        icon: PROJECT_EXPLORER_ICONS.scpi,
        isAvailable: projectStore => projectStore.project.scpi != undefined,
        render: () => <ScpiTab />
    },
    {
        tabId: LayoutModels.INSTRUMENT_COMMANDS_TAB_ID,
        title: "Instrument Commands",
        menu: "other",
        icon: "material:dvr",
        isAvailable: projectStore =>
            projectStore.project.instrumentCommands != undefined,
        render: () => <InstrumentCommandsList />
    },
    {
        tabId: LayoutModels.EXTENSION_DEFINITIONS_TAB_ID,
        title: "IEXT",
        menu: "other",
        icon: "material:extension",
        isAvailable: projectStore =>
            projectStore.project.extensionDefinitions != undefined,
        render: () => <ExtensionDefinitionsTab />
    },
    {
        tabId: LayoutModels.CHANGES_TAB_ID,
        title: "Changes",
        menu: "other",
        icon: "svg:changes",
        isAvailable: projectStore => projectStore.project.changes != undefined,
        render: () => <ChangesTab />
    },
    {
        tabId: LayoutModels.BREAKPOINTS_TAB_ID,
        title: "Breakpoints",
        menu: "other",
        icon: "svg:breakpoints_panel",
        isAvailable: hasFlowSupport,
        render: () => <BreakpointsPanel />
    }
];

// groups available in the project
export function getProjectExplorerGroups(projectStore: ProjectStore) {
    return PROJECT_EXPLORER_GROUPS.filter(group =>
        group.isAvailable(projectStore)
    );
}

export const selectProjectExplorerGroup = action(
    (navigationStore: NavigationStore, group: IProjectExplorerGroup) => {
        navigationStore.projectExplorerSelectedGroup = group.tabId;

        if (group.variablesSubNavigationItem) {
            navigationStore.subnavigationSelectedItems[
                NavigationStore.VARIABLES_SUB_NAVIGATION_ID
            ] = group.variablesSubNavigationItem;
        }
    }
);

function getGroupKey(group: IProjectExplorerGroup) {
    return group.tabId + "/" + (group.variablesSubNavigationItem ?? "");
}

function GroupIcon({ group }: { group: IProjectExplorerGroup }) {
    return (
        <span className="EezStudio_ProjectExplorer_GroupIcon">
            <Icon icon={group.icon} size={20} />
        </span>
    );
}

////////////////////////////////////////////////////////////////////////////////

// Vertical navigation on the left of the Project Explorer which selects the
// group, like the sections navigation in the instrument window. Related groups
// are separated from the others.
const ProjectExplorerNavigation = observer(
    class ProjectExplorerNavigation extends React.Component<{
        groups: IProjectExplorerGroup[];
        selectedGroup: IProjectExplorerGroup | undefined;
        onSelectGroup: (group: IProjectExplorerGroup) => void;
    }> {
        divRef = React.createRef<HTMLDivElement>();

        getItemElements() {
            return Array.from(
                this.divRef.current?.querySelectorAll<HTMLElement>(
                    ".EezStudio_ProjectExplorer_NavigationItem"
                ) ?? []
            );
        }

        // The group can be selected from elsewhere, for example from the
        // Command Palette, and there are more groups than fit into the height
        // of the Project Explorer. Scrolled here, not with scrollIntoView,
        // because that would also scroll the ancestors with hidden overflow.
        scrollSelectedItemIntoView() {
            const div = this.divRef.current;
            const item = this.getItemElements().find(item =>
                item.classList.contains("selected")
            );
            if (!div || !item) {
                return;
            }

            const MARGIN = 4;
            const top = item.offsetTop - MARGIN;
            const bottom = item.offsetTop + item.offsetHeight + MARGIN;
            if (top < div.scrollTop) {
                div.scrollTop = top;
            } else if (bottom > div.scrollTop + div.clientHeight) {
                div.scrollTop = bottom - div.clientHeight;
            }
        }

        componentDidMount() {
            this.scrollSelectedItemIntoView();
        }

        componentDidUpdate(prevProps: {
            selectedGroup: IProjectExplorerGroup | undefined;
        }) {
            if (prevProps.selectedGroup != this.props.selectedGroup) {
                this.scrollSelectedItemIntoView();
            }
        }

        // arrow keys, Home and End select the previous, next, first and last
        // group
        onKeyDown = (event: React.KeyboardEvent) => {
            const { groups, selectedGroup } = this.props;

            let i = selectedGroup ? groups.indexOf(selectedGroup) : -1;
            if (event.key == "ArrowUp") {
                i = Math.max(i - 1, 0);
            } else if (event.key == "ArrowDown") {
                i = Math.min(i + 1, groups.length - 1);
            } else if (event.key == "Home") {
                i = 0;
            } else if (event.key == "End") {
                i = groups.length - 1;
            } else {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            if (groups[i] != selectedGroup) {
                this.props.onSelectGroup(groups[i]);
            }
            this.getItemElements()[i]?.focus();
        };

        render() {
            const { groups, selectedGroup, onSelectGroup } = this.props;

            return (
                <div
                    ref={this.divRef}
                    className="EezStudio_ProjectExplorer_Navigation"
                    role="tablist"
                    aria-orientation="vertical"
                    onKeyDown={this.onKeyDown}
                >
                    {groups.map((group, i) => {
                        const selected = group == selectedGroup;
                        return (
                            <React.Fragment key={getGroupKey(group)}>
                                {i > 0 && group.menu != groups[i - 1].menu && (
                                    <div
                                        className="EezStudio_ProjectExplorer_NavigationDivider"
                                        aria-hidden="true"
                                    />
                                )}
                                <button
                                    type="button"
                                    className={classNames(
                                        "EezStudio_ProjectExplorer_NavigationItem",
                                        { selected }
                                    )}
                                    role="tab"
                                    aria-selected={selected}
                                    // only the selected group is in the tab
                                    // order, the arrow keys move between groups
                                    tabIndex={selected ? 0 : -1}
                                    title={group.title}
                                    onClick={() => onSelectGroup(group)}
                                >
                                    <GroupIcon group={group} />
                                    <span className="EezStudio_ProjectExplorer_NavigationItemTitle">
                                        {group.shortTitle ?? group.title}
                                    </span>
                                </button>
                            </React.Fragment>
                        );
                    })}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const LocalVariables = observer(
    class LocalVariables extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        render() {
            const localVariables = getLocalVariables(this.context);
            if (!localVariables) {
                return (
                    <div className="EezStudio_ProjectExplorer_Message">
                        Open a page or an action to see its local variables.
                    </div>
                );
            }

            return (
                <ListNavigation
                    id="local-variables"
                    navigationObject={localVariables}
                    selectedObject={
                        this.context.navigationStore.selectedLocalVariable
                    }
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const ProjectExplorer = observer(
    class ProjectExplorer extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        constructor(props: {}) {
            super(props);

            makeObservable(this, {
                groups: computed,
                selectedGroup: computed,
                onSelectGroup: action.bound
            });
        }

        get groups() {
            return getProjectExplorerGroups(this.context);
        }

        get selectedGroup(): IProjectExplorerGroup | undefined {
            const navigationStore = this.context.navigationStore;

            const groups = this.groups.filter(
                group =>
                    group.tabId == navigationStore.projectExplorerSelectedGroup
            );

            if (groups.length > 1) {
                // one of the variables groups
                const subNavigationItem =
                    navigationStore.subnavigationSelectedItems[
                        NavigationStore.VARIABLES_SUB_NAVIGATION_ID
                    ];
                return (
                    groups.find(
                        group =>
                            group.variablesSubNavigationItem ==
                            subNavigationItem
                    ) ?? groups[0]
                );
            }

            return groups.length == 1 ? groups[0] : this.groups[0];
        }

        onSelectGroup(group: IProjectExplorerGroup) {
            selectProjectExplorerGroup(this.context.navigationStore, group);
        }

        render() {
            const selectedGroup = this.selectedGroup;

            return (
                <div className="EezStudio_ProjectExplorer">
                    <ProjectExplorerNavigation
                        groups={this.groups}
                        selectedGroup={selectedGroup}
                        onSelectGroup={this.onSelectGroup}
                    />
                    <div className="EezStudio_ProjectExplorer_Body">
                        {selectedGroup && (
                            <React.Fragment key={getGroupKey(selectedGroup)}>
                                {selectedGroup.render(this.context)}
                            </React.Fragment>
                        )}
                    </div>
                </div>
            );
        }
    }
);
