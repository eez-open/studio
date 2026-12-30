import React from "react";
import { ipcRenderer } from "electron";
import { dialog as electronDialog, getCurrentWindow } from "@electron/remote";
import { observable, runInAction, toJS } from "mobx";

import {
    EnumItems,
    IFieldProperties,
    showGenericDialog
} from "eez-studio-ui/generic-dialog";
import { validators } from "eez-studio-shared/validation";

import type {
    DashboardServices,
    DialogDefinition,
    DialogField
} from "dashboard-runtime/host";

import { settingsController } from "home/settings";

////////////////////////////////////////////////////////////////////////////////

// Used by the actions and the object types from packages/dashboard-runtime.
export const dashboardServices: DashboardServices = {
    showDialog,

    showOpenDialog: options =>
        electronDialog.showOpenDialog(getCurrentWindow(), options),

    showSaveDialog: options =>
        electronDialog.showSaveDialog(getCurrentWindow(), options),

    printToPDF: (html, options) =>
        ipcRenderer.send("printPDF", {
            content: html,
            // (IPC can't send a MobX observable)
            options: toJS(options)
        }),

    getPythonPath: () =>
        settingsController.pythonUseCustomPath
            ? settingsController.pythonCustomPath
            : undefined
};

////////////////////////////////////////////////////////////////////////////////

async function showDialog(dialog: DialogDefinition) {
    const fields = await Promise.all(dialog.fields.map(getFieldProperties));

    const { onOk } = dialog;

    try {
        const result = await showGenericDialog({
            dialogDefinition: {
                title: dialog.title,
                size: "medium",
                fields
            },
            values: dialog.values,
            okButtonText: dialog.okButtonText,
            onOk:
                onOk &&
                (async result => {
                    if (dialog.progressText) {
                        result.onProgress("info", dialog.progressText);
                    }
                    try {
                        await onOk(result.values);
                        return true;
                    } catch (err: any) {
                        result.onProgress("error", err);
                        return false;
                    }
                })
        });

        return result.values;
    } catch (err) {
        // canceled
        return undefined;
    }
}

async function getFieldProperties(
    field: DialogField
): Promise<IFieldProperties> {
    const { name, displayName, type, required, enumItems } = field;

    const fieldProperties: IFieldProperties = {
        name,
        displayName,
        type,
        validators: required ? [validators.required] : []
    };

    if (typeof enumItems == "function") {
        const items = observable.box<EnumItems>(await enumItems());

        fieldProperties.enumItems = items;
        fieldProperties.inputGroupButton = (
            <button
                className="btn btn-secondary"
                title="Refresh"
                onClick={async event => {
                    event.preventDefault();
                    const newItems = await enumItems();
                    runInAction(() => items.set(newItems));
                }}
            >
                Refresh
            </button>
        );
    } else if (enumItems) {
        fieldProperties.enumItems = enumItems;
    }

    return fieldProperties;
}
