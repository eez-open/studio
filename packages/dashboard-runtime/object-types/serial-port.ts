import type { SerialPort } from "serialport";
import type * as SerialportModule from "serialport";

function getSerialPortClass() {
    return (require("serialport") as typeof SerialportModule).SerialPort;
}

export async function getSerialPorts(): Promise<
    {
        path: string;
        manufacturer?: string;
        productId?: string;
        pnpId?: string;
    }[]
> {
    return await getSerialPortClass().list();
}

export interface SerialConnectionConstructorParams {
    port: string;
    baudRate: number;
    dataBits: 8 | 7 | 6 | 5;
    stopBits: 1 | 2;
    parity: "none" | "even" | "mark" | "odd" | "space";
}

export interface SerialConnectionCallbacks {
    onConnected(): void;
    onData(data: string): void;
    onError(err: any): void;
    onDisconnected(): void;
}

export function connect(
    params: SerialConnectionConstructorParams,
    callbacks: SerialConnectionCallbacks
) {
    const connectionId = crypto.randomUUID();

    connections.set(
        connectionId,
        new Connection(callbacks, connectionId, params)
    );

    return connectionId;
}

export function disconnect(connectionId: string) {
    const connection = connections.get(connectionId);
    if (connection) {
        connection.disconnect();
    }
}

export function write(connectionId: string, data: string | Buffer) {
    const connection = connections.get(connectionId);
    if (connection) {
        connection.write(data);
    }
}

export function getSerialPort(connectionId: string) {
    const connection = connections.get(connectionId);
    if (connection) {
        return connection.port;
    }
    return undefined;
}

////////////////////////////////////////////////////////////////////////////////

const CONF_CHUNK_SIZE = 64;

class Connection {
    port: SerialPort | undefined;
    connectedCalled: boolean = false;
    dataToWrite: Buffer | undefined;

    constructor(
        public callbacks: SerialConnectionCallbacks,
        public connectionId: string,
        params: SerialConnectionConstructorParams
    ) {
        try {
            const SerialPortClass = getSerialPortClass();
            this.port = new SerialPortClass(
                {
                    ...params,
                    path: params.port,
                    rtscts: false
                },
                (err: any) => {
                    if (err) {
                        this.callbacks.onError(err);
                    } else {
                        if (!this.connectedCalled) {
                            this.connectedCalled = true;
                            this.callbacks.onConnected();
                        }
                    }
                }
            );
        } catch (err) {
            this.callbacks.onError("Invalid port!");
            return;
        }

        this.port.on("open", () => {
            if (!this.connectedCalled) {
                this.connectedCalled = true;
                this.callbacks.onConnected();
            }
        });

        this.port.on("close", (err: any) => {
            this.disconnect();
        });

        this.port.on("error", (err: any) => {
            this.callbacks.onError(err);
        });

        this.port.on("data", (data: any) => {
            this.callbacks.onData(data.toString("binary"));
        });
    }

    disconnect() {
        if (this.port) {
            this.port.close();
            this.port = undefined;
        }

        this.callbacks.onDisconnected();

        connections.delete(this.connectionId);
    }

    sendNextChunkCallback = () => {
        if (this.port && this.dataToWrite) {
            let nextChunk;
            if (this.dataToWrite.length <= CONF_CHUNK_SIZE) {
                nextChunk = this.dataToWrite;
                this.dataToWrite = undefined;
            } else {
                nextChunk = this.dataToWrite.subarray(0, CONF_CHUNK_SIZE);
                this.dataToWrite = this.dataToWrite.subarray(CONF_CHUNK_SIZE);
            }

            this.port.write(nextChunk);

            if (this.dataToWrite) {
                this.port.drain(this.sendNextChunkCallback);
            }
        }
    };

    write(data: string | Buffer) {
        if (this.port) {
            if (this.dataToWrite) {
                if (typeof data == "string") {
                    this.dataToWrite = Buffer.concat([
                        this.dataToWrite,
                        Buffer.from(data, "binary")
                    ]);
                } else {
                    this.dataToWrite = Buffer.concat([this.dataToWrite, data]);
                }
            } else {
                if (typeof data == "string") {
                    this.dataToWrite = Buffer.from(data, "binary");
                } else {
                    this.dataToWrite = data;
                }
                this.port.drain(this.sendNextChunkCallback);
            }
        }
    }
}

const connections = new Map<string, Connection>();
