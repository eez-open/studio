import { readFileSync, renameSync, writeFileSync } from "fs";

const SAVE_DELAY = 1000; // ms

// Settings of the standalone application: Read Setting and Write Settings
// actions and the persistent variables.
export class SettingsFile {
    private settings: { [key: string]: any } = {};
    private saveTimeout: any;

    constructor(private filePath: string) {
        try {
            this.settings = JSON.parse(readFileSync(filePath, "utf8"));
        } catch (err: any) {
            // there is no file at the first start
            if (err.code != "ENOENT") {
                console.error("Failed to read settings", err);
                // keep the file, it will be replaced at the first save
                try {
                    renameSync(filePath, filePath + ".bad");
                } catch (err) {}
            }
        }
    }

    read(key: string) {
        return this.settings[key];
    }

    write(key: string, value: any) {
        this.settings[key] = value;
        if (!this.saveTimeout) {
            this.saveTimeout = setTimeout(() => this.save(), SAVE_DELAY);
        }
    }

    save() {
        clearTimeout(this.saveTimeout);
        this.saveTimeout = undefined;

        // the old file stays if the application is closed during the write
        const tempFilePath = `${this.filePath}.${process.pid}.tmp`;
        try {
            writeFileSync(
                tempFilePath,
                JSON.stringify(this.settings, undefined, 2),
                "utf8"
            );
            renameSync(tempFilePath, this.filePath);
        } catch (err) {
            console.error("Failed to save settings", err);
        }
    }
}
