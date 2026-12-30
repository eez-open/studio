import * as net from "net";

import type { DashboardComponentContext } from "../engine/component-context";
import type { IComponentExecutionState } from "../engine/execution-states";
import {
    createTCPSocket,
    TCPSocketConstructorParams,
    tcpSockets
} from "../object-types/tcp-socket";
import { registerAction } from "../registry";

////////////////////////////////////////////////////////////////////////////////

// the order is the same as in the parameters of the TCPEvent action
export const TCP_SOCKET_EVENTS = [
    { id: "ready", label: "Ready", paramExpressionType: "null" },
    { id: "data", label: "Data", paramExpressionType: "string" },
    { id: "close", label: "Close", paramExpressionType: "null" },
    { id: "end", label: "End", paramExpressionType: "null" },
    { id: "error", label: "Error", paramExpressionType: "string" },
    { id: "timeout", label: "Timeout", paramExpressionType: "null" }
];

////////////////////////////////////////////////////////////////////////////////

registerAction({
    type: "TCPConnect",
    async execute(context) {
        const ipAddress = context.evalProperty<string>("ipAddress");
        if (!ipAddress || typeof ipAddress != "string") {
            context.throwError(`invalid IP Address property`);
            return;
        }

        const port = context.evalProperty<number>("port");
        if (port == undefined || typeof port != "number") {
            context.throwError(`invalid Port property`);
            return;
        }

        const constructorParams: TCPSocketConstructorParams = {
            ipAddress,
            port
        };

        const tcpSocket = createTCPSocket("client", constructorParams);

        context.assignProperty(
            "socket",
            {
                id: tcpSocket.id,
                status: tcpSocket.status
            },
            undefined
        );

        context.propagateValueThroughSeqout();

        // an error is sent as the event of the socket (TCPEvent action)
        tcpSocket.connect().catch(() => {});
    }
});

registerAction({
    type: "TCPListen",
    async execute(context) {
        let executionState =
            context.getComponentExecutionState<TCPListenExecutionState>();

        if (context.getInputValue("@seqin") !== undefined) {
            if (executionState) {
                // ignore
                return;
            }

            const port = context.evalProperty<number>("port");
            if (port == undefined || typeof port != "number") {
                context.throwError(`invalid Port property`);
                return;
            }

            const ipAddress = context.evalProperty<string>("ipAddress");
            if (ipAddress != undefined && typeof ipAddress != "string") {
                context.throwError(`invalid IP Address property`);
                return;
            }

            const maxConnections = context.evalProperty<number>("port");
            if (
                maxConnections == undefined ||
                typeof maxConnections != "number"
            ) {
                context.throwError(`invalid Max. connections property`);
                return;
            }

            executionState = new TCPListenExecutionState(
                port,
                ipAddress,
                maxConnections
            );

            context.setComponentExecutionState(executionState);

            executionState.start(context);

            context.propagateValueThroughSeqout();
        } else {
            if (!executionState) {
                context.throwError("Never started");
                return;
            }

            executionState.end(context);
        }
    }
});

registerAction({
    type: "TCPEventActionComponent",
    execute(context) {
        const tcpSocketObject = context.evalProperty("socket");
        if (!tcpSocketObject) {
            context.throwError(`invalid Socket property`);
            return;
        }

        const tcpSocket = tcpSockets.get(tcpSocketObject.id);

        if (tcpSocket) {
            if (tcpSocket.socket) {
                context.startAsyncExecution();
                for (let i = 0; i < TCP_SOCKET_EVENTS.length; i++) {
                    const outputIndex = context.getUint32Param(i * 4);
                    if (outputIndex != -1) {
                        tcpSocket.socket.on(
                            TCP_SOCKET_EVENTS[i].id,
                            value => {
                                if (TCP_SOCKET_EVENTS[i].id == "data") {
                                    value = value.toString();
                                } else if (
                                    TCP_SOCKET_EVENTS[i].id == "error"
                                ) {
                                    value = value.toString();
                                }
                                context.propagateValue(
                                    TCP_SOCKET_EVENTS[i].id,
                                    value
                                );

                                if (!tcpSocket.socket) {
                                    context.endAsyncExecution();
                                }
                            }
                        );
                    }
                }
            } else {
                context.throwError("tcp socket is not connected");
            }

            context.propagateValueThroughSeqout();
        } else {
            context.throwError("tcp socket not found");
        }
    }
});

registerAction({
    type: "TCPWrite",
    execute(context) {
        const tcpSocketObject = context.evalProperty("socket");
        if (!tcpSocketObject) {
            context.throwError(`invalid Socket property`);
            return;
        }

        const data = context.evalProperty("data");
        if (data == undefined || typeof data != "string") {
            context.throwError(`invalid Data property`);
            return;
        }

        const tcpSocket = tcpSockets.get(tcpSocketObject.id);

        if (tcpSocket) {
            tcpSocket.write(data);
            context.propagateValueThroughSeqout();
        } else {
            context.throwError("TCP socket not found");
        }
    }
});

registerAction({
    type: "TCPDisconnect",
    execute(context) {
        const tcpSocket = context.evalProperty("socket");
        if (!tcpSocket) {
            context.throwError(`invalid Socket property`);
            return;
        }

        context = context.startAsyncExecution();

        (async (tcpSocketId: number) => {
            const tcpSocket = tcpSockets.get(tcpSocketId);

            if (tcpSocket) {
                tcpSocket.disconnect();
                context.propagateValueThroughSeqout();
            } else {
                context.throwError("TCP socket not found");
            }

            context.endAsyncExecution();
        })(tcpSocket.id);
    }
});

////////////////////////////////////////////////////////////////////////////////

class TCPListenExecutionState implements IComponentExecutionState {
    constructor(
        public port: number,
        public ipAddress: string | undefined,
        public maxConnections: number
    ) {}

    server: net.Server | undefined;

    start(context: DashboardComponentContext) {
        context = context.startAsyncExecution();

        var server = net.createServer();
        this.server = server;

        server.on("close", () => {
            this.server = undefined;

            context.setComponentExecutionState(undefined);
            context.propagateValue("close", null);
            context.endAsyncExecution();
        });

        server.on("connection", socket => {
            const constructorParams: TCPSocketConstructorParams = {
                ipAddress: (socket.address() as net.AddressInfo).address ?? "",
                port: (socket.address() as net.AddressInfo).port ?? 0
            };

            const tcpSocket = createTCPSocket("server", constructorParams);

            tcpSocket.setSocket(socket);

            context.propagateValue("connection", {
                id: tcpSocket.id,
                status: tcpSocket.status
            });
        });

        server.on("error", err => {
            let executionState =
                context.getComponentExecutionState<TCPListenExecutionState>();
            if (executionState) {
                context.throwError(err.toString());
                context.setComponentExecutionState(undefined);
                context.endAsyncExecution();
            }
        });

        server.on("listening", function () {});

        server.maxConnections = this.maxConnections;

        server.listen(this.port);
    }

    end(context: DashboardComponentContext) {
        if (this.server) {
            this.server.close();
        }
    }

    onDestroy() {
        if (this.server) {
            this.server.close();
        }
    }
}
