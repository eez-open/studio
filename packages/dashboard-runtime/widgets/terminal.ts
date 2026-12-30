import { Readable } from "stream";
import type * as XtermModule from "xterm";
import type * as FitAddonModule from "xterm-addon-fit";

import type { DashboardComponentContext } from "../engine/component-context";
import { registerWidget } from "../registry";
import { TERMINAL_DATA_EVENT } from "./events";

class TerminalExecutionState {
    // received while the terminal is not shown
    private data = "";

    private stream: Readable | undefined;

    private terminal: XtermModule.Terminal | undefined;

    show(terminal: XtermModule.Terminal) {
        this.terminal = terminal;
        terminal.write(this.data);
        this.data = "";
    }

    hide(terminal: XtermModule.Terminal) {
        if (this.terminal == terminal) {
            this.terminal = undefined;
        }
    }

    write(data: string) {
        if (this.terminal) {
            this.terminal.write(data);
        } else {
            this.data += data;
        }
    }

    writeStream(stream: Readable) {
        // the widget can be executed again with the same stream
        if (stream != this.stream) {
            this.stream = stream;
            stream.on("data", (chunk: Buffer) => this.write(chunk.toString()));
        }
    }

    clear() {
        this.data = "";
        this.terminal?.clear();
    }
}

function getState(context: DashboardComponentContext) {
    let state = context.getComponentExecutionState<TerminalExecutionState>();
    if (!state) {
        state = new TerminalExecutionState();
        context.setComponentExecutionState(state);
    }
    return state;
}

registerWidget({
    type: "TerminalWidget",
    dependencies: ["xterm", "xterm-addon-fit"],
    styleSheets: ["xterm/css/xterm.css"],

    create(context) {
        const element = document.createElement("div");
        context.append(element);

        const state = context.getExecutionState(
            () => new TerminalExecutionState()
        );

        let terminal: XtermModule.Terminal | undefined;
        let fitAddon: FitAddonModule.FitAddon;

        return {
            // the terminal must be in the document to measure the characters
            mounted() {
                const { Terminal } = require("xterm") as typeof XtermModule;
                const { FitAddon } =
                    require("xterm-addon-fit") as typeof FitAddonModule;

                terminal = new Terminal({ rendererType: "dom" });
                fitAddon = new FitAddon();
                terminal.loadAddon(fitAddon);
                terminal.open(element);
                terminal.write("$ ");
                fitAddon.fit();

                terminal.onData(data => {
                    terminal!.write(data);
                    context.emit("onData", TERMINAL_DATA_EVENT, { data });
                });

                state.show(terminal);
            },

            layout(width, height) {
                element.style.width = `${width}px`;
                element.style.height = `${height}px`;
                if (terminal) {
                    fitAddon.fit();
                }
            },

            destroy() {
                if (terminal) {
                    state.hide(terminal);
                    terminal.dispose();
                }
            }
        };
    },

    execute(context) {
        if (context.getInputValue("clear")) {
            context.clearInputValue("clear");
            getState(context).clear();
            return;
        }

        const data = context.evalProperty("data");
        if (data instanceof Readable) {
            getState(context).writeStream(data);
        } else if (typeof data == "string") {
            getState(context).write(data);
        }
    }
});
