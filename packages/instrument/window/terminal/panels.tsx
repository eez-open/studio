// The parts of the pages in the design of the Terminal (Scripts, Shortcuts,
// Lists): the page on the tinted background, white panels with a header,
// a list of items with a search field, empty states.

import React from "react";
import classNames from "classnames";

import { IconButton, SvgIcon } from "instrument/window/terminal/ui";

// the tinted page with the panels (gap and padding as the Terminal)
export function Page({
    children,
    className
}: {
    children?: React.ReactNode;
    className?: string;
}) {
    return (
        <div
            className={classNames(
                "EezStudio_Terminal EezStudio_TermTokens",
                className
            )}
        >
            <div className="EezStudio_Terminal_Content">{children}</div>
        </div>
    );
}

// the search field of a list: filters as you type, Esc clears
export function ListSearch({
    value,
    onChange,
    placeholder
}: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
}) {
    return (
        <div className="EezStudio_Term_Search compact">
            <SvgIcon icon="search" size={14} />
            <input
                type="text"
                aria-label={placeholder}
                placeholder={placeholder}
                value={value}
                onChange={event => onChange(event.target.value)}
                onKeyDown={event => {
                    if (event.key == "Escape" && value) {
                        event.preventDefault();
                        event.stopPropagation();
                        onChange("");
                    }
                }}
            />
            {value && (
                <IconButton
                    icon="close"
                    compact
                    label="Clear"
                    onClick={() => onChange("")}
                />
            )}
        </div>
    );
}

// a small colored tag: the type of a script or a list
export function TypeTag({
    label,
    tint,
    title
}: {
    label: string;
    tint: "accent" | "amber" | "green" | "gray";
    title?: string;
}) {
    return (
        <span
            className={classNames("EezStudio_Term_TypeTag", "tint-" + tint)}
            title={title}
        >
            {label}
        </span>
    );
}

// nothing to show: a short text and the action to start
export function EmptyState({
    title,
    children
}: {
    title: string;
    children?: React.ReactNode;
}) {
    return (
        <div className="EezStudio_Term_EmptyState">
            <div>{title}</div>
            {children}
        </div>
    );
}

// the label of the type of a script (shortcut action)
export function getScriptTypeTag(type: string) {
    if (type == "scpi-commands") {
        return {
            label: "SCPI",
            tint: "accent" as const,
            title: "SCPI commands"
        };
    }
    if (type == "commands") {
        return { label: "CMD", tint: "gray" as const, title: "Commands" };
    }
    if (type == "javascript") {
        return { label: "JS", tint: "amber" as const, title: "JavaScript" };
    }
    return { label: "PY", tint: "green" as const, title: "MicroPython" };
}
