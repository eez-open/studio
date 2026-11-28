// The parts of the toolbar cards of the views (Scope, Module Fields, Debug
// Log): sections with a line between them, group labels, chips, ghost
// buttons.

import {
    h,
    setText,
    setSelectOptions,
    setSelectValue,
    svgIcon,
    ICONS
} from "instrument/bb3plus/components/dom";

// a card with the sections in a row, wrapped by whole sections
export function toolbarCard(...sections: (HTMLElement | null)[]) {
    return h(
        "div",
        { className: "EezStudio_BB3Plus_Card EezStudio_BB3Plus_ToolbarCard" },
        h(
            "div",
            { className: "EezStudio_BB3Plus_ToolbarSections" },
            ...sections
        )
    );
}

export function toolbarSection(...children: (HTMLElement | null)[]) {
    return h(
        "div",
        { className: "EezStudio_BB3Plus_ToolbarSection" },
        ...children
    );
}

// the connection and the errors at the right end of the toolbar
export function toolbarStatusSection(...children: (HTMLElement | null)[]) {
    return h(
        "div",
        { className: "EezStudio_BB3Plus_ToolbarSection status" },
        ...children
    );
}

export function groupLabel(label: string) {
    return h("span", { className: "EezStudio_BB3Plus_GroupLabel" }, label);
}

// an icon button without a border, a background on hover
export function ghostButton(
    icon: string,
    title: string,
    onclick: (event: MouseEvent) => void
) {
    return h(
        "button",
        {
            type: "button",
            className: "EezStudio_BB3Plus_GhostButton",
            title,
            onclick
        },
        svgIcon(icon, 16)
    );
}

// a command in a chip: an icon and a label
export function chipButton(
    icon: string,
    label: string,
    title: string,
    onclick: () => void
) {
    return h(
        "button",
        {
            type: "button",
            className: "EezStudio_BB3Plus_Chip",
            title,
            onclick
        },
        svgIcon(icon, 15),
        label
    );
}

// The chip of a choice: a prefix, a color swatch, the label of the value; a
// <select> over it (invisible) opens the list of the choices on a click.
export function createChipSelect<T extends string | number>(
    prefix: string,
    title: string,
    onChange: (value: T) => void,
    withSwatch: boolean = false
) {
    const swatch = h("span", { className: "swatch" });
    const valueText = h("span", { className: "value" });
    const select = h("select", { className: "overlay", title });
    const element = h(
        "span",
        { className: "EezStudio_BB3Plus_Chip" },
        prefix ? h("span", { className: "prefix" }, prefix) : null,
        withSwatch ? swatch : null,
        valueText,
        select
    );
    let options: { value: T; label: string }[] = [];
    select.addEventListener("change", () => {
        const option = options.find(
            option => String(option.value) == select.value
        );
        if (option) {
            onChange(option.value);
        }
    });
    return {
        element,
        swatch,
        select,
        setOptions(newOptions: { value: T; label: string }[]) {
            if (JSON.stringify(newOptions) != JSON.stringify(options)) {
                options = newOptions;
                setSelectOptions(select, options);
            }
        },
        setValue(value: T | undefined) {
            setSelectValue(select, value ?? "");
            const option = options.find(option => option.value === value);
            setText(valueText, option?.label ?? "—");
        }
    };
}

// a text filter in a chip: a search icon, the input, a button that clears it
export function createSearchChip(
    placeholder: string,
    title: string,
    onInput: (text: string) => void
) {
    const input = h("input", {
        type: "text",
        placeholder,
        spellcheck: false,
        oninput: () => {
            update();
            onInput(input.value);
        },
        onkeydown: (event: KeyboardEvent) => {
            if (event.key == "Escape" && input.value) {
                event.stopPropagation();
                clear();
            }
        }
    });
    const clearButton = h(
        "button",
        {
            type: "button",
            className: "clear",
            title: "Clear the filter (Esc)",
            onclick: (event: MouseEvent) => {
                event.stopPropagation();
                clear();
                input.focus();
            }
        },
        svgIcon(ICONS.close, 12, 2.4)
    );
    const element = h(
        "span",
        {
            className: "EezStudio_BB3Plus_Chip EezStudio_BB3Plus_SearchChip",
            title,
            onclick: () => input.focus()
        },
        h("span", { className: "icon" }, svgIcon(ICONS.search, 14)),
        input,
        clearButton
    );
    function update() {
        clearButton.style.visibility = input.value ? "" : "hidden";
    }
    function clear() {
        input.value = "";
        update();
        onInput("");
    }
    update();
    return {
        element,
        input,
        setValue(text: string) {
            if (input.value != text) {
                input.value = text;
                update();
            }
        }
    };
}
