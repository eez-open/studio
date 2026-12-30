import type * as TabulatorModule from "tabulator-tables";

// used by the actions TabulatorAction, PrintToPDF and AddToInstrumentHistory
export class TabulatorExecutionState {
    getPrintHtml?: () => string;
    getSheetData?: (lookup: string) => any;
    getInstrumentItemData?: () => {
        itemType: string;
        message: {
            options: any;
        };
    };
    download?: (
        downloadType: TabulatorModule.DownloadType,
        fileName: string,
        params?: TabulatorModule.DownloadOptions,
        filter?: TabulatorModule.RowRangeLookup
    ) => void;
}
