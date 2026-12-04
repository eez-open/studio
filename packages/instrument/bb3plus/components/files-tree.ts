// The folder tree of the Files view: the folders of the BB3+ storage, a
// folder loaded when it is opened, the folder of the list highlighted. A
// folder is a drop target (data-drop-folder) for the drags of the view.

import type { BB3PlusFiles } from "instrument/bb3plus/files";
import {
    joinPath,
    getPathChain,
    compareNames
} from "instrument/bb3plus/files-model";
import { h, setClass, svgIcon, ICONS } from "instrument/bb3plus/components/dom";

// the indent of a level (px)
const LEVEL_INDENT = 14;

interface TreeNode {
    path: string;
    name: string;
    depth: number;
    row: HTMLElement;
    chevron: HTMLElement;
    childrenBox: HTMLElement;
    expanded: boolean;
    // the subfolders, undefined until loaded
    children: TreeNode[] | undefined;
    // BB3PlusFiles.getFolderChange when the children were loaded
    loadedChange: number;
    loading: Promise<void> | undefined;
}

export class FolderTree {
    element = h("div", { className: "EezStudio_BB3Plus_FilesTree" });
    private root: TreeNode;
    private current = "/";
    private nodes = new Map<string, TreeNode>();

    constructor(
        private files: BB3PlusFiles,
        private onNavigate: (folder: string) => void,
        private onContextMenu: (folder: string, event: MouseEvent) => void
    ) {
        this.root = this.createNode("/", "BB3+", 0);
        this.root.row.classList.add("root");
        this.element.append(this.root.row, this.root.childrenBox);
    }

    private createNode(path: string, name: string, depth: number): TreeNode {
        const chevron = h(
            "span",
            { className: "chevron" },
            svgIcon(ICONS.chevronRight, 14)
        );
        const row = h(
            "div",
            {
                className: "node",
                title: path,
                "data-drop-folder": path,
                style: { paddingLeft: `${6 + depth * LEVEL_INDENT}px` }
            },
            chevron,
            h(
                "span",
                { className: "icon" },
                svgIcon(depth == 0 ? ICONS.storage : ICONS.folder, 16)
            ),
            h("span", { className: "name" }, name)
        );
        const node: TreeNode = {
            path,
            name,
            depth,
            row,
            chevron,
            childrenBox: h("div", { className: "children" }),
            expanded: false,
            children: undefined,
            loadedChange: -1,
            loading: undefined
        };
        chevron.addEventListener("click", event => {
            event.stopPropagation();
            this.setExpanded(node, !node.expanded);
        });
        row.addEventListener("click", () => this.onNavigate(path));
        row.addEventListener("dblclick", () => this.setExpanded(node, true));
        row.addEventListener("contextmenu", event => {
            event.preventDefault();
            this.onContextMenu(path, event);
        });
        this.nodes.set(path, node);
        return node;
    }

    private async setExpanded(node: TreeNode, expanded: boolean) {
        node.expanded = expanded;
        setClass(node.row, "expanded", expanded);
        node.childrenBox.style.display = expanded ? "" : "none";
        if (expanded && !node.children) {
            await this.load(node);
        }
    }

    // the subfolders of the node, the nodes of the names still there kept
    // (with their children)
    private load(node: TreeNode) {
        if (!node.loading) {
            node.loading = (async () => {
                const change = this.files.getFolderChange(node.path);
                let names: string[];
                try {
                    names = (await this.files.catalog(node.path))
                        .filter(entry => entry.isFolder)
                        .map(entry => entry.name)
                        .sort(compareNames);
                } catch (err) {
                    names = [];
                }
                node.loadedChange = change;
                const old = new Map(
                    (node.children ?? []).map(child => [child.name, child])
                );
                node.children = names.map(
                    name =>
                        old.get(name) ??
                        this.createNode(
                            joinPath(node.path, name),
                            name,
                            node.depth + 1
                        )
                );
                for (const [name, child] of old) {
                    if (!names.includes(name)) {
                        this.forget(child);
                    }
                }
                node.childrenBox.replaceChildren(
                    ...node.children.flatMap(child => [
                        child.row,
                        child.childrenBox
                    ])
                );
                setClass(node.row, "leaf", node.children.length == 0);
                this.highlight();
            })().finally(() => {
                node.loading = undefined;
            });
        }
        return node.loading;
    }

    private forget(node: TreeNode) {
        this.nodes.delete(node.path);
        for (const child of node.children ?? []) {
            this.forget(child);
        }
    }

    // The folder of the list: its parents opened (loaded), the root also when
    // it is the folder, the folder highlighted.
    async setCurrent(folder: string) {
        this.current = folder;
        this.highlight();
        const chain = getPathChain(folder);
        for (const path of chain.length > 1 ? chain.slice(0, -1) : chain) {
            const node = this.nodes.get(path);
            if (!node) {
                break;
            }
            if (!node.expanded || !node.children) {
                await this.setExpanded(node, true);
            }
            if (this.current != folder) {
                return;
            }
        }
        this.highlight();
        this.nodes.get(folder)?.row.scrollIntoView({ block: "nearest" });
    }

    private highlight() {
        for (const node of this.nodes.values()) {
            setClass(node.row, "current", node.path == this.current);
        }
    }

    // the folders loaded that changed (BB3PlusFiles.folderChanged) loaded
    // again, all: every folder loaded
    refresh(all = false) {
        for (const node of Array.from(this.nodes.values())) {
            if (
                node.children &&
                (all ||
                    this.files.getFolderChange(node.path) > node.loadedChange)
            ) {
                this.load(node);
            }
        }
    }

    // not connected: only the root, nothing loaded
    clear() {
        for (const child of this.root.children ?? []) {
            this.forget(child);
        }
        this.root.children = undefined;
        this.root.childrenBox.replaceChildren();
        this.root.expanded = false;
        setClass(this.root.row, "expanded", false);
        setClass(this.root.row, "leaf", false);
    }

    // after a reconnect: all loaded again, the folder of the list opened
    reset() {
        this.clear();
        this.setCurrent(this.current);
    }

    // the drop target highlighted (undefined: none)
    setDropTarget(folder: string | undefined) {
        for (const node of this.nodes.values()) {
            setClass(node.row, "drop-target", node.path == folder);
        }
    }
}
