import React from "react";
import { computed, makeObservable } from "mobx";

import { readBinaryFile } from "eez-studio-shared/util-electron";
import type { IStore } from "eez-studio-shared/store";
import type { IUnit } from "eez-studio-shared/units";

import { settingsController } from "home/settings";
import { MIME_EEZ_DLOG } from "instrument/connection/file-type";
import {
    dlogUnitToStudioUnit,
    convertDlogToCsv
} from "instrument/connection/file-type-utils";

import {
    IActivityLogEntry,
    log
} from "instrument/window/history/activity-log";
import type { InstrumentAppStore } from "instrument/window/app-store";
import type { IAppStore } from "instrument/window/history/history";
import { FileHistoryItem } from "instrument/window/history/items/file";

import {
    IDlog,
    decodeDlog,
    EMPTY_DLOG
} from "instrument/window/waveform/dlog-file";
import { isDlogBytes } from "instrument/window/waveform/convert-to-dlog";
import {
    IDlogChartHistoryItem,
    DlogChartPreview,
    DlogChartThumbnail,
    THUMBNAIL_WIDTH,
    THUMBNAIL_HEIGHT,
    persistChartThumbnailOnly,
    persistEditedDlogChart
} from "instrument/window/waveform/ui/dlog-chart-preview";
import { DlogChartModel } from "instrument/window/waveform/ui/dlog-chart-model";
import { renderScopeThumbnail } from "instrument/window/waveform/ui/ScopeView";

////////////////////////////////////////////////////////////////////////////////

export class DlogWaveform
    extends FileHistoryItem
    implements IDlogChartHistoryItem
{
    constructor(store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);

        makeObservable(this, {
            dlog: computed
        });
    }

    getDlogData(): Buffer | undefined {
        const data = this.data;
        if (!data) {
            return undefined;
        }
        const buf = Buffer.isBuffer(data)
            ? data
            : data instanceof Uint8Array
              ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
              : typeof data === "string"
                ? Buffer.from(data, "binary")
                : undefined;
        return buf && isDlogBytes(buf) ? buf : undefined;
    }

    get dlog(): IDlog<IUnit> {
        const data = this.getDlogData();
        if (!data) {
            return EMPTY_DLOG;
        }
        return decodeDlog(data, dlogUnitToStudioUnit) ?? EMPTY_DLOG;
    }

    saveThumbnailOnly(thumbnail: Buffer, theme: "dark" | "light") {
        persistChartThumbnailOnly(this, thumbnail, theme);
    }

    saveEditedDlog(
        dlogData: Buffer,
        thumbnail: Buffer,
        theme: "dark" | "light"
    ) {
        persistEditedDlogChart(this, dlogData, thumbnail, theme);
    }

    getPreviewElement(appStore: IAppStore) {
        return (
            <DlogChartPreview
                appStore={appStore}
                historyItem={this}
                className={
                    this.direction === "plotter"
                        ? "EezStudio_ChartView_Plotter"
                        : undefined
                }
            />
        );
    }

    override getThumbnailElement(_appStore: IAppStore): React.ReactNode {
        if (!this.transferSucceeded) {
            return undefined;
        }
        return <DlogChartThumbnail historyItem={this} variant="scrapbook" />;
    }

    get isZoomable() {
        return this.state != "live";
    }

    convertToCsv = async () => {
        return convertDlogToCsv(this.dlog);
    };
}

////////////////////////////////////////////////////////////////////////////////

export async function importDlog(
    appStore: InstrumentAppStore,
    filePath: string
) {
    if (!filePath.toLowerCase().endsWith(".dlog")) {
        return false;
    }

    const data = await readBinaryFile(filePath);

    const dlog = decodeDlog(data, unit => unit);
    if (!dlog) {
        return false;
    }

    const dark = settingsController.isDarkTheme;
    let thumbnail: Buffer | undefined;
    try {
        const model = new DlogChartModel(data, dark, dlog);
        thumbnail = renderScopeThumbnail(
            model,
            THUMBNAIL_WIDTH,
            THUMBNAIL_HEIGHT
        );
    } catch (err) {
        console.error("Failed to render imported DLOG thumbnail:", err);
    }

    log(
        appStore.history.options.store,
        {
            oid: appStore.history.oid,
            type: "instrument/file-attachment",
            message: JSON.stringify({
                sourceFilePath: filePath,
                state: "success",
                fileType: {
                    ext: "dlog",
                    mime: MIME_EEZ_DLOG
                },
                dataLength: data.length,
                note: dlog.comment
                    ? JSON.stringify([{ insert: dlog.comment }])
                    : undefined,
                thumbnailTheme: thumbnail ? (dark ? "dark" : "light") : undefined
            }),
            data,
            thumbnail
        },
        {
            undoable: true,
            transaction: "Add DLOG chart"
        }
    );

    appStore.navigationStore.navigateToHistory();

    return false;
}
