import React from "react";

import type { IAppStore } from "instrument/window/history/history";
import { HistoryItem } from "instrument/window/history/item";
import { ScpiBlock } from "instrument/window/history/feed";

////////////////////////////////////////////////////////////////////////////////

// a sent command without a response (a set command); a command with its
// response is shown by the feed as one block
export class RequestHistoryItem extends HistoryItem {
    getClipboardText() {
        return this.message;
    }

    getListItemElement(appStore: IAppStore): React.ReactNode {
        return <ScpiBlock appStore={appStore} request={this} />;
    }
}
