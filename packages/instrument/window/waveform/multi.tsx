import React from "react";
import { computed, makeObservable } from "mobx";
import { observer } from "mobx-react";

import type { IStore } from "eez-studio-shared/store";

import type { IActivityLogEntry } from "instrument/window/history/activity-log";
import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { AttachmentCard } from "instrument/window/history/feed";

import {
    ILegacyWaveformLink,
    isDlogBytes,
    convertMultiWaveformToDlog
} from "instrument/window/waveform/convert-to-dlog";
import {
    IDlogChartHistoryItem,
    DlogChartPreview,
    DlogChartThumbnail,
    persistChartThumbnailOnly,
    persistEditedDlogChart
} from "instrument/window/waveform/ui/dlog-chart-preview";

////////////////////////////////////////////////////////////////////////////////

export type IWaveformLink = ILegacyWaveformLink;

////////////////////////////////////////////////////////////////////////////////

const ChartHistoryItemComponent = observer(
    class ChartHistoryItemComponent extends React.Component<{
        appStore: IAppStore;
        historyItem: MultiWaveform;
    }> {
        render() {
            const count = this.props.historyItem.waveformLinks.length;
            const subtitle =
                count > 0
                    ? `${count} waveform${count == 1 ? "" : "s"}`
                    : "DLOG chart";
            return (
                <AttachmentCard
                    appStore={this.props.appStore}
                    historyItem={this.props.historyItem}
                    icon="chart"
                    tint="chart"
                    title="Chart"
                    subtitle={subtitle}
                    preview={
                        <DlogChartPreview
                            appStore={this.props.appStore}
                            historyItem={this.props.historyItem}
                        />
                    }
                    openWithPreview={true}
                    audioNote={true}
                />
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export class MultiWaveform
    extends HistoryItem
    implements IDlogChartHistoryItem
{
    constructor(store: IStore, activityLogEntry: IActivityLogEntry) {
        super(store, activityLogEntry);

        makeObservable(this, {
            waveformLinks: computed
        });
    }

    override get messageObject(): any {
        const parsed = super.messageObject;
        if (Array.isArray(parsed)) {
            return { waveformLinks: parsed };
        }
        return parsed;
    }

    get waveformLinks(): IWaveformLink[] {
        return this.messageObject?.waveformLinks ?? [];
    }

    getDlogData(): Buffer | undefined {
        const existing = this.data;
        if (existing) {
            const buf = Buffer.isBuffer(existing)
                ? existing
                : existing instanceof Uint8Array
                  ? Buffer.from(
                        existing.buffer,
                        existing.byteOffset,
                        existing.byteLength
                    )
                  : typeof existing === "string"
                    ? Buffer.from(existing, "binary")
                    : undefined;
            if (buf && isDlogBytes(buf)) {
                return buf;
            }
        }
        return convertMultiWaveformToDlog(
            this.store,
            this.messageObject,
            this.date
        );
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

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return (
            <ChartHistoryItemComponent appStore={appStore} historyItem={this} />
        );
    }

    get cardTitle() {
        return "Chart";
    }

    get cardIcon() {
        return "chart";
    }

    override getThumbnailElement(_appStore: IAppStore): React.ReactNode {
        return <DlogChartThumbnail historyItem={this} variant="scrapbook" />;
    }
}
