import fs from "fs";
import { ipcRenderer, shell, clipboard } from "electron";
import { dialog, getCurrentWindow } from "@electron/remote";
import { confirm } from "eez-studio-ui/dialog-electron";
import path from "path";
import React from "react";
import {
    observable,
    computed,
    action,
    runInAction,
    toJS,
    makeObservable,
    reaction
} from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";
import * as FlexLayout from "flexlayout-react";

import { app, createEmptyFile } from "eez-studio-shared/util-electron";
import { stringCompare } from "eez-studio-shared/string";
import {
    db,
    initInstrumentDatabase,
    InstrumentDatabase,
    instrumentDatabases
} from "eez-studio-shared/db";
import {
    LOCALES,
    getLocale,
    setLocale,
    DATE_FORMATS,
    getDateFormat,
    setDateFormat,
    TIME_FORMATS,
    getTimeFormat,
    setTimeFormat
} from "eez-studio-shared/i10n";
import { formatBytes } from "eez-studio-shared/formatBytes";

import { showDialog, Dialog } from "eez-studio-ui/dialog";
import { Loader } from "eez-studio-ui/loader";
import {
    AbsoluteFileInputProperty,
    BooleanProperty,
    InputProperty,
    PropertyList,
    SelectProperty,
    StaticProperty
} from "eez-studio-ui/properties";
import * as notification from "eez-studio-ui/notification";
import {
    Body,
    Header,
    ToolbarHeader,
    VerticalHeaderWithBody
} from "eez-studio-ui/header-with-body";

import dbVacuum from "db-services/vacuum";
import {
    migrateChartsInDatabase,
    IMigrateChartsProgress
} from "instrument/window/waveform/migrate-charts-db";
import { formatDateRelative, formatDateWithLocaleAndFormat } from "eez-studio-shared/util";
import type {
    IMruItem,
    ProjectEditorLayout,
    PropertiesEditor
} from "main/settings";
import { IconAction } from "eez-studio-ui/action";
import { Icon } from "eez-studio-ui/icon";
import { HOME_ICONS } from "project-editor/ui-components/icons";
import { FlexLayoutContainer } from "eez-studio-ui/FlexLayout";
import { homeLayoutModels } from "./home-layout-models";

////////////////////////////////////////////////////////////////////////////////

export const COMPACT_DATABASE_MESSAGE =
    "It is recommended to compact the database every 30 days.";

////////////////////////////////////////////////////////////////////////////////

const getIsDarkTheme = function () {
    return ipcRenderer.sendSync("getIsDarkTheme");
};

const setIsDarkTheme = function (value: boolean) {
    ipcRenderer.send("setIsDarkTheme", value);
};

////////////////////////////////////////////////////////////////////////////////

const getMRU: () => IMruItem[] = function () {
    return ipcRenderer.sendSync("getMRU");
};

const setMRU = function (value: IMruItem[]) {
    ipcRenderer.send("setMRU", toJS(value));
};

ipcRenderer.on("mru-changed", async (sender: any, mru: IMruItem[]) => {
    function isMruChanged(mru1: IMruItem[], mru2: IMruItem[]) {
        if (!!mru1 != !!mru) {
            return true;
        }

        if (mru1.length != mru2.length) {
            return true;
        }
        for (let i = 0; i < mru1.length; i++) {
            if (
                mru1[i].filePath != mru2[i].filePath ||
                mru1[i].projectType != mru2[i].projectType
            ) {
                return true;
            }
        }
        return false;
    }

    if (isMruChanged(mru, settingsController.mru)) {
        runInAction(() => (settingsController.mru = mru));
    }
});

////////////////////////////////////////////////////////////////////////////////

const getShowComponentsPaletteInProjectEditor = function () {
    return ipcRenderer.sendSync("getShowComponentsPaletteInProjectEditor");
};

const setShowComponentsPaletteInProjectEditor = function (value: boolean) {
    ipcRenderer.send("setShowComponentsPaletteInProjectEditor", value);
};

////////////////////////////////////////////////////////////////////////////////

const getProjectEditorLayout = function (): ProjectEditorLayout {
    return ipcRenderer.sendSync("getProjectEditorLayout");
};

const setProjectEditorLayout = function (value: ProjectEditorLayout) {
    ipcRenderer.send("setProjectEditorLayout", value);
};

// changed in another window
ipcRenderer.on(
    "projectEditorLayoutChanged",
    (sender: any, value: ProjectEditorLayout) => {
        runInAction(() => (settingsController._projectEditorLayout = value));
    }
);

////////////////////////////////////////////////////////////////////////////////

const getPropertiesEditor = function (): PropertiesEditor {
    return ipcRenderer.sendSync("getPropertiesEditor");
};

const setPropertiesEditor = function (value: PropertiesEditor) {
    ipcRenderer.send("setPropertiesEditor", value);
};

// changed in another window
ipcRenderer.on(
    "propertiesEditorChanged",
    (sender: any, value: PropertiesEditor) => {
        runInAction(() => (settingsController._propertiesEditor = value));
    }
);

////////////////////////////////////////////////////////////////////////////////

// the canvas of the page and action editors

const getShowGridDots = function (): boolean {
    return ipcRenderer.sendSync("getShowGridDots");
};

const setShowGridDots = function (value: boolean) {
    ipcRenderer.send("setShowGridDots", value);
};

const getShowAxisLines = function (): boolean {
    return ipcRenderer.sendSync("getShowAxisLines");
};

const setShowAxisLines = function (value: boolean) {
    ipcRenderer.send("setShowAxisLines", value);
};

// changed in another window
ipcRenderer.on("showGridDotsChanged", (sender: any, value: boolean) => {
    runInAction(() => (settingsController._showGridDots = value));
});

ipcRenderer.on("showAxisLinesChanged", (sender: any, value: boolean) => {
    runInAction(() => (settingsController._showAxisLines = value));
});

////////////////////////////////////////////////////////////////////////////////

class SettingsController {
    activetLocale = getLocale();
    activeDateFormat = getDateFormat();
    activeTimeFormat = getTimeFormat();

    selectedDatabase: InstrumentDatabase | undefined;

    locale: string = getLocale();
    dateFormat: string = getDateFormat();
    timeFormat: string = getTimeFormat();
    isDarkTheme: boolean = getIsDarkTheme();
    mru: IMruItem[] = getMRU();

    pythonUseCustomPath: boolean = false;
    pythonCustomPath: string = "";

    useLocalTemplates: boolean = false;
    localTemplatesPath: string = "";

    _showComponentsPaletteInProjectEditor: boolean =
        getShowComponentsPaletteInProjectEditor();

    _projectEditorLayout: ProjectEditorLayout = getProjectEditorLayout();

    _propertiesEditor: PropertiesEditor = getPropertiesEditor();

    _showGridDots: boolean = getShowGridDots();
    _showAxisLines: boolean = getShowAxisLines();

    constructor() {
        this.pythonUseCustomPath =
            window.localStorage.getItem("pythonUseCustomPath") == "1"
                ? true
                : false;
        this.pythonCustomPath =
            window.localStorage.getItem("pythonCustomPath") ?? "";

        this.useLocalTemplates =
            window.localStorage.getItem("useLocalTemplates") == "1"
                ? true
                : false;
        this.localTemplatesPath =
            window.localStorage.getItem("localTemplatesPath") ?? "";

        this.selectedDatabase = instrumentDatabases.activeDatabase;

        makeObservable(this, {
            selectedDatabase: observable,
            locale: observable,
            dateFormat: observable,
            timeFormat: observable,
            isDarkTheme: observable,
            mru: observable,
            restartRequired: computed,
            onLocaleChange: action.bound,
            onDateFormatChanged: action.bound,
            onTimeFormatChanged: action.bound,
            switchTheme: action.bound,
            removeItemFromMRU: action,
            pythonUseCustomPath: observable,
            pythonCustomPath: observable,
            useLocalTemplates: observable,
            localTemplatesPath: observable,
            _projectEditorLayout: observable,
            projectEditorLayout: computed,
            isProjectExplorerLayout: computed,
            setProjectEditorLayout: action.bound,
            _propertiesEditor: observable,
            propertiesEditor: computed,
            isPropertiesDialog: computed,
            setPropertiesEditor: action.bound,
            _showGridDots: observable,
            showGridDots: computed,
            setShowGridDots: action.bound,
            _showAxisLines: observable,
            showAxisLines: computed,
            setShowAxisLines: action.bound
        });

        this.onThemeSwitched();

        reaction(
            () => ({
                setCustomPath: this.pythonUseCustomPath,
                customPythonPath: this.pythonCustomPath
            }),
            ({ setCustomPath, customPythonPath }) => {
                window.localStorage.setItem(
                    "pythonUseCustomPath",
                    setCustomPath ? "1" : "0"
                );
                window.localStorage.setItem(
                    "pythonCustomPath",
                    customPythonPath
                );
            }
        );

        reaction(
            () => ({
                useLocalTemplates: this.useLocalTemplates,
                localTemplatesPath: this.localTemplatesPath
            }),
            ({ useLocalTemplates, localTemplatesPath }) => {
                window.localStorage.setItem(
                    "useLocalTemplates",
                    useLocalTemplates ? "1" : "0"
                );
                window.localStorage.setItem(
                    "localTemplatesPath",
                    localTemplatesPath
                );
            }
        );
    }

    get restartRequired() {
        return (
            instrumentDatabases.activeDatabase?.filePath !==
                instrumentDatabases.activeDatabasePath ||
            this.locale !== this.activetLocale ||
            this.dateFormat !== this.activeDateFormat ||
            this.timeFormat !== this.activeTimeFormat
        );
    }

    onLocaleChange(value: string) {
        this.locale = value;
        setLocale(value);
    }

    onDateFormatChanged(value: string) {
        this.dateFormat = value;
        setDateFormat(value);
    }

    onTimeFormatChanged(value: string) {
        this.timeFormat = value;
        setTimeFormat(value);
    }

    onThemeSwitchedTimeout: any;

    switchTheme(value: boolean) {
        if (this.onThemeSwitchedTimeout) {
            return;
        }

        this.isDarkTheme = value;
        setIsDarkTheme(value);
        this.onThemeSwitched();
    }

    onThemeSwitched() {
        const content = document.getElementById(
            "EezStudio_Content"
        ) as HTMLDivElement;
        content.style.opacity = "0";

        const body = document.querySelector("#EezStudio_Content>.EezStudio_HeaderWithBody>.EezStudio_Body");
        if (body && body instanceof HTMLDivElement && body.style) {
            body.style.display = "none";
        }

        const mainLinkElement = document.getElementById(
            "main-css"
        ) as HTMLLinkElement;

        const flexlayoutLinkElement = document.getElementById(
            "flexlayout-css"
        ) as HTMLLinkElement;

        if (this.isDarkTheme) {
            document.body.parentElement?.setAttribute("data-bs-theme", "dark");

            mainLinkElement.href =
                "../eez-studio-ui/_stylesheets/main-dark.css";

            flexlayoutLinkElement.href =
                "../../node_modules/flexlayout-react/style/dark.css";
        } else {
            document.body.parentElement?.setAttribute("data-bs-theme", "light");

            mainLinkElement.href = "../eez-studio-ui/_stylesheets/main.css";

            flexlayoutLinkElement.href =
                "../../node_modules/flexlayout-react/style/light.css";
        }

        this.onThemeSwitchedTimeout = setTimeout(() => {
            if (body && body instanceof HTMLDivElement && body.style) {
                body.style.display = "flex";
            }

            this.onThemeSwitchedTimeout = undefined;
            content.style.opacity = "";
        }, 50);
    }

    removeItemFromMRU(mruItem: IMruItem) {
        const i = this.mru.indexOf(mruItem);
        if (i != -1) {
            this.mru.splice(i, 1);
            setMRU(this.mru);
        }
    }

    addDatabase(filePath: string, isActive: boolean) {
        instrumentDatabases.addDatabase(filePath, isActive);

        runInAction(() => {
            this.selectedDatabase = instrumentDatabases.databases.find(
                database => database.filePath == filePath
            );
        });
    }

    createNewDatabase = async () => {
        let defaultPath = window.localStorage.getItem("lastDatabaseSavePath");

        const result = await dialog.showSaveDialog(getCurrentWindow(), {
            filters: [
                { name: "DB files", extensions: ["db"] },
                { name: "All Files", extensions: ["*"] }
            ],
            defaultPath: defaultPath ?? undefined
        });

        const filePath = result.filePath;

        if (filePath) {
            try {
                createEmptyFile(filePath);

                await initInstrumentDatabase(filePath);

                const onFinish = action((isActive: boolean) => {
                    this.addDatabase(filePath, isActive);

                    window.localStorage.setItem(
                        "lastDatabaseSavePath",
                        path.dirname(filePath)
                    );

                    if (isActive) {
                        this.askForRestart();
                    }
                });

                confirm(
                    "Do you want to make this database active?",
                    undefined,
                    () => onFinish(true),
                    () => onFinish(false)
                );
            } catch (error: any) {
                notification.error(error.toString());
            }
        }
    };

    openDatabase = async () => {
        let defaultPath = window.localStorage.getItem("lastDatabaseOpenPath");

        const result = await dialog.showOpenDialog(getCurrentWindow(), {
            properties: ["openFile"],
            filters: [
                { name: "DB files", extensions: ["db"] },
                { name: "All Files", extensions: ["*"] }
            ],
            defaultPath: defaultPath ?? undefined
        });

        const filePaths = result.filePaths;

        if (filePaths && filePaths[0]) {
            const filePath = filePaths[0];

            const onFinish = action((isActive: boolean) => {
                this.addDatabase(filePath, isActive);

                window.localStorage.setItem(
                    "lastDatabaseOpenPath",
                    path.dirname(filePath)
                );

                if (isActive) {
                    this.askForRestart();
                }
            });

            confirm(
                "Do you want to make this database active?",
                undefined,
                () => onFinish(true),
                () => onFinish(false)
            );
        }
    };

    askForRestart = () => {
        if (
            instrumentDatabases.activeDatabase &&
            instrumentDatabases.activeDatabase.filePath !=
                instrumentDatabases.activeDatabasePath
        ) {
            confirm(
                "Do you want to restart the application?",
                "Restart is required to finish activation of new database.",
                this.restart
            );
        }
    };

    restart = () => {
        app.relaunch();
        app.exit();
    };

    setAsActiveDatabase = action(() => {
        if (this.selectedDatabase) {
            instrumentDatabases.setAsActiveDatabase(this.selectedDatabase);

            this.askForRestart();
        }
    });

    deleteDatabase = () => {
        if (this.selectedDatabase) {
            instrumentDatabases.removeDatabase(this.selectedDatabase);
        }
    };

    showDatabasePathInFolder = () => {
        if (this.selectedDatabase) {
            shell.showItemInFolder(this.selectedDatabase.filePath);
        }
    };

    compactDatabase = () => {
        if (!this.selectedDatabase) {
            return;
        }
        showDialog(<CompactDatabaseDialog database={this.selectedDatabase} />);
    };

    migrateChartData = () => {
        if (!this.selectedDatabase) {
            return;
        }
        showDialog(<MigrateChartsDialog database={this.selectedDatabase} />);
    };

    get showComponentsPaletteInProjectEditor() {
        return this._showComponentsPaletteInProjectEditor;
    }

    set showComponentsPaletteInProjectEditor(value: boolean) {
        this._showComponentsPaletteInProjectEditor = value;
        setShowComponentsPaletteInProjectEditor(value);
    }

    get projectEditorLayout() {
        return this._projectEditorLayout;
    }

    get isProjectExplorerLayout() {
        return this._projectEditorLayout == "project-explorer";
    }

    setProjectEditorLayout(value: string) {
        const layout: ProjectEditorLayout =
            value == "project-explorer" ? "project-explorer" : "classic";
        this._projectEditorLayout = layout;
        setProjectEditorLayout(layout);
    }

    get propertiesEditor() {
        return this._propertiesEditor;
    }

    get isPropertiesDialog() {
        return this._propertiesEditor == "dialog";
    }

    setPropertiesEditor(value: string) {
        const propertiesEditor: PropertiesEditor =
            value == "dialog" ? "dialog" : "panel";
        this._propertiesEditor = propertiesEditor;
        setPropertiesEditor(propertiesEditor);
    }

    get showGridDots() {
        return this._showGridDots;
    }

    setShowGridDots(value: boolean) {
        this._showGridDots = value;
        setShowGridDots(value);
    }

    get showAxisLines() {
        return this._showAxisLines;
    }

    setShowAxisLines(value: boolean) {
        this._showAxisLines = value;
        setShowAxisLines(value);
    }
}

export const settingsController = new SettingsController();

////////////////////////////////////////////////////////////////////////////////

function formatElapsedMs(ms: number) {
    const totalSec = Math.max(0, ms / 1000);
    if (totalSec < 60) {
        return `${totalSec.toFixed(1)} s`;
    }
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

const CompactDatabaseDialog = observer(
    class CompactDatabaseDialog extends React.Component<{
        database: InstrumentDatabase;
    }> {
        sizeBefore: number;
        sizeAfter: number | undefined;
        sizeReduced: number | undefined;
        reclaimableBytes: number | undefined;
        estimatedSizeAfter: number | undefined;
        phase: "copying" | "writing" | "done" | "error" = "copying";
        progressPct = 5;
        journalBytes = 0;
        elapsedMs = 0;
        errorMessage: string | undefined;

        private startTime = Date.now();
        private pollTimer: any;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                sizeBefore: observable,
                sizeAfter: observable,
                sizeReduced: observable,
                reclaimableBytes: observable,
                estimatedSizeAfter: observable,
                phase: observable,
                progressPct: observable,
                journalBytes: observable,
                elapsedMs: observable,
                errorMessage: observable
            });

            this.sizeBefore = fs.statSync(this.props.database.filePath).size;
            this.readPageStats();
        }

        private readPageStats() {
            let targetDb: any;
            let openedOwnDb = false;
            try {
                if (this.props.database.isActive) {
                    targetDb = db;
                } else {
                    const Database = require("better-sqlite3");
                    targetDb = new Database(this.props.database.filePath, {
                        readonly: true
                    });
                    openedOwnDb = true;
                }
                const pageSize = Number(
                    targetDb.pragma("page_size", { simple: true })
                );
                const pageCount = Number(
                    targetDb.pragma("page_count", { simple: true })
                );
                const freelistCount = Number(
                    targetDb.pragma("freelist_count", { simple: true })
                );
                if (pageSize > 0 && pageCount > 0) {
                    this.reclaimableBytes = Math.max(
                        0,
                        freelistCount * pageSize
                    );
                    this.estimatedSizeAfter = Math.max(
                        pageSize,
                        (pageCount - freelistCount) * pageSize
                    );
                }
            } catch {
                // ignore if page stats are unavailable
            } finally {
                if (openedOwnDb && targetDb) {
                    try {
                        targetDb.close();
                    } catch {}
                }
            }
        }

        private pollProgress = () => {
            const elapsed = Date.now() - this.startTime;
            let journalSize = 0;
            try {
                const journalPath = this.props.database.filePath + "-journal";
                if (fs.existsSync(journalPath)) {
                    journalSize = fs.statSync(journalPath).size;
                }
            } catch {}

            runInAction(() => {
                this.elapsedMs = elapsed;
                if (journalSize > 0) {
                    this.phase = "writing";
                    this.journalBytes = Math.max(
                        this.journalBytes,
                        journalSize
                    );
                    const expectedWrite = Math.max(
                        1,
                        this.estimatedSizeAfter ?? this.sizeBefore
                    );
                    const writeRatio = Math.min(
                        1,
                        this.journalBytes / expectedWrite
                    );
                    this.progressPct = Math.max(
                        this.progressPct,
                        Math.min(95, Math.round(45 + writeRatio * 50))
                    );
                } else if (this.phase === "copying") {
                    // Estimate stage 1 copy progress smoothly up to 45%
                    const expectedCopyBytes = Math.max(
                        1024 * 1024,
                        this.estimatedSizeAfter ?? this.sizeBefore
                    );
                    const estCopyMs = Math.max(
                        2000,
                        (expectedCopyBytes / (180 * 1024 * 1024)) * 1000
                    );
                    const ratio = 1 - Math.exp(-elapsed / estCopyMs);
                    this.progressPct = Math.max(
                        5,
                        Math.min(44, Math.round(5 + ratio * 39))
                    );
                }
            });
        };

        async componentDidMount() {
            this.startTime = Date.now();
            this.pollTimer = setInterval(this.pollProgress, 200);

            try {
                await dbVacuum({
                    filePath: this.props.database.filePath,
                    isActive: this.props.database.isActive
                });

                clearInterval(this.pollTimer);
                this.pollTimer = undefined;

                runInAction(() => {
                    this.elapsedMs = Date.now() - this.startTime;
                    this.phase = "done";
                    this.progressPct = 100;

                    this.props.database.timeOfLastDatabaseCompactOperation =
                        Date.now();

                    this.sizeAfter = fs.statSync(
                        this.props.database.filePath
                    ).size;

                    this.props.database.databaseSize = this.sizeAfter!;

                    if (this.sizeBefore > 0) {
                        this.sizeReduced =
                            (100 * (this.sizeBefore - this.sizeAfter!)) /
                            this.sizeBefore;
                        if (this.sizeReduced < 1) {
                            this.sizeReduced =
                                Math.round(100 * this.sizeReduced) / 100;
                        } else if (this.sizeReduced < 10) {
                            this.sizeReduced =
                                Math.round(10 * this.sizeReduced) / 10;
                        } else {
                            this.sizeReduced = Math.round(this.sizeReduced);
                        }
                    } else {
                        this.sizeReduced = 0;
                    }
                });
            } catch (err: any) {
                clearInterval(this.pollTimer);
                this.pollTimer = undefined;

                const msg = err?.message || String(err);
                runInAction(() => {
                    this.elapsedMs = Date.now() - this.startTime;
                    this.phase = "error";
                    this.errorMessage = msg;
                });
                notification.error(msg);
            }
        }

        componentWillUnmount() {
            if (this.pollTimer) {
                clearInterval(this.pollTimer);
                this.pollTimer = undefined;
            }
        }

        render() {
            const isRunning =
                this.phase === "copying" || this.phase === "writing";

            const title =
                this.phase === "done"
                    ? "Database Compacted"
                    : this.phase === "error"
                      ? "Compacting Database Failed"
                      : "Compacting Database";

            const statusText =
                this.phase === "writing"
                    ? `Writing compacted database… (${this.progressPct}%)`
                    : `Copying active database pages… (${this.progressPct}%)`;

            return (
                <Dialog
                    open={true}
                    backdrop={false}
                    title={title}
                    size="small"
                    cancelButtonText="Close"
                    cancelDisabled={isRunning}
                >
                    <div className="EezStudio_DatabaseProgress">
                        {isRunning && (
                            <>
                                <div className="EezStudio_DatabaseProgressStatus">
                                    <Loader style={{ margin: 0 }} />
                                    <span>{statusText}</span>
                                </div>
                                <div className="progress">
                                    <div
                                        className="progress-bar progress-bar-striped progress-bar-animated"
                                        role="progressbar"
                                        style={{
                                            width: `${this.progressPct}%`
                                        }}
                                    />
                                </div>
                            </>
                        )}
                        {this.phase === "done" && (
                            <div className="progress">
                                <div
                                    className="progress-bar bg-success"
                                    role="progressbar"
                                    style={{ width: "100%" }}
                                />
                            </div>
                        )}
                        {this.phase === "error" && this.errorMessage && (
                            <div className="alert alert-danger">
                                {this.errorMessage}
                            </div>
                        )}
                        <table className="EezStudio_CompactDatabaseDialogTable">
                            <tbody>
                                <tr>
                                    <td>Size before</td>
                                    <td>{formatBytes(this.sizeBefore)}</td>
                                </tr>
                                {this.reclaimableBytes !== undefined &&
                                    isRunning && (
                                        <tr>
                                            <td>Estimated reclaimable</td>
                                            <td>
                                                {formatBytes(
                                                    this.reclaimableBytes
                                                )}
                                            </td>
                                        </tr>
                                    )}
                                <tr>
                                    <td>Size after</td>
                                    <td>
                                        {this.sizeAfter !== undefined
                                            ? formatBytes(this.sizeAfter)
                                            : "—"}
                                    </td>
                                </tr>
                                {this.sizeReduced !== undefined && (
                                    <tr>
                                        <td>Size reduced by</td>
                                        <td>
                                            {formatBytes(
                                                Math.max(
                                                    0,
                                                    this.sizeBefore -
                                                        this.sizeAfter!
                                                )
                                            )}{" "}
                                            ({this.sizeReduced}%)
                                        </td>
                                    </tr>
                                )}
                                <tr>
                                    <td>Elapsed time</td>
                                    <td>{formatElapsedMs(this.elapsedMs)}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </Dialog>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const MigrateChartsDialog = observer(
    class MigrateChartsDialog extends React.Component<{
        database: InstrumentDatabase;
    }> {
        progress: IMigrateChartsProgress = {
            phase: "scanning",
            processed: 0,
            total: 0,
            convertedToDlog: 0,
            compressedDlog: 0,
            alreadyUpToDate: 0,
            skipped: 0,
            errors: 0,
            bytesBefore: 0,
            bytesAfter: 0
        };
        cancelling = false;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                progress: observable.ref,
                cancelling: observable,
                requestCancel: action.bound
            });
        }

        requestCancel() {
            this.cancelling = true;
        }

        async componentDidMount() {
            let targetDb: any = db;
            let openedOwnDb = false;

            try {
                if (!this.props.database.isActive) {
                    const Database = require("better-sqlite3");
                    targetDb = new Database(this.props.database.filePath);
                    openedOwnDb = true;
                }

                const result = await migrateChartsInDatabase(targetDb, {
                    onProgress: progress => {
                        runInAction(() => {
                            this.progress = progress;
                        });
                    },
                    isCancelled: () => this.cancelling
                });

                runInAction(() => {
                    this.progress = result;
                    try {
                        this.props.database.databaseSize = fs.statSync(
                            this.props.database.filePath
                        ).size;
                    } catch {}
                });
            } catch (err: any) {
                runInAction(() => {
                    this.progress = {
                        ...this.progress,
                        phase: "error",
                        errorMessage: err?.message || String(err)
                    };
                });
                notification.error(err?.message || String(err));
            } finally {
                if (openedOwnDb && targetDb) {
                    try {
                        targetDb.close();
                    } catch {}
                }
            }
        }

        render() {
            const p = this.progress;
            const isRunning = p.phase === "scanning" || p.phase === "migrating";
            const pct =
                p.total > 0 ? Math.round((100 * p.processed) / p.total) : 0;

            const savedBytes = Math.max(0, p.bytesBefore - p.bytesAfter);
            let savedPct: number | undefined;
            if (p.bytesBefore > 0 && p.bytesAfter <= p.bytesBefore) {
                savedPct = (100 * savedBytes) / p.bytesBefore;
                savedPct =
                    savedPct < 1
                        ? Math.round(100 * savedPct) / 100
                        : savedPct < 10
                          ? Math.round(10 * savedPct) / 10
                          : Math.round(savedPct);
            }

            const title =
                p.phase === "done"
                    ? "Chart Data Migration Complete"
                    : p.phase === "cancelled"
                      ? "Chart Data Migration Cancelled"
                      : p.phase === "error"
                        ? "Chart Data Migration Failed"
                        : "Migrating Chart Data";

            const additionalButtons = isRunning
                ? [
                      {
                          id: "cancel-migrate",
                          type: "secondary" as const,
                          position: "right" as const,
                          text: this.cancelling ? "Cancelling..." : "Cancel",
                          disabled: this.cancelling,
                          style: { marginLeft: "auto" },
                          onClick: this.requestCancel
                      }
                  ]
                : undefined;

            return (
                <Dialog
                    open={true}
                    backdrop={false}
                    title={title}
                    size="small"
                    cancelButtonText="Close"
                    cancelDisabled={isRunning}
                    additionalButtons={additionalButtons}
                >
                    <div className="EezStudio_DatabaseProgress">
                        {p.phase === "scanning" && (
                            <div className="EezStudio_DatabaseProgressStatus">
                                <Loader style={{ margin: 0 }} />
                                <span>Scanning database for charts…</span>
                            </div>
                        )}
                        {p.phase === "migrating" && (
                            <>
                                <div className="EezStudio_DatabaseProgressStatus">
                                    <Loader style={{ margin: 0 }} />
                                    <span>
                                        Processing {p.processed} / {p.total} (
                                        {pct}%)
                                    </span>
                                </div>
                                <div className="progress">
                                    <div
                                        className="progress-bar progress-bar-striped progress-bar-animated"
                                        role="progressbar"
                                        style={{ width: `${pct}%` }}
                                    />
                                </div>
                            </>
                        )}
                        {p.phase === "done" && (
                            <div className="progress">
                                <div
                                    className="progress-bar bg-success"
                                    role="progressbar"
                                    style={{ width: "100%" }}
                                />
                            </div>
                        )}
                        {p.phase === "error" && p.errorMessage && (
                            <div className="alert alert-danger">
                                {p.errorMessage}
                            </div>
                        )}
                        <table className="EezStudio_CompactDatabaseDialogTable">
                            <tbody>
                                <tr>
                                    <td>Charts scanned</td>
                                    <td>
                                        {p.processed} / {p.total}
                                    </td>
                                </tr>
                                <tr>
                                    <td>Converted to DLOG</td>
                                    <td>{p.convertedToDlog}</td>
                                </tr>
                                <tr>
                                    <td>Compressed DLOG</td>
                                    <td>{p.compressedDlog}</td>
                                </tr>
                                <tr>
                                    <td>Already up to date</td>
                                    <td>{p.alreadyUpToDate}</td>
                                </tr>
                                {p.skipped > 0 && (
                                    <tr>
                                        <td>Skipped</td>
                                        <td>{p.skipped}</td>
                                    </tr>
                                )}
                                {p.errors > 0 && (
                                    <tr>
                                        <td>Errors</td>
                                        <td>{p.errors}</td>
                                    </tr>
                                )}
                                {p.bytesBefore > 0 && (
                                    <>
                                        <tr>
                                            <td>Chart data before</td>
                                            <td>{formatBytes(p.bytesBefore)}</td>
                                        </tr>
                                        <tr>
                                            <td>Chart data after</td>
                                            <td>{formatBytes(p.bytesAfter)}</td>
                                        </tr>
                                        {savedPct !== undefined && (
                                            <tr>
                                                <td>Saved</td>
                                                <td>
                                                    {formatBytes(savedBytes)} (
                                                    {savedPct}%)
                                                </td>
                                            </tr>
                                        )}
                                    </>
                                )}
                            </tbody>
                        </table>
                        {!isRunning &&
                            (p.convertedToDlog > 0 || p.compressedDlog > 0) && (
                                <div className="EezStudio_MigrateChartsHint">
                                    Run Compact Database afterwards to reclaim
                                    freed disk space in the database file.
                                </div>
                            )}
                    </div>
                </Dialog>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const DatabaseListItem = observer(
    class DbPathListItem extends React.Component<{
        database: InstrumentDatabase;
        isSelected: boolean;
        onSelect: () => void;
    }> {
        render() {
            const { database, isSelected, onSelect } = this.props;

            const className = classNames({
                selected: isSelected
            });

            return (
                <tr className={className} onClick={onSelect}>
                    <td>
                        {path.parse(database.filePath).name}
                        {database.isActive && (
                            <span className="EezStudio_Settings_Databases_ActiveTag">
                                Active
                            </span>
                        )}
                    </td>
                </tr>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const SelectedDatabaseDetails = observer(
    class SelectedDatabaseDetails extends React.Component {
        render() {
            const selectedDatabase = settingsController.selectedDatabase;
            if (!selectedDatabase) {
                return null;
            }

            return (
                <div className="EezStudio_Settings_Database_Details">
                    {!selectedDatabase.isActive && (
                        <div>
                            <button
                                className="btn btn-primary btn-sm"
                                onClick={settingsController.setAsActiveDatabase}
                            >
                                Set as Active
                            </button>
                        </div>
                    )}

                    <div>
                        <label
                            htmlFor="EezStudio_ProjectEditorScrapbook_ItemDetails_Description"
                            className="form-label"
                        >
                            Description:
                        </label>
                        <textarea
                            className="form-control"
                            id="EezStudio_ProjectEditorScrapbook_ItemDetails_Description"
                            rows={3}
                            value={selectedDatabase.description}
                            onChange={action(event => {
                                selectedDatabase.description =
                                    event.target.value;
                            })}
                            onBlur={() => selectedDatabase.storeDescription()}
                        ></textarea>
                    </div>

                    <div>
                        <label className="form-label">Path:</label>
                        <div>{selectedDatabase.filePath}</div>

                        <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={
                                settingsController.showDatabasePathInFolder
                            }
                            style={{ marginTop: "5px" }}
                        >
                            Show in Folder
                        </button>

                        <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                                clipboard.writeText(selectedDatabase.filePath)
                            }
                            style={{ marginTop: "5px", marginLeft: "5px" }}
                        >
                            Copy Path to Clipboard
                        </button>
                    </div>

                    <div
                        className={classNames("EezStudio_DatabaseCompactDiv", {
                            databaseCompactIsAdvisable:
                                selectedDatabase.isCompactDatabaseAdvisable
                        })}
                    >
                        {selectedDatabase.isCompactDatabaseAdvisable && (
                            <Icon
                                className="EezStudio_DatabaseCompactDiv_Icon"
                                icon={HOME_ICONS.warning}
                                size={16}
                            />
                        )}
                        <div>
                            <div>
                                Database size is{" "}
                                {formatBytes(selectedDatabase.databaseSize)}.
                            </div>
                            <div>
                                Database compacted{" "}
                                {formatDateRelative(
                                    selectedDatabase.timeOfLastDatabaseCompactOperation
                                )}
                                .
                            </div>
                            {selectedDatabase.isCompactDatabaseAdvisable && (
                                <div>{COMPACT_DATABASE_MESSAGE}</div>
                            )}
                            <div className="EezStudio_DatabaseCompactDiv_Button">
                                <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={settingsController.compactDatabase}
                                >
                                    Compact Database
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="EezStudio_DatabaseMigrateChartsDiv">
                        <div>
                            Convert all legacy charts in this database to DLOG
                            format and compress all DLOG chart data.
                        </div>
                        <div className="EezStudio_DatabaseMigrateChartsDiv_Button">
                            <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={settingsController.migrateChartData}
                            >
                                Migrate Chart Data
                            </button>
                        </div>
                    </div>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const DatatabaseList = observer(
    class DatatabaseList extends React.Component {
        ref = React.createRef<HTMLDivElement>();

        componentDidMount() {
            this.ensureSelectedVisible();
        }

        componentDidUpdate() {
            this.ensureSelectedVisible();
        }

        ensureSelectedVisible() {
            const selected = this.ref.current?.querySelector(".selected");
            if (selected) {
                selected.scrollIntoView({ block: "nearest" });
            }
        }

        render() {
            return (
                <VerticalHeaderWithBody className="EezStudio_Settings_Databases_List">
                    <ToolbarHeader>
                        <IconAction
                            icon={HOME_ICONS.add}
                            title="Create a new database"
                            onClick={settingsController.createNewDatabase}
                        />
                        <IconAction
                            icon={HOME_ICONS.folder}
                            title="Open an existing database"
                            onClick={settingsController.openDatabase}
                        />
                        <IconAction
                            icon={HOME_ICONS.delete}
                            title="Delete a database"
                            onClick={settingsController.deleteDatabase}
                            enabled={
                                settingsController.selectedDatabase &&
                                !settingsController.selectedDatabase.isActive
                            }
                        />
                    </ToolbarHeader>
                    <Body>
                        <div
                            className="EezStudio_Settings_Databases_List_Body"
                            ref={this.ref}
                        >
                            <table>
                                <tbody>
                                    {instrumentDatabases.databases.map(
                                        database => (
                                            <DatabaseListItem
                                                key={database.filePath}
                                                database={database}
                                                isSelected={
                                                    database.filePath ==
                                                    settingsController
                                                        .selectedDatabase
                                                        ?.filePath
                                                }
                                                onSelect={action(
                                                    action(() => {
                                                        settingsController.selectedDatabase =
                                                            database;
                                                    })
                                                )}
                                            />
                                        )
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </Body>
                </VerticalHeaderWithBody>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const Databases = observer(
    class Databases extends React.Component {
        // The card is as tall as the taller of the list and the details.
        // FlexLayout positions them absolutely, so each is wrapped in a div
        // as tall as its content and the heights of these divs are measured.
        height: number = 0;

        listElement: HTMLDivElement | null = null;
        detailsElement: HTMLDivElement | null = null;

        resizeObserver = new ResizeObserver(() => this.updateHeight());

        constructor(props: {}) {
            super(props);

            makeObservable(this, {
                height: observable,
                updateHeight: action
            });
        }

        componentWillUnmount() {
            this.resizeObserver.disconnect();
        }

        updateHeight() {
            this.height = Math.max(
                this.listElement?.offsetHeight ?? 0,
                this.detailsElement?.offsetHeight ?? 0
            );
        }

        observe(
            oldElement: HTMLDivElement | null,
            newElement: HTMLDivElement | null
        ) {
            if (oldElement) {
                this.resizeObserver.unobserve(oldElement);
            }
            if (newElement) {
                this.resizeObserver.observe(newElement);
            }
            return newElement;
        }

        listRef = (element: HTMLDivElement | null) => {
            this.listElement = this.observe(this.listElement, element);
            this.updateHeight();
        };

        detailsRef = (element: HTMLDivElement | null) => {
            this.detailsElement = this.observe(this.detailsElement, element);
            this.updateHeight();
        };

        factory = (node: FlexLayout.TabNode) => {
            var component = node.getComponent();

            if (component === "list") {
                return (
                    <div ref={this.listRef}>
                        <DatatabaseList />
                    </div>
                );
            }

            if (component === "details") {
                return (
                    <div ref={this.detailsRef}>
                        <SelectedDatabaseDetails />
                    </div>
                );
            }

            return null;
        };

        render() {
            return (
                <div
                    className="EezStudio_Settings_Databases"
                    style={
                        this.height > 0
                            ? // the borders of the card are 1px
                              { height: this.height + 2 }
                            : undefined
                    }
                >
                    <FlexLayoutContainer
                        model={homeLayoutModels.databaseSettings}
                        factory={this.factory}
                    />
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const PythonSettings = observer(
    class PythonSettings extends React.Component {
        constructor(props: any) {
            super(props);

            const { PythonShell } =
                require("python-shell") as typeof import("python-shell");

            PythonShell.runString(
                "import sys;print(sys.executable)",
                undefined,
                action((err, output) => {
                    if (err) {
                        console.log(err);
                        this.pythonPathError = true;
                    } else if (!output) {
                        this.pythonPathError = true;
                    } else {
                        this.pythonPath = output[0];
                    }
                })
            );

            makeObservable(this, {
                pythonPath: observable,
                pythonPathError: observable
            });
        }

        pythonPath: string = "";
        pythonPathError: boolean = false;

        render() {
            return (
                <tr>
                    <td>Python</td>
                    <td>
                        <PropertyList>
                            <StaticProperty
                                name="Default path"
                                value={
                                    this.pythonPathError
                                        ? "Python not found"
                                        : this.pythonPath
                                }
                                className="StaticPropertyValueWrap"
                            />
                            <BooleanProperty
                                name={`Set custom path`}
                                value={settingsController.pythonUseCustomPath}
                                onChange={action(
                                    value =>
                                        (settingsController.pythonUseCustomPath =
                                            value)
                                )}
                                checkboxStyleSwitch={true}
                            />
                            {settingsController.pythonUseCustomPath && (
                                <AbsoluteFileInputProperty
                                    name="Custom Python path"
                                    value={settingsController.pythonCustomPath}
                                    onChange={action(value => {
                                        settingsController.pythonCustomPath =
                                            value;
                                    })}
                                />
                            )}
                        </PropertyList>
                    </td>
                </tr>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

class AbsoluteDirectoryInputProperty extends React.Component<
    {
        name?: string;
        value: string;
        onChange: (value: string) => void;
    },
    {}
> {
    onSelect = async () => {
        const result = await dialog.showOpenDialog(getCurrentWindow(), {
            properties: ["openDirectory"]
        });

        if (result.filePaths && result.filePaths[0]) {
            this.props.onChange(result.filePaths[0]);
        }
    };

    render() {
        return (
            <InputProperty
                name={this.props.name}
                value={this.props.value}
                onChange={this.props.onChange}
                type="text"
                inputGroupButton={
                    <button
                        className="btn btn-secondary"
                        type="button"
                        onClick={this.onSelect}
                    >
                        &hellip;
                    </button>
                }
            />
        );
    }
}

// the grid dots and the axis lines of the canvas of the page and action
// editors
const EditorCanvasSettings = observer(
    class EditorCanvasSettings extends React.Component {
        render() {
            return (
                <tr>
                    <td>Editor canvas</td>
                    <td>
                        <PropertyList>
                            <BooleanProperty
                                name="Show grid dots"
                                value={settingsController.showGridDots}
                                onChange={settingsController.setShowGridDots}
                                checkboxStyleSwitch={true}
                            />
                            <BooleanProperty
                                name="Show axis lines"
                                value={settingsController.showAxisLines}
                                onChange={settingsController.setShowAxisLines}
                                checkboxStyleSwitch={true}
                            />
                        </PropertyList>
                    </td>
                </tr>
            );
        }
    }
);

const EEZ_PROJECT_TEMPLATES_REPO_URL =
    "https://github.com/eez-open/eez-project-templates";

const TemplateSettings = observer(
    class TemplateSettings extends React.Component {
        render() {
            return (
                <tr>
                    <td>Project Templates</td>
                    <td>
                        <PropertyList>
                            <BooleanProperty
                                name={`Use local templates folder`}
                                value={settingsController.useLocalTemplates}
                                onChange={action(
                                    value =>
                                        (settingsController.useLocalTemplates =
                                            value)
                                )}
                                checkboxStyleSwitch={true}
                            />
                            {settingsController.useLocalTemplates && (
                                <>
                                    <AbsoluteDirectoryInputProperty
                                        name="Local templates path"
                                        value={
                                            settingsController.localTemplatesPath
                                        }
                                        onChange={action(value => {
                                            settingsController.localTemplatesPath =
                                                value;
                                        })}
                                    />
                                    <tr>
                                        <td>Repository</td>
                                        <td>
                                            <a
                                                href="#"
                                                onClick={e => {
                                                    e.preventDefault();
                                                    shell.openExternal(
                                                        EEZ_PROJECT_TEMPLATES_REPO_URL
                                                    );
                                                }}
                                            >
                                                {EEZ_PROJECT_TEMPLATES_REPO_URL}
                                            </a>
                                        </td>
                                    </tr>
                                </>
                            )}
                        </PropertyList>
                    </td>
                </tr>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const SettingsSection = ({
    title,
    children,
    asCard = true
}: {
    title: string;
    children: React.ReactNode;
    asCard?: boolean;
}) => (
    <section
        className={classNames("EezStudio_SettingsSection", {
            EezStudio_SettingsSection_Card: asCard
        })}
    >
        <h5>{title}</h5>
        {children}
    </section>
);

////////////////////////////////////////////////////////////////////////////////

export const Settings = observer(
    class Settings extends React.Component {
        render() {
            return (
                // the settings scroll, the bar with the Restart button stays
                // under them
                <div className="EezStudio_HomeSettings">
                    <div className="EezStudio_HomeSettingsBody">
                        <div className="EezStudio_HomeSettingsSections">
                            <SettingsSection title="Appearance">
                                <PropertyList>
                                    <BooleanProperty
                                        name={`Dark theme`}
                                        value={settingsController.isDarkTheme}
                                        onChange={settingsController.switchTheme}
                                        checkboxStyleSwitch={true}
                                    />
                                </PropertyList>
                            </SettingsSection>

                            <SettingsSection title="Localization">
                                <PropertyList>
                                    <SelectProperty
                                        name="Locale"
                                        value={settingsController.locale}
                                        onChange={settingsController.onLocaleChange}
                                    >
                                        {Object.keys(LOCALES)
                                            .slice()
                                            .sort((a, b) =>
                                                stringCompare(
                                                    (LOCALES as any)[a],
                                                    (LOCALES as any)[b]
                                                )
                                            )
                                            .map(locale => (
                                                <option key={locale} value={locale}>
                                                    {(LOCALES as any)[locale]}
                                                </option>
                                            ))}
                                    </SelectProperty>
                                    <SelectProperty
                                        name="Date format"
                                        value={settingsController.dateFormat}
                                        onChange={settingsController.onDateFormatChanged}
                                    >
                                        {DATE_FORMATS.map(dateFormat => (
                                            <option
                                                key={dateFormat.format}
                                                value={dateFormat.format}
                                            >
                                                {formatDateWithLocaleAndFormat(new Date(), settingsController.locale, dateFormat.format)}
                                            </option>
                                        ))}
                                    </SelectProperty>
                                    <SelectProperty
                                        name="Time format"
                                        value={settingsController.timeFormat}
                                        onChange={settingsController.onTimeFormatChanged}
                                    >
                                        {TIME_FORMATS.map(timeFormat => (
                                            <option
                                                key={timeFormat.format}
                                                value={timeFormat.format}
                                            >
                                                {formatDateWithLocaleAndFormat(new Date(), settingsController.locale, timeFormat.format)}
                                            </option>
                                        ))}
                                    </SelectProperty>
                                </PropertyList>
                            </SettingsSection>

                            <SettingsSection title="Project Editor">
                                <PropertyList>
                                    <SelectProperty
                                        name="Project editor layout"
                                        value={settingsController.projectEditorLayout}
                                        onChange={settingsController.setProjectEditorLayout}
                                    >
                                        <option value="classic">Classic</option>
                                        <option value="project-explorer">
                                            Project Explorer
                                        </option>
                                    </SelectProperty>
                                    <SelectProperty
                                        name="Properties editor"
                                        value={settingsController.propertiesEditor}
                                        onChange={settingsController.setPropertiesEditor}
                                    >
                                        <option value="panel">
                                            Docked
                                        </option>
                                        <option value="dialog">Floating</option>
                                    </SelectProperty>
                                    <EditorCanvasSettings />
                                    <TemplateSettings />
                                </PropertyList>
                            </SettingsSection>

                            <SettingsSection title="Databases" asCard={false}>
                                <Databases />
                            </SettingsSection>

                            <SettingsSection title="External Tools">
                                <PropertyList>
                                    <PythonSettings />
                                </PropertyList>
                            </SettingsSection>
                        </div>
                    </div>
                    {settingsController.restartRequired && (
                        <Header className="EezStudio_HomeSettingsBar EezStudio_PanelHeader">
                            <div className="btn-group me-2">
                                <button
                                    className="btn btn-primary EezStudio_PulseTransition"
                                    onClick={settingsController.restart}
                                >
                                    Restart
                                </button>
                            </div>
                        </Header>
                    )}
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////
