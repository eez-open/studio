import { service } from "eez-studio-shared/service";

import { db } from "eez-studio-shared/db";

export interface IVacuumParams {
    filePath?: string;
    isActive?: boolean;
}

export default service<IVacuumParams | void, void>(
    "db-services/vacuum",
    async params => {
        if (params && !params.isActive && params.filePath) {
            const Database = require("better-sqlite3");
            const targetDb = new Database(params.filePath);
            try {
                targetDb.exec("VACUUM");
            } finally {
                targetDb.close();
            }
        } else {
            db.exec("VACUUM");
        }
    }
);
