import React from "react";
import { action, computed, makeObservable } from "mobx";
import { observer } from "mobx-react";
import { ButtonAction, IconAction } from "eez-studio-ui/action";
import type {
    BuildConfiguration,
    Project
} from "project-editor/project/project";
import { ProjectContext } from "project-editor/project/context";
import {
    getChildren,
    getObjectIcon,
    objectToString,
    type ProjectStore
} from "project-editor/store";
import { RenderVariableStatus } from "project-editor/features/variable/global-variable-status";
import { RuntimeType } from "project-editor/project/project-type-traits";
import { TOOLBAR_ICONS } from "project-editor/ui-components/icons";
import { getEditorComponent } from "./EditorComponentFactory";
import { getId, type IEezObject } from "project-editor/core/object";
import type { IObjectVariableValue } from "eez-studio-types";
import { getObjectVariableTypeFromType } from "project-editor/features/variable/value-type";
import {
    isScrapbookItemFilePath,
    showScrapbookManager,
    model as scrapbookModel
} from "project-editor/store/scrapbook";
import { dockerBuildState } from "project-editor/lvgl/docker-build/docker-build-state";
import { ProjectType } from "project-editor/core/object";
import { showExportedItemsDialog } from "./ExportedItemsDialog";

// one size for all the icons of the toolbar, smaller for the icons of the
// buttons with a text after the icon (Edit, Run, Debug, Full sim, Check and
// Build)
const TOOLBAR_ICON_SIZE = 22;
const TEXT_BUTTON_ICON_SIZE = 20;

////////////////////////////////////////////////////////////////////////////////

export const Toolbar = observer(
    class Toolbar extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        get globalVariableStatuses() {
            let globalVariablesStatus: React.ReactNode[] = [];

            for (const variable of this.context.project.allGlobalVariables) {
                const objectVariableType = getObjectVariableTypeFromType(
                    this.context,
                    variable.type
                );
                if (objectVariableType) {
                    let objectVariableValue: IObjectVariableValue | undefined =
                        this.context.dataContext.get(variable.fullName);

                    if (objectVariableValue) {
                        const managedValue = objectVariableType.getValue
                            ? objectVariableType.getValue(objectVariableValue)
                            : undefined;
                        if (managedValue) {
                            objectVariableValue = managedValue;
                        }
                    }

                    globalVariablesStatus.push(
                        <RenderVariableStatus
                            key={variable.fullName}
                            variable={variable}
                            value={objectVariableValue}
                            onClick={async () => {
                                if (objectVariableType.editConstructorParams) {
                                    const constructorParams =
                                        await objectVariableType.editConstructorParams(
                                            variable,
                                            objectVariableValue?.constructorParams ||
                                                objectVariableValue,
                                            true
                                        );
                                    if (constructorParams !== undefined) {
                                        this.context.runtime!.setObjectVariableValue(
                                            variable.fullName,
                                            objectVariableType.createValue(
                                                constructorParams,
                                                true
                                            )
                                        );
                                    }
                                }
                            }}
                        />
                    );
                }
            }

            return globalVariablesStatus;
        }

        render() {
            // in the Full simulator mode only the modes (there are no layout models
            // in the run tab)
            const isFullSimulatorMode =
                this.context.layoutModels?.isDockerSimulatorMode;

            const showEditorButtons =
                this.context.context.type != "run-tab" &&
                !this.context.project._isDashboardBuild &&
                !(
                    this.context.runtime &&
                    !this.context.runtime.isDebuggerActive
                ) &&
                !isFullSimulatorMode;

            const showRunEditSwitchControls =
                this.context.context.type != "run-tab" &&
                !this.context.project._isDashboardBuild &&
                this.context.projectTypeTraits.runtimeType != RuntimeType.NONE;

            const globalVariablesStatuses =
                this.context.runtime && !isFullSimulatorMode
                    ? this.globalVariableStatuses
                    : [];

            if (
                !showEditorButtons &&
                !showRunEditSwitchControls &&
                globalVariablesStatuses.length == 0
            ) {
                return null;
            }

            return (
                <nav className="navbar justify-content-between EezStudio_ProjectEditor_ToolbarNav">
                    {showEditorButtons ? <EditorButtons /> : <div />}

                    {showRunEditSwitchControls ? (
                        <RunEditSwitchControls />
                    ) : (
                        <div />
                    )}

                    <div className="EezStudio_ProjectEditor_ToolbarNav_FlowRuntimeControls">
                        {showEditorButtons && <CheckAndBuildButtons />}
                        {globalVariablesStatuses}
                    </div>
                </nav>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// the outline icon of the toolbar for the features which have one, the
// object icon for the others
function getFeatureItemIcon(project: Project, featureItem: IEezObject) {
    if (featureItem == project.settings) {
        return TOOLBAR_ICONS.settings;
    }
    if (featureItem == project.readme) {
        return TOOLBAR_ICONS.readme;
    }
    if (featureItem == project.shortcuts) {
        return TOOLBAR_ICONS.shortcuts;
    }
    return getObjectIcon(featureItem);
}

// project features with an editor (Settings, Readme, ...), shown as toolbar
// buttons, which are not shown in the project explorer
export function getProjectFeatureItems(projectStore: ProjectStore) {
    const project = projectStore.project;

    let featureItems = getChildren(project).filter(
        object =>
            getObjectIcon(object) &&
            getEditorComponent(object, undefined) &&
            !(
                object == project.userPages ||
                object == project.userWidgets ||
                object == project.actions ||
                object == project.variables ||
                object == project.styles ||
                object == project.lvglStyles ||
                object == project.fonts ||
                object == project.bitmaps ||
                object == project.texts ||
                object == project.scpi ||
                object == project.extensionDefinitions ||
                object == project.changes
            )
    );

    // push Settings to the end
    const settingsIndex = featureItems.findIndex(
        item => item == project.settings
    );
    if (settingsIndex != -1) {
        featureItems.splice(settingsIndex, 1);
        featureItems.push(project.settings);
    }

    return featureItems;
}

////////////////////////////////////////////////////////////////////////////////

const EditorButtons = observer(
    class EditorButtons extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                featureItems: computed
            });
        }

        get isBuildConfigurationSelectorVisible() {
            return false;
        }

        onSelectedBuildConfigurationChange(event: any) {
            this.context.uiStateStore.setSelectedBuildConfiguration(
                event.target.value
            );
        }

        get featureItems() {
            if (this.context.runtime) {
                return undefined;
            }

            return getProjectFeatureItems(this.context);
        }

        render() {
            let configurations =
                this.context.project.settings.build.configurations.map(
                    (item: BuildConfiguration) => {
                        return (
                            <option key={item.name} value={item.name}>
                                {objectToString(item)}
                            </option>
                        );
                    }
                );

            return (
                <div className="EezStudio_ProjectEditor_ToolbarNav_EditorButtons">
                    {!this.context.runtime && (
                        <div className="btn-group" role="group">
                            <IconAction
                                iconSize={TOOLBAR_ICON_SIZE}
                                title="Save"
                                icon={TOOLBAR_ICONS.save}
                                onClick={() => this.context.save()}
                                enabled={this.context.isModified}
                            />
                        </div>
                    )}

                    {!this.context.runtime && (
                        <>
                            <div className="btn-group" role="group">
                                <IconAction
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    title={
                                        this.context.undoManager.canUndo
                                            ? `Undo "${this.context.undoManager.undoDescription}"`
                                            : ""
                                    }
                                    icon={TOOLBAR_ICONS.undo}
                                    onClick={() =>
                                        this.context.undoManager.undo()
                                    }
                                    enabled={this.context.undoManager.canUndo}
                                />
                                <IconAction
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    title={
                                        this.context.undoManager.canRedo
                                            ? `Redo "${this.context.undoManager.redoDescription}"`
                                            : ""
                                    }
                                    icon={TOOLBAR_ICONS.redo}
                                    onClick={() =>
                                        this.context.undoManager.redo()
                                    }
                                    enabled={this.context.undoManager.canRedo}
                                />
                            </div>

                            <div className="btn-group" role="group">
                                {false && (
                                    <IconAction
                                        title="Cut"
                                        icon={TOOLBAR_ICONS.cut}
                                        iconSize={TOOLBAR_ICON_SIZE}
                                        onClick={this.context.cut}
                                        enabled={this.context.canCut}
                                    />
                                )}
                                <IconAction
                                    title="Copy"
                                    icon={TOOLBAR_ICONS.copy}
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    onClick={this.context.copy}
                                    enabled={this.context.canCopy}
                                />
                                <IconAction
                                    title="Paste"
                                    icon={TOOLBAR_ICONS.paste}
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    onClick={this.context.paste}
                                    enabled={this.context.canPaste}
                                />
                            </div>
                            <div className="btn-group" role="group">
                                <IconAction
                                    title="Scrapbook"
                                    icon={TOOLBAR_ICONS.scrapbook}
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    onClick={() => showScrapbookManager()}
                                    selected={scrapbookModel.isVisible}
                                />
                            </div>
                        </>
                    )}

                    {!this.context.runtime &&
                        this.isBuildConfigurationSelectorVisible && (
                            <div className="btn-group">
                                <select
                                    title="Configuration"
                                    id="btn-toolbar-configuration"
                                    className="form-select"
                                    value={
                                        this.context.uiStateStore
                                            .selectedBuildConfiguration
                                    }
                                    onChange={this.onSelectedBuildConfigurationChange.bind(
                                        this
                                    )}
                                >
                                    {configurations}
                                </select>
                            </div>
                        )}

                    {!this.context.runtime &&
                        this.context.project.settings.general.projectType ==
                            ProjectType.FIRMWARE &&
                        this.context.project.exportsObjects && (
                            <div className="btn-group" role="group">
                                <IconAction
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    title="Exported Items"
                                    icon={TOOLBAR_ICONS.exportedItems}
                                    onClick={() =>
                                        showExportedItemsDialog(this.context)
                                    }
                                    enabled={this.context.project._fullyLoaded}
                                />
                            </div>
                        )}

                    {this.context.projectTypeTraits.isBB3Script &&
                        this.context.project.bb3Script && (
                            <div className="btn-group" role="group">
                                <IconAction
                                    title="Run Script"
                                    icon={TOOLBAR_ICONS.run}
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    onClick={() =>
                                        this.context.project.bb3Script.runScript()
                                    }
                                    enabled={this.context.project._fullyLoaded}
                                />
                            </div>
                        )}

                    {this.context.projectTypeTraits.isResource &&
                        this.context.project.micropython && (
                            <div className="btn-group" role="group">
                                <IconAction
                                    title="Run MicroPython Script"
                                    icon={TOOLBAR_ICONS.run}
                                    iconSize={TOOLBAR_ICON_SIZE}
                                    onClick={() =>
                                        this.context.project.micropython.runScript()
                                    }
                                    enabled={this.context.project._fullyLoaded}
                                />
                            </div>
                        )}

                    {!this.context.runtime &&
                        this.context.project.texts?.languages.length > 0 && (
                            <div className="btn-group" role="group">
                                <SelectLanguage />
                            </div>
                        )}

                    {this.featureItems && (
                        <div className="btn-group" role="group">
                            {this.featureItems.map(featureItem => {
                                const title = objectToString(featureItem);

                                let icon = getFeatureItemIcon(
                                    this.context.project,
                                    featureItem
                                );

                                const editorComponent = getEditorComponent(
                                    featureItem,
                                    undefined
                                )!;

                                const onClick = action(() => {
                                    if (editorComponent) {
                                        this.context.editorsStore.openEditor(
                                            editorComponent.object,
                                            editorComponent.subObject
                                        );
                                    }
                                });

                                const isActive =
                                    editorComponent &&
                                    this.context.editorsStore.activeEditor &&
                                    this.context.editorsStore.getEditorByObject(
                                        editorComponent.object
                                    ) == this.context.editorsStore.activeEditor;

                                return (
                                    <IconAction
                                        iconSize={TOOLBAR_ICON_SIZE}
                                        key={getId(featureItem)}
                                        title={title}
                                        icon={icon}
                                        onClick={onClick}
                                        enabled={!isActive}
                                    />
                                );
                            })}
                        </div>
                    )}
                </div>
            );
        }
    }
);

// on the right side of the toolbar: Check outlined, Build in the primary color
// (or Export, if the dashboard is a standalone application)
const CheckAndBuildButtons = observer(
    class CheckAndBuildButtons extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        render() {
            if (this.context.runtime) {
                return null;
            }

            const isStandaloneApp =
                this.context.projectTypeTraits.isDashboard &&
                this.context.project.settings.build.standaloneApp;

            return (
                <div className="EezStudio_ProjectEditor_ToolbarNav_CheckAndBuildButtons">
                    {!this.context.projectTypeTraits.isDashboard && (
                        <ButtonAction
                            className="EezStudio_ProjectEditor_CheckButton"
                            text="Check"
                            title="Check the project"
                            icon={TOOLBAR_ICONS.check}
                            iconSize={TEXT_BUTTON_ICON_SIZE}
                            onClick={() => this.context.check()}
                            enabled={this.context.project._fullyLoaded}
                        />
                    )}
                    {!(
                        this.context.filePath &&
                        isScrapbookItemFilePath(this.context.filePath)
                    ) && (
                        <ButtonAction
                            className="EezStudio_ProjectEditor_BuildButton"
                            text={isStandaloneApp ? "Export" : "Build"}
                            title={
                                isStandaloneApp
                                    ? "Export the standalone application"
                                    : "Build the project"
                            }
                            icon={
                                isStandaloneApp
                                    ? "material:exit_to_app"
                                    : TOOLBAR_ICONS.build
                            }
                            iconSize={TEXT_BUTTON_ICON_SIZE}
                            onClick={() =>
                                isStandaloneApp
                                    ? this.context.exportStandaloneApp()
                                    : this.context.build()
                            }
                            enabled={this.context.project._fullyLoaded}
                        />
                    )}
                </div>
            );
        }
    }
);

const SelectLanguage = observer(
    class SelectLanguage extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        render() {
            return (
                <select
                    className="form-select"
                    value={
                        this.context.uiStateStore.selectedLanguage.languageID
                    }
                    onChange={action(
                        (event: React.ChangeEvent<HTMLSelectElement>) =>
                            (this.context.uiStateStore.selectedLanguageID =
                                event.currentTarget.value)
                    )}
                    style={{ width: "fit-content" }}
                >
                    {this.context.project.texts.languages.map(language => (
                        <option
                            key={language.languageID}
                            value={language.languageID}
                        >
                            {language.languageID}
                        </option>
                    ))}
                </select>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const RunEditSwitchControls = observer(
    class RunEditSwitchControls extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        get showFullSimulatorButton() {
            const projectStore = this.context;
            return (
                projectStore.projectTypeTraits.isLVGL &&
                projectStore.project.settings.build.useDockerDesktop
            );
        }

        get isFullSimulatorMode() {
            return this.context.layoutModels?.isDockerSimulatorMode;
        }

        get isFullSimulatorBuilding() {
            const previewStore = dockerBuildState.getProjectState(
                this.context.filePath
            );
            return previewStore.state === "building";
        }

        render() {
            const iconSize = TEXT_BUTTON_ICON_SIZE;
            return (
                <div
                    className="EezStudio_ProjectEditor_ToolbarNav_RunEditSwitchControls"
                    role="group"
                    aria-label="Mode"
                >
                    <ButtonAction
                        text="Edit"
                        title="Enter edit mode (Shift+F5)"
                        icon={TOOLBAR_ICONS.edit}
                        iconSize={iconSize}
                        onClick={this.context.onSetEditorMode}
                        selected={
                            !this.context.runtime && !this.isFullSimulatorMode
                        }
                    />

                    <ButtonAction
                        text="Run"
                        title="Enter run mode (F5)"
                        icon={TOOLBAR_ICONS.run}
                        iconSize={iconSize}
                        onClick={this.context.onSetRuntimeMode}
                        selected={
                            this.context.runtime &&
                            !this.context.runtime.isDebuggerActive &&
                            !this.isFullSimulatorMode
                        }
                    />

                    <ButtonAction
                        text="Debug"
                        title="Enter debug mode (Ctrl+F5)"
                        icon={TOOLBAR_ICONS.debug}
                        iconSize={iconSize}
                        onClick={this.context.onSetDebuggerMode}
                        selected={
                            this.context.runtime &&
                            this.context.runtime.isDebuggerActive &&
                            !this.isFullSimulatorMode
                        }
                        attention={
                            !!(
                                this.context.runtime &&
                                this.context.runtime.error
                            )
                        }
                    />

                    {this.showFullSimulatorButton && (
                        <ButtonAction
                            text="Full sim"
                            title="Run in Full Simulator (F7)"
                            icon={TOOLBAR_ICONS.fullSimulator}
                            iconSize={iconSize}
                            onClick={this.context.onSetFullSimulatorMode}
                            selected={this.isFullSimulatorMode}
                            loader={this.isFullSimulatorBuilding}
                        />
                    )}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////
