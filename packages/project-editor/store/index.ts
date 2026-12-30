import { ipcRenderer } from "electron";
import { dialog, getCurrentWindow } from "@electron/remote";
import path from "path";
import fs from "fs";
import mobx, { toJS } from "mobx";
import {
    makeObservable,
    observable,
    computed,
    action,
    autorun,
    runInAction
} from "mobx";
import type * as MousetrapModule from "mousetrap";
import update, { Spec } from "immutability-helper";

import { isArray } from "eez-studio-shared/util";
import { confirmSave } from "eez-studio-shared/util-renderer";

import * as notification from "eez-studio-ui/notification";

import {
    IEezObject,
    PropertyType,
    getParent,
    getKey,
    isEezObject,
    EezObject,
    PropertyInfo,
    setParent,
    setKey,
    getPropertyInfo,
    setPropertyInfo,
    MessageType
} from "project-editor/core/object";
import { CurrentSearch, startNewSearch } from "project-editor/core/search";

import type { DataContext } from "project-editor/features/variable/variable";

import type { RuntimeBase } from "project-editor/flow/runtime/runtime";

import { ProjectEditor } from "project-editor/project-editor-interface";

import type {
    ExtensionDirective,
    Project
} from "project-editor/project/project";

import {
    findPropertyByNameInObject,
    getClassInfo,
    getObjectFromPath,
    getObjectFromStringPath,
    objectToString
} from "project-editor/store/helper";

import { NavigationStore } from "project-editor/store/navigation";
import { EditorsStore } from "project-editor/store/editor";
import { LayoutModels } from "project-editor/store/layout-models";
import { UIStateStore } from "project-editor/store/ui-state";
import { FontsCacheStore } from "project-editor/store/fonts-cache";
import { RuntimeSettings } from "project-editor/store/runtime-settings";
import { UndoManager } from "project-editor/store/undo-manager";
import { OutputSections, Section } from "project-editor/store/output-sections";
import {
    createObject,
    loadProject,
    objectToJson
} from "project-editor/store/serialization";
import { TypesStore } from "project-editor/store//types";

import {
    addObject,
    deleteObject,
    deleteObjects,
    updateObject
} from "project-editor/store/commands";

import {
    canPasteWithDependencies,
    objectsToClipboardData
} from "project-editor/store/clipboard";
import { RuntimeType } from "project-editor/project/project-type-traits";
import { IExtension } from "eez-studio-shared/extensions/extension";
import {
    extensions,
    installExtension
} from "eez-studio-shared/extensions/extensions";
import type { InstrumentObject } from "instrument/instrument-object";

import { LVGLIdentifiers } from "project-editor/lvgl/identifiers";
import { OpenProjectsManager } from "project-editor/store/open-projects-manager";
import { ActionComponent } from "project-editor/flow/component";
import {
    AssetsMap,
    IActionComponentDefinition,
    IObjectVariableType
} from "eez-studio-types";
import {
    createObjectVariableType,
    objectVariableTypes
} from "project-editor/features/variable/value-type";
import { showGenericDialog } from "eez-studio-ui/generic-dialog";
import { validators } from "eez-studio-shared/validation";
import { isValidUrl } from "project-editor/core/util";
import {
    getScrapbookItemTabTitle,
    isScrapbookItemFilePath,
    setScrapbookItemEezProject
} from "./scrapbook";
import { confirm } from "eez-studio-ui/dialog-electron";

////////////////////////////////////////////////////////////////////////////////

export * from "project-editor/store/helper";
export * from "project-editor/store/navigation";
export * from "project-editor/store/editor";
export * from "project-editor/store/layout-models";
export * from "project-editor/store/undo-manager";
export * from "project-editor/store/output-sections";
export * from "project-editor/store/commands";
export * from "project-editor/store/serialization";
export * from "project-editor/store/clipboard";

////////////////////////////////////////////////////////////////////////////////

interface ExtensionContent {
    extensionName: string;

    actionComponentClasses: {
        className: string;
        actionComponentClass: typeof ActionComponent;
    }[];

    objectVariableTypes: {
        name: string;
        type: IObjectVariableType;
    }[];
}

type ProjectStoreContext =
    | { type: "read-only" }
    | { type: "project-editor" }
    | { type: "run-tab" }
    | {
          type: "run-embedded";
          parentProjectStore: ProjectStore;
          dashboardPath: string;
      }
    | { type: "instrument-dashboard"; instrument: InstrumentObject }
    | { type: "standalone" };

export class ProjectStore {
    project: Project;

    undoManager: UndoManager;
    navigationStore: NavigationStore;
    layoutModels: LayoutModels;
    editorModeEditorsStore: EditorsStore;
    runtimeModeEditorsStore: EditorsStore;
    uiStateStore: UIStateStore;

    fontsCacheStore: FontsCacheStore;

    runtimeSettings = new RuntimeSettings(this);
    outputSectionsStore = new OutputSections(this);
    typesStore = new TypesStore(this);
    lvglIdentifiers = new LVGLIdentifiers(this);
    openProjectsManager = new OpenProjectsManager(this);

    runtime: RuntimeBase | undefined;

    savedRevision: symbol;
    lastRevision: symbol;
    lastRevisionStable: symbol;

    lastSuccessfulBuildRevision: symbol | undefined;

    filePath: string | undefined;
    backgroundCheckEnabled = true;

    dataContext: DataContext;

    currentSearch: CurrentSearch;

    // weak, so temporary objects (search and check value objects,
    // parsed clipboard data, ...) can be garbage collected
    objects = new Map<string, WeakRef<IEezObject>>();
    objectsFinalizationRegistry = new FinalizationRegistry<string>(id =>
        this.objects.delete(id)
    );
    lastChildId = 0;

    dispose1: mobx.IReactionDisposer;
    dispose2: mobx.IReactionDisposer;
    dispose3: mobx.IReactionDisposer;
    dispose4: mobx.IReactionDisposer;
    dispose5: mobx.IReactionDisposer;

    missingExtensionsResolved: boolean = false;

    extensionNames: string[];
    objectVariableTypes = new Map<string, IObjectVariableType>();
    importedActionComponentClasses = new Map<string, typeof ActionComponent>();

    objectCollapsedStore = observable.box<
        { object: IEezObject; collapsed: Set<IEezObject> }[]
    >([]);

    get editorsStore() {
        return this.runtime
            ? this.runtimeModeEditorsStore
            : this.editorModeEditorsStore;
    }

    get projectTypeTraits() {
        return this.project.projectTypeTraits;
    }

    static create(context: ProjectStoreContext) {
        return new ProjectStore(context);
    }

    constructor(public context: ProjectStoreContext) {
        if (this.context.type == "project-editor") {
            this.savedRevision =
                this.lastRevision =
                this.lastRevisionStable =
                    Symbol();
            this.undoManager = new UndoManager(this);
            this.navigationStore = new NavigationStore(this);

            this.layoutModels = new LayoutModels(this);
            this.editorModeEditorsStore = new EditorsStore(
                this,
                () => this.layoutModels.rootEditorModel,
                LayoutModels.EDITOR_MODE_EDITORS_TABSET_ID
            );
            this.runtimeModeEditorsStore = new EditorsStore(
                this,
                () => this.layoutModels.rootRuntime,
                LayoutModels.RUNTIME_MODE_EDITORS_TABSET_ID
            );

            this.uiStateStore = new UIStateStore(this);

            this.fontsCacheStore = new FontsCacheStore(this);
        }

        makeObservable<ProjectStore>(this, {
            runtime: observable,
            project: observable,
            filePath: observable,
            backgroundCheckEnabled: observable,
            selectedBuildConfiguration: computed,
            masterProjectEnabled: computed,
            masterProject: computed,
            savedRevision: observable,
            lastRevision: observable,
            lastRevisionStable: observable,
            lastSuccessfulBuildRevision: observable,
            isModified: computed,
            setModified: action,
            updateLastRevisionStable: action,
            setProject: action,
            setEditorMode: action,
            onSetEditorMode: action,
            missingExtensionsResolved: observable
        });

        this.currentSearch = new ProjectEditor.documentSearch.CurrentSearch(
            this
        );
    }

    mount() {
        if (this.context.type == "project-editor") {
            this.dispose1 = autorun(
                () => {
                    this.updateProjectWindowState();
                },
                {
                    delay: 100
                }
            );
        }

        if (this.context.type == "project-editor") {
            this.dispose2 = autorun(
                () => {
                    if (this.filePath) {
                        this.updateMruFilePath();
                    }
                },
                {
                    delay: 100
                }
            );
        }
    }

    onActivate() {
        ProjectEditor.setPropertiesDialogProjectActive?.(this, true);

        const Mousetrap = require("mousetrap") as typeof MousetrapModule;

        Mousetrap.reset();

        Mousetrap.bind("f5", () => {
            if (
                !this.project._isDashboardBuild &&
                this.projectTypeTraits.runtimeType != RuntimeType.NONE
            ) {
                if (this.runtime) {
                    if (this.runtime.isDebuggerActive) {
                        if (this.runtime.isPaused) {
                            this.runtime.resume();
                        } else {
                            this.onSetRuntimeMode();
                        }
                        return false;
                    }
                } else {
                    this.onSetRuntimeMode();
                    return false;
                }
            }
            return true;
        });

        Mousetrap.bind("shift+f5", () => {
            if (this.runtime) {
                this.onSetEditorMode();
                return false;
            }
            return true;
        });

        Mousetrap.bind("ctrl+f5", () => {
            if (
                !this.project._isDashboardBuild &&
                this.projectTypeTraits.runtimeType != RuntimeType.NONE
            ) {
                if (!this.runtime || !this.runtime.isDebuggerActive) {
                    this.onSetDebuggerMode();
                    return false;
                }
            }
            return true;
        });

        Mousetrap.bind("f6", () => {
            if (
                this.runtime &&
                this.runtime.isDebuggerActive &&
                !this.runtime.isPaused
            ) {
                this.runtime.pause();
                return false;
            }
            return true;
        });

        Mousetrap.bind("f10", () => {
            if (
                this.runtime &&
                this.runtime.isDebuggerActive &&
                this.runtime.isPaused
            ) {
                this.runtime.runSingleStep("step-over");
                return false;
            }
            return true;
        });

        Mousetrap.bind("f11", () => {
            if (
                this.runtime &&
                this.runtime.isDebuggerActive &&
                this.runtime.isPaused
            ) {
                this.runtime.runSingleStep("step-into");
                return false;
            }
            return true;
        });

        Mousetrap.bind("shift+f11", () => {
            if (
                this.runtime &&
                this.runtime.isDebuggerActive &&
                this.runtime.isPaused
            ) {
                this.runtime.runSingleStep("step-out");
                return false;
            }
            return true;
        });

        // F7 - Full Simulator mode (for LVGL projects with Docker Desktop enabled)
        Mousetrap.bind("f7", () => {
            if (
                this.projectTypeTraits.isLVGL &&
                this.project.settings.build.useDockerDesktop
            ) {
                if (this.layoutModels.isDockerSimulatorMode) {
                    this.onSetEditorMode();
                } else {
                    this.onSetFullSimulatorMode();
                }
                return false;
            }
            return true;
        });
    }

    onDeactivate() {
        ProjectEditor.setPropertiesDialogProjectActive?.(this, false);

        const Mousetrap = require("mousetrap") as typeof MousetrapModule;

        Mousetrap.reset();
    }

    unmount() {
        this.project?.settings.general.imports.forEach(importDirective => {
            if (
                importDirective.project &&
                importDirective.project._store != this
            ) {
                importDirective.project._store.unmount();
            }
        });

        ProjectEditor.closePropertiesDialog?.(this);

        this.editorsStore?.unmount();
        this.uiStateStore?.unmount();
        this.navigationStore?.unmount();
        this.layoutModels?.unmount();

        this.project?.lvglStyles?.disposeLvglRuntime();

        if (this.dispose1) {
            this.dispose1();
        }
        if (this.dispose2) {
            this.dispose2();
        }
        if (this.dispose3) {
            this.dispose3();
        }
        if (this.dispose4) {
            this.dispose4();
        }
        if (this.dispose5) {
            this.dispose5();
        }

        this.openProjectsManager.unmount();

        if (this.changingRuntimeMode) {
            clearTimeout(this.changingRuntimeMode);
        }

        // Stop Docker simulator and reset state when project is closed
        // (no project if loading it failed)
        if (this.project?.projectTypeTraits.isLVGL) {
            const projectPath = this.filePath;
            import("project-editor/lvgl/docker-build/build-manager").then(
                async ({ dockerBuildManager }) => {
                    await dockerBuildManager.stopFullSimulator(projectPath);
                    dockerBuildManager.resetSimulatorState(projectPath);
                }
            );
        }
    }

    startSearch() {
        startNewSearch(this, {
            type: "pattern",
            pattern: this.uiStateStore.searchPattern,
            matchCase: this.uiStateStore.searchMatchCase,
            matchWholeWord: this.uiStateStore.searchMatchWholeWord,
            replace: this.uiStateStore.replaceEnabled
                ? this.uiStateStore.replaceText
                : undefined,
            searchCallback: message => {
                if (message.type == "clear") {
                    this.outputSectionsStore.clear(Section.SEARCH);
                } else if (message.type == "start") {
                    this.outputSectionsStore.setLoading(Section.SEARCH, true);
                } else if (message.type == "value") {
                    this.outputSectionsStore.writeAsTree(
                        Section.SEARCH,
                        MessageType.SEARCH_RESULT,
                        objectToString(message.valueObject),
                        message.valueObject
                    );
                } else if (message.type == "finish") {
                    this.outputSectionsStore.setLoading(Section.SEARCH, false);
                }

                return true;
            }
        });
    }

    findAllReferences(object: IEezObject) {
        startNewSearch(this, {
            type: "object",
            object,
            searchCallback: message => {
                if (message.type == "clear") {
                    this.outputSectionsStore.clear(Section.REFERENCES);
                } else if (message.type == "start") {
                    this.layoutModels.selectTab(
                        this.layoutModels.root,
                        LayoutModels.REFERENCES_TAB_ID
                    );
                    this.outputSectionsStore.setLoading(
                        Section.REFERENCES,
                        true
                    );
                } else if (message.type == "value") {
                    this.outputSectionsStore.writeAsTree(
                        Section.REFERENCES,
                        MessageType.SEARCH_RESULT,
                        objectToString(message.valueObject),
                        message.valueObject
                    );
                } else if (message.type == "finish") {
                    this.outputSectionsStore.setLoading(
                        Section.REFERENCES,
                        false
                    );
                }

                return true;
            }
        });
    }

    findUnusedObjects() {
        startNewSearch(this, {
            type: "unused",
            searchCallback: message => {
                if (message.type == "clear") {
                    this.outputSectionsStore.clear(Section.REFERENCES);
                } else if (message.type == "start") {
                    this.layoutModels.selectTab(
                        this.layoutModels.root,
                        LayoutModels.REFERENCES_TAB_ID
                    );
                    this.outputSectionsStore.setLoading(
                        Section.REFERENCES,
                        true
                    );
                } else if (message.type == "unused") {
                    this.outputSectionsStore.writeInGroup(
                        Section.REFERENCES,
                        `Unused ${message.unusedObject.group}`,
                        MessageType.SEARCH_RESULT,
                        message.unusedObject.text,
                        message.unusedObject.object
                    );
                } else if (message.type == "finish") {
                    this.outputSectionsStore.setLoading(
                        Section.REFERENCES,
                        false
                    );
                }

                return true;
            }
        });
    }

    startBackgroundCheck() {
        if (this.uiStateStore.searchPattern) {
            this.startSearch();
        }

        this.dispose3 = autorun(
            () => {
                // check the project in the background
                if (
                    this.project &&
                    this.project._store.backgroundCheckEnabled
                ) {
                    ProjectEditor.build.backgroundCheck(this);
                }
            },
            {
                delay: 100
            }
        );

        this.dispose5 = autorun(() => this.typesStore.reset());
    }

    get title() {
        if (this.filePath) {
            if (isScrapbookItemFilePath(this.filePath)) {
                return getScrapbookItemTabTitle(this.filePath);
            }

            if (this.filePath.endsWith(".eez-project")) {
                return path.basename(this.filePath, ".eez-project");
            } else {
                return (
                    path.basename(this.filePath, ".eez-dashboard") +
                    " dashboard"
                );
            }
        } else {
            return "Untitled project";
        }
    }

    updateProjectWindowState() {
        if (this.context.type != "project-editor") {
            return;
        }

        ipcRenderer.send("windowSetState", {
            modified: this.isModified,
            projectFilePath: this.filePath,
            undo:
                (this.undoManager &&
                    this.undoManager.canUndo &&
                    this.undoManager.undoDescription) ||
                null,
            redo:
                (this.undoManager &&
                    this.undoManager.canRedo &&
                    this.undoManager.redoDescription) ||
                null,
            isDebuggerActive: this.runtime && this.runtime.isDebuggerActive,
            hasExtensionDefinitions:
                this.project?.extensionDefinitions?.length > 0,
            isDashboard: !!this.project?.projectTypeTraits.isDashboard
        });
    }

    updateMruFilePath() {
        if (
            this.context.type != "project-editor" &&
            this.context.type != "run-tab"
        ) {
            return;
        }

        if (this.filePath && !isScrapbookItemFilePath(this.filePath)) {
            ipcRenderer.send("setMruFilePath", {
                filePath: this.filePath,
                projectType: this.project?.settings?.general?.projectType,
                hasFlowSupport:
                    this.project?.projectTypeTraits.hasFlowSupport ?? false
            });
        }
    }

    getFilePathRelativeToProjectPath(absoluteFilePath: string) {
        if (isValidUrl(absoluteFilePath)) {
            return absoluteFilePath;
        }
        return path.relative(
            path.dirname(this.filePath || ""),
            absoluteFilePath
        );
    }

    getProjectFilePath(project: Project) {
        if (project == this.project) {
            return this.filePath;
        } else {
            return this.openProjectsManager.getProjectFilePath(project);
        }
    }

    getAbsoluteFilePath(relativeFilePath: string, project?: Project) {
        if (!relativeFilePath) {
            relativeFilePath = "";
        }

        // the absolute path of the project (getProjectFilePath gives the path
        // of a master or imported project relative to this project)
        const filePath =
            !project || project == this.project
                ? this.filePath
                : this.openProjectsManager.findOpenProject(project)?.filePath;

        if (!filePath) {
            return relativeFilePath;
        }

        if (isValidUrl(filePath) || isValidUrl(relativeFilePath)) {
            return relativeFilePath;
        }

        return path.resolve(
            path.dirname(filePath),
            relativeFilePath.replace(/(\\|\/)/g, path.sep)
        );
    }

    getFolderPathRelativeToProjectPath(absoluteFolderPath: string) {
        let folder = path.relative(
            path.dirname(this.filePath || ""),
            absoluteFolderPath
        );
        if (folder == "") {
            folder = ".";
        }
        return folder;
    }

    getAbsoluteProjectFolderPath() {
        return path.dirname(this.filePath || "");
    }

    get selectedBuildConfiguration() {
        let configuration =
            this.project &&
            this.project.settings.build.configurations.find(
                configuration =>
                    configuration.name ==
                    this.uiStateStore?.selectedBuildConfiguration
            );
        if (!configuration) {
            if (this.project.settings.build.configurations.length > 0) {
                configuration = this.project.settings.build.configurations[0];
            }
        }
        return configuration;
    }

    async doSave() {
        if (!this.project._isDashboardBuild) {
            await save(this, this.filePath!);

            if (this.fontsCacheStore) {
                await this.fontsCacheStore.save();
            }
        }

        runInAction(() => {
            this.savedRevision = this.lastRevision;
        });
    }

    async saveToFile(saveAs: boolean) {
        if (this.project) {
            if (!this.filePath || saveAs) {
                const result = await dialog.showSaveDialog(getCurrentWindow(), {
                    filters: [
                        {
                            name: "EEZ Project",
                            extensions: ["eez-project"]
                        },
                        { name: "All Files", extensions: ["*"] }
                    ],
                    defaultPath: this.filePath
                });
                let filePath = result.filePath;
                if (filePath) {
                    if (!filePath.toLowerCase().endsWith(".eez-project")) {
                        filePath += ".eez-project";
                    }
                    runInAction(() => {
                        this.filePath = filePath;
                    });
                    await this.doSave();
                    return true;
                } else {
                    return false;
                }
            } else {
                await this.doSave();
                return true;
            }
        }

        return true;
    }

    getNewProject(): Project {
        let project: any = {
            settings: {
                general: {},
                build: {
                    configurations: [
                        {
                            name: "Default"
                        }
                    ],
                    files: []
                }
            }
        };

        const features = ProjectEditor.extensions;
        for (const feature of features) {
            if (feature.mandatory) {
                project[feature.key] = feature.create();
            }
        }

        return loadProject(this, project, true);
    }

    async newProject() {
        await this.setProject(this.getNewProject(), undefined);
    }

    async openFile(filePath: string) {
        this.filePath = filePath;

        const project = await this.openProjectsManager.openMainProject(
            filePath
        );

        await this.setProject(project, filePath);

        this.openProjectsManager.mount();
    }

    async saveModified() {
        if (this.project._isDashboardBuild) {
            return true;
        }

        if (this.project && this.isModified) {
            return new Promise<boolean>(resolve => {
                confirmSave({
                    description: `Project "${this.title}" has been modified.\n`,
                    saveCallback: async () => {
                        resolve(await this.saveToFile(false));
                    },
                    dontSaveCallback: () => resolve(true),
                    cancelCallback: () => resolve(false)
                });
            });
        }

        return true;
    }

    save() {
        return this.saveToFile(false);
    }

    saveAs() {
        return this.saveToFile(true);
    }

    check() {
        // the result of the check is written to the Output panel
        this.layoutModels.selectTab(
            this.layoutModels.root,
            LayoutModels.OUTPUT_TAB_ID
        );
        ProjectEditor.build.buildProject(this, "check");
    }

    async build() {
        if (this.projectTypeTraits.isIEXT) {
            this.buildExtensions();
            return;
        }

        const result = await ProjectEditor.build.buildProject(
            this,
            "buildFiles"
        );
        if (this.outputSectionsStore.getSection(Section.OUTPUT).numErrors > 0) {
            this.layoutModels.selectTab(
                this.layoutModels.root,
                LayoutModels.OUTPUT_TAB_ID
            );
            notification.error("Build failed. Check Output panel for errors.");
        } else {
            runInAction(() => {
                this.lastSuccessfulBuildRevision = this.lastRevisionStable;
            });
            // Don't show "Build successful" if Docker build will follow (in Full Simulator mode)
            if (!this.layoutModels?.isDockerSimulatorMode) {
                notification.info("Build successful.", { autoClose: 1000 });
            }
        }
        return result;
    }

    buildAssets() {
        return ProjectEditor.build.buildProject(this, "buildAssets");
    }

    buildExtensions() {
        this.layoutModels.selectTab(
            this.layoutModels.root,
            LayoutModels.OUTPUT_TAB_ID
        );
        ProjectEditor.build.buildExtensions(this);
    }

    async buildAndInstallExtensions() {
        notification.info(`Building extensions ...`);

        const extensionFilePaths = await ProjectEditor.build.buildExtensions(
            this
        );

        for (const extensionFilePath of extensionFilePaths) {
            try {
                const extension = await installExtension(extensionFilePath, {
                    notFound() {
                        notification.info(
                            "This is not a valid extension package file.",
                            undefined
                        );
                    },
                    async confirmReplaceNewerVersion(
                        newExtension: IExtension,
                        existingExtension: IExtension
                    ) {
                        return true;
                    },
                    async confirmReplaceOlderVersion(
                        newExtension: IExtension,
                        existingExtension: IExtension
                    ) {
                        return true;
                    },
                    async confirmReplaceTheSameVersion(
                        newExtension: IExtension,
                        existingExtension: IExtension
                    ) {
                        return true;
                    }
                });

                if (extension) {
                    notification.success(
                        `Extension "${
                            extension.displayName || extension.name
                        }" installed`
                    );
                }
            } catch (err: any) {
                notification.error(err.toString());
            }
        }
    }

    private isExportingStandaloneApp = false;

    // Electron project of a dashboard
    async exportStandaloneApp() {
        // two exports at the same time would delete the files of each other
        if (this.isExportingStandaloneApp) {
            return;
        }
        this.isExportingStandaloneApp = true;
        try {
            await this.doExportStandaloneApp();
        } finally {
            this.isExportingStandaloneApp = false;
        }
    }

    private async doExportStandaloneApp() {
        const { build } = this.project.settings;

        if (!this.filePath) {
            notification.error("Save the project before the export.");
            return;
        }

        if (!build.standaloneApp || !build.standaloneAppFolder) {
            const result = await dialog.showOpenDialog(getCurrentWindow(), {
                title: "Select the folder for the standalone application",
                properties: ["openDirectory", "createDirectory"],
                defaultPath: path.dirname(this.filePath)
            });
            const folderPath = result.filePaths[0];
            if (!folderPath) {
                return;
            }
            this.updateObject(build, {
                standaloneApp: true,
                standaloneAppFolder:
                    this.getFolderPathRelativeToProjectPath(folderPath)
            });
        }

        this.layoutModels.selectTab(
            this.layoutModels.root,
            LayoutModels.OUTPUT_TAB_ID
        );

        const { exportStandaloneApp } = await import(
            "project-editor/build/dashboard-export"
        );
        const exported = await exportStandaloneApp(
            this,
            this.getAbsoluteFilePath(build.standaloneAppFolder!)
        );
        if (exported) {
            notification.success("Standalone application exported.");
        } else {
            notification.error("Export failed. Check Output panel for errors.");
        }
    }

    async closeWindow() {
        if (this.project && !(await this.saveModified())) {
            return false;
        }

        if (this.runtime) {
            await this.runtime.stopRuntime(false);
            this.dataContext.clear();
        }
        await this.runtimeSettings.save();

        if (this.uiStateStore) {
            await this.uiStateStore.save();
        }

        return true;
    }

    get masterProjectEnabled() {
        return !!this.project.settings.general.masterProject;
    }

    get masterProject() {
        return this.project.masterProject;
    }

    getChildId() {
        return (++this.lastChildId).toString();
    }

    getObjectFromPath(path: string[]) {
        return getObjectFromPath(this.project, path);
    }

    getObjectFromStringPath(objectID: string) {
        return getObjectFromStringPath(this.project, objectID);
    }

    registerObject(objectID: string, object: IEezObject) {
        this.objects.set(objectID, new WeakRef(object));
        this.objectsFinalizationRegistry.register(object, objectID);
    }

    getObjectFromObjectId(objectID: string) {
        return this.objects.get(objectID)?.deref();
    }

    get isModified() {
        return this.lastRevision != this.savedRevision;
    }

    setModified(revision: symbol) {
        const previousRevision = this.lastRevision;

        this.lastRevision = revision;

        if (this.undoManager && !this.undoManager.combineCommands) {
            this.lastRevisionStable = this.lastRevision;
        }

        return previousRevision;
    }

    updateLastRevisionStable() {
        this.lastRevisionStable = this.lastRevision;
    }

    async setProject(project: Project, projectFilePath: string | undefined) {
        this.project = project;
        this.filePath = projectFilePath;

        project._store = this;

        this.dataContext = new ProjectEditor.DataContextClass(project);

        if (this.undoManager) {
            this.undoManager.clear();
        }

        if (this.uiStateStore) {
            await this.uiStateStore.load();
        }

        if (this.fontsCacheStore) {
            await this.fontsCacheStore.load();
        }

        await this.runtimeSettings.load();

        runInAction(() => {
            this.missingExtensionsResolved =
                this.project.missingExtensions.length == 0;
        });
    }

    canSave() {
        return this.isModified;
    }

    addObject(parentObject: IEezObject, object: EezObject) {
        const undoManager = this.undoManager;

        let closeCombineCommands = false;

        if (getParent(parentObject) && getKey(parentObject)) {
            const propertyInfo = findPropertyByNameInObject(
                getParent(parentObject),
                getKey(parentObject)
            );
            if (propertyInfo && propertyInfo.interceptAddObject) {
                if (!undoManager.combineCommands) {
                    undoManager.setCombineCommands(true);
                    closeCombineCommands = true;
                }

                object = propertyInfo.interceptAddObject(parentObject, object);
            }
        }

        const eezObject = addObject(parentObject, object);

        if (closeCombineCommands) {
            undoManager.setCombineCommands(false);
        }

        return eezObject;
    }

    updateObject(object: IEezObject, inputValues: any) {
        const customUpdateObject = getClassInfo(object).updateObject;
        if (customUpdateObject) {
            customUpdateObject(object, inputValues);
            return;
        }

        // make sure that plain JavaScript objects to EezObject's
        let values: any = {};

        for (let propertyName in inputValues) {
            const propertyNameParts = propertyName.split(".");

            if (inputValues.hasOwnProperty(propertyName)) {
                let propertyInfo = findPropertyByNameInObject(
                    object,
                    propertyNameParts[0]
                );

                if (propertyInfo) {
                    if (
                        propertyInfo.computed !== true ||
                        propertyInfo.modifiable
                    ) {
                        let value = inputValues[propertyName];

                        if (
                            (propertyInfo.type === PropertyType.Object ||
                                propertyInfo.type === PropertyType.Array) &&
                            value !== undefined
                        ) {
                            if (
                                !isEezObject(value) ||
                                // isEezObject is true for any empty array,
                                // e.g. when the first item is added to the
                                // optional array
                                (isArray(value) &&
                                    value.length == 0 &&
                                    !getPropertyInfo(value))
                            ) {
                                // make an EezObject
                                value = createObject(
                                    this,
                                    value,
                                    propertyInfo.typeClass!
                                );

                                if (isArray(value)) {
                                    // as when the array is loaded
                                    setKey(value, propertyInfo.name);
                                    setPropertyInfo(value, propertyInfo);
                                }
                            }

                            setParent(value, object);
                        }

                        if (propertyNameParts.length > 1) {
                            const currentValue = toJS(
                                (object as any)[propertyNameParts[0]]
                            );

                            const updateCmd: Spec<any, never> = {};

                            let x = updateCmd;

                            for (let i = 1; i < propertyNameParts.length; i++) {
                                if (i == propertyNameParts.length - 1) {
                                    x[propertyNameParts[i]] = {
                                        $set: value
                                    };
                                } else {
                                    const temp = {};
                                    x[propertyNameParts[i]] = temp;
                                    x = temp;
                                }
                            }

                            value = update(currentValue, updateCmd);
                        }

                        values[propertyNameParts[0]] = value;
                    } else {
                        console.warn("ignored computed property", propertyName);
                    }
                } else {
                    console.error("ignored unknown property", propertyName);
                }
            }
        }

        updateObject(object, values);
    }

    deleteObject(
        object: IEezObject,
        options?: { dropPlace?: IEezObject | PropertyInfo }
    ) {
        let closeCombineCommands = false;
        if (!this.undoManager.combineCommands) {
            this.undoManager.setCombineCommands(true);
            closeCombineCommands = true;
        }

        const classInfo = getClassInfo(object);
        if (classInfo.deleteObjectRefHook) {
            classInfo.deleteObjectRefHook(object, options);
        }

        deleteObject(object);

        if (closeCombineCommands) {
            this.undoManager.setCombineCommands(false);
        }
    }

    deleteObjects(objects: IEezObject[]) {
        if (objects.length == 0) {
            return;
        }

        if (objects.length === 1) {
            this.deleteObject(objects[0]);
        } else {
            let closeCombineCommands = false;
            if (!this.undoManager.combineCommands) {
                this.undoManager.setCombineCommands(true);
                closeCombineCommands = true;
            }

            objects.forEach(object => {
                const classInfo = getClassInfo(object);
                if (classInfo.deleteObjectRefHook) {
                    classInfo.deleteObjectRefHook(object);
                }
            });

            objects = objects.filter(object => {
                const classInfo = getClassInfo(object);
                if (classInfo.deleteObjectFilterHook) {
                    return classInfo.deleteObjectFilterHook(object);
                }
                return true;
            });

            deleteObjects(objects);

            if (closeCombineCommands) {
                this.undoManager.setCombineCommands(false);
            }
        }
    }

    objectsToClipboardData(objects: EezObject[]) {
        for (const object of objects) {
            const classInfo = getClassInfo(object);
            if (classInfo.objectsToClipboardData) {
                return classInfo.objectsToClipboardData(objects);
            }
        }
        return objectsToClipboardData(this, objects);
    }

    changingRuntimeMode: any;
    changingRuntimeModeNewMode: "editor" | "runtime" | "debugger" | "full-simulator" | undefined;
    static CONF_CHANGE_RUNTIME_MODE_DEBOUNCE_TIMEOUT = 300;

    debounceChangeRuntimeMode() {
        if (this.changingRuntimeMode) {
            return true;
        }
        this.changingRuntimeMode = setTimeout(() => {
            this.changingRuntimeMode = undefined;
            if (this.changingRuntimeModeNewMode != undefined) {
                if (this.changingRuntimeModeNewMode == "editor") {
                    this.onSetEditorMode();
                } else if (this.changingRuntimeModeNewMode == "runtime") {
                    this.onSetRuntimeMode();
                } else if (this.changingRuntimeModeNewMode == "debugger") {
                    this.onSetDebuggerMode();
                } else {
                    this.onSetFullSimulatorMode();
                }
                this.changingRuntimeModeNewMode = undefined;
            }
            this.changingRuntimeMode = false;
        }, ProjectStore.CONF_CHANGE_RUNTIME_MODE_DEBOUNCE_TIMEOUT);
        return false;
    }

    setRuntimeMode(isDebuggerActive: boolean) {
        if (this.debounceChangeRuntimeMode()) {
            return;
        }

        let runtime: RuntimeBase;

        if (this.projectTypeTraits.runtimeType == RuntimeType.WASM) {
            if (this.projectTypeTraits.isEezGuiLite) {
                runtime = new ProjectEditor.EezGuiLiteWasmRuntimeClass(this);
            } else {
                runtime = new ProjectEditor.WasmRuntimeClass(this);
            }
        } else if (this.projectTypeTraits.runtimeType == RuntimeType.REMOTE) {
            runtime = new ProjectEditor.RemoteRuntimeClass(this);
        } else {
            return;
        }

        runInAction(() => (this.runtime = runtime));

        try {
            runtime.startRuntime(isDebuggerActive);
        } catch (err: any) {
            notification.error(err.toString());
            runInAction(() => (this.runtime = undefined));
        }

        this.editorsStore?.refresh(true);

        // Also exit full simulator mode if active
        if (this.layoutModels?.isDockerSimulatorMode) {
            this.onExitFullSimulatorMode();
        }        
    }

    async setEditorMode(force: boolean = false) {
        if (this.debounceChangeRuntimeMode()) {
            if (force) {
                clearTimeout(this.changingRuntimeMode);
                this.changingRuntimeMode = undefined;
            } else {
                return;
            }
        }

        if (this.runtime) {
            if (this.runtime.isDebuggerActive) {
                const editorState = this.editorsStore.activeEditor?.state;
                if (editorState && editorState.selectObjects) {
                    editorState.selectObjects([]);
                }
            }

            const runtime = this.runtime;

            runInAction(() => {
                this.runtime = undefined;
            });

            await runtime.stopRuntime(false);
            this.dataContext.clear();

            this.editorsStore?.refresh(true);
        }

        // Also exit full simulator mode if active
        if (this.layoutModels?.isDockerSimulatorMode) {
            await this.onExitFullSimulatorMode();
        }
    }

    onSetEditorMode = async () => {
        if (this.changingRuntimeMode) {
            this.changingRuntimeModeNewMode = "editor";
            return;
        }

        // Exit full simulator mode if active
        if (this.layoutModels.isDockerSimulatorMode) {
            await this.onExitFullSimulatorMode();
            return;
        }

        if (this.runtime && !this.runtime.isStopped) {
            this.runtime.stop();
        } else {
            this.setEditorMode();
            this.layoutModels.selectTab(
                this.layoutModels.root,
                LayoutModels.PROPERTIES_TAB_ID
            );
        }
    };

    onSetRuntimeMode = async () => {
        if (this.changingRuntimeMode) {
            this.changingRuntimeModeNewMode = "runtime";
            return;
        }

        if (this.runtime) {
            if (this.runtime.isDebuggerActive) {
                this.runtime.toggleDebugger();
            }
        } else {
            this.setRuntimeMode(false);
        }
    };

    onSetDebuggerMode = () => {
        if (this.changingRuntimeMode) {
            this.changingRuntimeModeNewMode = "debugger";
            return;
        }

        if (!this.runtime) {
            this.setRuntimeMode(true);
        } else {
            if (!this.runtime.isDebuggerActive) {
                this.editorsStore.openEditor(this.runtime.selectedPage);
                this.runtime.toggleDebugger();
            }
        }

        this.layoutModels.selectTab(
            this.layoutModels.root,
            LayoutModels.DEBUGGER_TAB_ID
        );
    };

    onSetFullSimulatorMode = async () => {
        if (this.changingRuntimeMode) {
            this.changingRuntimeModeNewMode = "full-simulator";
            return;
        }

        // Import and use the build manager
        const { dockerBuildManager } = await import(
            "project-editor/lvgl/docker-build/build-manager"
        );

        // Exit any existing runtime mode first
        if (this.runtime) {
            await this.setEditorMode(true);
        }

        // Toggle the mode
        runInAction(() => {
            this.layoutModels.isDockerSimulatorMode = true;
        });

        // Start the full simulator build and preview
        // Note: Multiple projects can show preview simultaneously,
        // but only one can build at a time (handled inside startFullSimulator)
        await dockerBuildManager.startFullSimulator(this);
    };

    onExitFullSimulatorMode = async () => {
        const { dockerBuildManager } = await import(
            "project-editor/lvgl/docker-build/build-manager"
        );

        // Only change UI state - do not stop the build
        // Build continues in the background and user can re-enter Full Sim mode
        await dockerBuildManager.leaveFullSimulatorUI(this.filePath);

        runInAction(() => {
            this.layoutModels.isDockerSimulatorMode = false;
        });
    };

    onRestart = () => {
        this.setRuntimeMode(false);
    };

    onRestartRuntimeWithDebuggerActive = () => {
        this.onSetEditorMode();
        this.setRuntimeMode(true);
    };

    loadDebugInfo(filePath: string) {
        if (this.runtime) {
            this.runtime.stopRuntime(false);
            this.dataContext.clear();
        }

        const runtime = new ProjectEditor.DebugInfoRuntimeClass(this);
        runtime.startRuntime(true);
        runtime.loadDebugInfo(filePath);
        runInAction(() => (this.runtime = runtime));
        this.editorsStore.refresh(true);
    }

    // merge: project is an imported or master project, so add its extensions
    // without replacing what the main project registered
    buildImportedExtensions(project: Project, merge: boolean) {
        // build importedExtensionToExtensionContent
        const importedExtensionToExtensionContent = new Map<
            ExtensionDirective,
            ExtensionContent
        >();

        const extensionDirectives = project.settings?.general?.extensions;
        if (extensionDirectives) {
            for (const extensionDirective of extensionDirectives) {
                if (extensionDirective.extensionName) {
                    const extension = extensions.get(
                        extensionDirective.extensionName
                    );

                    if (!extension) {
                        continue;
                    }

                    if (!extension.eezFlowExtensionInit) {
                        continue;
                    }

                    try {
                        const extensionContent: ExtensionContent = {
                            extensionName: extension.name,
                            actionComponentClasses: [],
                            objectVariableTypes: []
                        };

                        extension.eezFlowExtensionInit({
                            registerActionComponent: (
                                actionComponentDefinition: IActionComponentDefinition
                            ) => {
                                const { className, actionComponentClass } =
                                    ProjectEditor.createActionComponentClass(
                                        actionComponentDefinition,
                                        `${extension.name}/${actionComponentDefinition.name}`
                                    );

                                if (!className || !actionComponentClass) {
                                    throw new Error(
                                        `Failed to create action component class for "${extension.name}/${actionComponentDefinition.name}"`
                                    );
                                }

                                extensionContent.actionComponentClasses.push({
                                    className,
                                    actionComponentClass
                                });
                            },

                            registerObjectVariableType: (
                                name: string,
                                objectVariableType: IObjectVariableType
                            ) => {
                                extensionContent.objectVariableTypes.push({
                                    name: `${extension.name}/${name}`,
                                    type: createObjectVariableType(
                                        objectVariableType
                                    )
                                });
                            },

                            showGenericDialog,

                            validators: {
                                required: validators.required,
                                rangeInclusive: validators.rangeInclusive
                            }
                        });

                        importedExtensionToExtensionContent.set(
                            extensionDirective,
                            extensionContent
                        );
                    } catch (err) {
                        console.error(err);
                    }
                }
            }
        }

        function add<T>(map: Map<string, T>, name: string, value: T) {
            if (!merge || !map.has(name)) {
                map.set(name, value);
            }
        }

        //
        // build objectVariableTypes
        //
        if (!merge) {
            this.objectVariableTypes = new Map<string, IObjectVariableType>();

            const globalObjectVariableTypes = objectVariableTypes;

            // insert global object variable types
            for (const [
                name,
                objectVariableType
            ] of globalObjectVariableTypes) {
                this.objectVariableTypes.set(name, objectVariableType);
            }
        }

        // insert object variable types from imported extensions
        for (const extensionContent of importedExtensionToExtensionContent.values()) {
            for (const objectVariableType of extensionContent.objectVariableTypes) {
                add(
                    this.objectVariableTypes,
                    objectVariableType.name,
                    objectVariableType.type
                );
            }
        }

        //
        // build importedActionComponentClasses
        //
        if (!merge) {
            this.importedActionComponentClasses = new Map<
                string,
                typeof ActionComponent
            >();
        }

        // insert action component classes from imported extensions
        for (const extensionContent of importedExtensionToExtensionContent.values()) {
            for (const actionComponentClass of extensionContent.actionComponentClasses) {
                add(
                    this.importedActionComponentClasses,
                    actionComponentClass.className,
                    actionComponentClass.actionComponentClass
                );
            }
        }
    }

    getClassByName(className: string) {
        return this.importedActionComponentClasses.get(className);
    }

    reloadProject() {
        ProjectEditor.homeTabs?.reloadProject(this);
    }

    get isScpiInstrument() {
        return this.project.scpi != undefined;
    }

    get canCut() {
        return (
            this.navigationStore.selectedPanel &&
            this.navigationStore.selectedPanel.cutSelection &&
            this.navigationStore.selectedPanel.canCut!()
        );
    }

    cut = () => {
        if (
            this.navigationStore.selectedPanel &&
            this.navigationStore.selectedPanel.cutSelection
        ) {
            this.navigationStore.selectedPanel.cutSelection();
        }
    };

    get canCopy() {
        return (
            this.navigationStore.selectedPanel &&
            this.navigationStore.selectedPanel.copySelection &&
            this.navigationStore.selectedPanel.canCopy!()
        );
    }

    copy = () => {
        if (!this.canCopy) {
            return;
        }
        if (
            this.navigationStore.selectedPanel &&
            this.navigationStore.selectedPanel.copySelection
        ) {
            this.navigationStore.selectedPanel.copySelection();
        }
    };

    get canPaste() {
        return (
            canPasteWithDependencies(this) ||
            (this.navigationStore.selectedPanel &&
                this.navigationStore.selectedPanel.pasteSelection &&
                this.navigationStore.selectedPanel.canPaste!())
        );
    }

    paste = () => {
        const pasteToSelectedPanel = () => {
            if (
                this.navigationStore.selectedPanel &&
                this.navigationStore.selectedPanel.pasteSelection
            ) {
                this.navigationStore.selectedPanel.pasteSelection();
            }
        };

        if (canPasteWithDependencies(this)) {
            confirm(
                "Do you want to paste with all the dependencies?",
                "Clipboard content is from the different project.",
                async () => {
                    const { pasteWithDependencies } = await import(
                        "project-editor/store/paste-with-dependencies"
                    );
                    pasteWithDependencies(this);
                },
                () => pasteToSelectedPanel()
            );
        } else {
            pasteToSelectedPanel();
        }
    };

    async showCommandPalette(mode: "objects" | "commands") {
        const { showCommandPalette } = await import(
            "project-editor/project/ui/CommandPalette"
        );
        showCommandPalette(this, mode);
    }

    async findProjectComponent() {
        if (this.runtime && !this.runtime.isDebuggerActive) {
            return;
        }

        const result = await showGenericDialog({
            dialogDefinition: {
                title: "Find Project Component",
                fields: [
                    {
                        name: "componentPath",
                        type: "string",
                        validators: [validators.required]
                    }
                ]
            },
            values: {
                componentPath: ""
            }
        });

        const progressToastId = notification.info("Searching...", {
            autoClose: false
        });

        const [flowIndex, componentIndex] =
            result.values.componentPath.split(".");

        const buildResult = await this.buildAssets();
        const assetsMap = buildResult.GUI_ASSETS_DATA_MAP_JS as AssetsMap;

        if (flowIndex >= 0 && flowIndex < assetsMap.flows.length) {
            const flow = assetsMap.flows[flowIndex];
            if (componentIndex >= 0 && flow.components.length) {
                const flowComponent = flow.components[componentIndex];
                const component = getObjectFromStringPath(
                    this.project,
                    flowComponent.path
                );
                if (component) {
                    this.navigationStore.showObjects(
                        [component],
                        true,
                        true,
                        true
                    );

                    notification.update(progressToastId, {
                        render: "Found.",
                        type: notification.SUCCESS,
                        autoClose: 1000
                    });
                    return;
                }
            }
        }

        notification.update(progressToastId, {
            render: "Not found.",
            type: notification.ERROR,
            autoClose: false
        });
    }
}

////////////////////////////////////////////////////////////////////////////////

export function getJSON(projectStore: ProjectStore, tabWidth: number = 2) {
    const toJsHook = (jsObject: any, object: IEezObject) => {
        let projectFeatures = ProjectEditor.extensions;
        for (let projectFeature of projectFeatures) {
            if (projectFeature.toJsHook) {
                projectFeature.toJsHook(jsObject, object);
            }
        }
    };

    (projectStore.project as any)._store = undefined;

    const json = objectToJson(projectStore.project, tabWidth, toJsHook);

    projectStore.project._store = projectStore;

    return json;
}

export function save(projectStore: ProjectStore, filePath: string) {
    const json = getJSON(projectStore);

    if (isScrapbookItemFilePath(filePath)) {
        return new Promise<void>((resolve, reject) => {
            try {
                setScrapbookItemEezProject(filePath, json);
                resolve();
            } catch (err) {
                reject(err);
            }
        });
    }

    return new Promise<void>((resolve, reject) => {
        fs.writeFile(filePath, json, "utf8", (err: any) => {
            if (err) {
                reject(err);
            } else {
                resolve();
            }
        });
    });
}
