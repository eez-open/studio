import type { EngineRequest } from "./types";

////////////////////////////////////////////////////////////////////////////////

export interface FileDialogFilter {
    name: string;
    extensions: string[];
}

export interface DialogField {
    name: string;
    displayName?: string;
    type: "string" | "password" | "integer" | "number" | "enum";
    required?: boolean;

    // Only for the type "enum". With a function the user can refresh the items.
    enumItems?: DialogEnumItem[] | (() => Promise<DialogEnumItem[]>);
}

export type DialogEnumItem =
    | string
    | number
    | { id: string | number; label: string };

export interface DialogDefinition {
    title: string;
    fields: DialogField[];
    values: { [fieldName: string]: any };
    okButtonText: string;

    // The dialog stays open, and shows the error, if this throws an error.
    // progressText is shown until this is finished.
    onOk?(values: { [fieldName: string]: any }): Promise<void>;
    progressText?: string;
}

// Functions used by the actions, widgets and object types that Studio and the
// standalone application do in a different way.
export interface DashboardServices {
    // undefined if canceled
    showDialog(
        dialog: DialogDefinition
    ): Promise<{ [fieldName: string]: any } | undefined>;

    // the options and the result are those of the Electron dialogs
    showOpenDialog(options: {
        properties?: ("openFile" | "openDirectory" | "multiSelections")[];
        filters?: FileDialogFilter[];
    }): Promise<{ canceled: boolean; filePaths: string[] }>;
    showSaveDialog(options: {
        defaultPath?: string;
        filters?: FileDialogFilter[];
    }): Promise<{ canceled: boolean; filePath?: string }>;

    // makes a PDF file from the HTML, asks the user for the name of the file
    printToPDF(html: string, options: any): void;

    // undefined if Python should be found by its name
    getPythonPath(): string | undefined;
}

////////////////////////////////////////////////////////////////////////////////

// What the dashboard runtime needs from its surroundings: Studio or the
// standalone application.
export interface DashboardHost {
    services: DashboardServices;

    readSetting(key: string): any;
    writeSetting(key: string, value: any): void;

    // the flow is stopped by an error
    onError(errorMessage: string): void;
    // the flow is finished (End action)
    onStopped(): void;

    // Components not registered in the runtime (see registry.ts): Studio adds
    // for example the instrument actions here.
    getClassByName?(className: string): any;

    // Requests of the engine not handled by the runtime. The change of the
    // color theme is handled by the runtime and also sent here.
    onEngineRequest?(request: EngineRequest): any;

    // the engine is initialized
    onStarted?(): void;

    // Called before and after each update of the view. executedComponents are the
    // widgets executed in the flow since the last update, see getComponentKey.
    onBeforeFrame?(): void;
    onAfterFrame?(executedComponents: Set<string>): void;

    // Studio debugger: gets all the messages of the engine and it also resumes
    // the flow, which is paused at the start
    onEngineMessages?(messages: Uint8Array): void;
}
