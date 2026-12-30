import { Readable, Writable } from "stream";
import { StringDecoder } from "string_decoder";

import type { DashboardComponentContext } from "../engine/component-context";
import { registerAction } from "../registry";

registerAction({
    type: "Regexp",
    execute(context) {
        let executionState: RegexpExecutionState | undefined;
        if (context.getInputValue("@seqin") !== undefined) {
            context.setComponentExecutionState(undefined);
            executionState = undefined;
        } else {
            executionState =
                context.getComponentExecutionState<RegexpExecutionState>();
            if (!executionState) {
                context.throwError("Never started");
                return;
            }
        }

        if (!executionState) {
            const patternValue: any = context.evalProperty("pattern");
            if (typeof patternValue != "string") {
                context.throwError("pattern is not a string");
                return;
            }

            const global: any = !!context.evalProperty("global");

            const caseInsensitive: any =
                !!context.evalProperty("caseInsensitive");

            let re;
            try {
                re = new RegExp(
                    patternValue,
                    "md" +
                        (global ? "g" : "") +
                        (caseInsensitive ? "i" : "")
                );
            } catch (err: any) {
                context.throwError(
                    "Invalid regular expression" + err.toString()
                );
                return;
            }

            const textValue: any = context.evalProperty("text");
            if (typeof textValue == "string") {
                context.setComponentExecutionState(
                    new RegexpExecutionStateForString(
                        context,
                        re,
                        textValue
                    )
                );
            } else if (textValue instanceof Readable) {
                context.setComponentExecutionState(
                    new RegexpExecutionStateForStream(
                        context,
                        re,
                        textValue
                    )
                );
            } else {
                context.throwError(
                    "text is not a string or readable stream"
                );
            }
        } else if (context.getInputValue("next") !== undefined) {
            executionState.getNext();
        } else if (context.getInputValue("stop") !== undefined) {
            executionState.stop();
        }
    }
});

////////////////////////////////////////////////////////////////////////////////

abstract class RegexpExecutionState {
    abstract getNext(): void;
    abstract stop(): void;
}

function getMatchStruct(m: RegExpExecArray) {
    return {
        index: m.index,
        texts: m.map(x => x),
        indices: (m as any).indices.map((a: any) => {
            try {
                return a.map((x: any) => x);
            } catch (err) {
                return [];
            }
        })
    };
}

class RegexpExecutionStateForString extends RegexpExecutionState {
    done: boolean = false;

    constructor(
        private context: DashboardComponentContext,
        private re: RegExp,
        private text: string
    ) {
        super();

        this.getNext();
    }

    getNext() {
        let m: RegExpExecArray | null;

        if (!this.done && (m = this.re.exec(this.text)) !== null) {
            // This is necessary to avoid infinite loops with zero-width matches
            if (m.index === this.re.lastIndex) {
                this.re.lastIndex++;
            }

            this.context.propagateValue("match", getMatchStruct(m));

            if (!this.re.global) {
                this.done = true;
            }
        } else {
            this.context.propagateValue("done", null);
            this.context.setComponentExecutionState(undefined);
        }
    }

    stop() {
        this.context.propagateValue("done", null);
        this.context.setComponentExecutionState(undefined);
    }
}

class RegexpExecutionStateForStream extends RegexpExecutionState {
    private propagate = true;
    private isDone = false;
    private matches: RegExpExecArray[] = [];
    private regexpStream: RegexpStream;

    constructor(
        private context: DashboardComponentContext,
        re: RegExp,
        stream: Readable
    ) {
        super();

        this.regexpStream = new RegexpStream(
            re,
            (m: RegExpExecArray) => {
                if (this.propagate) {
                    this.context.propagateValue("match", getMatchStruct(m));
                    this.propagate = false;
                } else {
                    this.matches.push(m);
                }
            },
            () => {
                if (this.propagate) {
                    if (!this.isDone) {
                        context.propagateValue("done", null);
                        this.context.setComponentExecutionState(undefined);
                    }
                    this.propagate = false;
                }
                this.isDone = true;
            }
        );
        stream.pipe(this.regexpStream);
        stream.on("close", () => {
            this.regexpStream.destroy();
        });
    }

    getNext() {
        if (this.matches.length > 0) {
            const m = this.matches.shift();
            this.context.propagateValue("match", getMatchStruct(m!));
        } else if (this.isDone) {
            this.context.propagateValue("done", null);
            this.context.setComponentExecutionState(undefined);
        } else {
            this.propagate = true;
        }
    }

    stop() {
        this.context.propagateValue("done", null);
        this.context.setComponentExecutionState(undefined);
        this.isDone = true;
        this.regexpStream.destroy();
    }
}

// Finds the matches in the text written to it. The text after the last match is
// kept, because a match can be split between the chunks.
class RegexpStream extends Writable {
    static readonly MAX_TEXT_LENGTH = 1024 * 1024;

    private decoder = new StringDecoder("utf8");
    private text = "";

    constructor(
        private re: RegExp,
        private onMatch: (m: RegExpExecArray) => void,
        onClose: () => void
    ) {
        super({ decodeStrings: false });
        this.on("close", onClose);
    }

    override _write(
        chunk: string | Buffer,
        encoding: BufferEncoding,
        callback: (error?: Error | null) => void
    ) {
        if (this.text.length > RegexpStream.MAX_TEXT_LENGTH) {
            this.text = "";
        }

        this.text +=
            typeof chunk == "string" ? chunk : this.decoder.write(chunk);

        const { re, text } = this;
        let end = 0;
        let m: RegExpExecArray | null;

        re.lastIndex = 0;
        while ((m = re.exec(text))) {
            end = m.index + m[0].length;
            this.onMatch(m);
            if (!re.global) {
                break;
            }
            if (m[0].length == 0) {
                // the search would stay at the same place
                re.lastIndex++;
            }
        }

        this.text = text.substring(end);

        callback();
    }
}
