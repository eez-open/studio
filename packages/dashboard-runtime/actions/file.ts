import { shell } from "electron";
import path from "path";

import type { FileDialogFilter } from "../host";
import { registerAction } from "../registry";

registerAction({
    type: "FileRead",
    execute(context) {
        const filePathValue = context.evalProperty<string>("filePath");
        if (typeof filePathValue != "string") {
            context.throwError("filePath is not a string");
            return;
        }

        const encodingValue = context.evalProperty("encoding");
        if (typeof encodingValue != "string") {
            context.throwError("encoding is not a string");
            return;
        }

        const encodings = [
            "ascii",
            "base64",
            "hex",
            "ucs2",
            "ucs-2",
            "utf16le",
            "utf-16le",
            "utf8",
            "utf-8",
            "binary",
            "latin1"
        ];
        if (encodings.indexOf(encodingValue) == -1) {
            context.throwError(
                `Unsupported encoding value ${encodingValue}, supported: ${encodings.join(
                    ", "
                )}`
            );
            return;
        }

        context = context.startAsyncExecution();

        (async function () {
            try {
                const fs = await import("fs");
                let content = await fs.promises.readFile(
                    filePathValue as string,
                    encodingValue == "binary"
                        ? undefined
                        : (encodingValue as any)
                );
                context.propagateValue("content", content);
                context.propagateValueThroughSeqout();
            } catch (err: any) {
                context.throwError(err.toString());
            } finally {
                context.endAsyncExecution();
            }
        })();
    }
});

registerAction({
    type: "FileWrite",
    execute(context) {
        const filePathValue = context.evalProperty("filePath");
        if (typeof filePathValue != "string") {
            context.throwError("filePath is not a string");
            return;
        }

        let encodingValue = context.evalProperty("encoding");
        if (typeof encodingValue != "string") {
            context.throwError("${encoding} is not a string");
            return;
        }

        let contentValue = context.evalProperty("content");

        const encodings = [
            "ascii",
            "base64",
            "hex",
            "ucs2",
            "ucs-2",
            "utf16le",
            "utf-16le",
            "utf8",
            "utf-8",
            "binary",
            "latin1"
        ];
        if (encodingValue == "utf8-bom") {
            encodingValue = "utf8";
            contentValue = "\ufeff" + contentValue;
        }
        if (encodings.indexOf(encodingValue) == -1) {
            context.throwError(
                `Unsupported encoding value ${encodingValue}, supported: ${encodings.join(
                    ", "
                )}`
            );
            return;
        }

        context = context.startAsyncExecution();

        (async function () {
            try {
                const fs = await import("fs");
                await fs.promises.writeFile(
                    filePathValue,
                    contentValue,
                    encodingValue as any
                );
                context.propagateValueThroughSeqout();
            } catch (err: any) {
                context.throwError(err.toString());
            } finally {
                context.endAsyncExecution();
            }
        })();

        return undefined;
    }
});

registerAction({
    type: "FileAppend",
    execute(context) {
        const filePathValue = context.evalProperty("filePath");
        if (typeof filePathValue != "string") {
            context.throwError("filePath is not a string");
            return;
        }

        const encodingValue = context.evalProperty("encoding");
        if (typeof encodingValue != "string") {
            context.throwError("${encoding} is not a string");
            return;
        }

        const encodings = [
            "ascii",
            "base64",
            "hex",
            "ucs2",
            "ucs-2",
            "utf16le",
            "utf-16le",
            "utf8",
            "utf-8",
            "binary",
            "latin1"
        ];
        if (encodings.indexOf(encodingValue) == -1) {
            context.throwError(
                `Unsupported encoding value ${encodingValue}, supported: ${encodings.join(
                    ", "
                )}`
            );
            return;
        }

        const contentValue = context.evalProperty("content");

        context = context.startAsyncExecution();

        (async function () {
            try {
                const fs = await import("fs");
                await fs.promises.appendFile(
                    filePathValue,
                    contentValue,
                    encodingValue as any
                );
                context.propagateValueThroughSeqout();
            } catch (err: any) {
                context.throwError(err.toString());
            } finally {
                context.endAsyncExecution();
            }
        })();

        return undefined;
    }
});

registerAction({
    type: "FileOpenDialog",
    execute(context) {
        context = context.startAsyncExecution();

        (async () => {
            const filtersValue = context.evalProperty("filters");

            let filters: FileDialogFilter[];
            if (filtersValue != undefined) {
                if (!Array.isArray(filtersValue)) {
                    context.endAsyncExecution();
                    context.throwError("filters is not an array");
                    return;
                }

                if (filtersValue.length == 0) {
                    context.endAsyncExecution();
                    context.throwError("filters empty");
                    return;
                }

                filters = [];

                for (let i = 0; i < filtersValue.length; i++) {
                    if (typeof filtersValue[i] != "string") {
                        context.endAsyncExecution();
                        context.throwError(
                            "filters is not an array of strings"
                        );
                        return;
                    }

                    const parts = filtersValue[i].split("|");
                    if (parts.length < 2) {
                        context.endAsyncExecution();
                        context.throwError(
                            `invalid filter at position ${i + 1}`
                        );
                        return;
                    }

                    filters.push({
                        name: parts[0],
                        extensions: parts.slice(1)
                    });
                }
            } else {
                filters = [{ name: "All Files", extensions: ["*"] }];
            }

            const result = await context.WasmFlowRuntime.services.showOpenDialog({
                properties: ["openFile"],
                filters
            });

            // workaround: for some reason electron returs "\\" as path separator on windows, probably bug
            const filePath =
                result.filePaths && result.filePaths[0]
                    ? result.filePaths[0].replace(/\\/g, "/")
                    : undefined;

            if (!result.canceled) {
                context.propagateValue("file_path", filePath);
            }
            context.propagateValueThroughSeqout();
            context.endAsyncExecution();
        })();
    }
});

registerAction({
    type: "FileSaveDialog",
    execute(context) {
        const fileNameValue = context.evalProperty("fileName");
        if (fileNameValue && typeof fileNameValue != "string") {
            context.throwError("fileName is not a string");
            return;
        }

        context = context.startAsyncExecution();

        (async () => {
            const filtersValue = context.evalProperty("filters");

            let filters: FileDialogFilter[] | undefined;
            if (filtersValue != undefined) {
                if (!Array.isArray(filtersValue)) {
                    context.endAsyncExecution();
                    context.throwError("filters is not an array");
                    return;
                }

                if (filtersValue.length == 0) {
                    context.endAsyncExecution();
                    context.throwError("filters empty");
                    return;
                }

                filters = [];

                for (let i = 0; i < filtersValue.length; i++) {
                    if (typeof filtersValue[i] != "string") {
                        context.endAsyncExecution();
                        context.throwError(
                            "filters is not an array of strings"
                        );
                        return;
                    }

                    const parts = filtersValue[i].split("|");
                    if (parts.length < 2) {
                        context.endAsyncExecution();
                        context.throwError(
                            `invalid filter at position ${i + 1}`
                        );
                        return;
                    }

                    filters.push({
                        name: parts[0],
                        extensions: parts.slice(1)
                    });
                }
            } else {
                filters = undefined;
            }

            const result = await context.WasmFlowRuntime.services.showSaveDialog({
                defaultPath: fileNameValue,
                filters
            });

            // workaround: for some reason electron returs "\\" as path separator on windows, probably bug
            const filePath = result.filePath
                ? result.filePath.replace(/\\/g, "/")
                : undefined;

            if (!result.canceled) {
                context.propagateValue("file_path", filePath);
            }
            context.propagateValueThroughSeqout();
            context.endAsyncExecution();
        })();
    }
});

registerAction({
    type: "FolderOpenDialog",
    execute(context) {
        context = context.startAsyncExecution();

        (async () => {
            const result = await context.WasmFlowRuntime.services.showOpenDialog({
                properties: ["openDirectory"]
            });

            // workaround: for some reason electron returs "\\" as path separator on windows, probably bug
            const folderPath =
                result.filePaths && result.filePaths[0]
                    ? result.filePaths[0].replace(/\\/g, "/")
                    : undefined;

            if (!result.canceled) {
                context.propagateValue("folder_path", folderPath);
            }
            context.propagateValueThroughSeqout();
            context.endAsyncExecution();
        })();
    }
});

registerAction({
    type: "ShowFileInFolder",
    execute(context) {
        const filePathValue = context.evalProperty("filePath");
        if (typeof filePathValue != "string") {
            context.throwError("filePathValue is not a string");
            return;
        }

        // workaround: on windows, showItemInFolder will not work if path.sep is /
        const filePath = filePathValue.replace(/\//g, path.sep);

        shell.showItemInFolder(filePath);

        context.propagateValueThroughSeqout();
    }
});
