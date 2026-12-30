import type mqtt from "mqtt";

import { sendMqttEvent } from "../engine/mqtt-event";
import { objectCreated, registerObjectType } from "../registry";

////////////////////////////////////////////////////////////////////////////////

const mqttConnections = new Map<number, MQTTConnection>();
let nextMQTTConnectionId = 1;

function createMQTTConnection(
    id: number,
    constructorParams: MQTTConnectionConstructorParams,
    wasmModuleId?: number
) {
    const mqttConnection = new MQTTConnection(
        id,
        constructorParams,
        wasmModuleId
    );
    mqttConnections.set(id, mqttConnection);
    objectCreated(mqttConnection);
    return mqttConnection;
}

////////////////////////////////////////////////////////////////////////////////

registerObjectType({
    type: "MQTTConnection",
    dependencies: ["mqtt"],

    editConstructorParams: (variable, constructorParams, services) =>
        services.showDialog({
            title: variable.description || variable.fullName,
            fields: [
                {
                    name: "protocol",
                    type: "enum",
                    enumItems: [
                        "mqtt",
                        "mqtts",
                        "ws",
                        "wss",
                        "tcp",
                        "ssl",
                        "wx",
                        "wxs"
                    ]
                },
                {
                    name: "host",
                    type: "string",
                    required: true
                },
                {
                    name: "port",
                    type: "number",
                    required: true
                },
                {
                    name: "userName",
                    type: "string"
                },
                {
                    name: "password",
                    type: "password"
                }
            ],
            values: constructorParams || {
                protocol: "mqtt",
                host: "",
                port: 1883,
                userName: "",
                password: ""
            },
            okButtonText: "Connect",
            progressText: "Connecting...",
            onOk: async values => {
                const mqttConnection = new MQTTConnection(
                    0,
                    values as MQTTConnectionConstructorParams
                );
                await mqttConnection.connect();
                mqttConnection.disconnect();
            }
        }),

    createValue: (
        constructorParams: MQTTConnectionConstructorParams,
        runtime: boolean
    ) => {
        if (constructorParams.id != undefined) {
            const existingConnection = mqttConnections.get(
                constructorParams.id
            );
            if (existingConnection) {
                return existingConnection;
            }
        }
        const mqttConnection = createMQTTConnection(
            nextMQTTConnectionId++,
            constructorParams
        );
        if (runtime) {
            mqttConnection.connect();
        }
        return mqttConnection;
    },
    destroyValue: (
        objectVariable: MQTTConnection,
        newValue?: MQTTConnection
    ) => {
        if (newValue && newValue.id == objectVariable.id) {
            return;
        }
        const mqttConnection = mqttConnections.get(objectVariable.id);
        if (mqttConnection) {
            mqttConnection.destroy();
            mqttConnections.delete(mqttConnection.id);
        }
    },
    getValue: (variableValue: any): MQTTConnection | null => {
        return variableValue
            ? mqttConnections.get(variableValue.id) ?? null
            : null;
    },
    valueFieldDescriptions: [
        {
            name: "protocol",
            valueType: "string",
            getFieldValue: (value: MQTTConnection): string => {
                return value.protocol;
            }
        },
        {
            name: "host",
            valueType: "string",
            getFieldValue: (value: MQTTConnection): string => {
                return value.host;
            }
        },
        {
            name: "port",
            valueType: "integer",
            getFieldValue: (value: MQTTConnection): number => {
                return value.port;
            }
        },
        {
            name: "userName",
            valueType: "string",
            getFieldValue: (value: MQTTConnection): string => {
                return value.userName;
            }
        },
        {
            name: "password",
            valueType: "string",
            getFieldValue: (value: MQTTConnection): string => {
                return value.password;
            }
        },
        {
            name: "isConnected",
            valueType: "boolean",
            getFieldValue: (value: MQTTConnection): boolean => {
                return value.isConnected;
            }
        },
        {
            name: "id",
            valueType: "integer",
            getFieldValue: (value: MQTTConnection): number => {
                return value.id;
            }
        }
    ]
});

////////////////////////////////////////////////////////////////////////////////

interface MQTTConnectionConstructorParams {
    id?: number;
    protocol: string;
    host: string;
    port: number;
    userName: string;
    password: string;
}

class MQTTConnection {
    constructor(
        public id: number,
        public constructorParams: MQTTConnectionConstructorParams,
        public wasmModuleId?: number
    ) {
        //console.log("new MQTTConnection", id);
    }

    client: mqtt.MqttClient | undefined;
    isConnected: boolean = false;
    error: string | undefined = undefined;

    // incremented to cancel a connect() that is still loading the mqtt module
    connectGeneration = 0;

    get protocol() {
        return this.constructorParams.protocol;
    }
    get host() {
        return this.constructorParams.host;
    }
    get port() {
        return this.constructorParams.port;
    }
    get userName() {
        return this.constructorParams.userName;
    }

    get password() {
        return this.constructorParams.password;
    }

    get status() {
        return {
            label: `${this.constructorParams.protocol}://${this.constructorParams.host}:${this.constructorParams.port}`,
            image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsIAAA7CARUoSoAAAAItSURBVEhL1dZNSBVRGMbxmcjCiFz14aJVlKtcVFjUJghCIlq5aBHoQiwoyJaRCzdRUUhQUIuIyKiEdoLuolCQEgQzyk8KjTZhidEnwe3/nJl3ermc8m5c9MCPmTtn5rz3zMw596alUilZzqzIt8uWYgRpmp5ncxQ/4YelL/EJ9/AQ87CkOIMT4VOS/MIq9NDvuXBEBfIiL/VxCW/Qjmr4tMG+mMwU/boCW7ETB3EKdzEFu8h7jr3w0XUandrHYwViWYdDeAT/DeUbTsPnAL5jOlZAw9b9+1v2oB++iFyGzzFER9CHEfTiAhpRg/KcxGf4Ilfh0xIrMAN/kUyjE7Xw2Yc5+HM7UCRWQJ35C7x3aIVPPWbhzzuCkFgBPczj6MIQyh+q3MEaWBqgOWLteo03IVrAR5NrF26jvJCe1VpYmuHbr2PJAj778Qq+kx74ZeYBrO0r6mMF9CbcQAs264CLHvIgrBM5C8s2LMDabsUK6P7ZCR9wCf413YgXsHMWsR2Wa7C2iViBcXeCGcYWWHbjC6y9G5Yd0CzW8ehEixWQUWyA5QqsTROuDopW1gHoeFGgkt8Dve8Xs92Qm9DtUfQ2Hc52Q8ePs90/qfQHR+uLXltFE/JpthuiBc7yLN9qNCGVFqhCU7Yb8iTfKrpFWnWVt/iBaAF18q9o/bFM5FtFr/D6bDf5CBUoVmVf4D40fD3s12V0XPd9NZT30OSbzK2Eokk2Bk28kP/9X0WS/AaVCm1sgeHGuwAAAABJRU5ErkJggg==",
            color: this.error ? "red" : this.isConnected ? "green" : "gray",
            error: this.error
        };
    }

    async connect() {
        //console.log("connect called", this.id);

        const generation = ++this.connectGeneration;

        const mqtt = await import("mqtt");

        if (generation != this.connectGeneration) {
            return;
        }

        // a replaced client would keep reconnecting forever
        this.endClient();

        this.client = mqtt.default.connect(undefined as any, {
            protocol: this.constructorParams.protocol as any,
            host: this.constructorParams.host,
            port: this.constructorParams.port,
            username: this.constructorParams.userName,
            password: this.constructorParams.password
        });

        this.client.on("connect", () => {
            //console.log("connect event", this.id);

            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "connect", null);
            }

            this.isConnected = true;
        });

        this.client.on("reconnect", () => {
            //console.log("reconnect event", this.id);

            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "reconnect", null);
            }
        });

        this.client.on("close", () => {
            //console.log("close event", this.id);

            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "close", null);
            }

            this.isConnected = false;
        });

        this.client.on("disconnect", () => {
            //console.log("disconnect event", this.id);

            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "disconnect", null);
            }
        });

        this.client.on("offline", () => {
            //console.log("offline event", this.id);

            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "offline", null);
            }
        });

        this.client.on("error", err => {
            //console.log("error event", this.id);

            if (this.wasmModuleId != undefined) {
                sendMqttEvent(
                    this.wasmModuleId,
                    this.id,
                    "error",
                    err.toString()
                );
            }
        });

        this.client.on("message", (topic, message) => {
            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "message", {
                    topic,
                    payload: message.toString()
                });
            }
        });

        this.client.on("end", () => {
            //console.log("end event", this.id);
            if (this.wasmModuleId != undefined) {
                sendMqttEvent(this.wasmModuleId, this.id, "end", null);
            }

            if (this.client) {
                this.client = undefined;
                this.isConnected = false;
            }
        });

        if (this.wasmModuleId == undefined) {
            return new Promise<void>((resolve, reject) => {
                const onConnect = () => {
                    if (this.client) {
                        this.isConnected = true;
                        this.client!.off("connect", onConnect);
                        resolve();
                    } else {
                        reject(`client is undefined ${this.id}`);
                    }
                };

                const onError = (err: Error) => {
                    //console.log("onError", this.id);

                    this.client!.off("error", onError);
                    this.endClient();

                    this.isConnected = false;
                    this.error = err.toString();
                    reject(err.toString());
                };

                this.client!.on("connect", onConnect);
                this.client!.on("error", onError);
            });
        }
    }

    subscribe(topic: string) {
        if (this.client) {
            this.client.subscribe(topic, { qos: 0, rap: true, rh: 1 });
        }
    }

    unsubscribe(topic: string) {
        if (this.client) {
            this.client.unsubscribe(topic);
        }
    }

    publish(topic: string, payload: string) {
        if (this.client) {
            this.client.publish(topic, payload, {
                qos: 0,
                retain: true,
                dup: false
            });
        }
    }

    disconnect() {
        this.connectGeneration++;
        if (this.client) {
            this.client.end();
        }
    }

    destroy() {
        this.connectGeneration++;
        this.endClient();
    }

    // stop the client for good, without reporting its events
    private endClient() {
        const client = this.client;
        if (client) {
            this.client = undefined;
            client.removeAllListeners();
            client.on("error", () => {});
            client.end(true);
            this.isConnected = false;
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

const MQTT_ERROR_OK = 0;
const MQTT_ERROR_OTHER = 1;

function eez_mqtt_init(
    wasmModuleId: number,
    protocol: string,
    host: string,
    port: number,
    userName: string,
    password: string
) {
    // console.log(
    //     "eez_mqtt_init",
    //     wasmModuleId,
    //     protocol,
    //     host,
    //     port,
    //     userName,
    //     password
    // );

    const id = nextMQTTConnectionId++;

    const constructorParams: MQTTConnectionConstructorParams = {
        id,
        protocol,
        host,
        port,
        userName,
        password
    };

    createMQTTConnection(id, constructorParams, wasmModuleId);

    return id;
}

function eez_mqtt_deinit(wasmModuleId: number, handle: number) {
    //console.log("eez_mqtt_free", wasmModuleId, handle);

    const mqttConnection = mqttConnections.get(handle);
    if (!mqttConnection) {
        return MQTT_ERROR_OTHER;
    }

    mqttConnection.destroy();

    mqttConnections.delete(handle);

    return MQTT_ERROR_OK;
}

function eez_mqtt_connect(wasmModuleId: number, handle: number) {
    //console.log("eez_mqtt_connect", wasmModuleId, handle);

    const mqttConnection = mqttConnections.get(handle);
    if (!mqttConnection) {
        return MQTT_ERROR_OTHER;
    }

    mqttConnection.connect();

    return MQTT_ERROR_OK;
}

function eez_mqtt_disconnect(wasmModuleId: number, handle: number) {
    //console.log("eez_mqtt_disconnect", wasmModuleId, handle);

    const mqttConnection = mqttConnections.get(handle);
    if (!mqttConnection) {
        return MQTT_ERROR_OTHER;
    }

    mqttConnection.disconnect();

    return MQTT_ERROR_OK;
}

function eez_mqtt_subscribe(
    wasmModuleId: number,
    handle: number,
    topic: string
) {
    //console.log("eez_mqtt_subscribe", wasmModuleId, handle, topic);

    const mqttConnection = mqttConnections.get(handle);
    if (!mqttConnection) {
        return MQTT_ERROR_OTHER;
    }

    mqttConnection.subscribe(topic);

    return MQTT_ERROR_OK;
}

function eez_mqtt_unsubscribe(
    wasmModuleId: number,
    handle: number,
    topic: string
) {
    //console.log("eez_mqtt_unsubscribe", wasmModuleId, handle, topic);

    const mqttConnection = mqttConnections.get(handle);
    if (!mqttConnection) {
        return MQTT_ERROR_OTHER;
    }

    mqttConnection.unsubscribe(topic);

    return MQTT_ERROR_OK;
}

function eez_mqtt_publish(
    wasmModuleId: number,
    handle: number,
    topic: string,
    payload: string
) {
    //console.log("eez_mqtt_publish", wasmModuleId, handle, topic, payload);

    const mqttConnection = mqttConnections.get(handle);
    if (!mqttConnection) {
        return MQTT_ERROR_OTHER;
    }

    mqttConnection.publish(topic, payload);

    return MQTT_ERROR_OK;
}

////////////////////////////////////////////////////////////////////////////////

// called by the MQTT actions of the engine
(global as any).eez_mqtt_init = eez_mqtt_init;
(global as any).eez_mqtt_deinit = eez_mqtt_deinit;
(global as any).eez_mqtt_connect = eez_mqtt_connect;
(global as any).eez_mqtt_disconnect = eez_mqtt_disconnect;
(global as any).eez_mqtt_subscribe = eez_mqtt_subscribe;
(global as any).eez_mqtt_unsubscribe = eez_mqtt_unsubscribe;
(global as any).eez_mqtt_publish = eez_mqtt_publish;
