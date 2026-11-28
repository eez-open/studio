import path from "path";

import React from "react";
import {
    observable,
    computed,
    values,
    action,
    runInAction,
    toJS,
    makeObservable
} from "mobx";
import { observer } from "mobx-react";

import { capitalize, stringCompare } from "eez-studio-shared/string";
import { validators } from "eez-studio-shared/validation";
import { readTextFile } from "eez-studio-shared/util-electron";

import { Splitter } from "eez-studio-ui/splitter";
import { CodeEditor } from "eez-studio-ui/code-editor";
import { showGenericDialog } from "eez-studio-ui/generic-dialog";
import { confirm } from "eez-studio-ui/dialog-electron";
import * as notification from "eez-studio-ui/notification";
import classNames from "classnames";

import { DEFAULT_TOOLBAR_BUTTON_COLOR } from "shortcuts/toolbar-button-colors";
import { showShortcutDialog } from "shortcuts/shortcut-dialog";

import type { InstrumentAppStore } from "instrument/window/app-store";
import {
    executeShortcut,
    isShorcutRunning
} from "instrument/window/script";
import type { IModel } from "instrument/window/undo";

import { Terminal } from "instrument/window/terminal/terminal";
import { Button, IconButton, Kbd } from "instrument/window/terminal/ui";
import {
    EmptyState,
    getScriptTypeTag,
    ListSearch,
    Page,
    TypeTag
} from "instrument/window/terminal/panels";

export class ScriptsModel implements IModel {
    constructor(private appStore: InstrumentAppStore) {
        makeObservable(this, {
            _newActionCode: observable,
            errorMessage: observable,
            errorLineNumber: observable,
            errorColumnNumber: observable,
            terminalVisible: observable,
            selectedScript: computed,
            modified: computed,
            commit: action.bound,
            rollback: action.bound,
            dismissError: action.bound,
            toggleTerminal: action.bound,
            canUpload: computed
        });
    }

    _newActionCode: string | undefined;

    get newActionCode() {
        return this._newActionCode;
    }

    set newActionCode(value: string | undefined) {
        runInAction(() => {
            this._newActionCode = value;
        });
        if (this.modified) {
            this.appStore.undoManager.model = this;
        } else {
            this.appStore.undoManager.model = undefined;
        }
    }

    errorMessage: string | undefined;
    errorLineNumber: number | undefined;
    errorColumnNumber: number | undefined;
    terminalVisible: boolean;

    get selectedScript() {
        return values(this.appStore.shortcutsStore.shortcuts).find(
            script =>
                script.id === this.appStore.navigationStore.selectedScriptId
        );
    }

    get modified() {
        return !!(
            this.selectedScript &&
            this.newActionCode &&
            this.selectedScript.action.data !== this.newActionCode
        );
    }

    commit() {
        if (this.selectedScript) {
            this.appStore.shortcutsStore.updateShortcut({
                id: this.selectedScript.id,
                action: Object.assign({}, toJS(this.selectedScript.action), {
                    data: this.newActionCode
                })
            });
        }
        this.newActionCode = undefined;
    }

    rollback() {
        if (this.selectedScript) {
            this._newActionCode = undefined;
        }
    }

    dismissError() {
        this.errorMessage = undefined;
    }

    toggleTerminal() {
        this.terminalVisible = !this.terminalVisible;
    }

    get codeEditor() {
        return this.appStore.scriptView && this.appStore.scriptView.codeEditor;
    }

    get canUndo() {
        return this.codeEditor ? this.codeEditor.canUndo : false;
    }

    undo() {
        if (this.codeEditor) {
            this.codeEditor.undo();
        }
    }

    get canRedo() {
        return this.codeEditor ? this.codeEditor.canRedo : false;
    }

    redo() {
        if (this.codeEditor) {
            this.codeEditor.redo();
        }
    }

    addScript = () => {
        showGenericDialog({
            dialogDefinition: {
                fields: [
                    {
                        name: "name",
                        type: "string",
                        validators: [
                            validators.required,
                            validators.unique(
                                {},
                                values(this.appStore.shortcutsStore.shortcuts)
                            )
                        ]
                    },
                    {
                        name: "type",
                        type: "enum",
                        enumItems:
                            this.appStore.instrument.commandsProtocol == "SCPI"
                                ? [
                                      {
                                          id: "scpi-commands",
                                          label: "SCPI"
                                      },
                                      {
                                          id: "javascript",
                                          label: "JavaScript"
                                      },
                                      {
                                          id: "micropython",
                                          label: "MicroPython"
                                      }
                                  ]
                                : [
                                      {
                                          id: "commands",
                                          label: "Commands"
                                      },
                                      {
                                          id: "javascript",
                                          label: "JavaScript"
                                      }
                                  ],
                        validators: [validators.required]
                    }
                ]
            },

            values: {
                name: "",
                type:
                    this.appStore.instrument.commandsProtocol == "SCPI"
                        ? "scpi-commands"
                        : "commands"
            }
        })
            .then(result => {
                const scriptId = this.appStore.shortcutsStore.addShortcut({
                    name: result.values.name,
                    action: {
                        type: result.values.type,
                        data: ""
                    },
                    keybinding: "",
                    groupName: "",
                    showInToolbar: false,
                    toolbarButtonPosition: 0,
                    toolbarButtonColor: DEFAULT_TOOLBAR_BUTTON_COLOR,
                    requiresConfirmation: false,
                    selected: false
                });
                if (scriptId) {
                    this.appStore.navigationStore.changeSelectedScriptId(
                        scriptId
                    );
                }
            })
            .catch(() => {});
    };

    deleteScript = () => {
        const selectedScript = this.selectedScript;
        if (selectedScript) {
            confirm("Are you sure?", undefined, () => {
                this.appStore.shortcutsStore.deleteShortcut(selectedScript);
            });
        }
    };

    run = () => {
        if (this.selectedScript) {
            executeShortcut(this.appStore, this.selectedScript);
        }
    };

    get canUpload() {
        const instrument = this.appStore.instrument;
        const connection = instrument.connection;
        return (
            this.selectedScript &&
            this.selectedScript.action.type === "micropython" &&
            connection.isConnected &&
            instrument.getFileDownloadProperty()
        );
    }

    upload = () => {
        if (this.canUpload) {
            const instrument = this.appStore.instrument;
            const connection = instrument.connection;

            connection.doUpload(
                Object.assign({}, instrument.defaultFileUploadInstructions, {
                    sourceData:
                        this.newActionCode || this.selectedScript!.action.data,
                    sourceFileType: "text/x-python",
                    destinationFileName: this.selectedScript!.name + ".py",
                    destinationFolderPath: "/Scripts"
                }),
                () => notification.success(`Script uploaded.`),
                err =>
                    notification.error(
                        `Failed to upload script: ${err.toString()}`
                    )
            );
        }
    };
}

export class ScriptViewComponent extends React.Component<
    { appStore: InstrumentAppStore },
    {}
> {
    codeEditor: CodeEditor | null;

    componentDidMount() {
        this.props.appStore.scriptView = this;
    }

    componentWillUnmount() {
        this.props.appStore.scriptView = null;
    }

    render() {
        const scriptsModel = this.props.appStore.scriptsModel;

        if (!scriptsModel.selectedScript) {
            return null;
        }

        return (
            <div className="EezStudio_BB3_ScriptsContainer">
                <CodeEditor
                    ref={ref => (this.codeEditor = ref)}
                    value={scriptsModel.selectedScript.action.data}
                    onChange={(value: string) => {
                        scriptsModel.newActionCode = value;
                    }}
                    mode={
                        scriptsModel.selectedScript.action.type ===
                            "scpi-commands" ||
                        scriptsModel.selectedScript.action.type === "commands"
                            ? "scpi"
                            : scriptsModel.selectedScript.action.type ===
                                "javascript"
                              ? "javascript"
                              : "python"
                    }
                    lineNumber={scriptsModel.errorLineNumber}
                    columnNumber={scriptsModel.errorColumnNumber}
                />
            </div>
        );
    }
}
export const ScriptView = observer(ScriptViewComponent);

// the scripts of the instrument, sorted by name, with a search field
const ScriptsList = observer(
    class ScriptsList extends React.Component<{
        appStore: InstrumentAppStore;
    }> {
        filter = "";

        constructor(props: { appStore: InstrumentAppStore }) {
            super(props);

            makeObservable(this, {
                filter: observable,
                scripts: computed
            });
        }

        get scripts() {
            return Array.from(
                this.props.appStore.shortcutsStore.shortcuts.values()
            ).sort((a, b) => stringCompare(a.name, b.name));
        }

        render() {
            const appStore = this.props.appStore;
            const scriptsModel = appStore.scriptsModel;
            const filter = this.filter.trim().toLowerCase();
            const scripts = this.scripts.filter(
                script =>
                    !filter || script.name.toLowerCase().indexOf(filter) != -1
            );

            return (
                <section
                    className="EezStudio_Term_Panel EezStudio_Term_ListPanel"
                    aria-label="Scripts"
                >
                    <div className="EezStudio_Term_PanelHeader">
                        <span className="EezStudio_Term_ToolbarTitle">
                            Scripts
                            <span className="EezStudio_Term_Badge">
                                {this.scripts.length}
                            </span>
                        </span>
                        <Button
                            primary
                            compact
                            icon="plus"
                            className="EezStudio_Term_PushRight"
                            title="Add a script"
                            onClick={scriptsModel.addScript}
                        >
                            New
                        </Button>
                    </div>
                    <div className="EezStudio_Term_PanelSearch">
                        <ListSearch
                            value={this.filter}
                            onChange={action(value => (this.filter = value))}
                            placeholder="Find script"
                        />
                    </div>
                    <div
                        className="EezStudio_Term_ItemList"
                        role="listbox"
                        aria-label="Scripts"
                    >
                        {scripts.map(script => {
                            const tag = getScriptTypeTag(script.action.type);
                            const selected =
                                scriptsModel.selectedScript === script;
                            return (
                                <button
                                    key={script.id}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    className={classNames(
                                        "EezStudio_Term_ItemRow",
                                        { selected }
                                    )}
                                    title={script.name}
                                    onClick={() =>
                                        appStore.navigationStore.changeSelectedScriptId(
                                            script.id
                                        )
                                    }
                                >
                                    <TypeTag {...tag} />
                                    <span className="EezStudio_Term_ItemName">
                                        {script.name}
                                    </span>
                                    {script.keybinding && (
                                        <Kbd>
                                            {script.keybinding
                                                .split("+")
                                                .map(capitalize)
                                                .join("+")}
                                        </Kbd>
                                    )}
                                </button>
                            );
                        })}
                        {scripts.length == 0 && (
                            <div className="EezStudio_Term_Empty">
                                {this.scripts.length == 0
                                    ? "No scripts yet"
                                    : "No script found"}
                            </div>
                        )}
                    </div>
                </section>
            );
        }
    }
);

// the selected script: its toolbar and the code editor
const ScriptDetails = observer(
    class ScriptDetails extends React.Component<{
        appStore: InstrumentAppStore;
    }> {
        editShortcut = () => {
            const selectedScript =
                this.props.appStore.scriptsModel.selectedScript;
            if (!selectedScript) {
                return;
            }

            showShortcutDialog(
                this.props.appStore.shortcutsStore,
                this.props.appStore.groupsStore,
                selectedScript,
                shortcut => {
                    this.props.appStore.shortcutsStore.updateShortcut!(
                        shortcut
                    );
                },
                undefined,
                undefined,
                undefined,
                true
            );
        };

        searchAndReplace = action(() => {
            if (this.props.appStore.scriptsModel.codeEditor) {
                this.props.appStore.scriptsModel.codeEditor.openSearchbox();
            }
        });

        render() {
            const appStore = this.props.appStore;
            const scriptsModel = appStore.scriptsModel;
            const script = scriptsModel.selectedScript;

            const terminalToggle = (
                <IconButton
                    icon="terminal"
                    label={
                        scriptsModel.terminalVisible
                            ? "Hide terminal"
                            : "Show terminal"
                    }
                    pressed={scriptsModel.terminalVisible}
                    onClick={scriptsModel.toggleTerminal}
                />
            );

            if (!script) {
                return (
                    <section
                        className="EezStudio_Term_Panel EezStudio_Term_DetailPanel"
                        aria-label="Script"
                    >
                        <div className="EezStudio_Term_PanelHeader">
                            <span className="EezStudio_Term_ToolbarTitle">
                                Script
                            </span>
                            <span className="EezStudio_Term_PushRight" />
                            {terminalToggle}
                        </div>
                        <EmptyState title="Select a script or add a new one">
                            <Button
                                primary
                                icon="plus"
                                onClick={scriptsModel.addScript}
                            >
                                New script
                            </Button>
                        </EmptyState>
                    </section>
                );
            }

            const tag = getScriptTypeTag(script.action.type);
            const runnable =
                script.action.type === "scpi-commands" ||
                script.action.type === "commands" ||
                script.action.type === "javascript";
            const connected = appStore.instrument.connection.isConnected;
            const running = isShorcutRunning();

            return (
                <section
                    className="EezStudio_Term_Panel EezStudio_Term_DetailPanel"
                    aria-label={"Script " + script.name}
                >
                    <div className="EezStudio_Term_PanelHeader">
                        <span
                            className="EezStudio_Term_ToolbarTitle EezStudio_Term_Ellipsis"
                            title={script.name}
                        >
                            {script.name}
                        </span>
                        <TypeTag {...tag} />
                        {scriptsModel.modified && (
                            <span className="EezStudio_Term_Badge warn">
                                Not saved
                            </span>
                        )}
                        <span className="EezStudio_Term_PushRight" />
                        {runnable && (
                            <Button
                                primary
                                icon="play"
                                disabled={!connected || running}
                                title={
                                    !connected
                                        ? "Connect to run the script"
                                        : running
                                          ? "A script is running"
                                          : "Run the script"
                                }
                                onClick={scriptsModel.run}
                            >
                                Run
                            </Button>
                        )}
                        {scriptsModel.modified && (
                            <Button
                                icon="save"
                                title="Save the changes"
                                onClick={scriptsModel.commit}
                            >
                                Save
                            </Button>
                        )}
                        {scriptsModel.canUpload && (
                            <Button
                                icon="upload"
                                title="Upload the script to the instrument"
                                onClick={scriptsModel.upload}
                            >
                                Upload
                            </Button>
                        )}
                        <Button
                            icon="keyboard"
                            title="Name, keybinding and the button in the shortcut bar"
                            onClick={this.editShortcut}
                        >
                            Shortcut…
                        </Button>
                        <IconButton
                            icon="search"
                            label="Search and replace"
                            onClick={this.searchAndReplace}
                        />
                        <IconButton
                            icon="trash"
                            tone="danger"
                            label="Delete script"
                            onClick={scriptsModel.deleteScript}
                        />
                        {terminalToggle}
                    </div>
                    {scriptsModel.errorMessage && (
                        <div className="EezStudio_Term_ErrorStrip" role="alert">
                            <pre>{scriptsModel.errorMessage}</pre>
                            <IconButton
                                icon="close"
                                compact
                                label="Dismiss"
                                onClick={scriptsModel.dismissError}
                            />
                        </div>
                    )}
                    <div className="EezStudio_Term_PanelBody">
                        <ScriptView appStore={appStore} />
                    </div>
                </section>
            );
        }
    }
);

export const ScriptsEditor = observer(
    class ScriptsEditor extends React.Component<{
        appStore: InstrumentAppStore;
    }> {
        render() {
            const appStore = this.props.appStore;
            const scriptsModel = this.props.appStore.scriptsModel;

            const editor = (
                <Page>
                    <div className="EezStudio_Term_MasterDetail">
                        <ScriptsList appStore={appStore} />
                        <ScriptDetails appStore={appStore} />
                    </div>
                </Page>
            );

            if (!scriptsModel.terminalVisible || !appStore.instrument) {
                return editor;
            }

            return (
                <Splitter
                    type="horizontal"
                    sizes="50%|50%"
                    persistId="instrument/window/scripts/splitter"
                >
                    {editor}
                    <Terminal
                        appStore={appStore}
                        showConnectionStatusBar={false}
                        showShortcuts={true}
                        showHelp={true}
                        showSideBar={true}
                        sidePanel={false}
                    />
                </Splitter>
            );
        }
    }
);

export function render(appStore: InstrumentAppStore) {
    return <ScriptsEditor appStore={appStore} />;
}

// the actions are in the toolbar of the script
export function toolbarButtonsRender(appStore: InstrumentAppStore) {
    return <div />;
}

export async function importScript(
    appStore: InstrumentAppStore,
    filePath: string
) {
    const isMicroPython = filePath.toLowerCase().endsWith(".py");
    const isJavaScript = filePath.toLowerCase().endsWith(".js");
    if (!isMicroPython && !isJavaScript) {
        return false;
    }

    const scriptSourceText = await readTextFile(filePath);

    const name = path.basename(filePath, filePath.slice(-3));

    const script = values(appStore.shortcutsStore.shortcuts).find(
        script => script.name === name
    );

    let scriptId: string | undefined;
    if (script) {
        scriptId = script.id;

        if (scriptId == appStore.navigationStore.selectedScriptId) {
            appStore.scriptsModel.newActionCode = scriptSourceText;
            return;
        }

        appStore.shortcutsStore.updateShortcut({
            id: scriptId,
            action: Object.assign({}, toJS(script.action), {
                data: scriptSourceText
            })
        });
    } else {
        scriptId = appStore.shortcutsStore.addShortcut({
            name,
            action: {
                type: isMicroPython ? "micropython" : "javascript",
                data: scriptSourceText
            },
            keybinding: "",
            groupName: "",
            showInToolbar: false,
            toolbarButtonPosition: 0,
            toolbarButtonColor: DEFAULT_TOOLBAR_BUTTON_COLOR,
            requiresConfirmation: false,
            selected: false
        });
    }

    if (scriptId) {
        appStore.navigationStore.navigateToScripts();
        appStore.navigationStore.changeSelectedScriptId(scriptId);
    }

    return true;
}
