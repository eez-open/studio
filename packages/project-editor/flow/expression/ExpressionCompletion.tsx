import React from "react";
import { createRoot } from "react-dom/client";
import { action, makeObservable, observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import {
    CompletionItem,
    CompletionKind,
    ExpressionScope,
    getCompletions
} from "project-editor/flow/expression/completion";
import { isIdentifierChar } from "project-editor/flow/expression/completion-context";

////////////////////////////////////////////////////////////////////////////////

type TextElement = HTMLInputElement | HTMLTextAreaElement;

const MAX_ITEMS = 500;
const PAGE_SIZE = 8;
const POPUP_MAX_HEIGHT = 220;
const POPUP_MARGIN = 4;

const KIND_TITLES: { [kind in CompletionKind]: string } = {
    input: "Component input",
    output: "Component output",
    parameter: "Parameter",
    property: "User property",
    variable: "Variable",
    field: "Field",
    expression: "Named expression",
    enum: "Enumeration",
    member: "Enumeration member",
    function: "Function",
    constant: "Constant",
    namespace: "Namespace",
    text: "Text resource"
};

////////////////////////////////////////////////////////////////////////////////

// There is only one popup, it is shown for the focused text element.
class CompletionPopup {
    element: TextElement | undefined = undefined;
    items: CompletionItem[] = [];
    selectedIndex = 0;
    prefix = "";
    from = 0;
    to = 0;
    // position of the edited word in the window
    left = 0;
    top = 0;
    bottom = 0;

    container: HTMLDivElement | undefined;

    constructor() {
        makeObservable(this, {
            element: observable.ref,
            items: observable.ref,
            selectedIndex: observable,
            prefix: observable,
            left: observable,
            top: observable,
            bottom: observable,
            close: action,
            moveSelection: action
        });
    }

    show(element: TextElement, scope: ExpressionScope, isExplicit: boolean) {
        const completions = getCompletions(
            scope,
            element.value,
            element.selectionStart ?? 0,
            element.selectionEnd ?? 0
        );

        if (!completions || completions.items.length == 0) {
            this.close();
            return;
        }

        const { from, to, prefix } = completions;
        const items = completions.items.slice(0, MAX_ITEMS);

        if (
            !isExplicit &&
            items.length == 1 &&
            items[0].insertText == element.value.substring(from, to)
        ) {
            // already typed
            this.close();
            return;
        }

        const { left, top, bottom } = getTextPosition(element, from);

        if (!this.container) {
            this.container = document.createElement("div");
            document.body.appendChild(this.container);
            createRoot(this.container).render(
                <CompletionPopupView popup={this} />
            );
        }

        if (!this.element) {
            window.addEventListener("scroll", this.onScroll, true);
            window.addEventListener("resize", this.onResize);
        }

        runInAction(() => {
            this.element = element;
            this.items = items;
            this.selectedIndex = 0;
            this.prefix = prefix;
            this.from = from;
            this.to = to;
            this.left = left;
            this.top = top;
            this.bottom = bottom;
        });
    }

    close() {
        if (this.element) {
            window.removeEventListener("scroll", this.onScroll, true);
            window.removeEventListener("resize", this.onResize);
            this.element = undefined;
            this.items = [];
        }
    }

    onScroll = (event: Event) => {
        // the list is also scrolled inside of the popup, and the edited text
        // is scrolled while it is typed
        if (
            event.target != this.element &&
            !this.container?.contains(event.target as Node)
        ) {
            this.close();
        }
    };

    onResize = () => this.close();

    moveSelection(delta: number, wrap: boolean) {
        const count = this.items.length;
        const index = this.selectedIndex + delta;
        this.selectedIndex = wrap
            ? (index + count) % count
            : Math.max(0, Math.min(count - 1, index));
    }

    get isSelectedAlreadyTyped() {
        return (
            this.items[this.selectedIndex]?.insertText ==
            this.element?.value.substring(this.from, this.to)
        );
    }

    accept(index: number) {
        const element = this.element;
        const item = this.items[index];
        const { from, to } = this;

        this.close();

        if (!element || !item) {
            return;
        }

        element.focus();
        element.setSelectionRange(from, to);

        // "input" event is dispatched, like when the text is typed, and it can
        // be undone with Ctrl+Z
        isAccepting = true;
        try {
            document.execCommand("insertText", false, item.insertText);
        } finally {
            isAccepting = false;
        }

        if (item.cursorOffset != undefined) {
            const position = from + item.cursorOffset;
            element.setSelectionRange(position, position);
        }
    }
}

let isAccepting = false;

const completionPopup = new CompletionPopup();

////////////////////////////////////////////////////////////////////////////////

const CompletionPopupView = observer(
    ({ popup }: { popup: CompletionPopup }) => {
        const ref = React.useRef<HTMLDivElement>(null);

        const { items, selectedIndex, prefix, left, top, bottom } = popup;
        const isOpen = popup.element != undefined;

        React.useLayoutEffect(() => {
            const popupElement = ref.current;
            if (!popupElement) {
                return;
            }

            const { width, height } = popupElement.getBoundingClientRect();

            popupElement.style.left = `${Math.max(
                POPUP_MARGIN,
                Math.min(left, window.innerWidth - width - POPUP_MARGIN)
            )}px`;

            const isAbove =
                bottom + height + POPUP_MARGIN > window.innerHeight &&
                top > window.innerHeight - bottom;
            popupElement.style.top = `${isAbove ? top - height : bottom}px`;
        }, [isOpen, items, left, top, bottom]);

        React.useLayoutEffect(() => {
            ref.current
                ?.querySelector(".selected")
                ?.scrollIntoView({ block: "nearest" });
        }, [items, selectedIndex]);

        if (!isOpen) {
            return null;
        }

        return (
            <div
                ref={ref}
                className="EezStudio_ExpressionCompletion"
                style={{ maxHeight: POPUP_MAX_HEIGHT }}
                // keep the focus in the edited text
                onMouseDown={event => event.preventDefault()}
            >
                {items.map((item, i) => (
                    <div
                        key={item.label}
                        className={classNames(
                            "EezStudio_ExpressionCompletion_Item",
                            { selected: i == selectedIndex }
                        )}
                        title={KIND_TITLES[item.kind]}
                        onClick={() => popup.accept(i)}
                    >
                        <span
                            className={`EezStudio_ExpressionCompletion_Kind ${item.kind}`}
                        >
                            {item.kind}
                        </span>
                        <span className="EezStudio_ExpressionCompletion_Label">
                            <CompletionLabel
                                label={item.label}
                                prefix={prefix}
                            />
                        </span>
                        {item.detail && (
                            <span className="EezStudio_ExpressionCompletion_Detail">
                                {item.detail}
                            </span>
                        )}
                    </div>
                ))}
            </div>
        );
    }
);

// the typed part of the label is highlighted
function CompletionLabel({ label, prefix }: { label: string; prefix: string }) {
    const lowerCaseLabel = label.toLowerCase();
    const lowerCasePrefix = prefix.toLowerCase();

    // "sin" in "Math.sin"
    let i = lowerCaseLabel.startsWith(lowerCasePrefix)
        ? 0
        : lowerCaseLabel.indexOf("." + lowerCasePrefix) + 1;
    if (i == 0 && !lowerCaseLabel.startsWith(lowerCasePrefix)) {
        i = lowerCaseLabel.indexOf(lowerCasePrefix);
    }

    if (!prefix || i == -1) {
        return <>{label}</>;
    }

    return (
        <>
            {label.substring(0, i)}
            <b>{label.substring(i, i + prefix.length)}</b>
            {label.substring(i + prefix.length)}
        </>
    );
}

////////////////////////////////////////////////////////////////////////////////

const COPIED_STYLES = [
    "boxSizing",
    "width",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "borderStyle",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "fontStyle",
    "fontVariant",
    "fontWeight",
    "fontStretch",
    "fontSize",
    "fontFamily",
    "lineHeight",
    "textAlign",
    "textIndent",
    "textTransform",
    "letterSpacing",
    "wordSpacing",
    "tabSize"
] as const;

// Position, in the window, of the character inside of the text element. The
// browser doesn't tell it, so the same text is laid out in a hidden div.
function getTextPosition(element: TextElement, position: number) {
    const computedStyle = window.getComputedStyle(element);
    const isTextArea = element instanceof HTMLTextAreaElement;

    const mirror = document.createElement("div");
    for (const name of COPIED_STYLES) {
        mirror.style[name] = computedStyle[name];
    }
    mirror.style.position = "fixed";
    mirror.style.left = "0";
    mirror.style.top = "0";
    mirror.style.visibility = "hidden";
    mirror.style.whiteSpace = isTextArea ? "pre-wrap" : "pre";
    mirror.style.overflowWrap = isTextArea ? "break-word" : "normal";

    mirror.textContent = element.value.substring(0, position);
    const marker = document.createElement("span");
    // the rest of the word is also needed, because of the word wrap
    marker.textContent = element.value.substring(position) || ".";
    mirror.appendChild(marker);

    document.body.appendChild(mirror);
    const mirrorRect = mirror.getBoundingClientRect();
    const markerRect = marker.getClientRects()[0];
    mirror.remove();

    const elementRect = element.getBoundingClientRect();

    const left =
        elementRect.left +
        markerRect.left -
        mirrorRect.left -
        element.scrollLeft;

    if (!isTextArea) {
        // the text is centered vertically
        return { left, top: elementRect.top, bottom: elementRect.bottom };
    }

    const top =
        elementRect.top +
        markerRect.top -
        mirrorRect.top -
        element.scrollTop;

    return { left, top, bottom: top + markerRect.height };
}

////////////////////////////////////////////////////////////////////////////////

// Offers the completions while the expression is typed in the text element, or
// when Ctrl+Space is pressed. getScope returns undefined if an expression is
// not edited in the element. Returns the function that detaches it.
export function attachExpressionCompletion(
    element: TextElement,
    getScope: () => ExpressionScope | undefined
) {
    const isOpen = () => completionPopup.element == element;

    const close = () => {
        if (isOpen()) {
            completionPopup.close();
        }
    };

    const show = (isExplicit: boolean) => {
        const scope = element.readOnly ? undefined : getScope();
        if (scope) {
            completionPopup.show(element, scope, isExplicit);
        } else {
            close();
        }
    };

    const onInput = (event: Event) => {
        if (isAccepting) {
            return;
        }

        const { inputType, data } = event as InputEvent;

        if (isOpen()) {
            const position = element.selectionStart ?? 0;
            if (
                inputType?.startsWith("delete") &&
                !isIdentifierChar(element.value[position - 1]) &&
                element.value[position - 1] != "."
            ) {
                // the whole word is deleted
                close();
            } else {
                show(false);
            }
        } else if (
            (inputType == "insertText" ||
                inputType == "insertCompositionText") &&
            data &&
            (isIdentifierChar(data[data.length - 1]) || /[."']$/.test(data))
        ) {
            show(false);
        }
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.isComposing) {
            return;
        }

        const hasModifier =
            event.ctrlKey || event.altKey || event.metaKey || event.shiftKey;

        if (event.ctrlKey && event.code == "Space") {
            show(true);
        } else if (!isOpen() || hasModifier) {
            return;
        } else if (event.key == "ArrowDown") {
            completionPopup.moveSelection(1, true);
        } else if (event.key == "ArrowUp") {
            completionPopup.moveSelection(-1, true);
        } else if (event.key == "PageDown") {
            completionPopup.moveSelection(PAGE_SIZE, false);
        } else if (event.key == "PageUp") {
            completionPopup.moveSelection(-PAGE_SIZE, false);
        } else if (event.key == "Enter" || event.key == "Tab") {
            if (completionPopup.isSelectedAlreadyTyped) {
                // nothing to complete: new line, next property, ...
                close();
                return;
            }
            completionPopup.accept(completionPopup.selectedIndex);
        } else if (event.key == "Escape") {
            close();
        } else {
            if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
            ) {
                close();
            }
            return;
        }

        // otherwise, for example, Escape would also undo the last change
        event.preventDefault();
        event.stopImmediatePropagation();
    };

    element.addEventListener("input", onInput);
    // capture: before the other listeners of the element
    element.addEventListener("keydown", onKeyDown as EventListener, true);
    element.addEventListener("mousedown", close);
    element.addEventListener("blur", close);

    return () => {
        element.removeEventListener("input", onInput);
        element.removeEventListener(
            "keydown",
            onKeyDown as EventListener,
            true
        );
        element.removeEventListener("mousedown", close);
        element.removeEventListener("blur", close);
        close();
    };
}
