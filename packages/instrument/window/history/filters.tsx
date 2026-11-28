import React from "react";
import {
    observable,
    action,
    makeObservable,
    runInAction,
    computed
} from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { dbQuery } from "eez-studio-shared/db-query";
import { scheduleTask, Priority } from "eez-studio-shared/scheduler";

import {
    PropertyList,
    BooleanProperty,
    ButtonProperty
} from "eez-studio-ui/properties";

import type { IActivityLogEntry } from "instrument/window/history/activity-log";

import type { IAppStore, History } from "instrument/window/history/history";
import type { IHistoryItem } from "instrument/window/history/item";

export type FilterKey =
    | "connectsAndDisconnects"
    | "scpi"
    | "downloadedFiles"
    | "uploadedFiles"
    | "attachedFiles"
    | "charts"
    | "lists"
    | "notes"
    | "launchedScripts"
    | "tabulators"
    | "media";

// the types in the Filters popover, in this order
export const FILTER_GROUPS: {
    label: string;
    types: { key: FilterKey; label: string }[];
}[] = [
    {
        label: "Instrument",
        types: [
            {
                key: "connectsAndDisconnects",
                label: "Connects and disconnects"
            },
            { key: "scpi", label: "SCPI commands and responses" },
            { key: "downloadedFiles", label: "Downloaded files" },
            { key: "uploadedFiles", label: "Uploaded files" },
            { key: "launchedScripts", label: "Launched scripts" }
        ]
    },
    {
        label: "Your additions",
        types: [
            { key: "attachedFiles", label: "Attached files" },
            { key: "notes", label: "Notes" },
            { key: "charts", label: "Charts" },
            { key: "lists", label: "Lists" },
            { key: "tabulators", label: "Tabulators" },
            { key: "media", label: "Audio and video" }
        ]
    }
];

export const ALL_FILTER_KEYS: FilterKey[] = FILTER_GROUPS.flatMap(group =>
    group.types.map(type => type.key)
);

// the quick filter of the history toolbar: presets over the filter set
export type FilterPreset = "all" | "commands" | "captures" | "notes";

export const FILTER_PRESETS: {
    key: FilterPreset;
    label: string;
    types: FilterKey[];
}[] = [
    { key: "all", label: "All", types: ALL_FILTER_KEYS },
    {
        key: "commands",
        label: "Commands",
        types: ["scpi", "launchedScripts", "connectsAndDisconnects"]
    },
    {
        key: "captures",
        label: "Captures & files",
        types: [
            "downloadedFiles",
            "uploadedFiles",
            "attachedFiles",
            "charts",
            "lists",
            "tabulators"
        ]
    },
    { key: "notes", label: "Notes", types: ["notes", "media"] }
];

// the Lists type only for the instruments with lists (and the home history)
export function getVisibleFilterKeys(appStore: IAppStore) {
    const showLists =
        appStore.instrument.id == "0" || !!appStore.instrument.listsProperty;
    return ALL_FILTER_KEYS.filter(key => key != "lists" || showLists);
}

export class Filters {
    connectsAndDisconnects: boolean = true;
    scpi: boolean = true;
    downloadedFiles: boolean = true;
    uploadedFiles: boolean = true;
    attachedFiles: boolean = true;
    charts: boolean = true;
    lists: boolean = true;
    notes: boolean = true;
    launchedScripts: boolean = true;
    tabulators: boolean = true;
    media: boolean = true;

    constructor() {
        makeObservable(this, {
            connectsAndDisconnects: observable,
            scpi: observable,
            downloadedFiles: observable,
            uploadedFiles: observable,
            attachedFiles: observable,
            charts: observable,
            lists: observable,
            notes: observable,
            launchedScripts: observable,
            tabulators: observable,
            media: observable,

            sqlFilter: computed
        });
    }

    setAll = action((value: boolean) => {
        this.connectsAndDisconnects = value;
        this.scpi = value;
        this.downloadedFiles = value;
        this.uploadedFiles = value;
        this.attachedFiles = value;
        this.charts = value;
        this.lists = value;
        this.notes = value;
        this.launchedScripts = value;
        this.tabulators = value;
        this.media = value;
    });

    setFilter = action((key: FilterKey, value: boolean) => {
        this[key] = value;
    });

    // the shown types set to the types of the preset
    applyPreset = action((preset: FilterPreset, visibleKeys: FilterKey[]) => {
        const types = FILTER_PRESETS.find(p => p.key == preset)!.types;
        for (const key of visibleKeys) {
            this[key] = types.indexOf(key) != -1;
        }
    });

    // the preset that matches the shown types, if any
    getMatchingPreset(visibleKeys: FilterKey[]): FilterPreset | undefined {
        return FILTER_PRESETS.find(preset =>
            visibleKeys.every(
                key => this[key] == (preset.types.indexOf(key) != -1)
            )
        )?.key;
    }

    getHiddenCount(visibleKeys: FilterKey[]) {
        return visibleKeys.filter(key => !this[key]).length;
    }

    filterActivityLogEntry(activityLogEntry: IActivityLogEntry): boolean {
        if (this.connectsAndDisconnects) {
            if (
                [
                    "instrument/created",
                    "instrument/restored",
                    "instrument/connected",
                    "instrument/connect-failed",
                    "instrument/disconnected"
                ].indexOf(activityLogEntry.type) !== -1
            ) {
                return true;
            }
        }

        if (this.scpi) {
            if (
                ["instrument/request", "instrument/answer"].indexOf(
                    activityLogEntry.type
                ) !== -1
            ) {
                return true;
            }
        }

        if (this.downloadedFiles) {
            if (activityLogEntry.type === "instrument/file-download") {
                return true;
            }
        }

        if (this.uploadedFiles) {
            if (activityLogEntry.type === "instrument/file-upload") {
                return true;
            }
        }

        if (this.attachedFiles) {
            if (activityLogEntry.type === "instrument/file-attachment") {
                return true;
            }
        }

        if (this.charts) {
            if (
                activityLogEntry.type === "instrument/chart" ||
                activityLogEntry.type === "instrument/plotter" ||
                activityLogEntry.type === "instrument/plotly"
            ) {
                return true;
            }
        }

        if (this.lists) {
            if (activityLogEntry.type === "instrument/list") {
                return true;
            }
        }

        if (this.notes) {
            if (activityLogEntry.type === "activity-log/note") {
                return true;
            }
        }

        if (this.launchedScripts) {
            if (activityLogEntry.type === "instrument/script") {
                return true;
            }
        }

        if (this.tabulators) {
            if (activityLogEntry.type === "instrument/tabulator") {
                return true;
            }
        }

        if (this.media) {
            if (activityLogEntry.type === "activity-log/media") {
                return true;
            }
        }

        return false;
    }

    get allSelected() {
        return (
            this.connectsAndDisconnects &&
            this.scpi &&
            this.downloadedFiles &&
            this.uploadedFiles &&
            this.attachedFiles &&
            this.charts &&
            this.lists &&
            this.notes &&
            this.launchedScripts &&
            this.tabulators &&
            this.media
        );
    }

    get allDeselected() {
        return !(
            this.connectsAndDisconnects ||
            this.scpi ||
            this.downloadedFiles ||
            this.uploadedFiles ||
            this.attachedFiles ||
            this.charts ||
            this.lists ||
            this.notes ||
            this.launchedScripts ||
            this.tabulators ||
            this.media
        );
    }

    get sqlFilter() {
        const types: string[] = [];

        if (this.allSelected) {
            return "1";
        }

        let additionalCondition = "";

        if (this.connectsAndDisconnects) {
            types.push(
                "instrument/created",
                "instrument/restored",
                "instrument/connected",
                "instrument/connect-failed",
                "instrument/disconnected"
            );
        }

        if (this.scpi) {
            types.push("instrument/request", "instrument/answer");
        }

        if (this.downloadedFiles) {
            types.push("instrument/file-download");
        }

        if (this.uploadedFiles) {
            types.push("instrument/file-upload");
        }

        if (this.attachedFiles) {
            types.push("instrument/file-attachment");
        }

        if (this.charts) {
            types.push("instrument/chart");
            types.push("instrument/plotter");
            types.push("instrument/plotly");
        }

        if (this.lists) {
            types.push("instrument/list");
        }

        if (this.notes) {
            types.push("activity-log/note");
        }

        if (this.launchedScripts) {
            types.push("instrument/script");
        }

        if (this.tabulators) {
            types.push("instrument/tabulator");
        }

        if (this.media) {
            types.push("activity-log/media");

            const typesThatSupportMediaNotes =
                "type = 'instrument/plotly' or type = 'instrument/tabulator' or type = 'instrument/chart' or type = 'instrument/file-download' or type = 'instrument/file-upload' or type = 'instrument/received'";

            additionalCondition = ` OR (${typesThatSupportMediaNotes}) and json_valid(message) and json_extract(message, '$.mediaNote') is not null`;
        }

        if (types.length > 0) {
            return (
                "(" +
                types.map(type => `type == '${type}'`).join(" OR ") +
                additionalCondition +
                ")"
            );
        } else {
            return "0";
        }
    }
}

export class FilterStats {
    connectsAndDisconnects = 0;
    scpi = 0;
    downloadedFiles = 0;
    uploadedFiles = 0;
    attachedFiles = 0;
    charts = 0;
    lists = 0;
    notes = 0;
    launchedScripts = 0;
    tabulators = 0;
    media = 0;

    constructor(public history: History) {
        makeObservable(this, {
            connectsAndDisconnects: observable,
            scpi: observable,
            downloadedFiles: observable,
            uploadedFiles: observable,
            attachedFiles: observable,
            charts: observable,
            lists: observable,
            notes: observable,
            launchedScripts: observable,
            tabulators: observable,
            media: observable,
            add: action
        });

        this.update();
    }

    update() {
        runInAction(() => {
            this.connectsAndDisconnects = 0;
            this.scpi = 0;
            this.downloadedFiles = 0;
            this.uploadedFiles = 0;
            this.attachedFiles = 0;
            this.charts = 0;
            this.lists = 0;
            this.notes = 0;
            this.launchedScripts = 0;
            this.tabulators = 0;
            this.media = 0;
        });

        scheduleTask("Get filter stats", Priority.Lowest, async () => {
            const rows = await dbQuery(
                "Get filter stats",
                `SELECT
                            type, count(*) AS count
                        FROM
                            ${this.history.table} AS T1
                        WHERE
                            ${this.history.oidWhereClause} AND NOT deleted
                        GROUP BY
                            type`
            ).all();

            rows.forEach(row => {
                this.add(row.type, Number(row.count));
            });
        });
    }

    add(type: string, amount: number) {
        if (
            [
                "instrument/created",
                "instrument/restored",
                "instrument/connected",
                "instrument/connect-failed",
                "instrument/disconnected"
            ].indexOf(type) !== -1
        ) {
            this.connectsAndDisconnects += amount;
        } else if (
            ["instrument/request", "instrument/answer"].indexOf(type) !== -1
        ) {
            this.scpi += amount;
        } else if (type === "instrument/file-download") {
            this.downloadedFiles += amount;
        } else if (type === "instrument/file-upload") {
            this.uploadedFiles += amount;
        } else if (type === "instrument/file-attachment") {
            this.attachedFiles += amount;
        } else if (
            type === "instrument/chart" ||
            type === "instrument/plotter" ||
            type === "instrument/plotly"
        ) {
            this.charts += amount;
        } else if (type === "instrument/list") {
            this.lists += amount;
        } else if (type === "activity-log/note") {
            this.notes += amount;
        } else if (type === "instrument/script") {
            this.launchedScripts += amount;
        } else if (type === "instrument/tabulator") {
            this.tabulators += amount;
        } else if (type === "activity-log/media") {
            this.media += amount;
        }
    }

    onHistoryItemCreated(historyItem: IHistoryItem) {
        this.add(historyItem.type, 1);
    }

    onHistoryItemRemoved(historyItem: IHistoryItem) {
        this.add(historyItem.type, -1);
    }
}

export const FiltersComponent = observer(
    class FiltersComponent extends React.Component<{ appStore: IAppStore }> {
        render() {
            const filterStats = this.props.appStore.history.filterStats;

            return (
                <div className="EezStudio_FiltersComponentContainer">
                    <PropertyList>
                        <BooleanProperty
                            name={`Connects and disconnects (${filterStats.connectsAndDisconnects})`}
                            value={
                                this.props.appStore.filters
                                    .connectsAndDisconnects
                            }
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.connectsAndDisconnects =
                                        value)
                            )}
                        />
                        <BooleanProperty
                            name={`SCPI commands and responses (${filterStats.scpi})`}
                            value={this.props.appStore.filters.scpi}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.scpi = value)
                            )}
                        />
                        <BooleanProperty
                            name={`Downloaded files (${filterStats.downloadedFiles})`}
                            value={this.props.appStore.filters.downloadedFiles}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.downloadedFiles =
                                        value)
                            )}
                        />
                        <BooleanProperty
                            name={`Uploaded files (${filterStats.uploadedFiles})`}
                            value={this.props.appStore.filters.uploadedFiles}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.uploadedFiles =
                                        value)
                            )}
                        />
                        <BooleanProperty
                            name={`Attached files (${filterStats.attachedFiles})`}
                            value={this.props.appStore.filters.attachedFiles}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.attachedFiles =
                                        value)
                            )}
                        />
                        <BooleanProperty
                            name={`Charts (${filterStats.charts})`}
                            value={this.props.appStore.filters.charts}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.charts = value)
                            )}
                        />

                        {(this.props.appStore.instrument.id == "0" ||
                            this.props.appStore.instrument.listsProperty) && (
                            <BooleanProperty
                                name={`Lists (${filterStats.lists})`}
                                value={this.props.appStore.filters.lists}
                                onChange={action(
                                    (value: boolean) =>
                                        (this.props.appStore.filters.lists =
                                            value)
                                )}
                            />
                        )}
                        <BooleanProperty
                            name={`Notes (${filterStats.notes})`}
                            value={this.props.appStore.filters.notes}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.notes = value)
                            )}
                        />
                        <BooleanProperty
                            name={`Launched scripts (${filterStats.launchedScripts})`}
                            value={this.props.appStore.filters.launchedScripts}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.launchedScripts =
                                        value)
                            )}
                        />

                        <BooleanProperty
                            name={`Tabulators (${filterStats.tabulators})`}
                            value={this.props.appStore.filters.tabulators}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.tabulators =
                                        value)
                            )}
                        />

                        <BooleanProperty
                            name={`Audio and video (${filterStats.media})`}
                            value={this.props.appStore.filters.media}
                            onChange={action(
                                (value: boolean) =>
                                    (this.props.appStore.filters.media = value)
                            )}
                        />

                        <ButtonProperty
                            name="Select All"
                            className="btn-secondary"
                            onChange={() =>
                                this.props.appStore.filters.setAll(true)
                            }
                            disabled={this.props.appStore.filters.allSelected}
                        ></ButtonProperty>

                        <ButtonProperty
                            name="Deselect All"
                            className="btn-secondary"
                            onChange={() =>
                                this.props.appStore.filters.setAll(false)
                            }
                            disabled={this.props.appStore.filters.allDeselected}
                        ></ButtonProperty>
                    </PropertyList>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

// The Filters popover of the history toolbar: the types in two groups with
// their counts, changes apply immediately.
export const FiltersPopoverContent = observer(
    class FiltersPopoverContent extends React.Component<{
        appStore: IAppStore;
    }> {
        render() {
            const { appStore } = this.props;
            const filters = appStore.filters;
            const filterStats = appStore.history.filterStats;
            const visibleKeys = getVisibleFilterKeys(appStore);
            const hiddenCount = filters.getHiddenCount(visibleKeys);

            return (
                <div className="EezStudio_Term_Filters">
                    <div className="EezStudio_Term_FiltersHeader">
                        <span>Show in history</span>
                        <button
                            type="button"
                            className="EezStudio_Term_Link"
                            onClick={() =>
                                filters.applyPreset("all", visibleKeys)
                            }
                        >
                            All
                        </button>
                        <button
                            type="button"
                            className="EezStudio_Term_Link"
                            onClick={() => {
                                for (const key of visibleKeys) {
                                    filters.setFilter(key, false);
                                }
                            }}
                        >
                            None
                        </button>
                    </div>
                    {FILTER_GROUPS.map(group => (
                        <div
                            key={group.label}
                            className="EezStudio_Term_FiltersGroup"
                            role="group"
                            aria-label={group.label}
                        >
                            <div className="EezStudio_Term_SectionLabel">
                                {group.label}
                            </div>
                            {group.types
                                .filter(
                                    type => visibleKeys.indexOf(type.key) != -1
                                )
                                .map(type => {
                                    const count = filterStats[type.key];
                                    return (
                                        <label
                                            key={type.key}
                                            className={classNames(
                                                "EezStudio_Term_FilterRow",
                                                { empty: count <= 0 }
                                            )}
                                        >
                                            <input
                                                type="checkbox"
                                                className="form-check-input"
                                                checked={filters[type.key]}
                                                onChange={event =>
                                                    filters.setFilter(
                                                        type.key,
                                                        event.target.checked
                                                    )
                                                }
                                            />
                                            <span className="EezStudio_Term_FilterLabel">
                                                {type.label}
                                            </span>
                                            <span className="EezStudio_Term_FilterCount">
                                                {Math.max(0, count)}
                                            </span>
                                        </label>
                                    );
                                })}
                        </div>
                    ))}
                    <div className="EezStudio_Term_FiltersFooter">
                        {hiddenCount == 0
                            ? "All types shown"
                            : `${hiddenCount} ${
                                  hiddenCount == 1 ? "type" : "types"
                              } hidden`}
                        {" · types with nothing in them are greyed out"}
                    </div>
                </div>
            );
        }
    }
);
