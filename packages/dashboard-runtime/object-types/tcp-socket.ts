import * as net from "net";

import { objectCreated, registerObjectType } from "../registry";

////////////////////////////////////////////////////////////////////////////////

export const tcpSockets = new Map<number, TCPSocket>();
let nextTCPSocketId = 0;

export function createTCPSocket(
    type: "server" | "client",
    constructorParams: TCPSocketConstructorParams
) {
    const id = nextTCPSocketId++;
    const tcpSocket = new TCPSocket(type, id, constructorParams);
    tcpSockets.set(id, tcpSocket);
    objectCreated(tcpSocket);
    return tcpSocket;
}

////////////////////////////////////////////////////////////////////////////////

registerObjectType({
    type: "TCPSocket",

    createValue: (constructorParams: TCPSocketConstructorParams) => {
        return {
            constructorParams,
            status: {}
        };
    },
    destroyValue: (objectVariable: TCPSocket) => {
        const tcpSocket = tcpSockets.get(objectVariable.id);
        if (tcpSocket) {
            tcpSocket.disconnect();
            tcpSockets.delete(tcpSocket.id);
        }
    },
    getValue: (variableValue: any): TCPSocket | null => {
        return variableValue ? tcpSockets.get(variableValue.id) ?? null : null;
    },
    valueFieldDescriptions: [
        {
            name: "ipAddress",
            valueType: "string",
            getFieldValue: (value: TCPSocket): string => {
                return value.constructorParams.ipAddress;
            }
        },
        {
            name: "port",
            valueType: "integer",
            getFieldValue: (value: TCPSocket): number => {
                return value.constructorParams.port;
            }
        },
        {
            name: "isConnected",
            valueType: "boolean",
            getFieldValue: (value: TCPSocket): boolean => {
                return value.isConnected;
            }
        },
        {
            name: "id",
            valueType: "integer",
            getFieldValue: (value: TCPSocket): number => {
                return value.id;
            }
        }
    ]
});

export interface TCPSocketConstructorParams {
    ipAddress: string;
    port: number;
}

////////////////////////////////////////////////////////////////////////////////

export class TCPSocket {
    constructor(
        public type: "server" | "client",
        public id: number,
        public constructorParams: TCPSocketConstructorParams
    ) {}

    socket: net.Socket | undefined;

    error: string | undefined = undefined;
    isConnected: boolean = false;

    get ipAddress() {
        return this.constructorParams.ipAddress;
    }

    get port() {
        return this.constructorParams.port;
    }

    get status() {
        return {
            label: `IP address: ${this.constructorParams.ipAddress}, Port: ${this.constructorParams.port}`,
            image: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68.792 34.396"><g transform="translate(-21.422 -163.072)" fill="none"><circle stroke="black" cx="43.765" cy="180.27" r="7.955"/><circle stroke="black" cx="67.686" cy="180.27" r="7.955"/></g><path stroke="black" transform="translate(-21.422 -163.072)" d="M31.674 171.406v17.728M55.726 171.406v17.728M79.96 171.406v17.728"/></svg>`,
            color: this.error ? "red" : this.isConnected ? "green" : "gray",
            error: this.error
        };
    }

    async connect() {
        return new Promise<void>((resolve, reject) => {
            this.socket = new net.Socket();

            let promiseCompleted = false;

            this.socket.on("connect", () => {
                this.isConnected = true;
                if (!promiseCompleted) {
                    promiseCompleted = true;
                    resolve();
                }
            });

            this.socket.on("ready", () => {});

            this.socket.on("error", err => {
                this.destroy();
                if (!promiseCompleted) {
                    promiseCompleted = true;
                    reject(err);
                }
            });

            this.socket.on("close", () => {
                this.destroy();
            });

            this.socket.on("end", () => {
                this.destroy();
            });

            this.socket.on("timeout", () => {
                this.destroy();
            });

            this.socket.connect({
                host: this.constructorParams.ipAddress,
                port: this.constructorParams.port
            });
        });
    }

    setSocket(socket: net.Socket) {
        this.isConnected = true;
        this.socket = socket;

        socket.on("error", err => {
            this.destroy();
        });

        socket.on("close", () => {
            this.destroy();
        });

        socket.on("end", () => {
            this.destroy();
        });

        socket.on("timeout", () => {
            this.destroy();
        });
    }

    disconnect() {
        if (this.socket) {
            this.socket.end();
            this.destroy();
        }
    }

    destroy() {
        if (this.socket) {
            this.socket.destroy();
            this.socket.unref();
            this.socket.removeAllListeners();
            this.socket = undefined;
        }

        this.isConnected = false;
    }

    read() {}

    write(data: string) {
        if (this.socket) {
            this.socket.write(data);
        }
    }
}
