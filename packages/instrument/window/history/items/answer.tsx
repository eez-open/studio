import React from "react";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { ScpiBlock } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

// a response without a matching command (e.g. unsolicited output)
export class AnswerHistoryItem extends HistoryItem {
    getClipboardText() {
        return this.message.trim();
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return <ScpiBlock appStore={appStore} answer={this} />;
    }
}
