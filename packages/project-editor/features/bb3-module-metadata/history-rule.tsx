import { makeObservable, observable } from "mobx";

import {
    ClassInfo,
    EezObject,
    IMessage,
    MessageType,
    PropertyType,
    getParent,
    registerClass
} from "project-editor/core/object";
import {
    Message,
    getChildOfObject,
    propertyNotSetMessage
} from "project-editor/store";
import { ProjectEditor } from "project-editor/project-editor-interface";
import {
    isBB3ModuleFieldProduct,
    isBB3ModuleFieldSampled
} from "project-editor/features/variable/bb3-module-field-unit";
import { parseBB3HistoryCondition } from "project-editor/features/bb3-module-metadata/history-condition";

// the limits of BB3+ (bb3/history/rule.h), seconds
const MAX_PERIOD = 1;
const MAX_BEFORE = 60;
const MAX_AFTER = 3600;

// the names of the fields of a rule ("u.mon, i.mon")
export function getBB3ModuleHistoryRuleFields(fields: string | undefined) {
    return (fields ?? "")
        .split(",")
        .map(name => name.trim())
        .filter(name => name);
}

// A rule of the detail of the history (SENSe:HISTory:RULE of BB3+): the samples
// of the fields are recorded while the condition is true.
export class BB3ModuleHistoryRule extends EezObject {
    name: string;
    fields: string;
    condition: string;
    // seconds
    period: number;
    before: number;
    after: number;
    keep: number;

    static classInfo: ClassInfo = {
        properties: [
            {
                name: "name",
                type: PropertyType.String
            },
            {
                name: "fields",
                displayName: "Sampled or product fields (separated by commas)",
                type: PropertyType.String
            },
            {
                name: "condition",
                displayName: "Condition (empty: always)",
                type: PropertyType.String,
                isOptional: true
            },
            {
                name: "period",
                displayName: `Period (0 - ${MAX_PERIOD} s, 0: every reading)`,
                type: PropertyType.Number
            },
            {
                name: "before",
                displayName: `Time before (0 - ${MAX_BEFORE} s)`,
                type: PropertyType.Number
            },
            {
                name: "after",
                displayName: `Time after (0 - ${MAX_AFTER} s)`,
                type: PropertyType.Number
            },
            {
                name: "keep",
                displayName: "Keep for (s, 0: no limit)",
                type: PropertyType.Number
            }
        ],
        defaultValue: {
            name: "rule",
            fields: "",
            condition: "",
            period: 0.01,
            before: 0,
            after: 0,
            keep: 0
        },
        listLabel: (rule: BB3ModuleHistoryRule) =>
            `${rule.name}: ${rule.fields}`,
        check: (rule: BB3ModuleHistoryRule, messages: IMessage[]) => {
            const error = (text: string, propertyName: string) =>
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        text,
                        getChildOfObject(rule, propertyName)
                    )
                );

            if (!/^[A-Za-z0-9_-]{1,32}$/.test(rule.name ?? "")) {
                error(
                    `The name must have 1 - 32 letters, digits, "-" and "_"`,
                    "name"
                );
            }
            const rules = getParent(rule) as any as BB3ModuleHistoryRule[];
            if (rules.some(other => other != rule && other.name == rule.name)) {
                error(`Another rule has the name "${rule.name}"`, "name");
            }

            const fields =
                ProjectEditor.getProject(rule).bb3ModuleMetadata
                    ?.bb3ModuleFields ?? [];
            const names = getBB3ModuleHistoryRuleFields(rule.fields);
            if (names.length == 0) {
                messages.push(propertyNotSetMessage(rule, "fields"));
            }
            for (const name of names) {
                const field = fields.find(field => field.name == name);
                if (
                    !field ||
                    !(
                        isBB3ModuleFieldSampled(field) ||
                        isBB3ModuleFieldProduct(field)
                    )
                ) {
                    error(`"${name}" is not a sampled or product field`, "fields");
                }
            }

            const terms = parseBB3HistoryCondition(rule.condition ?? "");
            if (!terms) {
                error("The condition is not valid", "condition");
            }
            for (const term of terms ?? []) {
                if (!fields.some(field => field.name == term.field)) {
                    error(`No module field "${term.field}"`, "condition");
                }
            }

            for (const [propertyName, max] of [
                ["period", MAX_PERIOD],
                ["before", MAX_BEFORE],
                ["after", MAX_AFTER],
                ["keep", Infinity]
            ] as [string, number][]) {
                const value = (rule as any)[propertyName];
                if (value != undefined && !(value >= 0 && value <= max)) {
                    error(
                        max == Infinity
                            ? "Must be 0 or more"
                            : `Must be from 0 to ${max}`,
                        propertyName
                    );
                }
            }
        }
    };

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            name: observable,
            fields: observable,
            condition: observable,
            period: observable,
            before: observable,
            after: observable,
            keep: observable
        });
    }
}

registerClass("BB3ModuleHistoryRule", BB3ModuleHistoryRule);
