import {
    BB3PlusInstrument,
    FIELDS_INTERVALS
} from "instrument/bb3plus/BB3PlusInstrument";
import {
    SlotFields,
    FieldInfo,
    formatFieldValue,
    formatFieldNumber,
    getFieldTypeName,
    getFieldDirectionName,
    getUnitName,
    isFieldFloat,
    isFieldSettable,
    formatNumber,
    FIELD_FLAG_PERSISTENT,
    FIELD_FLAG_SAMPLED
} from "instrument/bb3plus/fields-model";
import {
    getThemeColor,
    DARK_THEME,
    LIGHT_THEME
} from "instrument/bb3plus/labels";
import { NUM_SLOTS } from "instrument/bb3plus/push-protocol";
import {
    h,
    setText,
    setVisible,
    setClass,
    svgIcon,
    ICONS,
    BB3PlusView,
    PushStatus,
    ErrorText
} from "instrument/bb3plus/components/dom";
import {
    toolbarCard,
    toolbarSection,
    toolbarStatusSection,
    groupLabel,
    ghostButton,
    createChipSelect,
    createSearchChip
} from "instrument/bb3plus/components/toolbar";

// a changed value is marked for this long (ms), fading out
const CHANGE_MARK_TIME = 1000;

// the pill of the state of a slot
const SLOT_STATES: { [state: string]: { label: string; color: string } } = {
    ok: { label: "OK", color: "green" },
    error: { label: "Error", color: "red" },
    "not started": { label: "Not started", color: "amber" },
    empty: { label: "Empty", color: "gray" }
};

function getSlotName(slotFields: SlotFields) {
    if (slotFields.state == "empty") {
        return "Empty slot";
    }
    return slotFields.moduleName || "Unknown module";
}

// "Slot 1 · <label> · Envox · firmware 0.13 · SN ..."
function getSlotDetails(slot: number, slotFields: SlotFields) {
    const parts = [`Slot ${slot}`];
    const label = slotFields.slotLabel;
    if (
        label &&
        label != `Slot ${slot}` &&
        label != slotFields.moduleName &&
        slotFields.state != "empty"
    ) {
        parts.push(label);
    }
    if (slotFields.moduleBrand) {
        parts.push(slotFields.moduleBrand);
    }
    if (slotFields.firmwareVersion) {
        parts.push(`firmware ${slotFields.firmwareVersion}`);
    }
    if (slotFields.serialNumber) {
        parts.push(`SN ${slotFields.serialNumber}`);
    }
    return parts.join(" · ");
}

// the value as a SCPI parameter for DEBUg:MODule:FIELd
function getEditText(field: FieldInfo, value: Buffer | undefined) {
    const text = formatFieldNumber(field, value) ?? "";
    return text == "true" ? "1" : text == "false" ? "0" : text;
}

function createFlags(field: FieldInfo) {
    const flags: HTMLElement[] = [];
    if (field.flags & FIELD_FLAG_PERSISTENT) {
        flags.push(
            h(
                "span",
                {
                    className: "EezStudio_BB3Plus_Flag",
                    title: "Persistent: saved in the profiles"
                },
                "P"
            )
        );
    }
    if (field.flags & FIELD_FLAG_SAMPLED) {
        flags.push(
            h(
                "span",
                {
                    className: "EezStudio_BB3Plus_Flag sampled",
                    title: "Sampled: streamed, can be shown in the scope"
                },
                "S"
            )
        );
    }
    return flags;
}

function getSampled(field: FieldInfo) {
    if (!(field.flags & FIELD_FLAG_SAMPLED)) {
        return "";
    }
    const label = field.label ? `${field.label} ` : "";
    const bits = field.bits > 0 ? `, ${field.bits} bits` : "";
    return `${label}ch${field.channel + 1}${bits}, up to ${formatNumber(
        field.maxSampleRate
    )} SPS`;
}

interface FieldRow {
    field: FieldInfo;
    element: HTMLTableRowElement;
    valueCell: HTMLTableCellElement;
    // what is shown
    value: Buffer | undefined;
    changeTime: number;
    editing: boolean;
    visible: boolean;
}

// the card of a slot: a header (its color, the module, the state) and the
// table of the fields; made again for a new catalog
class SlotSection {
    element: HTMLElement;
    rows: FieldRow[] = [];
    private bar = h("span", { className: "bar" });
    private countText = h("span", { className: "count" });
    private table: HTMLTableElement | undefined;
    private lastFilter: string | undefined;
    private lastDarkTheme: boolean | undefined;
    // the rows that pass the filter
    visibleCount = 0;

    constructor(
        private view: FieldsView,
        public slot: number,
        public slotFields: SlotFields
    ) {
        const hasFields = slotFields.fields.length > 0;
        const state = SLOT_STATES[slotFields.state] ?? {
            label: slotFields.state,
            color: "gray"
        };

        const header = h(
            "div",
            {
                className: "header",
                title: hasFields ? "Show or hide the fields" : ""
            },
            h(
                "span",
                { className: "chevron" },
                hasFields ? svgIcon(ICONS.chevronRight, 16) : null
            ),
            this.bar,
            h(
                "div",
                { className: "title" },
                h("span", { className: "name" }, getSlotName(slotFields)),
                h(
                    "span",
                    { className: "sub" },
                    getSlotDetails(slot, slotFields)
                )
            ),
            this.countText,
            h(
                "span",
                {
                    className: `EezStudio_BB3Plus_StatusPill compact ${state.color}`
                },
                state.label
            )
        );

        this.element = h(
            "div",
            {
                className: "EezStudio_BB3Plus_Card EezStudio_BB3Plus_SlotCard"
            },
            header
        );

        if (!hasFields) {
            setClass(this.element, "no-fields", true);
            return;
        }

        header.addEventListener("click", () => {
            const open = !this.element.classList.contains("open");
            setClass(this.element, "open", open);
            view.setSlotOpen(slot, open);
        });
        setClass(this.element, "open", view.isSlotOpen(slot));

        const tbody = h("tbody");
        for (const field of slotFields.fields) {
            const valueCell = h("td", { className: "value" });
            const row: FieldRow = {
                field,
                element: h(
                    "tr",
                    null,
                    h("td", { className: "name" }, field.name),
                    valueCell,
                    h(
                        "td",
                        { className: "muted" },
                        getFieldTypeName(field.type)
                    ),
                    h(
                        "td",
                        { className: "muted" },
                        getFieldDirectionName(field.direction)
                    ),
                    h("td", { className: "flags" }, ...createFlags(field)),
                    h("td", { className: "muted" }, getSampled(field))
                ),
                valueCell,
                value: undefined,
                changeTime: 0,
                editing: false,
                visible: true
            };
            if (isFieldSettable(field)) {
                valueCell.addEventListener("dblclick", () =>
                    this.startEdit(row)
                );
            }
            this.rows.push(row);
            tbody.appendChild(row.element);
        }

        const columnTitle = (title: string, tooltip?: string) =>
            h("th", { title: tooltip }, title);
        this.table = h(
            "table",
            { className: "EezStudio_BB3Plus_FieldsTable" },
            h(
                "thead",
                null,
                h(
                    "tr",
                    null,
                    columnTitle("Field"),
                    columnTitle(
                        "Value",
                        "Double click a value of a field the module accepts to set it"
                    ),
                    columnTitle("Type"),
                    columnTitle("Dir", "Direction"),
                    columnTitle(
                        "Flags",
                        "P: persistent (saved in the profiles), S: sampled (streamed)"
                    ),
                    columnTitle("Sampled")
                )
            ),
            tbody
        );
        this.element.appendChild(this.table);
        this.visibleCount = this.rows.length;
    }

    update(
        filter: string,
        settable: boolean,
        changedColor: string,
        darkTheme: boolean
    ) {
        if (darkTheme !== this.lastDarkTheme) {
            this.lastDarkTheme = darkTheme;
            const color = getThemeColor(
                this.slotFields.slotColor,
                darkTheme ? DARK_THEME : LIGHT_THEME
            );
            this.bar.style.backgroundColor = color ?? "";
        }

        const now = performance.now();
        const { values, changeTimes } = this.slotFields;

        for (const row of this.rows) {
            const index = row.field.index;
            if (row.editing) {
                continue;
            }

            const value = values[index];
            if (value !== row.value || row.valueCell.firstChild == null) {
                row.value = value;
                setText(
                    row.valueCell,
                    formatFieldValue(row.field, value) || "-"
                );
            }

            const changeTime = changeTimes[index];
            if (changeTime != row.changeTime) {
                row.changeTime = changeTime;
                if (changeTime > 0 && now - changeTime < CHANGE_MARK_TIME) {
                    row.valueCell.animate(
                        [
                            { backgroundColor: changedColor },
                            { backgroundColor: "transparent" }
                        ],
                        { duration: CHANGE_MARK_TIME, easing: "ease-out" }
                    );
                }
            }

            const rowSettable = settable && isFieldSettable(row.field);
            if (row.valueCell.classList.contains("settable") != rowSettable) {
                setClass(row.valueCell, "settable", rowSettable);
                row.valueCell.title = rowSettable ? "Double click to set" : "";
            }
        }

        if (filter != this.lastFilter) {
            this.lastFilter = filter;
            this.visibleCount = 0;
            for (const row of this.rows) {
                row.visible =
                    !filter ||
                    row.field.name.toLowerCase().indexOf(filter) != -1;
                setVisible(row.element, row.visible);
                if (row.visible) {
                    this.visibleCount++;
                }
            }
            const total = this.rows.length;
            setText(
                this.countText,
                total == 0
                    ? ""
                    : filter
                      ? `${this.visibleCount} of ${total} fields`
                      : `${total} fields`
            );
            // while filtering, only the slots with the fields found
            setVisible(this.element, !filter || this.visibleCount > 0);
        }
    }

    setOpen(open: boolean) {
        if (this.table) {
            setClass(this.element, "open", open);
        }
    }

    private startEdit(row: FieldRow) {
        const bb3PlusInstrument = this.view.bb3PlusInstrument;
        if (row.editing || !bb3PlusInstrument.isPushConnected) {
            return;
        }
        row.editing = true;

        const field = row.field;
        const input = h("input", {
            className: "EezStudio_BB3Plus_FieldInput",
            value: getEditText(field, this.slotFields.values[field.index])
        });
        const unit = isFieldFloat(field) ? getUnitName(field.unit) : "";

        let done = false;
        const finish = (commit: boolean) => {
            if (done) {
                return;
            }
            done = true;
            const text = input.value.trim();
            row.editing = false;
            row.value = undefined;
            row.valueCell.replaceChildren();
            setClass(row.valueCell, "editing", false);
            this.view.update();
            if (commit && text) {
                bb3PlusInstrument.setModuleField(this.slot, field, text);
            }
        };

        input.addEventListener("keydown", event => {
            if (event.key == "Enter") {
                finish(true);
            } else if (event.key == "Escape") {
                finish(false);
            }
        });
        input.addEventListener("blur", () => finish(false));

        setClass(row.valueCell, "editing", true);
        row.valueCell.replaceChildren(
            input,
            unit ? h("span", { className: "unit" }, unit) : ""
        );
        input.focus();
        input.select();
    }
}

export class FieldsView extends BB3PlusView {
    private intervalChip;
    private searchChip;
    private countText = h("span", { className: "EezStudio_BB3Plus_Muted" });
    private pushStatus: PushStatus;
    private fieldsError = new ErrorText();
    private setFieldError = new ErrorText();
    private statusSection: HTMLElement;
    private slotContainers: HTMLElement[] = [];
    private sections: (SlotSection | undefined)[] = [];
    private waiting: HTMLElement;
    private noMatch: HTMLElement;
    // the slots the user closed
    private closedSlots = new Set<number>();

    constructor(bb3PlusInstrument: BB3PlusInstrument) {
        super(bb3PlusInstrument);
        this.element.classList.add(
            "EezStudio_BB3Plus_Page",
            "EezStudio_BB3Plus_Fields"
        );

        const { settings } = bb3PlusInstrument;

        this.intervalChip = createChipSelect<number>(
            "Every",
            "BB3+ sends the values that changed at most this often",
            interval => bb3PlusInstrument.setFieldsInterval(interval)
        );
        this.intervalChip.setOptions(
            FIELDS_INTERVALS.map(interval => ({
                value: interval,
                label: `${interval} ms`
            }))
        );

        this.searchChip = createSearchChip(
            "Filter fields",
            "Show only the fields with this text in the name",
            text => bb3PlusInstrument.setFieldsFilter(text)
        );
        this.searchChip.setValue(settings.fieldsFilter);

        this.pushStatus = new PushStatus(bb3PlusInstrument);
        this.statusSection = toolbarStatusSection(
            this.pushStatus.element,
            this.fieldsError.element,
            this.setFieldError.element
        );

        this.waiting = h(
            "div",
            { className: "EezStudio_BB3Plus_Card EezStudio_BB3Plus_Empty" },
            "Waiting for the module fields..."
        );
        this.noMatch = h(
            "div",
            { className: "EezStudio_BB3Plus_Card EezStudio_BB3Plus_Empty" },
            "No field matches the filter."
        );

        const body = h("div", { className: "EezStudio_BB3Plus_FieldsBody" });
        for (let i = 0; i < NUM_SLOTS; i++) {
            const container = h("div", { className: "slot" });
            this.slotContainers.push(container);
            this.sections.push(undefined);
            body.appendChild(container);
        }
        body.append(this.waiting, this.noMatch);

        this.element.append(
            toolbarCard(
                toolbarSection(groupLabel("Update"), this.intervalChip.element),
                toolbarSection(
                    this.searchChip.element,
                    ghostButton(
                        ICONS.expandAll,
                        "Show the fields of all slots",
                        () => this.setAllOpen(true)
                    ),
                    ghostButton(
                        ICONS.collapseAll,
                        "Hide the fields of all slots",
                        () => this.setAllOpen(false)
                    )
                ),
                toolbarSection(this.countText),
                this.statusSection
            ),
            body
        );

        this.listen(["fields", "status"], () => this.update());
        this.update();
    }

    isSlotOpen(slot: number) {
        return !this.closedSlots.has(slot);
    }

    setSlotOpen(slot: number, open: boolean) {
        if (open) {
            this.closedSlots.delete(slot);
        } else {
            this.closedSlots.add(slot);
        }
    }

    private setAllOpen(open: boolean) {
        this.sections.forEach((section, i) => {
            if (section) {
                section.setOpen(open);
                this.setSlotOpen(i + 1, open);
            }
        });
    }

    update() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const { settings } = bb3PlusInstrument;

        this.intervalChip.setValue(settings.fieldsInterval);
        this.searchChip.setValue(settings.fieldsFilter);
        this.pushStatus.update();
        this.fieldsError.update(bb3PlusInstrument.fieldsError);
        this.setFieldError.update(bb3PlusInstrument.setFieldError);
        setVisible(
            this.statusSection,
            [
                this.pushStatus.element,
                this.fieldsError.element,
                this.setFieldError.element
            ].some(element => element.style.display != "none")
        );

        const filter = settings.fieldsFilter.trim().toLowerCase();
        const settable = bb3PlusInstrument.isPushConnected;
        const changedColor =
            getComputedStyle(this.element)
                .getPropertyValue("--bb3plus-changed")
                .trim() || "rgba(242, 191, 51, 0.6)";

        let anyKnown = false;
        let total = 0;
        let found = 0;
        let modules = 0;
        bb3PlusInstrument.fields.slots.forEach((slotFields, i) => {
            let section = this.sections[i];
            if (section?.slotFields !== slotFields) {
                // a new catalog
                section = slotFields
                    ? new SlotSection(this, i + 1, slotFields)
                    : undefined;
                this.sections[i] = section;
                this.slotContainers[i].replaceChildren(
                    ...(section ? [section.element] : [])
                );
            }
            if (section) {
                anyKnown = true;
                section.update(
                    filter,
                    settable,
                    changedColor,
                    bb3PlusInstrument.darkTheme
                );
                total += section.rows.length;
                found += section.visibleCount;
                if (section.rows.length > 0) {
                    modules++;
                }
            }
        });

        setText(
            this.countText,
            !anyKnown
                ? ""
                : filter
                  ? `${found} of ${total} fields`
                  : `${total} fields in ${modules} ${
                        modules == 1 ? "module" : "modules"
                    }`
        );
        setVisible(
            this.waiting,
            !anyKnown && bb3PlusInstrument.isPushConnected
        );
        setVisible(this.noMatch, anyKnown && !!filter && found == 0);
    }
}
