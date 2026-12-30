import { objectCreated, registerObjectType } from "../registry";
import {
    connect,
    disconnect,
    getSerialPorts,
    SerialConnectionCallbacks,
    SerialConnectionConstructorParams,
    write
} from "./serial-port";

////////////////////////////////////////////////////////////////////////////////

export const serialConnections = new Map<number, SerialConnection>();
let nextSerialConnectionId = 0;

export function createSerialConnection(
    constructorParams: SerialConnectionConstructorParams
) {
    const id = nextSerialConnectionId++;
    const serialConnection = new SerialConnection(id, constructorParams);
    serialConnections.set(id, serialConnection);
    objectCreated(serialConnection);
    return serialConnection;
}

////////////////////////////////////////////////////////////////////////////////

registerObjectType({
    type: "SerialConnection",
    dependencies: ["serialport"],

    editConstructorParams: (variable, constructorParams, services) =>
        services.showDialog({
            title: variable.description || variable.fullName,
            fields: [
                {
                    name: "port",
                    type: "enum",
                    required: true,
                    enumItems: async () =>
                        (await getSerialPorts()).map(port => ({
                            id: port.path,
                            label:
                                port.path +
                                (port.manufacturer
                                    ? " - " + port.manufacturer
                                    : "") +
                                (port.productId ? " - " + port.productId : "")
                        }))
                },
                {
                    name: "baudRate",
                    type: "integer"
                },
                {
                    name: "dataBits",
                    type: "enum",
                    enumItems: [8, 7, 6, 5]
                },
                {
                    name: "stopBits",
                    type: "enum",
                    enumItems: [1, 2]
                },
                {
                    name: "parity",
                    type: "enum",
                    enumItems: ["none", "even", "mark", "odd", "space"]
                }
            ],
            values: constructorParams || {
                baudRate: 9600,
                dataBits: 8,
                stopBits: 1,
                parity: "none"
            },
            okButtonText: "Connect",
            progressText: "Connecting...",
            onOk: async values => {
                const serialConnection = new SerialConnection(
                    0,
                    values as SerialConnectionConstructorParams
                );
                await serialConnection.connect();
                serialConnection.disconnect();
            }
        }),

    createValue: createSerialConnection,
    destroyValue: (objectVariable: SerialConnection) => {
        const serialConnection = serialConnections.get(objectVariable.id);
        if (serialConnection) {
            serialConnection.disconnect();
            serialConnections.delete(serialConnection.id);
            serialConnection.destroyed = true;
        }
    },
    getValue: (variableValue: any): SerialConnection | null => {
        return variableValue
            ? serialConnections.get(variableValue.id) ?? null
            : null;
    },
    valueFieldDescriptions: [
        {
            name: "port",
            valueType: "string",
            getFieldValue: (value: SerialConnection): string => {
                return value.port;
            }
        },
        {
            name: "baudRate",
            valueType: "integer",
            getFieldValue: (value: SerialConnection): number => {
                return value.baudRate;
            }
        },
        {
            name: "dataBits",
            valueType: "integer",
            getFieldValue: (value: SerialConnection): number => {
                return value.dataBits;
            }
        },
        {
            name: "stopBits",
            valueType: "integer",
            getFieldValue: (value: SerialConnection): number => {
                return value.stopBits;
            }
        },
        {
            name: "parity",
            valueType: "string",
            getFieldValue: (value: SerialConnection): string => {
                return value.parity;
            }
        },
        {
            name: "isConnected",
            valueType: "boolean",
            getFieldValue: (value: SerialConnection): boolean => {
                return value.isConnected;
            }
        },
        {
            name: "id",
            valueType: "integer",
            getFieldValue: (value: SerialConnection): number => {
                return value.id;
            }
        }
    ]
});

////////////////////////////////////////////////////////////////////////////////

export class SerialConnection implements SerialConnectionCallbacks {
    constructor(
        public id: number,
        public constructorParams: SerialConnectionConstructorParams
    ) {}

    connectionId: string;
    error: string | undefined = undefined;
    receivedData: string | undefined;

    isConnected: boolean = false;

    destroyed: boolean = false;

    get port() {
        return this.constructorParams.port;
    }
    get baudRate() {
        return this.constructorParams.baudRate;
    }
    get dataBits() {
        return this.constructorParams.dataBits;
    }
    get stopBits() {
        return this.constructorParams.stopBits;
    }
    get parity() {
        return this.constructorParams.parity;
    }

    onRead: ((data: any) => void) | undefined;

    connectResolve: (() => void) | undefined;
    connectReject: ((err: any) => void) | undefined;

    get status() {
        return {
            label: `Port: ${this.constructorParams.port}, Baud rate: ${this.constructorParams.baudRate}, Data bits: ${this.constructorParams.dataBits}, Stop bits: ${this.constructorParams.stopBits}, Parity: ${this.constructorParams.parity}`,
            image: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 68.792 34.396"><g transform="translate(-21.422 -163.072)" fill="none"><circle stroke="black" cx="43.765" cy="180.27" r="7.955"/><circle stroke="black" cx="67.686" cy="180.27" r="7.955"/></g><path stroke="black" transform="translate(-21.422 -163.072)" d="M31.674 171.406v17.728M55.726 171.406v17.728M79.96 171.406v17.728"/></svg>`,
            color: this.error ? "red" : this.isConnected ? "green" : "gray",
            error: this.error
        };
    }

    async connect() {
        return new Promise<void>((resolve, reject) => {
            this.connectionId = connect(this.constructorParams, this);
            this.connectResolve = resolve;
            this.connectReject = reject;
        });
    }

    onConnected() {
        this.isConnected = true;

        if (this.connectResolve) {
            this.connectResolve();
            this.connectResolve = undefined;
            this.connectReject = undefined;
        }
    }

    onData(data: string) {
        if (!this.receivedData) {
            this.receivedData = data;
        } else {
            this.receivedData += data;
        }

        if (this.onRead) {
            this.onRead(this.read());
        }
    }

    onError(err: any) {
        this.error = err.toString();
        this.disconnect();

        if (this.connectReject) {
            this.connectReject(this.error);
            this.connectResolve = undefined;
            this.connectReject = undefined;
        }
    }

    onDisconnected() {
        if (this.onRead) {
            this.onRead(undefined);
            this.onRead = undefined;
        }

        this.isConnected = false;

        if (this.connectReject) {
            this.connectReject("disconnected");
            this.connectResolve = undefined;
            this.connectReject = undefined;
        }
    }

    disconnect() {
        if (this.isConnected) {
            disconnect(this.connectionId);
        }
    }

    read() {
        const data = this.receivedData;
        this.receivedData = undefined;
        return data;
    }

    write(data: string | Buffer) {
        if (!this.isConnected) {
            throw "not connected";
        }

        write(this.connectionId, data);
    }

    static async listPorts() {
        return await getSerialPorts();
    }
}
