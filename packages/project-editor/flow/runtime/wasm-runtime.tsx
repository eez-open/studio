import React from "react";
import {
    makeObservable,
    observable,
    runInAction,
    IObservableValue
} from "mobx";

import { observer } from "mobx-react";

import * as notification from "eez-studio-ui/notification";

import type * as InstrumentObjectModule from "instrument/instrument-object";

import { ProjectContext } from "project-editor/project/context";

import {
    ProjectStore,
    getClassInfo,
    getObjectPathAsString,
    LayoutModels,
    Section
} from "project-editor/store";

import {
    RemoteRuntime,
    DebuggerConnectionBase,
    MessagesToDebugger
} from "project-editor/flow//runtime/remote-runtime";

import type {
    IEvalProperty,
    RendererToWorkerMessage
} from "project-editor/flow/runtime/wasm-worker-interfaces";

import type {
    ScpiCommand,
    WorkerToRenderMessage,
    IPropertyValue,
    ValueWithType,
    AssetsMap
} from "eez-studio-types";

import {
    getObjectVariableTypeFromType,
    IObjectVariableValue,
    isArrayType,
    isStructType
} from "project-editor/features/variable/value-type";

import {
    ArrayValue,
    createJsArrayValue,
    createWasmValue,
    getValue
} from "project-editor/flow/runtime/wasm-value";

import {
    isFlowProperty,
    Widget as Component,
    Widget
} from "project-editor/flow/component";

import { ProjectEditor } from "project-editor/project-editor-interface";
import type { IFlowContext } from "project-editor/flow/flow-interfaces";
import { FLOW_ITERATOR_INDEXES_VARIABLE } from "project-editor/features/variable/defs";
import type {
    IObjectVariableType,
    IVariable,
    ValueType
} from "eez-studio-types";
import type { Page } from "project-editor/features/page/page";
import {
    createDashboardRuntimeWorker,
    createWasmWorker,
    eez_flow_runtime_constructor
} from "project-editor/flow/runtime/wasm-worker";
import { LVGLPageViewerRuntime } from "project-editor/lvgl/page-runtime";
import { getClassByName } from "project-editor/core/object";
import { preloadAllBitmaps } from "project-editor/features/bitmap/bitmap";
import { findBitmap } from "project-editor/project/assets";
import {
    getPropertyValueKey,
    PropertyEvaluator
} from "dashboard-runtime/engine/evaluator";
import { sendKeyDownEvent } from "dashboard-runtime/engine/keyboard";
import { DashboardRuntime } from "dashboard-runtime/runtime";
import { dashboardServices } from "project-editor/flow/runtime/dashboard-services";
import type { CompiledDashboard } from "dashboard-runtime/compiled-dashboard";

interface IGlobalVariableBase {
    variable: IVariable;
    globalVariableIndex: number;
}

interface IBasicGlobalVariable extends IGlobalVariableBase {
    kind: "basic";
    value: null | undefined | number | boolean | string;
}

interface IStructGlobalVariable extends IGlobalVariableBase {
    kind: "struct";
    value: ArrayValue;
}

interface IObjectGlobalVariable extends IGlobalVariableBase {
    kind: "object";
    value: ArrayValue | null;

    objectVariableValue: IObjectVariableValue | null;
    objectVariableType: IObjectVariableType;

    studioModified: boolean;
}

type IRuntimeGlobalVariable =
    | IBasicGlobalVariable
    | IStructGlobalVariable
    | IObjectGlobalVariable;

let nextWasmModuleId = 1;

export class WasmRuntime extends RemoteRuntime {
    wasmModuleId: number;

    debuggerConnection = new WasmDebuggerConnection(this);

    worker: ReturnType<typeof createWasmWorker>;
    // set when the WASM module reports that it is initialized (init message)
    wasmInitialized = false;

    assetsData: any;
    assetsDataMapJs: AssetsMap;

    globalVariables: IRuntimeGlobalVariable[] = [];

    ctx: CanvasRenderingContext2D | undefined;
    displayWidth: number;
    displayHeight: number;

    pointerEvents: {
        x: number;
        y: number;
        pressed: number;
    }[] = [];

    wheelUpdated = false;
    wheelDeltaY = 0;
    wheelPressed = 0;

    keysPressed: number[] = [];
    screen: any;
    lastScreen: any;

    mainLoopTimeoutId: any;
    workerPostMessageTimeoutId: any;

    componentProperties = new ComponentProperties(this);

    lgvlPageRuntime: LVGLPageViewerRuntime | undefined;

    // The dashboards run in packages/dashboard-runtime. It also shows the pages
    // in the Run mode. In the Debug mode they are rendered by React.
    dashboardRuntime: DashboardRuntime | undefined;

    // widgets of the dashboard runtime inside of the pages rendered by React
    runtimeWidgets = new Set<{
        onAfterFrame(executedComponents: Set<string>): void;
    }>();

    selectedDashboardTheme: string | undefined;

    onInitialized: (() => void) | undefined;

    ////////////////////////////////////////////////////////////////////////////////

    constructor(public projectStore: ProjectStore) {
        super(projectStore);

        makeObservable(this, {
            worker: observable.shallow,
            displayWidth: observable,
            displayHeight: observable,
            selectedDashboardTheme: observable,
            dashboardRuntime: observable.ref
        });
    }

    getWasmModuleId() {
        return this.wasmModuleId;
    }

    ////////////////////////////////////////////////////////////////////////////////

    async doStartRuntime(isDebuggerActive: boolean) {
        // await new Promise(resolve => setTimeout(resolve, 100));

        // After every await: if Stop was pressed (or the tab closed) in the
        // meantime, doStopRuntime has already run, so don't create anything.

        if (this.projectStore.projectTypeTraits.isLVGL) {
            for (const font of this.projectStore.project.fonts) {
                await font.getLvglBinFileAsync();
            }
            if (this.isStopped) {
                return;
            }
        }

        let result;

        if (this.projectStore.context.type == "standalone") {
            try {
                const fs = await import("fs");
                result = JSON.parse(
                    await fs.promises.readFile(
                        this.projectStore.filePath + "-build",
                        "utf8"
                    )
                );
                // convert plain javascript array of numbers to buffer
                result.GUI_ASSETS_DATA = Buffer.from(
                    result.GUI_ASSETS_DATA,
                    "base64"
                );
            } catch (err) {}
        }

        if (!result) {
            result = await this.projectStore.buildAssets();
        }

        if (this.isStopped) {
            return;
        }

        const outputSection = this.projectStore.outputSectionsStore.getSection(
            Section.OUTPUT
        );
        if (outputSection.numErrors > 0 || outputSection.numWarnings > 0) {
            this.projectStore.layoutModels.selectTab(
                this.projectStore.layoutModels.root,
                LayoutModels.OUTPUT_TAB_ID
            );
            if (outputSection.numErrors > 0) {
                this.stopRuntimeWithError("Build error");
                this.projectStore.setEditorMode();
                return;
            }
        }

        this.assetsMap = result.GUI_ASSETS_DATA_MAP_JS as AssetsMap;
        if (!this.assetsMap) {
            this.stopRuntimeWithError("Build error");
            this.projectStore.setEditorMode();
            return;
        }
        console.log("Assets map:", this.assetsMap);

        runInAction(() => {
            this.displayWidth = this.assetsMap.displayWidth;
            this.displayHeight = this.assetsMap.displayHeight;
        });

        this.assetsData = result.GUI_ASSETS_DATA;

        if (this.projectStore.projectTypeTraits.isDashboard) {
            await this.loadGlobalVariables();
            if (this.isStopped) {
                return;
            }
        }

        if (this.projectStore.projectTypeTraits.isLVGL) {
            await preloadAllBitmaps(this.projectStore);
            if (this.isStopped) {
                return;
            }
        }

        if (!isDebuggerActive) {
            this.resumeAtStart = true;
        }

        // create WASM worker
        this.wasmModuleId = nextWasmModuleId++;

        const engineMessagesFilter = isDebuggerActive
            ? 0xffffffff
            : (1 << MessagesToDebugger.MESSAGE_TO_DEBUGGER_STATE_CHANGED) |
                  (1 <<
                      MessagesToDebugger.MESSAGE_TO_DEBUGGER_FLOW_STATE_TIMELINE_CHANGED) |
                  (1 <<
                      MessagesToDebugger.MESSAGE_TO_DEBUGGER_FLOW_STATE_CREATED) |
                  (1 <<
                      MessagesToDebugger.MESSAGE_TO_DEBUGGER_FLOW_STATE_DESTROYED) |
                  (1 <<
                      MessagesToDebugger.MESSAGE_TO_DEBUGGER_FLOW_STATE_ERROR) |
                  (1 <<
                      MessagesToDebugger.MESSAGE_TO_DEBUGGER_PAGE_CHANGED) |
                  (1 <<
                      MessagesToDebugger.MESSAGE_TO_DEBUGGER_COMPONENT_EXECUTION_STATE_CHANGED);

        if (this.projectStore.projectTypeTraits.isDashboard) {
            const { buildCompiledDashboard } = await import(
                "project-editor/build/dashboard"
            );
            if (this.isStopped) {
                return;
            }

            this.startDashboardRuntime(
                buildCompiledDashboard(
                    this.projectStore,
                    this.assetsMap,
                    `eez-dashboard-${this.wasmModuleId}-style-`
                ),
                engineMessagesFilter
            );
            return;
        }

        this.worker = createWasmWorker(
            this.wasmModuleId,
            engineMessagesFilter,
            this.onWorkerMessage,
            this.projectStore.projectTypeTraits.isLVGL
                ? this.projectStore.project.settings.general.lvglVersion
                : undefined,
            this.displayWidth,
            this.displayHeight,
            this.projectStore.project.settings.general.darkTheme,
            this.projectStore.project.settings.build.screensLifetimeSupport,
            (className: string) => getClassByName(this.projectStore, className),
            (key: string) => {
                return this.projectStore.runtimeSettings.readSettings(key);
            },
            (key: string, value: any) => {
                this.projectStore.runtimeSettings.writeSettings(key, value);
            },
            this.hasWidgetHandle,
            this.getWidgetHandle,
            this.getWidgetHandleInfo
        );

        if (this.projectStore.projectTypeTraits.isLVGL) {
            this.lgvlPageRuntime = new LVGLPageViewerRuntime(this);
        }
    }

    ////////////////////////////////////////////////////////////////////////////////
    // packages/dashboard-runtime

    startDashboardRuntime(
        dashboard: CompiledDashboard,
        engineMessagesFilter: number
    ) {
        // for the pages (Debug mode) and widgets rendered by React
        let propertyEvaluator: PropertyEvaluator;
        let isDebuggerActive = this.isDebuggerActive;

        const dashboardRuntime = new DashboardRuntime({
            wasmModuleId: this.wasmModuleId,
            createWasmModule: eez_flow_runtime_constructor,
            assets: this.assetsData,
            assetsMap: this.assetsMap,
            dashboard,
            globalVariables: this.globalVariables,
            darkTheme: this.projectStore.project.settings.general.darkTheme,
            engineMessagesFilter,
            host: {
                services: dashboardServices,

                readSetting: key =>
                    this.projectStore.runtimeSettings.readSettings(key),
                writeSetting: (key, value) =>
                    this.projectStore.runtimeSettings.writeSettings(key, value),

                // handled in onEngineMessages
                onError: () => {},
                onStopped: () => {},

                getClassByName: className =>
                    getClassByName(this.projectStore, className),

                onEngineRequest: request =>
                    this.onWorkerMessage(request as WorkerToRenderMessage),

                onStarted: () => {
                    this.wasmInitialized = true;
                    propertyEvaluator = new PropertyEvaluator(
                        dashboardRuntime.wasm
                    );
                    this.onInitialized?.();
                    this.debuggerConnection.onConnected();
                },

                onBeforeFrame: () => {
                    const { componentProperties } = this;
                    if (
                        componentProperties.selectedPage != this.selectedPage ||
                        isDebuggerActive != this.isDebuggerActive
                    ) {
                        componentProperties.selectedPage = this.selectedPage;
                        isDebuggerActive = this.isDebuggerActive;
                        componentProperties.reset();
                    }

                    this.syncGlobalVariables();
                },

                onEngineMessages: messages =>
                    this.debuggerConnection.onMessageToDebugger(
                        arrayBufferToBinaryString(messages)
                    ),

                onAfterFrame: executedComponents => {
                    const { isRTL } = dashboardRuntime;
                    if (this.isRTL != isRTL) {
                        runInAction(() => (this.isRTL = isRTL));
                    }

                    const propertyValues = propertyEvaluator.getChangedValues(
                        this.componentProperties.evalProperties
                    ) as IPropertyValue[] | undefined;
                    if (propertyValues) {
                        this.componentProperties.valuesFromWorker(
                            propertyValues
                        );
                    }

                    for (const runtimeWidget of this.runtimeWidgets) {
                        runtimeWidget.onAfterFrame(executedComponents);
                    }
                }
            }
        });

        runInAction(() => {
            this.dashboardRuntime = dashboardRuntime;
            this.worker = createDashboardRuntimeWorker(dashboardRuntime);
        });
    }

    async doStopRuntime(notifyUser: boolean) {
        // await new Promise(resolve => setTimeout(resolve, 100));
        
        // calling into the WASM module before it is initialized aborts it
        // (Stop pressed or tab closed while the runtime is still starting)
        if (this.wasmInitialized && this.worker?.wasm?._flowCleanup) {
            this.worker.wasm._flowCleanup();
        }

        if (this.projectStore.context.type == "instrument-dashboard") {
            notifyUser = false;
        }

        if (this.dashboardRuntime) {
            this.dashboardRuntime.stop();
            // After an error the debugger is shown. React renders the page then,
            // but the engine is not available any more.
            this.componentProperties.lastValues =
                this.dashboardRuntime.getShownValues();
        }

        if (this.mainLoopTimeoutId) {
            window.clearTimeout(this.mainLoopTimeoutId);
        }

        if (this.workerPostMessageTimeoutId) {
            window.clearTimeout(this.workerPostMessageTimeoutId);
        }

        this.destroyGlobalVariables();

        if (this.lgvlPageRuntime) {
            this.lgvlPageRuntime.unmount();
        }

        if (this.worker) {
            this.worker.terminate();
            this.ctx = undefined;
        }

        if (this.error) {
            if (notifyUser) {
                notification.error(
                    `Flow stopped with error: ${this.error.toString()}`
                );
            }
        }

        this.cleanup();
    }

    stop() {
        if (this.worker) {
            this.worker.postMessage({
                stopScript: true
            });
        }
        this.projectStore.setEditorMode();
    }

    onDebuggerActiveChanged() {
        if (this.isDebuggerActive) {
            this.worker?.wasm._setDebuggerMessageSubsciptionFilter(0xffffffff);
        }

        super.onDebuggerActiveChanged();
    }

    ////////////////////////////////////////////////////////////////////////////////

    onWorkerMessage = (workerToRenderMessage: WorkerToRenderMessage) => {
        if (workerToRenderMessage.getObjectVariableMemberValue) {
            const arrayValue = getValue(
                this.worker.wasm,
                workerToRenderMessage.getObjectVariableMemberValue.arrayValuePtr
            );

            let result = undefined;

            const objectVariableType = getObjectVariableTypeFromType(
                this.projectStore,
                arrayValue.valueType
            );
            if (objectVariableType) {
                const objectValue = objectVariableType.getValue
                    ? objectVariableType.getValue(arrayValue.value)
                    : undefined;
                if (objectValue) {
                    result =
                        objectVariableType.valueFieldDescriptions[
                            workerToRenderMessage.getObjectVariableMemberValue
                                .memberIndex
                        ].getFieldValue(objectValue);
                }
            }

            return result;
        }
        
        if (workerToRenderMessage.getBitmapAsDataURL) {
            const bitmap = findBitmap(
                this.projectStore.project,
                workerToRenderMessage.getBitmapAsDataURL.name
            );
            if (bitmap) {
                return bitmap.imageSrc;
            }
            return null;
        }
        
        if (workerToRenderMessage.setDashboardColorTheme) {
            const themeName =
                workerToRenderMessage.setDashboardColorTheme.themeName;
            runInAction(() => (this.selectedDashboardTheme = themeName));
            return;
        }
        
        if (workerToRenderMessage.getLvglScreenByName) {
            return this.lgvlPageRuntime?.getLvglScreenByName(
                workerToRenderMessage.getLvglScreenByName.name
            );
        }
        
        if (workerToRenderMessage.getLvglObjectByName) {
            return this.lgvlPageRuntime?.getLvglObjectByName(
                workerToRenderMessage.getLvglObjectByName.name,
                []
            );
        }
        
        if (workerToRenderMessage.getLvglGroupByName) {
            return this.lgvlPageRuntime?.getLvglGroupByName(
                workerToRenderMessage.getLvglGroupByName.name
            );
        }
        
        if (workerToRenderMessage.getLvglStyleByName) {
            return this.lgvlPageRuntime?.getLvglStyleByName(
                workerToRenderMessage.getLvglStyleByName.name
            );
        }
        
        if (workerToRenderMessage.getLvglImageByName) {
            return (
                this.lgvlPageRuntime?.getBitmapPtrByName(
                    workerToRenderMessage.getLvglImageByName.name
                ) ?? 0
            );
        }
        
        if (workerToRenderMessage.getLvglFontByName) {
            return (
                this.lgvlPageRuntime?.getFontPtrByName(
                    workerToRenderMessage.getLvglFontByName.name
                ) ?? 0
            );
        }

        if (workerToRenderMessage.getLvglObjectNameFromIndex) {
            return this.lgvlPageRuntime?.getLvglObjectNameFromIndex(
                workerToRenderMessage.getLvglObjectNameFromIndex.index
            );
        }
        
        if (workerToRenderMessage.lvglObjAddStyle) {
            this.lgvlPageRuntime?.addStyle(
                workerToRenderMessage.lvglObjAddStyle.targetObj,
                workerToRenderMessage.lvglObjAddStyle.styleIndex
            );
            return;
        }
        
        if (workerToRenderMessage.lvglObjRemoveStyle) {
            this.lgvlPageRuntime?.removeStyle(
                workerToRenderMessage.lvglObjRemoveStyle.targetObj,
                workerToRenderMessage.lvglObjRemoveStyle.styleIndex
            );
            return;
        }
        
        if (workerToRenderMessage.lvglSetColorTheme) {
            this.lgvlPageRuntime?.setColorTheme(
                workerToRenderMessage.lvglSetColorTheme.themeName
            );
            return;
        }
        
        if (workerToRenderMessage.lvglCreateScreen) {
            this.lgvlPageRuntime?.lvglCreateScreen(
                workerToRenderMessage.lvglCreateScreen.screenIndex
            );
            return;
        }
        
        if (workerToRenderMessage.lvglDeleteScreen) {
            this.lgvlPageRuntime?.lvglDeleteScreen(
                workerToRenderMessage.lvglDeleteScreen.screenIndex
            );
            return;
        }
        
        if (workerToRenderMessage.lvglScreenTick) {
            this.lgvlPageRuntime?.lvglScreenTick();
            return;
        }
        
        if (workerToRenderMessage.lvglOnEventHandler) {
            this.lgvlPageRuntime?.lvglOnEventHandler(
                workerToRenderMessage.lvglOnEventHandler.obj,
                workerToRenderMessage.lvglOnEventHandler.eventCode,
                workerToRenderMessage.lvglOnEventHandler.event
            );
            return;
        }

        this.onWorkerMessageAsync(workerToRenderMessage);

        return undefined;
    };

    onWorkerMessageAsync = async (
        workerToRenderMessage: WorkerToRenderMessage
    ) => {
        if (workerToRenderMessage.init) {
            this.wasmInitialized = true;

            // WASM finished loading after Stop
            if (this.isStopped) {
                return;
            }

            const message: RendererToWorkerMessage = {};

            message.init = {
                assetsData: this.assetsData,
                assetsMap: this.assetsMap,
                displayWidth: this.displayWidth,
                displayHeight: this.displayHeight
            };

            await this.worker.postMessage(message);

            if (this.isStopped) {
                return;
            }

            if (this.onInitialized) {
                this.onInitialized();
            }

            this.runMainLoop();

            if (this.lgvlPageRuntime) {
                this.lgvlPageRuntime.mount();
            }

            this.debuggerConnection.onConnected();
        } else {
            if (workerToRenderMessage.scpiCommand) {
                this.executeScpiCommand(workerToRenderMessage.scpiCommand);
                return;
            }

            if (workerToRenderMessage.freeArrayValue) {
                console.log(
                    "freeArrayValue",
                    workerToRenderMessage.freeArrayValue
                );

                const valueType =
                    workerToRenderMessage.freeArrayValue.valueType;

                if (
                    valueType != "object:Instrument" ||
                    this.projectStore.context.type != "instrument-dashboard"
                ) {
                    const objectVariableType = getObjectVariableTypeFromType(
                        this.projectStore,
                        valueType
                    );
                    if (objectVariableType) {
                        let value = objectVariableType.getValue
                            ? objectVariableType.getValue(
                                  workerToRenderMessage.freeArrayValue.value
                              )
                            : undefined;
                        if (value) {
                            objectVariableType.destroyValue(value);
                        }
                    }
                }

                return;
            }

            if (workerToRenderMessage.propertyValues) {
                // console.log(workerToRenderMessage.propertyValues);
                this.componentProperties.valuesFromWorker(
                    workerToRenderMessage.propertyValues
                );
            }

            if (workerToRenderMessage.messageToDebugger) {
                this.debuggerConnection.onMessageToDebugger(
                    arrayBufferToBinaryString(
                        workerToRenderMessage.messageToDebugger
                    )
                );
            }

            this.screen = workerToRenderMessage.screen;

            runInAction(() => {
                if (
                    workerToRenderMessage.isRTL != undefined &&
                    this.isRTL !== workerToRenderMessage.isRTL
                ) {
                    this.isRTL = workerToRenderMessage.isRTL ? true : false;
                }
            });

            this.workerPostMessageTimeoutId = setTimeout(
                this.animationFrameLoop
            );
        }
    };

    runMainLoop = () => {
        if (this.isStopped) {
            return;
        }

        this.worker.wasm._mainLoop(); // should run max. 5 ms so it doesn't block the UI

        this.mainLoopTimeoutId = setTimeout(this.runMainLoop);
    };

    animationFrameLoop = () => {
        if (this.isStopped) {
            return;
        }

        if (this.componentProperties.selectedPage != this.selectedPage) {
            this.componentProperties.selectedPage = this.selectedPage;
            this.componentProperties.reset();
        }

        this.workerPostMessageTimeoutId = undefined;

        if (this.screen) {
            this.lastScreen = this.screen;
            this.updateCanvasContext();
        }

        const message: RendererToWorkerMessage = {
            wheel: this.isPaused
                ? undefined
                : {
                      updated: this.wheelUpdated,
                      deltaY: this.wheelDeltaY,
                      pressed: this.wheelPressed
                  },
            pointerEvents: this.isPaused ? undefined : this.pointerEvents,
            keysPressed: this.isPaused ? undefined : this.keysPressed,
            evalProperties: this.componentProperties.evalProperties
        };

        this.worker.postMessage(message);

        this.wheelUpdated = false;
        this.wheelDeltaY = 0;
        this.pointerEvents = [];
        this.keysPressed = [];
    };

    setCanvasContext(ctx: CanvasRenderingContext2D) {
        this.ctx = ctx;
        this.updateCanvasContext();
    }

    updateCanvasContext() {
        if (!this.lastScreen || !this.ctx) {
            return;
        }

        var imgData = new ImageData(
            this.lastScreen,
            this.displayWidth,
            this.displayHeight
        );

        const left = this.selectedPage.left;
        const top = this.selectedPage.top;
        const width = this.selectedPage.width;
        const height = this.selectedPage.height;

        this.ctx.clearRect(0, 0, this.displayWidth, this.displayHeight);
        this.ctx.putImageData(
            imgData,
            this.isDebuggerActive ? 0 : left + (this.displayWidth - width) / 2,
            this.isDebuggerActive ? 0 : top + (this.displayHeight - height) / 2,
            left,
            top,
            width,
            height
        );
    }

    ////////////////////////////////////////////////////////////////////////////////

    async loadGlobalVariables() {
        await this.projectStore.runtimeSettings.loadPersistentVariables();

        let firstDashboardInstrument = true;

        for (const variable of this.projectStore.project.allGlobalVariables) {
            const globalVariableInAssetsMap =
                this.assetsMap.globalVariables.find(
                    globalVariableInAssetsMap =>
                        globalVariableInAssetsMap.name == variable.fullName
                );
            const globalVariableIndex = globalVariableInAssetsMap!.index;

            let value =
                variable.type == "object:Instrument" &&
                firstDashboardInstrument &&
                this.projectStore.context.type == "instrument-dashboard"
                    ? this.projectStore.context.instrument
                    : this.projectStore.dataContext.get(variable.fullName);

            if (variable.type == "object:Instrument") {
                firstDashboardInstrument = false;
            }

            const objectVariableType = getObjectVariableTypeFromType(
                this.projectStore,
                variable.type
            );
            if (objectVariableType) {
                if (value == null) {
                    if (
                        variable.persistent &&
                        this.projectStore.context.type != "run-embedded" &&
                        objectVariableType.editConstructorParams
                    ) {
                        const constructorParams =
                            await objectVariableType.editConstructorParams(
                                variable,
                                undefined,
                                true
                            );

                        if (constructorParams) {
                            value = objectVariableType.createValue(
                                constructorParams,
                                true
                            );

                            this.projectStore.dataContext.set(
                                variable.fullName,
                                value
                            );
                        }
                    }
                }

                if (value != null) {
                    const arrayValue = createJsArrayValue(
                        +this.assetsMap.typeIndexes[variable.type],
                        value,
                        this.assetsMap,
                        (type: string) => {
                            return getObjectVariableTypeFromType(
                                this.projectStore,
                                type
                            );
                        }
                    );

                    this.globalVariables.push({
                        kind: "object",
                        globalVariableIndex,
                        variable,
                        value: arrayValue,

                        objectVariableValue: value,
                        objectVariableType,

                        studioModified: false
                    });
                } else {
                    this.globalVariables.push({
                        kind: "object",
                        globalVariableIndex,
                        variable,
                        value: null,

                        objectVariableValue: null,
                        objectVariableType,

                        studioModified: false
                    });
                }
            } else if (variable.persistent) {
                if (isStructType(variable.type) || isArrayType(variable.type)) {
                    const arrayValue = createJsArrayValue(
                        +this.assetsMap.typeIndexes[variable.type],
                        value,
                        this.assetsMap,
                        undefined
                    );

                    this.globalVariables.push({
                        kind: "struct",
                        globalVariableIndex,
                        variable,
                        value: arrayValue
                    });
                } else {
                    this.globalVariables.push({
                        kind: "basic",
                        globalVariableIndex,
                        variable,
                        value
                    });
                }
            }
        }
    }

    override setObjectVariableValue(
        variableName: string,
        objectVariableValue: IObjectVariableValue
    ) {
        for (const globalVariable of this.globalVariables) {
            if (
                globalVariable.variable.name == variableName &&
                globalVariable.kind == "object"
            ) {
                globalVariable.value = createJsArrayValue(
                    +this.assetsMap.typeIndexes[globalVariable.variable.type],
                    objectVariableValue,
                    this.assetsMap,
                    (type: string) => {
                        return getObjectVariableTypeFromType(
                            this.projectStore,
                            type
                        );
                    }
                );
                globalVariable.objectVariableValue = objectVariableValue;
                globalVariable.studioModified = true;
                this.projectStore.dataContext.set(
                    globalVariable.variable.name,
                    objectVariableValue
                );
                return;
            }
        }
    }

    // The object variables changed in Studio (for example, the instrument is
    // connected) are sent to the engine, and the others are read from it.
    syncGlobalVariables() {
        const { wasm } = this.worker;

        for (const globalVariable of this.globalVariables) {
            const { globalVariableIndex } = globalVariable;

            if (
                globalVariable.kind == "object" &&
                globalVariable.studioModified
            ) {
                const valuePtr = createWasmValue(wasm, globalVariable.value);
                wasm._updateGlobalVariable(globalVariableIndex, valuePtr);
                wasm._valueFree(valuePtr);
                globalVariable.studioModified = false;
            } else {
                const engineValueWithType = getValue(
                    wasm,
                    wasm._getGlobalVariable(globalVariableIndex)
                );

                this.projectStore.dataContext.set(
                    globalVariable.variable.name,
                    engineValueWithType.value
                );
            }
        }
    }

    async destroyGlobalVariables() {
        // if stopped before the WASM module was initialized, the engine never
        // got the global variables, so there is nothing to read back from it
        const readFromEngine = this.wasmInitialized;

        for (let i = 0; i < this.globalVariables.length; i++) {
            const globalVariable = this.globalVariables[i];
            if (globalVariable.kind == "object") {
                this.projectStore.dataContext.set(
                    globalVariable.variable.name,
                    globalVariable.objectVariableValue
                );
            } else if (readFromEngine) {
                const engineValuePtr = this.worker.wasm._getGlobalVariable(
                    globalVariable.globalVariableIndex
                );
                const engineValueWithType = getValue(
                    this.worker.wasm,
                    engineValuePtr
                );
                this.projectStore.dataContext.set(
                    globalVariable.variable.name,
                    engineValueWithType.value
                );
            }
        }

        if (!this.error) {
            await this.projectStore.runtimeSettings.savePersistentVariables();
        }

        for (let i = 0; i < this.globalVariables.length; i++) {
            const globalVariable = this.globalVariables[i];
            if (globalVariable.kind == "object" && !readFromEngine) {
                if (globalVariable.objectVariableValue) {
                    globalVariable.objectVariableType.destroyValue(
                        globalVariable.objectVariableValue
                    );
                }
            } else if (globalVariable.kind == "object") {
                const engineValuePtr = this.worker.wasm._getGlobalVariable(
                    globalVariable.globalVariableIndex
                );

                const engineValueWithType = getValue(
                    this.worker.wasm,
                    engineValuePtr
                );

                if (typeof engineValueWithType.value == "object") {
                    let objectValue = globalVariable.objectVariableType.getValue
                        ? globalVariable.objectVariableType.getValue(
                              engineValueWithType.value
                          )
                        : undefined;
                    if (objectValue) {
                        globalVariable.objectVariableType.destroyValue(
                            objectValue
                        );
                    }
                }
            }
        }
    }

    ////////////////////////////////////////////////////////////////////////////////

    findInstrument(scpiCommand: ScpiCommand) {
        for (let i = 0; i < this.globalVariables.length; i++) {
            const globalVariable = this.globalVariables[i];
            if (globalVariable.kind == "object") {
                const instrument = globalVariable.objectVariableValue;

                const { InstrumentObject } =
                    require("instrument/instrument-object") as typeof InstrumentObjectModule;

                if (instrument instanceof InstrumentObject) {
                    if (scpiCommand.instrumentId == instrument.id) {
                        return instrument;
                    }
                }
            }
        }
        return undefined;
    }

    async executeScpiCommand(scpiCommand: ScpiCommand) {
        const instrument = this.findInstrument(scpiCommand);

        if (!instrument) {
            this.worker.postMessage({
                scpiResult: {
                    errorMessage: "instrument not found"
                }
            });
            return;
        }

        if (
            !instrument.isConnected &&
            (this.projectStore.context.type != "instrument-dashboard" ||
                instrument != this.projectStore.context.instrument)
        ) {
            const CONNECTION_TIMEOUT = 3000;
            const startTime = Date.now();
            do {
                if (!instrument.connection.isTransitionState) {
                    instrument.connection.connect();
                }
                await new Promise<boolean>(resolve => setTimeout(resolve, 10));
            } while (
                !instrument.isConnected &&
                Date.now() - startTime < CONNECTION_TIMEOUT
            );
        }

        if (!instrument.isConnected) {
            this.worker.postMessage({
                scpiResult: {
                    errorMessage: "instrument not connected"
                }
            });
            return;
        }

        const connection = instrument.connection;

        try {
            await connection.acquire(false);
        } catch (err: any) {
            this.worker.postMessage({
                scpiResult: {
                    errorMessage: err.toString()
                }
            });
            return;
        }

        const command = arrayBufferToBinaryString(scpiCommand.command);

        const timeout =
            scpiCommand.timeout > 0 ? scpiCommand.timeout : undefined;
        const delay = scpiCommand.delay >= 0 ? scpiCommand.delay : undefined;

        let result: any = "";
        try {
            if (scpiCommand.isQuery) {
                //console.log("SCPI query", command);
                result = await connection.query(command, { timeout, delay });
                //console.log("SCPI result", result);
            } else {
                //console.log("SCPI command", command);
                await connection.command(command, { timeout, delay });
                result = "";
            }
        } catch (err: any) {
            this.worker.postMessage({
                scpiResult: {
                    errorMessage: err.toString()
                }
            });
            return;
        } finally {
            connection.release();
        }

        const { FileHistoryItem } = await import(
            "instrument/window/history/items/file"
        );

        if (result instanceof FileHistoryItem) {
            const data = result.data;

            const { logDelete, activityLogStore } = await import(
                "instrument/window/history/activity-log"
            );

            logDelete(activityLogStore, result, {
                undoable: false
            });

            result = data;
        }

        let data: RendererToWorkerMessage;
        if (result instanceof Uint8Array) {
            data = {
                scpiResult: {
                    result
                }
            };
        } else if (typeof result == "number") {
            data = {
                scpiResult: {
                    result: binaryStringToArrayBuffer(result.toString())
                }
            };
        } else if (typeof result == "string") {
            data = {
                scpiResult: {
                    result: binaryStringToArrayBuffer(result)
                }
            };
        } else {
            data = {
                scpiResult: {
                    errorMessage: result.error
                        ? result.error
                        : "unknown SCPI result"
                }
            };
        }

        this.worker.postMessage(data);

        return;
    }

    ////////////////////////////////////////////////////////////////////////////////

    evalProperty(
        flowContext: IFlowContext,
        component: Component,
        propertyName: string
    ) {
        return this.componentProperties.evalProperty(
            flowContext,
            component,
            propertyName
        );
    }

    evalPropertyWithType(
        flowContext: IFlowContext,
        component: Component,
        propertyName: string
    ) {
        return this.componentProperties.evalPropertyWithType(
            flowContext,
            component,
            propertyName
        );
    }

    executeWidgetAction(
        flowContext: IFlowContext,
        widget: Widget,
        actionName: string,
        value: any,
        valueType: ValueType
    ) {
        const flowState = flowContext.flowState!;

        const flowStateIndex = this.flowStateToFlowIndexMap.get(flowState);
        if (flowStateIndex == undefined) {
            console.error("Unexpected!");
            return;
        }

        const flow = ProjectEditor.getFlow(widget);
        const flowPath = getObjectPathAsString(flow);
        const flowIndex = this.assetsMap.flowIndexes[flowPath];
        if (flowIndex == undefined) {
            console.error("Unexpected!");
            return;
        }

        const componentPath = getObjectPathAsString(widget);
        let componentIndex =
            this.assetsMap.flows[flowIndex].componentIndexes[componentPath];
        if (componentIndex == undefined) {
            console.error("Unexpected!");
            return;
        }

        let outputIndex =
            this.assetsMap.flows[flowIndex].components[componentIndex]
                .outputIndexes[actionName];
        if (outputIndex == undefined) {
            // console.error("Unexpected!");
            return;
        }

        const output =
            this.assetsMap.flows[flowIndex].components[componentIndex].outputs[
                outputIndex
            ];

        if (output.actionFlowIndex != -1) {
            console.log("output.actionFlowIndex", output.actionFlowIndex);
            componentIndex = -1;
            outputIndex = output.actionFlowIndex;
        }

        const valueTypeIndex = this.assetsMap.typeIndexes[valueType];
        if (valueTypeIndex == undefined) {
            console.error("Unexpected!");
            return;
        }

        const arrayValue = createJsArrayValue(
            +valueTypeIndex,
            value,
            this.assetsMap,
            (type: string) => {
                return getObjectVariableTypeFromType(this.projectStore, type);
            }
        );

        if (arrayValue == undefined) {
            console.error("Unexpected!");
            return;
        }

        const message: RendererToWorkerMessage = {};
        message.executeWidgetAction = {
            flowStateIndex,
            componentIndex,
            outputIndex,
            arrayValue
        };
        this.worker.postMessage(message);
    }

    onKeyDown(e: KeyboardEvent) {
        if (!this.projectStore.projectTypeTraits.isDashboard) {
            return;
        }

        if (!this.projectStore.runtime) {
            return;
        }

        if (this.projectStore.runtime.isDebuggerActive && this.isPaused) {
            return;
        }

        if (!this.selectedPage) {
            return;
        }

        const flowState = this.getFlowState(this.selectedPage);
        if (!flowState) {
            return;
        }

        const flowStateIndex = this.flowStateToFlowIndexMap.get(flowState);
        if (flowStateIndex == undefined) {
            console.error("Unexpected!");
            return;
        }

        sendKeyDownEvent(this.worker.wasm, flowStateIndex, e);
    }

    ////////////////////////////////////////////////////////////////////////////////

    widgetHandles: {
        flowStateIndex: number;
        componentIndex: number;
    }[] = [];

    hasWidgetHandle = (flowStateIndex: number, componentIndex: number) => {
        return (
            this.widgetHandles.find(
                widgetHandle =>
                    widgetHandle.flowStateIndex == flowStateIndex &&
                    widgetHandle.componentIndex == componentIndex
            ) != null
        );
    };

    getWidgetHandle = (flowStateIndex: number, componentIndex: number) => {
        this.widgetHandles.push({
            flowStateIndex,
            componentIndex
        });
        return this.widgetHandles.length;
    };

    getWidgetHandleInfo = (widgetHandle: number) => {
        return this.widgetHandles[widgetHandle - 1];
    };

    ////////////////////////////////////////////////////////////////////////////////

    renderPage(page: Page) {
        return <WasmCanvas />;
    }
}

////////////////////////////////////////////////////////////////////////////////

export const WasmCanvas = observer(
    class WasmCanvas extends React.Component {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        canvasRef = React.createRef<HTMLCanvasElement>();

        sendPointerEvent(event: PointerEvent) {
            const canvas = this.canvasRef.current;
            if (!canvas) {
                return;
            }
            const wasmRuntime = this.context.runtime as WasmRuntime;
            if (!wasmRuntime) {
                return;
            }

            var bbox = canvas.getBoundingClientRect();

            const left = wasmRuntime.selectedPage.left;
            const top = wasmRuntime.selectedPage.top;
            const width = wasmRuntime.selectedPage.width;
            const height = wasmRuntime.selectedPage.height;

            const x =
                (event.clientX -
                    bbox.left -
                    (wasmRuntime.isDebuggerActive
                        ? 0
                        : left + (wasmRuntime.displayWidth - width) / 2)) *
                (canvas.width / bbox.width);

            const y =
                (event.clientY -
                    bbox.top -
                    (wasmRuntime.isDebuggerActive
                        ? 0
                        : top + (wasmRuntime.displayHeight - height) / 2)) *
                (canvas.height / bbox.height);

            const pressed = event.buttons == 1 ? 1 : 0;

            wasmRuntime.pointerEvents.push({ x, y, pressed });

            event.preventDefault();
            event.stopPropagation();
        }

        onPointerDown = (event: PointerEvent) => {
            const canvas = this.canvasRef.current;
            if (!canvas) {
                return;
            }

            canvas.focus();

            const wasmRuntime = this.context.runtime as WasmRuntime;
            if (!wasmRuntime) {
                return;
            }

            if (event.buttons == 4) {
                wasmRuntime.wheelUpdated = true;
                wasmRuntime.wheelPressed = 1;
            }

            canvas.setPointerCapture(event.pointerId);
            this.sendPointerEvent(event);
        };

        onPointerMove = (event: PointerEvent) => {
            this.sendPointerEvent(event);
        };

        onPointerUp = (event: PointerEvent) => {
            const canvas = this.canvasRef.current;
            if (!canvas) {
                return;
            }

            const wasmRuntime = this.context.runtime as WasmRuntime;
            if (wasmRuntime) {
                wasmRuntime.wheelUpdated = true;
                wasmRuntime.wheelPressed = 0;
            }

            canvas.releasePointerCapture(event.pointerId);
            this.sendPointerEvent(event);
        };

        onPointerCancel = (event: PointerEvent) => {
            const canvas = this.canvasRef.current;
            if (!canvas) {
                return;
            }

            const wasmRuntime = this.context.runtime as WasmRuntime;
            if (wasmRuntime) {
                wasmRuntime.wheelUpdated = true;
                wasmRuntime.wheelPressed = 0;
            }

            canvas.releasePointerCapture(event.pointerId);
            this.sendPointerEvent(event);
        };

        onWheel = (event: WheelEvent) => {
            if (!this.canvasRef.current) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            this.canvasRef.current.focus();

            const wasmRuntime = this.context.runtime as WasmRuntime;
            if (!wasmRuntime) {
                return;
            }
            wasmRuntime.wheelUpdated = true;
            wasmRuntime.wheelDeltaY += event.deltaY;
        };

        onKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
            const wasmRuntime = this.context.runtime as WasmRuntime;
            if (!wasmRuntime) {
                return;
            }

            const LV_KEY_UP = 17; /*0x11*/
            const LV_KEY_DOWN = 18; /*0x12*/
            const LV_KEY_RIGHT = 19; /*0x13*/
            const LV_KEY_LEFT = 20; /*0x14*/
            const LV_KEY_ESC = 27; /*0x1B*/
            const LV_KEY_DEL = 127; /*0x7F*/
            const LV_KEY_BACKSPACE = 8; /*0x08*/
            const LV_KEY_ENTER = 10; /*0x0A, '\n'*/
            const LV_KEY_NEXT = 9; /*0x09, '\t'*/
            const LV_KEY_PREV = 11; /*0x0B, '*/
            const LV_KEY_HOME = 2; /*0x02, STX*/
            const LV_KEY_END = 3; /*0x03, ETX*/

            let key = 0;

            if (event.key == "ArrowRight") {
                key = LV_KEY_RIGHT;
            } else if (event.key == "ArrowLeft") {
                key = LV_KEY_LEFT;
            } else if (event.key == "ArrowUp") {
                key = LV_KEY_UP;
            } else if (event.key == "ArrowDown") {
                key = LV_KEY_DOWN;
            } else if (event.key == "Escape") {
                key = LV_KEY_ESC;
            } else if (event.key == "Backspace") {
                key = LV_KEY_BACKSPACE;
            } else if (event.key == "Delete") {
                key = LV_KEY_DEL;
            } else if (event.key == "Enter") {
                key = LV_KEY_ENTER;
            } else if (event.key == "Tab") {
                key = LV_KEY_NEXT;
            } else if (event.key == "ShiftTab") {
                key = LV_KEY_PREV;
            } else if (event.key == "Home") {
                key = LV_KEY_HOME;
            } else if (event.key == "End") {
                key = LV_KEY_END;
            } else if (event.key.length == 1) {
                key = event.key.charCodeAt(0);
            }

            if (key != 0) {
                event.preventDefault();
                event.stopPropagation();
                wasmRuntime.keysPressed.push(key);
            }
        };

        componentDidMount() {
            const canvasElement = this.canvasRef.current;
            if (!canvasElement) {
                return;
            }
            const canvas = canvasElement;

            const wasmRuntime = this.context.runtime as WasmRuntime;

            wasmRuntime.setCanvasContext(canvas.getContext("2d")!);

            canvas.addEventListener("pointerdown", this.onPointerDown, true);
            canvas.addEventListener("pointermove", this.onPointerMove, true);
            canvas.addEventListener("pointerup", this.onPointerUp, true);
            canvas.addEventListener(
                "pointercancel",
                this.onPointerCancel,
                true
            );
            canvas.addEventListener("wheel", this.onWheel, {
                passive: false
            });

            canvas.focus();
        }

        componentWillUnmount() {
            const canvasElement = this.canvasRef.current;
            if (canvasElement) {
                const canvas = canvasElement;

                canvas.removeEventListener(
                    "pointerdown",
                    this.onPointerDown,
                    true
                );
                canvas.removeEventListener(
                    "pointermove",
                    this.onPointerMove,
                    true
                );
                canvas.removeEventListener("pointerup", this.onPointerUp, true);
                canvas.removeEventListener(
                    "pointercancel",
                    this.onPointerCancel,
                    true
                );
                canvas.removeEventListener("wheel", this.onWheel, false);
            }
        }

        render() {
            const wasmRuntime = this.context.runtime as WasmRuntime;

            return (
                <canvas
                    tabIndex={0}
                    ref={this.canvasRef}
                    width={wasmRuntime.displayWidth}
                    height={wasmRuntime.displayHeight}
                    style={
                        this.context.project.settings.general.circularDisplay && Number.isInteger(wasmRuntime.displayWidth) && Number.isInteger(wasmRuntime.displayHeight)
                            ? {
                                  borderRadius: Math.min(
                                      wasmRuntime.displayWidth,
                                      wasmRuntime.displayWidth
                                  )
                              }
                            : this.context.project.settings.general
                                  .displayBorderRadius != 0
                            ? {
                                  borderRadius:
                                      this.context.project.settings.general
                                          .displayBorderRadius
                              }
                            : undefined
                    }
                    onKeyDown={this.onKeyDown}
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

class WasmDebuggerConnection extends DebuggerConnectionBase {
    constructor(private wasmRuntime: WasmRuntime) {
        super(wasmRuntime);
    }

    start() {}

    stop() {}

    sendMessageFromDebugger(data: string) {
        if (this.wasmRuntime.worker) {
            const message: RendererToWorkerMessage = {
                messageFromDebugger: binaryStringToArrayBuffer(data)
            };
            this.wasmRuntime.worker.postMessage(message);
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

class ComponentProperties {
    selectedPage: Page;

    // eval
    evalFlowStates = new Map<
        number,
        {
            evalComponents: Map<
                Component,
                {
                    componentIndex: number;
                    evalProperties: {
                        [propertyName: string]: {
                            propertyIndex: number;
                            propertyValueIndexes: {
                                [indexesPath: string]: number;
                            };
                        };
                    };
                }
            >;
        }
    >();
    evalProperties: IEvalProperty[] | undefined;
    propertyValues: IObservableValue<ValueWithType>[] = [];
    nextPropertyValueIndex: number = 0;

    // from packages/dashboard-runtime, set when it is stopped
    lastValues: Map<string, ValueWithType> | undefined;

    // assign
    assignFlowStates = new Map<
        number,
        {
            assignComponents: Map<
                Component,
                {
                    componentIndex: number;
                }
            >;
        }
    >();

    constructor(public wasmRuntime: WasmRuntime) {
        makeObservable(this, {
            propertyValues: observable
        });
    }

    reset() {
        this.evalFlowStates = new Map();
        this.evalProperties = undefined;
        this.nextPropertyValueIndex = 0;
        // the last one, because the widgets are evaluated again immediately
        runInAction(() => {
            this.propertyValues = [];
        });
    }

    evalPropertyWithType(
        flowContext: IFlowContext,
        component: Component,
        propertyName: string
    ) {
        const flowState = flowContext.flowState!;

        const flowStateIndex =
            this.wasmRuntime.flowStateToFlowIndexMap.get(flowState);
        if (flowStateIndex == undefined) {
            console.error("Unexpected!");
            return undefined;
        }

        let evalFlowState = this.evalFlowStates.get(flowStateIndex);
        if (!evalFlowState) {
            // add new evalFlowState
            evalFlowState = {
                evalComponents: new Map()
            };
            this.evalFlowStates.set(flowStateIndex, evalFlowState);
        }

        let evalComponent = evalFlowState.evalComponents.get(component);
        if (!evalComponent) {
            // add new evalComponent
            const flow = ProjectEditor.getFlow(component);
            const flowPath = getObjectPathAsString(flow);
            const flowIndex = this.wasmRuntime.assetsMap.flowIndexes[flowPath];
            if (flowIndex == undefined) {
                console.error("Unexpected!");
                return undefined;
            }

            const componentPath = getObjectPathAsString(component);
            const componentIndex =
                this.wasmRuntime.assetsMap.flows[flowIndex].componentIndexes[
                    componentPath
                ];
            if (componentIndex == undefined) {
                console.error("Unexpected!");
                return undefined;
            }

            evalComponent = {
                componentIndex,
                evalProperties: {}
            };

            evalFlowState.evalComponents.set(component, evalComponent);
        }

        let indexes = flowContext.dataContext.get(
            FLOW_ITERATOR_INDEXES_VARIABLE
        );
        if (indexes == undefined) {
            indexes = [0];
        }
        let indexesPath = indexes.join("/");

        let evalProperty = evalComponent.evalProperties[propertyName];
        if (evalProperty == undefined) {
            // add new evalProperty
            const propertyIndex = this.getPropertyIndex(
                component,
                propertyName
            );
            if (propertyIndex == -1) {
                console.error("Unexpected!");
                return undefined;
            }

            evalProperty = {
                propertyIndex,
                propertyValueIndexes: {
                    [indexesPath]: this.nextPropertyValueIndex
                }
            };

            evalComponent.evalProperties[propertyName] = evalProperty;

            if (this.evalProperties == undefined) {
                this.evalProperties = [];
            }

            this.evalProperties[this.nextPropertyValueIndex] = {
                flowStateIndex,
                componentIndex: evalComponent.componentIndex,
                propertyIndex: evalProperty.propertyIndex,
                propertyValueIndex: this.nextPropertyValueIndex,
                indexes
            };
            this.nextPropertyValueIndex++;
        } else {
            if (evalProperty.propertyValueIndexes[indexesPath] == undefined) {
                evalProperty.propertyValueIndexes[indexesPath] =
                    this.nextPropertyValueIndex;

                if (this.evalProperties == undefined) {
                    this.evalProperties = [];
                }

                this.evalProperties[this.nextPropertyValueIndex] = {
                    flowStateIndex,
                    componentIndex: evalComponent.componentIndex,
                    propertyIndex: evalProperty.propertyIndex,
                    propertyValueIndex: this.nextPropertyValueIndex,
                    indexes
                };

                this.nextPropertyValueIndex++;
            }
        }

        let propertyValueIndex = evalProperty.propertyValueIndexes[indexesPath];

        if (propertyValueIndex < this.propertyValues.length) {
            // get evaluated value
            return this.propertyValues[propertyValueIndex].get();
        }

        // not evaluated yet
        return this.lastValues?.get(
            getPropertyValueKey(
                flowStateIndex,
                evalComponent.componentIndex,
                evalProperty.propertyIndex,
                indexes
            )
        );
    }

    evalProperty(
        flowContext: IFlowContext,
        component: Component,
        propertyName: string
    ) {
        const result = this.evalPropertyWithType(
            flowContext,
            component,
            propertyName
        );
        if (result) {
            return result.value;
        }
        return undefined;
    }

    valuesFromWorker(widgetPropertyValues: IPropertyValue[]) {
        // one update of each widget, also if more of its values are changed
        runInAction(() => {
            for (const propertyValue of widgetPropertyValues) {
                for (
                    let i = this.propertyValues.length;
                    i < propertyValue.propertyValueIndex + 1;
                    i++
                ) {
                    // (not deep, a widget can change a JSON value in place)
                    this.propertyValues[i] = observable.box<ValueWithType>(
                        {
                            value: undefined,
                            valueType: "undefined"
                        },
                        { deep: false }
                    );
                }

                this.propertyValues[propertyValue.propertyValueIndex].set(
                    propertyValue.valueWithType
                );
            }
        });
    }

    private getPropertyIndex(component: Component, propertyName: string) {
        const classInfo = getClassInfo(component);

        let properties = classInfo.properties.filter(propertyInfo =>
            isFlowProperty(component, propertyInfo, [
                "input",
                "template-literal",
                "assignable"
            ])
        );

        if (classInfo.getAdditionalFlowProperties) {
            properties = [
                ...properties,
                ...classInfo.getAdditionalFlowProperties(component)
            ];
        }

        return properties.findIndex(property => property.name == propertyName);
    }
}

////////////////////////////////////////////////////////////////////////////////

function arrayBufferToBinaryString(data: Uint8Array) {
    const buffer = Buffer.from(data);
    return buffer.toString("binary");
}

function binaryStringToArrayBuffer(data: string) {
    const buffer = Buffer.from(data, "binary");
    return buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.byteLength
    );
}
