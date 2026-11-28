// The shortcuts and the groups of shortcuts in a panel of the Terminal
// design: a switch between them, a search field, the extension shortcuts
// shown or not and the button to add one; used by the instrument window and
// the Home.

import React from "react";
import { action, IObservableValue, makeObservable, observable } from "mobx";
import { observer } from "mobx-react";

import type { IGroupsStore, IShortcutsStore } from "shortcuts/interfaces";
import {
    addShortcut,
    setShowExtensionShortcuts,
    Shortcuts,
    showExtensionShortcuts
} from "shortcuts/shortcuts";
import { addGroup, Groups } from "shortcuts/groups";

import { Button, SegmentedControl } from "instrument/window/terminal/ui";
import { ListSearch } from "instrument/window/terminal/panels";

export const ShortcutsPanel = observer(
    class ShortcutsPanel extends React.Component<{
        shortcutsStore: IShortcutsStore;
        groupsStore: IGroupsStore;
        // true: the shortcuts, false: the groups
        shortcutsOrGroups: IObservableValue<boolean>;
    }> {
        filter = "";

        constructor(props: any) {
            super(props);
            makeObservable(this, { filter: observable });
        }

        render() {
            const { shortcutsStore, groupsStore, shortcutsOrGroups } =
                this.props;
            const showShortcuts = shortcutsOrGroups.get();

            return (
                <section
                    className="EezStudio_Term_Panel EezStudio_Term_TablePanel"
                    aria-label={showShortcuts ? "Shortcuts" : "Groups"}
                >
                    <div className="EezStudio_Term_PanelHeader">
                        <SegmentedControl
                            items={[
                                { key: "shortcuts", label: "Shortcuts" },
                                { key: "groups", label: "Groups" }
                            ]}
                            value={showShortcuts ? "shortcuts" : "groups"}
                            onChange={action(key => {
                                shortcutsOrGroups.set(key == "shortcuts");
                                this.filter = "";
                            })}
                            mode="tabs"
                            ariaLabel="Shortcuts or groups"
                        />
                        <div className="EezStudio_Term_PanelHeaderSearch">
                            <ListSearch
                                value={this.filter}
                                onChange={action(
                                    value => (this.filter = value)
                                )}
                                placeholder={
                                    showShortcuts
                                        ? "Find shortcut"
                                        : "Find group"
                                }
                            />
                        </div>
                        {showShortcuts && (
                            <label className="EezStudio_Term_Check">
                                <input
                                    type="checkbox"
                                    className="form-check-input"
                                    checked={showExtensionShortcuts.get()}
                                    onChange={event =>
                                        setShowExtensionShortcuts(
                                            event.target.checked
                                        )
                                    }
                                />
                                Show extension shortcuts
                            </label>
                        )}
                        {showShortcuts ? (
                            shortcutsStore.addShortcut && (
                                <Button
                                    primary
                                    icon="plus"
                                    className="EezStudio_Term_PushRight"
                                    title="Add a shortcut"
                                    onClick={() =>
                                        addShortcut(shortcutsStore, groupsStore)
                                    }
                                >
                                    Shortcut
                                </Button>
                            )
                        ) : (
                            <Button
                                primary
                                icon="plus"
                                className="EezStudio_Term_PushRight"
                                title="Add a group of shortcuts"
                                onClick={() => addGroup(groupsStore)}
                            >
                                Group
                            </Button>
                        )}
                    </div>
                    <div className="EezStudio_Term_TableWrap" tabIndex={0}>
                        {showShortcuts ? (
                            <Shortcuts
                                shortcutsStore={shortcutsStore}
                                groupsStore={groupsStore}
                                filter={this.filter}
                            />
                        ) : (
                            <Groups
                                shortcutsStore={shortcutsStore}
                                groupsStore={groupsStore}
                                filter={this.filter}
                            />
                        )}
                    </div>
                </section>
            );
        }
    }
);
