// The script of a BB3+ Script project (ProjectType.BB3_SCRIPT): a file next to
// the project, in a language of a BB3+ script plugin (Python: .py). The script
// serves the native variables and the native actions of the project's GUI.
//
// - The editor of the feature edits the file. The changes are written to it
//   after a short pause, before Run and when the editor closes; a change of
//   the file by another program is read again while the editor has no
//   unwritten changes.
// - Run builds the project, uploads <project>.res and the script to /Scripts
//   of a BB3+ and starts the script (SCRipt:RUN).
// - The build writes the description of the variables into the metadata of
//   the .res (writeBB3ScriptMetadata), BB3+ checks its version for equality.

import fs from "fs";
import path from "path";
import React from "react";
import { observable, makeObservable, runInAction } from "mobx";
import { observer } from "mobx-react";

import {
    registerClass,
    PropertyType,
    EezObject,
    ClassInfo,
    MessageType
} from "project-editor/core/object";
import { Message, propertyNotSetMessage } from "project-editor/store";
import type { ProjectStore } from "project-editor/store";
import { ProjectContext } from "project-editor/project/context";
import { CodeEditor, type CodeEditorMode } from "eez-studio-ui/code-editor";
import * as notification from "eez-studio-ui/notification";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { showSelectInstrumentDialog } from "project-editor/flow/components/actions/instrument";
import { EditorComponent } from "project-editor/project/ui/EditorComponent";
import type { ProjectEditorFeature } from "project-editor/store/features";
import { BB3_SCRIPT_ICON } from "project-editor/ui-components/icons";
import type { DataBuffer } from "project-editor/build/data-buffer";
import type { Assets } from "project-editor/build/assets";
import type { Variable } from "project-editor/features/variable/variable";
import {
    isBB3ScriptVariableFloat,
    isBB3ScriptVariableNumber
} from "project-editor/features/variable/variable";
import { getValueType } from "project-editor/build/values";
import {
    getEnumFromType,
    isEnumType
} from "project-editor/features/variable/value-type";
import { getBB3ModuleFieldUnitValue } from "project-editor/features/variable/bb3-module-field-unit";

////////////////////////////////////////////////////////////////////////////////

// BB3_SCRIPT_METADATA_VERSION in BB3+, checked for equality
export const BB3_SCRIPT_METADATA_VERSION = 1;

// ScriptVariableMetadata.flags
const BB3_SCRIPT_VARIABLE_FLAG_NATIVE = 1;
const BB3_SCRIPT_VARIABLE_FLAG_HAS_MIN = 2;
const BB3_SCRIPT_VARIABLE_FLAG_HAS_MAX = 4;
const BB3_SCRIPT_VARIABLE_FLAG_ENUM = 8;

// how long the editor waits after a change before it writes the file
const WRITE_DELAY_MS = 500;

// the editor mode of a script file extension
function getCodeEditorMode(filePath: string): CodeEditorMode {
    const extension = path.extname(filePath).toLowerCase();
    if (extension == ".py") {
        return "python";
    }
    if (extension == ".js" || extension == ".mjs") {
        return "javascript";
    }
    return "text";
}

// the first text of a new script file
function getNewScriptText(projectStore: ProjectStore, filePath: string) {
    if (path.extname(filePath).toLowerCase() != ".py") {
        return "";
    }
    const resName = path.basename(projectStore.filePath || "", ".eez-project") + ".res";
    return `# The script of ${resName} for the EEZ BB3+.
import bb3

print(bb3.scpi("*IDN?"))

# runs until the script is stopped
bb3.run()
`;
}

////////////////////////////////////////////////////////////////////////////////
// The text of a script file in the editor

class ScriptFile {
    // undefined: not read (yet), see error
    text: string | undefined = undefined;
    error: string | undefined = undefined;

    // changes not written to the file yet
    private unwritten = false;
    private writeTimeout: any;
    private watcher: fs.FSWatcher | undefined;

    constructor(public filePath: string) {
        makeObservable(this, {
            text: observable,
            error: observable
        });
        this.read();
        try {
            this.watcher = fs.watch(this.filePath, () => {
                if (!this.unwritten) {
                    this.read();
                }
            });
        } catch {
            // the file doesn't exist (yet)
        }
    }

    read() {
        let text: string | undefined;
        let error: string | undefined;
        try {
            text = fs.readFileSync(this.filePath, "utf8");
        } catch (err: any) {
            error =
                err.code == "ENOENT"
                    ? `The file ${this.filePath} doesn't exist`
                    : err.toString();
        }
        runInAction(() => {
            if (text !== this.text) {
                this.text = text;
            }
            this.error = error;
        });
    }

    change(text: string) {
        runInAction(() => (this.text = text));
        this.unwritten = true;
        clearTimeout(this.writeTimeout);
        this.writeTimeout = setTimeout(() => this.write(), WRITE_DELAY_MS);
    }

    create(text: string) {
        runInAction(() => {
            this.text = text;
            this.error = undefined;
        });
        this.unwritten = true;
        this.write();
        this.dispose();
    }

    write() {
        clearTimeout(this.writeTimeout);
        if (!this.unwritten || this.text == undefined) {
            return;
        }
        try {
            fs.writeFileSync(this.filePath, this.text, "utf8");
            this.unwritten = false;
        } catch (err: any) {
            notification.error(`${this.filePath}: ${err.toString()}`);
        }
    }

    dispose() {
        this.write();
        if (this.watcher) {
            this.watcher.close();
            this.watcher = undefined;
        }
    }
}

// the open script files, by the absolute path
const scriptFiles = new Map<string, ScriptFile>();

function getScriptFile(filePath: string) {
    let scriptFile = scriptFiles.get(filePath);
    if (!scriptFile) {
        scriptFile = new ScriptFile(filePath);
        scriptFiles.set(filePath, scriptFile);
    }
    return scriptFile;
}

// writes the unwritten changes of the script file of the project
function writeScriptFile(projectStore: ProjectStore) {
    const filePath = getScriptFilePath(projectStore);
    if (filePath) {
        scriptFiles.get(filePath)?.write();
    }
}

function getScriptFilePath(projectStore: ProjectStore) {
    const bb3Script = projectStore.project.bb3Script;
    if (!bb3Script || !bb3Script.scriptFile) {
        return undefined;
    }
    return projectStore.getAbsoluteFilePath(bb3Script.scriptFile);
}

////////////////////////////////////////////////////////////////////////////////

export const BB3ScriptEditor = observer(
    class BB3ScriptEditor extends EditorComponent {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        scriptFile: ScriptFile | undefined;

        componentWillUnmount() {
            this.closeScriptFile();
        }

        closeScriptFile() {
            if (this.scriptFile) {
                scriptFiles.delete(this.scriptFile.filePath);
                this.scriptFile.dispose();
                this.scriptFile = undefined;
            }
        }

        render() {
            const filePath = getScriptFilePath(this.context);
            if (!filePath) {
                this.closeScriptFile();
                return (
                    <div className="EezStudio_BB3ScriptEditor_Message">
                        Set the script file in the settings of the project
                        (Settings, Script).
                    </div>
                );
            }

            if (!this.scriptFile || this.scriptFile.filePath != filePath) {
                this.closeScriptFile();
                this.scriptFile = getScriptFile(filePath);
            }
            const scriptFile = this.scriptFile;

            if (scriptFile.text == undefined) {
                return (
                    <div className="EezStudio_BB3ScriptEditor_Message">
                        <p>{scriptFile.error}</p>
                        {scriptFile.error?.endsWith("doesn't exist") && (
                            <button
                                className="btn btn-primary"
                                onClick={() => {
                                    scriptFile.create(
                                        getNewScriptText(this.context, filePath)
                                    );
                                    // watch the new file
                                    this.closeScriptFile();
                                    this.forceUpdate();
                                }}
                            >
                                Create the file
                            </button>
                        )}
                    </div>
                );
            }

            return (
                <CodeEditor
                    value={scriptFile.text}
                    onChange={(value: string) => scriptFile.change(value)}
                    mode={getCodeEditorMode(filePath)}
                    style={{ height: "100%" }}
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export class BB3Script extends EezObject {
    // the path of the script file, relative to the project
    scriptFile: string;

    static classInfo: ClassInfo = {
        label: () => "Script",
        properties: [
            {
                name: "scriptFile",
                displayName: "Script file",
                type: PropertyType.RelativeFile,
                fileFilters: [
                    { name: "Python", extensions: ["py"] },
                    { name: "All Files", extensions: ["*"] }
                ]
            }
        ],
        icon: BB3_SCRIPT_ICON(24),
        check: (bb3Script: BB3Script, messages) => {
            if (!bb3Script.scriptFile) {
                messages.push(propertyNotSetMessage(bb3Script, "scriptFile"));
                return;
            }
            const projectStore = ProjectEditor.getProjectStore(bb3Script);
            const filePath = projectStore.getAbsoluteFilePath(
                bb3Script.scriptFile
            );
            if (!fs.existsSync(filePath)) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `The script file doesn't exist: ${filePath}`,
                        bb3Script
                    )
                );
            }
        }
    };

    override makeEditable() {
        super.makeEditable();
        makeObservable(this, {
            scriptFile: observable
        });
    }

    async runScript() {
        const projectStore = ProjectEditor.getProjectStore(this);

        const scriptFilePath = getScriptFilePath(projectStore);
        if (!scriptFilePath) {
            notification.error("The script file is not set");
            return;
        }
        writeScriptFile(projectStore);

        const partsPromise = projectStore.build();

        const instrument = await showSelectInstrumentDialog(undefined);
        if (!instrument) {
            return;
        }

        const parts = await partsPromise;
        if (!parts) {
            notification.error("Build error...", {
                autoClose: false
            });
            return;
        }

        const toastId = notification.info("Uploading ...", {
            autoClose: false
        });

        const connection = instrument.connection;
        connection.connect();

        for (let i = 0; i < 10; i++) {
            if (instrument.isConnected) {
                break;
            }
            await new Promise<void>(resolve => setTimeout(resolve, 100));
        }

        if (!instrument.isConnected) {
            notification.update(toastId, {
                type: notification.ERROR,
                render: `Instrument not connected`,
                autoClose: 1000
            });
            return;
        }

        let acquired = false;
        let acquireError;
        for (let i = 0; i < 10; i++) {
            try {
                await connection.acquire(false);
                acquired = true;
                break;
            } catch (err: any) {
                acquireError = err;
                await new Promise<void>(resolve => setTimeout(resolve, 100));
            }
        }

        if (!acquired) {
            notification.update(toastId, {
                type: notification.ERROR,
                render: `Error: ${acquireError.toString()}`,
                autoClose: 1000
            });
            return;
        }

        try {
            const destinationFolderPath = projectStore.getAbsoluteFilePath(
                projectStore.project.settings.build.destinationFolder || "."
            );

            const resFileName = `${path.basename(
                projectStore.filePath || "",
                ".eez-project"
            )}.res`;
            const scriptFileName = path.basename(scriptFilePath);

            const upload = (sourceFilePath: string, destinationFileName: string) =>
                new Promise<void>((resolve, reject) => {
                    const uploadInstructions = Object.assign(
                        {},
                        instrument.defaultFileUploadInstructions,
                        {
                            sourceFilePath,
                            destinationFileName,
                            destinationFolderPath: "/Scripts"
                        }
                    );
                    connection.upload(uploadInstructions, resolve, reject);
                });

            await upload(`${destinationFolderPath}/${resFileName}`, resFileName);
            await upload(scriptFilePath, scriptFileName);

            const runningScript = await connection.query(`SCR:RUN?`);
            if (runningScript != "" && runningScript != `""`) {
                connection.command(`SCR:STOP`);
                // until the script has ended
                for (let i = 0; i < 50; i++) {
                    const running = await connection.query(`SCR:RUN?`);
                    if (running == "" || running == `""`) {
                        break;
                    }
                    await new Promise<void>(resolve => setTimeout(resolve, 100));
                }
            }

            connection.command(`SCR:RUN "/Scripts/${scriptFileName}"`);

            notification.update(toastId, {
                type: notification.SUCCESS,
                render: `Script started`,
                autoClose: 1000
            });
        } catch (err: any) {
            notification.update(toastId, {
                type: notification.ERROR,
                render: `Error: ${err.toString()}`,
                autoClose: 1000
            });
        } finally {
            connection.release();
        }
    }
}

registerClass("BB3Script", BB3Script);

////////////////////////////////////////////////////////////////////////////////
// The script variables: the native variables of a BB3+ Script project

// Writes the metadata of a BB3+ Script project (Assets::metadata): the
// description of each variable of variableNames, in the same order, and the
// names of the pages (page id = index + 1):
//
//   struct ScriptMetadata {
//       uint16_t version;                // BB3_SCRIPT_METADATA_VERSION
//       uint16_t numNativeActions;       // the last ones of actionNames
//       ListOfAssetsPtr<ScriptVariableMetadata> variables;
//       ListOfAssetsPtr<const char> pageNames;
//   };
//
//   struct ScriptVariableMetadata {
//       uint16_t valueType;              // the eez-framework value type
//       uint8_t flags;                   // BB3_SCRIPT_VARIABLE_FLAG_...
//       uint8_t unit;                    // the eez-framework Unit, 255: none
//       float resolution;                // 0: not set
//       float min;                       // if FLAG_HAS_MIN
//       float max;                       // if FLAG_HAS_MAX
//       AssetsPtr<const char> label;     // "" if not set
//       ListOfAssetsPtr<ScriptEnumMember> enumMembers;   // FLAG_ENUM
//   };
//
//   struct ScriptEnumMember {
//       int32_t value;
//       AssetsPtr<const char> name;
//   };
export function writeBB3ScriptMetadata(assets: Assets, dataBuffer: DataBuffer) {
    const project = assets.projectStore.project;
    const nativeVariables = new Set(assets.nativeGlobalVariables);

    dataBuffer.writeObjectOffset(() => {
        // version
        dataBuffer.writeUint16(BB3_SCRIPT_METADATA_VERSION);
        // numNativeActions: with flow, the native actions are after the
        // actions with flow in actionNames; a flow calls one by its index
        // among them
        dataBuffer.writeUint16(
            assets.projectStore.projectTypeTraits.hasFlowSupport
                ? assets.actions.filter(
                      action => action.implementationType == "native"
                  ).length
                : assets.actions.length
        );

        // variables
        dataBuffer.writeArray(assets.globalVariables, (variable: Variable) => {
            const native = nativeVariables.has(variable);
            const enumType = isEnumType(variable.type)
                ? getEnumFromType(project, variable.type)
                : undefined;
            const hasMin =
                native &&
                isBB3ScriptVariableNumber(variable) &&
                variable.bb3ScriptMin != undefined;
            const hasMax =
                native &&
                isBB3ScriptVariableNumber(variable) &&
                variable.bb3ScriptMax != undefined;

            // valueType
            dataBuffer.writeUint16(getValueType(variable.type));

            // flags
            dataBuffer.writeUint8(
                (native ? BB3_SCRIPT_VARIABLE_FLAG_NATIVE : 0) |
                    (hasMin ? BB3_SCRIPT_VARIABLE_FLAG_HAS_MIN : 0) |
                    (hasMax ? BB3_SCRIPT_VARIABLE_FLAG_HAS_MAX : 0) |
                    (enumType ? BB3_SCRIPT_VARIABLE_FLAG_ENUM : 0)
            );

            // unit
            dataBuffer.writeUint8(
                native && isBB3ScriptVariableFloat(variable)
                    ? getBB3ModuleFieldUnitValue(variable.bb3ScriptUnit)
                    : getBB3ModuleFieldUnitValue(undefined)
            );

            // resolution
            dataBuffer.writeFloat(
                native &&
                    isBB3ScriptVariableFloat(variable) &&
                    variable.bb3ScriptResolution != undefined &&
                    variable.bb3ScriptResolution > 0
                    ? variable.bb3ScriptResolution
                    : 0
            );

            // min, max
            dataBuffer.writeFloat(hasMin ? variable.bb3ScriptMin! : 0);
            dataBuffer.writeFloat(hasMax ? variable.bb3ScriptMax! : 0);

            // label
            dataBuffer.writeStringPtr(
                native && variable.bb3ScriptLabel ? variable.bb3ScriptLabel : ""
            );

            // enumMembers
            dataBuffer.writeArray(
                enumType ? enumType.members : [],
                member => {
                    dataBuffer.writeInt32(member.value);
                    dataBuffer.writeStringPtr(member.name);
                }
            );
        });

        // pageNames
        dataBuffer.writeArray(
            assets.pages.map(page => (page ? page.name : "")),
            name => dataBuffer.writeString(name)
        );
    });
}

////////////////////////////////////////////////////////////////////////////////

const feature: ProjectEditorFeature = {
    name: "eezstudio-project-feature-bb3-script",
    version: "0.1.0",
    description: "The script of a BB3+ Script project",
    author: "EEZ",
    authorLogo: "../eez-studio-ui/_images/eez_logo.png",
    displayName: "Script",
    mandatory: false,
    key: "bb3Script",
    type: PropertyType.Object,
    typeClass: BB3Script,
    icon: BB3_SCRIPT_ICON(24),
    create: () => {
        return {
            scriptFile: ""
        };
    }
};

export default feature;
