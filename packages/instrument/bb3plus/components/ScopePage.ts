// The Scope section: the samples as they come (Live), the recorded values
// (History), the recordings of BB3+ (Recordings: their list, or the one that
// is opened, in the same view as the history), with the switch between them at
// the start of its toolbar.

import type {
    BB3PlusInstrument,
    ScopeMode
} from "instrument/bb3plus/BB3PlusInstrument";
import type { RecordingModel } from "instrument/bb3plus/RecordingModel";
import { RecordingsView } from "instrument/bb3plus/components/RecordingsView";
import { formatDateTime } from "instrument/window/waveform/ui/date-axis";
import { ScopeView } from "instrument/window/waveform/ui/ScopeView";
import { createSegmented } from "instrument/window/waveform/ui/scope-panels";
import { chipButton } from "instrument/window/waveform/ui/toolbar";
import { ICONS, h, setText } from "instrument/window/waveform/ui/dom";

export class ScopePage {
    element = h("div", { className: "EezStudio_BB3Plus_ScopePage" });
    private view: ScopeView | RecordingsView | undefined;
    private shownMode: ScopeMode | undefined;
    private shownRecording: RecordingModel | undefined;
    private isMounted = false;
    private removeListener: () => void;
    private removeNameListener: (() => void) | undefined;

    constructor(private bb3PlusInstrument: BB3PlusInstrument) {
        this.showView();
        this.removeListener = bb3PlusInstrument.on("scope", () => {
            if (
                bb3PlusInstrument.scopeMode != this.shownMode ||
                bb3PlusInstrument.openedRecording != this.shownRecording
            ) {
                this.showView();
            }
        });
    }

    private showView() {
        this.shownMode = this.bb3PlusInstrument.scopeMode;
        this.shownRecording = this.bb3PlusInstrument.openedRecording;
        this.destroyView();
        this.view = this.createView();
        this.element.replaceChildren(this.view.element);
        if (this.isMounted) {
            this.view.mounted();
        }
    }

    private createView() {
        const bb3PlusInstrument = this.bb3PlusInstrument;
        const { scopeMode, openedRecording } = bb3PlusInstrument;
        const modes = createSegmented<ScopeMode>(
            [
                {
                    value: "live",
                    label: "Live",
                    title: "The samples as they come"
                },
                {
                    value: "history",
                    label: "History",
                    title: "The values recorded by BB3+ all the time"
                },
                {
                    value: "recordings",
                    label: "Recordings",
                    title: "The recordings on BB3+: started by you or made of a part of the history"
                }
            ],
            mode => {
                if (mode == "recordings" && scopeMode == "recordings") {
                    bb3PlusInstrument.closeRecording();
                } else {
                    bb3PlusInstrument.setScopeMode(mode);
                }
            },
            "compact"
        );
        modes.setValue(scopeMode);

        if (scopeMode == "recordings") {
            return openedRecording
                ? new ScopeView(openedRecording, {
                      toolbarStart: this.createRecordingStart(
                          modes.element,
                          openedRecording
                      )
                  })
                : new RecordingsView(bb3PlusInstrument, modes.element);
        }
        return new ScopeView(
            scopeMode == "history"
                ? bb3PlusInstrument.history
                : bb3PlusInstrument,
            { toolbarStart: modes.element }
        );
    }

    // the modes, back to the list, the name of the recording and its start
    private createRecordingStart(modes: HTMLElement, model: RecordingModel) {
        const name = h("span", { className: "name" });
        const update = () => {
            setText(name, model.recording.name);
            name.title = model.recording.name;
        };
        update();
        this.removeNameListener = model.onScopeChange(update);
        return h(
            "div",
            { className: "EezStudio_BB3Plus_RecordingStart" },
            modes,
            chipButton(
                ICONS.arrowLeft,
                "List",
                "Back to the list of the recordings",
                () => this.bb3PlusInstrument.closeRecording()
            ),
            name,
            h(
                "span",
                { className: "EezStudio_Scope_Muted" },
                formatDateTime(model.startTime)
            )
        );
    }

    private destroyView() {
        this.removeNameListener?.();
        this.removeNameListener = undefined;
        this.view?.destroy();
        this.view = undefined;
    }

    mounted() {
        this.isMounted = true;
        this.view?.mounted();
    }

    destroy() {
        this.removeListener();
        this.destroyView();
    }
}
