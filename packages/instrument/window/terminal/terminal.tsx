import React from "react";
import { observer } from "mobx-react";
import { action, makeObservable, observable, runInAction } from "mobx";
import classNames from "classnames";

import { Splitter } from "eez-studio-ui/splitter";
import * as notification from "eez-studio-ui/notification";

import type { InstrumentAppStore } from "instrument/window/app-store";
import { executeShortcut } from "instrument/window/script";

import {
    HistoryView,
    HistoryTools
} from "instrument/window/history/history-view";

import { ShortcutsToolbar } from "instrument/window/terminal/toolbar";
import { CommandsBrowser } from "instrument/window/terminal/commands-browser";
import { parseScpi, SCPI_PART_QUERY } from "eez-studio-shared/scpi-parser";
import { AppBar } from "instrument/window/app";
import { TerminalState } from "instrument/window/terminal/terminalState";
import { Button, IconButton } from "instrument/window/terminal/ui";
import { TerminalCommandsContext } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

const CONF_COMMANDS_HISTORY_SIZE = 1000;

////////////////////////////////////////////////////////////////////////////////

const Input = observer(
    class Input extends React.Component<{
        appStore: InstrumentAppStore;
        sendCommand: () => void;
        sendFileToInstrumentHandler: (() => void) | undefined;
        showDocumentation: boolean;
        terminalState: TerminalState;
    }> {
        input: HTMLInputElement;

        constructor(props: any) {
            super(props);

            const commandsHistoryJSON = window.localStorage.getItem(
                `instrument/${this.props.appStore.history.oid}/window/terminal/commands-history`
            );
            if (commandsHistoryJSON) {
                try {
                    this.commandsHistory = JSON.parse(commandsHistoryJSON);
                } catch (error) {
                    console.error(error);
                }
            }
        }

        commandsHistory: string[] = [];
        historyItemIndex: number | undefined;
        moveCursorToTheEnd: boolean;

        wasConnected: boolean;

        componentDidMount() {
            this.input.focus();
            this.wasConnected = this.props.appStore.instrument.connection.isConnected;
        }

        componentDidUpdate() {
            const isConnected =
                this.props.appStore.instrument.connection.isConnected;

            if (
                isConnected &&
                !this.wasConnected &&
                this.props.appStore.navigationStore
                    .mainNavigationSelectedItem ===
                    this.props.appStore.navigationStore.terminalNavigationItem
            ) {
                // connection just established and Terminal tab is active,
                // input is no longer disabled at this point so it can
                // receive focus
                this.input.focus();
            }

            this.wasConnected = isConnected;

            if (this.moveCursorToTheEnd) {
                this.input.selectionStart = this.input.selectionEnd =
                    this.props.terminalState.command.length;
                this.moveCursorToTheEnd = false;
            }
        }

        focus(moveCursorToTheEnd: boolean) {
            this.moveCursorToTheEnd = moveCursorToTheEnd;
            this.input?.focus();
        }

        handleHelpClick = () => {
            this.props.appStore.toggleHelpVisible();
        };

        handleChange = (event: any) => {
            this.props.terminalState.command = event.target.value;
        };

        addToCommandsHistory(command: string) {
            this.commandsHistory.push(command);
            if (this.commandsHistory.length > CONF_COMMANDS_HISTORY_SIZE) {
                this.commandsHistory.splice(0, 1);
            }
            window.localStorage.setItem(
                `instrument/${this.props.appStore.history.oid}/window/terminal/commands-history`,
                JSON.stringify(this.commandsHistory)
            );

            this.historyItemIndex = undefined;
        }

        sendCommand() {
            if (this.props.terminalState.command) {
                this.addToCommandsHistory(this.props.terminalState.command);
                this.props.sendCommand();
            }
        }

        findPreviousCommand() {
            while (true) {
                let historyItemIndex = this.historyItemIndex;
                if (historyItemIndex === undefined) {
                    historyItemIndex = this.commandsHistory.length - 1;
                } else {
                    if (historyItemIndex >= 0) {
                        historyItemIndex--;
                    }
                }

                this.historyItemIndex = historyItemIndex;

                if (
                    this.historyItemIndex < 0 ||
                    this.historyItemIndex >= this.commandsHistory.length
                ) {
                    return undefined;
                }

                return this.commandsHistory[this.historyItemIndex];
            }
        }

        findNextCommand() {
            while (true) {
                let historyItemIndex = this.historyItemIndex;
                if (historyItemIndex === undefined) {
                    return undefined;
                } else {
                    if (historyItemIndex < this.commandsHistory.length) {
                        historyItemIndex++;
                    }
                }

                this.historyItemIndex = historyItemIndex;

                if (
                    this.historyItemIndex < 0 ||
                    this.historyItemIndex >= this.commandsHistory.length
                ) {
                    return undefined;
                }

                return this.commandsHistory[this.historyItemIndex];
            }
        }

        handleKeyDown = (event: any) => {
            if (event.key === "Enter") {
                event.preventDefault();
                this.sendCommand();
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                this.props.terminalState.command =
                    this.findPreviousCommand() || "";
                this.moveCursorToTheEnd = true;
            } else if (event.key === "ArrowDown") {
                event.preventDefault();
                this.props.terminalState.command = this.findNextCommand() || "";
                this.moveCursorToTheEnd = true;
            }
        };

        handleSendCommandClick = () => {
            this.sendCommand();
        };

        render() {
            const instrument = this.props.appStore.instrument;
            const isConnected = instrument.connection.isConnected;
            const isScpi = instrument.commandsProtocol == "SCPI";
            const command = this.props.terminalState.command;

            return (
                <div className="EezStudio_Term_CommandInput">
                    {this.props.showDocumentation && (
                        <IconButton
                            icon="help"
                            tone="accent"
                            label="SCPI command help"
                            pressed={this.props.appStore.helpVisible}
                            onClick={this.handleHelpClick}
                        />
                    )}
                    <div
                        className={classNames("EezStudio_Term_CommandField", {
                            disabled: !isConnected
                        })}
                    >
                        <span
                            className="EezStudio_Term_CommandPrompt"
                            aria-hidden="true"
                        >
                            &gt;
                        </span>
                        <input
                            ref={(ref: any) => (this.input = ref)}
                            className="mousetrap"
                            type="text"
                            aria-label={isScpi ? "SCPI command" : "Command"}
                            placeholder={
                                isConnected
                                    ? isScpi
                                        ? "Type a SCPI command, e.g. MEAS:VOLT? CH1"
                                        : "Type a command"
                                    : "Connect to send commands"
                            }
                            spellCheck={false}
                            autoComplete="off"
                            onKeyDown={this.handleKeyDown}
                            value={command}
                            onChange={this.handleChange}
                            disabled={!isConnected}
                        />
                        {!command && isConnected && (
                            <span
                                className="EezStudio_Term_CommandHint"
                                aria-hidden="true"
                            >
                                ↑ ↓ history
                            </span>
                        )}
                    </div>
                    {!isScpi && (
                        <select
                            className="form-select EezStudio_Term_LineEnding"
                            aria-label="Line ending"
                            value={instrument.commandLineEnding}
                            onChange={(
                                event: React.ChangeEvent<HTMLSelectElement>
                            ) => {
                                instrument.setCommandLineEnding(
                                    event.currentTarget.value as any
                                );
                            }}
                        >
                            <option value="no-line-ending">
                                No line ending
                            </option>
                            <option value="newline">Newline</option>
                            <option value="carriage-return">
                                Carriage return
                            </option>
                            <option value="both-nl-and-cr">
                                Both NL &amp; CR
                            </option>
                        </select>
                    )}
                    <Button
                        primary
                        className="EezStudio_Term_SendButton"
                        trailingIcon="arrowRight"
                        onClick={this.handleSendCommandClick}
                        disabled={!isConnected}
                        title={isConnected ? "Send (Enter)" : "Not connected"}
                    >
                        Send
                    </Button>
                </div>
            );
        }
    }
);

export class TerminalComponent extends React.Component<{
    appStore: InstrumentAppStore;
    showConnectionStatusBar: boolean;
    showShortcuts: boolean;
    showHelp: boolean;
    showSideBar: boolean;
    // false: without the side panel (next to the scripts)
    sidePanel?: boolean;
}> {
    inFocus: boolean = false;

    terminalState: TerminalState;

    input: InstanceType<typeof Input> | null = null;

    constructor(props: any) {
        super(props);

        makeObservable(this, {
            inFocus: observable
        });

        this.terminalState = new TerminalState(this.props.appStore.instrument);
    }

    onSelectHistoryItemsCancel = () => {
        this.props.appStore.selectHistoryItems(undefined);
    };

    componentDidMount() {
        runInAction(() => {
            this.props.appStore.terminal = this;
        });
    }

    componentWillUnmount() {
        if (this.props.appStore.terminal === this) {
            runInAction(() => {
                this.props.appStore.terminal = null;
            });
        }
    }

    // used by the feed: "Run again" (TerminalCommandsContext)
    get canRunCommand() {
        return this.props.appStore.instrument.connection.isConnected;
    }

    runCommand(command: string) {
        this.input?.addToCommandsHistory(command);
        this.sendCommand(command);
    }

    // "Run again" with Shift: the command in the input, for editing
    fillCommand(command: string) {
        runInAction(() => {
            this.terminalState.command = command;
        });
        this.input?.focus(true);
    }

    async sendCommand(command: string) {
        const instrument = this.props.appStore.instrument;

        try {
            await instrument.connection.acquire(true);

            let hasQuery = false;
            if (instrument.commandsProtocol == "SCPI") {
                try {
                    const parts = parseScpi(command);
                    hasQuery = !!parts.find(
                        part => part.tag == SCPI_PART_QUERY
                    );
                } catch (err) {}
            }

            if (hasQuery) {
                await instrument.connection.query(command);
            } else {
                await instrument.connection.send(command);
            }
        } catch (err: any) {
            notification.error(err.toString());
        } finally {
            instrument.connection.release();
        }
    }

    render() {
        const { appStore } = this.props;
        const instrument = appStore.instrument;

        const input = (
            <Input
                ref={ref => {
                    this.input = ref;
                }}
                appStore={appStore}
                sendCommand={() => {
                    const command = this.terminalState.command;
                    runInAction(() => {
                        this.terminalState.command = "";
                    });
                    this.sendCommand(command);
                }}
                sendFileToInstrumentHandler={
                    instrument.sendFileToInstrumentHandler
                }
                showDocumentation={this.props.showHelp}
                terminalState={this.terminalState}
            />
        );

        const terminal = (
            <div
                className="EezStudio_TerminalBodyContainer EezStudio_Terminal EezStudio_TermTokens"
                onFocus={action(() => {
                    this.inFocus = true;
                })}
                onBlur={action(() => {
                    this.inFocus = false;
                })}
            >
                {this.props.showConnectionStatusBar && (
                    <AppBar appStore={appStore} selectedItem={undefined} />
                )}

                <div className="EezStudio_Terminal_Content">
                    <TerminalCommandsContext.Provider value={this}>
                        <HistoryView
                            appStore={this.props.appStore}
                            persistId={"instrument/window/history"}
                            showSideBar={this.props.showSideBar}
                            sidePanel={this.props.sidePanel}
                            design="terminal"
                            footer={input}
                        />
                    </TerminalCommandsContext.Provider>

                    {this.props.showShortcuts && (
                        <ShortcutsToolbar
                            appStore={appStore}
                            executeShortcut={shortcut => {
                                executeShortcut(this.props.appStore, shortcut);
                            }}
                        />
                    )}
                </div>
            </div>
        );

        if (!this.props.showHelp || !appStore.helpVisible) {
            return terminal;
        }

        return (
            <Splitter
                type="vertical"
                sizes={"50%|50%"}
                persistId={"instrument/window/terminal/splitter"}
            >
                {terminal}
                <CommandsBrowser
                    appStore={this.props.appStore}
                    host={this.terminalState}
                    terminalState={this.terminalState}
                />
            </Splitter>
        );
    }
}

export const Terminal = observer(TerminalComponent);

export function render(appStore: InstrumentAppStore) {
    return (
        <Terminal
            appStore={appStore}
            showConnectionStatusBar={false}
            showShortcuts={true}
            showHelp={true}
            showSideBar={true}
        />
    );
}

export function renderToolbarButtons(appStore: InstrumentAppStore) {
    return <HistoryTools appStore={appStore} />;
}
