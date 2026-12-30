import type { ModbusRTUClient, ModbusTCPClient } from "jsmodbus";
import type * as JsmodbusModule from "jsmodbus";

import { onWasmFlowRuntimeTerminate } from "../engine/modules";
import {
    SerialConnection,
    serialConnections
} from "../object-types/serial-connection";
import { getSerialPort } from "../object-types/serial-port";
import { TCPSocket, tcpSockets } from "../object-types/tcp-socket";
import { registerAction } from "../registry";
import type { IWasmFlowRuntime } from "../types";

////////////////////////////////////////////////////////////////////////////////

const modbusClients = new Map<
    number,
    Map<string, ModbusRTUClient | ModbusTCPClient>
>();

onWasmFlowRuntimeTerminate((wasmFlowRuntime: IWasmFlowRuntime) => {
    modbusClients.delete(wasmFlowRuntime.wasmModuleId);
});

////////////////////////////////////////////////////////////////////////////////

registerAction({
    type: "ModbusActionComponent",
    dependencies: ["jsmodbus"],
    execute(context) {
        const connection = context.evalProperty("connection");
        if (!connection) {
            context.throwError(`modbus invalid Connection`);
            return;
        }

        const serverAddress = context.evalProperty("serverAddress");
        if (!serverAddress) {
            context.throwError(`invalid Server address`);
            return;
        }

        const command = context.getUint8Param(0);

        const timeout = context.evalProperty("timeout");
        if (!timeout) {
            context.throwError(`invalid Timeout`);
            return;
        }

        function getModbusClient() {
            let connectionObject: SerialConnection | TCPSocket | undefined;

            connectionObject = serialConnections.get(connection.id);
            if (!connectionObject) {
                connectionObject = tcpSockets.get(connection.id);
            }

            if (!connectionObject) {
                context.throwError(
                    `modbus invalid Connection ${connection.id}`
                );
                return undefined;
            }

            connectionObject.read(); // do not accumulate read data

            let connectionId =
                connectionObject instanceof SerialConnection
                    ? "serial-" +
                      connectionObject.connectionId +
                      "-" +
                      timeout
                    : "tcp-" + connectionObject.id;

            let client;
            let runtimeModbusClients = modbusClients.get(
                context.WasmFlowRuntime.wasmModuleId
            );
            if (runtimeModbusClients) {
                client = runtimeModbusClients.get(connectionId);
            }
            if (!client) {
                try {
                    if (connectionObject instanceof SerialConnection) {
                        const serialPort = getSerialPort(
                            connectionObject.connectionId
                        );

                        const { ModbusRTUClient } =
                            require("jsmodbus") as typeof JsmodbusModule;

                        client = new ModbusRTUClient(
                            serialPort,
                            serverAddress,
                            timeout
                        );
                    } else {
                        if (!connectionObject.socket) {
                            return undefined;
                        }

                        const { ModbusTCPClient } =
                            require("jsmodbus") as typeof JsmodbusModule;

                        client = new ModbusTCPClient(
                            connectionObject.socket,
                            serverAddress
                        );

                        connectionObject.socket.emit("connect", false);
                    }

                    if (!runtimeModbusClients) {
                        runtimeModbusClients = new Map();
                        modbusClients.set(
                            context.WasmFlowRuntime.wasmModuleId,
                            runtimeModbusClients
                        );
                    }

                    runtimeModbusClients.set(connectionId, client);
                } catch (err: any) {
                    console.warn(err);
                    context.throwError(err.toString());
                    return undefined;
                }
            }

            return client;
        }

        let modbusClient = getModbusClient();
        if (!modbusClient) {
            context.throwError(`failed to create Modbus client`);
            return;
        }

        if (command == 1) {
            // 01 (0x01) Read Coils
            const startingRegisterAddress = context.evalProperty(
                "startingRegisterAddress"
            );
            if (typeof startingRegisterAddress != "number") {
                context.throwError(`invalid Starting register address`);
                return;
            }

            const quantityOfRegisters = context.evalProperty(
                "quantityOfRegisters"
            );
            if (typeof quantityOfRegisters != "number") {
                context.throwError(`invalid Quantity of registers`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .readCoils(startingRegisterAddress, quantityOfRegisters)
                .then(
                    resp => {
                        context.propagateValue(
                            "values",
                            resp.response.body.values
                        );
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        } else if (command == 2) {
            // 02 (0x02) Read Discrete Inputs
            const startingRegisterAddress = context.evalProperty(
                "startingRegisterAddress"
            );
            if (typeof startingRegisterAddress != "number") {
                context.throwError(`invalid Starting register address`);
                return;
            }

            const quantityOfRegisters = context.evalProperty(
                "quantityOfRegisters"
            );
            if (typeof quantityOfRegisters != "number") {
                context.throwError(`invalid Quantity of registers`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .readDiscreteInputs(
                    startingRegisterAddress,
                    quantityOfRegisters
                )
                .then(
                    resp => {
                        context.propagateValue(
                            "values",
                            resp.response.body.discrete
                        );
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        } else if (command == 3) {
            // 03 (0x03) Read Holding Registers
            const startingRegisterAddress = context.evalProperty(
                "startingRegisterAddress"
            );
            if (typeof startingRegisterAddress != "number") {
                context.throwError(`invalid Starting register address`);
                return;
            }

            const quantityOfRegisters = context.evalProperty(
                "quantityOfRegisters"
            );
            if (typeof quantityOfRegisters != "number") {
                context.throwError(`invalid Quantity of registers`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .readHoldingRegisters(
                    startingRegisterAddress,
                    quantityOfRegisters
                )
                .then(
                    resp => {
                        context.propagateValue(
                            "values",
                            resp.response.body.values
                        );
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        } else if (command == 4) {
            // 04 (0x04) Read Input Registers
            const startingRegisterAddress = context.evalProperty(
                "startingRegisterAddress"
            );
            if (typeof startingRegisterAddress != "number") {
                context.throwError(`invalid Starting register address`);
                return;
            }

            const quantityOfRegisters = context.evalProperty(
                "quantityOfRegisters"
            );
            if (typeof quantityOfRegisters != "number") {
                context.throwError(`invalid Quantity of registers`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .readInputRegisters(
                    startingRegisterAddress,
                    quantityOfRegisters
                )
                .then(
                    resp => {
                        context.propagateValue(
                            "values",
                            resp.response.body.values
                        );
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        } else if (command == 5) {
            // 05 (0x05) Write Single Coil
            const registerAddress = context.evalProperty("registerAddress");
            if (typeof registerAddress != "number") {
                context.throwError(`invalid Register address`);
                return;
            }

            const coilValue = context.evalProperty("coilValue");
            if (typeof coilValue != "boolean") {
                context.throwError(`invalid Coil value`);
                return;
            }

            context.startAsyncExecution();

            modbusClient.writeSingleCoil(registerAddress, coilValue).then(
                resp => {
                    context.propagateValueThroughSeqout();
                    context.endAsyncExecution();
                },
                error => {
                    console.warn(error);
                    context.throwError(error.message);
                    context.endAsyncExecution();
                }
            );
        } else if (command == 6) {
            // 06 (0x06) Write Single Register
            const registerAddress = context.evalProperty("registerAddress");
            if (typeof registerAddress != "number") {
                context.throwError(`invalid Register address`);
                return;
            }

            const registerValue = context.evalProperty("registerValue");
            if (typeof registerValue != "number") {
                context.throwError(`invalid Register value`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .writeSingleRegister(registerAddress, registerValue)
                .then(
                    resp => {
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        } else if (command == 15) {
            // 15 (0x0F) Write Multiple Coils
            const startingRegisterAddress = context.evalProperty(
                "startingRegisterAddress"
            );
            if (typeof startingRegisterAddress != "number") {
                context.throwError(`invalid Starting register address`);
                return;
            }

            const coilValues = context.evalProperty("coilValues");
            if (!Array.isArray(coilValues)) {
                context.throwError(`invalid Coil values`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .writeMultipleCoils(startingRegisterAddress, coilValues)
                .then(
                    resp => {
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        } else if (command == 16) {
            // 16 (0x10) Write Multiple Registers
            const startingRegisterAddress = context.evalProperty(
                "startingRegisterAddress"
            );
            if (typeof startingRegisterAddress != "number") {
                context.throwError(`invalid Starting register address`);
                return;
            }

            const registerValues = context.evalProperty("registerValues");
            if (!Array.isArray(registerValues)) {
                context.throwError(`invalid Register values`);
                return;
            }

            context.startAsyncExecution();

            modbusClient
                .writeMultipleRegisters(
                    startingRegisterAddress,
                    registerValues
                )
                .then(
                    resp => {
                        context.propagateValueThroughSeqout();
                        context.endAsyncExecution();
                    },
                    error => {
                        console.warn(error);
                        context.throwError(error.message);
                        context.endAsyncExecution();
                    }
                );
        }
    }
});
