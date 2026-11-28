import React from "react";
import { observable, computed, action, makeObservable } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { confirm } from "eez-studio-ui/dialog-electron";
import { Table, IColumn, IRow } from "eez-studio-ui/table";

import { capitalize } from "eez-studio-shared/string";

import { IconButton, Kbd, SvgIcon } from "instrument/window/terminal/ui";
import { getScriptTypeTag, TypeTag } from "instrument/window/terminal/panels";

import { extensions } from "eez-studio-shared/extensions/extensions";

import { IShortcut, IShortcutsStore, IGroupsStore } from "shortcuts/interfaces";
import { DEFAULT_TOOLBAR_BUTTON_COLOR } from "shortcuts/toolbar-button-colors";
import { showShortcutDialog } from "shortcuts/shortcut-dialog";
import {
    SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX,
    FROM_EXTENSION_GROUP_NAME,
    SHORTCUTS_GROUP_NAME_FOR_INSTRUMENT_PREFIX
} from "shortcuts/shortcuts-store";
import { isSameShortcutFromDifferentExtension } from "./isSameShortcutFromDifferentExtension";

import { isArray } from "eez-studio-shared/util";

////////////////////////////////////////////////////////////////////////////////

const selectedShortcutId = observable.box<string>();

export function selectShortcutById(
    shortcutsStore: IShortcutsStore,
    id: string
) {
    if (selectedShortcutId) {
        const shortcut = shortcutsStore.shortcuts.get(selectedShortcutId.get());
        if (shortcut) {
            action(() => (shortcut.selected = false))();
        }
    }

    selectedShortcutId.set(id);

    if (selectedShortcutId) {
        const shortcut = shortcutsStore.shortcuts.get(selectedShortcutId.get());
        if (shortcut) {
            action(() => (shortcut.selected = true))();
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

// the shortcuts of the instrument extensions are shown (kept)
export const showExtensionShortcuts = observable.box<boolean>(
    window.localStorage.getItem("Shortcuts_showExtensionShortcuts") != "false"
);

export const setShowExtensionShortcuts = action((show: boolean) => {
    showExtensionShortcuts.set(show);
    window.localStorage.setItem(
        "Shortcuts_showExtensionShortcuts",
        show ? "true" : "false"
    );
});

////////////////////////////////////////////////////////////////////////////////

// a new shortcut through the shortcut dialog, then selected and in view
export function addShortcut(
    shortcutsStore: IShortcutsStore,
    groupsStore: IGroupsStore | undefined
) {
    showShortcutDialog(
        shortcutsStore,
        groupsStore,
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
            let id = shortcutsStore.addShortcut!(shortcut);

            selectShortcutById(shortcutsStore, id);

            setTimeout(() => {
                let element = document.querySelector(`.shortcut-${id}`);
                if (element) {
                    element.scrollIntoView({ block: "nearest" });
                }
            }, 10);
        }
    );
}

////////////////////////////////////////////////////////////////////////////////

const Keybinding = observer(
    class Keybinding extends React.Component<{ keybinding: string }, {}> {
        render() {
            if (!this.props.keybinding) {
                return null;
            }
            return this.props.keybinding
                .split("+")
                .map(part => <Kbd key={part}>{capitalize(part)}</Kbd>)
                .reduce(
                    (
                        result: JSX.Element[],
                        element: JSX.Element,
                        index: number,
                        array: JSX.Element[]
                    ) => {
                        result.push(element);

                        if (index < array.length - 1) {
                            result.push(
                                <span
                                    key={"plus" + index}
                                    className="EezStudio_Term_KbdPlus"
                                >
                                    +
                                </span>
                            );
                        }

                        return result;
                    },
                    []
                );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

class ShortcutRow implements IRow {
    constructor(
        private props: {
            shortcutsStore: IShortcutsStore;
            groupsStore?: IGroupsStore;
            shortcut: IShortcut | IShortcut[];
        }
    ) {
        makeObservable(this, {
            shortcut: computed,
            colorComponent: computed,
            actionComponent: computed,
            group: computed,
            groupComponent: computed,
            keybindingComponent: computed,
            action: computed,
            confirmationComponent: computed,
            toolbar: computed,
            toolbarComponent: computed,
            isExtensionShortcut: computed,
            actions: computed,
            className: computed
        });
    }

    get shortcut() {
        if (isArray(this.props.shortcut)) {
            return this.props.shortcut[0];
        } else {
            return this.props.shortcut;
        }
    }

    get id() {
        return this.shortcut.id;
    }

    get selected() {
        return this.shortcut.selected;
    }

    get color() {
        return this.shortcut.showInToolbar
            ? this.shortcut.toolbarButtonColor
            : "transparent";
    }

    get colorComponent() {
        return (
            <span
                className={classNames("EezStudio_Term_ShortcutStripe", {
                    off: !this.shortcut.showInToolbar
                })}
                style={
                    this.shortcut.showInToolbar
                        ? {
                              backgroundColor:
                                  this.shortcut.toolbarButtonColor ||
                                  DEFAULT_TOOLBAR_BUTTON_COLOR
                          }
                        : undefined
                }
                title={
                    this.shortcut.showInToolbar
                        ? "In the shortcut bar"
                        : "Not in the shortcut bar"
                }
            />
        );
    }

    get name() {
        return this.shortcut.name;
    }

    getExtension(shortcut: IShortcut) {
        return extensions.get(
            shortcut.groupName.substr(
                SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX.length
            )
        );
    }

    getGroupName(shortcut: IShortcut) {
        let groupName = shortcut.groupName;
        if (!groupName) {
            return "";
        }

        if (groupName.startsWith(SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX)) {
            if (
                this.props.groupsStore &&
                this.props.groupsStore.isGroupEnabled
            ) {
                return FROM_EXTENSION_GROUP_NAME;
            }
            const extension = this.getExtension(shortcut);
            if (extension) {
                return extension.displayName || extension.name;
            }
        }

        if (groupName.startsWith(SHORTCUTS_GROUP_NAME_FOR_INSTRUMENT_PREFIX)) {
            return "";
        }

        return groupName;
    }

    get group() {
        if (isArray(this.props.shortcut)) {
            return this.props.shortcut
                .map(shortcut => this.getExtension(shortcut))
                .filter(extension => !!extension)
                .map(extension => extension!.displayName || extension!.name)
                .filter((value, index, self) => self.indexOf(value) === index) // unique
                .join(",");
        } else {
            return this.getGroupName(this.props.shortcut);
        }
    }

    get groupComponent() {
        if (isArray(this.props.shortcut)) {
            return this.props.shortcut
                .map(shortcut => this.getExtension(shortcut))
                .filter(extension => !!extension)
                .filter((value, index, self) => self.indexOf(value) === index) // unique
                .map(extension => (
                    <div key={extension!.id}>
                        {extension!.displayName || extension!.name}
                    </div>
                ));
        } else {
            return this.getGroupName(this.props.shortcut);
        }
    }

    get keybinding() {
        return this.shortcut.keybinding || "";
    }

    get keybindingComponent() {
        return <Keybinding keybinding={this.shortcut.keybinding} />;
    }

    get action() {
        return this.shortcut.action.type === "scpi-commands"
            ? "SCPI"
            : this.shortcut.action.type === "commands"
            ? "Commands"
            : this.shortcut.action.type === "javascript"
            ? "JavaScript"
            : "MicroPython";
    }

    get confirmation() {
        return this.shortcut.requiresConfirmation ? 1 : 0;
    }

    get actionComponent() {
        return <TypeTag {...getScriptTypeTag(this.shortcut.action.type)} />;
    }

    get confirmationComponent() {
        return (
            this.shortcut.requiresConfirmation && (
                <SvgIcon icon="check" className="EezStudio_Term_CellCheck" />
            )
        );
    }

    get toolbar() {
        return this.shortcut.showInToolbar ? 1 : 0;
    }

    get toolbarComponent() {
        return (
            this.shortcut.showInToolbar && (
                <SvgIcon icon="check" className="EezStudio_Term_CellCheck" />
            )
        );
    }

    get toolbarPosition() {
        return this.shortcut.toolbarButtonPosition;
    }

    get isExtensionShortcut() {
        if (isArray(this.props.shortcut)) {
            return true;
        } else {
            return (
                !!this.shortcut.groupName &&
                this.shortcut.groupName.startsWith(
                    SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX
                )
            );
        }
    }

    get actions() {
        return (
            this.props.shortcutsStore.addShortcut && (
                <div className="EezStudio_Term_RowActions">
                    <IconButton
                        icon="edit"
                        compact
                        label="Edit shortcut"
                        onClick={event => {
                            event.stopPropagation();
                            showShortcutDialog(
                                this.props.shortcutsStore,
                                this.props.groupsStore,
                                this.shortcut,
                                shortcut => {
                                    this.props.shortcutsStore.updateShortcut!(
                                        shortcut
                                    );
                                }
                            );
                        }}
                    />
                    <IconButton
                        icon="trash"
                        compact
                        tone="danger"
                        label="Delete shortcut"
                        onClick={event => {
                            event.stopPropagation();
                            confirm(
                                `Delete the shortcut "${this.shortcut.name}"?`,
                                undefined,
                                () => {
                                    this.props.shortcutsStore.deleteShortcut!(
                                        this.shortcut
                                    );
                                }
                            );
                        }}
                    />
                </div>
            )
        );
    }

    get className() {
        return classNames(`shortcut-${this.id}`, {
            selected: this.props.shortcutsStore.addShortcut && this.selected
        });
    }

    onClick = () => {
        if (this.props.shortcutsStore.addShortcut) {
            selectShortcutById(this.props.shortcutsStore, this.id);
        }
    };

    onDoubleClick = () => {
        if (this.props.shortcutsStore.addShortcut) {
            showShortcutDialog(
                this.props.shortcutsStore,
                this.props.groupsStore,
                this.shortcut,
                shortcut => {
                    this.props.shortcutsStore.updateShortcut!(shortcut);
                }
            );
        }
    };
}

export const Shortcuts = observer(
    class Shortcuts extends React.Component<
        {
            shortcutsStore: IShortcutsStore;
            groupsStore?: IGroupsStore;
            // only the shortcuts with this in the name, group or action
            filter?: string;
        },
        {}
    > {
        constructor(props: {
            shortcutsStore: IShortcutsStore;
            groupsStore?: IGroupsStore;
        }) {
            super(props);

            makeObservable(this, {
                columns: computed,
                rows: computed
            });
        }

        get columns() {
            let result: IColumn[] = [];

            result.push({
                name: "color",
                title: "",
                sortEnabled: true
            });
            result.push({
                name: "name",
                title: "Name",
                sortEnabled: true
            });

            if (this.props.groupsStore) {
                result.push({
                    name: "group",
                    title: showExtensionShortcuts.get()
                        ? "Group / Extension"
                        : "Group",
                    sortEnabled: true
                });
            }

            result.push({
                name: "keybinding",
                title: "Keybinding",
                sortEnabled: true
            });
            result.push({
                name: "action",
                title: "Action",
                sortEnabled: true
            });
            result.push({
                name: "confirmation",
                title: "Confirmation",
                sortEnabled: true
            });
            result.push({
                name: "toolbar",
                title: "In shortcut bar",
                sortEnabled: true
            });
            result.push({
                name: "toolbarPosition",
                title: "Bar position",
                sortEnabled: true
            });

            if (this.props.shortcutsStore.addShortcut) {
                result.push({
                    name: "actions",
                    title: "",
                    sortEnabled: false
                });
            }

            return result;
        }

        get rows() {
            let result: (IShortcut | IShortcut[])[] = [];

            const filter = (this.props.filter ?? "").trim().toLowerCase();

            const sorted = Array.from(
                this.props.shortcutsStore.shortcuts.values()
            )
                .filter(
                    shortcut =>
                        !filter ||
                        shortcut.name.toLowerCase().indexOf(filter) != -1 ||
                        String(shortcut.action.data ?? "")
                            .toLowerCase()
                            .indexOf(filter) != -1 ||
                        shortcut.groupName.toLowerCase().indexOf(filter) != -1
                )
                .filter(
                    shortcut =>
                        !this.props.groupsStore ||
                        showExtensionShortcuts.get() ||
                        !shortcut.groupName.startsWith(
                            SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX
                        )
                )
                .sort((s1, s2) => {
                    let name1 = s1.name.toLocaleLowerCase();
                    let name2 = s2.name.toLocaleLowerCase();
                    return name1 < name2 ? -1 : name1 > name2 ? 1 : 0;
                });

            if (this.props.groupsStore) {
                // combine duplicate shortcuts
                for (let i = 0; i < sorted.length; i++) {
                    let j;
                    for (j = i; j + 1 < sorted.length; j++) {
                        if (
                            !isSameShortcutFromDifferentExtension(
                                sorted[i],
                                sorted[j + 1]
                            )
                        ) {
                            break;
                        }
                    }
                    if (j > i) {
                        let shortcuts: IShortcut[] = [];
                        for (let k = i; k <= j; k++) {
                            shortcuts.push(sorted[k]);
                        }
                        result.push(shortcuts);
                        i = j;
                    } else {
                        result.push(sorted[i]);
                    }
                }
            } else {
                result = sorted;
            }

            return result.map(
                shortcut =>
                    new ShortcutRow({
                        shortcutsStore: this.props.shortcutsStore,
                        groupsStore: this.props.groupsStore,
                        shortcut
                    })
            );
        }

        render() {
            return (
                <Table
                    className="EezStudio_ShortcutsTable"
                    persistId="shortcuts/shortcuts"
                    columns={this.columns}
                    rows={this.rows}
                    defaultSortColumn="name"
                />
            );
        }
    }
);
