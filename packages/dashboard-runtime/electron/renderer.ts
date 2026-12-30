import { ipcRenderer } from "electron";
import { readFileSync } from "fs";
import path from "path";
import { pathToFileURL } from "url";

import {
    COMPILED_DASHBOARD_FORMAT_VERSION,
    CompiledDashboard
} from "../compiled-dashboard";
import type { DashboardHost } from "../host";
import type { AssetsMap } from "../types";

import { GlobalVariables } from "../engine/global-variables";
import { DashboardRuntime } from "../runtime";
import type { DashboardView } from "../view/view";

import {
    APP_CONFIG_FILE_NAME,
    AppConfig,
    ASSETS_FILE_NAME,
    ASSETS_MAP_FILE_NAME,
    COMPILED_DASHBOARD_FILE_NAME,
    DASHBOARD_FOLDER,
    DASHBOARD_FOLDER_URL,
    IPC_GET_USER_DATA_FOLDER,
    IPC_PRINT_TO_PDF,
    IPC_QUIT,
    IPC_SHOW_OPEN_DIALOG,
    IPC_SHOW_SAVE_DIALOG
} from "./app-files";
import { showDialog } from "./dialog";
import { SettingsFile } from "./settings-file";

////////////////////////////////////////////////////////////////////////////////

// Shows the dashboard in the container, called from src/index.html.
export async function startDashboard(container: HTMLElement) {
    try {
        await new DashboardApp(container).start();
    } catch (err: any) {
        console.error(err);
        showError(container, err.toString());
    }
}

class DashboardApp {
    private settings = new SettingsFile(
        path.join(
            ipcRenderer.sendSync(IPC_GET_USER_DATA_FOLDER),
            "settings.json"
        )
    );

    private config: AppConfig = JSON.parse(readFile(APP_CONFIG_FILE_NAME));
    private dashboard: CompiledDashboard = JSON.parse(
        readFile(COMPILED_DASHBOARD_FILE_NAME)
            .split(DASHBOARD_FOLDER_URL)
            .join(pathToFileURL(DASHBOARD_FOLDER).href + "/")
    );
    private assetsMap: AssetsMap = JSON.parse(readFile(ASSETS_MAP_FILE_NAME));

    private globalVariables: GlobalVariables;

    private runtime: DashboardRuntime | undefined;
    private view: DashboardView;

    // the elements and the class names are the same as in Studio, the CSS in the
    // projects can depend on them
    private viewport = document.createElement("div");
    private canvas = document.createElement("div");

    private host: DashboardHost = {
        services: {
            showDialog,
            showOpenDialog: options =>
                ipcRenderer.invoke(IPC_SHOW_OPEN_DIALOG, options),
            showSaveDialog: options =>
                ipcRenderer.invoke(IPC_SHOW_SAVE_DIALOG, options),
            printToPDF: (html, options) =>
                ipcRenderer.invoke(IPC_PRINT_TO_PDF, html, options),
            getPythonPath: () => undefined
        },

        readSetting: key => this.settings.read(key),
        writeSetting: (key, value) => this.settings.write(key, value),

        onError: errorMessage => {
            this.stop(false);
            showError(this.container, errorMessage);
        },

        // End action
        onStopped: () => ipcRenderer.send(IPC_QUIT)
    };

    constructor(private container: HTMLElement) {
        const { formatVersion } = this.dashboard;
        if (formatVersion != COMPILED_DASHBOARD_FORMAT_VERSION) {
            throw new Error(
                `The dashboard has format version ${formatVersion}, but the runtime supports version ${COMPILED_DASHBOARD_FORMAT_VERSION}`
            );
        }

        this.globalVariables = new GlobalVariables(
            this.dashboard,
            this.assetsMap,
            this.host
        );
    }

    async start() {
        const { container, viewport, canvas } = this;

        document.title = this.config.title;

        container.classList.add(
            "EezStudio_FlowCanvasContainer",
            "EezStudio_FlowViewerCanvasContainer",
            "runMode"
        );
        canvas.className = "eez-canvas";
        const pageContainer = document.createElement("div");
        canvas.append(pageContainer);
        viewport.append(canvas);
        container.append(viewport);

        // this can ask the user, for example for the serial port
        const globalVariables = await this.globalVariables.load();

        const runtime = new DashboardRuntime({
            wasmModuleId: 1,
            createWasmModule: require("../wasm/eez_runtime.js"),
            assets: readFileSync(path.join(DASHBOARD_FOLDER, ASSETS_FILE_NAME)),
            assetsMap: this.assetsMap,
            dashboard: this.dashboard,
            globalVariables,
            darkTheme: this.config.darkTheme,
            host: this.host
        });
        this.runtime = runtime;
        this.view = runtime.createView(pageContainer);

        new ResizeObserver(() => this.layout()).observe(viewport);
        this.view.onPageChanged = () => this.layout();

        document.addEventListener("keydown", event =>
            this.view.onKeyDown(event)
        );

        window.addEventListener("beforeunload", () => this.onClose());
    }

    // A page that is not scaled to fit is in the center. It can be scrolled if
    // the window is too small.
    private layout() {
        const { viewport, canvas, view } = this;
        const { page } = view;

        // otherwise the scrollbars caused by the previous position would reduce
        // the size
        canvas.style.left = "0";
        canvas.style.top = "0";
        viewport.style.overflow = page?.scaleToFit ? "hidden" : "auto";

        const { clientWidth, clientHeight } = viewport;
        view.setViewportSize(clientWidth, clientHeight);

        if (page && !page.scaleToFit) {
            const { width, height } = page.rect;
            const left = Math.max((clientWidth - width) / 2, 0);
            const top = Math.max((clientHeight - height) / 2, 0);
            canvas.style.left = `${Math.round(left)}px`;
            canvas.style.top = `${Math.round(top)}px`;
        }
    }

    private onClose() {
        const { runtime } = this;
        if (runtime && !runtime.isStopped) {
            // the field being edited changes its variable when it loses the
            // focus
            (document.activeElement as HTMLElement | null)?.blur();
            runtime.tick();

            this.stop(true);
        }
        this.settings.save();
    }

    private stop(saveVariables: boolean) {
        const { runtime } = this;
        if (!runtime || runtime.isStopped) {
            return;
        }
        runtime.stop();
        if (runtime.isInitialized) {
            if (saveVariables) {
                this.globalVariables.save(runtime.wasm);
            }
            this.globalVariables.destroyObjects(runtime.wasm);
        }
        runtime.dispose();
    }
}

////////////////////////////////////////////////////////////////////////////////

function readFile(fileName: string) {
    return readFileSync(path.join(DASHBOARD_FOLDER, fileName), "utf8");
}

function showError(container: HTMLElement, errorMessage: string) {
    const element = document.createElement("div");
    element.className = "eez-dashboard-error";

    const title = document.createElement("h5");
    title.textContent = "An error has occurred";

    const message = document.createElement("div");
    message.textContent = errorMessage;

    const button = document.createElement("button");
    button.className = "btn btn-primary";
    button.textContent = "Restart";
    button.addEventListener("click", () => location.reload());

    element.append(title, message, button);
    container.append(element);
}
