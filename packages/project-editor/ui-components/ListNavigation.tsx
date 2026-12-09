import React from "react";
import {
    computed,
    observable,
    action,
    reaction,
    IReactionDisposer,
    IObservableValue,
    makeObservable
} from "mobx";
import { observer } from "mobx-react";

import { isArray } from "eez-studio-shared/util";
import { IconAction } from "eez-studio-ui/action";
import { SearchInput } from "eez-studio-ui/search-input";

import { getId, IEezObject } from "project-editor/core/object";
import {
    SortDirectionType,
    TreeAdapter,
    TreeObjectAdapter
} from "project-editor/core/objectAdapter";
import {
    addItem,
    canAdd,
    getAddItemName,
    IPanel,
    isPartOfNavigation
} from "project-editor/store";
import { DragAndDropManagerClass } from "project-editor/core/dd";
import { List } from "project-editor/ui-components/List";

import { ProjectContext } from "project-editor/project/context";
import classNames from "classnames";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { getExternalItems } from "project-editor/project/helper";
import {
    LIST_ADD_ICON,
    LIST_DELETE_ICON
} from "project-editor/ui-components/icons";
import type { Project } from "project-editor/project/project";

////////////////////////////////////////////////////////////////////////////////

export const SortControl = observer(
    class SortControl extends React.Component<{
        direction: SortDirectionType;
        onDirectionChanged: (direction: SortDirectionType) => void;
    }> {
        onClicked = () => {
            if (this.props.direction === "asc") {
                this.props.onDirectionChanged("desc");
            } else if (this.props.direction === "desc") {
                this.props.onDirectionChanged("none");
            } else {
                this.props.onDirectionChanged("asc");
            }
        };

        render() {
            const { direction } = this.props;

            return (
                <div
                    className={classNames(
                        "EezStudio_SortControl",
                        "sort-" + direction
                    )}
                    onClick={this.onClicked}
                ></div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const AddButton = observer(
    class AddButton extends React.Component<{
        listAdapter: TreeAdapter;
        navigationObject: IEezObject | undefined;
        onAdd: () => void;
    }> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        onAdd = async () => {
            if (this.props.navigationObject) {
                const aNewItem = await addItem(this.props.navigationObject);
                if (aNewItem) {
                    this.props.listAdapter.selectItem(
                        this.props.listAdapter.getItemFromId(getId(aNewItem))!
                    );

                    const result = ProjectEditor.getEditorComponent(
                        aNewItem,
                        undefined
                    );
                    if (result) {
                        this.context.editorsStore.openEditor(
                            result.object,
                            result.subObject
                        );
                    } else {
                        this.props.onAdd();
                    }
                }
            }
        };

        render() {
            return (
                <IconAction
                    title={`Add ${
                        this.props.navigationObject
                            ? getAddItemName(this.props.navigationObject)
                            : "Item"
                    }...`}
                    icon={LIST_ADD_ICON}
                    iconSize={16}
                    className="EezStudio_ProjectEditor_AddButton"
                    onClick={this.onAdd}
                    enabled={
                        this.props.navigationObject &&
                        canAdd(this.props.navigationObject)
                    }
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

const DeleteButton = observer(
    class DeleteButton extends React.Component<{
        listAdapter: TreeAdapter;
    }> {
        onDelete = () => {
            this.props.listAdapter.deleteSelection();
        };

        render() {
            return (
                <IconAction
                    title="Delete Selected Item"
                    icon={LIST_DELETE_ICON}
                    iconSize={16}
                    onClick={this.onDelete}
                    enabled={this.props.listAdapter.canDelete()}
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

interface ListNavigationProps {
    id: string;
    title?: string;
    navigationObject: IEezObject;
    selectedObject: IObservableValue<IEezObject | undefined>;
    onClickItem?: (item: IEezObject) => void;
    onDoubleClickItem?: (item: IEezObject) => void;
    additionalButtons?: JSX.Element[];
    onEditItem?: (itemId: string) => void;
    renderItem?: (itemId: string) => React.ReactNode;
    dragAndDropManager?: DragAndDropManagerClass;
    searchInput?: boolean;
    editable?: boolean;
    onFilesDrop?: (files: File[], filePaths: string[]) => void;
    doNotUsePropertyGrid?: boolean;
    className?: string;
    // the same collection in another project: the exported items of it in
    // the master project and all its items in the imported projects are
    // listed (read-only) after the items of navigationObject
    externalCollection?: (project: Project) => IEezObject[] | undefined;
    // or the items of other projects to list (all master colors can be used
    // in a module project)
    externalObjects?: IEezObject[];
    // optional custom tree children for items in the list (e.g. field group
    // variables expanding into their elements and fields)
    getTreeChildren?: (object: IEezObject) => IEezObject[] | undefined;
}

// Keeps the TreeObjectAdapter (and its expanded state) alive across tab
// switches and search/sort changes for lists that use getTreeChildren.
const treeObjectAdapterCache = new WeakMap<IEezObject, TreeObjectAdapter>();

export const ListNavigation = observer(
    class ListNavigation
        extends React.Component<ListNavigationProps>
        implements IPanel
    {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        sortDirection: SortDirectionType = "none";
        searchText: string = "";

        dispose: IReactionDisposer;
        disposeSelectObject: IReactionDisposer | undefined;
        disposeDeselectHidden: IReactionDisposer | undefined;

        divRef = React.createRef<HTMLDivElement>();

        constructor(props: ListNavigationProps) {
            super(props);

            this.readFromLocalStorage();

            makeObservable(this, {
                sortDirection: observable,
                searchText: observable,
                editable: computed,
                selectedObject: computed,
                onSearchChange: action.bound,
                hasTreeChildren: computed,
                listAdapter: computed,
                readFromLocalStorage: action
            });

            this.dispose = reaction(
                () => ({
                    sortDirection: this.sortDirection,
                    searchText: this.searchText
                }),
                arg => {
                    localStorage.setItem(
                        "ListNavigationSortDirection" + this.props.id,
                        arg.sortDirection
                    );
                    localStorage.setItem(
                        "ListNavigationSearchText" + this.props.id,
                        arg.searchText
                    );
                }
            );
        }

        readFromLocalStorage() {
            const sortDirectionStr = localStorage.getItem(
                "ListNavigationSortDirection" + this.props.id
            );
            if (sortDirectionStr) {
                this.sortDirection = sortDirectionStr as SortDirectionType;
            }

            this.searchText =
                localStorage.getItem(
                    "ListNavigationSearchText" + this.props.id
                ) || "";
        }

        componentDidMount() {
            this.context.navigationStore.mountPanel(this);

            if (this.props.getTreeChildren) {
                this.disposeSelectObject = reaction(
                    () => ({
                        selectedObject: this.props.selectedObject.get(),
                        listAdapter: this.listAdapter
                    }),
                    ({ selectedObject, listAdapter }) => {
                        if (selectedObject) {
                            const item = listAdapter.getItemFromId(
                                getId(selectedObject)
                            );
                            if (item) {
                                if (
                                    listAdapter.selectedObjects.length != 1 ||
                                    listAdapter.selectedObjects[0] !=
                                        selectedObject
                                ) {
                                    listAdapter.selectItems([item]);
                                }
                            } else if (listAdapter.anySelected()) {
                                listAdapter.selectItems([]);
                            }
                        } else if (listAdapter.anySelected()) {
                            listAdapter.selectItems([]);
                        }
                    },
                    { fireImmediately: true }
                );
            }

            // selected items not matching the search are deselected
            this.disposeDeselectHidden = reaction(
                () => this.searchText,
                () => this.listAdapter.deselectItemsHiddenBySearch(),
                { fireImmediately: true }
            );
        }

        componentDidUpdate() {
            this.readFromLocalStorage();
        }

        componentWillUnmount() {
            this.dispose();
            this.disposeSelectObject?.();
            this.disposeDeselectHidden?.();
            this.context.navigationStore.unmountPanel(this);
        }

        get hasTreeChildren() {
            const getTreeChildren = this.props.getTreeChildren;
            if (!getTreeChildren) {
                return false;
            }
            const navigationObject = this.props.navigationObject;
            return (
                isArray(navigationObject) &&
                navigationObject.some(
                    item => (getTreeChildren(item)?.length ?? 0) > 0
                )
            );
        }

        get listAdapter() {
            const getTreeChildren = this.props.getTreeChildren;
            const hasTreeChildren = this.hasTreeChildren;

            let rootItem: TreeObjectAdapter;
            if (getTreeChildren) {
                let cached = treeObjectAdapterCache.get(
                    this.props.navigationObject
                );
                if (!cached) {
                    cached = new TreeObjectAdapter(
                        this.props.navigationObject,
                        undefined,
                        undefined,
                        getTreeChildren
                    );
                    treeObjectAdapterCache.set(
                        this.props.navigationObject,
                        cached
                    );
                }
                rootItem = cached;
            } else {
                rootItem = new TreeObjectAdapter(this.props.navigationObject);
            }

            return new TreeAdapter(
                rootItem,
                this.props.selectedObject,
                undefined,
                hasTreeChildren ? true : undefined,
                this.sortDirection,
                hasTreeChildren ? undefined : 0,
                this.onClickItem,
                this.onDoubleClickItem,
                this.searchText,
                this.props.editable ?? true,
                undefined,
                this.props.externalObjects ??
                    getExternalItems(
                        this.context.project,
                        this.props.externalCollection
                    ),
                getTreeChildren != undefined
            );
        }

        get editable() {
            const navigationStore = this.context.navigationStore;
            return this.props.editable != false && navigationStore.editable;
        }

        onClickItem = (object: IEezObject) => {
            if (this.props.onClickItem) {
                this.props.onClickItem(object);
                return;
            }

            const result = ProjectEditor.getEditorComponent(object, undefined);
            if (result) {
                this.context.editorsStore.openEditor(
                    result.object,
                    result.subObject
                );
            }
        };

        onDoubleClickItem = (object: IEezObject) => {
            if (this.props.onDoubleClickItem) {
                this.props.onDoubleClickItem(object);
                return;
            }

            const result = ProjectEditor.getEditorComponent(object, undefined);
            if (result) {
                this.context.editorsStore.openPermanentEditor(
                    result.object,
                    result.subObject
                );
            }
        };

        // interface IPanel implementation
        get selectedObject() {
            return this.props.selectedObject.get();
        }
        get selectedObjects() {
            return this.listAdapter.selectedObjects;
        }
        canCut() {
            return this.listAdapter.canCut();
        }
        cutSelection() {
            if (this.editable) {
                this.listAdapter.cutSelection();
            }
        }
        canCopy() {
            return this.listAdapter.canCopy();
        }
        copySelection() {
            this.listAdapter.copySelection();
        }
        canPaste() {
            return this.listAdapter.canPaste();
        }
        pasteSelection() {
            if (this.editable) {
                this.listAdapter.pasteSelection();
            }
        }
        canDelete() {
            return this.listAdapter.canDelete();
        }
        deleteSelection() {
            if (this.editable) {
                this.listAdapter.deleteSelection();
            }
        }
        selectAll() {
            this.listAdapter.selectItems(
                this.listAdapter.allRows
                    .map(row => row.item)
                    .filter(item => !this.listAdapter.isExternalItem(item))
            );
        }
        onFocus = () => {
            const navigationStore = this.context.navigationStore;
            if (isPartOfNavigation(this.props.navigationObject)) {
                navigationStore.setSelectedPanel(this);
            }
        };
        doNotUsePropertyGrid() {
            if (this.props.doNotUsePropertyGrid != undefined) {
                return this.props.doNotUsePropertyGrid;
            }
            return false;
        }

        onSearchChange(event: any) {
            this.searchText = ($(event.target).val() as string).trim();
        }

        render() {
            const { onEditItem, renderItem } = this.props;

            const buttons: JSX.Element[] = [];

            if (this.props.additionalButtons) {
                buttons.push(...this.props.additionalButtons);
            }

            if (this.editable) {
                buttons.push(
                    <AddButton
                        key="add"
                        listAdapter={this.listAdapter}
                        navigationObject={this.props.navigationObject}
                        onAdd={() => {
                            const treeElement:
                                | HTMLDivElement
                                | undefined
                                | null =
                                this.divRef.current?.querySelector(
                                    ".EezStudio_Tree"
                                );
                            if (treeElement) {
                                treeElement.focus();
                            }
                        }}
                    />
                );

                buttons.push(
                    <DeleteButton key="delete" listAdapter={this.listAdapter} />
                );
            }

            return (
                <div
                    ref={this.divRef}
                    className={classNames("EezStudio_ProjectEditor_ListNavigation", this.props.className)}
                >
                    <div className="EezStudio_Title">
                        <SortControl
                            direction={this.sortDirection}
                            onDirectionChanged={action(
                                (direction: SortDirectionType) =>
                                    (this.sortDirection = direction)
                            )}
                        />
                        {(this.props.searchInput == undefined ||
                            this.props.searchInput) && (
                            <SearchInput
                                placeholder="Search"
                                searchText={this.searchText}
                                onClear={action(() => {
                                    this.searchText = "";
                                })}
                                onChange={this.onSearchChange}
                                onKeyDown={this.onSearchChange}
                            />
                        )}
                        <div className="btn-toolbar">{buttons}</div>
                    </div>
                    <List
                        listAdapter={this.listAdapter}
                        tabIndex={0}
                        onFocus={this.onFocus}
                        onEditItem={this.editable ? onEditItem : undefined}
                        renderItem={renderItem}
                        onFilesDrop={this.props.onFilesDrop}
                    />
                </div>
            );
        }
    }
);
