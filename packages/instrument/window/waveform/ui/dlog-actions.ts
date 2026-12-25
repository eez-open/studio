// What the user does with the bookmarks and the comment of a DLOG file: the
// menus and the questions.

import {
    getXAxis,
    type ScopeBookmark,
    type ScopeModel
} from "instrument/window/waveform/ui/scope-model";
import { h, ICONS } from "instrument/window/waveform/ui/dom";
import { textDialog } from "instrument/window/waveform/ui/dialogs";
import {
    PopupMenu,
    type MenuItem
} from "instrument/window/waveform/ui/popup-menu";
import { formatXPosition } from "instrument/window/waveform/ui/scope-common";

// a chart whose bookmarks and comment can be changed
export type EditableScopeModel = ScopeModel &
    Required<Pick<ScopeModel, "bookmarks" | "setBookmarks" | "setComment">>;

export function isEditableScopeModel(
    model: ScopeModel
): model is EditableScopeModel {
    return model.setBookmarks != undefined;
}

function formatPosition(model: ScopeModel, { value }: ScopeBookmark) {
    return formatXPosition(getXAxis(model), value);
}

export async function addDlogBookmark(model: EditableScopeModel, value: number) {
    const bookmark = { value, text: "" };
    const text = await textDialog(
        "Add bookmark",
        [h("p", null, formatPosition(model, bookmark))],
        "Text",
        "Add",
        "",
        { hasAnyCharacter: true }
    );
    if (text != undefined) {
        model.setBookmarks([...model.bookmarks, { value, text }]);
    }
}

async function editBookmark(model: EditableScopeModel, bookmark: ScopeBookmark) {
    const text = await textDialog(
        "Edit bookmark",
        [h("p", null, formatPosition(model, bookmark))],
        "Text",
        "Save",
        bookmark.text,
        { hasAnyCharacter: true }
    );
    if (text != undefined) {
        model.setBookmarks(
            model.bookmarks.map(other =>
                other == bookmark ? { ...bookmark, text } : other
            )
        );
    }
}

export async function editComment(model: EditableScopeModel) {
    const comment = await textDialog(
        "Comment",
        [],
        "Comment",
        "Save",
        model.comment,
        { hasAnyCharacter: true, isMultiline: true }
    );
    if (comment != undefined) {
        model.setComment(comment);
    }
}

// the bookmark in the middle of the window, as long as it is now
function showBookmark(model: ScopeModel, { value }: ScopeBookmark) {
    const { start, end } = model.getFullTimeWindow!();
    const span = model.scopeViewSpan;
    if (span != undefined) {
        model.setScopeView(
            span,
            Math.min(end, Math.max(start + span, value + span / 2))
        );
    }
}

function getBookmarkItems(
    model: EditableScopeModel,
    bookmark: ScopeBookmark
): MenuItem[] {
    return [
        {
            label: "Show",
            icon: ICONS.eye,
            title: "Move the part shown to the bookmark",
            disabled: model.scopeViewSpan == undefined,
            onClick: () => showBookmark(model, bookmark)
        },
        {
            label: "Edit…",
            icon: ICONS.edit,
            onClick: () => void editBookmark(model, bookmark)
        },
        {
            label: "Delete",
            icon: ICONS.trash,
            danger: true,
            onClick: () =>
                model.setBookmarks(
                    model.bookmarks.filter(other => other != bookmark)
                )
        }
    ];
}

// the bookmarks, a new one at the X markers or in the middle of the window
export function showBookmarksMenu(
    model: EditableScopeModel,
    button: HTMLElement,
    window: { start: number; end: number }
) {
    PopupMenu.show(button, () => {
        const { scopeMarkersX, scopeMarkerPositions } = model.settings;
        const places = [
            ...(["x1", "x2"] as const)
                .filter(
                    id => scopeMarkersX && isFinite(scopeMarkerPositions[id])
                )
                .map(id => ({
                    label: `At the marker ${id.toUpperCase()}…`,
                    value: scopeMarkerPositions[id]
                })),
            {
                label: "In the middle of the plot…",
                value: (window.start + window.end) / 2
            }
        ];
        const items: MenuItem[] = [
            { type: "header", label: "Add bookmark" },
            ...places.map(({ label, value }) => ({
                label,
                icon: ICONS.plus,
                detail: formatXPosition(getXAxis(model), value),
                onClick: () => void addDlogBookmark(model, value)
            })),
            {
                type: "custom",
                element: h(
                    "div",
                    { className: "EezStudio_Scope_MenuNote" },
                    "Or a right click in the plot, where it should be."
                )
            }
        ];
        if (model.bookmarks.length > 0) {
            items.push(
                { type: "header", label: "Bookmarks" },
                ...model.bookmarks.map(bookmark => ({
                    label: bookmark.text || "No text",
                    detail: formatPosition(model, bookmark),
                    submenu: () => getBookmarkItems(model, bookmark)
                }))
            );
        }
        return items;
    });
}

// of a right click in the plot, near: the bookmark at it
export function showPlotMenu(
    model: EditableScopeModel,
    { x, y }: { x: number; y: number },
    value: number,
    near: ScopeBookmark | undefined
) {
    PopupMenu.showAt(x, y, () => [
        ...(near
            ? [
                  {
                      type: "header" as const,
                      label: near.text || formatPosition(model, near)
                  },
                  ...getBookmarkItems(model, near),
                  { type: "separator" as const }
              ]
            : []),
        {
            label: "Add bookmark here…",
            icon: ICONS.bookmark,
            detail: formatXPosition(getXAxis(model), value),
            onClick: () => void addDlogBookmark(model, value)
        }
    ]);
}
