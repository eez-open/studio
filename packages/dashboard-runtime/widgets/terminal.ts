import { Readable } from "stream";
import type * as XtermModule from "xterm";
import type * as FitAddonModule from "xterm-addon-fit";

import type { DashboardComponentContext } from "../engine/component-context";
import { registerWidget } from "../registry";
import { StyleTarget } from "../style-targets";
import { TERMINAL_DATA_EVENT } from "./events";
import { createPartClassNames } from "./helpers";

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

// The colors and the font are the options of the terminal, so the CSS has them in
// the variables.
const PARTS: { [stylePropertyName: string]: StyleTarget } = {
    textStyle: {
        states: {},
        properties: ["fontFamily", "fontSize", "fontWeight", "color"],
        getCSS: ({ fontFamily, fontSize, fontWeight, color }) => ({
            "--eez-terminal-font-family": fontFamily,
            "--eez-terminal-font-size": fontSize,
            "--eez-terminal-font-weight": fontWeight,
            "--eez-terminal-color": color
        })
    },
    backgroundStyle: {
        states: {},
        properties: ["backgroundColor"],
        getCSS: ({ backgroundColor }) => ({
            "--eez-terminal-background-color": backgroundColor
        })
    },
    cursorStyle: {
        states: {},
        properties: ["color"],
        getCSS: ({ color }) => ({ "--eez-terminal-cursor-color": color })
    }
};

function getOptions(element: HTMLElement): XtermModule.ITerminalOptions {
    const style = getComputedStyle(element);
    const get = (name: string) =>
        style.getPropertyValue(`--eez-terminal-${name}`).trim() || undefined;

    const options: XtermModule.ITerminalOptions = {
        theme: {
            foreground: get("color"),
            background: get("background-color"),
            cursor: get("cursor-color") ?? get("color")
        }
    };

    const fontFamily = get("font-family");
    if (fontFamily) {
        options.fontFamily = fontFamily;
    }

    const fontSize = parseFloat(get("font-size") ?? "");
    if (fontSize > 0) {
        options.fontSize = fontSize;
    }

    const fontWeight = get("font-weight");
    if (fontWeight) {
        options.fontWeight = fontWeight as XtermModule.FontWeight;
    }

    return options;
}

registerWidget({
    type: "TerminalWidget",
    styles: PARTS,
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

        const updatePartClassNames = createPartClassNames(
            element,
            context,
            Object.keys(PARTS)
        );

        const updateOptions = () => {
            if (terminal) {
                Object.assign(terminal.options, getOptions(element));
                fitAddon.fit();
            }
        };

        return {
            update() {
                if (updatePartClassNames()) {
                    updateOptions();
                }
            },

            themeChanged: updateOptions,

            // the terminal must be in the document to measure the characters
            mounted() {
                const { Terminal } = require("xterm") as typeof XtermModule;
                const { FitAddon } =
                    require("xterm-addon-fit") as typeof FitAddonModule;

                terminal = new Terminal({
                    rendererType: "dom",
                    ...getOptions(element)
                });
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
