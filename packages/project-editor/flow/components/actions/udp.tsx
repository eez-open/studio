import React from "react";
import { makeObservable, observable } from "mobx";

import {
    ActionComponent,
    makeExpressionProperty
} from "project-editor/flow/component";
import { UDP_IN_ICON, UDP_OUT_ICON } from "project-editor/ui-components/icons";

import { getActionExecute } from "dashboard-runtime/actions";
import {
    IPV4,
    IPV6,
    MODE_BROADCAST,
    MODE_MULTICAST,
    MODE_UDP,
    OUTPORT_TYPE_FIXED,
    OUTPORT_TYPE_RANDOM
} from "dashboard-runtime/actions/udp";

import {
    makeDerivedClassInfo,
    PropertyType,
    registerClass
} from "project-editor/core/object";
import { specificGroup } from "project-editor/ui-components/PropertyGrid/groups";
import { IFlowContext } from "project-editor/flow/flow-interfaces";
import { Assets, DataBuffer } from "project-editor/build/assets";
import { registerSystemStructure } from "project-editor/features/variable/value-type";

////////////////////////////////////////////////////////////////////////////////

const componentHeaderColor = "#cca3ba";

////////////////////////////////////////////////////////////////////////////////

////////////////////////////////////////////////////////////////////////////////

const UDP_MESSAGE_STRUCT_NAME = "$UDPMessage";

registerSystemStructure({
    name: UDP_MESSAGE_STRUCT_NAME,
    fields: [
        {
            name: "payload",
            type: "blob"
        },
        {
            name: "address",
            type: "string"
        },
        {
            name: "port",
            type: "integer"
        }
    ]
});

////////////////////////////////////////////////////////////////////////////////

////////////////////////////////////////////////////////////////////////////////

export class UDPInActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        label: () => "UDP In",
        componentPaletteLabel: "UDP In",

        properties: [
            {
                name: "multicast",
                displayName: "Listen for",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "udp", label: "UDP messages" },
                    { id: "multicast", label: "Multicast messages" }
                ],
                enumDisallowUndefined: true,
                propertyGridGroup: specificGroup
            },
            makeExpressionProperty(
                {
                    name: "group",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    disabled: (object: UDPInActionComponent) =>
                        object.multicast !== "multicast"
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "iface",
                    displayName: "Local interface",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    isOptional: true,
                    disabled: (object: UDPInActionComponent) =>
                        object.multicast !== "multicast"
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "port",
                    displayName: "On port",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "integer"
            ),
            {
                name: "ipv",
                displayName: "Using",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "udp4", label: "IPv4" },
                    { id: "udp6", label: "IPv6" }
                ],
                enumDisallowUndefined: true,
                propertyGridGroup: specificGroup
            }
        ],
        icon: UDP_IN_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "Network",

        defaultValue: {
            multicast: "udp",
            group: "",
            iface: "",
            port: "",
            ipv: "udp4"
        },

        execute: getActionExecute("UDPInActionComponent")
    });

    multicast: string;
    group: string;
    iface: string;
    port: string;
    ipv: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            multicast: observable,
            group: observable,
            iface: observable,
            port: observable,
            ipv: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as const,
                isSequenceInput: true,
                isOptionalInput: true
            }
        ];
    }

    getOutputs() {
        return [
            {
                name: "@seqout",
                type: "null" as const,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            {
                name: "message",
                type: `struct:${UDP_MESSAGE_STRUCT_NAME}` as const,
                isSequenceOutput: false,
                isOptionalOutput: false
            }
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            <div className="body">
                <pre>
                    {`Listen for ${
                        this.multicast == "udp"
                            ? "UDP messages"
                            : `Multicast messages\nIn group: ${this.group}${
                                  this.iface
                                      ? `\nOn local interface: ${this.iface}`
                                      : ""
                              }`
                    }\nOn port: ${this.port}\nUsing: ${
                        this.ipv == "udp4" ? "IPv4" : "IPv6"
                    }`}
                </pre>
            </div>
        );
    }

    buildFlowComponentSpecific(assets: Assets, dataBuffer: DataBuffer) {
        dataBuffer.writeUint8(
            this.multicast == "multicast" ? MODE_MULTICAST : MODE_UDP
        );
        dataBuffer.writeUint8(this.ipv == "udp6" ? IPV6 : IPV4);
    }
}

registerClass("UDPInActionComponent", UDPInActionComponent);

////////////////////////////////////////////////////////////////////////////////

export class UDPOutActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        label: () => "UDP Out",
        componentPaletteLabel: "UDP Out",

        properties: [
            {
                name: "multicast",
                displayName: "Send a",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "udp", label: "UDP message" },
                    { id: "broadcast", label: "Broadcast message" },
                    { id: "multicast", label: "Multicast message" }
                ],
                enumDisallowUndefined: true,
                propertyGridGroup: specificGroup
            },
            makeExpressionProperty(
                {
                    name: "port",
                    displayName: "To port",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "integer"
            ),
            makeExpressionProperty(
                {
                    name: "address",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "group",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    disabled: (object: UDPOutActionComponent) =>
                        object.multicast !== "multicast"
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "iface",
                    displayName: "Local interface",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    isOptional: true,
                    disabled: (object: UDPOutActionComponent) =>
                        object.multicast !== "multicast"
                },
                "string"
            ),
            {
                name: "ipv",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "udp4", label: "IPv4" },
                    { id: "udp6", label: "IPv6" }
                ],
                enumDisallowUndefined: true,
                propertyGridGroup: specificGroup
            },
            {
                name: "outportType",
                displayName: "Bind to",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "random", label: "Random local port" },
                    { id: "fixed", label: "Fixed local port" }
                ],
                enumDisallowUndefined: true,
                propertyGridGroup: specificGroup
            },
            makeExpressionProperty(
                {
                    name: "outport",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    enumDisallowUndefined: true,
                    disabled: (object: UDPOutActionComponent) =>
                        object.outportType !== "fixed"
                },
                "integer"
            ),
            makeExpressionProperty(
                {
                    name: "payload",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "string"
            )
        ],
        icon: UDP_OUT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "Network",

        defaultValue: {
            multicast: "udp",
            address: "",
            group: "",
            iface: "",
            port: "",
            ipv: "udp4",
            outportType: "random",
            outport: ""
        },

        execute: getActionExecute("UDPOutActionComponent")
    });

    multicast: string;
    address: string;
    group: string;
    iface: string;
    port: string;
    ipv: string;
    outportType: string;
    outport: string;
    payload: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            multicast: observable,
            address: observable,
            group: observable,
            iface: observable,
            port: observable,
            ipv: observable,
            outportType: observable,
            outport: observable,
            payload: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as const,
                isSequenceInput: true,
                isOptionalInput: true
            },
            ...super.getInputs()
        ];
    }

    getOutputs() {
        return [
            {
                name: "@seqout",
                type: "null" as const,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            <div className="body">
                <pre>
                    {`Send a ${
                        this.multicast == "udp"
                            ? `UDP message: ${this.payload}\nTo address: ${this.address}`
                            : this.multicast == `broadcast`
                            ? `Broadcast message: ${this.payload}\nTo address: ${this.address}`
                            : `Multicast message: ${this.payload}\nTo group: ${
                                  this.group
                              }${
                                  this.iface
                                      ? `\nOn local interface: ${this.iface}`
                                      : ""
                              }`
                    }\nOn port: ${this.port}\nUsing: ${
                        this.ipv == "udp4" ? "IPv4" : "IPv6"
                    }\nBind to ${
                        this.outportType == "random"
                            ? "random local port"
                            : `fixed local port: ${this.outport}`
                    }`}
                </pre>
            </div>
        );
    }

    buildFlowComponentSpecific(assets: Assets, dataBuffer: DataBuffer) {
        dataBuffer.writeUint8(
            this.multicast == "broadcast"
                ? MODE_BROADCAST
                : this.multicast == "multicast"
                ? MODE_MULTICAST
                : MODE_UDP
        );
        dataBuffer.writeUint8(this.ipv == "udp6" ? IPV6 : IPV4);
        dataBuffer.writeUint8(
            this.outportType == "random"
                ? OUTPORT_TYPE_RANDOM
                : OUTPORT_TYPE_FIXED
        );
    }
}

registerClass("UDPOutActionComponent", UDPOutActionComponent);
