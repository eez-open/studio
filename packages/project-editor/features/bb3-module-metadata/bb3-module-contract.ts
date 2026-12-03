// What BB3+ takes for granted in every module and does not report when it is
// missing: the names of the members of the enums it reads itself (a name it
// doesn't know is read as the first member) and the names of the module
// pages. The project check reports them, and a module that breaks one is not
// built.

import { type IEezObject, MessageType } from "project-editor/core/object";
import { Message } from "project-editor/store";
import type { Project } from "project-editor/project/project";
import type { ScpiCommand } from "project-editor/features/scpi/scpi";
import {
    findBB3StandardEnum,
    findBB3StandardEnumMember,
    getBB3ModuleScpiCommands,
    getBB3ModuleScpiEnumMemberValue,
    getBB3ModuleScpiEnums,
    getEnumeration,
    getScpiAddressing,
    getScpiResponseItems
} from "project-editor/features/scpi/scpi-wire";

// The pages BB3+ finds by name (Module::getSlotView and
// Module::getSlotSettingsPageId in bb3/module/module.cpp of BB3+): a module
// without one of them doesn't start.
export const BB3_MODULE_REQUIRED_PAGES = [
    "slot_view_vert",
    "slot_view_horz",
    "slot_settings"
];

// A command BB3+ itself sends (BB3_STANDARD_ENUMS): its enum has only members
// BB3+ knows, with the values of bb3-protocol.h if the enum has them there.
export function getBB3ModuleScpiCommandContractMessages(
    project: Project,
    command: ScpiCommand,
    object: IEezObject = command
) {
    const messages: Message[] = [];

    const standardEnum = findBB3StandardEnum(command.name);
    if (!standardEnum || getScpiAddressing(command).kind == "bb3") {
        return messages;
    }

    let enumNames: string[];
    if (command.isQuery) {
        const items = getScpiResponseItems(command);
        const enumName =
            items.length > 0 ? getEnumeration(items[0].types) : undefined;
        enumNames = enumName ? [enumName] : [];
        if (enumNames.length == 0) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    `BB3+ reads the response of '${command.name}' as the name of an enum member: the response type must be discrete`,
                    object
                )
            );
        }
    } else {
        enumNames = (command.parameters || [])
            .map(parameter => getEnumeration(parameter.type))
            .filter((enumName): enumName is string => !!enumName);
        if (enumNames.length == 0) {
            messages.push(
                new Message(
                    MessageType.ERROR,
                    `BB3+ sends '${command.name}' with the name of an enum member: a parameter must be discrete`,
                    object
                )
            );
        }
    }

    const names = standardEnum.members.map(member => member.name).join(", ");

    for (const enumName of enumNames) {
        const scpiEnum = getBB3ModuleScpiEnums(project).find(
            scpiEnum => scpiEnum.name == enumName
        );
        if (!scpiEnum) {
            continue;
        }

        for (const member of scpiEnum.members) {
            const standardMember = findBB3StandardEnumMember(
                standardEnum,
                member.name || ""
            );
            if (!standardMember) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Enum '${enumName}' member '${member.name}': for '${command.name}' BB3+ knows only the short names ${names}`,
                        object
                    )
                );
            } else if (
                standardMember.value != undefined &&
                getBB3ModuleScpiEnumMemberValue(member) != standardMember.value
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Enum '${enumName}' member '${member.name}' must have the value ${standardMember.value} (${standardEnum.cType} in bb3-protocol.h)`,
                        object
                    )
                );
            }
        }
    }

    return messages;
}

export function getBB3ModulePageContractMessages(
    project: Project,
    object: IEezObject = project.bb3ModuleMetadata
) {
    const pageNames = new Set(project.pages.map(page => page.name));
    return BB3_MODULE_REQUIRED_PAGES.filter(
        pageName => !pageNames.has(pageName)
    ).map(
        pageName =>
            new Message(
                MessageType.ERROR,
                `The module has no page '${pageName}': BB3+ finds the slot views and the slot settings by the page name`,
                object
            )
    );
}

// all of them, each text once (commands share their enums)
export function getBB3ModuleContractMessages(project: Project) {
    const messages = [
        ...getBB3ModulePageContractMessages(project),
        ...getBB3ModuleScpiCommands(project).flatMap(command =>
            getBB3ModuleScpiCommandContractMessages(project, command)
        )
    ];

    const texts = new Set<string>();
    return messages.filter(message => {
        if (texts.has(message.text)) {
            return false;
        }
        texts.add(message.text);
        return true;
    });
}
