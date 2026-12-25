// Dialogs with a question or a text to enter.

import { h, showModal } from "instrument/window/waveform/ui/dom";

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

// A text to enter (content over it, value: the text now), undefined: canceled.
// It is for a SCPI command of BB3+, with only the characters it can have,
// unless hasAnyCharacter; isMultiline: Enter starts a new line.
export function textDialog(
    title: string,
    content: (HTMLElement | string)[],
    placeholder: string,
    okLabel: string,
    value: string = "",
    options?: { hasAnyCharacter?: boolean; isMultiline?: boolean }
) {
    return new Promise<string | undefined>(resolve => {
        let result: string | undefined;
        const input = options?.isMultiline
            ? h("textarea", {
                  className: "form-control",
                  rows: 6,
                  placeholder,
                  value
              })
            : h("input", {
                  type: "text",
                  className: "form-control",
                  placeholder,
                  value,
                  spellcheck: false
              });
        const error = h("div", { className: "invalid-feedback" });
        const accept = () => {
            const text = input.value.trim();
            const invalid = options?.hasAnyCharacter
                ? undefined
                : text.match(/[^\x20-\x7e]/u);
            if (invalid) {
                error.textContent = `BB3+ can't store the character "${invalid[0]}", use only English letters, digits and signs.`;
                input.classList.add("is-invalid");
                input.focus();
                return;
            }
            result = text;
            close();
        };
        input.addEventListener("input", () =>
            input.classList.remove("is-invalid")
        );
        input.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key == "Enter" && !options?.isMultiline) {
                event.preventDefault();
                accept();
            }
        });
        const close = showModal(
            title,
            h("div", { className: "modal-body" }, ...content, input, error),
            "",
            [
                dialogButton("Cancel", "btn-secondary", () => close()),
                dialogButton(okLabel, "btn-primary", accept)
            ],
            () => resolve(result)
        );
        setTimeout(() => {
            input.focus();
            input.select();
        }, 0);
    });
}
