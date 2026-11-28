import { dialog, getCurrentWindow } from "@electron/remote";
import React from "react";
import { observable, computed, action, toJS, makeObservable } from "mobx";
import { observer } from "mobx-react";

import {
    readCsvFile,
    writeCsvFile,
    getValidFileNameFromFileName
} from "eez-studio-shared/util-electron";
import { stringCompare } from "eez-studio-shared/string";
import { beginTransaction, commitTransaction } from "eez-studio-shared/store";
import { formatDateTimeLong } from "eez-studio-shared/util";
import { validators } from "eez-studio-shared/validation";

import { Dialog, showDialog } from "eez-studio-ui/dialog";
import { error, confirm } from "eez-studio-ui/dialog-electron";
import { showGenericDialog } from "eez-studio-ui/generic-dialog";
import * as notification from "eez-studio-ui/notification";
import { PropertyList, NumberInputProperty } from "eez-studio-ui/properties";
import classNames from "classnames";

import { Button, IconButton } from "instrument/window/terminal/ui";
import {
    EmptyState,
    ListSearch,
    Page,
    TypeTag
} from "instrument/window/terminal/panels";

import { logGet, logUpdate } from "instrument/window/history/activity-log";

import { DEFAULT_INSTRUMENT_PROPERTIES } from "instrument/DEFAULT_INSTRUMENT_PROPERTIES";

import {
    getList,
    sendList
} from "instrument/connection/list-operations-renderer";

import type { InstrumentAppStore } from "instrument/window/app-store";

import type { IInstrumentObject } from "instrument/window/history/history";

import type {
    BaseList,
    ITableListData
} from "instrument/window/lists/store-renderer";
import {
    createEmptyListData,
    createTableListFromData
} from "instrument/window/lists/factory";
import { getTableListData } from "instrument/window/lists/table-data";

////////////////////////////////////////////////////////////////////////////////

const CONF_DEFAULT_ENVELOPE_LIST_DURATION = 1; // 1 second

////////////////////////////////////////////////////////////////////////////////

export function addList(appStore: InstrumentAppStore) {
    showGenericDialog({
        dialogDefinition: {
            fields: [
                {
                    name: "type",
                    type: "enum",
                    enumItems: ["table", "envelope"]
                },
                {
                    name: "name",
                    type: "string",
                    validators: [
                        validators.required,
                        validators.unique({}, appStore.instrumentLists)
                    ]
                },
                {
                    name: "description",
                    type: "string"
                },
                {
                    name: "duration",
                    unit: "time",
                    validators: [validators.rangeExclusive(0)],
                    visible: (values: any) => values.type === "envelope"
                },
                {
                    name: "numSamples",
                    displayName: "No. of samples",
                    type: "integer",
                    validators: [
                        validators.rangeInclusive(
                            1,
                            appStore.instrument.listsMaxPointsProperty
                        )
                    ],
                    visible: (values: any) => values.type === "envelope"
                }
            ]
        },

        values: {
            type: "table",
            name: "",
            description: "",
            duration: CONF_DEFAULT_ENVELOPE_LIST_DURATION,
            numSamples: appStore.instrument.listsMaxPointsProperty
        }
    })
        .then(async result => {
            beginTransaction("Add instrument list");
            let listId = appStore.instrumentListStore.createObject({
                type: result.values.type,
                name: result.values.name,
                description: result.values.description,
                data: createEmptyListData(
                    result.values.type,
                    {
                        duration: result.values.duration,
                        numSamples: result.values.numSamples
                    },
                    appStore.instrument
                )
            });
            commitTransaction();

            await appStore.navigationStore.changeSelectedListId(listId);

            setTimeout(() => {
                let element = document.querySelector(
                    `.EezStudio_InstrumentList_${listId}`
                );
                if (element) {
                    element.scrollIntoView();
                }
            }, 10);
        })
        .catch(() => {});
}

function formatListModified(list: BaseList) {
    return list.modifiedAt ? formatDateTimeLong(list.modifiedAt) : undefined;
}

function getListTypeTag(list: BaseList) {
    return list.type == "envelope"
        ? { label: "ENV", tint: "amber" as const, title: "Envelope list" }
        : { label: "TABLE", tint: "accent" as const, title: "Table list" };
}

// the lists of the instrument, sorted by name, with a search field
const ListsList = observer(
    class ListsList extends React.Component<{
        appStore: InstrumentAppStore;
        selectedList: BaseList | undefined;
    }> {
        filter = "";

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                filter: observable,
                sortedLists: computed
            });
        }

        get sortedLists() {
            return this.props.appStore.instrumentLists
                .slice()
                .sort((a, b) => stringCompare(a.name, b.name));
        }

        render() {
            const appStore = this.props.appStore;
            const filter = this.filter.trim().toLowerCase();
            const lists = this.sortedLists.filter(
                list => !filter || list.name.toLowerCase().indexOf(filter) != -1
            );

            return (
                <section
                    className="EezStudio_Term_Panel EezStudio_Term_ListPanel"
                    aria-label="Lists"
                >
                    <div className="EezStudio_Term_PanelHeader">
                        <span className="EezStudio_Term_ToolbarTitle">
                            Lists
                            <span className="EezStudio_Term_Badge">
                                {this.sortedLists.length}
                            </span>
                        </span>
                        <Button
                            primary
                            compact
                            icon="plus"
                            className="EezStudio_Term_PushRight"
                            title="Add a list"
                            onClick={() => addList(appStore)}
                        >
                            New
                        </Button>
                    </div>
                    <div className="EezStudio_Term_PanelSearch">
                        <ListSearch
                            value={this.filter}
                            onChange={action(value => (this.filter = value))}
                            placeholder="Find list"
                        />
                    </div>
                    <div
                        className="EezStudio_Term_ItemList"
                        role="listbox"
                        aria-label="Lists"
                    >
                        {lists.map(list => {
                            const selected =
                                this.props.selectedList !== undefined &&
                                list.id === this.props.selectedList.id;
                            return (
                                <button
                                    key={list.id}
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    className={classNames(
                                        "EezStudio_Term_ItemRow",
                                        "EezStudio_InstrumentList_" + list.id,
                                        { selected }
                                    )}
                                    title={
                                        list.description
                                            ? list.name +
                                              "\n" +
                                              list.description
                                            : list.name
                                    }
                                    onClick={() =>
                                        appStore.navigationStore.changeSelectedListId(
                                            list.id
                                        )
                                    }
                                >
                                    <TypeTag {...getListTypeTag(list)} />
                                    <span className="EezStudio_Term_ItemName">
                                        {list.name}
                                    </span>
                                </button>
                            );
                        })}
                        {lists.length == 0 && (
                            <div className="EezStudio_Term_Empty">
                                {this.sortedLists.length == 0
                                    ? "No lists yet"
                                    : "No list found"}
                            </div>
                        )}
                    </div>
                </section>
            );
        }
    }
);

// the selected list: its toolbar and the editor of the list
export const DetailsView = observer(
    class DetailsView extends React.Component<{
        appStore: InstrumentAppStore;
        list: BaseList | undefined;
    }> {
        render() {
            const { appStore, list } = this.props;

            if (!list) {
                return (
                    <section
                        className="EezStudio_Term_Panel EezStudio_Term_DetailPanel"
                        aria-label="List"
                    >
                        <div className="EezStudio_Term_PanelHeader">
                            <span className="EezStudio_Term_ToolbarTitle">
                                List
                            </span>
                            <span className="EezStudio_Term_PushRight" />
                            <ListsButtons appStore={appStore} />
                        </div>
                        <EmptyState title="Select a list or add a new one">
                            <Button
                                primary
                                icon="plus"
                                onClick={() => addList(appStore)}
                            >
                                New list
                            </Button>
                        </EmptyState>
                    </section>
                );
            }

            const modified = formatListModified(list);
            const subtitle = [
                list.description,
                modified ? "Modified " + modified : undefined
            ]
                .filter(part => !!part)
                .join(" · ");

            return (
                <section
                    className="EezStudio_Term_Panel EezStudio_Term_DetailPanel"
                    aria-label={"List " + list.name}
                >
                    <div className="EezStudio_Term_PanelHeader">
                        <div className="EezStudio_Term_PanelTitles">
                            <span
                                className="EezStudio_Term_ToolbarTitle EezStudio_Term_Ellipsis"
                                title={list.name}
                            >
                                {list.name}
                            </span>
                            <TypeTag {...getListTypeTag(list)} />
                            {subtitle && (
                                <span
                                    className="EezStudio_Term_PanelSubtitle"
                                    title={subtitle}
                                >
                                    {subtitle}
                                </span>
                            )}
                        </div>
                        <ListsButtons appStore={appStore} />
                    </div>
                    <div className="EezStudio_Term_PanelBody EezStudio_Term_ListEditor">
                        {list.renderDetailsView(appStore)}
                    </div>
                </section>
            );
        }
    }
);

export const ListsEditor = observer(
    class ListsEditor extends React.Component<
        { appStore: InstrumentAppStore },
        {}
    > {
        constructor(props: { appStore: InstrumentAppStore }) {
            super(props);

            makeObservable(this, {
                selectedList: computed
            });
        }

        get selectedList() {
            return this.props.appStore.instrumentLists.find(
                list =>
                    list.id ==
                    this.props.appStore.navigationStore.selectedListId
            );
        }

        render() {
            return (
                <Page>
                    <div className="EezStudio_Term_MasterDetail">
                        <ListsList
                            appStore={this.props.appStore}
                            selectedList={this.selectedList}
                        />
                        <DetailsView
                            appStore={this.props.appStore}
                            list={this.selectedList}
                        />
                    </div>
                </Page>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const SelectChannelDialog = observer(
    class SelectChannelDialog extends React.Component<{
        label: string;
        numChannels: number;
        callback: (channelIndex: number) => void;
    }> {
        static lastChannelIndex = 1;
        channelIndex: number = SelectChannelDialog.lastChannelIndex;
        inputErrors: string[] = [];

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                channelIndex: observable,
                inputErrors: observable,
                handleSubmit: action.bound
            });
        }

        handleSubmit() {
            if (this.channelIndex <= 0) {
                this.inputErrors = ["Invalid value"];
                return false;
            }

            SelectChannelDialog.lastChannelIndex = this.channelIndex;
            this.props.callback(this.channelIndex - 1);
            return true;
        }

        render() {
            const { label } = this.props;

            // const {numChannels} = this.props;
            // const property = (
            //     <SelectProperty
            //         name={label}
            //         value={this.channelIndex.toString()}
            //         onChange={action((value: string) => (this.channelIndex = parseInt(value)))}
            //     >
            //         {_range(numChannels).map(channelIndex => (
            //             <option key={channelIndex} value={channelIndex}>
            //                 {channelIndex + 1}
            //             </option>
            //         ))}
            //     </SelectProperty>
            // );

            const property = (
                <NumberInputProperty
                    name={label}
                    value={this.channelIndex}
                    onChange={action(value => (this.channelIndex = value))}
                    min={1}
                    errors={this.inputErrors}
                ></NumberInputProperty>
            );

            return (
                <Dialog onOk={this.handleSubmit}>
                    <PropertyList>{property}</PropertyList>
                </Dialog>
            );
        }
    }
);

async function selectChannel(label: string, numChannels: number) {
    return new Promise<number>(resolve => {
        showDialog(
            <SelectChannelDialog
                label={label}
                callback={resolve}
                numChannels={numChannels}
            />
        );
    });
}

////////////////////////////////////////////////////////////////////////////////

export function getCsvDataColumnDefinitions(instrument: IInstrumentObject) {
    return [
        {
            id: "dwell",
            digits: instrument.listsDwellDigitsProperty
        },
        {
            id: "voltage",
            digits: instrument.listsVoltageDigitsProperty
        },
        {
            id: "current",
            digits: instrument.listsCurrentDigitsProperty
        }
    ];
}

export async function saveTableListData(
    instrument: IInstrumentObject,
    listName: string,
    tableListData: ITableListData
) {
    const result = await dialog.showSaveDialog(getCurrentWindow(), {
        defaultPath: listName
            ? getValidFileNameFromFileName(listName) + ".list"
            : undefined,
        filters: [{ name: "EEZ List Files", extensions: ["list"] }]
    });
    let filePath = result.filePath;
    if (filePath) {
        if (!filePath.toLowerCase().endsWith(".list")) {
            filePath += ".list";
        }

        try {
            await writeCsvFile(
                filePath,
                tableListData,
                getCsvDataColumnDefinitions(instrument)
            );
            notification.success(`List exported to "${filePath}".`);
        } catch (err: any) {
            error("Failed to write list file.", err.toString());
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

export const ListsButtons = observer(
    class ListsButtons extends React.Component<
        { appStore: InstrumentAppStore },
        {}
    > {
        constructor(props: { appStore: InstrumentAppStore }) {
            super(props);

            makeObservable(this, {
                selectedList: computed
            });
        }

        get selectedList() {
            return this.props.appStore.instrumentLists.find(
                list =>
                    list.id ==
                    this.props.appStore.navigationStore.selectedListId
            );
        }

        import = async () => {
            const result = await dialog.showOpenDialog(getCurrentWindow(), {
                properties: ["openFile"],
                filters: [
                    { name: "CSV Files", extensions: ["csv"] },
                    { name: "All Files", extensions: ["*"] }
                ]
            });

            const filePaths = result.filePaths;
            if (filePaths && filePaths[0]) {
                let data = await readCsvFile(
                    filePaths[0],
                    getCsvDataColumnDefinitions(this.props.appStore.instrument)
                );

                if (!data) {
                    error("Failed to load CSV file.", undefined);
                    return;
                }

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
                                        this.props.appStore.instrumentLists
                                    )
                                ]
                            },
                            {
                                name: "description",
                                type: "string"
                            }
                        ]
                    },

                    values: {
                        name: "",
                        description: ""
                    }
                })
                    .then(async result => {
                        let list = createTableListFromData(data);
                        list.name = result.values.name;
                        list.description = result.values.description;

                        beginTransaction("Import instrument list");
                        let listId =
                            this.props.appStore.instrumentListStore.createObject(
                                list.toJS()
                            );
                        commitTransaction();

                        await this.props.appStore.navigationStore.changeSelectedListId(
                            listId
                        );

                        setTimeout(() => {
                            let element = document.querySelector(
                                `.EezStudio_InstrumentList_${listId}`
                            );
                            if (element) {
                                element.scrollIntoView();
                            }
                        }, 10);
                    })
                    .catch(() => {});
            }
        };

        export = () => {
            if (this.selectedList) {
                saveTableListData(
                    this.props.appStore.instrument,
                    this.selectedList.name,
                    getTableListData(
                        this.selectedList,
                        this.props.appStore.instrument
                    )
                );
            }
        };

        get numChannels(): number {
            const channels = this.props.appStore.instrument.channelsProperty;
            if (channels) {
                return channels.length;
            }
            return DEFAULT_INSTRUMENT_PROPERTIES.properties.channels!.length;
        }

        getList = async () => {
            let channelIndex = await selectChannel(
                "Get list from channel:",
                this.numChannels
            );

            const connection = this.props.appStore.instrument.connection;

            try {
                await connection.acquire(false);
            } catch (err: any) {
                notification.error(`Failed to get list: ${err.toString()}`);
                return;
            }

            let listData, logId: string;
            try {
                ({ listData, logId } = await getList(
                    this.props.appStore.history.oid,
                    channelIndex
                ));
            } catch (err: any) {
                notification.error(`Failed to get list: ${err.toString()}`);
                return;
            } finally {
                connection.release();
            }

            const tableListData = Object.assign({}, listData[0]);
            const tableList = createTableListFromData(tableListData);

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
                                    this.props.appStore.instrumentLists
                                )
                            ]
                        },
                        {
                            name: "description",
                            type: "string"
                        }
                    ]
                },

                values: {
                    name: "",
                    description: ""
                }
            })
                .then(async result => {
                    tableList.name = result.values.name;
                    tableList.description = result.values.description;

                    beginTransaction("Get instrument list");
                    let listId =
                        this.props.appStore.instrumentListStore.createObject(
                            tableList.toJS()
                        );
                    commitTransaction();

                    await this.props.appStore.navigationStore.changeSelectedListId(
                        listId
                    );

                    setTimeout(() => {
                        let element = document.querySelector(
                            `.EezStudio_InstrumentList_${listId}`
                        );
                        if (element) {
                            element.scrollIntoView();
                        }
                    }, 10);

                    // set list name in activity log
                    let activityLog = logGet(
                        this.props.appStore.history.options.store,
                        logId
                    );

                    let message = JSON.parse(activityLog.message);
                    message.listName = tableList.name;
                    activityLog.message = JSON.stringify(message);

                    logUpdate(
                        this.props.appStore.history.options.store,
                        activityLog,
                        {
                            undoable: false
                        }
                    );
                })
                .catch(() => {});
        };

        sendList = async () => {
            if (this.selectedList) {
                let channelIndex = await selectChannel(
                    "Send list to channel:",
                    this.numChannels
                );
                const channel = getTableListData(
                    this.selectedList,
                    this.props.appStore.instrument
                );

                const connection = this.props.appStore.instrument.connection;

                try {
                    await connection.acquire(false);
                } catch (err: any) {
                    notification.error(
                        `Failed to send list: ${err.toString()}`
                    );
                    return;
                }

                try {
                    await sendList(
                        this.props.appStore.history.oid,
                        channelIndex,
                        this.selectedList.name,
                        {
                            dwell: toJS(channel.dwell),
                            current: toJS(channel.current),
                            voltage: toJS(channel.voltage)
                        }
                    );
                    notification.success(`List sent.`);
                } catch (err: any) {
                    notification.error(
                        `Failed to send list: ${err.toString()}`
                    );
                } finally {
                    connection.release();
                }
            }
        };

        removeList = () => {
            const list = this.selectedList;
            if (!list) {
                return;
            }
            confirm(`Delete the list "${list.name}"?`, undefined, () => {
                beginTransaction("Remove instrument list");
                this.props.appStore.instrumentListStore.deleteObject(
                    list.toJS()
                );
                commitTransaction();
            });
        };

        updateModifedAt() {
            const list = this.selectedList;
            if (list) {
                let oldModifiedAt = list.modifiedAt;
                let newModifedAt = new Date();
                this.props.appStore.undoManager.addCommand(
                    "Set list modifiedAt",
                    this.props.appStore.instrumentListStore,
                    list,
                    {
                        execute: action(() => {
                            list.modifiedAt = newModifedAt;
                        }),
                        undo: action(() => {
                            list.modifiedAt = oldModifiedAt;
                        })
                    }
                );
            }
        }

        render() {
            const connected =
                this.props.appStore.instrument.connection.isConnected;
            const selected = this.selectedList !== undefined;

            return (
                <>
                    {this.props.appStore.undoManager.modified && (
                        <Button
                            icon="save"
                            title="Save the changes"
                            onClick={() => {
                                this.updateModifedAt();
                                this.props.appStore.undoManager.commit();
                            }}
                        >
                            Save
                        </Button>
                    )}
                    <Button
                        title="Import a list from a CSV file"
                        onClick={this.import}
                    >
                        Import
                    </Button>
                    <Button
                        title="Export the list to a CSV file"
                        disabled={!selected}
                        onClick={this.export}
                    >
                        Export
                    </Button>
                    <Button
                        icon="download"
                        title={
                            connected
                                ? "Get the list from an instrument channel"
                                : "Connect to get a list from the instrument"
                        }
                        disabled={!connected}
                        onClick={this.getList}
                    >
                        Get
                    </Button>
                    <Button
                        icon="upload"
                        title={
                            connected
                                ? "Send the list to an instrument channel"
                                : "Connect to send the list to the instrument"
                        }
                        disabled={!connected || !selected}
                        onClick={this.sendList}
                    >
                        Send
                    </Button>
                    {selected && (
                        <IconButton
                            icon="trash"
                            tone="danger"
                            label="Delete list"
                            onClick={this.removeList}
                        />
                    )}
                </>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export function render(appStore: InstrumentAppStore) {
    return <ListsEditor appStore={appStore} />;
}

// the actions are in the toolbar of the list
export function toolbarButtonsRender(appStore: InstrumentAppStore) {
    return <div />;
}
