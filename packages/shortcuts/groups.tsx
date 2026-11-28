import React from "react";
import {
    observable,
    computed,
    action,
    runInAction,
    makeObservable
} from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";
import { countBy } from "lodash-es";

import { showDialog } from "eez-studio-ui/dialog";
import { confirm } from "eez-studio-ui/dialog-electron";
import { Table, IColumn, IRow } from "eez-studio-ui/table";

import { IGroup, IGroupsStore, IShortcutsStore } from "shortcuts/interfaces";
import { GroupDialog } from "shortcuts/group-dialog";
import { SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX } from "shortcuts/shortcuts-store";

import { IconButton } from "instrument/window/terminal/ui";

////////////////////////////////////////////////////////////////////////////////

const selectedGroupId = observable.box<string>();

////////////////////////////////////////////////////////////////////////////////

// a new group through the group dialog, then selected and in view
export function addGroup(groupsStore: IGroupsStore) {
    showDialog(
        <GroupDialog
            groupsStore={groupsStore}
            group={{
                id: "",
                name: ""
            }}
            callback={(group: IGroup) => {
                let groupId = groupsStore.addGroup(group);

                runInAction(() => selectedGroupId.set(groupId));

                setTimeout(() => {
                    let element = document.querySelector(`.group-${groupId}`);
                    if (element) {
                        element.scrollIntoView({ block: "nearest" });
                    }
                }, 10);
            }}
        />
    );
}

////////////////////////////////////////////////////////////////////////////////

class GroupRow implements IRow {
    constructor(
        private props: {
            groupsStore: IGroupsStore;
            group: IGroup;
            numShortcuts: number;
        }
    ) {
        makeObservable(this, {
            selected: computed,
            isGroupEnabledComponent: computed,
            actions: computed,
            className: computed,
            selectGroup: action
        });
    }

    get id() {
        return this.props.group.id;
    }

    get selected() {
        return selectedGroupId.get() === this.id;
    }

    get isGroupEnabled() {
        return this.props.groupsStore.isGroupEnabled ? 1 : 0;
    }

    get isGroupEnabledComponent() {
        return (
            this.props.groupsStore.isGroupEnabled && (
                <input
                    type="checkbox"
                    className="form-check-input"
                    aria-label="The shortcuts of the group in this instrument"
                    checked={
                        this.props.groupsStore.isGroupEnabled &&
                        this.props.groupsStore.isGroupEnabled(this.props.group)
                    }
                    onChange={event =>
                        this.props.groupsStore.enableGroup!(
                            this.props.group,
                            event.target.checked
                        )
                    }
                />
            )
        );
    }

    get name() {
        return this.props.group.name;
    }

    get numShortcuts() {
        return this.props.numShortcuts;
    }

    get actions() {
        return (
            <div className="EezStudio_Term_RowActions">
                <IconButton
                    icon="edit"
                    compact
                    label="Edit group"
                    onClick={event => {
                        event.stopPropagation();
                        this.editGroup();
                    }}
                />
                <IconButton
                    icon="trash"
                    compact
                    tone="danger"
                    label="Delete group"
                    onClick={event => {
                        event.stopPropagation();
                        this.deleteGroup();
                    }}
                />
            </div>
        );
    }

    get className() {
        return classNames(`group-${this.id}`, {
            selected: this.selected
        });
    }

    selectGroup() {
        selectedGroupId.set(this.id);
    }

    editGroup = () => {
        showDialog(
            <GroupDialog
                groupsStore={this.props.groupsStore}
                group={this.props.group}
                callback={(group: IGroup) => {
                    this.props.groupsStore.updateGroup(group);
                }}
            />
        );
    };

    deleteGroup = () => {
        confirm(
            "Are you sure?",
            this.props.numShortcuts > 0
                ? "This will delete all the shortcuts belonging to this group!"
                : undefined,
            () => {
                this.props.groupsStore.deleteGroup(this.props.group);
            }
        );
    };

    onClick = () => {
        this.selectGroup();
    };

    onDoubleClick = () => {
        this.editGroup();
    };
}

class ExtensionGroupRow implements IRow {
    constructor(public numShortcuts: number) {
        makeObservable(this, {
            selected: computed,
            isGroupEnabledComponent: computed,
            className: computed,
            selectGroup: action
        });
    }

    get id() {
        return "__extensions__";
    }

    get selected() {
        return selectedGroupId.get() === this.id;
    }

    get isGroupEnabled() {
        return 1;
    }

    get isGroupEnabledComponent() {
        return (
            <input
                type="checkbox"
                className="form-check-input"
                checked={true}
                disabled={true}
            />
        );
    }

    get name() {
        return "Extension shortcuts";
    }

    get actions() {
        return null;
    }

    get className() {
        return classNames(`group-${this.id}`, {
            selected: this.selected
        });
    }

    selectGroup() {
        selectedGroupId.set(this.id);
    }

    onClick = () => {
        this.selectGroup();
    };
}

////////////////////////////////////////////////////////////////////////////////

export const Groups = observer(
    class Groups extends React.Component<{
        groupsStore: IGroupsStore;
        shortcutsStore: IShortcutsStore;
        // only the groups with this in the name
        filter?: string;
    }> {
        constructor(props: {
            groupsStore: IGroupsStore;
            shortcutsStore: IShortcutsStore;
        }) {
            super(props);

            makeObservable(this, {
                columns: computed,
                numShortcuts: computed,
                rows: computed
            });
        }

        get columns() {
            let result: IColumn[] = [];

            if (this.props.groupsStore.isGroupEnabled) {
                result.push({
                    name: "isGroupEnabled",
                    title: "",
                    sortEnabled: true
                });
            }

            result.push({
                name: "name",
                title: "Name",
                sortEnabled: true
            });
            result.push({
                name: "numShortcuts",
                title: "Shortcuts",
                sortEnabled: true
            });
            result.push({
                name: "actions",
                title: "",
                sortEnabled: false
            });

            return result;
        }

        get numShortcuts() {
            return countBy(
                Array.from(this.props.shortcutsStore.shortcuts.values()),
                shortcut => shortcut.groupName
            );
        }

        get numExtensionShortcuts() {
            return [...this.props.shortcutsStore.shortcuts.values()].filter(
                shortcut =>
                    shortcut.groupName.startsWith(
                        SHORTCUTS_GROUP_NAME_FOR_EXTENSION_PREFIX
                    )
            ).length;
        }

        get rows() {
            const filter = (this.props.filter ?? "").trim().toLowerCase();
            const matches = (name: string) =>
                !filter || name.toLowerCase().indexOf(filter) != -1;
            return [
                ...(matches("Extension shortcuts")
                    ? [new ExtensionGroupRow(this.numExtensionShortcuts)]
                    : []),
                ...Array.from(this.props.groupsStore.groups.values())
                    .filter(group => matches(group.name))
                    .map(
                        group =>
                            new GroupRow({
                                groupsStore: this.props.groupsStore,
                                group,
                                numShortcuts: this.numShortcuts[group.name] || 0
                            })
                    )
            ];
        }

        render() {
            return (
                <Table
                    className="EezStudio_GroupsTable"
                    persistId="shortcuts/groups"
                    columns={this.columns}
                    rows={this.rows}
                    defaultSortColumn="name"
                />
            );
        }
    }
);
