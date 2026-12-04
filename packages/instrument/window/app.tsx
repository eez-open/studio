import React from "react";
import { action, computed, makeObservable, observable } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import {
    HorizontalHeaderWithBody,
    VerticalHeaderWithBody,
    Header,
    Body
} from "eez-studio-ui/header-with-body";
import { Navigation } from "instrument/window/navigation";

import { ButtonAction, IconAction } from "eez-studio-ui/action";
import { AlertDanger } from "eez-studio-ui/alert";
import { Loader } from "eez-studio-ui/loader";
import { Toolbar } from "eez-studio-ui/toolbar";
import { Dialog, showDialog } from "eez-studio-ui/dialog";
import { PropertyList, TextInputProperty } from "eez-studio-ui/properties";

import type { InstrumentAppStore } from "instrument/window/app-store";
import type { INavigationItem } from "instrument/window/navigation";
import type { InstrumentObject } from "instrument/instrument-object";
import { getConnectionParametersInfo } from "instrument/connection/connection-renderer";
import {
    isShorcutRunning,
    stopActiveShortcut
} from "instrument/window/script";

////////////////////////////////////////////////////////////////////////////////

export const EditInstrumentLabelDialog = observer(
    class EditInstrumentLabelDialog extends React.Component<{
        instrument: InstrumentObject;
        size?: "small" | "medium" | "large";
    }> {
        label: string;

        constructor(props: any) {
            super(props);

            this.label = this.props.instrument.label || "";

            makeObservable(this, {
                label: observable
            });
        }

        render() {
            return (
                <Dialog
                    onOk={() => {
                        this.props.instrument.setLabel(this.label.trim());
                        return true;
                    }}
                    size={this.props.size}
                >
                    <PropertyList>
                        <TextInputProperty
                            key="label"
                            name="Label"
                            value={this.label}
                            onChange={action(value => (this.label = value))}
                        />
                    </PropertyList>
                </Dialog>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

interface IIdnParts {
    manufacturer: string;
    model: string;
    serialNumber: string;
    firmware: string;
}

// "<manufacturer>,<model>,<serial number>,<firmware>" (IEEE 488.2 *IDN?)
function parseIdn(idn: string | undefined): IIdnParts | undefined {
    if (!idn) {
        return undefined;
    }
    const parts = idn.split(",").map(part => part.trim());
    if (parts.length < 4 || !parts[1]) {
        return undefined;
    }
    return {
        manufacturer: parts[0],
        model: parts[1],
        serialNumber: parts[2],
        firmware: parts.slice(3).join(",")
    };
}

function formatSerialNumber(serialNumber: string) {
    if (!serialNumber || /^0*$/.test(serialNumber)) {
        return undefined;
    }
    return serialNumber.length > 10
        ? "…" + serialNumber.slice(-4)
        : serialNumber;
}

export const AppBar = observer(
    class AppBar extends React.Component<
        {
            appStore: InstrumentAppStore;
            selectedItem: INavigationItem | undefined;
        },
        {}
    > {
        get instrument() {
            return this.props.appStore.instrument;
        }

        handleConnectClick = () => {
            this.instrument.openConnectDialog();
        };

        handleDisconnectClick = () => {
            this.instrument.connection.disconnect();
        };

        get connectShortcutTitle() {
            return "Shortcut: Ctrl+Shift+C";
        }

        onEditInstrumentLabel = () => {
            showDialog(
                <EditInstrumentLabelDialog
                    instrument={this.props.appStore.instrument}
                />
            );
        };

        // title: the label, else the model from *IDN?, else the name;
        // details: the rest of *IDN? (manufacturer, serial number, firmware)
        renderTitle() {
            const instrument = this.instrument;
            const idn = parseIdn(instrument.idn);

            let title: string;
            const details: string[] = [];

            if (instrument.label) {
                title = instrument.label;
                if (idn) {
                    details.push(
                        idn.manufacturer
                            ? `${idn.manufacturer} ${idn.model}`
                            : idn.model
                    );
                }
            } else if (idn) {
                title = idn.model;
                if (idn.manufacturer) {
                    details.push(idn.manufacturer);
                }
            } else {
                title = instrument.name;
            }

            if (idn) {
                const serialNumber = formatSerialNumber(idn.serialNumber);
                if (serialNumber) {
                    details.push(`S/N ${serialNumber}`);
                }
                if (idn.firmware) {
                    details.push(`FW ${idn.firmware}`);
                }
            }

            const tooltip =
                `Instrument ID: ${instrument.id}` +
                (instrument.idn ? `\n${instrument.idn}` : "");

            return (
                <div className="EezStudio_ConnectionBar_TitleRow">
                    <span
                        className="EezStudio_ConnectionBar_Title"
                        title={tooltip}
                    >
                        {title}
                    </span>
                    {details.length > 0 && (
                        <span
                            className="EezStudio_ConnectionBar_Details"
                            title={tooltip}
                        >
                            {details.join(" · ")}
                        </span>
                    )}
                    <IconAction
                        className="EezStudio_ConnectionBar_EditLabel"
                        icon="material:edit"
                        iconSize={16}
                        onClick={this.onEditInstrumentLabel}
                        title="Edit Instrument Label"
                    ></IconAction>
                </div>
            );
        }

        renderStatus() {
            const connection = this.instrument.connection;

            let state;
            let button;

            if (connection.isIdle) {
                state = (
                    <span className="EezStudio_ConnectionBar_State idle">
                        <span className="EezStudio_ConnectionBar_Dot" />
                        Not connected
                    </span>
                );
                button = (
                    <button
                        className="EezStudio_ConnectionBar_Button connect"
                        onClick={this.handleConnectClick}
                        title={this.connectShortcutTitle}
                    >
                        Connect
                    </button>
                );
            } else if (connection.isConnected) {
                const address = this.instrument.lastConnection
                    ? getConnectionParametersInfo(
                          this.instrument.lastConnection
                      )
                    : undefined;
                state = (
                    <span className="EezStudio_ConnectionBar_State connected">
                        <span className="EezStudio_ConnectionBar_Dot" />
                        {address ? `Connected · ${address}` : "Connected"}
                    </span>
                );
                button = (
                    <button
                        className="EezStudio_ConnectionBar_Button disconnect"
                        onClick={this.handleDisconnectClick}
                        title={this.connectShortcutTitle}
                    >
                        Disconnect
                    </button>
                );
            } else {
                state = (
                    <span className="EezStudio_ConnectionBar_State connecting">
                        <Loader size={14} />
                        Connecting…
                    </span>
                );
                button = (
                    <button
                        className="EezStudio_ConnectionBar_Button disconnect"
                        onClick={this.handleDisconnectClick}
                        title={this.connectShortcutTitle}
                    >
                        Abort
                    </button>
                );
            }

            const recordHistory = this.instrument.recordHistory;

            return (
                <div className="EezStudio_ConnectionBar_StatusRow">
                    {state}
                    {button}
                    <button
                        className={classNames(
                            "EezStudio_ConnectionBar_Link history",
                            { paused: !recordHistory }
                        )}
                        onClick={this.instrument.toggleRecordHistory}
                        title={
                            recordHistory
                                ? "Pause history recording"
                                : "Resume history recording"
                        }
                    >
                        <span className="EezStudio_ConnectionBar_Dot" />
                        {recordHistory ? "Recording history" : "History paused"}
                    </button>
                </div>
            );
        }

        // docks and undocks the panel on the right of the window
        renderDockButton() {
            const panel = this.props.appStore.navigationStore.dockablePanel;
            if (!panel) {
                return null;
            }
            const docked = panel.docked;
            return (
                <button
                    className={classNames(
                        "EezStudio_ConnectionBar_DockButton",
                        { docked }
                    )}
                    onClick={() => panel.setDocked(!docked)}
                    title={
                        docked
                            ? `Show the ${panel.name} only in its section`
                            : `Show the ${panel.name} on the right of the window, beside the other sections`
                    }
                >
                    {panel.icon}
                    {docked ? `Undock ${panel.name}` : `Dock ${panel.name}`}
                </button>
            );
        }

        render() {
            let sendFile;
            if (
                this.instrument.sendFileToInstrumentHandler &&
                this.instrument.connection.isConnected &&
                // BB3+ has the Files section for that
                !this.instrument.isBB3Plus
            ) {
                if (this.props.appStore.history.sendFileStatus) {
                    if (
                        this.props.appStore.navigationStore
                            .mainNavigationSelectedItem !=
                            this.props.appStore.navigationStore
                                .terminalNavigationItem &&
                        this.props.appStore.navigationStore
                            .mainNavigationSelectedItem !=
                            this.props.appStore.navigationStore
                                .startPageNavigationItem
                    ) {
                        sendFile = (
                            <span className="EezStudio_ConnectionBar_SendFileStatus">
                                {this.props.appStore.history.sendFileStatus}
                            </span>
                        );
                    }
                } else {
                    sendFile = (
                        <ButtonAction
                            icon="material:arrow_upward"
                            iconSize={18}
                            text="Send file"
                            onClick={
                                this.instrument.sendFileToInstrumentHandler
                            }
                            title="Send file to instrument"
                            className="btn-primary EezStudio_ConnectionBar_SendFile"
                        ></ButtonAction>
                    );
                }
            }

            let toolbarButtons =
                this.props.selectedItem &&
                this.props.selectedItem.renderToolbarButtons();

            let stopScriptButton;
            if (isShorcutRunning()) {
                stopScriptButton = (
                    <ButtonAction
                        text={"Stop"}
                        icon="material:stop"
                        className="btn-danger btn-sm"
                        title="Stop running script"
                        onClick={stopActiveShortcut}
                    />
                );
            }

            return (
                <Header className="EezStudio_ConnectionBar">
                    {this.instrument.image && (
                        <img
                            className="EezStudio_ConnectionBar_Image"
                            src={this.instrument.image}
                            draggable={false}
                        />
                    )}

                    <div className="EezStudio_ConnectionBar_Info">
                        {this.renderTitle()}
                        {this.renderStatus()}
                    </div>

                    {sendFile && (
                        <div className="EezStudio_ConnectionBar_Send">
                            {sendFile}
                        </div>
                    )}

                    <div className="EezStudio_ConnectionBar_Actions">
                        {stopScriptButton}

                        <Toolbar className="EezStudio_InstrumentTools">
                            {toolbarButtons}
                        </Toolbar>

                        {this.renderDockButton()}
                    </div>
                </Header>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const App = observer(
    class App extends React.Component<{ appStore: InstrumentAppStore }> {
        constructor(props: any) {
            super(props);

            makeObservable(this, {
                appBar: computed
            });
        }

        renderedItems = new Set<string>();

        renderContent(item: INavigationItem) {
            this.renderedItems.add(item.id);
            return item.renderContent();
        }

        renderContentIfRenderedBefore(item: INavigationItem) {
            if (!this.renderedItems.has(item.id)) {
                return null;
            }
            return item.renderContent();
        }

        onSelectionChange = (item: INavigationItem) => {
            this.props.appStore.navigationStore.changeMainNavigationSelectedItem(
                item
            );
        };

        get appBar() {
            const instrument = this.props.appStore.instrument;
            if (!instrument) {
                return undefined;
            }

            return (
                <div>
                    {instrument.connection.error && (
                        <AlertDanger
                            className="mb-0"
                            onDismiss={() =>
                                instrument.connection.dismissError()
                            }
                        >
                            {instrument.connection.error}
                        </AlertDanger>
                    )}
                    {
                        <AppBar
                            appStore={this.props.appStore}
                            selectedItem={
                                this.props.appStore.navigationStore
                                    .mainNavigationSelectedItem
                            }
                        />
                    }
                </div>
            );
        }

        render() {
            const navigationItems =
                this.props.appStore.navigationStore.navigationItems;
            const selectedItem =
                this.props.appStore.navigationStore.mainNavigationSelectedItem;
            const dockablePanel =
                this.props.appStore.navigationStore.dockablePanel;
            const appBar = this.appBar;

            return (
                <div className={"EezStudio_App"}>
                    <VerticalHeaderWithBody>
                        <Header>{appBar}</Header>
                        <Body>
                            <HorizontalHeaderWithBody>
                                <Header>
                                    <Navigation
                                        items={navigationItems}
                                        selectedItem={selectedItem}
                                        selectItem={this.onSelectionChange}
                                    />
                                </Header>
                                {navigationItems.map(item => (
                                    <Body
                                        visible={item === selectedItem}
                                        key={item.id}
                                    >
                                        {item === selectedItem
                                            ? this.renderContent(item)
                                            : this.renderContentIfRenderedBefore(
                                                  item
                                              )}
                                    </Body>
                                ))}
                                {dockablePanel?.docked && (
                                    <div
                                        key={dockablePanel.id}
                                        className="EezStudio_App_DockedPanel"
                                        style={
                                            dockablePanel.hiddenWith ===
                                            selectedItem
                                                ? { display: "none" }
                                                : undefined
                                        }
                                    >
                                        {dockablePanel.renderContent()}
                                    </div>
                                )}
                            </HorizontalHeaderWithBody>
                        </Body>
                    </VerticalHeaderWithBody>
                </div>
            );
        }
    }
);
