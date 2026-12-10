import React from "react";
import { computed, makeObservable } from "mobx";

import type { IStore } from "eez-studio-shared/store";

import { checkMime } from "instrument/connection/file-type";
import {
    dlogUnitToStudioUnit,
    convertDlogToCsv
} from "instrument/connection/file-type-utils";
import type { IActivityLogEntry } from "instrument/window/history/activity-log";
import type { IAppStore } from "instrument/window/history/history";
import { FileHistoryItem } from "instrument/window/history/items/file";

import { decodeDlog } from "instrument/window/waveform/dlog-file";
import {
    ILegacyWaveformDefinition,
    convertWaveformToDlog
} from "instrument/window/waveform/convert-to-dlog";
import {
    IDlogChartHistoryItem,
    DlogChartPreview,
    DlogChartThumbnail,
    persistChartThumbnailOnly,
    persistEditedDlogChart
} from "instrument/window/waveform/ui/dlog-chart-preview";

export type IWaveformDefinition = ILegacyWaveformDefinition;

////////////////////////////////////////////////////////////////////////////////

export class Waveform extends FileHistoryItem implements IDlogChartHistoryItem {
    override canBePartOfMultiChart = true;

    constructor(store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);

        makeObservable(this, {
            waveformDefinition: computed
        });
    }

    get waveformDefinition(): IWaveformDefinition | undefined {
        return this.messageObject?.waveformDefinition;
    }

    getDlogData(): Buffer | undefined {
        return convertWaveformToDlog(this.messageObject, this.data, this.date);
    }

    saveThumbnailOnly(thumbnail: Buffer, theme: "dark" | "light") {
        persistChartThumbnailOnly(this, thumbnail, theme);
    }

    saveEditedDlog(
        dlogData: Buffer,
        thumbnail: Buffer,
        theme: "dark" | "light"
    ) {
        persistEditedDlogChart(this, dlogData, thumbnail, theme, msg => {
            delete msg.waveformDefinition;
            delete msg.horizontalScale;
            delete msg.verticalScale;
        });
    }

    getPreviewElement(appStore: IAppStore) {
        return <DlogChartPreview appStore={appStore} historyItem={this} />;
    }

    override getThumbnailElement(_appStore: IAppStore): React.ReactNode {
        if (!this.transferSucceeded) {
            return undefined;
        }
        return <DlogChartThumbnail historyItem={this} variant="scrapbook" />;
    }

    isZoomable = true;

    convertToCsv = async () => {
        const dlogData = this.getDlogData();
        if (!dlogData) {
            return undefined;
        }
        const dlog = decodeDlog(dlogData, dlogUnitToStudioUnit);
        return dlog ? convertDlogToCsv(dlog) : undefined;
    };
}

////////////////////////////////////////////////////////////////////////////////

export function isWaveform(activityLogEntry: IActivityLogEntry) {
    if ((activityLogEntry as any).waveformDefinition) {
        return true;
    }
    return checkMime(activityLogEntry.message, [
        "application/eez-binary-list",
        "application/eez-raw",
        "text/csv"
    ]);
}
