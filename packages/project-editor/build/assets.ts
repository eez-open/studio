import type { BuildResult } from "project-editor/store/features";

import {
    EezObject,
    getProperty,
    MessageType,
    ProjectType
} from "project-editor/core/object";

import {
    Project,
    BuildConfiguration,
    getProject,
    findAction,
    findPage,
    findBitmap,
    findStyle,
    findFont,
    findVariable
} from "project-editor/project/project";

import {
    Style,
    getStyleProperty,
    getStyleVariantId,
    hasModuleVariantStyles,
    WIDGET_VARIANT_NONE
} from "project-editor/features/style/style";
import { Page } from "project-editor/features/page/page";
import { Font } from "project-editor/features/font/font";
import { Bitmap } from "project-editor/features/bitmap/bitmap";
import { Action } from "project-editor/features/action/action";
import { Variable } from "project-editor/features/variable/variable";
import { Flow } from "project-editor/flow/flow";
import {
    Component,
    ComponentInput,
    isFlowProperty,
    Widget
} from "project-editor/flow/component";

import { buildActions, buildActionNames } from "project-editor/build/actions";
import {
    buildFlowGlobalVariablesEnum,
    buildVariableNames,
    buildVariables
} from "project-editor/build/variables";
import {
    buildGuiStylesData,
    buildGuiStylesEnum
} from "project-editor/build/styles";
import {
    buildGuiFontsData,
    buildGuiFontsEnum
} from "project-editor/build/fonts";
import {
    getGuiBitmaps,
    GuiBitmap,
    writeGuiBitmapsData
} from "project-editor/build/bitmaps";
import { buildGuiColors } from "project-editor/build/themes";
import {
    buildFlowData,
    buildFlowDefs,
    buildFlowStructs,
    buildFlowStructValues,
    buildFlowEnums
} from "project-editor/build/flows";
import { buildGuiBitmapsEnum } from "project-editor/build/bitmaps";
import {
    buildGuiThemesEnum,
    buildGuiColorsEnum
} from "project-editor/build/themes";
import { buildWidget } from "project-editor/build/widgets";
import { FlowValue, getValueType } from "project-editor/build/values";
import {
    getClassInfo,
    getObjectPathAsString,
    propertyNotFoundMessage,
    Section
} from "project-editor/store";
import { visitObjects } from "project-editor/core/search";
import { ValueType } from "project-editor/features/variable/value-type";

import {
    dumpData,
    getName,
    NamingConvention,
    TAB
} from "project-editor/build/helper";
import {
    FIRST_DASHBOARD_ACTION_COMPONENT_TYPE,
    FIRST_DASHBOARD_WIDGET_COMPONENT_TYPE,
    FIRST_LVGL_WIDGET_COMPONENT_TYPE
} from "project-editor/flow/components/component-types";

import { DummyDataBuffer, DataBuffer } from "project-editor/build/data-buffer";

import { LVGLBuild } from "project-editor/lvgl/build";
import { ProjectEditor } from "project-editor/project-editor-interface";
import type { AssetsMap } from "eez-studio-types";
import { isDashboardProject } from "project-editor/project/project-type-traits";
import type { LVGLStyle } from "project-editor/lvgl/style";
import { buildEezGuiLiteSections } from "project-editor/eez-gui-lite/build";
import { ColorFormat } from "project-editor/features/style/color-format";
import type { Color } from "project-editor/features/style/theme";
import { isBB3ModuleField as isBB3ModuleFieldSwitchOn } from "project-editor/features/variable/bb3-module-field-unit";
import {
    BB3_MODULE_ACTION_INDEX_FIRST,
    getBB3ModuleActions
} from "project-editor/features/action/bb3-module-action";

export { DummyDataBuffer, DataBuffer } from "project-editor/build/data-buffer";

export const PATH_SEPARATOR = "//";

// The editor build: the page editor draws an EEZ-GUI page with the framework
// WASM (see build/editor-build.ts). The assets hold the edited page (page 1)
// and the user widgets it uses, no actions, and
// all the styles, fonts and bitmaps in a fixed order. Widget properties are what
// the editor shows. Nothing is written to the Output panel.
export interface EditorBuild {
    page: Page;
    userWidgetPages: Page[];
    // the preview background of a user widget page opened in its editor (a
    // theme color name or a color value): the page is drawn with a copy of its
    // style that has this background color
    pageBackgroundColor?: string;
    getWidgetPropertyExpression(
        widget: Widget,
        propertyName: string,
        expressionType: string | undefined,
        expression: string
    ): string;
    // filled by the build: the offset of every widget (and page) in the data
    // buffer (buildEditorAssets adds the header), see
    // EezGuiEditorWasm.getWidgetBoxes
    widgetOffsets?: Map<number, Widget | Page>;
    // The variant a widget is drawn in instead of its Variant (the rules have
    // no value in the editor): the name of a variant, WIDGET_VARIANT_NONE, or
    // undefined for its Variant.
    getVariantPreview?: (widget: Widget) => string | undefined;
}

// the project store as the editor build sees it: the Output panel messages are
// dropped (the build only writes them)
const silentOutputSectionsStore = new Proxy(
    {},
    { get: () => () => {} }
);
const silentProjectStores = new WeakMap<object, any>();
function getSilentProjectStore<T extends object>(projectStore: T): T {
    let silentProjectStore = silentProjectStores.get(projectStore);
    if (!silentProjectStore) {
        silentProjectStore = new Proxy(projectStore, {
            get(target, property) {
                if (property == "outputSectionsStore") {
                    return silentOutputSectionsStore;
                }
                return Reflect.get(target, property, target);
            }
        });
        silentProjectStores.set(projectStore, silentProjectStore);
    }
    return silentProjectStore;
}

export class Assets {
    projects: Project[];

    globalVariables: Variable[];
    nativeGlobalVariables: Variable[];

    actions: Action[];
    // the module actions of a BB3+ module project (buildFiles), index is the
    // action id, see bb3-module-action.ts
    bb3ModuleActions: Action[] = [];
    pages: (Page | undefined)[];
    styles: Style[];
    lvglStyles: LVGLStyle[];
    fonts: Font[];
    bitmaps: Bitmap[];
    colors: string[];

    flows: (Flow | undefined)[];

    flowStates = new Map<
        Flow,
        {
            index: number;
            componentIndexes: Map<Component, number>;

            componentInputIndexes: Map<string, number>;
            commponentInputs: ComponentInput[];

            flowWidgetDataIndexes: Map<string, number>;
            flowWidgetDataIndexToComponentPropertyValue: Map<
                number,
                {
                    componentIndex: number;
                    propertyValueIndex: number;
                }
            >;
            flowWidgetFromDataIndex: Map<number, Widget>;

            flowWidgetActionIndexes: Map<string, number>;
            flowWidgetActionIndexToComponentOutput: Map<
                number,
                {
                    componentIndex: number;
                    componentOutputIndex: number;
                }
            >;
            flowWidgetFromActionIndex: Map<number, Widget>;
        }
    >();

    jsonValues: any[] = [];

    constants: FlowValue[] = [];
    constantsMap = new Map<
        undefined | boolean | number | string | object,
        number
    >();

    map: AssetsMap = {
        flows: [],
        flowIndexes: {},
        actionFlowIndexes: {},
        jsonValues: [],
        constants: [],
        globalVariables: [],
        dashboardComponentTypeToNameMap: {},
        types: [],
        typeIndexes: {},
        displayWidth: 0,
        displayHeight: 0,
        bitmaps: [],
        lvglWidgetIndexes: {},
        lvglWidgetGeneratedIdentifiers: {}
    };

    dashboardComponentClassNameToComponentIdMap: {
        [name: string]: number;
    } = {};
    nextDashboardActionComponentId = FIRST_DASHBOARD_ACTION_COMPONENT_TYPE;
    nextDashboardWidgetComponentId = FIRST_DASHBOARD_WIDGET_COMPONENT_TYPE;
    nextLVGLWidgetComponentId = FIRST_LVGL_WIDGET_COMPONENT_TYPE;
    dashboardComponentTypeToNameMap: {
        [componentType: number]: string;
    } = {};

    // text ids used in T"..." expressions, collected during the flow build
    // (LVGL only), emitted in screens.c for "lv_i18n extract"
    lvglTranslatedTextIds = new Set<string>();

    isUsingCrypyoSha256: boolean = false;

    lvglBuild: LVGLBuild;

    // the data buffer of the build (not the one of a dry run)
    dataBuffer: DataBuffer | undefined;

    get projectStore() {
        return this.editorBuild
            ? getSilentProjectStore(this.rootProject._store)
            : this.rootProject._store;
    }

    // When running FIRMWARE project with master project in the Studio simulator,
    // master project assets used by this project are built as part of this project.
    // Styles, fonts and bitmaps are added on first use. Pages, actions and
    // global variables must be known in advance (because of flow and variable
    // indexes), so used ones are collected in missingMasterProjectAssets and
    // the Assets is constructed again with them in includedMasterProjectAssets
    // (see createAssets). The page editor draws a page with these assets only,
    // so its build includes them for every project type with a master project
    // (an applet, a BB3+ script).
    get isMasterProjectIncluded() {
        return (
            this.option == "buildAssets" &&
            !!this.projectStore.masterProject &&
            (this.projectStore.project.settings.general.projectType ==
                ProjectType.FIRMWARE ||
                this.editorBuild != undefined)
        );
    }

    // Master project which assets are NOT part of this build
    // (i.e. they are referenced by ID and child assets are using negative indexes)
    get masterProject() {
        return this.isMasterProjectIncluded
            ? undefined
            : this.projectStore.masterProject;
    }

    collectProjects(project: Project) {
        if (this.projects.indexOf(project) === -1) {
            this.projects.push(project);
            for (const importDirective of project.settings.general.imports) {
                if (importDirective.project) {
                    this.collectProjects(importDirective.project);
                }
            }
        }
    }

    // asset ID's are irrelevant when master project is included
    getAssetId(asset: { id?: number | undefined }) {
        return this.isMasterProjectIncluded ? undefined : asset.id;
    }

    isIncludedMasterProjectAsset(asset: EezObject) {
        return (
            this.isMasterProjectIncluded &&
            getProject(asset) == this.projectStore.masterProject
        );
    }

    // returns true if master project asset is used but not yet included
    markMasterProjectAssetUsed(asset: EezObject) {
        if (
            this.isIncludedMasterProjectAsset(asset) &&
            !this.includedMasterProjectAssets.has(asset)
        ) {
            this.missingMasterProjectAssets.add(asset);
            return true;
        }
        return false;
    }

    markMasterProjectActionUsed(object: EezObject, actionName: string) {
        const action = findAction(getProject(object), actionName);
        if (action) {
            this.markMasterProjectAssetUsed(action);
        }
    }

    getAssets<T>(
        getCollection: (project: Project) => T[],
        assetIncludePredicate: (asset: T) => boolean
    ) {
        const assets = [];
        for (const project of this.projects) {
            const collection = getCollection(project);
            if (collection) {
                assets.push(...collection.filter(assetIncludePredicate));
            }
        }
        if (this.isMasterProjectIncluded) {
            const collection = getCollection(this.projectStore.masterProject!);
            if (collection) {
                assets.push(
                    ...collection.filter(
                        asset =>
                            this.includedMasterProjectAssets.has(
                                asset as EezObject
                            ) && assetIncludePredicate(asset)
                    )
                );
            }
        }
        return assets;
    }

    missingMasterProjectAssets = new Set<EezObject>();

    constructor(
        public rootProject: Project,
        buildConfiguration: BuildConfiguration | undefined,
        public option: "check" | "buildAssets" | "buildFiles",
        public includedMasterProjectAssets = new Set<EezObject>(),
        public editorBuild?: EditorBuild,
        // the assets of the previous editor build of the same page (see
        // adoptSeed)
        seed?: Assets
    ) {
        this.map.displayWidth = rootProject.settings.general.displayWidth;
        this.map.displayHeight = rootProject.settings.general.displayHeight;

        if (rootProject.projectTypeTraits.isLVGL) {
            this.lvglBuild = new LVGLBuild(this);
            this.lvglBuild.firtsPassStart();
        }

        // the editor build runs on every change, it adds the types it needs
        if (!this.editorBuild) {
            this.projectStore.typesStore.reset();
        }

        this.getConstantIndex(undefined, "undefined"); // undefined has value index 0
        this.getConstantIndex(null, "null"); // null has value index 1

        this.projects = [];
        this.collectProjects(rootProject);

        const assetIncludePredicate = (asset: Variable | Action | Page) =>
            !buildConfiguration ||
            !asset.usedIn ||
            asset.usedIn.indexOf(buildConfiguration.name) !== -1;

        //
        // pages
        //
        this.pages = [];

        this.getAssets<Page>(
            project => project.pages,
            page => assetIncludePredicate(page) && this.getAssetId(page) != undefined
        ).forEach(page => (this.pages[page.id! - 1] = page));

        this.getAssets<Page>(
            project => project.pages,
            page => assetIncludePredicate(page) && this.getAssetId(page) == undefined
        ).forEach(page => this.pages.push(page));

        let missingPageIDs = [];
        for (let i = 0; i < this.pages.length; i++) {
            if (!this.pages[i]) {
                missingPageIDs.push(i + 1);
            }
        }

        if (missingPageIDs.length > 0) {
            this.projectStore.outputSectionsStore.write(
                Section.OUTPUT,
                MessageType.WARNING,
                `Missing page with ID's: ${missingPageIDs.join(", ")}`,
                this.rootProject
            );
        }

        if (this.editorBuild) {
            this.pages = [
                this.editorBuild.page,
                ...this.editorBuild.userWidgetPages
            ];
        }

        //
        // flows
        //
        this.flows = this.editorBuild
            ? [...this.pages]
            : [
                  ...this.pages,
                  ...this.getAssets<Action>(
                      project =>
                          project.actions.filter(
                              action =>
                                  (this.option == "buildAssets" &&
                                      this.getAssetId(action) == undefined) ||
                                  action.implementationType == "flow"
                          ),
                      assetIncludePredicate
                  )
              ];

        this.flows.forEach(flow => flow && this.getFlowState(flow));

        //

        const hasFlowSupport = this.projectStore.projectTypeTraits.hasFlowSupport;

        //
        // global variables
        //
        const isBB3ModuleField = (globalVariable: Variable) =>
            this.projectStore.project.bb3ModuleMetadata &&
            isBB3ModuleFieldSwitchOn(globalVariable);

        const nonNativeVariables = hasFlowSupport ? this.getAssets<Variable>(
            project =>
                project.variables ? project.variables.globalVariables : [],
            globalVariable =>
                assetIncludePredicate(globalVariable) &&
                !isBB3ModuleField(globalVariable) &&
                ((this.option != "buildFiles" && this.getAssetId(globalVariable) == undefined) ||
                    !globalVariable.native)
        ) : [];

        const nativeVariables: Variable[] = [];
        this.getAssets<Variable>(
            project =>
                project.variables ? project.variables.globalVariables : [],
            globalVariable =>
                assetIncludePredicate(globalVariable) &&
                !isBB3ModuleField(globalVariable) &&
                (!hasFlowSupport || globalVariable.native) &&
                this.getAssetId(globalVariable) != undefined
        ).forEach(
            globalVariable =>
                (nativeVariables[globalVariable.id! - 1] = globalVariable)
        );

        this.getAssets<Variable>(
            project =>
                project.variables ? project.variables.globalVariables : [],
            globalVariable =>
                assetIncludePredicate(globalVariable) &&
                !isBB3ModuleField(globalVariable) &&
                this.option == "buildFiles" &&
                (!hasFlowSupport || globalVariable.native) &&
                this.getAssetId(globalVariable) == undefined
        ).forEach(globalVariable => nativeVariables.push(globalVariable));

        for (let i = 0; i < nativeVariables.length; i++) {
            if (!nativeVariables[i]) {
                this.projectStore.outputSectionsStore.write(
                    Section.OUTPUT,
                    MessageType.WARNING,
                    `Missing global variable with ID = ${i + 1}`,
                    this.rootProject.variables.globalVariables
                );
                for (let j = 0; j < nativeVariables.length; j++) {
                    if (nativeVariables[j]) {
                        nativeVariables[i] = nativeVariables[j];
                        break;
                    }
                }
            }
        }

        this.globalVariables = [
            // first non-native
            ...nonNativeVariables,
            // than native
            ...nativeVariables
        ];
        this.nativeGlobalVariables = nativeVariables;

        //
        // actions
        //
        const nonNativeActions = hasFlowSupport ? this.getAssets<Action>(
            project => project.actions,
            action =>
                assetIncludePredicate(action) &&
                ((this.option != "buildFiles" && this.getAssetId(action) == undefined) ||
                    action.implementationType != "native")
        ) : [];

        const nativeActions: Action[] = [];
        this.getAssets<Action>(
            project => project.actions,
            action =>
                assetIncludePredicate(action) &&
                (!hasFlowSupport || action.implementationType == "native") &&
                this.getAssetId(action) != undefined
        ).forEach(action => (nativeActions[action.id! - 1] = action));

        this.getAssets<Action>(
            project => project.actions,
            action =>
                assetIncludePredicate(action) &&
                this.option == "buildFiles" &&
                (!hasFlowSupport || action.implementationType == "native") &&
                this.getAssetId(action) == undefined
        ).forEach(action => nativeActions.push(action));

        for (let i = 0; i < nativeActions.length; i++) {
            if (!nativeActions[i]) {
                this.projectStore.outputSectionsStore.write(
                    Section.OUTPUT,
                    MessageType.WARNING,
                    `Missing action with ID = ${i + 1}`,
                    this.rootProject.actions
                );
                for (let j = 0; j < nativeActions.length; j++) {
                    if (nativeActions[j]) {
                        nativeActions[i] = nativeActions[j];
                        break;
                    }
                }
            }
        }

        this.actions = this.editorBuild
            ? []
            : [
                  // first non-native
                  ...nonNativeActions,
                  // than native
                  ...nativeActions
              ];

        // A BB3+ module project: its native actions are module actions, run by
        // the module firmware. They have no flow state; their flow index is
        // above the native action indexes of BB3+ (see getFlowIndex).
        if (this.option == "buildFiles" && !this.editorBuild) {
            this.bb3ModuleActions = getBB3ModuleActions(this.rootProject);
        }

        // A BB3+ Script project with flow: the native actions get the flow
        // indexes after the flows in their order, so the native action index
        // of a call (flow index - number of flows) is the index among the
        // native actions (the script serves them, BB3+ finds the name).
        if (
            !this.editorBuild &&
            this.projectStore.projectTypeTraits.isBB3Script &&
            hasFlowSupport
        ) {
            nativeActions.forEach(action => action && this.getFlowState(action));
        }

        //
        // styles
        //
        this.styles = [];
        this.lvglStyles = [];
        this.getAssets<Style>(
            project => project.allStyles,
            style => this.getAssetId(style) != undefined
        ).forEach(style => (this.styles[style.id! - 1] = style));
        // the editor build has all of them, so their indexes don't depend on
        // the page (see EditorBuild)
        this.getAssets<Style>(
            project => project.allStyles,
            style =>
                this.getAssetId(style) == undefined &&
                (style.alwaysBuild || this.editorBuild != undefined)
        ).forEach(style => this.styles.push(style));

        //
        // fonts
        //
        this.fonts = [];
        this.getAssets<Font>(
            project => project.fonts,
            font => this.getAssetId(font) != undefined
        ).forEach(font => (this.fonts[font.id! - 1] = font));
        this.getAssets<Font>(
            project => project.fonts,
            font =>
                this.getAssetId(font) == undefined &&
                (font.alwaysBuild || this.editorBuild != undefined)
        ).forEach(font => this.fonts.push(font));
        for (let i = 0; i < this.fonts.length; i++) {
            if (!this.fonts[i]) {
                this.projectStore.outputSectionsStore.write(
                    Section.OUTPUT,
                    MessageType.WARNING,
                    `Missing font with ID = ${i + 1}`,
                    this.rootProject.fonts
                );
                for (let j = 0; j < this.fonts.length; j++) {
                    if (this.fonts[j]) {
                        this.fonts[i] = this.fonts[j];
                        break;
                    }
                }
            }
        }
        //
        // bitmaps
        //
        this.bitmaps = [];
        this.getAssets<Bitmap>(
            project => project.bitmaps,
            bitmap => this.getAssetId(bitmap) != undefined
        ).forEach(bitmap => (this.bitmaps[bitmap.id! - 1] = bitmap));
        this.getAssets<Bitmap>(
            project => project.bitmaps,
            bitmap =>
                this.getAssetId(bitmap) == undefined &&
                (bitmap.alwaysBuild ||
                    isDashboardProject(this.projectStore.project) ||
                    this.editorBuild != undefined)
        ).forEach(bitmap => this.bitmaps.push(bitmap));
        for (let i = 0; i < this.bitmaps.length; i++) {
            if (!this.bitmaps[i]) {
                this.projectStore.outputSectionsStore.write(
                    Section.OUTPUT,
                    MessageType.WARNING,
                    `Missing bitmap with ID = ${i + 1}`,
                    this.rootProject.bitmaps
                );
                for (let j = 0; j < this.bitmaps.length; j++) {
                    if (this.bitmaps[j]) {
                        this.bitmaps[i] = this.bitmaps[j];
                        break;
                    }
                }
            }
        }

        //
        // colors
        //
        this.colors = [];

        //
        this.initialLists = {
            styles: [...this.styles],
            fonts: [...this.fonts],
            bitmaps: [...this.bitmaps],
            flows: [...this.flows]
        };

        if (seed && this.adoptSeed(seed)) {
            return;
        }

        // The dry run: everything is built once without writing, so that the
        // lists (styles, fonts, bitmaps, colors, constants) and the indexes
        // of the flows are complete before the first of them is written.
        // The real build writes nested objects late, after the lists.
        const dummyDataBuffer = new DummyDataBuffer(this.utf8Support);
        buildGuiDocumentData(this, dummyDataBuffer);
        buildGuiStylesData(this, dummyDataBuffer);
        buildFlowData(this, dummyDataBuffer);
    }

    ////////////////////////////////////////////////////////////////////////////
    // The editor build of a page runs after every change, and most changes
    // add nothing to the lists. So instead of the dry run it takes the lists
    // and the flow indexes of the previous build of the page (the seed), and
    // after the build it is checked (isSeedComplete): if the build added
    // something, or didn't use an index of a flow (a widget is gone), the
    // result is dropped and the page is built again with the dry run.
    //
    // Only the lists are taken, not what was looked up in them: the index of
    // a style is found again (a changed style is then a new one in the list).
    // An entry of a list that is no longer used does no harm.

    initialLists: {
        styles: Style[];
        fonts: Font[];
        bitmaps: Bitmap[];
        flows: (Flow | undefined)[];
    };

    seeded = false;
    seedSizes: number[] = [];
    // the flow indexes the build asked for
    usedFlowEntries = new Set<any>();

    getListSizes() {
        const sizes = [
            this.styles.length,
            this.fonts.length,
            this.bitmaps.length,
            this.colors.length,
            this.jsonValues.length,
            this.constants.length,
            this.flowStates.size
        ];
        for (const flowState of this.flowStates.values()) {
            sizes.push(
                flowState.componentIndexes.size,
                flowState.componentInputIndexes.size,
                flowState.flowWidgetDataIndexes.size,
                flowState.flowWidgetActionIndexes.size
            );
        }
        return sizes;
    }

    adoptSeed(seed: Assets) {
        const same = (a: any[], b: any[]) =>
            a.length == b.length && a.every((item, i) => item === b[i]);

        // the project has the same styles, fonts, bitmaps and flows
        if (
            !same(this.initialLists.styles, seed.initialLists.styles) ||
            !same(this.initialLists.fonts, seed.initialLists.fonts) ||
            !same(this.initialLists.bitmaps, seed.initialLists.bitmaps) ||
            !same(this.initialLists.flows, seed.initialLists.flows) ||
            this.includedMasterProjectAssets != seed.includedMasterProjectAssets
        ) {
            return false;
        }

        this.styles = [...seed.styles];
        this.fonts = [...seed.fonts];
        this.bitmaps = [...seed.bitmaps];
        this.colors = [...seed.colors];
        this.jsonValues = [...seed.jsonValues];
        this.constants = [...seed.constants];
        this.constantsMap = new Map(seed.constantsMap);
        this.editorPageStylePosition = seed.editorPageStylePosition;
        this.editorPageStyleObject = seed.editorPageStyleObject;

        this.flowStates = new Map();
        for (const [flow, flowState] of seed.flowStates) {
            this.flowStates.set(flow, {
                index: flowState.index,
                componentIndexes: new Map(flowState.componentIndexes),
                componentInputIndexes: new Map(flowState.componentInputIndexes),
                commponentInputs: [...flowState.commponentInputs],
                flowWidgetDataIndexes: new Map(flowState.flowWidgetDataIndexes),
                flowWidgetDataIndexToComponentPropertyValue: new Map(
                    flowState.flowWidgetDataIndexToComponentPropertyValue
                ),
                flowWidgetFromDataIndex: new Map(
                    flowState.flowWidgetFromDataIndex
                ),
                flowWidgetActionIndexes: new Map(
                    flowState.flowWidgetActionIndexes
                ),
                flowWidgetActionIndexToComponentOutput: new Map(
                    flowState.flowWidgetActionIndexToComponentOutput
                ),
                flowWidgetFromActionIndex: new Map(
                    flowState.flowWidgetFromActionIndex
                )
            });
        }

        this.seeded = true;
        this.seedSizes = this.getListSizes();
        return true;
    }

    // after the build: nothing was added to the lists of the seed and every
    // flow index of the seed was used
    isSeedComplete() {
        if (this.missingMasterProjectAssets.size > 0) {
            return false;
        }

        const sizes = this.getListSizes();
        if (
            sizes.length != this.seedSizes.length ||
            sizes.some((size, i) => size != this.seedSizes[i])
        ) {
            return false;
        }

        let numFlowEntries = 0;
        for (const flowState of this.flowStates.values()) {
            numFlowEntries +=
                flowState.componentIndexes.size +
                flowState.componentInputIndexes.size +
                flowState.flowWidgetDataIndexes.size +
                flowState.flowWidgetActionIndexes.size;
        }
        return this.usedFlowEntries.size == numFlowEntries;
    }

    // the strings in UTF-8; also in the editor build of a project without
    // flow, the framework WASM of the editor reads them so
    get utf8Support() {
        return (
            this.projectStore.projectTypeTraits.hasFlowSupport ||
            this.editorBuild != undefined
        );
    }

    getAssetIndexByAssetName<T extends EezObject>(
        object: any,
        assetName: string,
        findAsset: (project: Project, assetName: string) => T | undefined,
        collection: (T | undefined)[]
    ) {
        const project = getProject(object);
        const asset = findAsset(project, assetName);

        if (asset) {
            let assetIndex = collection.indexOf(asset);
            if (assetIndex == -1) {
                const isMasterProjectAsset =
                    this.masterProject &&
                    getProject(asset) == this.masterProject;

                if (isMasterProjectAsset) {
                    if (collection as any == this.globalVariables) {
                        if (this.masterProject.variables) {
                            for (const variable of this.masterProject.variables.globalVariables) {
                                if (variable.name == assetName && variable.id != undefined) {
                                    return this.globalVariables.length + variable.id;
                                }
                            }
                        }
                    } else {
                        console.error("TODO getAssetIndexByAssetName", object, assetName, collection);
                    }

                    return 0;
                } else if (this.markMasterProjectAssetUsed(asset)) {
                    return 0;
                } else {
                    collection.push(asset);
                    assetIndex = collection.length - 1;
                }
            }
            assetIndex++;
            return this.masterProject ? -assetIndex : assetIndex;
        }

        return undefined;
    }

    getAssetIndex<T extends EezObject>(
        object: any,
        propertyName: string,
        findAsset: (project: Project, assetName: string) => T | undefined,
        collection: (T | undefined)[]
    ) {
        const assetName = object[propertyName];
        const assetIndex = this.getAssetIndexByAssetName(
            object,
            assetName,
            findAsset,
            collection
        );

        if (assetIndex == undefined) {
            const message = propertyNotFoundMessage(object, propertyName);
            this.projectStore.outputSectionsStore.write(
                Section.OUTPUT,
                message.type,
                message.text,
                message.object
            );
            return 0;
        }

        return assetIndex;
    }

    // A BB3+ Script project without flow: a widget refers to a variable or an
    // action of the master project (bb3-plus-shared) by its ID, the ID of the
    // data item or action in the main assets of BB3+ (the external assets
    // give BB3+ the ids >= 0 as they are). Undefined if the name isn't one of
    // the master project.
    getMasterProjectAssetIdOfBB3Script(
        name: string,
        collection: "variables" | "actions"
    ) {
        if (
            !this.projectStore.projectTypeTraits.isBB3Script ||
            !this.masterProject ||
            !name
        ) {
            return undefined;
        }
        const assets =
            collection == "variables"
                ? this.rootProject.variables?.globalVariables ?? []
                : this.rootProject.actions;
        if (assets.find((asset: { name: string }) => asset.name == name)) {
            return undefined;
        }
        const masterAssets =
            collection == "variables"
                ? this.masterProject.variables?.globalVariables ?? []
                : this.masterProject.actions;
        const masterAsset = masterAssets.find(
            (asset: { name: string; id: number | undefined }) =>
                asset.name == name && asset.id != undefined
        );
        return masterAsset ? masterAsset.id : undefined;
    }

    getWidgetDataItemIndex(object: any, propertyName: string) {
        // The editor build of a project without flow too: the editor shows
        // what getWidgetPropertyExpression gives (e.g. "{voltage}" for a
        // native variable), the WASM has no data functions of the project.
        if (
            this.projectStore.projectTypeTraits.hasFlowSupport ||
            this.editorBuild
        ) {
            return this.getFlowWidgetDataItemIndex(object, propertyName);
        }

        if (!getProperty(object, propertyName)) {
            return 0;
        }

        const masterVariableId = this.getMasterProjectAssetIdOfBB3Script(
            getProperty(object, propertyName),
            "variables"
        );
        if (masterVariableId != undefined) {
            return masterVariableId;
        }

        return this.getAssetIndex(
            object,
            propertyName,
            findVariable,
            this.globalVariables
        );
    }

    getWidgetActionIndex(object: any, propertyName: string) {
        // the editor build has no actions (getFlowWidgetActionIndex)
        if (
            this.projectStore.projectTypeTraits.hasFlowSupport ||
            this.editorBuild
        ) {
            return this.getFlowWidgetActionIndex(object, propertyName);
        }

        if (!getProperty(object, propertyName)) {
            return 0;
        }

        const masterActionId = this.getMasterProjectAssetIdOfBB3Script(
            getProperty(object, propertyName),
            "actions"
        );
        if (masterActionId != undefined) {
            return masterActionId;
        }

        return this.getAssetIndex(
            object,
            propertyName,
            findAction,
            this.actions
        );
    }

    getPageIndex(object: any, propertyName: string) {
        return this.getAssetIndex(object, propertyName, findPage, this.pages);
    }

    styleCache: any;

    // the indexes of the state styles of the styles (see addStateStyles)
    stateStyleIndexes = new Map<Style, number[]>();

    // The indexes of the variant styles of the styles that have them (see
    // addVariantStyles): the number of variants, then the index of the style
    // of each variant at its id (0 if the style has none for it).
    variantStyleIndexes = new Map<Style, number[]>();

    // The Variant of the widget for the assets (Widget::variant and
    // Widget::fixedVariant): the data item of its rules and its fixed variant.
    getWidgetVariant(widget: Widget): [number, number] {
        if (!widget.variant && !((widget.variantRules?.length ?? 0) > 0)) {
            return [0, 0];
        }

        const fixedVariantName =
            this.editorBuild?.getVariantPreview?.(widget) ?? widget.variant;
        let fixedVariant = 0;
        if (fixedVariantName == WIDGET_VARIANT_NONE) {
            fixedVariant = 0xffff;
        } else if (fixedVariantName) {
            fixedVariant = getStyleVariantId(widget, fixedVariantName);
        }

        // The rules have no value in the editor. A UserWidgetWidget has no
        // rules: every flow property after the fixed ones is a user property.
        let variant = 0;
        if (
            !this.editorBuild &&
            !(widget instanceof ProjectEditor.UserWidgetWidgetClass) &&
            widget.variantExpression
        ) {
            variant = this.getWidgetDataItemIndex(widget, "variantExpression");
        }

        return [variant, fixedVariant];
    }

    // The flow and the path of an object, kept for the build: both walk up
    // to the root of the project, and the build asks for them several times
    // for every component.
    flowsOfObjects = new Map<EezObject, Flow>();
    pathsOfObjects = new Map<EezObject, string>();

    flowOf(object: EezObject): Flow {
        let flow = this.flowsOfObjects.get(object);
        if (flow == undefined) {
            flow = ProjectEditor.getFlow(object);
            this.flowsOfObjects.set(object, flow);
        }
        return flow;
    }

    pathOf(object: EezObject): string {
        let path = this.pathsOfObjects.get(object);
        if (path == undefined) {
            path = getObjectPathAsString(object);
            this.pathsOfObjects.set(object, path);
        }
        return path;
    }

    // The first style of this.styles that is equal to the style (see
    // Style.compareTo), found by the key of the style: the styles of the list
    // are put into two maps as the list grows, with and without their states
    // (a state style is compared without them).
    styleKeysOf: Style[] | undefined;
    styleKeysCount = 0;
    styleKeys = new Map<string, number>();
    styleKeysWithStates = new Map<string, number>();

    findEqualStyle(style: Style): number | undefined {
        if (
            this.styleKeysOf != this.styles ||
            this.styleKeysCount > this.styles.length
        ) {
            this.styleKeysOf = this.styles;
            this.styleKeysCount = 0;
            this.styleKeys.clear();
            this.styleKeysWithStates.clear();
        }
        for (; this.styleKeysCount < this.styles.length; this.styleKeysCount++) {
            const s = this.styles[this.styleKeysCount];
            if (s) {
                const key = s.compareKey;
                if (!this.styleKeys.has(key)) {
                    this.styleKeys.set(key, this.styleKeysCount);
                }
                const keyWithStates = key + "\u0002" + s.stateKey;
                if (!this.styleKeysWithStates.has(keyWithStates)) {
                    this.styleKeysWithStates.set(
                        keyWithStates,
                        this.styleKeysCount
                    );
                }
            }
        }
        return style.isStateStyle
            ? this.styleKeys.get(style.compareKey)
            : this.styleKeysWithStates.get(
                  style.compareKey + "\u0002" + style.stateKey
              );
    }

    doGetStyleIndex(
        project: Project,
        styleNameOrObject: string | Style
    ): number {
        const find = () => {
            if (typeof styleNameOrObject === "string") {
                const styleName = styleNameOrObject;

                for (let i = 0; i < this.styles.length; i++) {
                    const style = this.styles[i];
                    if (style && style.name == styleName) {
                        return this.masterProject ? -(i + 1) : i + 1;
                    }
                }

                const style = findStyle(project, styleName);
                if (style) {
                    if (this.getAssetId(style) != undefined) {
                        return style.id!;
                    }

                    const isMasterProjectStyle =
                        this.masterProject &&
                        getProject(style) == this.masterProject;
                    if (isMasterProjectStyle) {
                        this.projectStore.outputSectionsStore.write(
                            Section.OUTPUT,
                            MessageType.WARNING,
                            `master project style without ID can not be used`,
                            style
                        );
                    } else {
                        this.styles.push(style);
                        return this.masterProject
                            ? -this.styles.length
                            : this.styles.length;
                    }
                }
            } else {
                const style = styleNameOrObject;

                const parentStyle = style.parentStyle;
                if (parentStyle) {
                    // a master style the module adds variant styles to:
                    // the widget style is built as a style of the module,
                    // with the variant styles of the master and the module
                    if (
                        style.compareTo(parentStyle) &&
                        !(this.masterProject && hasModuleVariantStyles(parentStyle))
                    ) {
                        if (this.getAssetId(style) != undefined) {
                            return style.id;
                        }
                        // the parent of a style made from a widget style
                        // (a state or variant style) is the widget style,
                        // which has no name
                        return this.doGetStyleIndex(
                            project,
                            parentStyle.name ?? parentStyle
                        );
                    }
                }

                const i = this.findEqualStyle(style);
                if (i != undefined) {
                    return this.masterProject ? -(i + 1) : i + 1;
                }

                const isMasterProjectStyle =
                    this.masterProject &&
                    getProject(style) == this.masterProject;
                if (isMasterProjectStyle) {
                    if (style.id) {
                        return style.id;
                    } else {
                        this.projectStore.outputSectionsStore.write(
                            Section.OUTPUT,
                            MessageType.WARNING,
                            `master project style without ID can not be used`,
                            style
                        );
                    }
                } else {
                    this.styles.push(style);
                    return this.masterProject
                        ? -this.styles.length
                        : this.styles.length;
                }
            }

            return 0;
        }

        if (!this.styleCache) {
            this.styleCache = new Map();
        }

        let projectMap = this.styleCache.get(project);
        if (!projectMap) {
            projectMap = new Map();
            this.styleCache.set(project, projectMap);
        }

        let styleIndex = projectMap.get(styleNameOrObject);
        if (styleIndex != undefined) {
            return styleIndex;
        }

        styleIndex = find();

        projectMap.set(styleNameOrObject, styleIndex);

        return styleIndex;
    }

    getStyleIndex(object: any, propertyName: string): number {
        const project = getProject(object);

        let style: string | Style | undefined = object[propertyName];
        if (style === undefined) {
            style = findStyle(project, "default");
            if (!style) {
                return 0;
            }
        }

        if (
            this.editorBuild?.pageBackgroundColor != undefined &&
            object == this.editorBuild.page &&
            propertyName == "style"
        ) {
            return this.getEditorPageStyleIndex(project, style);
        }

        return this.doGetStyleIndex(project, style);
    }

    // the copy of the page style with the preview background (see EditorBuild),
    // the position in this.styles
    editorPageStylePosition: number | undefined;
    editorPageStyleObject: Style | undefined;
    editorPageStyleChecked = false;

    getEditorPageStyleIndex(project: Project, style: string | Style) {
        if (
            this.editorPageStylePosition == undefined ||
            !this.editorPageStyleChecked
        ) {
            this.editorPageStyleChecked = true;
            const styleObject =
                typeof style == "string" ? findStyle(project, style) : style;
            if (!styleObject) {
                return this.doGetStyleIndex(project, style);
            }
            // (the position of a seed is kept while the page has the style)
            if (
                this.editorPageStylePosition == undefined ||
                this.editorPageStyleObject != styleObject
            ) {
                this.styles.push(styleObject);
                this.editorPageStylePosition = this.styles.length - 1;
                this.editorPageStyleObject = styleObject;
            }
        }
        return this.masterProject
            ? -(this.editorPageStylePosition + 1)
            : this.editorPageStylePosition + 1;
    }

    getFontIndex(object: any, propertyName: string) {
        return this.getFontIndexByName(
            getProject(object),
            object[propertyName]
        );
    }

    getFontIndexByName(project: Project, fontName: string | undefined) {
        let font = findFont(project, fontName);
        if (!font && project != this.projectStore.project) {
            font = findFont(this.projectStore.project, fontName);
        }

        if (font) {
            for (let i = 0; i < this.fonts.length; i++) {
                if (font == this.fonts[i]) {
                    return this.masterProject ? -(i + 1) : i + 1;
                }
            }

            const isMasterProjectFont =
                this.masterProject &&
                getProject(font) == this.masterProject;
            if (isMasterProjectFont) {
                if (font.id) {
                    return font.id;
                } else {
                    this.projectStore.outputSectionsStore.write(
                        Section.OUTPUT,
                        MessageType.WARNING,
                        `master project font without ID can not be used`,
                        font
                    );
                }
            } else {
                this.fonts.push(font);
                return this.masterProject
                    ? -this.fonts.length
                    : this.fonts.length;
            }
        }
        return 0;
    }

    getBitmapIndex(object: any, propertyName: string) {
        let bitmapName: string | undefined = object[propertyName];

        const project = getProject(object);

        let bitmap = findBitmap(project, bitmapName);
        if (!bitmap && project != this.projectStore.project) {
            bitmap = findBitmap(this.projectStore.project, bitmapName);
        }

        if (bitmap) {
            for (let i = 0; i < this.bitmaps.length; i++) {
                if (bitmap == this.bitmaps[i]) {
                    return this.masterProject ? -(i + 1) : i + 1;
                }
            }

            const isMasterProjectBitmap =
                this.masterProject &&
                getProject(bitmap) == this.masterProject;
            if (isMasterProjectBitmap) {
                if (bitmap.id) {
                    return bitmap.id;
                } else {
                    this.projectStore.outputSectionsStore.write(
                        Section.OUTPUT,
                        MessageType.WARNING,
                        `master project bitmap without ID can not be used`,
                        bitmap
                    );
                }
            } else {
                this.bitmaps.push(bitmap);
                return this.masterProject
                    ? -this.bitmaps.length
                    : this.bitmaps.length;
            }
        }
        return 0;
    }

    getColorIndexFromColorValue(color: string) {
        if (color == "transparent") {
            return 65535;
        }

        if (color.startsWith("#")) {
            color = color.toUpperCase();
        }

        let colors = this.projectStore.project.masterProject
            ? this.projectStore.project.masterProject.buildColors
            : this.projectStore.project.buildColors;

        // the colors defined in the module project come before the custom
        // colors, they have a value for each master theme
        const moduleColors = this.moduleColors;
        const moduleColorIndex = moduleColors.findIndex(
            moduleColor => moduleColor.name === color
        );

        // in a module project: an exported master color (with an id), a
        // module color, then a master color that is not exported (the master
        // styles the module styles are based on use them)
        for (let i = 0; i < colors.length; i++) {
            if (
                colors[i].name === color &&
                (moduleColorIndex == -1 || colors[i].id != undefined)
            ) {
                return i;
            }
        }

        let customColorIndex = this.colors.indexOf(color);
        if (moduleColorIndex == -1 && customColorIndex == -1) {
            this.colors.push(color);
            customColorIndex = this.colors.length - 1;
        }

        const index =
            moduleColorIndex != -1
                ? moduleColorIndex
                : moduleColors.length + customColorIndex;

        if (this.masterProject) {
            // the colors of external assets, see getColorFromIndex in
            // eez-framework: 65534 (-2 as int16_t) is the first one
            return 65534 - index;
        }

        // master project included: after the master project colors
        return colors.length + index;
    }

    // The colors defined in the module project (the themes are defined in
    // the master project).
    get moduleColors(): Color[] {
        return this.projectStore.masterProject
            ? this.projectStore.project.colors
            : [];
    }

    getColorIndex(
        style: Style,
        propertyName:
            | "color"
            | "backgroundColor"
            | "activeColor"
            | "activeBackgroundColor"
            | "focusColor"
            | "focusBackgroundColor"
            | "borderColor"
            | "focusRingColor"
            | "shadowColor"
    ) {
        return this.getColorIndexFromStyleColor(
            getStyleProperty(style, propertyName, false)
        );
    }

    // a color as a style property has it: a theme color name or a color value
    // the color values of the style colors parsed in this build (most styles
    // use the same few colors)
    styleColorValues = new Map<string, string>();

    getColorIndexFromStyleColor(color: string) {
        if (color != "transparent") {
            let value = this.styleColorValues.get(color);
            if (value == undefined) {
                const colorFormat = ColorFormat.parse(
                    color,
                    this.projectStore.masterProject
                        ? this.projectStore.masterProject
                        : this.projectStore.project
                );
                value = colorFormat.isUsingThemeColor
                    ? color
                    : colorFormat.getHexString();
                this.styleColorValues.set(color, value);
            }
            color = value;
        }
        return this.getColorIndexFromColorValue(color);
    }

    getTypeIndex(valueType: ValueType) {
        const index = this.projectStore.typesStore.getValueTypeIndex(valueType);
        if (index == undefined) {
            return -1;
        }
        return index;
    }

    markBitmapUsed(bitmap: Bitmap) {
        this.bitmaps.push(bitmap);
    }

    markFontUsed(font: Font) {
        this.fonts.push(font);
    }

    markLvglStyleUsed(style: LVGLStyle) {
        this.lvglStyles.push(style);
    }

    // The used styles with their base styles.
    private getUsedStyles() {
        const usedStyles = new Set<Style>();

        const add = (style: Style | undefined) => {
            while (style && !usedStyles.has(style)) {
                usedStyles.add(style);
                style = style.parentStyle;
            }
        };

        this.styles.forEach(add);

        if (this.projectStore.projectTypeTraits.isDashboard) {
            // the widgets of a dashboard are not in the assets, see
            // Page.buildFlowWidgetSpecific
            for (const page of this.pages) {
                for (const object of page ? visitObjects(page) : []) {
                    if (object instanceof Style) {
                        add(object);
                        object.conditionalStyles?.forEach(({ style }) =>
                            add(findStyle(getProject(object), style))
                        );
                    }
                }
            }
        }

        return usedStyles;
    }

    reportUnusedAssets() {
        const usedStyles = this.getUsedStyles();

        this.projects.forEach(project => {
            if (this.projectStore.projectTypeTraits.isLVGL) {
                if (project.allLvglStyles?.length > 0) {
                    project.allLvglStyles.forEach(style => {
                        if (
                            !this.lvglStyles.find(usedStyle => {
                                if (!usedStyle) {
                                    return false;
                                }

                                if (usedStyle == style) {
                                    return true;
                                }

                                let baseStyle = usedStyle.parentStyle;
                                while (baseStyle) {
                                    if (baseStyle == style) {
                                        return true;
                                    }
                                    baseStyle = baseStyle.parentStyle;
                                }

                                return false;
                            })
                        ) {
                            this.projectStore.outputSectionsStore.write(
                                Section.OUTPUT,
                                MessageType.INFO,
                                "Unused style: " + style.name,
                                style
                            );
                        }
                    });
                }
            } else {
                if (project.allStyles?.length > 0) {
                    project.allStyles.forEach(style => {
                        if (style.state || style.variant) {
                            // used with the states and the variants of its
                            // base style
                            return;
                        }
                        if (!usedStyles.has(style)) {
                            this.projectStore.outputSectionsStore.write(
                                Section.OUTPUT,
                                MessageType.INFO,
                                "Unused style: " + style.name,
                                style
                            );
                        }
                    });
                }
            }

            if (project.fonts?.length > 0) {
                project.fonts.forEach(font => {
                    if (this.fonts.indexOf(font) === -1) {
                        this.projectStore.outputSectionsStore.write(
                            Section.OUTPUT,
                            MessageType.INFO,
                            "Unused font: " + font.name,
                            font
                        );
                    }
                });
            }

            if (project.bitmaps?.length > 0) {
                project.bitmaps.forEach(bitmap => {
                    if (this.bitmaps.indexOf(bitmap) === -1) {
                        this.projectStore.outputSectionsStore.write(
                            Section.OUTPUT,
                            MessageType.INFO,
                            "Unused bitmap: " + bitmap.name,
                            bitmap
                        );
                    }
                });
            }
        });
    }

    getFlowState(flow: Flow) {
        let flowState = this.flowStates.get(flow);
        if (flowState == undefined) {
            flowState = {
                index: this.flowStates.size,
                componentIndexes: new Map<Component, number>(),
                componentInputIndexes: new Map<string, number>(),
                commponentInputs: [],
                flowWidgetDataIndexes: new Map<string, number>(),
                flowWidgetDataIndexToComponentPropertyValue: new Map<
                    number,
                    {
                        componentIndex: number;
                        propertyValueIndex: number;
                    }
                >(),
                flowWidgetFromDataIndex: new Map<number, Widget>(),
                flowWidgetActionIndexes: new Map<string, number>(),
                flowWidgetActionIndexToComponentOutput: new Map<
                    number,
                    {
                        componentIndex: number;
                        componentOutputIndex: number;
                    }
                >(),
                flowWidgetFromActionIndex: new Map<number, Widget>()
            };
            this.flowStates.set(flow, flowState);
        }
        return flowState;
    }

    getFlowIndex(flow: Flow) {
        // a module action: number of flows + native action index, so
        // executeCallAction gives BB3+ the native action index
        const moduleActionId = this.bb3ModuleActions.indexOf(flow as Action);
        if (moduleActionId != -1) {
            return (
                this.flows.length +
                BB3_MODULE_ACTION_INDEX_FIRST +
                moduleActionId
            );
        }
        return this.getFlowState(flow).index;
    }

    getFlowIndexFromEventHandler(component: Component, eventName: string) {
        const eventHandlers = component.getEventHandlers();
        const actionName = eventHandlers?.find(
            eventHandler =>
                eventHandler.eventName == eventName &&
                eventHandler.handlerType == "action"
        )?.action;
        if (!actionName) {
            return -1;
        }
        const action = this.actions.find(action => action.name == actionName);
        if (!action) {
            this.markMasterProjectActionUsed(component, actionName);
            return -1;
        }
        return this.getFlowIndex(action);
    }

    registerJSONValue(value: any) {
        this.jsonValues.push(value);
        return this.jsonValues.length;
    }

    getConstantIndex(value: any, valueType: ValueType) {
        const key = `${valueType}:${value}`;

        let index = this.constantsMap.get(key);
        if (index == undefined) {
            index = this.constants.length;
            this.constants.push({
                type: getValueType(valueType),
                value,
                valueType,
                persistent: false
            });
            this.constantsMap.set(key, index);
        }
        return index;
    }

    getComponentIndex(component: Component) {
        const flowState = this.getFlowState(this.flowOf(component));
        let index = flowState.componentIndexes.get(component);
        if (index == undefined) {
            index = flowState.componentIndexes.size;
            flowState.componentIndexes.set(component, index);
        }
        this.usedFlowEntries.add(component);
        return index;
    }

    getComponentInputIndex(component: Component, inputName: string) {
        const flowState = this.getFlowState(this.flowOf(component));
        const path =
            this.pathOf(component) + PATH_SEPARATOR + inputName;
        this.usedFlowEntries.add("input:" + path);
        let index = flowState.componentInputIndexes.get(path);
        if (index == undefined) {
            index = flowState.componentInputIndexes.size;
            flowState.componentInputIndexes.set(path, index);
            flowState.commponentInputs.push(
                component.inputs.find(input => input.name == inputName)!
            );
        }
        return index;
    }

    findComponentInputIndex(component: Component, inputName: string) {
        const flowState = this.getFlowState(this.flowOf(component));
        const path =
            this.pathOf(component) + PATH_SEPARATOR + inputName;
        const inputIndex = flowState.componentInputIndexes.get(path);
        if (inputIndex == undefined) {
            return -1;
        }
        this.usedFlowEntries.add("input:" + path);
        return inputIndex;
    }

    getFlowWidgetDataItemIndex(widget: Widget, propertyName: string) {
        // the editor build makes the widgets hidden in the editor invisible,
        // also without a "visible" expression (see EditorBuild)
        const hiddenInEditor =
            this.editorBuild &&
            propertyName == "visible" &&
            widget.hiddenInEditor;

        if (!getProperty(widget, propertyName) && !hiddenInEditor) {
            return 0;
        }

        // native variables have no value in the editor, the editor build
        // replaces the expression (see EditorBuild)
        // A native variable of its own in a BB3+ Script is not a data item of
        // the main assets (a positive id there is a variable of BB3+): the
        // widget evaluates the expression, the flow gives the variable.
        if (this.projectStore.projectTypeTraits.isFirmware && !this.editorBuild) {
            let expression = getProperty(widget, propertyName).trim();
            const globalVariableIndex = this.nativeGlobalVariables.findIndex(globalVariable => globalVariable.name == expression);
            if (
                globalVariableIndex != -1 &&
                !(
                    this.projectStore.projectTypeTraits.isBB3Script &&
                    getProject(this.nativeGlobalVariables[globalVariableIndex]) == this.projectStore.project
                )
            ) {
                return globalVariableIndex + 1;
            }
        }

        const flowState = this.getFlowState(this.flowOf(widget));
        const path =
            this.pathOf(widget) + PATH_SEPARATOR + propertyName;
        this.usedFlowEntries.add("data:" + path);
        let index = flowState.flowWidgetDataIndexes.get(path);
        if (index == undefined) {
            index = flowState.flowWidgetDataIndexes.size;
            flowState.flowWidgetDataIndexes.set(path, index);
            flowState.flowWidgetFromDataIndex.set(index, widget);
        }

        return -(index + 1);
    }

    getComponentProperties(component: Component) {
        const classInfo = getClassInfo(component);

        let properties;

        if (component instanceof ProjectEditor.LVGLUserWidgetWidgetClass) {
            // Always build all the properties for the LVGLUserWidgetWidget,
            // so that user properties always start at the LVGL_USER_WIDGET_WIDGET_USER_PROPERTIES_START
            properties = classInfo.properties.filter(propertyInfo =>
                isFlowProperty(undefined, propertyInfo, [
                    "input",
                    "template-literal",
                    "assignable"
                ])
            );
        } else {
            properties = classInfo.properties.filter(propertyInfo =>
                isFlowProperty(component, propertyInfo, [
                    "input",
                    "template-literal",
                    "assignable"
                ])
            );
        }

        if (classInfo.getAdditionalFlowProperties) {
            properties = [
                ...properties,
                ...classInfo.getAdditionalFlowProperties(component)
            ];
        }

        // In the firmware projects widget properties are evaluated only through
        // the widget data items, so build only the properties some widget data
        // item refers to (not the empty ones, the ones bound to a native
        // global variable or the dashboard only ones like tabTitle).
        // UserWidgetWidget is excluded, its user properties must start at
        // USER_WIDGET_WIDGET_USER_PROPERTIES_START.
        if (
            this.projectStore.projectTypeTraits.isFirmware &&
            component instanceof ProjectEditor.WidgetClass &&
            !(component instanceof ProjectEditor.UserWidgetWidgetClass)
        ) {
            const flowState = this.flowStates.get(
                this.flowOf(component)
            );
            const componentPath =
                this.pathOf(component) + PATH_SEPARATOR;
            properties = properties.filter(propertyInfo =>
                flowState?.flowWidgetDataIndexes.has(
                    componentPath + propertyInfo.name
                )
            );
        }

        return properties;
    }

    getComponentPropertyIndex(component: Component, propertyName: string) {
        const properties = this.getComponentProperties(component);
        return properties.findIndex(
            propertyInfo => propertyInfo.name == propertyName
        );
    }

    getFlowWidgetActionIndex(widget: Widget | Component, propertyName: string) {
        // the editor build has no actions
        if (this.editorBuild) {
            return 0;
        }

        if (widget instanceof ProjectEditor.WidgetClass) {
            if (propertyName == "action") {
                propertyName = widget.getDefaultActionEventName();
            }
        }

        if (
            !(widget instanceof ProjectEditor.WidgetClass) ||
            !widget.isFlowEventHander(propertyName)
        ) {
            let actionName: string | undefined;

            if (widget instanceof ProjectEditor.WidgetClass) {
                const eventHandlers = widget.getEventHandlers();
                actionName = eventHandlers?.find(
                    eventHandler =>
                        eventHandler.eventName == propertyName &&
                        eventHandler.handlerType == "action"
                )?.action;
            } else {
                actionName = getProperty(widget, propertyName);
            }

            if (!actionName) {
                return 0;
            }

            const action = this.actions.find(
                action => action.name == actionName
            );
            if (!action) {
                if (this.masterProject) {
                    const action = this.masterProject.actions.find(
                        action => action.name == actionName
                    );

                    if (action && action.id != undefined) {
                        return action.id;
                    }
                }

                this.markMasterProjectActionUsed(widget, actionName);

                return 0;
            }

            // (a native action of a BB3+ Script project and a module action
            // are called like an action with flow, executeCallAction calls
            // the script or BB3+ sends it to the module)
            if (
                (this.option == "buildFiles" || this.getAssetId(action) != undefined) &&
                action.implementationType === "native" &&
                !this.projectStore.projectTypeTraits.isBB3Script &&
                this.bb3ModuleActions.indexOf(action) == -1
            ) {
                const actionIndex = this.actions
                    .filter(
                        action =>
                            (this.option == "buildFiles" ||
                                this.getAssetId(action) != undefined) &&
                            action.implementationType === "native"
                    )
                    .findIndex(action => action.name == actionName);
                return actionIndex + 1;
            }
        }

        const flowState = this.getFlowState(this.flowOf(widget));
        const path =
            this.pathOf(widget) + PATH_SEPARATOR + propertyName;
        this.usedFlowEntries.add("action:" + path);
        let index = flowState.flowWidgetActionIndexes.get(path);
        if (index == undefined) {
            index = flowState.flowWidgetActionIndexes.size;
            flowState.flowWidgetActionIndexes.set(path, index);
            flowState.flowWidgetFromActionIndex.set(index, widget as Widget);
        }
        return -(index + 1);
    }

    registerComponentProperty(
        component: Component,
        propertyName: string,
        componentIndex: number,
        propertyValueIndex: number
    ) {
        const flowState = this.getFlowState(this.flowOf(component));
        const path =
            this.pathOf(component) + PATH_SEPARATOR + propertyName;
        let index = flowState.flowWidgetDataIndexes.get(path);
        if (index != undefined) {
            flowState.flowWidgetDataIndexToComponentPropertyValue.set(index, {
                componentIndex,
                propertyValueIndex
            });
        }
    }

    registerComponentOutput(
        component: Component,
        outputName: string,
        componentIndex: number,
        componentOutputIndex: number
    ) {
        const flowState = this.getFlowState(this.flowOf(component));
        const path =
            this.pathOf(component) + PATH_SEPARATOR + outputName;
        let index = flowState.flowWidgetActionIndexes.get(path);
        if (index != undefined) {
            flowState.flowWidgetActionIndexToComponentOutput.set(index, {
                componentIndex,
                componentOutputIndex
            });
        }
    }

    getComponentOutputIndex(component: Component, outputName: string) {
        return component.buildOutputs.findIndex(
            output => output.name == outputName
        );
    }

    finalizeMap() {
        this.map.jsonValues = this.jsonValues;

        this.map.constants = this.constants;

        this.flows.forEach(flow => {
            if (!flow) {
                return;
            }
            const flowState = this.getFlowState(flow);
            const flowIndex = flowState.index;

            flowState.flowWidgetDataIndexes.forEach(index => {
                const componentPropertyValue =
                    flowState.flowWidgetDataIndexToComponentPropertyValue.get(
                        index
                    );

                this.map.flows[flowIndex].widgetDataItems[index] = {
                    widgetDataItemIndex: index,
                    flowIndex,
                    componentIndex: componentPropertyValue
                        ? componentPropertyValue.componentIndex
                        : -1,
                    propertyValueIndex: componentPropertyValue
                        ? componentPropertyValue.propertyValueIndex
                        : -1
                };
            });

            flowState.flowWidgetActionIndexes.forEach(index => {
                const componentOutput =
                    flowState.flowWidgetActionIndexToComponentOutput.get(index);

                this.map.flows[flowIndex].widgetActions[index] = {
                    widgetActionIndex: index,
                    flowIndex,
                    componentIndex: componentOutput
                        ? componentOutput.componentIndex
                        : -1,
                    outputIndex: componentOutput
                        ? componentOutput.componentIndex
                        : -1
                };
            });
        });

        if (
            this.projectStore.projectTypeTraits.isDashboard ||
            this.projectStore.projectTypeTraits.isLVGL
        ) {
            this.map.dashboardComponentTypeToNameMap =
                this.dashboardComponentTypeToNameMap;
        }

        this.map.flows.forEach((flow, i) => {
            this.map.flowIndexes[flow.path] = i;
            flow.components.forEach(
                (component, i) => (flow.componentIndexes[component.path] = i)
            );
        });

        this.projectStore.project.actions.forEach(action => {
            this.map.actionFlowIndexes[action.name] =
                this.map.flowIndexes[this.pathOf(action)];
        });

        this.map.types = this.projectStore.typesStore.types;
        this.map.typeIndexes = this.projectStore.typesStore.typeIndexes;

        this.map.bitmaps = this.bitmaps.map(bitmap => bitmap.name);

        if (this.projectStore.projectTypeTraits.isLVGL) {
            this.lvglBuild.lvglObjectIdentifiers.fromPage.identifiers.forEach(
                (identifier, widgetIndex) =>
                    (this.map.lvglWidgetIndexes[identifier] = widgetIndex)
            );
        }
    }

    get displayWidth() {
        if (this.projectStore.projectTypeTraits.isDashboard) {
            return 1;
        }

        if (this.projectStore.projectTypeTraits.isLVGL) {
            return this.projectStore.project.settings.general.displayWidth;
        }

        if (this.projectStore.projectTypeTraits.hasFlowSupport) {
            return getFlowGuiDisplaySize(this.projectStore.project).width;
        }

        return Math.max(
            ...this.projectStore.project.pages.map(page => page.width)
        );
    }

    get displayHeight() {
        if (this.projectStore.projectTypeTraits.isDashboard) {
            return 1;
        }

        if (this.projectStore.projectTypeTraits.isLVGL) {
            return this.projectStore.project.settings.general.displayHeight;
        }

        if (this.projectStore.projectTypeTraits.hasFlowSupport) {
            return getFlowGuiDisplaySize(this.projectStore.project).height;
        }

        return Math.max(
            ...this.projectStore.project.pages.map(page => page.height)
        );
    }
}

// The display size of the project settings. A project without a display size of
// its own (an applet, a BB3+ script: hasDisplaySizeProperty is false) is drawn
// on the display of its master project.
export function getProjectDisplaySize(project: Project) {
    let general = project.settings.general;
    if (
        !project.projectTypeTraits.hasDisplaySizeProperty &&
        project.masterProject
    ) {
        general = project.masterProject.settings.general;
    }
    return {
        width: general.displayWidth || 0,
        height: general.displayHeight || 0
    };
}

// The display an EEZ-GUI project with flow support is drawn on (the Studio
// runtime, the page editor): the display size of the project settings, or the
// size of the largest page when it is larger. The pages of a BB3 module are
// drawn on the BB3+ display, their project can keep the default display size.
export function getFlowGuiDisplaySize(project: Project) {
    const { width, height } = getProjectDisplaySize(project);
    return {
        width: Math.max(width, ...project.pages.map(page => page.width)),
        height: Math.max(height, ...project.pages.map(page => page.height))
    };
}

////////////////////////////////////////////////////////////////////////////////

// compression of the assets data, stored in the compressed assets header
const ASSETS_COMPRESSION_LZ4 = 0;
const ASSETS_COMPRESSION_LZMA = 1;

function buildHeaderData(
    assets: Assets,
    uncompressedSize: number,
    dataBuffer: DataBuffer,
    uncompressed: boolean,
    compression: number = ASSETS_COMPRESSION_LZ4
) {
    // tag
    // HEADER_TAG = 0x5A45457E
    // HEADER_TAG_COMPRESSED = 0x7A65657E
    const tag = new TextEncoder().encode(uncompressed ? "~EEZ" : "~eez");
    dataBuffer.writeUint8Array(tag);

    // projectMajorVersion
    dataBuffer.writeUint8(3);
    // projectMinorVersion
    dataBuffer.writeUint8(assets.projectStore.project.settings.general.colorBpp == "16" ? 0 : 1);

    // assetsType
    dataBuffer.writeUint8(assets.projectStore.projectTypeTraits.id);

    if (uncompressed) {
        // external
        dataBuffer.writeUint8(0);

        // reserved
        dataBuffer.writeUint32(0);
    } else {
        // compression (was reserved, 0 is LZ4)
        dataBuffer.writeUint8(compression);

        // decompressedSize
        dataBuffer.writeUint32(uncompressedSize);
    }

    dataBuffer.finalize();
}

function buildLanguages(assets: Assets, dataBuffer: DataBuffer) {
    dataBuffer.writeArray(
        assets.projectStore.project.texts?.languages ?? [],
        language => {
            dataBuffer.writeStringPtr(language.languageID);

            dataBuffer.writeArray(
                assets.projectStore.project.texts.resources,
                textResource => {
                    const translation = textResource.translations.find(
                        translation =>
                            translation.languageID == language.languageID
                    );
                    if (translation) {
                        dataBuffer.writeString(translation.text ?? "");
                    } else {
                        dataBuffer.writeString("");
                    }
                }
            );
        },
        8
    );
}

let editorWorkBuffer: Buffer | undefined;
function getEditorWorkBuffer() {
    if (!editorWorkBuffer) {
        editorWorkBuffer = Buffer.alloc(32 * 1024 * 1024);
    }
    return editorWorkBuffer;
}

// The assets data, written synchronously (the editor build runs inside a MobX
// reaction): the bitmaps are got before, see getGuiBitmaps and
// getEditorGuiBitmaps. The uncompressed data has the ~EEZ header.
export function buildGuiAssetsDataSync(
    assets: Assets,
    bitmaps: GuiBitmap[] | null
) {
    // the editor build runs on every change: it writes into the same buffer
    // (zeroed again after the build) instead of a new 32 MB one
    const workBuffer = assets.editorBuild ? getEditorWorkBuffer() : undefined;
    const dataBuffer = new DataBuffer(
        assets.utf8Support,
        undefined,
        workBuffer
    );
    assets.dataBuffer = dataBuffer;

    // settings
    dataBuffer.writeObjectOffset(() => {
        dataBuffer.writeUint16(assets.map.displayWidth);
        dataBuffer.writeUint16(assets.map.displayHeight);
    });

    if (!assets.projectStore.projectTypeTraits.isLVGL) {
        // pages
        buildGuiDocumentData(assets, dataBuffer);
        // styles
        buildGuiStylesData(assets, dataBuffer);
        // fonts
        buildGuiFontsData(assets, dataBuffer);
        // bitmaps
        writeGuiBitmapsData(dataBuffer, bitmaps);
    }
    // colorsDefinition
    buildGuiColors(assets, dataBuffer);
    // actionNames
    buildActionNames(assets, dataBuffer);
    // variableNames
    buildVariableNames(assets, dataBuffer);
    // flowDefinition
    buildFlowData(assets, dataBuffer);
    // languages
    buildLanguages(assets, dataBuffer);
    // metadata
    const bb3ModuleMetadata = assets.projectStore.project.bb3ModuleMetadata
    if (assets.projectStore.projectTypeTraits.isBB3Script) {
        ProjectEditor.writeBB3ScriptMetadata(assets, dataBuffer);
    } else if (bb3ModuleMetadata) {
        ProjectEditor.writeBB3ModuleMetadata(
            bb3ModuleMetadata,
            dataBuffer,
            assets.pages.map(page => (page ? page.name : "")),
            color => assets.getColorIndexFromColorValue(color)
        );
    }

    dataBuffer.finalize();

    const uncompressedSize = dataBuffer.size;

    if (workBuffer) {
        workBuffer.fill(0, 0, uncompressedSize);
    }

    //
    const uncompressedHeaderBuffer = new DataBuffer(assets.utf8Support, 64);
    buildHeaderData(assets, uncompressedSize, uncompressedHeaderBuffer, true);

    const uncompressedData = Buffer.alloc(
        uncompressedHeaderBuffer.size + uncompressedSize
    );
    uncompressedHeaderBuffer.buffer.copy(
        uncompressedData,
        0,
        0,
        uncompressedHeaderBuffer.size
    );
    dataBuffer.buffer.copy(
        uncompressedData,
        uncompressedHeaderBuffer.size,
        0,
        uncompressedSize
    );

    return { dataBuffer, uncompressedSize, uncompressedData };
}

export async function buildGuiAssetsData(
    assets: Assets,
    option: "check" | "buildAssets" | "buildFiles"
) {
    const bitmaps = assets.projectStore.projectTypeTraits.isLVGL
        ? null
        : await getGuiBitmaps(assets, option);

    const { dataBuffer, uncompressedSize, uncompressedData } =
        buildGuiAssetsDataSync(assets, bitmaps);

    // Module assets are stored in the module flash and decompressed by
    // the BB3+, LZMA compresses them about two times better than LZ4
    const compression = assets.projectStore.project.bb3ModuleMetadata
        ? ASSETS_COMPRESSION_LZMA
        : ASSETS_COMPRESSION_LZ4;

    //
    const COMPRESSION_LEVEL_FOR_DASHBOARD_PROJECTS = 1;
    const COMPRESSION_LEVEL_DEFAULT = 12;
    const { compressedBuffer, compressedSize } =
        compression == ASSETS_COMPRESSION_LZMA
            ? await dataBuffer.compressLzma()
            : await dataBuffer.compress(
                  // use min compression level for dashboard projects to be faster,
                  // for other projects we
                  assets.projectStore.projectTypeTraits.isDashboard
                      ? COMPRESSION_LEVEL_FOR_DASHBOARD_PROJECTS
                      : COMPRESSION_LEVEL_DEFAULT
              );

    const compressedHeaderBuffer = new DataBuffer(assets.utf8Support);
    buildHeaderData(
        assets,
        uncompressedSize,
        compressedHeaderBuffer,
        false,
        compression
    );

    const compressedData = Buffer.alloc(
        compressedHeaderBuffer.size + compressedSize
    );
    compressedHeaderBuffer.buffer.copy(
        compressedData,
        0,
        0,
        compressedHeaderBuffer.size
    );
    compressedBuffer.copy(
        compressedData,
        compressedHeaderBuffer.size,
        0,
        compressedSize
    );

    assets.projectStore.outputSectionsStore.write(
        Section.OUTPUT,
        MessageType.INFO,
        "Uncompressed size: " + uncompressedSize
    );

    assets.projectStore.outputSectionsStore.write(
        Section.OUTPUT,
        MessageType.INFO,
        "Compressed size: " +
            compressedSize +
            (compression == ASSETS_COMPRESSION_LZMA ? " (LZMA)" : "")
    );

    return { uncompressedData, compressedData };
}

export async function buildAssets(
    project: Project,
    sectionNames: string[] | undefined,
    buildConfiguration: BuildConfiguration | undefined,
    option: "check" | "buildAssets" | "buildFiles"
): Promise<BuildResult> {
    // eez-gui-lite builds its own code, without the EEZ-GUI assets
    if (project.projectTypeTraits.isEezGuiLite) {
        return buildEezGuiLiteSections(project, sectionNames, option);
    }

    const result: any = {};

    let assets = new Assets(project, buildConfiguration, option);

    // include used master project pages, actions and global variables,
    // repeat until there are no more new ones (they can use other master assets)
    while (assets.missingMasterProjectAssets.size > 0) {
        assets = new Assets(
            project,
            buildConfiguration,
            option,
            new Set([
                ...assets.includedMasterProjectAssets,
                ...assets.missingMasterProjectAssets
            ])
        );
    }

    if (project.projectTypeTraits.isLVGL) {
        await assets.lvglBuild.firstPassFinish();
    }

    if (!project.projectTypeTraits.isLVGL) {
        assets.reportUnusedAssets();
    }

    // build enum's
    if (option != "buildAssets") {
        if (!sectionNames || sectionNames.indexOf("GUI_PAGES_ENUM") !== -1) {
            result.GUI_PAGES_ENUM = buildGuiPagesEnum(assets);
        }

        if (!sectionNames || sectionNames.indexOf("GUI_STYLES_ENUM") !== -1) {
            result.GUI_STYLES_ENUM = buildGuiStylesEnum(assets);
        }

        if (!sectionNames || sectionNames.indexOf("GUI_FONTS_ENUM") !== -1) {
            result.GUI_FONTS_ENUM = buildGuiFontsEnum(assets);
        }

        if (!sectionNames || sectionNames.indexOf("GUI_BITMAPS_ENUM") !== -1) {
            result.GUI_BITMAPS_ENUM = buildGuiBitmapsEnum(assets);
        }

        if (!sectionNames || sectionNames.indexOf("GUI_THEMES_ENUM") !== -1) {
            result.GUI_THEMES_ENUM = buildGuiThemesEnum(assets);
        }

        if (!sectionNames || sectionNames.indexOf("GUI_COLORS_ENUM") !== -1) {
            result.GUI_COLORS_ENUM = buildGuiColorsEnum(assets);
        }

        if (
            !sectionNames ||
            sectionNames.indexOf("FLOW_GLOBAL_VARIABLES_ENUM") !== -1
        ) {
            result.FLOW_GLOBAL_VARIABLES_ENUM =
                buildFlowGlobalVariablesEnum(assets);
        }

        if (!sectionNames || sectionNames.indexOf("FLOW_STRUCTS") !== -1) {
            result.FLOW_STRUCTS = buildFlowStructs(assets);
        }

        if (
            !sectionNames ||
            sectionNames.indexOf("FLOW_STRUCT_VALUES") !== -1
        ) {
            result.FLOW_STRUCT_VALUES = buildFlowStructValues(assets);
        }

        if (!sectionNames || sectionNames.indexOf("FLOW_ENUMS") !== -1) {
            result.FLOW_ENUMS = buildFlowEnums(assets);
        }

        if (!sectionNames || sectionNames.indexOf("FLOW_DEFS") !== -1) {
            result.FLOW_DEFS = buildFlowDefs(assets);
        }
    }

    const buildAssetsDecl =
        !sectionNames || sectionNames.indexOf("GUI_ASSETS_DECL") !== -1;

    const buildAssetsDeclCompressed =
        !sectionNames ||
        sectionNames.indexOf("GUI_ASSETS_DECL_COMPRESSED") !== -1;

    const buildAssetsDef =
        !sectionNames || sectionNames.indexOf("GUI_ASSETS_DEF") !== -1;

    const buildAssetsDefCompressed =
        !sectionNames ||
        sectionNames.indexOf("GUI_ASSETS_DEF_COMPRESSED") !== -1;

    const buildAssetsData =
        !sectionNames || sectionNames.indexOf("GUI_ASSETS_DATA") !== -1;

    const buildAssetsDataMap =
        !sectionNames || sectionNames.indexOf("GUI_ASSETS_DATA_MAP") !== -1;

    if (
        buildAssetsDecl ||
        buildAssetsDeclCompressed ||
        buildAssetsDef ||
        buildAssetsDefCompressed ||
        buildAssetsData ||
        buildAssetsDataMap
    ) {
        // build all assets as single data chunk
        const { uncompressedData, compressedData } = await buildGuiAssetsData(
            assets, option
        );

        if (option != "buildAssets") {
            if (
                !(
                    project.projectTypeTraits.isLVGL &&
                    !project.projectTypeTraits.hasFlowSupport
                )
            ) {
                const lvglCompressFlowDefinition =
                    project.projectTypeTraits.isLVGL &&
                    project.settings.build.generateSourceCodeForEezFramework &&
                    project.settings.build.compressFlowDefinition;

                if (buildAssetsDecl) {
                    result.GUI_ASSETS_DECL = buildGuiAssetsDecl(
                        lvglCompressFlowDefinition
                            ? compressedData
                            : uncompressedData
                    );
                }

                if (buildAssetsDeclCompressed) {
                    result.GUI_ASSETS_DECL_COMPRESSED =
                        buildGuiAssetsDecl(compressedData);
                }

                if (buildAssetsDef) {
                    result.GUI_ASSETS_DEF = await buildGuiAssetsDef(
                        lvglCompressFlowDefinition
                            ? compressedData
                            : uncompressedData
                    );
                }

                if (buildAssetsDefCompressed) {
                    result.GUI_ASSETS_DEF_COMPRESSED = await buildGuiAssetsDef(
                        compressedData
                    );
                }
            } else {
                if (buildAssetsDecl) {
                    result.GUI_ASSETS_DECL = "";
                }

                if (buildAssetsDeclCompressed) {
                    result.GUI_ASSETS_DECL_COMPRESSED = "";
                }

                if (buildAssetsDef) {
                    result.GUI_ASSETS_DEF = "";
                }

                if (buildAssetsDefCompressed) {
                    result.GUI_ASSETS_DEF_COMPRESSED = "";
                }
            }
        }

        if (buildAssetsData) {
            result.GUI_ASSETS_DATA = compressedData;
        }
    }

    if (option != "buildAssets") {
        if (assets.projectStore.projectTypeTraits.isLVGL) {
            if (!sectionNames || sectionNames.indexOf("LVGL_INCLUDE") !== -1) {
                result.LVGL_INCLUDE = `#include <${assets.projectStore.project.settings.build.lvglInclude}>`;
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_STYLES_DECL") !== -1
            ) {
                result.LVGL_STYLES_DECL =
                    await assets.lvglBuild.buildStylesDef();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_STYLES_DEF") !== -1
            ) {
                result.LVGL_STYLES_DEF =
                    await assets.lvglBuild.buildStylesDecl();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_SCREENS_DEF") !== -1
            ) {
                result.LVGL_SCREENS_DEF =
                    await assets.lvglBuild.buildScreensDef();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_SCREENS_DEF_EXT") !== -1
            ) {
                result.LVGL_SCREENS_DEF_EXT =
                    await assets.lvglBuild.buildScreensDefExt();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_SCREENS_DECL") !== -1
            ) {
                result.LVGL_SCREENS_DECL =
                    await assets.lvglBuild.buildScreensDecl();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_SCREENS_DECL_EXT") !== -1
            ) {
                result.LVGL_SCREENS_DECL_EXT =
                    await assets.lvglBuild.buildScreensDeclExt();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_IMAGES_DECL") !== -1
            ) {
                result.LVGL_IMAGES_DECL =
                    await assets.lvglBuild.buildImagesDecl();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_IMAGES_DEF") !== -1
            ) {
                result.LVGL_IMAGES_DEF =
                    await assets.lvglBuild.buildImagesDef();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_FONTS_DECL") !== -1
            ) {
                result.LVGL_FONTS_DECL =
                    await assets.lvglBuild.buildFontsDecl();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_ACTIONS_DECL") !== -1
            ) {
                result.LVGL_ACTIONS_DECL =
                    await assets.lvglBuild.buildActionsDecl();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_ACTIONS_ARRAY_DEF") !== -1
            ) {
                result.LVGL_ACTIONS_ARRAY_DEF =
                    await assets.lvglBuild.buildActionsArrayDef();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_VARS_DECL") !== -1
            ) {
                result.LVGL_VARS_DECL =
                    await assets.lvglBuild.buildVariablesDecl();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_NATIVE_VARS_TABLE_DEF") !== -1
            ) {
                result.LVGL_NATIVE_VARS_TABLE_DEF =
                    await assets.lvglBuild.buildNativeVarsTableDef();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("EEZ_FOR_LVGL_CHECK") !== -1
            ) {
                result.EEZ_FOR_LVGL_CHECK =
                    await assets.lvglBuild.buildEezForLvglCheck();
            }

            if (
                !sectionNames ||
                sectionNames.indexOf("LVGL_LOAD_FIRST_SCREEN") !== -1
            ) {
                result.LVGL_LOAD_FIRST_SCREEN =
                    await assets.lvglBuild.buildLoadFirstScreen();
            }

            if (option == "buildFiles") {
                await assets.lvglBuild.copyBitmapFiles();
                await assets.lvglBuild.copyFontFiles();
            }
        }

        assets.reportUnusedAssets();
    }

    if (buildAssetsDataMap) {
        assets.finalizeMap();

        result.GUI_ASSETS_DATA_MAP = JSON.stringify(assets.map, undefined, 2);

        result.GUI_ASSETS_DATA_MAP_JS = assets.map;
    }

    if (option == "buildAssets") {
        return result;
    }

    result.EEZ_FLOW_IS_USING_CRYPTO_SHA256 = assets.isUsingCrypyoSha256;

    return Object.assign(
        result,
        await buildVariables(assets, sectionNames),
        await buildActions(assets, sectionNames)
    );
}

export function buildGuiPagesEnum(assets: Assets) {
    let pages = [];
    

    for (let i = 0; i < assets.pages.length; i++) {
        const page = assets.pages[i];
        if (!page) {
            continue;
        }
        pages.push(
            `${TAB}${getName(
                "PAGE_ID_",
                page,
                NamingConvention.UnderscoreUpperCase
            )} = ${i + 1}`
        );
    }

    pages.unshift(`${TAB}PAGE_ID_NONE = 0`);

    return `enum PagesEnum {\n${pages.join(",\n")}\n};`;
}

export function buildGuiDocumentData(assets: Assets, dataBuffer: DataBuffer) {
    if (dataBuffer) {
        dataBuffer.writeArray(assets.pages, page => {
            if (page) {
                buildWidget(page, assets, dataBuffer);
            }
        });
    } else {
        assets.pages.forEach(page => {
            if (page) {
                buildWidget(page, assets, dataBuffer);
            }
        });
    }
}

function buildGuiAssetsDecl(data: Buffer) {
    return `extern const uint8_t assets[${data.length}];`;
}

function buildGuiAssetsDef(data: Buffer) {
    return `// ASSETS DEFINITION\nconst uint8_t assets[${data.length
        }] = {${dumpData(data)}};`;
}
