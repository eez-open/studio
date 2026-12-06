// The shared parts of the Terminal design: SVG icons, icon buttons, buttons,
// segmented controls, popovers, key labels, toasts and the note strip. The
// look comes from the design tokens in terminal.less (.EezStudio_TermTokens).

import React from "react";
import { createPortal } from "react-dom";
import classNames from "classnames";
import Quill from "quill";

import { SCRAPBOOK_ICON_PATH } from "project-editor/ui-components/icons";

////////////////////////////////////////////////////////////////////////////////

// 24 x 24, stroked with the text color
export const ICONS = {
    chevronDown: "M6 9l6 6l6-6",
    chevronUp: "M6 15l6-6l6 6",
    chevronLeft: "M15 6l-6 6l6 6",
    chevronRight: "M9 6l6 6l-6 6",
    search: "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M15.5 15.5L20 20",
    sidePanel: "M3.5 5h17v14h-17zM15 5v14",
    play: "M8 5.5v13l10.5-6.5z",
    copy: "M9 9h10a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4",
    arrowRight: "M5 12h14M13 6l6 6l-6 6",
    arrowLeft: "M19 12H5M11 6l-6 6l6 6",
    arrowDown: "M12 5v14M6 13l6 6l6-6",
    help: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 16.8h.01",
    plus: "M12 5v14M5 12h14",
    layers: "M12 3.5l8.5 4.5l-8.5 4.5l-8.5-4.5zM3.5 12.5l8.5 4.5l8.5-4.5",
    calendar:
        "M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8.5 3v4M15.5 3v4",
    scrapbook: SCRAPBOOK_ICON_PATH,
    image: "M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM9 8a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3M20 15l-4.5-4.5L6 20",
    wave: "M2.5 12q2.375-7 4.75 0t4.75 0t4.75 0t4.75 0",
    file: "M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5zM14 3v4.5h4.5M9 13h6M9 17h6",
    chart: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6",
    list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
    table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
    grouped: "M4 3.5h16v10H4zM7.5 7h9M7.5 10h9M4 16.5h16v4H4z",
    mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7",
    video: "M3.5 7.5A1.5 1.5 0 0 1 5 6h9a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 14 18H5a1.5 1.5 0 0 1-1.5-1.5zM15.5 10.5l5-3v9l-5-3",
    script: "M4 5h16v14H4zM10 9.5v5l4-2.5z",
    note: "M4.5 5h15v11h-10l-5 4z",
    edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    close: "M6 6l12 12M18 6L6 18",
    more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
    open: "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6",
    save: "M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 4v5h7V4M8 20v-6h8v6",
    download: "M12 4v11M7 10.5l5 5l5-5M5 20h14",
    upload: "M12 20V9M7 13.5l5-5l5 5M5 4h14",
    paperclip:
        "M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9",
    check: "M5 12.5l4.5 4.5L19 7.5",
    restore: "M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4",
    abort: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9 9l6 6M15 9l-6 6",
    terminal: "M4 5h16v14H4zM8 10l3 2.5L8 15M13 15h3",
    keyboard:
        "M3 7h18v10H3zM7 10.5h.01M10.5 10.5h.01M14 10.5h.01M17.5 10.5h.01M7.5 14h9"
};

export type IconName = keyof typeof ICONS;

export function SvgIcon({
    icon,
    size = 16,
    strokeWidth = 2,
    className,
    style
}: {
    icon: IconName;
    size?: number;
    strokeWidth?: number;
    className?: string;
    style?: React.CSSProperties;
}) {
    return (
        <svg
            className={classNames("EezStudio_Term_SvgIcon", className)}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={icon == "more" ? 3 : strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            style={style}
        >
            <path d={ICONS[icon]} />
        </svg>
    );
}

////////////////////////////////////////////////////////////////////////////////

// 32 x 32 (24 x 24 compact), transparent, the label is the tooltip and the
// accessible name
export function IconButton({
    icon,
    label,
    onClick,
    compact,
    pressed,
    disabled,
    tone,
    className,
    iconSize,
    buttonRef,
    ...rest
}: {
    icon: IconName;
    label: string;
    onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
    compact?: boolean;
    pressed?: boolean;
    disabled?: boolean;
    tone?: "accent" | "danger" | "muted";
    className?: string;
    iconSize?: number;
    buttonRef?: React.Ref<HTMLButtonElement>;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
    return (
        <button
            type="button"
            ref={buttonRef}
            className={classNames(
                "EezStudio_Term_IconButton",
                {
                    compact,
                    pressed,
                    [`tone-${tone}`]: tone
                },
                className
            )}
            aria-label={label}
            title={label}
            aria-pressed={pressed != undefined ? pressed : undefined}
            disabled={disabled}
            onClick={onClick}
            {...rest}
        >
            <SvgIcon icon={icon} size={iconSize ?? (compact ? 14 : 16)} />
        </button>
    );
}

// 32 px high (28 px compact), white with a border, or the primary color
export function Button({
    children,
    icon,
    trailingIcon,
    primary,
    danger,
    compact,
    quiet,
    onClick,
    disabled,
    title,
    className,
    buttonRef,
    ...rest
}: {
    children?: React.ReactNode;
    icon?: IconName;
    trailingIcon?: IconName;
    primary?: boolean;
    // red text and icon (a destructive action)
    danger?: boolean;
    compact?: boolean;
    quiet?: boolean;
    onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
    title?: string;
    className?: string;
    buttonRef?: React.Ref<HTMLButtonElement>;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
    return (
        <button
            type="button"
            ref={buttonRef}
            className={classNames(
                "EezStudio_Term_Button",
                { primary, danger, compact, quiet },
                className
            )}
            onClick={onClick}
            disabled={disabled}
            title={title}
            {...rest}
        >
            {icon && <SvgIcon icon={icon} size={compact ? 13 : 15} />}
            {children != undefined && <span>{children}</span>}
            {trailingIcon && (
                <SvgIcon icon={trailingIcon} size={compact ? 13 : 15} />
            )}
        </button>
    );
}

////////////////////////////////////////////////////////////////////////////////

export interface SegmentedItem {
    key: string;
    label: string;
    icon?: IconName;
    title?: string;
}

// "pressed": toggles (aria-pressed), value undefined = none selected;
// "tabs": a tablist, arrow keys move the selection; iconOnly: the label is
// the tooltip and the accessible name
export function SegmentedControl({
    items,
    value,
    onChange,
    mode,
    ariaLabel,
    className,
    stacked,
    iconOnly
}: {
    items: SegmentedItem[];
    value: string | undefined;
    onChange: (key: string) => void;
    mode: "pressed" | "tabs";
    ariaLabel: string;
    className?: string;
    stacked?: boolean;
    iconOnly?: boolean;
}) {
    const refs = React.useRef<(HTMLButtonElement | null)[]>([]);

    const onKeyDown = (event: React.KeyboardEvent, index: number) => {
        if (mode != "tabs") {
            return;
        }
        let next = -1;
        if (event.key == "ArrowRight" || event.key == "ArrowDown") {
            next = (index + 1) % items.length;
        } else if (event.key == "ArrowLeft" || event.key == "ArrowUp") {
            next = (index + items.length - 1) % items.length;
        } else if (event.key == "Home") {
            next = 0;
        } else if (event.key == "End") {
            next = items.length - 1;
        }
        if (next != -1) {
            event.preventDefault();
            onChange(items[next].key);
            refs.current[next]?.focus();
        }
    };

    return (
        <div
            className={classNames(
                "EezStudio_Term_Segmented",
                { stacked, iconOnly },
                className
            )}
            role={mode == "tabs" ? "tablist" : "group"}
            aria-label={ariaLabel}
        >
            {items.map((item, i) => {
                const selected = item.key == value;
                return (
                    <button
                        key={item.key}
                        ref={ref => {
                            refs.current[i] = ref;
                        }}
                        type="button"
                        className={classNames({ selected })}
                        role={mode == "tabs" ? "tab" : undefined}
                        aria-selected={mode == "tabs" ? selected : undefined}
                        aria-pressed={mode == "pressed" ? selected : undefined}
                        tabIndex={mode == "tabs" && !selected ? -1 : 0}
                        title={
                            item.title ?? (iconOnly ? item.label : undefined)
                        }
                        aria-label={iconOnly ? item.label : undefined}
                        onClick={() => onChange(item.key)}
                        onKeyDown={event => onKeyDown(event, i)}
                    >
                        {item.icon && <SvgIcon icon={item.icon} size={15} />}
                        {!iconOnly && <span>{item.label}</span>}
                    </button>
                );
            })}
        </div>
    );
}

////////////////////////////////////////////////////////////////////////////////

const FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Anchored below the anchor element (right aligned when it doesn't fit),
// closes on Esc and on a click outside, the focus moves into it and back to
// the anchor when it closes.
export class Popover extends React.Component<{
    anchor: HTMLElement;
    onClose: () => void;
    width?: number;
    className?: string;
    ariaLabel?: string;
    children?: React.ReactNode;
}> {
    ref = React.createRef<HTMLDivElement>();
    state = { left: -10000, top: -10000 };

    componentDidMount() {
        this.place();
        document.addEventListener("mousedown", this.onMouseDown, true);
        document.addEventListener("keydown", this.onKeyDown, true);
        window.addEventListener("resize", this.onResize);
        setTimeout(() => {
            const element = this.ref.current;
            if (element && !element.contains(document.activeElement)) {
                const first = element.querySelector<HTMLElement>(FOCUSABLE);
                (first ?? element).focus();
            }
        });
    }

    componentWillUnmount() {
        document.removeEventListener("mousedown", this.onMouseDown, true);
        document.removeEventListener("keydown", this.onKeyDown, true);
        window.removeEventListener("resize", this.onResize);
        if (document.body.contains(this.props.anchor)) {
            this.props.anchor.focus();
        }
    }

    place() {
        const rect = this.props.anchor.getBoundingClientRect();
        const width =
            this.props.width ?? this.ref.current?.offsetWidth ?? rect.width;
        let left = rect.left;
        if (left + width > window.innerWidth - 8) {
            left = Math.max(8, rect.right - width);
        }
        let top = rect.bottom + 6;
        const height = this.ref.current?.offsetHeight ?? 0;
        if (top + height > window.innerHeight - 8) {
            top = Math.max(8, window.innerHeight - 8 - height);
        }
        this.setState({ left, top });
    }

    onResize = () => this.props.onClose();

    onMouseDown = (event: MouseEvent) => {
        const target = event.target as Node;
        if (
            this.ref.current?.contains(target) ||
            this.props.anchor.contains(target)
        ) {
            return;
        }
        this.props.onClose();
    };

    onKeyDown = (event: KeyboardEvent) => {
        if (event.key == "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.props.onClose();
        }
    };

    render() {
        return createPortal(
            <div
                ref={this.ref}
                className={classNames(
                    "EezStudio_TermTokens EezStudio_Term_Popover",
                    this.props.className
                )}
                style={{
                    left: this.state.left,
                    top: this.state.top,
                    width: this.props.width
                }}
                role="dialog"
                aria-label={this.props.ariaLabel}
                tabIndex={-1}
            >
                {this.props.children}
            </div>,
            document.body
        );
    }
}

// A menu in a popover: a list of commands, arrow keys move between them
export interface MenuCommand {
    label: string;
    onClick: () => void;
    danger?: boolean;
    disabled?: boolean;
}

export function PopoverMenu({
    anchor,
    commands,
    onClose,
    ariaLabel
}: {
    anchor: HTMLElement;
    commands: MenuCommand[];
    onClose: () => void;
    ariaLabel: string;
}) {
    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key != "ArrowDown" && event.key != "ArrowUp") {
            return;
        }
        event.preventDefault();
        const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not([disabled])"
            )
        );
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next =
            event.key == "ArrowDown"
                ? (i + 1) % buttons.length
                : (i + buttons.length - 1) % buttons.length;
        buttons[next]?.focus();
    };

    return (
        <Popover
            anchor={anchor}
            onClose={onClose}
            width={180}
            ariaLabel={ariaLabel}
            className="EezStudio_Term_Menu"
        >
            <div role="menu" onKeyDown={onKeyDown}>
                {commands.map(command => (
                    <button
                        key={command.label}
                        type="button"
                        role="menuitem"
                        className={classNames({ danger: command.danger })}
                        disabled={command.disabled}
                        onClick={() => {
                            onClose();
                            command.onClick();
                        }}
                    >
                        {command.label}
                    </button>
                ))}
            </div>
        </Popover>
    );
}

////////////////////////////////////////////////////////////////////////////////

export function Kbd({ children }: { children: React.ReactNode }) {
    return <kbd className="EezStudio_Term_Kbd">{children}</kbd>;
}

////////////////////////////////////////////////////////////////////////////////

let toastContainer: HTMLDivElement | undefined;

// dark, bottom left, gone after 3 s
export function showToast(text: string) {
    if (!toastContainer || !document.body.contains(toastContainer)) {
        toastContainer = document.createElement("div");
        toastContainer.className =
            "EezStudio_TermTokens EezStudio_Term_ToastContainer";
        toastContainer.setAttribute("role", "status");
        toastContainer.setAttribute("aria-live", "polite");
        document.body.appendChild(toastContainer);
    }

    const toast = document.createElement("div");
    toast.className = "EezStudio_Term_Toast";
    toast.textContent = text;
    toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.classList.add("hiding");
        setTimeout(() => toast.remove(), 200);
    }, 3000);
}

////////////////////////////////////////////////////////////////////////////////

// a note (Quill delta ops as JSON) shown read-only
export class RichTextView extends React.Component<{ value: string }> {
    div: HTMLDivElement | null = null;
    quill: any;

    componentDidMount() {
        this.quill = new Quill(this.div!, {
            modules: { toolbar: false },
            theme: "snow"
        });
        this.setContents();
        this.quill.enable(false);
    }

    componentDidUpdate(prevProps: { value: string }) {
        if (prevProps.value != this.props.value) {
            this.setContents();
        }
    }

    setContents() {
        try {
            this.quill.setContents({ ops: JSON.parse(this.props.value) });
        } catch (err) {
            this.quill.setText(this.props.value ?? "");
        }
    }

    render() {
        return (
            <div
                className="EezStudio_Term_RichText"
                ref={ref => {
                    this.div = ref;
                }}
            />
        );
    }
}

// true when the note has no text
export function isEmptyNote(note: string | undefined) {
    if (!note) {
        return true;
    }
    try {
        const ops = JSON.parse(note);
        if (Array.isArray(ops)) {
            return ops.every(
                op =>
                    typeof op.insert == "string" && op.insert.trim().length == 0
            );
        }
    } catch (err) {}
    return note.trim().length == 0;
}

// the note edited in place: Ctrl+Enter saves, Esc cancels
export class InlineNoteEditor extends React.Component<{
    value: string | undefined;
    onSave: (value: string | undefined) => void;
    onCancel: () => void;
}> {
    div: HTMLDivElement | null = null;
    quill: any;

    componentDidMount() {
        this.quill = new Quill(this.div!, {
            modules: {
                toolbar: [
                    ["bold", "italic", "underline"],
                    [{ list: "bullet" }, { list: "ordered" }],
                    ["link"]
                ]
            },
            theme: "snow",
            placeholder: "Write a note"
        });
        if (this.props.value) {
            try {
                this.quill.setContents({ ops: JSON.parse(this.props.value) });
            } catch (err) {
                this.quill.setText(this.props.value);
            }
        }
        this.quill.focus();
        this.quill.setSelection(this.quill.getLength(), 0);
    }

    save = () => {
        const value = JSON.stringify(this.quill.getContents().ops);
        this.props.onSave(isEmptyNote(value) ? undefined : value);
    };

    onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key == "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.props.onCancel();
        } else if (event.key == "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.stopPropagation();
            this.save();
        }
    };

    render() {
        return (
            <div
                className="EezStudio_Term_NoteEditor"
                onKeyDown={this.onKeyDown}
                // no drag of the history item while editing
                draggable={true}
                onDragStart={event => {
                    event.preventDefault();
                    event.stopPropagation();
                }}
                onClick={event => event.stopPropagation()}
            >
                <div
                    ref={ref => {
                        this.div = ref;
                    }}
                />
                <div className="EezStudio_Term_NoteEditor_Actions">
                    <span className="EezStudio_Term_Caption">
                        Ctrl+Enter saves · Esc cancels
                    </span>
                    <Button compact onClick={this.props.onCancel}>
                        Cancel
                    </Button>
                    <Button compact primary onClick={this.save}>
                        Save
                    </Button>
                </div>
            </div>
        );
    }
}

// the note strip: the note with an Edit button, or the editor
export function NoteStrip({
    note,
    editing,
    onEdit,
    onSave,
    onCancel,
    className
}: {
    note: string | undefined;
    editing: boolean;
    onEdit: () => void;
    onSave: (value: string | undefined) => void;
    onCancel: () => void;
    className?: string;
}) {
    if (editing) {
        return (
            <div
                className={classNames(
                    "EezStudio_Term_NoteStrip editing",
                    className
                )}
            >
                <InlineNoteEditor
                    value={note}
                    onSave={onSave}
                    onCancel={onCancel}
                />
            </div>
        );
    }

    if (note == undefined) {
        return null;
    }

    return (
        <div
            className={classNames("EezStudio_Term_NoteStrip", className)}
            onDoubleClick={event => {
                event.stopPropagation();
                onEdit();
            }}
        >
            <RichTextView value={note} />
            <IconButton
                icon="edit"
                label="Edit note"
                compact
                onClick={event => {
                    event.stopPropagation();
                    onEdit();
                }}
            />
        </div>
    );
}
