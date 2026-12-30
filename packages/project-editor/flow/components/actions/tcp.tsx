import React from "react";
import { makeObservable, observable } from "mobx";

import * as notification from "eez-studio-ui/notification";

import { getActionExecute } from "dashboard-runtime/actions";
import { TCP_SOCKET_EVENTS } from "dashboard-runtime/actions/tcp";

import {
    ActionComponent,
    makeExpressionProperty,
    registerActionComponents
} from "project-editor/flow/component";
import {
    TCP_CONNECT_ICON,
    TCP_LISTEN_ICON,
    TCP_EVENT_ICON,
    TCP_WRITE_ICON,
    TCP_DISCONNECT_ICON,
    LeftArrow
} from "project-editor/ui-components/icons";

import type { IActionComponent } from "eez-studio-types";
import { registerRuntimeObjectType } from "project-editor/features/variable/runtime-object-types";
import { showGenericDialog } from "eez-studio-ui/generic-dialog";
import {
    ClassInfo,
    EezObject,
    IEezObject,
    IMessage,
    makeDerivedClassInfo,
    PropertyType,
    registerClass
} from "project-editor/core/object";
import {
    createObject,
    getAncestorOfType,
    propertyNotSetMessage
} from "project-editor/store";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { specificGroup } from "project-editor/ui-components/PropertyGrid/groups";
import { IFlowContext } from "project-editor/flow/flow-interfaces";
import { Assets, DataBuffer } from "project-editor/build/assets";

const componentHeaderColor = "#cca3ba";

registerActionComponents("Network", [
    {
        name: "TCPConnect",
        icon: TCP_CONNECT_ICON as any,
        componentHeaderColor,
        bodyPropertyName: "socket",
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "socket",
                type: "assignable-expression",
                valueType: "object:TCPSocket"
            },

            {
                name: "ipAddress",
                displayName: "IP Address",
                type: "expression",
                valueType: "object:string"
            },

            {
                name: "port",
                type: "expression",
                valueType: "object:number"
            }
        ],
        defaults: {},
        migrateProperties: (component: IActionComponent) => {
            if (component.connection) {
                component.socket = component.connection;
                delete component.connection;
            }
        },
        execute: getActionExecute("TCPConnect")
    },
    {
        name: "TCPListen",
        icon: TCP_LISTEN_ICON as any,
        componentHeaderColor,
        bodyPropertyCallback: (port, ipAddress) =>
            ipAddress ? `${ipAddress}:${port}` : `${port}`,
        inputs: [
            {
                name: "end",
                type: "any",
                isSequenceInput: true,
                isOptionalInput: true
            }
        ],
        outputs: [
            {
                name: "connection",
                type: "object:TCPSocket",
                isSequenceOutput: false,
                isOptionalOutput: false
            },
            {
                name: "close",
                type: "string",
                isSequenceOutput: false,
                isOptionalOutput: true
            }
        ],
        properties: [
            {
                name: "port",
                type: "expression",
                valueType: "object:number"
            },
            {
                name: "ipAddress",
                displayName: "IP Address",
                type: "expression",
                valueType: "object:string",
                formText: "This property is optional",
                optional: () => true
            },
            {
                name: "maxConnections",
                displayName: "Max. Connections",
                type: "expression",
                valueType: "object:number"
            }
        ],
        defaults: {},
        execute: getActionExecute("TCPListen")
    }
]);

////////////////////////////////////////////////////////////////////////////////

class EventHandler extends EezObject {
    eventName: string;
    handlerType: "flow" | "action";
    action: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            eventName: observable,
            handlerType: observable,
            action: observable
        });
    }

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "eventName",
                displayName: "Event",
                type: PropertyType.Enum,
                enumItems: (eventHandler: EventHandler) => {
                    const component =
                        getAncestorOfType<TCPEventActionComponent>(
                            eventHandler,
                            TCPEventActionComponent.classInfo
                        )!;

                    const eventEnumItems = TCP_SOCKET_EVENTS.filter(
                        event =>
                            event.id == eventHandler.eventName ||
                            !component.eventHandlers.find(
                                eventHandler =>
                                    eventHandler.eventName == event.id
                            )
                    );

                    return eventEnumItems;
                },
                enumDisallowUndefined: true
            },
            {
                name: "handlerType",
                type: PropertyType.Enum,
                enumItems: [
                    { id: "flow", label: "Flow" },
                    { id: "action", label: "Action" }
                ],
                enumDisallowUndefined: true,
                disabled: eventHandler =>
                    !ProjectEditor.getProject(eventHandler).projectTypeTraits
                        .hasFlowSupport
            },
            {
                name: "action",
                type: PropertyType.ObjectReference,
                referencedObjectCollectionPath: "actions",
                disabled: (eventHandler: EventHandler) => {
                    return eventHandler.handlerType != "action";
                }
            }
        ],

        listLabel: (eventHandler: EventHandler, collapsed) =>
            !collapsed
                ? ""
                : `${eventHandler.eventName} ${eventHandler.handlerType}${
                      eventHandler.handlerType == "action"
                          ? `: ${eventHandler.action}`
                          : ""
                  }`,

        updateObjectValueHook: (
            eventHandler: EventHandler,
            values: Partial<EventHandler>
        ) => {
            if (
                values.handlerType == "action" &&
                eventHandler.handlerType == "flow"
            ) {
                const component = getAncestorOfType<TCPEventActionComponent>(
                    eventHandler,
                    TCPEventActionComponent.classInfo
                )!;

                ProjectEditor.getFlow(
                    component
                ).deleteConnectionLinesFromOutput(
                    component,
                    eventHandler.eventName
                );
            } else if (
                values.eventName != undefined &&
                eventHandler.eventName != values.eventName
            ) {
                const component = getAncestorOfType<TCPEventActionComponent>(
                    eventHandler,
                    TCPEventActionComponent.classInfo
                );
                if (component) {
                    ProjectEditor.getFlow(
                        component
                    ).rerouteConnectionLinesOutput(
                        component,
                        eventHandler.eventName,
                        values.eventName
                    );
                }
            }
        },

        deleteObjectRefHook: (eventHandler: EventHandler) => {
            const component = getAncestorOfType<TCPEventActionComponent>(
                eventHandler,
                TCPEventActionComponent.classInfo
            )!;

            ProjectEditor.getFlow(component).deleteConnectionLinesFromOutput(
                component,
                eventHandler.eventName
            );
        },

        defaultValue: {
            handlerType: "flow"
        },

        newItem: async (eventHandlers: EventHandler[]) => {
            const project = ProjectEditor.getProject(eventHandlers);

            const eventEnumItems = TCP_SOCKET_EVENTS.filter(
                event =>
                    !eventHandlers.find(
                        eventHandler => eventHandler.eventName == event.id
                    )
            );

            if (eventEnumItems.length == 0) {
                notification.info("All event handlers are already defined");
                return;
            }

            const result = await showGenericDialog({
                dialogDefinition: {
                    title: "New Event Handler",
                    fields: [
                        {
                            name: "eventName",
                            displayName: "Event",
                            type: "enum",
                            enumItems: eventEnumItems
                        },
                        {
                            name: "handlerType",
                            type: "enum",
                            enumItems: [
                                { id: "flow", label: "Flow" },
                                { id: "action", label: "Action" }
                            ],
                            visible: () =>
                                project.projectTypeTraits.hasFlowSupport
                        },
                        {
                            name: "action",
                            type: "enum",
                            enumItems: project.actions.map(action => ({
                                id: action.name,
                                label: action.name
                            })),
                            visible: (values: any) => {
                                return values.handlerType == "action";
                            }
                        }
                    ]
                },
                values: {
                    handlerType: project.projectTypeTraits.hasFlowSupport
                        ? "flow"
                        : "action"
                },
                dialogContext: project,
                modal: true,
                backdrop: "static"
            });

            const properties: Partial<EventHandler> = {
                eventName: result.values.eventName,
                handlerType: result.values.handlerType,
                action: result.values.action
            };

            const eventHandler = createObject<EventHandler>(
                project._store,
                properties,
                EventHandler
            );

            return eventHandler;
        },

        check: (eventHandler: EventHandler, messages: IMessage[]) => {
            if (eventHandler.handlerType == "action") {
                if (!eventHandler.action) {
                    messages.push(
                        propertyNotSetMessage(eventHandler, "action")
                    );
                }
                ProjectEditor.documentSearch.checkObjectReference(
                    eventHandler,
                    "action",
                    messages
                );
            }
        }
    };
}

export class TCPEventActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        properties: [
            makeExpressionProperty(
                {
                    name: "socket",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:TCPSocket"
            ),
            {
                name: "eventHandlers",
                type: PropertyType.Array,
                typeClass: EventHandler,
                propertyGridGroup: specificGroup,
                partOfNavigation: false,
                enumerable: false,
                defaultValue: []
            }
        ],
        icon: TCP_EVENT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "Network",

        beforeLoadHook: (object: IEezObject, jsObject: any) => {
            if (jsObject.connection) {
                jsObject.socket = jsObject.connection;
                delete jsObject.connection;
            }
        },

        execute: getActionExecute("TCPEventActionComponent")
    });

    scoket: string;
    eventHandlers: EventHandler[];

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            scoket: observable,
            eventHandlers: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as any,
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
                type: "null",
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...this.eventHandlers
                .filter(eventHandler => eventHandler.handlerType == "flow")
                .map(eventHandler => ({
                    name: eventHandler.eventName,
                    type: TCP_SOCKET_EVENTS.find(
                        event => event.id == eventHandler.eventName
                    )!.paramExpressionType as any,
                    isOptionalOutput: false,
                    isSequenceOutput: false
                })),
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.scoket && (
                <div className="body">
                    <pre>{this.scoket}</pre>
                </div>
            )
        );
    }

    buildFlowComponentSpecific(assets: Assets, dataBuffer: DataBuffer) {
        for (const eventHandler of TCP_SOCKET_EVENTS) {
            dataBuffer.writeInt32(
                assets.getComponentOutputIndex(this, eventHandler.id)
            );
        }
    }
}

registerClass("TCPEventActionComponent", TCPEventActionComponent);

////////////////////////////////////////////////////////////////////////////////

registerActionComponents("Network", [
    {
        name: "TCPWrite",
        icon: TCP_WRITE_ICON as any,
        componentHeaderColor,
        bodyPropertyCallback: (socket, data) => (
            <pre>
                {socket} <LeftArrow /> {data}
            </pre>
        ),
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "socket",
                type: "expression",
                valueType: "object:TCPSocket"
            },
            {
                name: "data",
                type: "expression",
                valueType: "object:string"
            }
        ],
        defaults: {},
        migrateProperties: (component: IActionComponent) => {
            if (component.connection) {
                component.socket = component.connection;
                delete component.connection;
            }
        },
        execute: getActionExecute("TCPWrite")
    },
    {
        name: "TCPDisconnect",
        icon: TCP_DISCONNECT_ICON as any,
        componentHeaderColor,
        bodyPropertyName: "socket",
        inputs: [],
        outputs: [],
        properties: [
            {
                name: "socket",
                type: "expression",
                valueType: "object:TCPSocket"
            }
        ],
        defaults: {},
        migrateProperties: (component: IActionComponent) => {
            if (component.connection) {
                component.socket = component.connection;
                delete component.connection;
            }
        },
        execute: getActionExecute("TCPDisconnect")
    }
]);

////////////////////////////////////////////////////////////////////////////////

registerRuntimeObjectType("TCPSocket");
