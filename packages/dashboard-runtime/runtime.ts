import type { CompiledDashboard } from "./compiled-dashboard";
import type { DashboardHost } from "./host";
import type {
    AssetsMap,
    EngineRequest,
    IWasmFlowRuntime,
    ValueWithType
} from "./types";

import type { DashboardComponentContext } from "./engine/component-context";
import { takeMessageToDebugger } from "./engine/engine-functions";
import { PropertyEvaluator } from "./engine/evaluator";
import { releaseRuntimeDashboardStates } from "./engine/execution-states";
import {
    EngineMessagesParser,
    FlowState,
    RESUME_MESSAGE,
    RUN_MODE_MESSAGE,
    RUNTIME_MESSAGES_FILTER
} from "./engine/messages";
import {
    registerWasmFlowRuntime,
    terminateWasmFlowRuntime
} from "./engine/modules";
import {
    ArrayValue,
    clearJSObjects,
    createWasmValue,
    getValue,
    initJSObjectsMap
} from "./engine/values";
import { WidgetHandles } from "./engine/widget-handles";
import {
    executeWidget,
    getActionDefinition,
    getObjectTypeDefinition,
    getWidgetDefinition
} from "./registry";
import {
    DashboardView,
    DashboardViewOptions,
    getComponentKey
} from "./view/view";
import { StyleSheet } from "./view/style-sheet";

import "./actions";
import "./object-types";
import "./widgets";

////////////////////////////////////////////////////////////////////////////////

const UPDATE_VIEW_PERIOD = 16; // ms

// The browser does not allow a shorter one for the nested timers.
const TICK_PERIOD = 4; // ms

export interface DashboardRuntimeOptions {
    // unique in the process
    wasmModuleId: number;

    // constructor exported by eez_runtime.js
    createWasmModule: (
        postMessage: (request: EngineRequest) => any
    ) => IWasmFlowRuntime;

    assets: Uint8Array;
    assetsMap: AssetsMap;
    dashboard: CompiledDashboard;

    // initial values, for example of the persistent variables
    globalVariables: {
        globalVariableIndex: number;
        value: null | undefined | number | boolean | string | ArrayValue;
    }[];

    darkTheme: boolean;

    host: DashboardHost;

    // in addition to the messages required by the runtime
    engineMessagesFilter?: number;
}

export class DashboardRuntime {
    readonly wasm: IWasmFlowRuntime;
    readonly dashboard: CompiledDashboard;
    readonly evaluator: PropertyEvaluator;
    readonly messages: EngineMessagesParser;
    readonly styleSheet: StyleSheet;

    isRTL = false;
    isStopped = false;

    // the engine can be called
    isInitialized = false;

    // Set by the views. In Studio each page has its own view.
    isPageShown = false;

    private views = new Set<DashboardView>();
    private widgetHandles = new WidgetHandles();

    // widgets executed in the flow since the last update of the views
    private executedComponents = new Set<string>();

    private mainLoopTimeout: any;
    private isTickNowSet = false;
    private updateTimeout: any;

    constructor(private options: DashboardRuntimeOptions) {
        const { wasmModuleId, assetsMap, dashboard, host } = options;

        this.dashboard = dashboard;
        this.styleSheet = new StyleSheet(dashboard);

        this.messages = new EngineMessagesParser(assetsMap.flows.length, {
            onPaused: () => {
                if (!host.onEngineMessages) {
                    this.sendMessageFromDebugger(RESUME_MESSAGE);
                }
            },
            onStopped: () => {
                // the flow is also stopped by an error, see onFlowError
                if (!this.isStopped) {
                    host.onStopped();
                }
            },
            onFlowError: errorMessage => host.onError(errorMessage)
        });

        initJSObjectsMap(assetsMap, wasmModuleId);

        const wasm = options.createWasmModule(this.onEngineRequest);
        this.wasm = wasm;

        wasm.wasmModuleId = wasmModuleId;
        wasm.assetsMap = assetsMap;
        wasm.services = host.services;

        wasm.onAsyncExecutionEnd = this.tickNow;

        wasm.getClassByName = this.getClassByName;

        wasm.readSettings = key => host.readSetting(key);
        wasm.writeSettings = (key, value) => host.writeSetting(key, value);

        wasm.hasWidgetHandle = (flowStateIndex, componentIndex) =>
            this.widgetHandles.has(flowStateIndex, componentIndex);
        wasm.getWidgetHandle = (flowStateIndex, componentIndex) =>
            this.widgetHandles.add(flowStateIndex, componentIndex);
        wasm.getWidgetHandleInfo = widgetHandle =>
            this.widgetHandles.get(widgetHandle);

        registerWasmFlowRuntime(wasm);

        this.evaluator = new PropertyEvaluator(wasm);
    }

    ////////////////////////////////////////////////////////////////////////////

    createView(container: HTMLElement, options: DashboardViewOptions = {}) {
        const view = new DashboardView(this, container, options, () =>
            this.views.delete(view)
        );
        this.views.add(view);
        return view;
    }

    // Values of the properties used by the views, by getPropertyValueKey. They
    // are also available after stop.
    getShownValues() {
        const values = new Map<string, ValueWithType>();
        for (const view of this.views) {
            view.watches.addValuesTo(values);
        }
        return values;
    }

    // The views show the last state until they are destroyed.
    stop() {
        this.isStopped = true;
        clearTimeout(this.mainLoopTimeout);
        clearTimeout(this.updateTimeout);
    }

    // releases the engine, must be called after stop
    dispose() {
        if (this.isInitialized) {
            this.evaluator.dispose();
        }
        clearJSObjects(this.wasm.wasmModuleId);
        terminateWasmFlowRuntime(this.wasm);
        releaseRuntimeDashboardStates(this.wasm.wasmModuleId);
    }

    ////////////////////////////////////////////////////////////////////////////

    sendMessageFromDebugger(message: string | Uint8Array) {
        const { wasm } = this;
        const data =
            typeof message == "string"
                ? new TextEncoder().encode(message)
                : message;
        const ptr = wasm._malloc(data.length);
        wasm.HEAPU8.set(data, ptr);
        wasm._onMessageFromDebugger(ptr, data.length);
        wasm._free(ptr);
    }

    setTheme(themeName: string) {
        this.styleSheet.setTheme(themeName);
        for (const view of this.views) {
            view.onThemeChanged();
        }
    }

    // Returns false if the engine can't be called for this flow any more. Must be
    // checked before the engine is called from the events of the DOM elements.
    isActive(flowState: FlowState) {
        return this.refreshFlowStates() && this.messages.isAlive(flowState);
    }

    // Reads the last changes of the flow states from the engine. Returns false if
    // the runtime is stopped.
    refreshFlowStates() {
        if (!this.isStopped) {
            this.processEngineMessages();
        }
        return !this.isStopped;
    }

    // Called after the engine is changed from outside of the engine (events of
    // the DOM elements), so the view is up to date without waiting for the
    // next period.
    scheduleUpdate() {
        if (this.isInitialized && !this.isStopped) {
            clearTimeout(this.updateTimeout);
            this.updateTimeout = setTimeout(this.update);
        }
    }

    // One tick of the flow. The engine executes the flow only after it is asked
    // for the screen, although it draws nothing. It returns after max. 5 ms, so
    // the user interface isn't blocked.
    tick() {
        if (this.isInitialized && !this.isStopped) {
            this.wasm._getSyncedBuffer();
            this.wasm._mainLoop();
        }
    }

    ////////////////////////////////////////////////////////////////////////////

    private onEngineRequest = (request: EngineRequest): any => {
        const { host } = this.options;

        if (request.init) {
            // the WASM module can be loaded after stop
            if (!this.isStopped) {
                this.start();
            }
            return undefined;
        }

        if (request.getObjectVariableMemberValue) {
            const { arrayValuePtr, memberIndex } =
                request.getObjectVariableMemberValue;
            const { value, valueType } = getValue(this.wasm, arrayValuePtr);
            const objectType = getObjectTypeDefinition(valueType);
            if (objectType) {
                const object = objectType.getValue(value);
                return object
                    ? objectType.valueFieldDescriptions[
                          memberIndex
                      ].getFieldValue(object)
                    : undefined;
            }
        }

        if (request.freeArrayValue) {
            const { value, valueType } = request.freeArrayValue;
            const objectType = getObjectTypeDefinition(valueType);
            if (objectType) {
                const object = objectType.getValue(value);
                if (object) {
                    objectType.destroyValue(object);
                }
                return undefined;
            }
        }

        if (request.setDashboardColorTheme) {
            this.setTheme(request.setDashboardColorTheme.themeName);
        }

        return host.onEngineRequest?.(request);
    };

    // name is from the assets map
    private getClassByName = (name: string) => {
        const type = this.dashboard.componentTypes[name] ?? name;

        const widget = getWidgetDefinition(type);
        if (widget) {
            return {
                classInfo: {
                    execute: (context: DashboardComponentContext) => {
                        executeWidget(widget, context);
                        this.executedComponents.add(
                            getComponentKey(
                                context.flowStateIndex,
                                context.componentIndex
                            )
                        );
                    }
                }
            };
        }

        const action = getActionDefinition(type);
        if (action) {
            return { classInfo: { execute: action.execute } };
        }

        return this.options.host.getClassByName?.(name);
    };

    private start() {
        const { wasm } = this;
        const {
            wasmModuleId,
            assets,
            assetsMap,
            globalVariables,
            darkTheme,
            host,
            engineMessagesFilter
        } = this.options;

        const ptr = wasm._malloc(assets.length);
        wasm.HEAPU8.set(assets, ptr);
        wasm._init(
            wasmModuleId,
            (RUNTIME_MESSAGES_FILTER | (engineMessagesFilter ?? 0)) >>> 0,
            ptr,
            assets.length,
            assetsMap.displayWidth,
            assetsMap.displayHeight,
            darkTheme,
            -(new Date().getTimezoneOffset() / 60) * 100,
            false
        );
        wasm._free(ptr);

        for (const { globalVariableIndex, value } of globalVariables) {
            const valuePtr = createWasmValue(wasm, value!);
            wasm._setGlobalVariable(globalVariableIndex, valuePtr);
            wasm._valueFree(valuePtr);
        }

        this.isInitialized = true;

        if (!host.onEngineMessages) {
            this.sendMessageFromDebugger(RUN_MODE_MESSAGE);
        }

        host.onStarted?.();

        this.mainLoop();
        this.update();
    }

    // The flow has more ticks than there are updates of the views, because each
    // Delay and each answer from a device waits for the next tick.
    private mainLoop = () => {
        if (this.isStopped) {
            return;
        }

        this.tick();

        if (!this.isStopped) {
            clearTimeout(this.mainLoopTimeout);
            this.isTickNowSet = false;
            this.mainLoopTimeout = setTimeout(this.mainLoop, TICK_PERIOD);
        }
    };

    // The flow continues with the result of an asynchronous action without
    // waiting for the next period. This makes a sequence of requests to a device
    // much faster.
    private tickNow = () => {
        if (this.isInitialized && !this.isStopped && !this.isTickNowSet) {
            this.isTickNowSet = true;
            clearTimeout(this.mainLoopTimeout);
            this.mainLoopTimeout = setTimeout(this.mainLoop);
        }
    };

    private update = () => {
        if (this.isStopped) {
            return;
        }

        try {
            this.updateViews();
        } catch (err) {
            // an error in one update must not stop the dashboard
            console.error(err);
        }

        if (!this.isStopped) {
            clearTimeout(this.updateTimeout);
            this.updateTimeout = setTimeout(this.update, UPDATE_VIEW_PERIOD);
        }
    };

    private updateViews() {
        const { host } = this.options;

        host.onBeforeFrame?.();

        this.processEngineMessages();
        if (this.isStopped) {
            return;
        }

        const isRTL = !!this.wasm._isRTL();
        const relayout = this.messages.timelineChanged || isRTL != this.isRTL;
        this.messages.timelineChanged = false;
        this.isRTL = isRTL;

        const { executedComponents } = this;
        this.executedComponents = new Set();

        for (const view of this.views) {
            view.update(relayout, executedComponents);
        }

        host.onAfterFrame?.(executedComponents);
    }

    private processEngineMessages() {
        const messages = takeMessageToDebugger(this.wasm.wasmModuleId);
        if (!messages) {
            return;
        }

        this.options.host.onEngineMessages?.(messages);

        // the host can stop the runtime
        if (!this.isStopped) {
            this.messages.parse(messages);
        }
    }
}
