import { createHash } from "crypto";

import { setClassName } from "./dashboard-css";

// The CSS of the dashboard styles shown in Studio. The class name is made from
// the rules, so the styles with the same look have the same class, in all the
// opened projects.

const classNames = new Set<string>();

let sheet: CSSStyleSheet | undefined;

// The rules are added to the document when they are used for the first time.
export function getClassNameForRules(rules: string[]) {
    if (rules.length == 0) {
        return "";
    }

    const className = `eez-style-${createHash("md5")
        .update(rules.join("\n"))
        .digest("hex")
        .substring(0, 16)}`;

    if (!classNames.has(className)) {
        classNames.add(className);
        for (const rule of setClassName(rules, className)) {
            insertRule(rule);
        }
    }

    return className;
}

function insertRule(rule: string) {
    if (!sheet) {
        const element = document.createElement("style");
        element.id = "eez-dashboard-styles";
        document.head.appendChild(element);
        sheet = element.sheet!;
    }
    try {
        sheet.insertRule(rule, sheet.cssRules.length);
    } catch (err) {
        console.warn("Invalid CSS rule", rule);
    }
}
