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
    getUnitName,
    isFieldFloat,
    formatNumber,
    FIELD_FLAG_PERSISTENT,
    FIELD_FLAG_SAMPLED
} from "instrument/bb3plus/fields-model";
import {
    buildFieldTree,
    FieldTreeGroup
} from "instrument/bb3plus/field-tree";
import {
    getThemeColor,
    DARK_THEME,
    LIGHT_THEME
} from "instrument/window/waveform/ui/labels";
import { NUM_SLOTS, BB3_SLOT } from "instrument/bb3plus/push-protocol";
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
} from "instrument/window/waveform/ui/toolbar";

// a changed value is marked for this long (ms), fading out in steps: a smooth
// fade would draw the window 60 times per second
const CHANGE_MARK_TIME = 1000;
const CHANGE_MARK_STEPS = 5;

// a value of up to this many characters fits into the value column
const SHORT_VALUE_LENGTH = 16;

// Only the rows in the view are updated, and those up to this far (px) from it:
// they are up to date when they are scrolled into the view.
const VIEW_MARGIN = 200;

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

// "Slot 1 · <label> · Envox · firmware 0.13 · SN ...", without the slot and
// the label for BB3+ itself ("Envox · firmware 1.0 · SN ...")
function getSlotDetails(slot: number, slotFields: SlotFields) {
    const parts: string[] = [];
    const label = slotFields.slotLabel;
    if (slot != BB3_SLOT) {
        parts.push(`Slot ${slot}`);
    }
    if (
        slot != BB3_SLOT &&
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

// "2 modules", "2 modules and BB3+", "BB3+"
function getSourcesText(modules: number, bb3Fields: boolean) {
    const modulesText = `${modules} ${modules == 1 ? "module" : "modules"}`;
    if (!bb3Fields) {
        return modulesText;
    }
    return modules > 0 ? `${modulesText} and BB3+` : "BB3+";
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

// the indent of the field names (px): the first column is under the chevron
// of the slot header, a level of the tree goes this much to the right
const NAME_INDENT = 36;
const LEVEL_INDENT = 18;

interface GroupRow {
    group: FieldTreeGroup;
    parent: GroupRow | undefined;
    element: HTMLTableRowElement;
    open: boolean;
    // a field in it passes the filter
    matches: boolean;
}

interface FieldRow {
    field: FieldInfo;
    parent: GroupRow | undefined;
    element: HTMLTableRowElement;
    valueCell: HTMLTableCellElement;
    // the value in the cell, as large as the cell
    valueText: HTMLElement;
    // in the view or near it (VIEW_MARGIN)
    inView: boolean;
    // what is shown
    value: Buffer | undefined;
    changeTime: number;
    editing: boolean;
    // passes the filter
    visible: boolean;
}

// the groups the row is in are open
function isInOpenGroups(parent: GroupRow | undefined) {
    for (let group = parent; group; group = group.parent) {
        if (!group.open) {
            return false;
        }
    }
    return true;
}

// the card of a slot: a header (its color, the module, the state) and the
// table of the fields, a tree of the field groups (i.funcgen.frequency in the
// group funcgen of the group i); made again for a new catalog
class SlotSection {
    element: HTMLElement;
    rows: FieldRow[] = [];
    groupRows: GroupRow[] = [];
    private bar = h("span", { className: "bar" });
    private countText = h("span", { className: "count" });
    private table: HTMLTableElement | undefined;
    private lastFilter: string | undefined;
    private lastDarkTheme: boolean | undefined;
    // the rows that pass the filter
    visibleCount = 0;

    // the fields of a module can be set (DEBUg:MODule:FIELd), the BB3+ fields
    // can't
    private get fieldsSettable() {
        return this.slot != BB3_SLOT;
    }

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
        const groupRows = new Map<FieldTreeGroup, GroupRow>();
        for (const treeRow of buildFieldTree(
            slotFields.fields,
            field => field.name
        )) {
            if (treeRow.kind == "group") {
                const group = treeRow.group;
                const groupRow: GroupRow = {
                    group,
                    parent: group.parent && groupRows.get(group.parent),
                    element: h(
                        "tr",
                        { className: "group", title: group.path },
                        h(
                            "td",
                            {
                                className: "name",
                                colSpan: 6,
                                style: {
                                    paddingLeft: `${
                                        NAME_INDENT +
                                        (group.depth - 1) * LEVEL_INDENT
                                    }px`
                                }
                            },
                            h(
                                "span",
                                { className: "group-chevron" },
                                svgIcon(ICONS.chevronRight, 14)
                            ),
                            group.label
                        )
                    ),
                    open: view.isGroupOpen(slot, group.path),
                    matches: true
                };
                setClass(groupRow.element, "open", groupRow.open);
                groupRow.element.addEventListener("click", () =>
                    this.setGroupOpen(groupRow, !groupRow.open)
                );
                groupRows.set(group, groupRow);
                this.groupRows.push(groupRow);
                tbody.appendChild(groupRow.element);
                continue;
            }

            const field = treeRow.field;
            const valueText = h("div", { className: "text" }, "-");
            const valueCell = h("td", { className: "value" }, valueText);
            const row: FieldRow = {
                field,
                parent: treeRow.parent && groupRows.get(treeRow.parent),
                element: h(
                    "tr",
                    null,
                    h(
                        "td",
                        {
                            className: "name",
                            title: treeRow.depth > 0 ? field.name : undefined,
                            style:
                                treeRow.depth > 0
                                    ? {
                                          paddingLeft: `${
                                              NAME_INDENT +
                                              treeRow.depth * LEVEL_INDENT
                                          }px`
                                      }
                                    : undefined
                        },
                        treeRow.label
                    ),
                    valueCell,
                    h(
                        "td",
                        { className: "muted" },
                        getFieldTypeName(field.type)
                    ),
                    h("td", { className: "flags" }, ...createFlags(field)),
                    h("td", { className: "muted" }, getSampled(field))
                ),
                valueCell,
                valueText,
                inView: false,
                value: undefined,
                changeTime: 0,
                editing: false,
                visible: true
            };
            if (this.fieldsSettable) {
                valueCell.addEventListener("dblclick", () =>
                    this.startEdit(row)
                );
            }
            this.rows.push(row);
            tbody.appendChild(row.element);
            view.observeRow(row);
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
        this.showRows();
    }

    private setGroupOpen(groupRow: GroupRow, open: boolean) {
        groupRow.open = open;
        setClass(groupRow.element, "open", open);
        this.view.setGroupOpen(this.slot, groupRow.group.path, open);
        this.showRows();
    }

    setAllGroupsOpen(open: boolean) {
        for (const groupRow of this.groupRows) {
            groupRow.open = open;
            setClass(groupRow.element, "open", open);
            this.view.setGroupOpen(this.slot, groupRow.group.path, open);
        }
        this.showRows();
    }

    // a row is shown if it passes the filter (a group: a field in it does)
    // and its groups are open; while filtering all the groups are open, so
    // the fields found are seen
    private showRows() {
        const filtering = !!this.lastFilter;
        for (const groupRow of this.groupRows) {
            groupRow.matches = false;
        }
        for (const row of this.rows) {
            if (row.visible) {
                for (let group = row.parent; group; group = group.parent) {
                    group.matches = true;
                }
            }
        }
        for (const groupRow of this.groupRows) {
            setVisible(
                groupRow.element,
                groupRow.matches &&
                    (filtering || isInOpenGroups(groupRow.parent))
            );
            setClass(groupRow.element, "open", filtering || groupRow.open);
        }
        for (const row of this.rows) {
            setVisible(
                row.element,
                row.visible && (filtering || isInOpenGroups(row.parent))
            );
        }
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
            // out of the view only the first value is set
            if (row.editing || (!row.inView && row.value)) {
                continue;
            }

            const value = values[index];
            if (value !== row.value) {
                row.value = value;
                const text = formatFieldValue(row.field, value) || "-";
                setText(row.valueText, text);
                setClass(
                    row.valueText,
                    "long",
                    text.length > SHORT_VALUE_LENGTH
                );
            }

            const changeTime = changeTimes[index];
            if (changeTime != row.changeTime) {
                row.changeTime = changeTime;
                if (changeTime > 0 && now - changeTime < CHANGE_MARK_TIME) {
                    row.valueText.animate(
                        [
                            {
                                backgroundColor: changedColor,
                                easing: "ease-out"
                            },
                            { backgroundColor: "transparent" }
                        ],
                        {
                            // the fade starts at the change, the row can
                            // come into the view after it
                            delay: changeTime - now,
                            duration: CHANGE_MARK_TIME,
                            easing: `steps(${CHANGE_MARK_STEPS})`
                        }
                    );
                }
            }

            const rowSettable = settable && this.fieldsSettable;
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
                if (row.visible) {
                    this.visibleCount++;
                }
            }
            this.showRows();
            const total = this.rows.length;
            setText(
                this.countText,
                total == 0
                    ? ""
                    : filter
                      ? `${this.visibleCount} of ${total} fields`
                      : `${total} ${total == 1 ? "field" : "fields"}`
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
            row.valueCell.replaceChildren(row.valueText);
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
    // the field groups the user closed: "<slot> <group path>"
    private closedGroups = new Set<string>();
    // finds out which rows are in the view
    private rowObserver: IntersectionObserver;
    private observedRows = new WeakMap<Element, FieldRow>();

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
        // by the slot number, BB3+ itself (BB3_SLOT) first
        for (let i = 0; i <= NUM_SLOTS; i++) {
            const container = h("div", { className: "slot" });
            this.slotContainers.push(container);
            this.sections.push(undefined);
            body.appendChild(container);
        }
        body.append(this.waiting, this.noMatch);

        this.rowObserver = new IntersectionObserver(
            entries => this.onRowsInView(entries),
            { root: body, rootMargin: `${VIEW_MARGIN}px` }
        );
        this.addDisposer(() => this.rowObserver.disconnect());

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

    observeRow(row: FieldRow) {
        this.observedRows.set(row.element, row);
        this.rowObserver.observe(row.element);
    }

    private onRowsInView(entries: IntersectionObserverEntry[]) {
        if (!this.isVisible) {
            // the same rows are in the view when it is shown again
            return;
        }
        for (const entry of entries) {
            const row = this.observedRows.get(entry.target);
            if (row) {
                row.inView = entry.isIntersecting;
            }
        }
        if (entries.some(entry => entry.isIntersecting)) {
            this.update();
        }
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

    isGroupOpen(slot: number, path: string) {
        return !this.closedGroups.has(`${slot} ${path}`);
    }

    setGroupOpen(slot: number, path: string, open: boolean) {
        if (open) {
            this.closedGroups.delete(`${slot} ${path}`);
        } else {
            this.closedGroups.add(`${slot} ${path}`);
        }
    }

    // all the fields: the slots and their groups open; or the slots closed
    private setAllOpen(open: boolean) {
        this.sections.forEach((section, i) => {
            if (section) {
                section.setOpen(open);
                this.setSlotOpen(i + 1, open);
                if (open) {
                    section.setAllGroupsOpen(true);
                }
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
        let bb3Fields = false;
        bb3PlusInstrument.fields.slots.forEach((slotFields, i) => {
            let section = this.sections[i];
            if (section?.slotFields !== slotFields) {
                // a new catalog
                section = slotFields
                    ? new SlotSection(this, i, slotFields)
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
                    if (i == BB3_SLOT) {
                        bb3Fields = true;
                    } else {
                        modules++;
                    }
                }
            }
        });

        setText(
            this.countText,
            !anyKnown
                ? ""
                : filter
                  ? `${found} of ${total} fields`
                  : `${total} fields in ${getSourcesText(modules, bb3Fields)}`
        );
        setVisible(
            this.waiting,
            !anyKnown && bb3PlusInstrument.isPushConnected
        );
        setVisible(this.noMatch, anyKnown && !!filter && found == 0);
    }
}
