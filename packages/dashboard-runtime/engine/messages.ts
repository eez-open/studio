// Messages between the engine and the debugger. The runtime uses some of them to
// follow the state of the flow.

const MESSAGE_TO_DEBUGGER_STATE_CHANGED = 0;
const MESSAGE_TO_DEBUGGER_FLOW_STATE_CREATED = 7;
const MESSAGE_TO_DEBUGGER_FLOW_STATE_TIMELINE_CHANGED = 8;
const MESSAGE_TO_DEBUGGER_FLOW_STATE_DESTROYED = 9;
const MESSAGE_TO_DEBUGGER_FLOW_STATE_ERROR = 10;
const MESSAGE_TO_DEBUGGER_PAGE_CHANGED = 12;

// the messages sent by the engine when there is no debugger
export const RUNTIME_MESSAGES_FILTER =
    (1 << MESSAGE_TO_DEBUGGER_STATE_CHANGED) |
    (1 << MESSAGE_TO_DEBUGGER_FLOW_STATE_CREATED) |
    (1 << MESSAGE_TO_DEBUGGER_FLOW_STATE_TIMELINE_CHANGED) |
    (1 << MESSAGE_TO_DEBUGGER_FLOW_STATE_DESTROYED) |
    (1 << MESSAGE_TO_DEBUGGER_FLOW_STATE_ERROR) |
    (1 << MESSAGE_TO_DEBUGGER_PAGE_CHANGED);

const DEBUGGER_STATE_PAUSED = 1;
const DEBUGGER_STATE_STOPPED = 3;

export const RESUME_MESSAGE = "0\n";
export const RUN_MODE_MESSAGE = "7\t0\n";

////////////////////////////////////////////////////////////////////////////////

export interface FlowState {
    index: number;
    flowIndex: number;
    parent: FlowState | undefined;
    // component (user widget, action) of the parent flow, -1 if there is none
    parentComponentIndex: number;
    timelinePosition: number;
}

export interface EngineMessagesListener {
    onPaused(): void;
    onStopped(): void;
    onFlowError(errorMessage: string): void;
}

export class EngineMessagesParser {
    flowStates = new Map<number, FlowState>();

    // increased when a flow state is created or destroyed
    flowStatesRevision = 0;

    // flow index of the current page
    pageFlowIndex: number | undefined;

    // set to true with every change of a timeline position
    timelineChanged = false;

    private accumulated = "";
    private textDecoder = new TextDecoder("latin1");

    constructor(
        private numFlows: number,
        private listener: EngineMessagesListener
    ) {}

    parse(messages: Uint8Array) {
        this.accumulated += this.textDecoder.decode(messages);

        while (true) {
            const i = this.accumulated.indexOf("\n");
            if (i == -1) {
                break;
            }
            const message = this.accumulated.substring(0, i);
            this.accumulated = this.accumulated.substring(i + 1);
            this.parseMessage(message.split("\t"));
        }
    }

    private parseMessage(params: string[]) {
        const type = parseInt(params[0]);

        if (type == MESSAGE_TO_DEBUGGER_STATE_CHANGED) {
            const state = parseInt(params[1]);
            if (state == DEBUGGER_STATE_PAUSED) {
                this.listener.onPaused();
            } else if (state == DEBUGGER_STATE_STOPPED) {
                this.listener.onStopped();
            }
        } else if (type == MESSAGE_TO_DEBUGGER_FLOW_STATE_CREATED) {
            const index = parseInt(params[1]);
            this.flowStates.set(index, {
                index,
                flowIndex: parseInt(params[2]),
                parent: this.flowStates.get(parseInt(params[3])),
                parentComponentIndex: parseInt(params[4]),
                timelinePosition: 0
            });
            this.flowStatesRevision++;
        } else if (type == MESSAGE_TO_DEBUGGER_FLOW_STATE_TIMELINE_CHANGED) {
            const flowState = this.flowStates.get(parseInt(params[1]));
            if (flowState) {
                flowState.timelinePosition = parseFloat(params[2]);
                this.timelineChanged = true;
            }
        } else if (type == MESSAGE_TO_DEBUGGER_FLOW_STATE_DESTROYED) {
            this.flowStates.delete(parseInt(params[1]));
            this.flowStatesRevision++;
        } else if (type == MESSAGE_TO_DEBUGGER_FLOW_STATE_ERROR) {
            this.listener.onFlowError(parseString(params[3]));
        } else if (type == MESSAGE_TO_DEBUGGER_PAGE_CHANGED) {
            // negative if the page is opened with an animation, 0 is no page
            const flowIndex = Math.abs(parseInt(params[1])) - 1;
            if (flowIndex >= 0 && flowIndex < this.numFlows) {
                this.pageFlowIndex = flowIndex;
            }
        }
    }

    // flow state of a page
    getRootFlowState(flowIndex: number) {
        for (const flowState of this.flowStates.values()) {
            if (flowState.flowIndex == flowIndex && !flowState.parent) {
                return flowState;
            }
        }
        return undefined;
    }

    // flow state of a user widget
    getChildFlowState(parent: FlowState, componentIndex: number) {
        for (const flowState of this.flowStates.values()) {
            if (
                flowState.parent === parent &&
                flowState.parentComponentIndex == componentIndex
            ) {
                return flowState;
            }
        }
        return undefined;
    }

    isAlive(flowState: FlowState) {
        return this.flowStates.get(flowState.index) === flowState;
    }
}

// the string is in the quotes, with the escaped \t, \n and "
function parseString(str: string) {
    return str
        .substring(1, str.length - 1)
        .replace(/\\([tn"])/g, (_, ch) =>
            ch == "t" ? "\t" : ch == "n" ? "\n" : ch
        );
}
