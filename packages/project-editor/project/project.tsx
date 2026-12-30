import React from "react";
import { observable, computed, action, makeObservable } from "mobx";
import { keepAliveComputed } from "project-editor/core/keep-alive";
import css from "css";
import * as FlexLayout from "flexlayout-react";

import {
    fileExistsSync,
    getFileNameWithoutExtension
} from "eez-studio-shared/util-electron";
import { pascalCase } from "eez-studio-shared/string";

import { showGenericDialog } from "eez-studio-ui/generic-dialog";

import {
    ClassInfo,
    PropertyInfo,
    registerClass,
    IEezObject,
    EezObject,
    PropertyType,
    ProjectType,
    MessageType,
    IMessage,
    PropertyProps,
    getParent,
    getClassByName,
    getDefaultValue
} from "project-editor/core/object";
import {
    getAllComponentClasses,
    getComponentName,
    getSvgIcon
} from "project-editor/flow/components/components-registry";
import type { Widget } from "project-editor/flow/component";
import {
    getChildOfObject,
    Message,
    propertyNotSetMessage,
    propertyInvalidValueMessage,
    ProjectStore,
    getProjectStore,
    LayoutModels,
    createObject,
    updateObject
} from "project-editor/store";
import {
    isLVGLProject,
    isDashboardProject,
    isNotDashboardProject,
    isNotLVGLProject
} from "project-editor/project/project-type-traits";

import type { Action } from "project-editor/features/action/action";
import type { ProjectVariables } from "project-editor/features/variable/variable";
import type { Scpi } from "project-editor/features/scpi/scpi";
import type { InstrumentCommands } from "project-editor/features/instrument-commands/instrument-commands";
import type { Shortcuts } from "project-editor/features/shortcuts/project-shortcuts";
import type { ExtensionDefinition } from "project-editor/features/extension-definitions/extension-definitions";
import type { MicroPython } from "project-editor/features/micropython/micropython";
import type { BB3Script } from "project-editor/features/bb3-script";

import { visitObjects } from "project-editor/core/search";
import {
    Color,
    Theme,
    getProjectWithThemes
} from "project-editor/features/style/theme";
import type { Page } from "project-editor/features/page/page";
import type { Style } from "project-editor/features/style/style";
import {
    type ConvertedStyle,
    convertDashboardProjectJs
} from "project-editor/features/style/css-converter";
import type { Font } from "project-editor/features/font/font";
import type { Bitmap } from "project-editor/features/bitmap/bitmap";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { Texts } from "project-editor/features/texts";
import { Readme } from "project-editor/features/readme";
import { BB3ModuleMetadata } from "project-editor/features/bb3-module-metadata";
import { Changes } from "project-editor/features/changes";
import { validators } from "eez-studio-shared/validation";
import { createProjectTypeTraits } from "./project-type-traits";
import type { LVGLStyle, LVGLStyles } from "project-editor/lvgl/style";
import { Assets } from "project-editor/project/assets";
import { getProject } from "project-editor/project/helper";
import { ImportDirectiveCustomUI } from "project-editor/project/ui/AssetsUsage";
import { observer } from "mobx-react";
import { extensions } from "eez-studio-shared/extensions/extensions";
import { Button } from "eez-studio-ui/button";
import { showSelectProjectExtensionDialog } from "home/extensions-manager/select-project-extension-dialog";

export { ProjectType } from "project-editor/core/object";

import { isArray } from "eez-studio-shared/util";
import type { CommandsProtocolType } from "eez-studio-shared/extensions/extension";
import type { LVGLGroups } from "project-editor/lvgl/groups";
import { settingsController } from "home/settings";
import { to16bitsColor } from "eez-studio-shared/color";

export * from "project-editor/project/assets";
export * from "project-editor/project/helper";

////////////////////////////////////////////////////////////////////////////////

export class BuildConfiguration extends EezObject {
    name: string;
    description: string;
    properties: string;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                unique: true
            },
            {
                name: "description",
                type: PropertyType.MultilineText
            },
            {
                name: "properties",
                type: PropertyType.JSON
            }
        ],
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Configuration",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validators.unique({}, parent)
                            ]
                        }
                    ]
                },
                values: {},
                modal: true,
                backdrop: "static"
            });

            const buildConfigurationProperties: Partial<BuildConfiguration> = {
                name: result.values.name
            };

            const project = ProjectEditor.getProject(parent);

            const buildConfiguration = createObject<BuildConfiguration>(
                project._store,
                buildConfigurationProperties,
                BuildConfiguration
            );

            return buildConfiguration;
        },
        check: (object: BuildConfiguration, messages: IMessage[]) => {
            if (object.properties) {
                try {
                    JSON.parse(object.properties);
                } catch (err) {
                    messages.push(
                        propertyInvalidValueMessage(object, "properties")
                    );
                }
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            description: observable,
            properties: observable
        });
    }
}

registerClass("BuildConfiguration", BuildConfiguration);

////////////////////////////////////////////////////////////////////////////////

export class BuildFile extends EezObject {
    fileName: string;
    description?: string;
    template: string;

    static classInfo: ClassInfo = {
        label: (buildFile: BuildFile) => {
            return buildFile.fileName;
        },
        properties: [
            {
                name: "fileName",
                type: PropertyType.String,
                unique: true
            },
            {
                name: "description",
                type: PropertyType.MultilineText
            },
            {
                name: "template",
                type: PropertyType.String,
                hideInPropertyGrid: true
            }
        ],
        newItem: async (parent: IEezObject) => {
            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New File",
                    fields: [
                        {
                            name: "fileName",
                            type: "string",
                            validators: [
                                validators.required,
                                validators.filePath,
                                validators.unique({}, parent)
                            ]
                        }
                    ]
                },
                values: {}
            });

            const buildFileProperties: Partial<BuildFile> = {
                fileName: result.values.fileName,
                template: ""
            };

            const project = ProjectEditor.getProject(parent);

            const buildFile = createObject<BuildFile>(
                project._store,
                buildFileProperties,
                BuildFile
            );

            return buildFile;
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            fileName: observable,
            description: observable,
            template: observable
        });
    }
}

registerClass("BuildFile", BuildFile);

////////////////////////////////////////////////////////////////////////////////

function isFilesPropertyEnumerable(object: IEezObject): boolean {
    const project: Project = getProject(object);
    return (
        !project.projectTypeTraits.isDashboard &&
        !!(
            project.pages ||
            project.actions ||
            (project.variables && project.variables.globalVariables)
        )
    );
}

export class Build extends EezObject {
    configurations: BuildConfiguration[];
    files: BuildFile[];
    destinationFolder?: string;
    separateFolderForImagesAndFonts?: boolean;
    lvglInclude: string;
    screensLifetimeSupport: boolean;
    generateSourceCodeForEezFramework: boolean;
    compressFlowDefinition: boolean;
    executionQueueSize: number;
    expressionEvaluatorStackSize: number;
    imageExportMode: "source" | "binary";
    fontExportMode: "source" | "binary";
    fileSystemPath: string;
    useDockerDesktop: boolean;

    // dashboard (see build/dashboard-export.ts)
    standaloneApp?: boolean;
    standaloneAppFolder?: string;
    standaloneAppId?: string;
    standaloneAppVersion?: string;
    standaloneAppCopyright?: string;
    standaloneAppWidth?: number;
    standaloneAppHeight?: number;
    standaloneAppFullScreen?: boolean;
    standaloneAppSingleInstance?: boolean;

    static classInfo: ClassInfo = {
        label: () => "Build",
        properties: [
            {
                name: "configurations",
                type: PropertyType.Array,
                typeClass: BuildConfiguration,
                enumerable: object =>
                    !isLVGLProject(object) && !isDashboardProject(object),
                hideInPropertyGrid: true,
                showOnlyChildrenInTree: false
            },
            {
                name: "files",
                type: PropertyType.Array,
                typeClass: BuildFile,
                hideInPropertyGrid: true,
                showOnlyChildrenInTree: false,
                enumerable: isFilesPropertyEnumerable
            },
            {
                name: "destinationFolder",
                type: PropertyType.RelativeFolder,
                hideInPropertyGrid: isDashboardProject
            },
            {
                name: "separateFolderForImagesAndFonts",
                displayName: "Store image and font files in a separate folder",
                checkboxStyleSwitch: true,
                type: PropertyType.Boolean,
                disabled: isNotLVGLProject
            },
            {
                name: "imageExportMode",
                type: PropertyType.Enum,
                enumItems: [
                    {
                        id: "source",
                        label: "Source code"
                    },
                    {
                        id: "binary",
                        label: "Binary"
                    }
                ],
                enumDisallowUndefined: true,
                disabled: (object: Build) => isNotLVGLProject(object)
            },
            {
                name: "fontExportMode",
                type: PropertyType.Enum,
                enumItems: [
                    {
                        id: "source",
                        label: "Source code"
                    },
                    {
                        id: "binary",
                        label: "Binary"
                    }
                ],
                enumDisallowUndefined: true,
                disabled: (object: Build) => isNotLVGLProject(object)
            },
            {
                name: "fileSystemPath",
                type: PropertyType.String,
                disabled: (object: Build) =>
                    isNotLVGLProject(object) ||
                    (object.imageExportMode == "source" &&
                        object.fontExportMode == "source")
            },
            {
                name: "lvglInclude",
                displayName: "LVGL include",
                type: PropertyType.String,
                disabled: isNotLVGLProject
            },
            {
                name: "screensLifetimeSupport",
                checkboxStyleSwitch: true,
                type: PropertyType.Boolean,
                disabled: isNotLVGLProject
            },
            {
                name: "useDockerDesktop",
                displayName: "Use Docker Desktop for full simulator",
                checkboxStyleSwitch: true,
                type: PropertyType.Boolean,
                disabled: isNotLVGLProject
            },
            {
                name: "generateSourceCodeForEezFramework",
                displayName:
                    "Generate source code for EEZ Flow engine (eez-framework)",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: object =>
                    isNotLVGLProject(object) ||
                    !getProject(object).projectTypeTraits.hasFlowSupport
            },
            {
                name: "compressFlowDefinition",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: (object: Build) =>
                    isNotLVGLProject(object) ||
                    !getProject(object).projectTypeTraits.hasFlowSupport ||
                    !object.generateSourceCodeForEezFramework
            },
            {
                name: "executionQueueSize",
                type: PropertyType.Number,
                disabled: (object: Build) =>
                    isNotLVGLProject(object) ||
                    !getProject(object).projectTypeTraits.hasFlowSupport ||
                    !object.generateSourceCodeForEezFramework
            },
            {
                name: "expressionEvaluatorStackSize",
                type: PropertyType.Number,
                disabled: (object: Build) =>
                    isNotLVGLProject(object) ||
                    !getProject(object).projectTypeTraits.hasFlowSupport ||
                    !object.generateSourceCodeForEezFramework
            },
            {
                name: "standaloneApp",
                displayName: "Standalone application",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: isNotDashboardProject,
                formText:
                    "Check for the features that are not available in a standalone application."
            },
            {
                name: "standaloneAppFolder",
                displayName: "Export folder",
                type: PropertyType.RelativeFolder,
                disabled: isNotStandaloneApp
            },
            {
                name: "standaloneAppId",
                displayName: "Application ID",
                type: PropertyType.String,
                disabled: isNotStandaloneApp,
                formText: "For example: com.my-company.my-application"
            },
            {
                name: "standaloneAppVersion",
                displayName: "Application version",
                type: PropertyType.String,
                disabled: isNotStandaloneApp,
                formText:
                    "For example: 1.0.0. The title, icon, author and description are in the General settings."
            },
            {
                name: "standaloneAppCopyright",
                displayName: "Copyright",
                type: PropertyType.String,
                disabled: isNotStandaloneApp,
                formText:
                    "If not entered, it is made from the current year and the author."
            },
            {
                name: "standaloneAppWidth",
                displayName: "Window width",
                type: PropertyType.Number,
                disabled: isNotStandaloneApp
            },
            {
                name: "standaloneAppHeight",
                displayName: "Window height",
                type: PropertyType.Number,
                disabled: isNotStandaloneApp,
                formText:
                    "Size at the first start. If not entered, the size of the first page is used."
            },
            {
                name: "standaloneAppFullScreen",
                displayName: "Full screen",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: isNotStandaloneApp
            },
            {
                name: "standaloneAppSingleInstance",
                displayName: "Single instance",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: isNotStandaloneApp,
                formText:
                    "The application can't be started again while it is running."
            }
        ],

        check: (build: Build, messages: IMessage[]) => {
            if (isNotStandaloneApp(build)) {
                return;
            }
            const { standaloneAppVersion, standaloneAppId } = build;
            if (
                standaloneAppVersion &&
                !/^\d+\.\d+\.\d+([-+][\w.+-]+)?$/.test(standaloneAppVersion)
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        "Application version must have three numbers, for example 1.0.0",
                        getChildOfObject(build, "standaloneAppVersion")
                    )
                );
            }
            if (
                standaloneAppId &&
                !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(standaloneAppId)
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        "Application ID can have only letters, digits, - and dots, for example com.my-company.my-application",
                        getChildOfObject(build, "standaloneAppId")
                    )
                );
            }
        },

        beforeLoadHook: (object: Build, jsObject: Partial<Build>) => {
            if (!jsObject.lvglInclude) {
                jsObject.lvglInclude = "lvgl/lvgl.h";
            }

            if (jsObject.generateSourceCodeForEezFramework == undefined) {
                jsObject.generateSourceCodeForEezFramework = false;
            }

            if (jsObject.compressFlowDefinition == undefined) {
                jsObject.compressFlowDefinition = false;
            }

            if (jsObject.executionQueueSize == undefined) {
                jsObject.executionQueueSize = 1000;
            }

            if (jsObject.expressionEvaluatorStackSize == undefined) {
                jsObject.expressionEvaluatorStackSize = 20;
            }

            if (jsObject.separateFolderForImagesAndFonts == undefined) {
                jsObject.separateFolderForImagesAndFonts = false;
            }

            if (jsObject.screensLifetimeSupport == undefined) {
                jsObject.screensLifetimeSupport = false;
            }

            if (jsObject.useDockerDesktop == undefined) {
                jsObject.useDockerDesktop = true;
            }

            if ((jsObject as any).fontsAreStoredInFilesystem === true) {
                jsObject.fontExportMode = "binary";
            }

            if ((jsObject as any).fontsFilesystemPath != undefined) {
                jsObject.fileSystemPath = (jsObject as any).fontsFilesystemPath;
            }

            if (jsObject.imageExportMode == undefined) {
                jsObject.imageExportMode = "source";
            }

            if (jsObject.fontExportMode == undefined) {
                jsObject.fontExportMode = "source";
            }

            if (jsObject.fileSystemPath == undefined) {
                jsObject.fileSystemPath = "";
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            configurations: observable,
            files: observable,
            destinationFolder: observable,
            separateFolderForImagesAndFonts: observable,
            imageExportMode: observable,
            fontExportMode: observable,
            fileSystemPath: observable,
            lvglInclude: observable,
            screensLifetimeSupport: observable,
            useDockerDesktop: observable,
            generateSourceCodeForEezFramework: observable,
            compressFlowDefinition: observable,
            executionQueueSize: observable,
            expressionEvaluatorStackSize: observable,
            standaloneApp: observable,
            standaloneAppFolder: observable,
            standaloneAppId: observable,
            standaloneAppVersion: observable,
            standaloneAppCopyright: observable,
            standaloneAppWidth: observable,
            standaloneAppHeight: observable,
            standaloneAppFullScreen: observable,
            standaloneAppSingleInstance: observable
        });
    }
}

registerClass("Build", Build);

function isNotStandaloneApp(build: Build) {
    return isNotDashboardProject(build) || !build.standaloneApp;
}

////////////////////////////////////////////////////////////////////////////////

export class ImportDirective extends EezObject {
    projectFilePath: string;
    importAs: string;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "projectFilePath",
                type: PropertyType.RelativeFile,
                fileFilters: [
                    { name: "EEZ Project", extensions: ["eez-project"] },
                    { name: "All Files", extensions: ["*"] }
                ],
                isOptional: false
            },
            {
                name: "importAs",
                type: PropertyType.String,
                unique: true
            },
            {
                name: "customUI",
                displayName: "Actions",
                type: PropertyType.Any,
                computed: true,
                propertyGridRowComponent: ImportDirectiveCustomUI,
                skipSearch: true,
                hideInPropertyGrid: (importObject: ImportDirective) =>
                    !importObject.project
            }
        ],
        listLabel: (importDirective: ImportDirective, collapsed: boolean) => {
            if (!collapsed) return "";
            if (importDirective.importAs) {
                return `"${importDirective.projectFilePath}" As ${importDirective.importAs}`;
            }
            return importDirective.projectFilePath;
        },
        defaultValue: {},
        check: (object: ImportDirective, messages: IMessage[]) => {
            if (object.projectFilePath) {
                if (
                    !fileExistsSync(
                        getProjectStore(object).getAbsoluteFilePath(
                            object.projectFilePath
                        )
                    )
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            "File doesn't exists",
                            getChildOfObject(object, "projectFilePath")
                        )
                    );
                }
            } else {
                messages.push(propertyNotSetMessage(object, "projectFilePath"));
            }
        }
        /*
        ,getImportedProject: (importDirective: ImportDirective) => ({
            findReferencedObject: (
                root: IEezObject,
                referencedObjectCollectionPath: string,
                referencedObjectName: string
            ) => {
                const object = findReferencedObject(
                    root as Project,
                    referencedObjectCollectionPath,
                    referencedObjectName
                );
                if (object && getProject(object) == importDirective.project) {
                    return object;
                }
                return undefined;
            }
        })
        */
    };

    constructor() {
        super();

        makeObservable(this, {
            project: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            projectFilePath: observable,
            importAs: observable
        });
    }

    get project(): Project | undefined {
        const projectStore = getProjectStore(this);
        return this.projectFilePath
            ? projectStore.openProjectsManager.getImportDirectiveProject(this)
            : undefined;
    }
}

registerClass("ImportDirective", ImportDirective);

////////////////////////////////////////////////////////////////////////////////

export const ExtensionDirectiveCustomUI = observer((props: PropertyProps) => {
    if (props.objects.length != 1) {
        return null;
    }
    const extensionDirective = props.objects[0] as ExtensionDirective;
    return extensions.get(extensionDirective.extensionName) ? null : (
        <Button
            color="primary"
            size="small"
            onClick={() => {}}
            style={{ marginTop: 10 }}
        >
            Install
        </Button>
    );
});

export class ExtensionDirective extends EezObject {
    extensionName: string;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "extensionName",
                type: PropertyType.String,

                onSelect: async (
                    object: IEezObject,
                    propertyInfo: PropertyInfo
                ) => {
                    const project = ProjectEditor.getProject(object);

                    const extensionName =
                        await showSelectProjectExtensionDialog(
                            project.settings.general.extensions.map(
                                extension => extension.extensionName
                            )
                        );

                    updateObject(object, {
                        extensionName
                    });
                }
            },
            {
                name: "customUI",
                displayName: " ",
                type: PropertyType.Any,
                computed: true,
                propertyGridRowComponent: ExtensionDirectiveCustomUI
            }
        ],
        listLabel: (object: ExtensionDirective, collapsed: boolean) => {
            if (!collapsed) return "";
            return object.extensionName;
        },
        defaultValue: {},
        check: (object: ExtensionDirective, messages: IMessage[]) => {
            if (object.extensionName) {
                if (!object.isInstalled) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Extension ${object.extensionName} is not installed`,
                            getChildOfObject(object, "extensionName")
                        )
                    );
                }
            } else {
                messages.push(propertyNotSetMessage(object, "extensionName"));
            }
        }
    };

    constructor() {
        super();

        makeObservable(this, {
            isInstalled: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            extensionName: observable
        });
    }

    get isInstalled() {
        return (
            !this.extensionName ||
            extensions.get(this.extensionName) != undefined
        );
    }
}

registerClass("ExtensionDirective", ExtensionDirective);

////////////////////////////////////////////////////////////////////////////////

export class ResourceFile extends EezObject {
    filePath: string;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "filePath",
                type: PropertyType.RelativeFile,
                fileFilters: [{ name: "All Files", extensions: ["*"] }],
                isOptional: false
            }
        ],
        listLabel: (resourceFile: ResourceFile, collapsed: boolean) => {
            if (!collapsed) return "";
            return resourceFile.filePath;
        },
        defaultValue: {},
        check: (object: ResourceFile, messages: IMessage[]) => {
            if (object.filePath) {
                if (
                    !fileExistsSync(
                        getProjectStore(object).getAbsoluteFilePath(
                            object.filePath
                        )
                    )
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            "File doesn't exists",
                            getChildOfObject(object, "filePath")
                        )
                    );
                }
            } else {
                messages.push(propertyNotSetMessage(object, "filePath"));
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            filePath: observable
        });
    }
}

registerClass("ResourceFile", ResourceFile);

////////////////////////////////////////////////////////////////////////////////

// A variant of the styles of an EEZ-GUI project: a look of a style that a
// widget chooses (see Style.variant and Widget.variant). The id is what the
// assets store, so the ids are 1, 2, ... without holes.
// The ids of the style variants of the project of the object (as
// STYLE_VARIANT_... in features/style/style.tsx): 1 - 127, in a module project
// 128 - 254 (its variants come after the ones of its master project).
function getStyleVariantIdRange(object: IEezObject) {
    const projectStore = getProjectStore(object);
    return projectStore.masterProject &&
        ProjectEditor.getProject(object) != projectStore.masterProject
        ? { first: 128, last: 254 }
        : { first: 1, last: 127 };
}

export class StyleVariant extends EezObject {
    id: number;
    name: string;
    description?: string;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "id",
                type: PropertyType.Number,
                isOptional: false,
                unique: true
            },
            {
                name: "name",
                type: PropertyType.String,
                isOptional: false,
                unique: true
            },
            {
                name: "description",
                type: PropertyType.String
            }
        ],
        listLabel: (styleVariant: StyleVariant, collapsed: boolean) => {
            // (the tree of the settings asks for the label of the list too)
            if (Array.isArray(styleVariant)) return "Style Variants";
            if (!collapsed) return "";
            return `${styleVariant.id}: ${styleVariant.name}`;
        },
        defaultValue: {},
        newItem: async (parent: IEezObject) => {
            const styleVariants = parent as any as StyleVariant[];
            const { first } = getStyleVariantIdRange(parent);
            return createObject<StyleVariant>(
                getProjectStore(parent),
                {
                    id:
                        styleVariants.reduce(
                            (max, styleVariant) =>
                                Math.max(max, styleVariant.id || 0),
                            first - 1
                        ) + 1,
                    name: ""
                } as any,
                StyleVariant
            );
        },
        check: (object: StyleVariant, messages: IMessage[]) => {
            if (!object.name) {
                messages.push(propertyNotSetMessage(object, "name"));
            } else if (object.name == "none") {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `"none" is not a name of a style variant.`,
                        getChildOfObject(object, "name")
                    )
                );
            }

            const styleVariants = getParent(object) as any as StyleVariant[];
            const index = styleVariants.indexOf(object);
            const { first, last } = getStyleVariantIdRange(object);
            if (
                !Number.isInteger(object.id) ||
                object.id < first ||
                object.id > last
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        first == 1
                            ? `The id of a style variant is a number from 1 to ${last}.`
                            : `The id of a style variant of a module project is a number from ${first} to ${last} (the master project has the ids before).`,
                        getChildOfObject(object, "id")
                    )
                );
            } else if (
                index == styleVariants.length - 1 &&
                styleVariants.some(
                    (_, i) =>
                        !styleVariants.find(
                            styleVariant => styleVariant.id == first + i
                        )
                )
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `The ids of the style variants must be ${first} to ${
                            first + styleVariants.length - 1
                        }, without holes.`,
                        getChildOfObject(object, "id")
                    )
                );
            }

            // a variant of a module project has a name the master project
            // doesn't have
            const masterProject = getProjectStore(object).masterProject;
            if (
                object.name &&
                masterProject &&
                ProjectEditor.getProject(object) != masterProject &&
                masterProject.settings?.eezGui?.styleVariants?.find(
                    styleVariant => styleVariant.name == object.name
                )
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `The master project has a style variant "${object.name}".`,
                        getChildOfObject(object, "name")
                    )
                );
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            id: observable,
            name: observable,
            description: observable
        });
    }
}

registerClass("StyleVariant", StyleVariant);

////////////////////////////////////////////////////////////////////////////////

// A widget preset of an EEZ-GUI project: a named widget with its property
// values (its styles, its size, ...), which a widget made from the palette
// gets. A preset with the name of a widget of Studio ("Button") gives that
// widget its defaults; a preset with another name ("Value row") is one more
// entry of the palette. The widget keeps the name of its preset
// (Widget.preset), there is no link: a change of the preset doesn't change
// the widgets made from it. See getWidgetPresets.
export class WidgetPreset extends EezObject {
    name: string;
    description?: string;
    // the icon in the palette: the text of an SVG image ("<svg ...>"), the
    // icon of the widget type if not set
    icon?: string;
    // the widget with the property values of the preset; it is on no page,
    // its position and its children are not used
    widget: Widget;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String,
                isOptional: false,
                unique: true
            },
            {
                name: "description",
                type: PropertyType.String
            },
            {
                name: "widgetType",
                displayName: "Widget",
                type: PropertyType.String,
                computed: true,
                readOnlyInPropertyGrid: true
            },
            {
                name: "icon",
                displayName: "Icon (SVG)",
                type: PropertyType.MultilineText
            },
            {
                name: "widget",
                type: PropertyType.Object,
                // (the widget classes are not loaded yet here)
                get typeClass() {
                    return ProjectEditor.WidgetClass;
                },
                // edited in the settings below the properties of the preset,
                // see SettingsContent
                hideInPropertyGrid: true,
                enumerable: false,
                partOfNavigation: false,
                // a widget of a preset has no data, no action, ...
                skipChecks: true
            }
        ],
        listLabel: (widgetPreset: WidgetPreset, collapsed: boolean) => {
            // (the tree of the settings asks for the label of the list too)
            if (Array.isArray(widgetPreset)) return "Widget Presets";
            if (!collapsed) return "";
            const widget = getComponentName(widgetPreset.widgetType);
            return widget && widget != widgetPreset.name
                ? `${widgetPreset.name} (${widget})`
                : widgetPreset.name;
        },
        // the property values were JSON text, with the name of the widget
        // class next to them
        beforeLoadHook: (
            object: IEezObject,
            jsObject: any,
            project: Project
        ) => {
            // (the icon was the name of a Material icon)
            if (
                typeof jsObject.icon == "string" &&
                !jsObject.icon.trim().startsWith("<")
            ) {
                delete jsObject.icon;
            }

            if (jsObject.widget || !jsObject.widgetType) {
                return;
            }
            let values = {};
            try {
                values = JSON.parse(jsObject.properties || "{}");
            } catch (err) {}
            jsObject.widget = getPresetWidgetValues(
                project._store,
                jsObject.widgetType,
                values
            );
            delete jsObject.widgetType;
            delete jsObject.properties;
        },
        newItem: async (parent: IEezObject) => {
            const projectStore = getProjectStore(parent);

            // the widgets of the palette, with the values the palette gives
            // them
            const widgetClasses = getAllComponentClasses(
                projectStore,
                ProjectEditor.WidgetClass
            ).filter(
                widgetClass =>
                    widgetClass.id == widgetClass.name &&
                    !(
                        widgetClass.objectClass.classInfo
                            .enabledInComponentPalette &&
                        !widgetClass.objectClass.classInfo.enabledInComponentPalette(
                            projectStore.project.settings.general.projectType,
                            projectStore
                        )
                    )
            );
            if (widgetClasses.length == 0) {
                return undefined;
            }

            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Widget Preset",
                    fields: [
                        {
                            name: "name",
                            type: "string",
                            validators: [
                                validators.required,
                                validators.unique({}, parent)
                            ]
                        },
                        {
                            name: "widgetType",
                            displayName: "Widget",
                            type: "enum",
                            enumItems: widgetClasses
                                .map(widgetClass => ({
                                    id: widgetClass.name,
                                    label: getComponentName(widgetClass.name)
                                }))
                                .sort((a, b) => a.label.localeCompare(b.label))
                        },
                        {
                            name: "icon",
                            displayName: "Icon (SVG)",
                            type: "string"
                        }
                    ]
                },
                values: {
                    name: "",
                    widgetType: widgetClasses.find(
                        widgetClass => widgetClass.name == "TextWidget"
                    )
                        ? "TextWidget"
                        : widgetClasses[0].name,
                    icon: ""
                },
                dialogContext: projectStore.project
            });

            const widgetType = result.values.widgetType;
            const widgetClass = widgetClasses.find(
                widgetClass => widgetClass.name == widgetType
            );

            return createObject<WidgetPreset>(
                projectStore,
                {
                    name: result.values.name.trim(),
                    icon: result.values.icon.trim() || undefined,
                    widget: getPresetWidgetValues(
                        projectStore,
                        widgetType,
                        widgetClass?.props
                    )
                } as any,
                WidgetPreset
            );
        },
        check: (object: WidgetPreset, messages: IMessage[]) => {
            if (!object.name) {
                messages.push(propertyNotSetMessage(object, "name"));
            }

            if (!object.widget) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        "The widget preset has no widget.",
                        object
                    )
                );
            }

            if (object.icon && !getSvgIcon(object.icon)) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        "The icon is not an SVG image.",
                        getChildOfObject(object, "icon")
                    )
                );
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            description: observable,
            icon: observable,
            widget: observable
        });
    }

    // the class name of the widget ("InputEmbeddedWidget")
    get widgetType(): string {
        return this.widget ? this.widget.type : "";
    }

    // the property values a widget made from the preset gets
    get values(): { [propertyName: string]: any } {
        return this.widget ? this.widget.presetValues : {};
    }
}

// The property values of the widget of a preset: those of a new widget of
// the type, as the palette makes it, and "values" over them.
export function getPresetWidgetValues(
    projectStore: ProjectStore,
    widgetType: string,
    values: any
) {
    const result: any = {};

    const widgetClass = getClassByName(projectStore, widgetType);
    if (widgetClass) {
        Object.assign(
            result,
            getDefaultValue(projectStore, widgetClass.classInfo)
        );
        if (widgetClass.classInfo.componentDefaultValue) {
            // (not while the project is being loaded: the values depend on
            // the type of the project)
            try {
                Object.assign(
                    result,
                    widgetClass.classInfo.componentDefaultValue(projectStore)
                );
            } catch (err) {}
        }
    }

    Object.assign(result, values);

    result.type = widgetType;
    result.left = 0;
    result.top = 0;
    delete result.preset;

    return JSON.parse(JSON.stringify(result));
}

registerClass("WidgetPreset", WidgetPreset);

// The widget presets a project uses: its own, then the ones of its master
// project and of the projects it imports (the first preset with a name).
export function getWidgetPresets(project: Project): WidgetPreset[] {
    const presets: WidgetPreset[] = [];
    const add = (other: Project | undefined) => {
        for (const preset of other?.settings?.eezGui?.widgetPresets ?? []) {
            if (!presets.find(p => p.name == preset.name)) {
                presets.push(preset);
            }
        }
    };

    add(project);
    add(project.masterProject);
    for (const importDirective of project.settings?.general?.imports ?? []) {
        add(importDirective.project);
    }

    return presets;
}

////////////////////////////////////////////////////////////////////////////////

export type ProjectVersion = "v3";

export const PROJECT_TYPE_NAMES = {
    [ProjectType.UNDEFINED]: "Undefined",
    [ProjectType.FIRMWARE]: "EEZ-GUI",
    [ProjectType.FIRMWARE_MODULE]: "EEZ-GUI Library",
    [ProjectType.RESOURCE]: "BB3 MicroPython Script",
    [ProjectType.APPLET]: "BB3 Applet",
    [ProjectType.BB3_SCRIPT]: "BB3+ Script",
    [ProjectType.DASHBOARD]: "Dashboard",
    [ProjectType.LVGL]: "LVGL",
    [ProjectType.IEXT]: "IEXT",
    [ProjectType.EEZ_GUI_LITE]: "EEZ-GUI Lite"
};

export type LVGLVersion = "8.4.0" | "9.2.2" | "9.3.0" | "9.4.0" | "9.5.0";

export class General extends EezObject {
    projectVersion: ProjectVersion = "v3";
    projectType: ProjectType;
    commandsProtocol: CommandsProtocolType;
    lvglVersion: LVGLVersion;
    commandsDocFolder?: string;
    masterProject: string;
    // an EEZ-GUI project without a master project can opt out from exporting
    // its objects (undefined, older projects: exported), see exportsObjects
    exportObjects?: boolean;
    extensions: ExtensionDirective[];
    imports: ImportDirective[];
    flowSupport: boolean;
    displayWidth: number;
    displayHeight: number;
    circularDisplay: boolean;
    displayBorderRadius: number;
    darkTheme: boolean;
    colorBpp: string;
    bitmapColorFormat: string;
    //css: string;

    icon: string;
    title: string;

    description: string;
    image: string;
    keywords: string;
    targetPlatform: string;
    targetPlatformLink: string;
    author: string;
    authorLink: string;
    minStudioVersion: string;
    resourceFiles: ResourceFile[];

    hiddenWidgetLines: "visible" | "dimmed" | "hidden";
    dimmedLinesOpacity: number;

    embedBitmaps: boolean;

    embedFonts: boolean;
    cacheFonts: boolean;

    defaultStyleForUserWidgetInEditor: string;

    static classInfo: ClassInfo = {
        label: () => "General",
        properties: [
            {
                name: "projectType",
                type: PropertyType.Enum,
                enumItems: [
                    {
                        id: ProjectType.UNDEFINED,
                        label: PROJECT_TYPE_NAMES[ProjectType.UNDEFINED]
                    },
                    {
                        id: ProjectType.FIRMWARE,
                        label: PROJECT_TYPE_NAMES[ProjectType.FIRMWARE]
                    },
                    {
                        id: ProjectType.FIRMWARE_MODULE,
                        label: PROJECT_TYPE_NAMES[ProjectType.FIRMWARE_MODULE]
                    },
                    {
                        id: ProjectType.RESOURCE,
                        label: PROJECT_TYPE_NAMES[ProjectType.RESOURCE]
                    },
                    {
                        id: ProjectType.APPLET,
                        label: PROJECT_TYPE_NAMES[ProjectType.APPLET]
                    },
                    {
                        id: ProjectType.BB3_SCRIPT,
                        label: PROJECT_TYPE_NAMES[ProjectType.BB3_SCRIPT]
                    },
                    {
                        id: ProjectType.DASHBOARD,
                        label: PROJECT_TYPE_NAMES[ProjectType.DASHBOARD]
                    },
                    {
                        id: ProjectType.LVGL,
                        label: PROJECT_TYPE_NAMES[ProjectType.LVGL]
                    },
                    {
                        id: ProjectType.IEXT,
                        label: PROJECT_TYPE_NAMES[ProjectType.IEXT]
                    }
                ],
                readOnlyInPropertyGrid: (general: General) =>
                    general.projectType != ProjectType.UNDEFINED
            },
            // always "v3": the projects of the older versions are not opened
            // (see checkProjectVersion in store/serialization.ts)
            {
                name: "projectVersion",
                type: PropertyType.String,
                hideInPropertyGrid: true
            },
            {
                name: "commandsProtocol",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "SCPI", label: "SCPI" },
                    { id: "PROPRIETARY", label: "Proprietary" }
                ],
                enumDisallowUndefined: true,
                readOnlyInPropertyGrid: true,
                disabled: (general: General) =>
                    general.projectType != ProjectType.IEXT &&
                    general.projectType != ProjectType.FIRMWARE
            },
            {
                name: "lvglVersion",
                displayName: "LVGL version",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "8.4.0", label: "8.4.0" },
                    { id: "9.2.2", label: "9.2.2" },
                    { id: "9.3.0", label: "9.3.0" },
                    { id: "9.4.0", label: "9.4.0" },
                    { id: "9.5.0", label: "9.5.0" }
                ],
                enumDisallowUndefined: true,
                disabled: (general: General) =>
                    general.projectType != ProjectType.LVGL
            },
            {
                name: "commandsDocFolder",
                displayName: (object: General) =>
                    getProject(object).scpi
                        ? "SCPI documentation folder"
                        : "Commands documentation folder",
                type: PropertyType.RelativeFolder,
                disabled: (object: IEezObject) => {
                    const project = getProject(object);
                    return !project.scpi && !project.instrumentCommands;
                }
            },
            {
                name: "masterProject",
                type: PropertyType.RelativeFile,
                fileFilters: [
                    { name: "EEZ Project", extensions: ["eez-project"] },
                    { name: "All Files", extensions: ["*"] }
                ],
                disabled: (general: General) => {
                    return !(
                        general.projectType == ProjectType.RESOURCE ||
                        general.projectType == ProjectType.APPLET ||
                        general.projectType == ProjectType.BB3_SCRIPT ||
                        general.projectType == ProjectType.FIRMWARE
                    );
                }
            },
            {
                name: "exportObjects",
                displayName: "Export objects with an ID",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                // not in the file (older projects): exported
                defaultValue: true,
                disabled: (general: General) =>
                    general.projectType != ProjectType.FIRMWARE ||
                    !!general.masterProject
            },
            {
                name: "extensions",
                type: PropertyType.Array,
                typeClass: ExtensionDirective,
                defaultValue: [],
                partOfNavigation: false,
                enumerable: false,
                formText:
                    "After adding an extension, you need to reload the project to see the changes. To reload the project select 'Reload Project' from the 'File' menu.",
                disabled: (general: General) =>
                    ProjectEditor.getProject(general).projectTypeTraits.isIEXT
            },
            {
                name: "imports",
                type: PropertyType.Array,
                typeClass: ImportDirective,
                defaultValue: [],
                disabled: (general: General) => {
                    const project = getProject(general);
                    return (
                        !!project.masterProject ||
                        project.projectTypeTraits.isApplet ||
                        project.projectTypeTraits.isIEXT
                    );
                }
            },
            /*
            {
                name: "css",
                type: PropertyType.CSS
            },
            */
            {
                name: "displayWidth",
                type: PropertyType.Number,
                disabled: (general: General) =>
                    !ProjectEditor.getProject(general).projectTypeTraits
                        .hasDisplaySizeProperty
            },
            {
                name: "displayHeight",
                type: PropertyType.Number,
                disabled: (general: General) =>
                    !ProjectEditor.getProject(general).projectTypeTraits
                        .hasDisplaySizeProperty
            },
            {
                name: "circularDisplay",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: isNotLVGLProject
            },
            {
                name: "displayBorderRadius",
                type: PropertyType.Number,
                disabled: (general: General) =>
                    isNotLVGLProject(general) || general.circularDisplay
            },
            {
                name: "darkTheme",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: isNotLVGLProject
            },
            {
                name: "colorBpp",
                displayName: "Color BPP",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "16", label: "16 bit" },
                    { id: "32", label: "32 bit" }
                ],
                disabled: (general: General) => {
                    const project = getProject(general);
                    return !project.projectTypeTraits.isFirmware;
                }
            },
            {
                name: "bitmapColorFormat",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "RGB", label: "RGB" },
                    { id: "BGR", label: "BGR" }
                ],
                disabled: (general: General) => {
                    const project = getProject(general);
                    return !project.projectTypeTraits.isFirmware;
                }
            },
            {
                name: "flowSupport",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: (general: General) => {
                    return (
                        general.projectType != ProjectType.FIRMWARE &&
                        general.projectType != ProjectType.FIRMWARE_MODULE &&
                        general.projectType != ProjectType.LVGL &&
                        general.projectType != ProjectType.BB3_SCRIPT
                    );
                }
            },
            {
                name: "hiddenWidgetLines",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "visible", label: "Fully visible" },
                    { id: "dimmed", label: "Dimmed" },
                    { id: "hidden", label: "Hidden" }
                ],
                enumDisallowUndefined: true,
                disabled: (general: General) => {
                    return (
                        !general.flowSupport &&
                        general.projectType != ProjectType.DASHBOARD
                    );
                }
            },
            {
                name: "dimmedLinesOpacity",
                displayName: "Dimmed lines opacity (%)",
                type: PropertyType.Number,
                disabled: (general: General) => {
                    return (
                        (!general.flowSupport &&
                            general.projectType != ProjectType.DASHBOARD) ||
                        general.hiddenWidgetLines != "dimmed"
                    );
                }
            },
            {
                name: "embedBitmaps",
                displayName: "Embed bitmaps inside eez-project file",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true
            },
            {
                name: "embedFonts",
                displayName: "Embed fonts inside eez-project file",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: (general: General) => {
                    return general.projectType != ProjectType.LVGL;
                }
            },
            {
                name: "cacheFonts",
                displayName: "Cache font definitions",
                type: PropertyType.Boolean,
                checkboxStyleSwitch: true,
                disabled: (general: General) => {
                    return general.projectType != ProjectType.LVGL;
                }
            },
            {
                name: "defaultStyleForUserWidgetInEditor",
                type: PropertyType.ObjectReference,
                referencedObjectCollectionPath: "allStyles",
                disabled: isLVGLProject
            },
            {
                name: "title",
                type: PropertyType.String,
                disabled: isNotDashboardProject
            },
            {
                name: "icon",
                type: PropertyType.Image,
                embeddedImage: true,
                disabled: isNotDashboardProject
            },

            {
                name: "description",
                type: PropertyType.MultilineText
            },
            {
                name: "image",
                type: PropertyType.Image,
                embeddedImage: true
            },
            {
                name: "keywords",
                type: PropertyType.String
            },
            {
                name: "targetPlatform",
                displayName: (general: General) =>
                    general.projectType == ProjectType.IEXT
                        ? "Target instrument"
                        : "Target platform",
                type: PropertyType.MultilineText
            },
            {
                name: "targetPlatformLink",
                displayName: (general: General) =>
                    general.projectType == ProjectType.IEXT
                        ? "Target instrument link"
                        : "Target platform link",
                type: PropertyType.String
            },
            {
                name: "author",
                type: PropertyType.String
            },
            {
                name: "authorLink",
                type: PropertyType.String
            },
            {
                name: "minStudioVersion",
                displayName: "Min. studio version",
                type: PropertyType.String
            },
            {
                name: "resourceFiles",
                type: PropertyType.Array,
                typeClass: ResourceFile,
                defaultValue: [],
                partOfNavigation: false,
                enumerable: false,
                disabled: (general: General) =>
                    general.projectType == ProjectType.IEXT
            }
        ],
        check: (general: General, messages: IMessage[]) => {
            if (general.masterProject) {
                const projectStore = getProjectStore(general);
                if (
                    !fileExistsSync(
                        projectStore.getAbsoluteFilePath(general.masterProject)
                    )
                ) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            "File doesn't exists",
                            getChildOfObject(general, "masterProject")
                        )
                    );
                }
            }

            const projectStore = getProjectStore(general);

            if (
                projectStore.projectTypeTraits.isFirmware &&
                projectStore.projectTypeTraits.hasFlowSupport
            ) {
                if (general.displayWidth < 1 || general.displayWidth > 1280) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Display width must be between 1 and 1280 `,
                            getChildOfObject(general, "displayWidth")
                        )
                    );
                }

                if (general.displayHeight < 1 || general.displayHeight > 1280) {
                    messages.push(
                        new Message(
                            MessageType.ERROR,
                            `Display height must be between 1 and 1280 `,
                            getChildOfObject(general, "displayHeight")
                        )
                    );
                }
            }
        },
        beforeLoadHook(object: IEezObject, jsObject: any) {
            jsObject.projectVersion = "v3";

            if (!jsObject.projectType) {
                if (jsObject.masterProject) {
                    jsObject.projectType = ProjectType.RESOURCE;
                } else if (jsObject.namespace) {
                    jsObject.projectType = ProjectType.FIRMWARE_MODULE;
                } else {
                    jsObject.projectType = ProjectType.FIRMWARE;
                }
            } else {
                if (jsObject.projectType == "master") {
                    jsObject.projectType = ProjectType.FIRMWARE;
                }
            }

            if (jsObject.projectType == "firmware") {
                if (jsObject.displayWidth == undefined) {
                    jsObject.displayWidth = 480;
                }

                if (jsObject.displayHeight == undefined) {
                    jsObject.displayHeight = 272;
                }
            }

            if (jsObject.projectType == "lvgl") {
                if (jsObject.lvglVersion == undefined) {
                    jsObject.lvglVersion = "8.4.0";
                }
                if (jsObject.lvglVersion == "8.3") {
                    jsObject.lvglVersion = "8.4.0";
                } else if (jsObject.lvglVersion == "9.0") {
                    jsObject.lvglVersion = "9.2.2";
                }
            }

            if (jsObject.colorBpp == undefined) {
                jsObject.colorBpp = "16";
            }

            if (jsObject.colorFormat != undefined) {
                jsObject.bitmapColorFormat = jsObject.colorFormat;
            }
            if (jsObject.bitmapColorFormat == undefined) {
                if (
                    jsObject.projectType == ProjectType.FIRMWARE ||
                    jsObject.projectType == ProjectType.FIRMWARE_MODULE ||
                    jsObject.projectType == ProjectType.RESOURCE ||
                    jsObject.projectType == ProjectType.APPLET ||
                    jsObject.projectType == ProjectType.BB3_SCRIPT
                ) {
                    jsObject.bitmapColorFormat = jsObject.flowSupport ? "RGB" : "BGR";
                } else if (jsObject.projectType == ProjectType.LVGL) {
                    jsObject.bitmapColorFormat = "BGR";
                } else {
                    jsObject.bitmapColorFormat = "RGB";
                }
            }

            // MIGRATION TO LOW RES
            if ((window as any).__eezProjectMigration) {
                jsObject.displayWidth =
                    __eezProjectMigration.displayTargetWidth;
                jsObject.displayHeight =
                    __eezProjectMigration.displayTargetHeight;
            }

            if (jsObject.commandsDocFolder == undefined) {
                jsObject.commandsDocFolder = jsObject.scpiDocFolder;
            }

            if (
                jsObject.projectType == ProjectType.IEXT ||
                jsObject.projectType == ProjectType.FIRMWARE
            ) {
                if (jsObject.commandsProtocol == undefined) {
                    jsObject.commandsProtocol = "SCPI";
                }
            }

            if (jsObject.displayBorderRadius == undefined) {
                jsObject.displayBorderRadius = 0;
            }

            if (jsObject.hiddenWidgetLines == undefined) {
                jsObject.hiddenWidgetLines = "dimmed";
            }

            if (jsObject.dimmedLinesOpacity == undefined) {
                jsObject.dimmedLinesOpacity = "20";
            }

            if (jsObject.embedBitmaps == undefined) {
                jsObject.embedBitmaps = true;
            }

            if (jsObject.embedFonts == undefined) {
                jsObject.embedFonts = true;
            }

            if (jsObject.cacheFonts == undefined) {
                jsObject.cacheFonts = false;
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            projectVersion: observable,
            projectType: observable,
            lvglVersion: observable,
            commandsDocFolder: observable,
            masterProject: observable,
            exportObjects: observable,
            extensions: observable,
            imports: observable,
            flowSupport: observable,
            displayWidth: observable,
            displayHeight: observable,
            circularDisplay: observable,
            displayBorderRadius: observable,
            darkTheme: observable,
            colorBpp: observable,
            bitmapColorFormat: observable,
            description: observable,
            image: observable,
            keywords: observable,
            targetPlatform: observable,
            targetPlatformLink: observable,
            author: observable,
            authorLink: observable,
            minStudioVersion: observable,
            resourceFiles: observable,
            commandsProtocol: observable,
            hiddenWidgetLines: observable,
            dimmedLinesOpacity: observable,
            embedBitmaps: observable,
            embedFonts: observable,
            cacheFonts: observable,
            defaultStyleForUserWidgetInEditor: observable
        });
    }
}

registerClass("General", General);

////////////////////////////////////////////////////////////////////////////////

// the project types of an EEZ-GUI project (General.projectType)
const EEZ_GUI_SETTINGS_PROJECT_TYPES: string[] = [
    ProjectType.FIRMWARE,
    ProjectType.FIRMWARE_MODULE,
    ProjectType.RESOURCE,
    ProjectType.APPLET,
    ProjectType.BB3_SCRIPT
];

// The settings only an EEZ-GUI project has, the section "EEZ GUI" of the
// project settings: the style variants (see StyleVariant) and the widget
// presets (see WidgetPreset). A project without them has no list, and saves
// none.
export class EezGuiSettings extends EezObject {
    styleVariants?: StyleVariant[];
    widgetPresets?: WidgetPreset[];

    static classInfo: ClassInfo = {
        label: () => "EEZ GUI",
        properties: [
            {
                name: "styleVariants",
                displayName: "Style Variants",
                type: PropertyType.Array,
                typeClass: StyleVariant,
                isOptional: true,
                showOnlyChildrenInTree: false
            },
            {
                name: "widgetPresets",
                displayName: "Widget Presets",
                type: PropertyType.Array,
                typeClass: WidgetPreset,
                isOptional: true,
                showOnlyChildrenInTree: false
            }
        ],
        defaultValue: {}
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            styleVariants: observable,
            widgetPresets: observable
        });
    }
}

registerClass("EezGuiSettings", EezGuiSettings);

export class Settings extends EezObject {
    general: General;
    // only in an EEZ-GUI project
    eezGui?: EezGuiSettings;
    build: Build;

    static classInfo: ClassInfo = {
        label: () => "Settings",
        properties: [
            {
                name: "general",
                type: PropertyType.Object,
                typeClass: General,
                hideInPropertyGrid: true
            },
            {
                name: "eezGui",
                type: PropertyType.Object,
                typeClass: EezGuiSettings,
                hideInPropertyGrid: true,
                // (loaded after "general")
                isOptional: (settings: IEezObject) =>
                    EEZ_GUI_SETTINGS_PROJECT_TYPES.indexOf(
                        (settings as Settings).general?.projectType
                    ) == -1,
                enumerable: (settings: IEezObject) =>
                    (settings as Settings).eezGui != undefined
            },
            {
                name: "build",
                type: PropertyType.Object,
                typeClass: Build,
                hideInPropertyGrid: true,
                enumerable: (
                    object: IEezObject,
                    propertyInfo: PropertyInfo
                ) => {
                    const projectStore = getProjectStore(object);
                    return (
                        !projectStore.masterProjectEnabled ||
                        projectStore.project.settings.general.projectType ==
                            ProjectType.FIRMWARE
                    );
                }
            }
        ],
        // the style variants and the widget presets were in "general"
        beforeLoadHook: (
            object: IEezObject,
            jsObject: any,
            project: Project
        ) => {
            // The project has its settings from here on, not only when all
            // of them are loaded: the widget of a widget preset is loaded
            // with the settings, and the load of a widget asks for the type
            // of the project ("general", loaded first).
            if (project && !project.settings) {
                project.settings = object as Settings;
            }

            const general = jsObject?.general;
            if (!general) {
                return;
            }
            for (const name of ["styleVariants", "widgetPresets"]) {
                if (general[name] !== undefined) {
                    if (!jsObject.eezGui) {
                        jsObject.eezGui = {};
                    }
                    if (jsObject.eezGui[name] === undefined) {
                        jsObject.eezGui[name] = general[name];
                    }
                    delete general[name];
                }
            }
        },
        hideInProperties: true,
        icon: "material:settings"
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            general: observable,
            eezGui: observable,
            build: observable
        });
    }
}

registerClass("Settings", Settings);

////////////////////////////////////////////////////////////////////////////////

let projectClassInfo: ClassInfo;
let numProjectFeatures = 0;
let builtinProjectProperties: PropertyInfo[];
let projectProperties: PropertyInfo[] = [];

function getProjectClassInfo() {
    if (!projectClassInfo) {
        builtinProjectProperties = [
            {
                name: "settings",
                type: PropertyType.Object,
                typeClass: Settings,
                hideInPropertyGrid: true
            },
            {
                name: "colors",
                type: PropertyType.Array,
                typeClass: Color,
                hideInPropertyGrid: true
            },
            {
                name: "themes",
                type: PropertyType.Array,
                typeClass: Theme,
                hideInPropertyGrid: true
            },
            {
                name: "themesVersion",
                type: PropertyType.Number,
                hideInPropertyGrid: true
            }
        ];

        projectClassInfo = {
            label: () => "Project",
            properties: projectProperties,
            beforeLoadHook: (project: Project, projectJs: any) => {
                if (
                    projectJs.settings.general.projectType == ProjectType.LVGL
                ) {
                    if (projectJs.themesVersion == undefined) {
                        projectJs.themesVersion = 1;
                        projectJs.themes = [{ name: "Default" }];
                        projectJs.colors = [];
                    }

                    delete projectJs.styles;
                    delete projectJs.texts;

                    if (!projectJs.lvglGroups) {
                        projectJs.lvglGroups = {};
                    }

                    if (!projectJs.lvglGroups.groups) {
                        projectJs.lvglGroups.groups = [];
                    }
                }

                if (projectJs.data) {
                    projectJs.globalVariables = projectJs.data;
                    delete projectJs.data;
                }

                if (projectJs.globalVariables) {
                    projectJs.variables = {
                        globalVariables: projectJs.globalVariables,
                        structures: []
                    };
                    delete projectJs.globalVariables;
                }

                if (projectJs.variables) {
                    if (!projectJs.variables.enums) {
                        projectJs.variables.enums = [];
                    }

                    const enums = projectJs.variables.enums as {
                        name: string;
                        members: {
                            name: string;
                            value: number;
                        }[];
                    }[];

                    for (const globalVariable of projectJs.variables
                        .globalVariables) {
                        if (globalVariable.enumItems) {
                            try {
                                const enumItems = JSON.parse(
                                    globalVariable.enumItems
                                );

                                if (isArray(enumItems)) {
                                    const prefix = pascalCase(
                                        globalVariable.name
                                    );
                                    let name = prefix;

                                    let i = 0;
                                    while (true) {
                                        if (
                                            !enums.find(
                                                enumItem =>
                                                    enumItem.name == name
                                            )
                                        ) {
                                            break;
                                        }
                                        name = prefix + i++;
                                    }

                                    const members = enumItems.map(
                                        (name: string, value: number) => ({
                                            name,
                                            value
                                        })
                                    );

                                    enums.push({
                                        name,
                                        members
                                    });

                                    globalVariable.enum = name;
                                } else {
                                    globalVariable.enum =
                                        globalVariable.enumItems;
                                }
                            } catch (err) {
                                globalVariable.enum = globalVariable.enumItems;
                            }
                            delete globalVariable.enumItems;
                        }
                    }
                }

                if (projectJs.gui) {
                    Object.assign(projectJs, projectJs.gui);
                    delete projectJs.gui;
                }

                if (projectJs.pages) {
                    projectJs.userPages = projectJs.pages.filter(
                        (page: any) =>
                            !(
                                page.isUsedAsCustomWidget ||
                                page.isUsedAsUserWidget
                            )
                    );

                    projectJs.userWidgets = projectJs.pages.filter(
                        (page: any) =>
                            page.isUsedAsCustomWidget || page.isUsedAsUserWidget
                    );

                    delete projectJs.pages;
                }

                if (projectJs.styles) {
                    const rootStyles = [];
                    for (const style1 of projectJs.styles) {
                        if (!style1.childStyles) {
                            style1.childStyles = [];
                        }

                        if (style1.inheritFrom) {
                            let found = false;
                            for (const style2 of projectJs.styles) {
                                if (style2.name == style1.inheritFrom) {
                                    if (!style2.childStyles) {
                                        style2.childStyles = [style1];
                                    } else {
                                        style2.childStyles.push(style1);
                                    }
                                    found = true;
                                    break;
                                }
                            }
                            if (!found) {
                                style1.useStyle = style1.inheritFrom;
                                rootStyles.push(style1);
                            }
                            delete style1.inheritFrom;
                        } else {
                            rootStyles.push(style1);
                        }
                    }
                    projectJs.styles = rootStyles;
                }

                if (projectJs.settings.general.css) {
                    let ast;

                    try {
                        ast = css.parse(projectJs.settings.general.css);

                        if (ast.stylesheet) {
                            const rules = [];
                            for (const stylesheetRule of ast.stylesheet.rules) {
                                if (stylesheetRule.type == "rule") {
                                    const rule = stylesheetRule as css.Rule;
                                    if (rule.selectors) {
                                        let declarations = "";
                                        rule.declarations?.forEach(
                                            declarationOrComment => {
                                                if (
                                                    declarationOrComment.type ==
                                                    "declaration"
                                                ) {
                                                    const declaration =
                                                        declarationOrComment as css.Declaration;
                                                    declarations += `${declaration.property}: ${declaration.value};\n`;
                                                }
                                            }
                                        );

                                        if (!projectJs.styles) {
                                            projectJs.styles = [
                                                {
                                                    name: "default"
                                                }
                                            ];
                                        }

                                        for (const selector of rule.selectors) {
                                            const parts = selector.split(/\s+/);

                                            let styleName = parts[0];
                                            if (styleName.startsWith(".")) {
                                                styleName = styleName.slice(1);
                                            }

                                            const style = projectJs.styles.find(
                                                (style: any) =>
                                                    style.name == styleName
                                            );

                                            let css;
                                            if (parts.length > 1) {
                                                css = `${parts
                                                    .slice(1)
                                                    .join(
                                                        ""
                                                    )} { ${declarations} }`;
                                            } else {
                                                css = declarations;
                                            }

                                            if (style) {
                                                if (style.css) {
                                                    style.css += "\n" + css;
                                                } else {
                                                    style.css += css;
                                                }
                                            } else {
                                                projectJs.styles.push({
                                                    name: styleName,
                                                    css: declarations
                                                });
                                            }
                                        }
                                        continue;
                                    }
                                }

                                rules.push(stylesheetRule);
                            }
                            ast.stylesheet.rules = rules;
                        }

                        //console.log(ast);
                        //projectJs.settings.general.css = css.stringify(ast);
                    } catch (err) {
                        console.error(err);
                    }

                    delete projectJs.settings.general.css;
                }

                if (
                    projectJs.settings.general.projectType ==
                    ProjectType.DASHBOARD
                ) {
                    project._convertedStyles =
                        convertDashboardProjectJs(projectJs);
                }
            }
        };
    }

    let projectFeatures = ProjectEditor.extensions;
    if (numProjectFeatures != projectFeatures.length) {
        numProjectFeatures = projectFeatures.length;

        let projectFeatureProperties = projectFeatures.map(projectFeature => {
            return {
                name: projectFeature.key,
                displayName: projectFeature.displayName,
                type: projectFeature.type,
                typeClass: projectFeature.typeClass,
                isOptional: (project: Project) => {
                    if (
                        project.settings.general.projectType == ProjectType.LVGL
                    ) {
                        if (
                            projectFeature.key == "fonts" ||
                            projectFeature.key == "bitmaps" ||
                            projectFeature.key == "lvglStyles" ||
                            projectFeature.key == "lvglGroups"
                        ) {
                            return true;
                        }
                        if (
                            projectFeature.key == "styles" ||
                            projectFeature.key == "texts" ||
                            projectFeature.key == "micropython" ||
                            projectFeature.key == "bb3Script" ||
                            projectFeature.key == "extensionDefinitions" ||
                            projectFeature.key == "scpi" ||
                            projectFeature.key == "instrumentCommands" ||
                            projectFeature.key == "shortcuts"
                        ) {
                            return true;
                        }
                    } else {
                        if (
                            projectFeature.key == "lvglStyles" ||
                            projectFeature.key == "lvglGroups"
                        ) {
                            return true;
                        }
                    }
                    return !projectFeature.mandatory;
                },
                hideInPropertyGrid: true,
                check: (object: IEezObject, messages: IMessage[]) => {
                    if (projectFeature.check) {
                        projectFeature.check(
                            getProjectStore(object),
                            object,
                            messages
                        );
                    }
                },
                enumerable: projectFeature.enumerable
            } as PropertyInfo;
        });

        projectProperties.splice(
            0,
            projectProperties.length,
            ...builtinProjectProperties.concat(projectFeatureProperties)
        );
    }

    return projectClassInfo;
}

export class Project extends EezObject {
    _store!: ProjectStore;
    _isReadOnly: boolean = false;
    _isDashboardBuild: boolean = false;
    _fullyLoaded = false;
    // when the project was loaded, see informAboutConvertedStyles
    _convertedStyles: ConvertedStyle[] = [];
    _assets = new Assets(this);

    settings: Settings;
    variables: ProjectVariables;
    actions: Action[];
    userPages: Page[];
    userWidgets: Page[];
    styles: Style[];
    lvglStyles: LVGLStyles;
    lvglGroups: LVGLGroups;
    bitmaps: Bitmap[];
    fonts: Font[];
    texts: Texts;
    readme: Readme;
    bb3ModuleMetadata: BB3ModuleMetadata;
    scpi: Scpi;
    instrumentCommands: InstrumentCommands;
    shortcuts: Shortcuts;
    micropython: MicroPython;
    bb3Script: BB3Script;
    extensionDefinitions: ExtensionDefinition[];
    changes: Changes;

    colors: Color[];
    themes: Theme[];
    themesVersion: number;

    constructor() {
        super();

        makeObservable(this, {
            _themeColors: observable,
            pages: computed,
            projectName: computed,
            importDirective: computed,
            masterProject: keepAliveComputed(),
            allGlobalVariables: keepAliveComputed(),
            allVisibleGlobalVariables: keepAliveComputed(),
            importAsList: keepAliveComputed(),
            colorToIndexMap: computed,
            buildColors: keepAliveComputed(),
            projectTypeTraits: computed,
            _objectsMap: computed,
            missingExtensions: computed,
            allStyles: computed,
            allLvglStyles: computed
        });
    }

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            _fullyLoaded: observable,
            settings: observable,
            variables: observable,
            actions: observable,
            userPages: observable,
            userWidgets: observable,
            styles: observable,
            lvglStyles: observable,
            lvglGroups: observable,
            fonts: observable,
            texts: observable,
            readme: observable,
            bb3ModuleMetadata: observable,
            bitmaps: observable,
            scpi: observable,
            instrumentCommands: observable,
            shortcuts: observable,
            micropython: observable,
            bb3Script: observable,
            extensionDefinitions: observable,
            changes: observable,
            colors: observable,
            themes: observable,

            setThemeColor: action
        });
    }

    get _objectsMap() {
        const objectsMap = new Map<string, EezObject>();

        for (const object of visitObjects(this)) {
            if (object instanceof EezObject) {
                objectsMap.set(object.objID, object);
            }
        }

        return objectsMap;
    }

    get pages() {
        return [...this.userPages, ...this.userWidgets];
    }

    get projectTypeTraits() {
        return createProjectTypeTraits(this);
    }

    // The objects with an id are exported (the module projects use them): not
    // by a project with a master project, and an EEZ-GUI project can opt out
    // (General.exportObjects).
    get exportsObjects() {
        const general = this.settings.general;
        return (
            !general.masterProject &&
            (general.projectType != ProjectType.FIRMWARE ||
                general.exportObjects !== false)
        );
    }

    get projectName() {
        if (this._store.project === this) {
            return this._store.filePath
                ? getFileNameWithoutExtension(this._store.filePath)
                : "<current project>";
        }

        if (this.importDirective) {
            return getFileNameWithoutExtension(
                this._store.getAbsoluteFilePath(
                    this.importDirective.projectFilePath
                )
            );
        }

        if (this._store.project.masterProject == this) {
            return getFileNameWithoutExtension(
                this._store.project.settings.general.masterProject
            );
        }

        throw "unknown project";
    }

    get importDirective() {
        return this._store.project.settings.general.imports.find(
            importDirective => importDirective.project === this
        );
    }

    static get classInfo(): ClassInfo {
        return getProjectClassInfo();
    }

    get masterProject(): Project | undefined {
        return this._store.openProjectsManager.getMasterProject(this);
    }

    get allGlobalVariables() {
        let allVariables = [];

        for (const project of this._store.openProjectsManager.projects) {
            if (project.variables) {
                allVariables.push(...project.variables.globalVariables);
            }
        }

        if (this.masterProject) {
            if (this.masterProject.variables) {
                for (const variable of this.masterProject.variables
                    .globalVariables) {
                    if (variable.id != undefined) {
                        allVariables.push(variable);
                    }
                }
            }
        }

        return allVariables;
    }

    get allVisibleGlobalVariables() {
        let allVariables = this.variables
            ? [...this.variables.globalVariables]
            : [];
        for (const importDirective of this.settings.general.imports) {
            if (importDirective.project) {
                allVariables.push(
                    ...importDirective.project.variables.globalVariables
                );
            }
        }
        if (this.masterProject) {
            if (this.masterProject.variables) {
                for (const variable of this.masterProject.variables
                    .globalVariables) {
                    if (variable.id != undefined) {
                        allVariables.push(variable);
                    }
                }
            }
        }
        return allVariables;
    }

    get importAsList() {
        return this.settings.general.imports
            .filter(importDirective => !!importDirective.importAs)
            .map(importDirective => importDirective.importAs);
    }

    get allActions() {
        let allActions = this.actions;
        for (const importDirective of this.settings.general.imports) {
            if (importDirective.project) {
                allActions.push(...importDirective.project.actions);
            }
        }
        return allActions;
    }

    _themeColors = new Map<string, string>();

    getThemeColor(themeId: string, colorId: string) {
        return this._themeColors.get(themeId + colorId) || "#000000";
    }

    setThemeColor(themeId: string, colorId: string, color: string) {
        this._themeColors.set(themeId + colorId, color);
    }

    get colorToIndexMap() {
        const map = new Map<String, number>();
        this.colors.forEach((color, i) => map.set(color.name, i));
        return map;
    }

    get buildColors() {
        const colors: Color[] = [];

        const projectWithThemes = getProjectWithThemes(this._store);

        for (const color of projectWithThemes.colors) {
            const id = color.id;
            if (id != undefined) {
                colors[id] = color;
            }
        }

        for (const color of projectWithThemes.colors) {
            const id = color.id;
            if (id == undefined) {
                let j;
                for (j = 0; j < colors.length; j++) {
                    if (colors[j] == undefined) {
                        colors[j] = color;
                        break;
                    }
                }
                if (j == colors.length) {
                    colors.push(color);
                }
            }
        }

        for (let i = 0; i < colors.length; i++) {
            if (!colors[i]) {
                for (let j = i + 1; j < colors.length; j++) {
                    if (colors[j]) {
                        colors[i] = colors[j];
                        break;
                    }
                }
            }
        }

        return colors;
    }

    toColorBpp(colorStr: string) {
        if (this.projectTypeTraits.isFirmware && this.settings.general.colorBpp == "16") {
            return to16bitsColor(colorStr);
        } else {
            return colorStr;
        }
    }

    enableTabs(projectType?: ProjectType, flowSupport?: boolean) {
        const layoutModels = this._store.layoutModels;

        function enableTab(
            layoutModel: FlexLayout.Model,
            tabId: string,
            tabJson: FlexLayout.IJsonTabNode,
            addNextToTabId: string,
            enabled: boolean
        ) {
            if (enabled) {
                if (!layoutModel.getNodeById(tabId)) {
                    const addNexToTab = layoutModel.getNodeById(
                        addNextToTabId
                    ) as FlexLayout.TabNode;

                    if (addNexToTab) {
                        layoutModel.doAction(
                            FlexLayout.Actions.addNode(
                                tabJson,
                                addNexToTab.getParent()!.getId(),
                                FlexLayout.DockLocation.CENTER,
                                -1,
                                false
                            )
                        );
                    } else if (tabId == LayoutModels.COMPONENTS_PALETTE_TAB_ID) {
                        // there is no Properties tab when the Properties
                        // dialog is used, put it on the right side of the editors
                        const editorsTabSet = layoutModel.getNodeById(
                            LayoutModels.EDITOR_MODE_EDITORS_TABSET_ID
                        );
                        if (editorsTabSet instanceof FlexLayout.TabSetNode) {
                            layoutModels.addTabNextToTabSet(
                                layoutModel,
                                tabJson,
                                editorsTabSet,
                                FlexLayout.DockLocation.RIGHT,
                                1 / 4
                            );
                        }
                    }
                }
            } else {
                layoutModel.doAction(FlexLayout.Actions.deleteTab(tabId));
            }
        }

        function enableTabOnBorder(
            layoutModel: FlexLayout.Model,
            tabId: string,
            tabJson: FlexLayout.IJsonTabNode,
            borderLocation: FlexLayout.DockLocation,
            enabled: boolean
        ) {
            if (enabled) {
                if (!layoutModel.getNodeById(tabId)) {
                    const borderNode = layoutModel.getNodeById(
                        "border_" + borderLocation.getName()
                    );

                    if (borderNode) {
                        layoutModel.doAction(
                            FlexLayout.Actions.addNode(
                                tabJson,
                                borderNode.getId(),
                                FlexLayout.DockLocation.CENTER,
                                -1,
                                false
                            )
                        );
                    }
                }
            } else {
                layoutModel.doAction(FlexLayout.Actions.deleteTab(tabId));
            }
        }

        if (projectType == undefined) {
            projectType = this.settings.general.projectType;
        }

        if (flowSupport == undefined) {
            flowSupport =
                this.projectTypeTraits.hasFlowSupport &&
                !this.projectTypeTraits.isIEXT;
        }

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.STYLES_TAB_ID,
            LayoutModels.STYLES_TAB,
            FlexLayout.DockLocation.RIGHT,
            this.styles != undefined || this.lvglStyles != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.LVGL_GROUPS_TAB_ID,
            LayoutModels.LVGL_GROUPS_TAB,
            FlexLayout.DockLocation.RIGHT,
            this.lvglGroups != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.FONTS_TAB_ID,
            LayoutModels.FONTS_TAB,
            FlexLayout.DockLocation.RIGHT,
            this.fonts != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.BITMAPS_TAB_ID,
            LayoutModels.BITMAPS_TAB,
            FlexLayout.DockLocation.RIGHT,
            this.bitmaps != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.THEMES_TAB_ID,
            LayoutModels.THEMES_TAB,
            FlexLayout.DockLocation.RIGHT,
            true //!this.projectTypeTraits.isLVGL
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.TEXTS_TAB_ID,
            LayoutModels.TEXTS_TAB,
            FlexLayout.DockLocation.LEFT,
            this.texts != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.SCPI_TAB_ID,
            LayoutModels.SCPI_TAB,
            FlexLayout.DockLocation.LEFT,
            this.scpi != undefined
        );
        enableTabOnBorder(
            this._store.layoutModels.rootEditorForIEXT,
            LayoutModels.SCPI_TAB_ID,
            LayoutModels.SCPI_TAB,
            FlexLayout.DockLocation.LEFT,
            this.scpi != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.INSTRUMENT_COMMANDS_TAB_ID,
            LayoutModels.INSTRUMENT_COMMANDS_TAB,
            FlexLayout.DockLocation.LEFT,
            this.instrumentCommands != undefined
        );
        enableTabOnBorder(
            this._store.layoutModels.rootEditorForIEXT,
            LayoutModels.INSTRUMENT_COMMANDS_TAB_ID,
            LayoutModels.INSTRUMENT_COMMANDS_TAB,
            FlexLayout.DockLocation.LEFT,
            this.instrumentCommands != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.EXTENSION_DEFINITIONS_TAB_ID,
            LayoutModels.EXTENSION_DEFINITIONS_TAB,
            FlexLayout.DockLocation.LEFT,
            this.extensionDefinitions != undefined
        );

        enableTabOnBorder(
            this._store.layoutModels.rootEditor,
            LayoutModels.CHANGES_TAB_ID,
            LayoutModels.CHANGES_TAB,
            FlexLayout.DockLocation.LEFT,
            this.changes != undefined
        );
        enableTabOnBorder(
            this._store.layoutModels.rootEditorForIEXT,
            LayoutModels.CHANGES_TAB_ID,
            LayoutModels.CHANGES_TAB,
            FlexLayout.DockLocation.LEFT,
            this.changes != undefined
        );

        enableTab(
            this._store.layoutModels.rootEditor,
            LayoutModels.BREAKPOINTS_TAB_ID,
            LayoutModels.BREAKPOINTS_TAB,
            LayoutModels.COMPONENTS_PALETTE_TAB_ID,
            flowSupport
        );

        enableTab(
            this._store.layoutModels.rootEditor,
            LayoutModels.COMPONENTS_PALETTE_TAB_ID,
            LayoutModels.COMPONENTS_PALETTE_TAB,
            LayoutModels.PROPERTIES_TAB_ID,
            settingsController.showComponentsPaletteInProjectEditor
        );
    }

    get missingExtensions() {
        return this.settings.general.extensions.filter(
            extension => !extension.isInstalled
        );
    }

    get allStyles() {
        const styles: Style[] = [];

        // the styles of an eez-gui-lite project have no child styles
        function addStyles(style: Style) {
            styles.push(style);
            for (const childStyle of style.childStyles ?? []) {
                addStyles(childStyle);
            }
        }

        if (this.styles) {
            for (const style of this.styles) {
                addStyles(style);
            }
        }

        return styles;
    }

    get allLvglStyles() {
        const lvglStyles: LVGLStyle[] = [];

        function addStyles(style: LVGLStyle) {
            lvglStyles.push(style);
            for (const childStyle of style.childStyles) {
                addStyles(childStyle);
            }
        }

        if (this.lvglStyles) {
            for (const style of this.lvglStyles.styles) {
                addStyles(style);
            }
        }

        return lvglStyles;
    }
}

registerClass("Project", Project);

////////////////////////////////////////////////////////////////////////////////
