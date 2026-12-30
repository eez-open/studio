import { getActionDefinition } from "../registry";

import "./clipboard";
import "./csv";
import "./eval-js-expr";
import "./execute-command";
import "./file";
import "./http";
import "./json";
import "./misc";
import "./modbus";
import "./play-audio";
import "./python";
import "./regexp";
import "./serial";
import "./settings";
import "./stream";
import "./tabulator";
import "./tcp";
import "./udp";
import "./widget";

// For the class of the action in Studio. The context is always an instance of
// DashboardComponentContext, but Studio uses the type from eez-studio-types.
export function getActionExecute(type: string): (context: any) => void {
    const definition = getActionDefinition(type);
    if (!definition) {
        throw new Error(`Action ${type} is not registered`);
    }
    return definition.execute;
}
