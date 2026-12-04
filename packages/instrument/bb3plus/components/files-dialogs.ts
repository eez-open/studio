// The dialogs of the Files view: a question (delete), the names that are
// already there (replace or skip).

import { h, showModal } from "instrument/bb3plus/components/dom";
import type { ConflictPolicy } from "instrument/bb3plus/files";

// how many names a dialog lists, then "and n more"
const MAX_NAMES_LISTED = 8;

export function dialogButton(
    label: string,
    className: string,
    onclick?: () => void
) {
    return h(
        "button",
        {
            type: "button",
            className: `btn ${className}`,
            onclick
        },
        label
    );
}

// a list of the names, at most MAX_NAMES_LISTED
export function namesList(names: string[]) {
    const listed = names.slice(0, MAX_NAMES_LISTED);
    return h(
        "ul",
        { className: "EezStudio_BB3Plus_DialogNames" },
        ...listed.map(name => h("li", null, name)),
        names.length > listed.length
            ? h(
                  "li",
                  { className: "more" },
                  `and ${names.length - listed.length} more`
              )
            : null
    );
}

// The question with Cancel and the OK button: true for OK.
export function confirmDialog(
    title: string,
    content: (HTMLElement | string)[],
    okLabel: string,
    danger: boolean
) {
    return new Promise<boolean>(resolve => {
        let result = false;
        const ok = dialogButton(
            okLabel,
            danger ? "btn-danger" : "btn-primary",
            () => {
                result = true;
                close();
            }
        );
        const close = showModal(
            title,
            h("div", { className: "modal-body" }, ...content),
            "",
            [dialogButton("Cancel", "btn-secondary", () => close()), ok],
            () => resolve(result)
        );
        setTimeout(() => ok.focus(), 0);
    });
}

// The names already in the destination: replace them (a folder: what is in
// it is merged), skip them; undefined: canceled.
export function conflictDialog(names: string[], destination: string) {
    return new Promise<ConflictPolicy | undefined>(resolve => {
        let result: ConflictPolicy | undefined;
        const choose = (policy: ConflictPolicy) => {
            result = policy;
            close();
        };
        const replace = dialogButton("Replace", "btn-primary", () =>
            choose("replace")
        );
        const close = showModal(
            "Replace or skip?",
            h(
                "div",
                { className: "modal-body" },
                h(
                    "p",
                    null,
                    names.length == 1
                        ? `There is already an item with this name in ${destination}:`
                        : `There are already ${names.length} items with these names in ${destination}:`
                ),
                namesList(names),
                h(
                    "p",
                    { className: "EezStudio_BB3Plus_Muted mb-0" },
                    "Replace overwrites the files, the folders are merged."
                )
            ),
            "",
            [
                dialogButton("Cancel", "btn-secondary", () => close()),
                dialogButton("Skip", "btn-outline-primary", () =>
                    choose("skip")
                ),
                replace
            ],
            () => resolve(result)
        );
        setTimeout(() => replace.focus(), 0);
    });
}
