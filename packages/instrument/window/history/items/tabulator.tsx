import { dialog, getCurrentWindow } from "@electron/remote";
import React from "react";
import { makeObservable, observable, runInAction } from "mobx";
import { observer } from "mobx-react";

import type * as TabulatorModule from "tabulator-tables";
import type * as LuxonModule from "luxon";

import * as notification from "eez-studio-ui/notification";

import { logUpdate } from "instrument/window/history/activity-log";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";

import { AttachmentCard } from "instrument/window/history/feed";

import { HistoryItemPreview } from "instrument/window/history/item-preview";
import { readTextFile, writeTextFile } from "eez-studio-shared/util-electron";

////////////////////////////////////////////////////////////////////////////////

interface ITabulatorHistoryItemMessage {
    options: any;
    persistance: any;
}

////////////////////////////////////////////////////////////////////////////////

let _Tabulator: typeof TabulatorModule.TabulatorFull | undefined;

function getTabulator() {
    if (!_Tabulator) {
        const luxon = require("luxon") as typeof LuxonModule;
        (window as any).luxon = luxon;

        _Tabulator =
            require("tabulator-tables") as typeof TabulatorModule.TabulatorFull;
    }
    return _Tabulator;
}

////////////////////////////////////////////////////////////////////////////////

export const TabulatorHistoryItemComponent = observer(
    class TabulatorHistoryItemComponent extends React.Component<{
        appStore: IAppStore;
        historyItem: TabulatorHistoryItem;
        viewType: "chat" | "thumbs";
    }> {
        tabulatorDivRef = React.createRef<HTMLDivElement>();

        tabulator: TabulatorModule.Tabulator;

        zoom: boolean = false;

        actionInProgress: boolean = false;

        persistance: any;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                zoom: observable,
                actionInProgress: observable
            });
        }

        toggleZoom = () => {
            runInAction(() => (this.zoom = !this.zoom));
        };

        get options() {
            return this.props.historyItem.tabulatorMessage.options;
        }

        updatePersistance() {
            try {
                const jsonNew = JSON.stringify(this.persistance || {});
                const jsonOld = JSON.stringify(
                    this.props.historyItem.tabulatorMessage.persistance || {}
                );

                if (jsonNew != jsonOld) {
                    this.props.historyItem.updateTabulator(
                        this.props.appStore,
                        this.options,
                        this.persistance
                    );
                }
            } catch (err) {
                console.error(err);
            }
        }

        updateTabulator() {
            if (this.tabulatorDivRef.current) {
                const Tabulator = getTabulator();

                const options = JSON.parse(JSON.stringify(this.options || {}));

                //
                options.persistence = true;

                options.persistenceWriterFunc = (
                    id: any,
                    type: any,
                    data: any
                ) => {
                    this.persistance[type] = data;
                };

                options.persistenceReaderFunc = (id: any, type: any) => {
                    return this.persistance[type];
                };
                //

                if (this.tabulator) {
                    this.updatePersistance();
                    this.tabulator.destroy();
                } else {
                    this.persistance = JSON.parse(
                        JSON.stringify(
                            this.props.historyItem.tabulatorMessage
                                .persistance || {}
                        )
                    );
                }

                this.tabulator = new Tabulator(
                    this.tabulatorDivRef.current,
                    options
                );
            }
        }

        componentDidMount() {
            this.updateTabulator();
        }

        componentDidUpdate() {
            this.updateTabulator();
        }

        componentWillUnmount() {
            this.updatePersistance();
            this.tabulator?.destroy();
        }

        onExportCSV = async () => {
            this.tabulator.download("csv", "table.csv");
        };

        onExportJSON = async () => {
            if (this.actionInProgress) {
                return;
            }
            runInAction(() => (this.actionInProgress = true));

            const json = {
                options: this.props.historyItem.tabulatorMessage.options,
                persistance: this.persistance
            };

            const jsonStr = JSON.stringify(json, undefined, 2);

            const result = await dialog.showSaveDialog(getCurrentWindow(), {
                filters: [
                    {
                        name: "JSON Files",
                        extensions: ["json"]
                    },
                    { name: "All Files", extensions: ["*"] }
                ],
                defaultPath: "table.json"
            });

            let filePath = result.filePath;
            if (filePath) {
                if (!filePath.toLowerCase().endsWith("json")) {
                    filePath += ".json";
                }

                try {
                    await writeTextFile(filePath, jsonStr);
                    notification.success(`Exported to "${filePath}"`);
                } catch (err: any) {
                    console.error(err);
                    notification.error(err.toString());
                }
            }

            runInAction(() => (this.actionInProgress = false));
        };

        onImportJSON = async () => {
            if (this.actionInProgress) {
                return;
            }
            runInAction(() => (this.actionInProgress = true));

            const result = await dialog.showOpenDialog(getCurrentWindow(), {
                filters: [
                    {
                        name: "JSON Files",
                        extensions: ["json"]
                    },
                    { name: "All Files", extensions: ["*"] }
                ]
            });

            const filePaths = result.filePaths;
            if (filePaths && filePaths.length > 0) {
                const filePath = filePaths[0];
                try {
                    const jsonStr = await readTextFile(filePath);

                    const json = JSON.parse(jsonStr);

                    this.props.historyItem.updateTabulator(
                        this.props.appStore,
                        json.options,
                        json.persistance
                    );

                    notification.success(`Imported from "${filePath}"`);
                } catch (err: any) {
                    console.error(err);
                    notification.error(err.toString());
                }
            }

            runInAction(() => (this.actionInProgress = false));
        };

        render() {
            this.options;

            return (
                <AttachmentCard
                    appStore={this.props.appStore}
                    historyItem={this.props.historyItem}
                    icon="table"
                    tint="list"
                    title="Table"
                    subtitle="Tabulator"
                    preview={
                        <HistoryItemPreview
                            className="EezStudio_TabulatorPreview"
                            zoom={this.zoom}
                            toggleZoom={this.toggleZoom}
                            enableUnzoomWithEsc={true}
                        >
                            <div ref={this.tabulatorDivRef}></div>
                        </HistoryItemPreview>
                    }
                    openWithPreview={true}
                    actions={[
                        {
                            label: "Export CSV",
                            icon: "file",
                            onClick: this.onExportCSV,
                            disabled: this.actionInProgress
                        },
                        {
                            label: "Export JSON",
                            icon: "download",
                            onClick: this.onExportJSON,
                            disabled: this.actionInProgress
                        },
                        {
                            label: "Import JSON",
                            icon: "upload",
                            onClick: this.onImportJSON,
                            disabled: this.actionInProgress
                        }
                    ]}
                    audioNote={true}
                />
            );
        }
    }
);

export class TabulatorHistoryItem extends HistoryItem {
    get tabulatorMessage() {
        return this.messageObject as ITabulatorHistoryItemMessage;
    }

    updateTabulator(appStore: IAppStore, options: any, persistance: any) {
        let tabulatorMessage = JSON.parse(this.message);

        tabulatorMessage.options = options;
        tabulatorMessage.persistance = persistance;

        logUpdate(
            this.store,
            {
                id: this.id,
                oid: appStore.history.oid,
                message: JSON.stringify(tabulatorMessage)
            },
            {
                undoable: true
            }
        );
    }

    getListItemElement(
        appStore: IAppStore,
        viewType: "chat" | "thumbs"
    ): React.ReactNode {
        return (
            <TabulatorHistoryItemComponent
                appStore={appStore}
                historyItem={this}
                viewType={viewType}
            />
        );
    }
}
