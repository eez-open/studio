import path from "path";

// Files made by the export, next to the folder with the runtime:
//
//   generated/runtime/electron/      this file
//   generated/dashboard/
export const DASHBOARD_FOLDER = path.join(__dirname, "../../dashboard");

export const APP_CONFIG_FILE_NAME = "app.json";
export const COMPILED_DASHBOARD_FILE_NAME = "dashboard.json";
export const ASSETS_FILE_NAME = "assets.bin";
export const ASSETS_MAP_FILE_NAME = "assets-map.json";

// In dashboard.json, at the start of the URL of a file in the dashboard folder.
export const DASHBOARD_FOLDER_URL = "eez-dashboard-folder:/";

export interface AppConfig {
    // title of the window
    title: string;
    windowWidth: number;
    windowHeight: number;
    fullScreen: boolean;
    singleInstance: boolean;
    darkTheme: boolean;
}

// between the main process and the window
export const IPC_GET_USER_DATA_FOLDER = "eez-dashboard:get-user-data-folder";
export const IPC_SHOW_OPEN_DIALOG = "eez-dashboard:show-open-dialog";
export const IPC_SHOW_SAVE_DIALOG = "eez-dashboard:show-save-dialog";
export const IPC_PRINT_TO_PDF = "eez-dashboard:print-to-pdf";
export const IPC_QUIT = "eez-dashboard:quit";
