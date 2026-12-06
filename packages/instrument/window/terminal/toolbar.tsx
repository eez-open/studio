import React from "react";
import { computed, makeObservable, reaction } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { capitalize } from "eez-studio-shared/string";

import type { IShortcut } from "shortcuts/interfaces";
import {
    SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX,
    SHORTCUTS_GROUP_NAME_FOR_INSTRUMENT_PREFIX
} from "shortcuts/shortcuts-store";
import { showShortcutDialog } from "shortcuts/shortcut-dialog";
import { DEFAULT_TOOLBAR_BUTTON_COLOR } from "shortcuts/toolbar-button-colors";

import type { InstrumentAppStore } from "instrument/window/app-store";
import { shortcutsToolbarRegistry } from "instrument/window/shortcuts";
import { isShorcutRunning } from "instrument/window/script";

import { Button, Kbd } from "instrument/window/terminal/ui";

// the shortcut's action as the tooltip: the commands or the script
function getActionDescription(shortcut: IShortcut) {
    const type = shortcut.action.type;
    if (type == "scpi-commands" || type == "commands") {
        const text = String(shortcut.action.data ?? "").trim();
        return text.length > 200 ? text.slice(0, 200) + "…" : text;
    }
    return `${
        type == "micropython" ? "MicroPython" : "JavaScript"
    } script: ${shortcut.name}`;
}

export const ShortcutButton = observer(
    class ShortcutButton extends React.Component<
        {
            appStore: InstrumentAppStore;
            shortcut: IShortcut;
            executeShortcut: () => void;
            isActive: boolean;
        },
        { started: boolean }
    > {
        state = { started: false };

        disposeReaction: (() => void) | undefined;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                keybinding: computed
            });
        }

        componentDidMount() {
            // pressed while the action runs
            this.disposeReaction = reaction(
                () => isShorcutRunning(),
                running => {
                    if (!running && this.state.started) {
                        this.setState({ started: false });
                    }
                }
            );
        }

        componentWillUnmount() {
            this.disposeReaction?.();
        }

        get keybinding() {
            return (
                (this.props.shortcut.keybinding &&
                    this.props.shortcut.keybinding
                        .split("+")
                        .map(x => capitalize(x))
                        .join("+")) ||
                ""
            );
        }

        render() {
            const shortcut = this.props.shortcut;
            const connected =
                !!this.props.appStore.instrument?.connection.isConnected;

            let title = getActionDescription(shortcut);
            if (!connected) {
                title += " · needs a connection";
            }

            const pressed = this.state.started && isShorcutRunning();

            return (
                <button
                    type="button"
                    className={classNames("EezStudio_Term_Shortcut", {
                        pressed,
                        disabled: !connected
                    })}
                    title={title}
                    aria-disabled={!connected}
                    aria-keyshortcuts={this.keybinding || undefined}
                    onClick={() => {
                        if (!connected) {
                            return;
                        }
                        this.setState({ started: true });
                        this.props.executeShortcut();
                    }}
                >
                    <span
                        className="EezStudio_Term_ShortcutStripe"
                        style={{
                            backgroundColor:
                                shortcut.toolbarButtonColor ||
                                DEFAULT_TOOLBAR_BUTTON_COLOR
                        }}
                    />
                    <span className="EezStudio_Term_ShortcutLabel">
                        {shortcut.name}
                    </span>
                    {this.keybinding && (
                        <span
                            className={classNames(
                                "EezStudio_Term_ShortcutKey",
                                { inactive: !this.props.isActive }
                            )}
                        >
                            <Kbd>{this.keybinding}</Kbd>
                        </span>
                    )}
                </button>
            );
        }
    }
);

// a user group of shortcuts, not the instrument's own or the extension's
function getShortcutGroup(shortcut: IShortcut) {
    const groupName = shortcut.groupName;
    if (
        !groupName ||
        groupName.startsWith(SHORTCUTS_GROUP_NAME_FOR_INSTRUMENT_PREFIX) ||
        groupName.startsWith(SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX)
    ) {
        return "";
    }
    return groupName;
}

export const ShortcutsToolbar = observer(
    class ShortcutsToolbar extends React.Component<{
        appStore: InstrumentAppStore;
        style?: React.CSSProperties;
        executeShortcut: (shortcut: IShortcut) => void;
    }> {
        constructor(props: any) {
            super(props);

            makeObservable(this, {
                shortcuts: computed,
                groups: computed
            });
        }

        divRef = React.createRef<HTMLDivElement>();

        componentDidMount() {
            if (this.divRef.current) {
                shortcutsToolbarRegistry.registerShortcutsToolbar(
                    this.divRef.current,
                    this.props.appStore.shortcutsStore
                );
            }
        }

        componentWillUnmount() {
            if (this.divRef.current) {
                shortcutsToolbarRegistry.unregisterShortcutsToolbar(
                    this.divRef.current
                );
            }
        }

        get shortcuts() {
            return Array.from(
                this.props.appStore.shortcutsStore.instrumentShortcuts
                    .get()
                    .values()
            )
                .filter(s => s.showInToolbar)
                .sort((s1, s2) => {
                    if (s1.toolbarButtonPosition < s2.toolbarButtonPosition) {
                        return -1;
                    }

                    if (s1.toolbarButtonPosition > s2.toolbarButtonPosition) {
                        return 1;
                    }

                    let name1 = s1.name.toLocaleLowerCase();
                    let name2 = s2.name.toLocaleLowerCase();

                    return name1 < name2 ? -1 : name1 > name2 ? 1 : 0;
                });
        }

        // the shortcuts without a group first, then the groups in the order
        // of their first shortcut
        get groups() {
            const groups = new Map<string, IShortcut[]>();
            groups.set("", []);
            for (const shortcut of this.shortcuts) {
                const group = getShortcutGroup(shortcut);
                let list = groups.get(group);
                if (!list) {
                    list = [];
                    groups.set(group, list);
                }
                list.push(shortcut);
            }
            return Array.from(groups.entries())
                .filter(([_, shortcuts]) => shortcuts.length > 0)
                .map(([name, shortcuts]) => ({ name, shortcuts }));
        }

        addShortcut = () => {
            const shortcutsStore = this.props.appStore.shortcutsStore;
            showShortcutDialog(
                shortcutsStore,
                this.props.appStore.groupsStore,
                {
                    name: "",
                    action: {
                        type: shortcutsStore.isScpiInstrument
                            ? "scpi-commands"
                            : "commands",
                        data: ""
                    },
                    keybinding: "",
                    groupName: "",
                    showInToolbar: true,
                    toolbarButtonPosition: 1,
                    toolbarButtonColor: DEFAULT_TOOLBAR_BUTTON_COLOR,
                    requiresConfirmation: false,
                    selected: false
                },
                shortcut => {
                    shortcutsStore.addShortcut(shortcut);
                }
            );
        };

        render() {
            const isActive =
                this.divRef.current ==
                    shortcutsToolbarRegistry.activeShortcutsToolbar &&
                !!this.divRef.current;

            // in the last group (else alone in the bar): in its last line,
            // after its last shortcut, a wrapped group is as wide as the bar
            const trailing = (
                <>
                    {this.props.appStore.shortcutsStore
                        .isAnyMissingShortcuts && (
                        <button
                            type="button"
                            className="EezStudio_Term_Link"
                            onClick={event => {
                                event.preventDefault();
                                this.props.appStore.shortcutsStore.addMissingShortcuts();
                            }}
                        >
                            Add missing shortcuts
                        </button>
                    )}
                    <Button
                        className="EezStudio_Term_AddShortcut"
                        icon="plus"
                        onClick={this.addShortcut}
                        title="Add a shortcut"
                    >
                        Shortcut
                    </Button>
                </>
            );

            const groups = this.groups;

            return (
                <div
                    ref={this.divRef}
                    className="EezStudio_Term_ShortcutBar"
                    style={this.props.style}
                    role="toolbar"
                    aria-label="Shortcuts"
                >
                    {groups.map((group, i) => (
                        <div
                            key={group.name || "-"}
                            className="EezStudio_Term_ShortcutGroup"
                            role={group.name ? "group" : undefined}
                            aria-label={group.name || undefined}
                        >
                            {group.name && (
                                <span className="EezStudio_Term_ShortcutGroupLabel">
                                    {group.name}
                                </span>
                            )}
                            {group.shortcuts.map(shortcut => (
                                <ShortcutButton
                                    key={shortcut.id}
                                    appStore={this.props.appStore}
                                    shortcut={shortcut}
                                    executeShortcut={() =>
                                        this.props.executeShortcut(shortcut)
                                    }
                                    isActive={isActive}
                                />
                            ))}
                            {i == groups.length - 1 && trailing}
                        </div>
                    ))}
                    {groups.length == 0 && trailing}
                </div>
            );
        }
    }
);
