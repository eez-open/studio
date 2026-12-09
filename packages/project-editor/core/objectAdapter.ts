import {
    observable,
    action,
    computed,
    runInAction,
    IObservableValue,
    makeObservable,
    toJS
} from "mobx";
import { map, find, each, pickBy } from "lodash-es";

import { stringCompare } from "eez-studio-shared/string";
import { Point, Rect } from "eez-studio-shared/geometry";

import {
    getProperty,
    IEezObject,
    PropertyType,
    isAncestor,
    isPropertyEnumerable,
    PropertyInfo,
    getParent,
    getId,
    EezObject,
    setKey,
    getKey
} from "project-editor/core/object";
import { isObjectMatchingSearchText } from "project-editor/core/tags";

import {
    canDuplicate,
    canCut,
    canCopy,
    canDelete,
    extendContextMenu,
    cutItem,
    pasteItem,
    deleteItems,
    canContainChildren,
    getProjectStore,
    copyProjectEditorDataToClipboard,
    setClipboardData,
    objectToClipboardData,
    findPastePlaceInside,
    objectToString,
    isShowOnlyChildrenInTree,
    isArrayElement,
    isObjectInstanceOf,
    getClassInfo,
    getLabel,
    createObject,
    getClass,
    canAdd,
    addItem,
    isObjectReferencable,
    canContain,
    getProjectEditorDataFromClipboard,
    getAddItemName
} from "project-editor/store";

import { DragAndDropManager } from "project-editor/core/dd";

import type { IResizeHandler } from "project-editor/flow/flow-interfaces";
import { onAfterPaste } from "project-editor/core/util";
import {
    insertObjectAfter,
    insertObjectBefore
} from "project-editor/store/commands";
import { ProjectEditor } from "project-editor/project-editor-interface";

import { isArray } from "eez-studio-shared/util";
import { popupMenu, type IMenuItem } from "project-editor/core/menu";

////////////////////////////////////////////////////////////////////////////////

type TreeObjectAdapterTransformer = (
    object: IEezObject,
    expanded?: boolean
) => TreeObjectAdapter;

export class TreeObjectAdapter {
    protected transformer: TreeObjectAdapterTransformer;

    selected: boolean;
    expanded: boolean;

    constructor(
        public object: IEezObject,
        transformer?: TreeObjectAdapterTransformer,
        expanded?: boolean,
        private getCustomChildren?: (
            object: IEezObject
        ) => IEezObject[] | undefined
    ) {
        this.expanded = expanded ?? false;

        makeObservable(this, {
            selected: observable,
            expanded: observable,
            children: computed,
            rect: computed,
            selectedItems: computed,
            selectedObject: computed,
            selectedObjects: computed,
            selectItem: action,
            deselectItem: action,
            selectItems: action,
            selectObjects: action,
            selectObject: action,
            toggleSelected: action,
            toggleExpanded: action,
            loadState: action,
            objectIdMap: computed
        });

        if (transformer) {
            this.transformer = transformer;
        } else {
            // The adapters of the descendants (they keep the selected and
            // expanded state of the tree items) live as long as this adapter
            // and their objects. They were kept with a keepAlive children, but
            // a keepAlive computed value stays subscribed to the objects it has
            // read, so an adapter (and all its descendants) was never released.
            const adapters = new WeakMap<IEezObject, TreeObjectAdapter>();
            this.transformer = (
                object: IEezObject,
                childExpanded?: boolean
            ) => {
                let adapter = adapters.get(object);
                if (!adapter) {
                    adapter = new TreeObjectAdapter(
                        object,
                        this.transformer,
                        childExpanded ?? expanded,
                        this.getCustomChildren
                    );
                    adapters.set(object, adapter);
                }
                return adapter;
            };
        }
    }

    get id() {
        return getId(this.object);
    }

    get children() {
        if (this.getCustomChildren) {
            const customChildren = this.getCustomChildren(this.object);
            if (customChildren) {
                return customChildren.map(child => this.transformer(child));
            }
        }

        if (isArray(this.object)) {
            return this.object.map(child => this.transformer(child));
        }

        let properties = getClassInfo(this.object).properties.filter(
            propertyInfo =>
                (propertyInfo.type === PropertyType.Object ||
                    propertyInfo.type === PropertyType.Array) &&
                isPropertyEnumerable(this.object, propertyInfo) &&
                getProperty(this.object, propertyInfo.name)
        );

        if (
            properties.every(
                propertyInfo =>
                    propertyInfo.type === PropertyType.Array &&
                    !(propertyInfo.showOnlyChildrenInTree === false)
            )
        ) {
            return properties.reduce((children, propertyInfo) => {
                const childObject = getProperty(this.object, propertyInfo.name);

                return children.concat(
                    (childObject as IEezObject[]).map(child =>
                        this.transformer(child)
                    )
                );
            }, [] as TreeObjectAdapter[]);
        }

        return properties.reduce(
            (children, propertyInfo) => {
                const childObject = getProperty(this.object, propertyInfo.name);

                if (isArray(childObject)) {
                    children[propertyInfo.name] = this.transformer(
                        childObject,
                        this.expanded
                    );
                } else {
                    children[propertyInfo.name] = this.transformer(childObject);
                }

                return children;
            },
            {} as {
                [key: string]: TreeObjectAdapter;
            }
        );
    }

    get rect() {
        const classInfo = getClassInfo(this.object);
        if (classInfo.getRect) {
            return classInfo.getRect(this.object);
        }
        return {
            left: 0,
            top: 0,
            width: 0,
            height: 0
        };
    }

    set rect(value: Rect) {
        const classInfo = getClassInfo(this.object);
        if (classInfo.setRect) {
            classInfo.setRect(this.object, value);
        }
    }

    get isMoveable() {
        const classInfo = getClassInfo(this.object);
        if (classInfo.isMoveable) {
            return classInfo.isMoveable(this.object);
        }
        return false;
    }

    get isSelectable() {
        const classInfo = getClassInfo(this.object);
        if (classInfo.isSelectable) {
            return classInfo.isSelectable(this.object);
        }
        return false;
    }

    get showSelectedObjectsParent() {
        const classInfo = getClassInfo(this.object);
        if (classInfo.showSelectedObjectsParent) {
            return classInfo.showSelectedObjectsParent(this.object);
        }
        return false;
    }

    getResizeHandlers(): IResizeHandler[] | undefined | false {
        const classInfo = getClassInfo(this.object);
        if (classInfo.getResizeHandlers) {
            return classInfo.getResizeHandlers(this.object);
        }
        return undefined;
    }

    open() {
        const classInfo = getClassInfo(this.object);
        if (classInfo.open) {
            classInfo.open(this.object);
        }
        return undefined;
    }

    get selectedItems(): TreeObjectAdapter[] {
        let items: TreeObjectAdapter[] = [];

        if (this.selected) {
            items.push(this);
        }

        each(this.children, (item: any) => {
            items.push(...item.selectedItems);
        });

        return items;
    }

    get selectedObject() {
        if (this.selectedItems.length == 1) {
            return this.selectedItems[0].object;
        }
        return undefined;
    }

    get selectedObjects() {
        return this.selectedItems.map(item => item.object);
    }

    selectItem(item: TreeObjectAdapter) {
        item.selected = true;

        for (
            let parent = this.getParent(item);
            parent;
            parent = this.getParent(parent)
        ) {
            parent.expanded = true;
        }
    }

    deselectItem(item: TreeObjectAdapter) {
        item.selected = false;
    }

    selectItems(items: TreeObjectAdapter[]) {
        // deselect previously selected items
        this.selectedItems.forEach(item => (item.selected = false));

        // select items
        items.forEach(item => this.selectItem(item));
    }

    selectObjects(objects: IEezObject[]) {
        const items: TreeObjectAdapter[] = [];
        for (const object of objects) {
            const item = this.getAncestorObjectAdapter(object);
            if (item) {
                items.push(item);
            }
        }
        this.selectItems(items);
    }

    selectObject(object: IEezObject) {
        let objectAdapter = this.getAncestorObjectAdapter(object);
        if (objectAdapter) {
            this.selectItems([objectAdapter]);
        } else {
            this.selectItems([]);
        }
    }

    toggleSelected(item: TreeObjectAdapter) {
        if (item.selected) {
            item.selected = false;
        } else {
            this.selectItem(item);
        }
    }

    toggleExpanded() {
        this.expanded = !this.expanded;
    }

    loadState(state: any) {
        function loadState(treeObjectAdapter: TreeObjectAdapter, state: any) {
            if (!state) {
                return;
            }

            treeObjectAdapter.expanded = true;
            treeObjectAdapter.selected = state.$selected;

            each(state, (value: any, key: any) => {
                if (typeof key == "string" && key.startsWith("$")) {
                    return;
                }

                let child = (treeObjectAdapter.children as any)[key];
                if (child) {
                    loadState(child, value);
                }
            });
        }

        loadState(this, state);
    }

    saveState() {
        function saveState(treeObjectAdapter: TreeObjectAdapter) {
            let state: any = {};

            if (treeObjectAdapter.selected) {
                state.$selected = true;
            }

            if (treeObjectAdapter.expanded) {
                each(
                    pickBy(
                        treeObjectAdapter.children,
                        (childItem: TreeObjectAdapter) =>
                            childItem.selected || childItem.expanded
                    ),
                    (childItem: any, i: any) => {
                        state[i] = saveState(childItem);
                    }
                );
            }

            return state;
        }

        return saveState(this);
    }

    get objectIdMap() {
        const map = new Map<string, TreeObjectAdapter>();

        function makeMap(objectAdapter: TreeObjectAdapter) {
            map.set(getId(objectAdapter.object), objectAdapter);
            each(objectAdapter.children, makeMap);
        }

        makeMap(this);

        return map;
    }

    getObjectAdapter(
        objectAdapterOrObjectOrObjectId: IEezObject | string
    ): TreeObjectAdapter | undefined {
        if (typeof objectAdapterOrObjectOrObjectId === "string") {
            return this.objectIdMap.get(objectAdapterOrObjectOrObjectId);
        }
        return this.objectIdMap.get(getId(objectAdapterOrObjectOrObjectId));
    }

    getAncestorObjectAdapter(object: IEezObject) {
        if (!isAncestor(object, this.object)) {
            return undefined;
        }

        let objectAdapter: TreeObjectAdapter = this;
        while (true) {
            let childObjectAdapter = find(
                objectAdapter.children,
                (treeObjectAdpterChild: any) => {
                    let child: TreeObjectAdapter = treeObjectAdpterChild;
                    return isAncestor(object, child.object);
                }
            );
            if (!childObjectAdapter) {
                return objectAdapter;
            }
            objectAdapter = childObjectAdapter as any;
        }
    }

    getParent(item: TreeObjectAdapter) {
        for (
            let parent = getParent(item.object);
            parent;
            parent = getParent(parent)
        ) {
            let parentObjectAdapter = this.getObjectAdapter(parent);
            if (parentObjectAdapter) {
                return parentObjectAdapter;
            }
        }
        return undefined;
    }

    canDuplicate() {
        return (
            this.selectedItems.length > 0 &&
            this.selectedItems.every(item => canDuplicate(item.object))
        );
    }

    canCut() {
        return (
            this.selectedItems.length > 0 &&
            this.selectedItems.every(item => canCut(item.object))
        );
    }

    duplicateSelection() {
        if (this.canDuplicate()) {
            this.copySelection();
            this.pasteSelection();
        }
    }

    cutSelection() {
        if (this.canCut()) {
            let objects = this.selectedItems.map(
                item => item.object as EezObject
            );
            if (objects.length == 1) {
                cutItem(objects[0]);
            } else {
                let cliboardText = getProjectStore(
                    this.object
                ).objectsToClipboardData(objects);

                deleteItems(objects, () => {
                    copyProjectEditorDataToClipboard(cliboardText);
                });
            }
        }
    }

    canCopy() {
        return (
            this.selectedItems.length > 0 &&
            this.selectedItems.every(item => canCopy(item.object))
        );
    }

    copySelection() {
        if (this.canCopy()) {
            let objects = this.selectedItems.map(
                item => item.object as EezObject
            );
            copyProjectEditorDataToClipboard(
                getProjectStore(this.object).objectsToClipboardData(objects)
            );
        }
    }

    canPaste() {
        return (
            getProjectEditorDataFromClipboard(
                ProjectEditor.getProjectStore(this.object)
            ) != undefined
        );
    }

    pasteSelection() {
        if (this.canPaste()) {
            let newObject;

            let fromObject;
            if (this.selectedItems.length == 0) {
                fromObject = this.object;
            } else {
                fromObject = this.selectedItems[0].object;
            }

            newObject = pasteItem(fromObject);
            if (newObject) {
                onAfterPaste(newObject, fromObject);
                if (isArray(newObject)) {
                    this.selectObjects(newObject);
                } else {
                    this.selectObject(newObject);
                }
            }
        }
    }

    canDelete() {
        return (
            this.selectedItems.length > 0 &&
            this.selectedItems.every(item => canDelete(item.object))
        );
    }

    deleteSelection() {
        if (this.canDelete()) {
            let objects = this.selectedItems.map(item => item.object);
            this.selectItems([]);
            deleteItems(objects);
        }
    }

    createSelectionContextMenu(
        actions?: {
            add?: boolean;
            pasteSelection?: () => void;
            duplicateSelection?: () => void;
            atPoint?: Point;
        },
        editable?: boolean,
        additionalMenuItems?: IMenuItem[]
    ) {
        let menuItems: IMenuItem[] = [];

        if (editable == undefined) {
            editable = true;
        }

        const selectedObject = (() => {
            let selectedObjects = this.selectedObjects;
            if (selectedObjects.length > 0) {
                let i: number;
                for (i = 1; i < selectedObjects.length; i++) {
                    if (
                        getParent(selectedObjects[i]) !==
                        getParent(selectedObjects[0])
                    ) {
                        break;
                    }
                }
                if (i == selectedObjects.length) {
                    return selectedObjects[0];
                }
            }
            return undefined;
        })();

        let parentObject: IEezObject | undefined;
        if (selectedObject) {
            parentObject = getParent(selectedObject);
        } else {
            parentObject = this.object;
        }

        if (
            editable &&
            parentObject &&
            !(parentObject instanceof ProjectEditor.FlowClass) &&
            canAdd(parentObject) &&
            !(actions?.add === false)
        ) {
            menuItems.push({
                label: `Add ${getAddItemName(parentObject)}...`,
                click: async () => {
                    const aNewObject = await addItem(parentObject!);
                    if (aNewObject) {
                        ProjectEditor.navigateTo(aNewObject);
                    }
                }
            });
        }

        if (
            editable &&
            !(selectedObject instanceof ProjectEditor.ConnectionLineClass) &&
            this.canDuplicate()
        ) {
            menuItems.push({
                label: "Duplicate",
                click: () => {
                    if (actions?.duplicateSelection) {
                        actions.duplicateSelection();
                    } else {
                        this.duplicateSelection();
                    }
                }
            });
        }

        if (
            selectedObject &&
            isArrayElement(selectedObject) &&
            isObjectReferencable(selectedObject)
        ) {
            if (menuItems.length > 0) {
                menuItems.push({
                    type: "separator"
                });
            }

            menuItems.push({
                label: "Find All References",
                click: () => {
                    ProjectEditor.getProjectStore(
                        selectedObject
                    ).findAllReferences(selectedObject);
                }
            });
        }

        let clipboardMenuItems: IMenuItem[] = [];

        if (
            editable &&
            !(selectedObject instanceof ProjectEditor.ConnectionLineClass) &&
            this.canCut()
        ) {
            clipboardMenuItems.push({
                label: "Cut",
                click: () => {
                    this.cutSelection();
                }
            });
        }

        if (
            editable &&
            !(selectedObject instanceof ProjectEditor.ConnectionLineClass) &&
            this.canCopy()
        ) {
            clipboardMenuItems.push({
                label: "Copy",
                click: () => {
                    this.copySelection();
                }
            });
        }

        if (
            editable &&
            !(selectedObject instanceof ProjectEditor.ConnectionLineClass) &&
            this.canPaste()
        ) {
            clipboardMenuItems.push({
                label: "Paste",
                click: () => {
                    if (actions?.pasteSelection) {
                        actions.pasteSelection();
                    } else {
                        const projectStore = getProjectStore(this.object);
                        projectStore.paste();
                    }
                }
            });
        }

        if (clipboardMenuItems.length > 0) {
            if (menuItems.length > 0) {
                menuItems.push({
                    type: "separator"
                });
            }
            menuItems = menuItems.concat(clipboardMenuItems);
        }

        if (editable && this.canDelete()) {
            if (menuItems.length > 0) {
                menuItems.push({
                    type: "separator"
                });
            }

            menuItems.push({
                label: "Delete",
                click: () => {
                    this.deleteSelection();
                }
            });
        }

        if (selectedObject) {
            extendContextMenu(
                this,
                selectedObject,
                this.selectedObjects,
                menuItems,
                editable
            );
        }

        if (additionalMenuItems) {
            if (menuItems.length > 0) {
                menuItems.push({
                    type: "separator"
                });
            }
            menuItems = menuItems.concat(additionalMenuItems);
        }

        // Add Action
        // Add Widget
        if (
            editable &&
            ProjectEditor.getFlow(
                selectedObject || parentObject
            ) &&
            getKey(parentObject) != "localVariables" &&
            getKey(parentObject) != "actions" &&
            getKey(parentObject) != "userPages" &&
            getKey(parentObject) != "userWidgets"
        ) {
            ProjectEditor.newComponentMenuItem(
                selectedObject || parentObject,
                menuItems,
                actions?.atPoint
            );
        }

        // Properties dialog is used instead of the Properties panel
        if (editable && ProjectEditor.isPropertiesDialogUsed()) {
            const propertiesObjects = ProjectEditor.getPropertiesDialogObjects(
                this.selectedObjects
            );
            if (propertiesObjects.length > 0) {
                if (menuItems.length > 0 && menuItems[0].type != "separator") {
                    menuItems.unshift({
                        type: "separator"
                    });
                }
                menuItems.unshift({
                    label: "Edit Properties...",
                    click: () => {
                        ProjectEditor.showPropertiesDialog(
                            getProjectStore(propertiesObjects[0]),
                            propertiesObjects
                        );
                    }
                });
            }
        }

        if (menuItems.length > 0) {
            // remove separator at the end
            if (menuItems[menuItems.length - 1].type == "separator") {
                menuItems.splice(menuItems.length - 1, 1);
            }

            return menuItems;
        }

        return undefined;
    }

    showSelectionContextMenu(editable: boolean) {
        let menuItems = this.createSelectionContextMenu(undefined, editable);

        if (menuItems) {
            popupMenu(menuItems);
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

export interface ITreeRow {
    item: TreeObjectAdapter;
    level: number;
    draggable: boolean;
    collapsable: boolean;
    // other items of its list are listed under it (ClassInfo.sortedTreeParent)
    hasSortedTreeChildren?: boolean;
}

export type SortDirectionType = "asc" | "desc" | "none";

// In a tree sorted by name: the items of a list that are listed under another
// item of the same list (ClassInfo.sortedTreeParent), by that item, in the
// order of the list. One level: an item stays where it is when the item it
// belongs to is itself listed under another one.
function getSortedTreeChildren(items: TreeObjectAdapter[]) {
    const children = new Map<TreeObjectAdapter, TreeObjectAdapter[]>();
    const nested = new Set<TreeObjectAdapter>();

    let itemByObject: Map<IEezObject, TreeObjectAdapter> | undefined;

    const getParentItem = (item: TreeObjectAdapter) => {
        const sortedTreeParent = getClassInfo(item.object).sortedTreeParent;
        if (!sortedTreeParent) {
            return undefined;
        }
        const parentObject = sortedTreeParent(item.object);
        if (!parentObject || parentObject == item.object) {
            return undefined;
        }
        if (!itemByObject) {
            itemByObject = new Map(items.map(item => [item.object, item]));
        }
        return itemByObject.get(parentObject);
    };

    for (const item of items) {
        const parentItem = getParentItem(item);
        if (parentItem && !getParentItem(parentItem)) {
            nested.add(item);
            let parentChildren = children.get(parentItem);
            if (!parentChildren) {
                parentChildren = [];
                children.set(parentItem, parentChildren);
            }
            parentChildren.push(item);
        }
    }

    return { children, nested };
}

// Is the group row of the external items of a list expanded, by the collection
// of the list. Collapsed by default, kept while the project is open.
const externalItemsExpandedMap = new WeakMap<
    IEezObject,
    IObservableValue<boolean>
>();

function getExternalItemsExpanded(collection: IEezObject) {
    let expanded = externalItemsExpandedMap.get(collection);
    if (!expanded) {
        expanded = observable.box(false);
        externalItemsExpandedMap.set(collection, expanded);
    }
    return expanded;
}

export enum DropPosition {
    DROP_POSITION_NONE,
    DROP_POSITION_BEFORE,
    DROP_POSITION_AFTER,
    DROP_POSITION_INSIDE
}

export class TreeAdapter {
    // Items of the master project or of the imported projects listed after
    // the items of rootItem, under one group row (read-only: they can be
    // selected, but not edited, dragged or deleted).
    externalItems: TreeObjectAdapter[];

    constructor(
        public rootItem: TreeObjectAdapter,
        protected selectedObject?: IObservableValue<IEezObject | undefined>,
        private filter?: (object: IEezObject) => boolean,
        private collapsable?: boolean,
        public sortDirection?: SortDirectionType,
        public maxLevel?: number,
        onClick?: (object: IEezObject) => void,
        onDoubleClick?: (object: IEezObject) => void,
        protected searchText?: string,
        protected editable?: boolean,
        protected hideRootItem?: boolean,
        externalObjects?: IEezObject[],
        skipInitialSelection?: boolean
    ) {
        this.onClickCallback = onClick;
        this.onDoubleClickCallback = onDoubleClick;

        this.externalItems = (externalObjects ?? []).map(
            object => new TreeObjectAdapter(object)
        );

        if (this.selectedObject && !skipInitialSelection) {
            const object = this.selectedObject.get();
            if (object) {
                const childItem = this.rootItem.getObjectAdapter(object);
                if (childItem) {
                    this.rootItem.selectItem(childItem);
                } else {
                    const externalItem = this.getExternalItem(getId(object));
                    if (externalItem) {
                        runInAction(() => (externalItem.selected = true));
                    }
                }
            }
        }
    }

    getExternalItem(id: string) {
        return this.externalItems.find(item => getId(item.object) == id);
    }

    isExternalItem(item: TreeObjectAdapter) {
        return this.externalItems.indexOf(item) != -1;
    }

    get selectedExternalItems() {
        return this.externalItems.filter(item => item.selected);
    }

    get selectedObjects() {
        return [
            ...this.rootItem.selectedObjects,
            ...this.selectedExternalItems.map(item => item.object)
        ];
    }

    onClickCallback: ((object: IEezObject) => void) | undefined;
    onDoubleClickCallback: ((object: IEezObject) => void) | undefined;

    get draggable() {
        // return (
        //     (this.sortDirection === undefined ||
        //         this.sortDirection === "none") &&
        //     !this.searchText
        // );
        return true;
    }

    // the shown rows: the rows of rootItem, then the external rows when
    // their group is expanded
    get allRows() {
        const ownRows = this.ownRows;
        if (this.externalItems.length == 0 || !this.externalItemsExpanded) {
            return ownRows;
        }
        return [...ownRows, ...this.externalRows];
    }

    // the rows of rootItem, then the external rows, also the ones in the
    // collapsed group
    get numRows() {
        return this.ownRows.length + this.externalRows.length;
    }

    get ownRows() {
        const { filter, collapsable, sortDirection, maxLevel, searchText } =
            this;

        const draggable = true;

        const sorted = sortDirection === "asc" || sortDirection === "desc";

        const children: ITreeRow[] = [];

        const getChildren = (
            item: TreeObjectAdapter,
            hideRootItem: boolean
        ): TreeObjectAdapter[] => {
            let itemChildren = map(
                item.children,
                childItem => childItem
            ) as TreeObjectAdapter[];

            itemChildren;

            if (filter) {
                itemChildren = itemChildren.filter(item => filter(item.object));
            }

            if (getClassInfo(item.object).sortChildrenInTree !== false) {
                if (sortDirection === "asc") {
                    itemChildren = itemChildren.sort((a, b) =>
                        stringCompare(getLabel(a.object), getLabel(b.object))
                    );
                } else if (sortDirection === "desc") {
                    itemChildren = itemChildren.sort((a, b) =>
                        stringCompare(getLabel(b.object), getLabel(a.object))
                    );
                }
            }

            if (itemChildren.length == 1 && hideRootItem) {
                return getChildren(itemChildren[0], false);
            }

            return itemChildren;
        };

        function enumChildren(childItems: TreeObjectAdapter[], level: number) {
            const sortedTree = sorted
                ? getSortedTreeChildren(childItems)
                : undefined;

            childItems.forEach(childItem => {
                if (sortedTree?.nested.has(childItem)) {
                    // listed under the item it belongs to
                    return;
                }

                const showOnlyChildren =
                    childItem.children.length == 1 &&
                    isArray(childItem.object) &&
                    isShowOnlyChildrenInTree(childItem.object);

                let childItems = getChildren(childItem, false);

                if (showOnlyChildren) {
                    enumChildren(childItems, level);
                } else {
                    const sortedTreeChildren =
                        sortedTree?.children.get(childItem) ?? [];

                    const row: ITreeRow = {
                        item: childItem,
                        level,
                        draggable:
                            draggable &&
                            !getClassInfo(childItem.object).notDraggable,
                        collapsable: false,
                        hasSortedTreeChildren: sortedTreeChildren.length > 0
                    };

                    const savedIndex = children.length;

                    const maxLevelReached =
                        maxLevel !== undefined && level === maxLevel;

                    if (!maxLevelReached && childItem.expanded) {
                        if (childItems.length > 0) {
                            enumChildren(childItems, level + 1);
                        }
                        if (sortedTreeChildren.length > 0) {
                            enumChildren(sortedTreeChildren, level + 1);
                        }
                    }

                    row.collapsable =
                        collapsable! &&
                        !maxLevelReached &&
                        (childItems.length > 0 ||
                            sortedTreeChildren.length > 0 ||
                            canContainChildren(childItem.object));

                    if (
                        savedIndex < children.length ||
                        !searchText ||
                        isObjectMatchingSearchText(
                            row.item.object,
                            objectToString(row.item.object),
                            searchText
                        )
                    ) {
                        children.splice(savedIndex, 0, row);
                    }
                }
            });
        }

        enumChildren(getChildren(this.rootItem, this.hideRootItem ?? false), 0);

        return children;
    }

    // the rows of the external items matching the filter and the search
    // text, shown under the group row
    get externalRows() {
        const { filter, sortDirection, searchText } = this;

        const children: ITreeRow[] = [];

        let externalItems = this.externalItems;

        if (filter) {
            externalItems = externalItems.filter(item => filter(item.object));
        }

        if (searchText) {
            externalItems = externalItems.filter(item =>
                isObjectMatchingSearchText(
                    item.object,
                    objectToString(item.object),
                    searchText
                )
            );
        }

        if (sortDirection === "asc") {
            externalItems = externalItems
                .slice()
                .sort((a, b) =>
                    stringCompare(getLabel(a.object), getLabel(b.object))
                );
        } else if (sortDirection === "desc") {
            externalItems = externalItems
                .slice()
                .sort((a, b) =>
                    stringCompare(getLabel(b.object), getLabel(a.object))
                );
        }

        const externalSortedTree =
            sortDirection === "asc" || sortDirection === "desc"
                ? getSortedTreeChildren(externalItems)
                : undefined;

        for (const item of externalItems) {
            if (externalSortedTree?.nested.has(item)) {
                continue;
            }

            // under the group row
            children.push({
                item,
                level: 1,
                draggable: false,
                collapsable: false
            });

            for (const childItem of externalSortedTree?.children.get(item) ??
                []) {
                children.push({
                    item: childItem,
                    level: 2,
                    draggable: false,
                    collapsable: false
                });
            }
        }

        return children;
    }

    get externalItemsExpanded() {
        return getExternalItemsExpanded(this.rootItem.object).get();
    }

    toggleExternalItemsExpanded() {
        const expanded = getExternalItemsExpanded(this.rootItem.object);
        runInAction(() => {
            if (expanded.get()) {
                // otherwise the group would be expanded again to show them,
                // see revealSelectedExternalItems
                this.deselectExternalItems();
            }
            expanded.set(!expanded.get());
        });
    }

    // an external item is selected from outside of the list (for example,
    // from a search result): the group is expanded to show it
    revealSelectedExternalItems() {
        if (
            this.selectedExternalItems.length > 0 &&
            !this.externalItemsExpanded
        ) {
            runInAction(() =>
                getExternalItemsExpanded(this.rootItem.object).set(true)
            );
        }
    }

    deselectExternalItems() {
        const selectedExternalItems = this.selectedExternalItems;
        if (selectedExternalItems.length == 0) {
            return;
        }

        runInAction(() => {
            // otherwise, it would be selected again when this adapter is
            // created again
            if (this.selectedObject) {
                const selectedObject = this.selectedObject.get();
                if (
                    selectedExternalItems.find(
                        item => item.object == selectedObject
                    )
                ) {
                    this.selectedObject.set(undefined);
                }
            }

            for (const item of selectedExternalItems) {
                item.selected = false;
            }
        });
    }

    getShowTreeCollapseIcon(item: TreeObjectAdapter) {
        const classInfo = getClassInfo(item.object);
        if (
            !classInfo.showTreeCollapseIcon ||
            classInfo.showTreeCollapseIcon == "always"
        ) {
            return true;
        }
        if (classInfo.showTreeCollapseIcon == "never") {
            return false;
        }
        return (
            (isArray(item.children) && item.children.length > 0) ||
            Object.keys(item.children).length > 0
        );
    }

    getItemId(item: TreeObjectAdapter) {
        return getId(item.object);
    }

    getItemObject(item: TreeObjectAdapter) {
        return item.object;
    }

    getItemFromId(id: string): TreeObjectAdapter | undefined {
        return this.rootItem.getObjectAdapter(id) ?? this.getExternalItem(id);
    }

    getItemParent(item: TreeObjectAdapter): TreeObjectAdapter | undefined {
        if (this.isExternalItem(item)) {
            return undefined;
        }
        return this.rootItem.getParent(item);
    }

    itemToString(item: TreeObjectAdapter) {
        const classInfo = getClassInfo(item.object);
        if (classInfo.listLabel) {
            return classInfo.listLabel(item.object, true);
        }

        return objectToString(item.object);
    }

    isAncestor(item: TreeObjectAdapter, ancestor: TreeObjectAdapter): boolean {
        return isAncestor(item.object, ancestor.object);
    }

    anySelected() {
        return (
            this.rootItem.selectedItems.length > 0 ||
            this.selectedExternalItems.length > 0
        );
    }

    isSelected(item: TreeObjectAdapter) {
        return item.selected;
    }

    selectItem(item: TreeObjectAdapter) {
        runInAction(() => {
            if (this.selectedObject) {
                this.selectedObject.set(item.object);
            }

            ProjectEditor.selectObject(item.object);
        });

        this.selectItems([item]);
    }

    selectItems(items: TreeObjectAdapter[]) {
        runInAction(() => {
            for (const externalItem of this.externalItems) {
                externalItem.selected = items.indexOf(externalItem) != -1;
            }
        });

        this.rootItem.selectItems(
            items.filter(item => !this.isExternalItem(item))
        );
    }

    // Deselects the items which are not shown because they don't match the
    // search text, so they can't be deleted (cut, ...) while not visible.
    deselectItemsHiddenBySearch() {
        if (!this.searchText) {
            return;
        }

        const visibleItems = new Set(this.allRows.map(row => row.item));

        const selectedItems = [
            ...this.rootItem.selectedItems,
            ...this.selectedExternalItems
        ];

        const visibleSelectedItems = selectedItems.filter(item =>
            visibleItems.has(item)
        );

        if (visibleSelectedItems.length == selectedItems.length) {
            return;
        }

        runInAction(() => {
            // otherwise, it would be selected again when this adapter is
            // created again
            if (this.selectedObject) {
                const selectedObject = this.selectedObject.get();
                if (
                    selectedObject &&
                    !visibleSelectedItems.find(
                        item => item.object == selectedObject
                    )
                ) {
                    this.selectedObject.set(undefined);
                }
            }

            this.selectItems(visibleSelectedItems);
        });
    }

    expandItem(item: TreeObjectAdapter) {
        if (!item.expanded) {
            runInAction(() => {
                item.expanded = true;
            });
        }
        const parent = this.getItemParent(item);
        if (parent) {
            this.expandItem(parent);
        }
    }

    selectObject(object: IEezObject) {
        const item = this.getItemFromId(getId(object));
        if (item) {
            this.selectItem(item);

            const parent = this.getItemParent(item);
            if (parent) {
                this.expandItem(parent);
            }
        }
    }

    toggleSelected(item: TreeObjectAdapter): void {
        if (this.isExternalItem(item)) {
            runInAction(() => (item.selected = !item.selected));
        } else {
            this.rootItem.toggleSelected(item);
        }
    }

    showSelectionContextMenu() {
        if (this.selectedExternalItems.length > 0) {
            return;
        }
        this.rootItem.showSelectionContextMenu(this.editable ?? true);
    }

    canCut() {
        return this.selectedExternalItems.length == 0 && this.rootItem.canCut();
    }

    cutSelection() {
        if (this.canCut()) {
            this.rootItem.cutSelection();
        }
    }

    canCopy() {
        return this.selectedExternalItems.length == 0 && this.rootItem.canCopy();
    }

    copySelection() {
        if (this.canCopy()) {
            this.rootItem.copySelection();
        }
    }

    canPaste() {
        return this.rootItem.canPaste();
    }

    pasteSelection() {
        this.rootItem.pasteSelection();
    }

    canDelete() {
        return (
            this.selectedExternalItems.length == 0 && this.rootItem.canDelete()
        );
    }

    deleteSelection() {
        if (this.canDelete()) {
            this.rootItem.deleteSelection();
        }
    }

    get collapsableAdapter(): TreeAdapter | undefined {
        return this.collapsable ? this : undefined;
    }

    isExpanded(item: TreeObjectAdapter) {
        return item.expanded;
    }

    toggleExpanded(item: TreeObjectAdapter): void {
        item.toggleExpanded();
    }

    // external items are not opened in an editor
    onClick(item: TreeObjectAdapter): void {
        if (this.onClickCallback && !this.isExternalItem(item)) {
            this.onClickCallback(item.object);
        }
    }

    onDoubleClick(item: TreeObjectAdapter): void {
        if (this.onDoubleClickCallback && !this.isExternalItem(item)) {
            this.onDoubleClickCallback(item.object);
        }
    }

    get draggableAdapter() {
        return this;
    }

    get isDragging() {
        return !!DragAndDropManager.dragObject;
    }

    isDragSource(item: TreeObjectAdapter) {
        return DragAndDropManager.dragObject === item.object;
    }

    onDragStart(item: TreeObjectAdapter, event: any) {
        const projectStore = getProjectStore(this.rootItem.object);

        event.dataTransfer.effectAllowed = "copyMove";
        setClipboardData(
            event,
            objectToClipboardData(projectStore, item.object)
        );
        event.dataTransfer.setDragImage(
            DragAndDropManager.blankDragImage,
            0,
            0
        );

        // postpone render, otherwise we can receive onDragEnd immediatelly
        setTimeout(() => {
            DragAndDropManager.start(event, item.object as any, projectStore);
        });
    }

    onDrag(row: TreeObjectAdapter, event: any) {
        DragAndDropManager.drag(event);
    }

    onDragEnd(event: any) {
        DragAndDropManager.end(event);
    }

    onDragOver(dropItem: TreeObjectAdapter | undefined, event: any) {
        if (dropItem) {
            event.preventDefault();
            event.stopPropagation();
            DragAndDropManager.setDropEffect(event);
        }

        if (this.dropItem !== dropItem) {
            this.dropItem = dropItem;
        }
    }

    onDragLeave(event: any) {
        if (this.dropItem) {
            this.dropItem = undefined;
        }
    }

    onDrop(dropPosition: DropPosition, event: any) {
        event.stopPropagation();
        event.preventDefault();

        if (DragAndDropManager.dragObject) {
            const projectStore = getProjectStore(this.rootItem.object);

            const dragObjectClone =
                DragAndDropManager.dropEffect == "copy"
                    ? (createObject(
                          projectStore,
                          toJS(DragAndDropManager.dragObject) as any,
                          getClass(DragAndDropManager.dragObject),
                          undefined,
                          true
                      ) as EezObject)
                    : DragAndDropManager.dragObject;

            let dropItem = DragAndDropManager.dropObject as TreeObjectAdapter;

            let aNewObject: IEezObject | undefined;

            if (dropPosition == DropPosition.DROP_POSITION_BEFORE) {
                DragAndDropManager.deleteDragItem(true, {
                    dropPlace: getParent(dropItem.object)
                });
                aNewObject = insertObjectBefore(
                    dropItem.object,
                    dragObjectClone
                );
            } else if (dropPosition == DropPosition.DROP_POSITION_AFTER) {
                DragAndDropManager.deleteDragItem(true, {
                    dropPlace: getParent(dropItem.object)
                });
                aNewObject = insertObjectAfter(
                    dropItem.object,
                    dragObjectClone
                );
            } else if (dropPosition == DropPosition.DROP_POSITION_INSIDE) {
                let dropPlace = findPastePlaceInside(
                    dropItem.object,
                    getClassInfo(dragObjectClone),
                    true
                );
                if (dropPlace) {
                    DragAndDropManager.deleteDragItem(true, {
                        dropPlace
                    });

                    if (isArray(dropPlace as any)) {
                        aNewObject = projectStore.addObject(
                            dropPlace as any,
                            dragObjectClone
                        );
                    } else {
                        projectStore.updateObject(dropItem.object, {
                            [(dropPlace as PropertyInfo).name]: dragObjectClone
                        });
                        setKey(
                            dragObjectClone,
                            (dropPlace as PropertyInfo).name
                        );
                        aNewObject = dragObjectClone;
                    }
                }
            }

            if (aNewObject) {
                this.selectObject(aNewObject);
            }
        }

        DragAndDropManager.end(event);
    }

    isAncestorOfDragObject(dropItem: TreeObjectAdapter) {
        return isAncestor(dropItem.object, DragAndDropManager.dragObject!);
    }

    canDrop(
        dropItem: TreeObjectAdapter,
        dropPosition: DropPosition,
        prevObjectId: string | undefined,
        nextObjectId: string | undefined
    ): boolean {
        const dragObject = DragAndDropManager.dragObject;
        if (!dragObject) {
            return false;
        }

        if (this.isExternalItem(dropItem)) {
            return false;
        }

        if (!canContain(dropItem.object, dragObject)) {
            return false;
        }

        // check: can't drop object within itself
        if (this.isAncestorOfDragObject(dropItem)) {
            return false;
        }

        // check: can't drop object if parent can't accept it
        if (
            !(
                isArrayElement(dropItem.object) &&
                isObjectInstanceOf(
                    dragObject,
                    getClassInfo(getParent(dropItem.object))
                )
            )
        ) {
            return false;
        }

        // check: it makes no sense to drop dragObject before or after itself
        if (dropItem.object === dragObject) {
            return false;
        }

        if (getParent(dropItem.object) === getParent(dragObject)) {
            if (dropPosition === DropPosition.DROP_POSITION_BEFORE) {
                if (prevObjectId !== getId(dragObject)) {
                    return true;
                }
            } else if (dropPosition === DropPosition.DROP_POSITION_AFTER) {
                if (nextObjectId !== getId(dragObject)) {
                    return true;
                }
            }
        } else {
            return true;
        }

        return false;
    }

    canDropInside(dropItem: TreeObjectAdapter) {
        if (this.isExternalItem(dropItem)) {
            return false;
        }

        if (!canContain(dropItem.object, DragAndDropManager.dragObject!)) {
            return false;
        }

        return !!findPastePlaceInside(
            dropItem.object,
            getClassInfo(DragAndDropManager.dragObject!),
            true
        );
    }

    get dropItem(): TreeObjectAdapter | undefined {
        return DragAndDropManager.dropObject as TreeObjectAdapter | undefined;
    }

    set dropItem(value: TreeObjectAdapter | undefined) {
        if (value) {
            DragAndDropManager.setDropObject(value);
        } else {
            DragAndDropManager.unsetDropObject();
        }
    }
}
