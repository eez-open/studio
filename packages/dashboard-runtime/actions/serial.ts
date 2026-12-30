import { Stream } from "stream";

import {
    createSerialConnection,
    SerialConnection,
    serialConnections
} from "../object-types/serial-connection";
import type { SerialConnectionConstructorParams } from "../object-types/serial-port";
import { registerAction } from "../registry";

registerAction({
    type: "SerialInit",
    dependencies: ["serialport"],
    execute(context) {
        const port = context.evalProperty<string>("port");
        if (!port || typeof port != "string") {
            context.throwError(`invalid Port property`);
            return;
        }

        const baudRate = context.evalProperty<number>("baudRate");
        if (
            baudRate == undefined ||
            typeof baudRate != "number" ||
            isNaN(baudRate) ||
            baudRate <= 0
        ) {
            context.throwError(`invalid Baud rate property`);
            return;
        }

        const dataBits = context.evalProperty<number>("dataBits");
        if (
            dataBits == undefined ||
            typeof dataBits != "number" ||
            isNaN(dataBits) ||
            (dataBits != 8 &&
                dataBits != 5 &&
                dataBits != 6 &&
                dataBits != 5)
        ) {
            context.throwError(`invalid Data bits property`);
            return;
        }

        const stopBits = context.evalProperty<number>("stopBits");
        if (
            stopBits == undefined ||
            typeof stopBits != "number" ||
            isNaN(stopBits) ||
            (stopBits != 1 && stopBits != 2)
        ) {
            context.throwError(`invalid Stop bits property`);
            return;
        }

        const parity = context.evalProperty<string>("parity");
        if (
            !parity ||
            typeof parity != "string" ||
            (parity != "none" &&
                parity != "even" &&
                parity != "mark" &&
                parity != "odd" &&
                parity != "space")
        ) {
            context.throwError(`invalid Partiy property`);
            return;
        }

        const constructorParams: SerialConnectionConstructorParams = {
            port,
            baudRate,
            dataBits,
            stopBits,
            parity
        };

        const serialConnection = createSerialConnection(constructorParams);

        context.assignProperty(
            "connection",
            {
                id: serialConnection.id,
                status: serialConnection.status
            },
            undefined
        );

        context.propagateValueThroughSeqout();
    }
});

registerAction({
    type: "SerialConnect",
    dependencies: ["serialport"],
    execute(context) {
        const serialConnection =
            context.evalProperty<SerialConnection>("connection");
        if (!serialConnection || serialConnection.destroyed) {
            context.throwError(`invalid connection`);
            return;
        }

        context = context.startAsyncExecution();

        (async (serialConnectionId: number) => {
            let serialConnection =
                serialConnections.get(serialConnectionId);
            if (serialConnection && !serialConnection.destroyed) {
                try {
                    await serialConnection.connect();

                    if (serialConnection.destroyed) {
                        serialConnection.disconnect();
                        context.throwError(`invalid connection`);
                    } else {
                        context.setPropertyField(
                            "connection",
                            "id",
                            serialConnection.id
                        );
                        context.propagateValueThroughSeqout();
                    }
                } catch (err: any) {
                    context.throwError(err.toString());
                }
            } else {
                context.throwError(
                    `serial connection ${serialConnectionId} not found`
                );
            }

            context.endAsyncExecution();
        })(serialConnection.id);
    }
});

registerAction({
    type: "SerialDisconnect",
    dependencies: ["serialport"],
    execute(context) {
        const serialConnection = context.evalProperty("connection");
        if (!serialConnection) {
            context.throwError(`invalid connection`);
            return;
        }

        context = context.startAsyncExecution();

        (async (serialConnectionId: number) => {
            const serialConnection =
                serialConnections.get(serialConnectionId);

            if (serialConnection) {
                serialConnection.disconnect();

                context.propagateValueThroughSeqout();
            } else {
                context.throwError("serial connection not found");
            }

            context.endAsyncExecution();
        })(serialConnection.id);
    }
});

registerAction({
    type: "SerialRead",
    dependencies: ["serialport"],
    execute(context) {
        const serialConnection = context.evalProperty("connection");
        if (!serialConnection) {
            context.throwError(`invalid connection`);
            return;
        }

        context = context.startAsyncExecution();

        const readableStream = new Stream.Readable();
        readableStream._read = () => {};

        context.propagateValue("data", readableStream);

        (async serialConnectionId => {
            const serialConnection =
                serialConnections.get(serialConnectionId);
            if (serialConnection) {
                if (serialConnection.isConnected) {
                    serialConnection.onRead = data => {
                        if (data) {
                            readableStream.push(data);
                        } else {
                            readableStream.destroy();
                            context.endAsyncExecution();
                        }
                    };
                } else {
                    context.throwError("not connected");
                    context.endAsyncExecution();
                }
            } else {
                context.throwError("serial connection not found");
                context.endAsyncExecution();
            }
        })(serialConnection.id);
    }
});

registerAction({
    type: "SerialWrite",
    dependencies: ["serialport"],
    execute(context) {
        const serialConnection = context.evalProperty("connection");
        if (!serialConnection) {
            context.throwError(`invalid connection`);
            return;
        }

        const data = context.evalProperty("data");

        if (data) {
            if (typeof data === "string") {
                // valid string
            } else if (Array.isArray(data)) {
                if (!data.every(item => Number.isInteger(item) && item >= 0 && item <= 255)) {
                    context.throwError(`data must be a string or an array of integers between 0 and 255`);
                    return;
                }
            } else {
                context.throwError(`data must be a string or an array of integers between 0 and 255`);
                return;
            }
        }

        context = context.startAsyncExecution();

        (async (serialConnectionId: number, data: any) => {
            const serialConnection =
                serialConnections.get(serialConnectionId);
            if (serialConnection) {
                if (data) {
                    try {
                        if (Array.isArray(data)) {
                            serialConnection.write(Buffer.from(data));
                        } else {
                            serialConnection.write(data.toString());
                        }
                        context.propagateValueThroughSeqout();
                    } catch (err: any) {
                        context.throwError(err.toString());
                    }
                } else {
                    context.propagateValueThroughSeqout();
                }
            } else {
                context.throwError("serial connection not found");
            }
            context.endAsyncExecution();
        })(serialConnection.id, data);
    }
});

registerAction({
    type: "SerialListPorts",
    dependencies: ["serialport"],
    execute(context) {
        context = context.startAsyncExecution();

        (async () => {
            try {
                const ports = await SerialConnection.listPorts();
                context.propagateValue("ports", ports);
                context.propagateValueThroughSeqout();
            } catch (err: any) {
                context.throwError(err.toString());
            }
            context.endAsyncExecution();
        })();
    }
});
