import {
    app,
    BrowserWindow,
    dialog,
    ipcMain,
    IpcMainInvokeEvent,
    Rectangle,
    screen,
    shell
} from "electron";
import { readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

import {
    APP_CONFIG_FILE_NAME,
    AppConfig,
    DASHBOARD_FOLDER,
    IPC_GET_USER_DATA_FOLDER,
    IPC_PRINT_TO_PDF,
    IPC_QUIT,
    IPC_SHOW_OPEN_DIALOG,
    IPC_SHOW_SAVE_DIALOG
} from "./app-files";

////////////////////////////////////////////////////////////////////////////////

// Main process of the standalone application, called from src/main.js.
export function startDashboardApp(options: {
    // page that shows the dashboard, see startDashboard in renderer.ts
    indexHtml: string;
    // icon of the window, not needed on macOS
    icon?: string;
}) {
    const config: AppConfig = JSON.parse(
        readFileSync(path.join(DASHBOARD_FOLDER, APP_CONFIG_FILE_NAME), "utf8")
    );

    const isFirstInstance = app.requestSingleInstanceLock();

    if (config.singleInstance) {
        if (!isFirstInstance) {
            app.quit();
            return;
        }
        app.on("second-instance", () => {
            const [window] = BrowserWindow.getAllWindows();
            if (window) {
                if (window.isMinimized()) {
                    window.restore();
                }
                window.focus();
            }
        });
    }

    if (!isFirstInstance) {
        // Only one process can use the browser data in the user data folder, and
        // the engine doesn't start without IndexedDB. So, an additional instance
        // must not touch this data (the settings are not a part of it).
        app.setPath(
            "sessionData",
            path.join(app.getPath("userData"), "Additional Instances")
        );
    }

    // the flow must run also when the window is not visible
    app.commandLine.appendSwitch("disable-renderer-backgrounding");

    addMessageHandlers();

    app.on("window-all-closed", () => app.quit());

    app.whenReady().then(() => openWindow(config, isFirstInstance, options));
}

////////////////////////////////////////////////////////////////////////////////

function openWindow(
    config: AppConfig,
    isFirstInstance: boolean,
    { indexHtml, icon }: { indexHtml: string; icon?: string }
) {
    const windowState = readWindowState();

    const window = new BrowserWindow({
        title: config.title,
        icon,
        width: config.windowWidth,
        height: config.windowHeight,
        // the saved bounds are of the window with its frame
        useContentSize: !windowState.bounds,
        ...windowState.bounds,
        fullscreen: config.fullScreen,
        show: false,
        webPreferences: {
            // additional instances have the browser data in the memory
            partition: isFirstInstance ? undefined : "additional-instance",
            // the actions use files, processes, sockets and serial ports
            nodeIntegration: true,
            contextIsolation: false,
            sandbox: false,
            // the HTTP action can use any server
            webSecurity: false,
            backgroundThrottling: false,
            spellcheck: false
        }
    });

    // the page has access to Node, so nothing else can be opened in the window
    window.webContents.on("will-navigate", event => {
        if (event.url != window.webContents.getURL()) {
            event.preventDefault();
            openExternal(event.url);
        }
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
        openExternal(url);
        return { action: "deny" };
    });

    // the title is set here, not in the page
    window.on("page-title-updated", event => event.preventDefault());

    // the menu has the developer tools and reload
    if (app.isPackaged) {
        window.removeMenu();
    }

    window.once("ready-to-show", () => {
        if (windowState.isMaximized && !config.fullScreen) {
            window.maximize();
        }
        window.show();
    });

    window.on("close", () => {
        if (!config.fullScreen) {
            saveWindowState(window);
        }
    });

    window.loadFile(indexHtml);
}

function openExternal(url: string) {
    if (/^(https?|mailto):/i.test(url)) {
        shell.openExternal(url);
    }
}

////////////////////////////////////////////////////////////////////////////////

interface WindowState {
    bounds?: Rectangle;
    isMaximized?: boolean;
}

function getWindowStateFilePath() {
    return path.join(app.getPath("userData"), "window-state.json");
}

function readWindowState(): WindowState {
    try {
        const windowState: WindowState = JSON.parse(
            readFileSync(getWindowStateFilePath(), "utf8")
        );
        return windowState.bounds && isVisible(windowState.bounds)
            ? windowState
            : {};
    } catch (err) {
        return {};
    }
}

function saveWindowState(window: BrowserWindow) {
    try {
        const windowState: WindowState = {
            bounds: window.getNormalBounds(),
            isMaximized: window.isMaximized()
        };
        writeFileSync(
            getWindowStateFilePath(),
            JSON.stringify(windowState),
            "utf8"
        );
    } catch (err) {
        console.error("Failed to save window state", err);
    }
}

// the display can be disconnected since the last start
function isVisible(bounds: Rectangle) {
    const { workArea } = screen.getDisplayMatching(bounds);
    return (
        bounds.x < workArea.x + workArea.width &&
        bounds.x + bounds.width > workArea.x &&
        bounds.y < workArea.y + workArea.height &&
        bounds.y + bounds.height > workArea.y
    );
}

////////////////////////////////////////////////////////////////////////////////

function addMessageHandlers() {
    ipcMain.on(IPC_GET_USER_DATA_FOLDER, event => {
        event.returnValue = app.getPath("userData");
    });

    ipcMain.on(IPC_QUIT, () => app.quit());

    ipcMain.handle(IPC_SHOW_OPEN_DIALOG, (event, options) =>
        dialog.showOpenDialog(getWindow(event), options)
    );

    ipcMain.handle(IPC_SHOW_SAVE_DIALOG, (event, options) =>
        dialog.showSaveDialog(getWindow(event), options)
    );

    ipcMain.handle(IPC_PRINT_TO_PDF, (event, html: string, options) =>
        printToPDF(getWindow(event), html, options)
    );
}

function getWindow(event: IpcMainInvokeEvent) {
    return BrowserWindow.fromWebContents(event.sender)!;
}

async function printToPDF(window: BrowserWindow, html: string, options: any) {
    const { filePath } = await dialog.showSaveDialog(window, {
        filters: [{ name: "PDF files", extensions: ["pdf"] }]
    });
    if (!filePath) {
        return;
    }

    const printWindow = new BrowserWindow({
        show: false,
        webPreferences: { sandbox: true, javascript: false }
    });
    // (a long URL with the data is not possible)
    const htmlFilePath = path.join(
        tmpdir(),
        `eez-dashboard-print-${process.pid}-${Date.now()}.html`
    );
    try {
        writeFileSync(
            htmlFilePath,
            `<!DOCTYPE html><meta charset="utf-8">` +
                `<body style="-webkit-print-color-adjust: exact">${html}`,
            "utf8"
        );
        await printWindow.loadFile(htmlFilePath);
        writeFileSync(
            filePath,
            await printWindow.webContents.printToPDF(options ?? {})
        );
        await shell.openPath(filePath);
    } catch (err: any) {
        dialog.showErrorBox("Print to PDF", err.toString());
    } finally {
        printWindow.destroy();
        rmSync(htmlFilePath, { force: true });
    }
}
