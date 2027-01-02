import "./node-env";
import "./fix-path";

import os from "os";
import {
    app,
    session,
    ipcMain,
    powerSaveBlocker,
    BrowserWindow,
    nativeImage
} from "electron";
import { configure } from "mobx";

import { isDev } from "eez-studio-shared/util-electron";

require("@electron/remote/main").initialize();

import type * as HomeWindowModule from "main/home-window";
import { unloadVisa } from "instrument/connection/interfaces/visa-dll";
import { setup } from "main/setup";
import { HOME_WINDOW_URL } from "main/home-window";

// disable security warnings inside dev console
process.env["ELECTRON_DISABLE_SECURITY_WARNINGS"] = true as any;

configure({ enforceActions: "observed" });

const contextMenu = require("electron-context-menu");

contextMenu({
    showSaveImageAs: true
});

////////////////////////////////////////////////////////////////////////////////

app.commandLine.appendSwitch("disable-renderer-backgrounding");

// With up to 2 GB of RAM (e.g. BB3+) Chromium sets the V8 flag
// --optimize-for-size. It saves memory, but the garbage is then collected all
// the time: several times per second in the Scope of BB3+.
if (os.totalmem() <= 2 * 1024 ** 3) {
    app.commandLine.appendSwitch("js-flags", "--no-optimize-for-size");
}

// app.allowRendererProcessReuse = false;

let homeWindow: BrowserWindow;

app.on("ready", async function () {
    let buildProjectFilePath;
    const buildProjectArgIndex = process.argv.indexOf("--build-project");
    if (buildProjectArgIndex != -1) {
        if (buildProjectArgIndex + 1 < process.argv.length) {
            buildProjectFilePath = process.argv[buildProjectArgIndex + 1];
        }
    }

    if (!buildProjectFilePath && !isDev) {
        var gotTheLock = app.requestSingleInstanceLock();
        if (!gotTheLock) {
            app.quit();
            return;
        }
    }

    app.on("second-instance", function (event, commandLine, workingDirectory) {
        if (commandLine.includes("--reload-project")) {
            console.log("[reload-project] second-instance triggered, commandLine:", commandLine);
            const { reloadProject } =
                require("main/home-window") as typeof HomeWindowModule;
            console.log("[reload-project] calling reloadProject()");
            reloadProject();
            return;
        }
        console.log("[second-instance] commandLine:", commandLine);
        const { bringHomeWindowToFocus } =
            require("main/home-window") as typeof HomeWindowModule;
        bringHomeWindowToFocus();
        const { openFile } = require("main/menu");
        openFile(commandLine[commandLine.length - 1]);
    });

    // start with:
    // react devtools: npm start devToolsExtension="C:\Users\mvladic\AppData\Local\Google\Chrome\User Data\Default\Extensions\fmkadmapgofadopljbjfkapdkoienihi\4.10.1_0"
    // mobx devtools: npm start devToolsExtension="C:\Users\mvladic\AppData\Local\Google\Chrome\User Data\Default\Extensions\pfgnfdagidkfgccljigdamigbcnndkod\0.9.26_0"
    if (
        process.argv.length > 2 &&
        process.argv[2].startsWith("devToolsExtension=")
    ) {
        await app.whenReady();
        await session.defaultSession.loadExtension(
            process.argv[2].substr("devToolsExtension=".length),
            { allowFileAccess: true }
        );
    }

    const { loadSettings } = await import("main/settings");
    await loadSettings();

    await setup();

    await import("instrument/connection/interfaces/serial-ports-main");

    require("eez-studio-shared/service");

    const { openHomeWindow } = await import("main/home-window");
    if (buildProjectFilePath) {
        homeWindow = openHomeWindow({
            url: HOME_WINDOW_URL + "?build-project=1",
            showHidden: true
        });
    } else {
        homeWindow = openHomeWindow();
    }

    await import("main/menu");
});

// Quit when all windows are closed.
app.on("window-all-closed", function () {
    app.quit();
});

app.on("quit", function () {
    const { closeConnections } =
        require("instrument/connection/connection-main") as typeof import("instrument/connection/connection-main");

    closeConnections();

    unloadVisa();
});

app.on("will-finish-launching", async function () {
    app.on("open-file", async function (event, path) {
        event.preventDefault();
        const { openFile } = require("main/menu");
        openFile(path);
    });
});

ipcMain.once("open-command-line-project", async function () {
    const buildProjectArgIndex = process.argv.indexOf("--build-project");
    if (buildProjectArgIndex == -1) {
        const filePath = process.argv[process.argv.length - 1];
        const { openFile } = require("main/menu");
        openFile(filePath);
    } else {
        if (buildProjectArgIndex + 1 < process.argv.length) {
            const buildProjectFilePath = process.argv[buildProjectArgIndex + 1];

            // --render-page <page name> <PNG file> [--theme <index>] [--layout <name>]
            // [--select <index>: the child every Select shows]
            // [--background <color>: the preview background of a user widget page]
            let renderPageOptions;
            const renderPageArgIndex = process.argv.indexOf("--render-page");
            if (
                renderPageArgIndex != -1 &&
                renderPageArgIndex + 2 < process.argv.length
            ) {
                const argValue = (name: string) => {
                    const index = process.argv.indexOf(name);
                    return index != -1 && index + 1 < process.argv.length
                        ? process.argv[index + 1]
                        : undefined;
                };
                const theme = argValue("--theme");
                const select = argValue("--select");
                renderPageOptions = {
                    pageName: process.argv[renderPageArgIndex + 1],
                    outFile: process.argv[renderPageArgIndex + 2],
                    themeIndex: theme != undefined ? parseInt(theme) : undefined,
                    selectChildIndex:
                        select != undefined ? parseInt(select) : undefined,
                    background: argValue("--background")
                };
            }

            homeWindow.webContents.send(
                "build-project",
                buildProjectFilePath,
                renderPageOptions
            );
        }
    }
});

// CPU profile of the renderer for --render-page measuring (temporary): "start",
// then "stop" with the file to write the profile to
ipcMain.handle(
    "render-page-profile",
    async function (event, action: string, file?: string) {
        const debuggerApi = event.sender.debugger;
        if (action == "start") {
            if (!debuggerApi.isAttached()) {
                debuggerApi.attach("1.3");
            }
            await debuggerApi.sendCommand("Profiler.enable");
            await debuggerApi.sendCommand("Profiler.setSamplingInterval", {
                interval: 100
            });
            await debuggerApi.sendCommand("Profiler.start");
        } else {
            const { profile } = await debuggerApi.sendCommand("Profiler.stop");
            require("fs").writeFileSync(file!, JSON.stringify(profile));
            debuggerApi.detach();
        }
    }
);

ipcMain.on("on-build-project-message", function (event, message) {
    if (message) {
        console.log(message);
    } else {
        app.quit();
    }
});

// A native drag of local files out of a window, the files are all there (the
// Files view of BB3+ downloads them first); the icon is a PNG data URL.
ipcMain.on(
    "bb3plus-files-start-drag",
    function (event, files: string[], icon: string) {
        if (Array.isArray(files) && files.length > 0) {
            event.sender.startDrag({
                file: files[0],
                files,
                icon: nativeImage.createFromDataURL(icon)
            });
        }
    }
);

let powerSaveBlockerId: number | undefined = undefined;
ipcMain.on("preventAppSuspension", (event: any, on: boolean) => {
    if (on) {
        if (powerSaveBlockerId == undefined) {
            powerSaveBlockerId = powerSaveBlocker.start(
                "prevent-app-suspension"
            );
        }
    } else {
        if (powerSaveBlockerId != undefined) {
            powerSaveBlocker.stop(powerSaveBlockerId);
            powerSaveBlockerId = undefined;
        }
    }
});

process.on("warning", e => console.warn(e.stack));
