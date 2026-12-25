// Unified History / Scrapbook preview & interactive New Chart Component host
// for all DLOG and lazily-converted legacy chart history items.

import React from "react";
import {
    autorun,
    IReactionDisposer,
    observable,
    action,
    runInAction,
    makeObservable
} from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { settingsController } from "home/settings";
import type { IStore } from "eez-studio-shared/store";
import { MIME_EEZ_DLOG } from "instrument/connection/file-type";
import {
    activityLogStore,
    logUpdate
} from "instrument/window/history/activity-log";
import type { IAppStore } from "instrument/window/history/history";
import { HistoryItemPreview } from "instrument/window/history/item-preview";

import { DlogChartModel } from "instrument/window/waveform/ui/dlog-chart-model";
import {
    ScopeView,
    renderScopeThumbnail
} from "instrument/window/waveform/ui/ScopeView";

export const THUMBNAIL_WIDTH = 800;
export const THUMBNAIL_HEIGHT = 480;

export interface IDlogChartHistoryItem {
    id: string;
    oid: string;
    store: IStore;
    message: string;
    readonly messageObject: any;
    readonly thumbnail: Buffer | undefined;
    setThumbnail(thumbnail: Buffer | undefined): void;
    getDlogData(): Buffer | undefined;
    saveEditedDlog(
        dlogData: Buffer,
        thumbnail: Buffer,
        theme: "dark" | "light"
    ): void;
    saveThumbnailOnly(thumbnail: Buffer, theme: "dark" | "light"): void;
}

// Helper for HistoryItem subclasses to persist thumbnail without modifying
// legacy data/type (used on first view or theme change).
export function persistChartThumbnailOnly(
    item: {
        id: string;
        oid: string;
        store: IStore;
        message: string;
        messageObject: any;
        setThumbnail(thumbnail: Buffer | undefined): void;
    },
    thumbnail: Buffer,
    theme: "dark" | "light"
) {
    const msg = Object.assign({}, item.messageObject, {
        thumbnailTheme: theme
    });
    item.setThumbnail(thumbnail);
    logUpdate(
        item.store,
        {
            id: item.id,
            oid: item.oid,
            message: JSON.stringify(msg),
            thumbnail
        },
        { undoable: false }
    );
}

// Helper to persist an edited chart in DLOG file format along with its updated
// 800x480 PNG thumbnail.
export function persistEditedDlogChart(
    item: {
        id: string;
        oid: string;
        store: IStore;
        message: string;
        messageObject: any;
        setData(data: any): void;
        setThumbnail(thumbnail: Buffer | undefined): void;
    },
    dlogData: Buffer,
    thumbnail: Buffer,
    theme: "dark" | "light",
    extraMessageCleanup?: (msg: any) => void
) {
    const msg = Object.assign({}, item.messageObject);
    msg.state = "success";
    msg.fileType = { ext: "dlog", mime: MIME_EEZ_DLOG };
    msg.dataLength = dlogData.length;
    msg.thumbnailTheme = theme;
    // Legacy Old Chart UI state is now stored inside DLOG binary meta fields
    delete msg.viewOptions;
    delete msg.rulers;
    delete msg.measurements;
    if (extraMessageCleanup) {
        extraMessageCleanup(msg);
    }

    item.setData(dlogData);
    item.setThumbnail(thumbnail);

    logUpdate(
        item.store,
        {
            id: item.id,
            oid: item.oid,
            message: JSON.stringify(msg),
            data: dlogData,
            thumbnail
        },
        { undoable: false }
    );
}

////////////////////////////////////////////////////////////////////////////////
// Throttled background thumbnail generation queue (1 item per animation frame)

interface ThumbnailJob {
    key: string;
    item: IDlogChartHistoryItem;
    dark: boolean;
}

const pendingJobKeys = new Set<string>();
const failedJobKeys = observable.set<string>();
const jobQueue: ThumbnailJob[] = [];
let queueScheduled = false;

function processNextThumbnailJob() {
    queueScheduled = false;
    const job = jobQueue.shift();
    if (!job) {
        return;
    }
    pendingJobKeys.delete(job.key);

    try {
        const theme = job.dark ? "dark" : "light";
        const dlogData = job.item.getDlogData();
        if (dlogData && dlogData.length >= 16) {
            const model = new DlogChartModel(dlogData, job.dark);
            const png = renderScopeThumbnail(
                model,
                THUMBNAIL_WIDTH,
                THUMBNAIL_HEIGHT
            );
            job.item.saveThumbnailOnly(png, theme);
        } else {
            runInAction(() => failedJobKeys.add(job.key));
        }
    } catch (err) {
        console.error("Failed to generate chart thumbnail:", err);
        runInAction(() => failedJobKeys.add(job.key));
    }

    if (jobQueue.length > 0 && !queueScheduled) {
        queueScheduled = true;
        requestAnimationFrame(processNextThumbnailJob);
    }
}

export function scheduleChartThumbnail(
    item: IDlogChartHistoryItem,
    dark: boolean
) {
    const theme = dark ? "dark" : "light";
    const key = `${item.store.storeName}:${item.id}:${theme}`;
    if (pendingJobKeys.has(key) || failedJobKeys.has(key)) {
        return;
    }
    pendingJobKeys.add(key);
    jobQueue.push({ key, item, dark });
    if (!queueScheduled) {
        queueScheduled = true;
        requestAnimationFrame(processNextThumbnailJob);
    }
}

export function clearChartThumbnailFailure(item: IDlogChartHistoryItem) {
    runInAction(() => {
        failedJobKeys.delete(`${item.store.storeName}:${item.id}:dark`);
        failedJobKeys.delete(`${item.store.storeName}:${item.id}:light`);
    });
}

////////////////////////////////////////////////////////////////////////////////
// Thumbnail image component (History list 600x360px and Scrapbook)

export const DlogChartThumbnail = observer(
    class DlogChartThumbnail extends React.Component<{
        historyItem: IDlogChartHistoryItem;
        variant: "feed" | "scrapbook";
    }> {
        private ensureThumbnail() {
            const { historyItem } = this.props;
            const dark = settingsController.isDarkTheme;
            const theme = dark ? "dark" : "light";
            const stored = historyItem.thumbnail;
            const storedTheme = historyItem.messageObject?.thumbnailTheme;

            if (!stored || stored.length === 0 || storedTheme !== theme) {
                scheduleChartThumbnail(historyItem, dark);
            }
        }

        componentDidMount() {
            this.ensureThumbnail();
        }

        componentDidUpdate() {
            this.ensureThumbnail();
        }

        render() {
            const { historyItem, variant } = this.props;
            // Observe theme & thumbnail reactively
            const dark = settingsController.isDarkTheme;
            const theme = dark ? "dark" : "light";
            const stored = historyItem.thumbnail;
            const storedTheme = historyItem.messageObject?.thumbnailTheme;

            if (!stored || stored.length === 0 || storedTheme !== theme) {
                scheduleChartThumbnail(historyItem, dark);
            }

            if (stored && stored.length > 0) {
                const base64 = Buffer.isBuffer(stored)
                    ? stored.toString("base64")
                    : Buffer.from(stored as any).toString("base64");
                return (
                    <img
                        className={
                            variant === "feed"
                                ? "EezStudio_DlogThumbnail_Image"
                                : "EezStudio_DlogThumbnail_ScrapbookImage"
                        }
                        src={`data:image/png;base64,${base64}`}
                        draggable={false}
                        alt="Chart preview"
                    />
                );
            }

            const key = `${historyItem.store.storeName}:${historyItem.id}:${theme}`;
            if (failedJobKeys.has(key)) {
                return (
                    <div
                        className={
                            variant === "feed"
                                ? "EezStudio_DlogThumbnail_Placeholder"
                                : "EezStudio_DlogThumbnail_ScrapbookPlaceholder"
                        }
                    >
                        No chart data
                    </div>
                );
            }

            return (
                <div
                    className={
                        variant === "feed"
                            ? "EezStudio_DlogThumbnail_Placeholder"
                            : "EezStudio_DlogThumbnail_ScrapbookPlaceholder"
                    }
                >
                    Generating chart preview…
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////
// Full interactive New Chart Component (ScopeView in DLOG mode)

export class DlogScopeHost extends React.Component<{
    dlogData: Buffer | Uint8Array;
    onSave?: (
        dlogData: Buffer,
        thumbnail: Buffer,
        theme: "dark" | "light"
    ) => void;
    // the one whose history has the chart
    instrumentId?: string;
    className?: string;
}> {
    private hostRef = React.createRef<HTMLDivElement>();
    private model: DlogChartModel | undefined;
    private view: ScopeView | undefined;
    private themeDisposer: IReactionDisposer | undefined;
    private editDisposer: (() => void) | undefined;
    private saveTimer: any;

    private flushSave = () => {
        if (this.saveTimer != undefined) {
            clearTimeout(this.saveTimer);
            this.saveTimer = undefined;
        }
        if (!this.model || !this.model.dirty || !this.props.onSave) {
            return;
        }
        try {
            const dlogBuffer = this.model.toDlogBuffer();
            const dark = settingsController.isDarkTheme;
            const thumbnail = renderScopeThumbnail(
                this.model,
                THUMBNAIL_WIDTH,
                THUMBNAIL_HEIGHT
            );
            this.model.dirty = false;
            this.props.onSave(dlogBuffer, thumbnail, dark ? "dark" : "light");
        } catch (err) {
            console.error("Failed to save DLOG chart edits:", err);
        }
    };

    private mountScope() {
        this.unmountScope();
        const host = this.hostRef.current;
        if (!host || !this.props.dlogData || this.props.dlogData.length < 16) {
            return;
        }
        try {
            const model = new DlogChartModel(
                this.props.dlogData,
                settingsController.isDarkTheme,
                undefined,
                this.props.instrumentId
            );
            const view = new ScopeView(model);
            host.replaceChildren(view.element);
            view.mounted();

            this.model = model;
            this.view = view;

            this.themeDisposer = autorun(() => {
                model.setDarkTheme(settingsController.isDarkTheme);
            });

            if (this.props.onSave) {
                this.editDisposer = model.onEdit(() => {
                    if (this.saveTimer != undefined) {
                        clearTimeout(this.saveTimer);
                    }
                    this.saveTimer = setTimeout(this.flushSave, 600);
                });
            }
        } catch (err) {
            console.error("Failed to open DLOG chart:", err);
        }
    }

    private unmountScope() {
        this.flushSave();
        if (this.editDisposer) {
            this.editDisposer();
            this.editDisposer = undefined;
        }
        if (this.themeDisposer) {
            this.themeDisposer();
            this.themeDisposer = undefined;
        }
        if (this.view) {
            this.view.destroy();
            this.view = undefined;
        }
        this.model = undefined;
    }

    componentDidMount() {
        this.mountScope();
    }

    componentDidUpdate(prevProps: { dlogData: Buffer | Uint8Array }) {
        if (prevProps.dlogData !== this.props.dlogData) {
            this.mountScope();
        }
    }

    componentWillUnmount() {
        this.unmountScope();
    }

    render() {
        return (
            <div
                ref={this.hostRef}
                className={classNames(
                    "EezStudio_Scope_Host EezStudio_DlogScopeHost",
                    this.props.className
                )}
            />
        );
    }
}

////////////////////////////////////////////////////////////////////////////////
// HistoryItemPreview wrapper: thumbnail in list (600x360px), ScopeView on open

export const DlogChartPreview = observer(
    class DlogChartPreview extends React.Component<{
        appStore: IAppStore;
        historyItem: IDlogChartHistoryItem;
        className?: string;
    }> {
        zoom: boolean = false;
        private openedDlogData: Buffer | undefined;

        constructor(props: any) {
            super(props);
            makeObservable(this, {
                zoom: observable,
                toggleZoom: action.bound
            });
        }

        toggleZoom() {
            if (!this.zoom) {
                this.openedDlogData = this.props.historyItem.getDlogData();
                if (!this.openedDlogData) {
                    return;
                }
            } else {
                this.openedDlogData = undefined;
            }
            this.zoom = !this.zoom;
        }

        onSave = (
            dlogData: Buffer,
            thumbnail: Buffer,
            theme: "dark" | "light"
        ) => {
            this.props.historyItem.saveEditedDlog(dlogData, thumbnail, theme);
        };

        render() {
            const { historyItem } = this.props;
            const className = classNames(
                "EezStudio_DlogChartPreview",
                this.props.className
            );

            return (
                <HistoryItemPreview
                    className={className}
                    zoom={this.zoom}
                    toggleZoom={this.toggleZoom}
                    enableUnzoomWithEsc={false}
                >
                    {this.zoom && this.openedDlogData ? (
                        <DlogScopeHost
                            dlogData={this.openedDlogData}
                            onSave={this.onSave}
                            instrumentId={
                                historyItem.store == activityLogStore
                                    ? historyItem.oid
                                    : undefined
                            }
                        />
                    ) : (
                        <DlogChartThumbnail
                            historyItem={historyItem}
                            variant="feed"
                        />
                    )}
                </HistoryItemPreview>
            );
        }
    }
);
