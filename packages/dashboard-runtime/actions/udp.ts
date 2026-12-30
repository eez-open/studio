import type { Socket, SocketType } from "dgram";

import { onWasmFlowRuntimeTerminate } from "../engine/modules";
import { registerAction } from "../registry";
import type { IWasmFlowRuntime } from "../types";

// Based on 32-udp.js from https://github.com/node-red/node-red
// Copyright JS Foundation and other contributors, http://js.foundation
// Licensed under the Apache License, Version 2.0, see THIRD-PARTY.md

////////////////////////////////////////////////////////////////////////////////

// also used by the action in Studio
export const MODE_UDP = 0;
export const MODE_MULTICAST = 1;
export const MODE_BROADCAST = 2;

export const IPV4 = 0;
export const IPV6 = 1;

export const OUTPORT_TYPE_FIXED = 0;
export const OUTPORT_TYPE_RANDOM = 1;

////////////////////////////////////////////////////////////////////////////////

interface IPortInUse {
    wasmModuleId: number;
    port: number;
    server: Socket;
    group: string | undefined;
}

const udpInputPortsInUse = new Map<number, IPortInUse>();

onWasmFlowRuntimeTerminate((wasmFlowRuntime: IWasmFlowRuntime) => {
    for (const port of udpInputPortsInUse.keys()) {
        const { server, group } = udpInputPortsInUse.get(port)!;
        try {
            if (group) {
                server.dropMembership(group);
            }
            server.close();
        } catch (err: any) {
            console.error(
                `Free UDP input port in use ${port}: ${err.toString()}`
            );
        }
        udpInputPortsInUse.delete(port);
    }
});

////////////////////////////////////////////////////////////////////////////////

registerAction({
    type: "UDPInActionComponent",
    execute(context) {
        var os = require("os") as typeof import("os");
        var dgram = require("dgram") as typeof import("dgram");

        const multicast = context.getUint8Param(0);

        let group: string | undefined;
        let iface: string | undefined;
        if (multicast == MODE_MULTICAST) {
            group = context.evalProperty<string>("group");
            if (group == undefined || typeof group != "string") {
                context.throwError(`invalid Group property`);
                return;
            }

            iface = context.evalProperty<string>("iface");
            if (iface != undefined && typeof iface != "string") {
                context.throwError(`invalid Local interface property`);
                return;
            }
        }

        const port = context.evalProperty<number>("port");
        if (port == undefined || typeof port != "number") {
            context.throwError(`invalid Port property`);
            return;
        }

        const ipv: SocketType =
            context.getUint8Param(1) == IPV6 ? "udp6" : "udp4";

        if (iface && iface.indexOf(".") === -1) {
            const networkInterface = os.networkInterfaces()[iface];

            if (networkInterface) {
                try {
                    if (networkInterface[0].hasOwnProperty("scopeid")) {
                        if (ipv === "udp4") {
                            iface = networkInterface[1].address;
                        } else {
                            iface = networkInterface[0].address;
                        }
                    } else {
                        if (ipv === "udp4") {
                            iface = networkInterface[0].address;
                        } else {
                            iface = networkInterface[1].address;
                        }
                    }
                } catch (e) {
                    iface = undefined;
                }
            } else {
                iface = undefined;
            }
        }

        var opts = { type: ipv, reuseAddr: true };
        var server: Socket;

        const portInUse = udpInputPortsInUse.get(port);

        context.startAsyncExecution();

        if (!portInUse) {
            server = dgram.createSocket(opts);

            server.bind(port, function () {
                if (multicast == MODE_MULTICAST && group) {
                    server.setBroadcast(true);
                    server.setMulticastLoopback(false);
                    try {
                        server.setMulticastTTL(128);
                        server.addMembership(group, iface);
                    } catch (err: any) {
                        context.throwError(err.toString());
                    }
                }
            });

            udpInputPortsInUse.set(port, {
                wasmModuleId: context.WasmFlowRuntime.wasmModuleId,
                port,
                server,
                group
            });
        } else {
            server = portInUse.server; // re-use existing
        }

        server.on("error", function (err) {
            context.throwError(err.toString());
            context.endAsyncExecution();
        });

        server.on("message", function (message, remote) {
            context.propagateValue("message", {
                payload: message,
                address: remote.address,
                port: remote.port
            });
        });

        server.on("listening", function () {
            context.propagateValueThroughSeqout();
        });
    }
});

registerAction({
    type: "UDPOutActionComponent",
    execute(context) {
        var os = require("os") as typeof import("os");
        var dgram = require("dgram") as typeof import("dgram");

        const multicast = context.getUint8Param(0);

        let address: string | undefined;

        let group: string | undefined;
        let iface: string | undefined;

        if (multicast != MODE_MULTICAST) {
            address = context.evalProperty<string>("address");
            if (address == undefined || typeof address != "string") {
                context.throwError(`invalid Address property`);
            }
        } else {
            group = context.evalProperty<string>("group");
            if (group == undefined || typeof group != "string") {
                context.throwError(`invalid Group property`);
            }

            iface = context.evalProperty<string>("iface");
            if (iface != undefined && typeof iface != "string") {
                context.throwError(`invalid Local interface property`);
                return;
            }
        }

        const port = context.evalProperty<number>("port");
        if (port == undefined || typeof port != "number") {
            context.throwError(`invalid Port property`);
            return;
        }

        const ipv: SocketType =
            context.getUint8Param(1) == IPV6 ? "udp6" : "udp4";

        const outportType = context.getUint8Param(2);

        let outport: number | undefined;
        if (outportType == OUTPORT_TYPE_FIXED) {
            outport = context.evalProperty<number>("outport");
            if (outport == undefined || typeof outport != "number") {
                context.throwError(`invalid Outport property`);
                return;
            }
        }

        const payload = context.evalProperty<string>("payload");
        if (payload == undefined || typeof payload != "string") {
            context.throwError(`invalid Payload property`);
            return;
        }

        if (iface && iface.indexOf(".") === -1) {
            const networkInterface = os.networkInterfaces()[iface];

            if (networkInterface) {
                try {
                    if (networkInterface[0].hasOwnProperty("scopeid")) {
                        if (ipv === "udp4") {
                            iface = networkInterface[1].address;
                        } else {
                            iface = networkInterface[0].address;
                        }
                    } else {
                        if (ipv === "udp4") {
                            iface = networkInterface[0].address;
                        } else {
                            iface = networkInterface[1].address;
                        }
                    }
                } catch (e) {
                    iface = undefined;
                }
            } else {
                iface = undefined;
            }
        }

        var opts = { type: ipv, reuseAddr: true };

        var sock: Socket;

        var p = outport || port || 0;

        context.startAsyncExecution();

        if (p != 0 && udpInputPortsInUse.has(p)) {
            sock = udpInputPortsInUse.get(p)!.server;
            if (multicast != MODE_UDP) {
                sock.setBroadcast(true);
                sock.setMulticastLoopback(false);
            }
        } else {
            sock = dgram.createSocket(opts);
            if (multicast != MODE_UDP) {
                sock.bind(outport, function () {
                    // have to bind before you can enable broadcast...
                    sock.setBroadcast(true); // turn on broadcast
                    sock.setMulticastLoopback(false); // turn off loopback
                    if (multicast == MODE_MULTICAST && group) {
                        try {
                            sock.setMulticastTTL(128);
                            sock.addMembership(group, iface); // Add to the multicast group
                        } catch (e: any) {
                            context.throwError(e.toString());
                            context.endAsyncExecution();
                        }
                    }
                });
            } else if (
                outport !== undefined &&
                !udpInputPortsInUse.has(outport)
            ) {
                sock.bind(outport);
            }

            sock.on("error", function (err) {
                context.throwError(err.toString());
                context.endAsyncExecution();
            });

            udpInputPortsInUse.set(p, {
                wasmModuleId: context.WasmFlowRuntime.wasmModuleId,
                port: p,
                server: sock,
                group
            });
        }

        sock.send(
            payload,
            0,
            payload.length,
            port,
            multicast != MODE_MULTICAST ? address : group,
            function (err, bytes) {
                if (err) {
                    context.throwError(err.toString());
                }
                context.propagateValueThroughSeqout();
                context.endAsyncExecution();
            }
        );
    }
});
