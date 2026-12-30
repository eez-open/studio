import React from "react";
import { observable, makeObservable } from "mobx";

import { showGenericDialog } from "eez-studio-ui/generic-dialog";
import * as notification from "eez-studio-ui/notification";

import {
    ValueType,
    registerSystemStructure
} from "project-editor/features/variable/value-type";
import { registerRuntimeObjectType } from "project-editor/features/variable/runtime-object-types";
import type { IFlowContext } from "project-editor/flow/flow-interfaces";
import {
    registerClass,
    makeDerivedClassInfo,
    PropertyType,
    EezObject,
    ClassInfo,
    IMessage,
    IEezObject,
    ProjectType
} from "project-editor/core/object";
import {
    ActionComponent,
    makeAssignableExpressionProperty,
    makeExpressionProperty
} from "project-editor/flow/component";
import {
    COMPONENT_TYPE_MQTT_CONNECT,
    COMPONENT_TYPE_MQTT_DISCONNECT,
    COMPONENT_TYPE_MQTT_EVENT,
    COMPONENT_TYPE_MQTT_INIT,
    COMPONENT_TYPE_MQTT_PUBLISH,
    COMPONENT_TYPE_MQTT_SUBSCRIBE,
    COMPONENT_TYPE_MQTT_UNSUBSCRIBE
} from "project-editor/flow/components/component-types";
import { specificGroup } from "project-editor/ui-components/PropertyGrid/groups";
import { isDashboardProject } from "project-editor/project/project-type-traits";
import {
    createObject,
    getAncestorOfType,
    ProjectStore,
    propertyNotSetMessage
} from "project-editor/store";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { evalConstantExpression } from "project-editor/flow/expression";
import { Assets, DataBuffer } from "project-editor/build/assets";

////////////////////////////////////////////////////////////////////////////////

const componentHeaderColor = "#B1A6CE";

const MQTT_ICON = (
    <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="-3 -3 30 30"
        fill="currentColor"
    >
        <path d="M10.657 23.994h-9.45A1.212 1.212 0 0 1 0 22.788v-9.18h.071c5.784 0 10.504 4.65 10.586 10.386Zm7.606 0h-4.045C14.135 16.246 7.795 9.977 0 9.942V6.038h.071c9.983 0 18.121 8.044 18.192 17.956Zm4.53 0h-.97C21.754 12.071 11.995 2.407 0 2.372v-1.16C0 .55.544.006 1.207.006h7.64C15.733 2.49 21.257 7.789 24 14.508v8.291c0 .663-.544 1.195-1.207 1.195ZM16.713.006h6.092A1.19 1.19 0 0 1 24 1.2v5.914c-.91-1.242-2.046-2.65-3.158-3.762C19.588 2.11 18.122.987 16.714.005Z" />
    </svg>
);

const MQTT_MESSAGE_STRUCT_NAME = "$MQTTMessage";

registerSystemStructure({
    name: MQTT_MESSAGE_STRUCT_NAME,
    fields: [
        {
            name: "topic",
            type: "string"
        },
        {
            name: "payload",
            type: "string"
        }
    ]
});

////////////////////////////////////////////////////////////////////////////////

export class MQTTInitActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_INIT,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeAssignableExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
            ),
            makeExpressionProperty(
                {
                    name: "protocol",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    formText: (object: IEezObject) => `"mqtt" or "mqtts"`
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "host",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "port",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "integer"
            ),
            makeExpressionProperty(
                {
                    name: "userName",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    isOptional: true
                },
                "string"
            ),
            makeExpressionProperty(
                {
                    name: "password",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup,
                    isOptional: true
                },
                "string"
            )
        ],
        defaultValue: {
            protocol: `"mqtt"`,
            port: 1883,
            userName: `""`,
            password: `""`
        },
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;
    protocol: string;
    host: string;
    port: string;
    userName: string;
    password: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable,
            protocol: observable,
            host: observable,
            port: observable,
            userName: observable,
            password: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    get url() {
        let protocol;

        if (isDashboardProject(this)) {
            try {
                protocol = evalConstantExpression(
                    ProjectEditor.getProject(this),
                    this.protocol
                ).value;
            } catch (err) {
                protocol = undefined;
            }
        } else {
            protocol = "mqtt";
        }

        if (!protocol) {
            return undefined;
        }

        let host;
        try {
            host = evalConstantExpression(
                ProjectEditor.getProject(this),
                this.host
            ).value;
        } catch (err) {
            host = undefined;
        }

        if (!this.host) {
            return undefined;
        }

        let port;
        try {
            port = evalConstantExpression(
                ProjectEditor.getProject(this),
                this.port
            ).value;
        } catch (err) {
            port = undefined;
        }

        if (!this.port) {
            return undefined;
        }

        return `${protocol}://${host}:${port}`;
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection &&
            this.url && (
                <div className="body">
                    <pre>
                        {this.connection}: {this.url}
                    </pre>
                </div>
            )
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

export class MQTTConnectActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_CONNECT,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
            )
        ],
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection && (
                <div className="body">
                    <pre>{this.connection}</pre>
                </div>
            )
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

export class MQTTDisconnectActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_DISCONNECT,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
            )
        ],
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection && (
                <div className="body">
                    <pre>{this.connection}</pre>
                </div>
            )
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

const MQTT_EVENTS = [
    { id: "connect", label: "Connect", paramExpressionType: "null" },
    { id: "reconnect", label: "Reconnect", paramExpressionType: "null" },
    { id: "close", label: "Close", paramExpressionType: "null" },
    { id: "disconnect", label: "Disconnect", paramExpressionType: "null" },
    { id: "offline", label: "Offline", paramExpressionType: "null" },
    { id: "end", label: "End", paramExpressionType: "null" },
    { id: "error", label: "Error", paramExpressionType: "string" },
    {
        id: "message",
        label: "Message",
        paramExpressionType: "struct:$MQTTMessage"
    }
];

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
                        getAncestorOfType<MQTTEventActionComponent>(
                            eventHandler,
                            MQTTEventActionComponent.classInfo
                        )!;

                    const eventEnumItems = MQTT_EVENTS.filter(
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
                const component = getAncestorOfType<MQTTEventActionComponent>(
                    eventHandler,
                    MQTTEventActionComponent.classInfo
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
                const component = getAncestorOfType<MQTTEventActionComponent>(
                    eventHandler,
                    MQTTEventActionComponent.classInfo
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
            const component = getAncestorOfType<MQTTEventActionComponent>(
                eventHandler,
                MQTTEventActionComponent.classInfo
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

            const eventEnumItems = MQTT_EVENTS.filter(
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

export class MQTTEventActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_EVENT,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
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
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;
    eventHandlers: EventHandler[];

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable,
            eventHandlers: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...this.eventHandlers
                .filter(eventHandler => eventHandler.handlerType == "flow")
                .map(eventHandler => ({
                    name: eventHandler.eventName,
                    type: MQTT_EVENTS.find(
                        event => event.id == eventHandler.eventName
                    )!.paramExpressionType as ValueType,
                    isOptionalOutput: false,
                    isSequenceOutput: false
                })),
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection && (
                <div className="body">
                    <pre>{this.connection}</pre>
                </div>
            )
        );
    }

    buildFlowComponentSpecific(assets: Assets, dataBuffer: DataBuffer) {
        for (const eventHandler of MQTT_EVENTS) {
            dataBuffer.writeInt16(
                assets.getComponentOutputIndex(this, eventHandler.id)
            );
        }
    }
}

////////////////////////////////////////////////////////////////////////////////

export class MQTTSubscribeActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_SUBSCRIBE,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
            ),
            makeExpressionProperty(
                {
                    name: "topic",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "string"
            )
        ],
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;
    topic: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable,
            topic: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection &&
            this.topic && (
                <div className="body">
                    <pre>
                        {this.connection}: {this.topic}
                    </pre>
                </div>
            )
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

export class MQTTUnsubscribeActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_UNSUBSCRIBE,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
            ),
            makeExpressionProperty(
                {
                    name: "topic",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "string"
            )
        ],
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;
    topic: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable,
            topic: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection &&
            this.topic && (
                <div className="body">
                    <pre>
                        {this.connection}: {this.topic}
                    </pre>
                </div>
            )
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

export class MQTTPublishActionComponent extends ActionComponent {
    static classInfo = makeDerivedClassInfo(ActionComponent.classInfo, {
        flowComponentId: COMPONENT_TYPE_MQTT_PUBLISH,
        enabledInComponentPalette: (projectType: ProjectType, projectStore?: ProjectStore) =>
            projectType !== ProjectType.EEZ_GUI_LITE && (!projectStore || !projectStore.projectTypeTraits.isEezFlowLite),
        properties: [
            makeExpressionProperty(
                {
                    name: "connection",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "object:MQTTConnection"
            ),
            makeExpressionProperty(
                {
                    name: "topic",
                    type: PropertyType.MultilineText,
                    propertyGridGroup: specificGroup
                },
                "string"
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
        icon: MQTT_ICON,
        componentHeaderColor,
        componentPaletteGroupName: "MQTT"
    });

    connection: string;
    topic: string;
    payload: string;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            connection: observable,
            topic: observable,
            payload: observable
        });
    }

    getInputs() {
        return [
            {
                name: "@seqin",
                type: "any" as ValueType,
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
                type: "null" as ValueType,
                isSequenceOutput: true,
                isOptionalOutput: true
            },
            ...super.getOutputs()
        ];
    }

    getBody(flowContext: IFlowContext): React.ReactNode {
        return (
            this.connection &&
            this.topic &&
            this.payload && (
                <div className="body">
                    <pre>
                        {this.connection}: {this.topic}, {this.payload}
                    </pre>
                </div>
            )
        );
    }
}

////////////////////////////////////////////////////////////////////////////////

registerRuntimeObjectType("MQTTConnection");

////////////////////////////////////////////////////////////////////////////////

registerClass("MQTTInitActionComponent", MQTTInitActionComponent);
registerClass("MQTTEventActionComponent", MQTTEventActionComponent);
registerClass("MQTTConnectActionComponent", MQTTConnectActionComponent);
registerClass("MQTTDisconnectActionComponent", MQTTDisconnectActionComponent);
registerClass("MQTTSubscribeActionComponent", MQTTSubscribeActionComponent);
registerClass("MQTTUnsubscribeActionComponent", MQTTUnsubscribeActionComponent);
registerClass("MQTTPublishActionComponent", MQTTPublishActionComponent);
