// The condition of a history rule of a module, as BB3+ has it (Condition in
// bb3/history/rule.cpp): terms joined by AND or by OR (not both), a term is
// <field>[#<bit 1 - 8>] <operator> <number> [OFF <number>].

export interface BB3HistoryConditionTerm {
    field: string;
    bit: number | undefined;
}

const NUMBER = "([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?)";
const TERM = new RegExp(
    `^([^\\s#<>=!]+)(?:#([1-8]))?\\s*(!=|<|>|=)\\s*${NUMBER}(?:\\s+OFF\\s+${NUMBER})?$`,
    "i"
);

// the terms, undefined if the condition is not valid; no terms: always true
export function parseBB3HistoryCondition(
    condition: string
): BB3HistoryConditionTerm[] | undefined {
    if (!condition.trim()) {
        return [];
    }
    const parts = condition.trim().split(/\s+(AND|OR)\s+/i);
    const joins = parts.filter((_, i) => i % 2 == 1).map(join => join.toUpperCase());
    if (joins.some(join => join != joins[0])) {
        return undefined;
    }

    const terms: BB3HistoryConditionTerm[] = [];
    for (let i = 0; i < parts.length; i += 2) {
        const match = parts[i].trim().match(TERM);
        if (!match) {
            return undefined;
        }
        const [, field, bit, operator, value, offValue] = match;
        if (offValue != undefined) {
            // the other number is on the side where the term is false
            const difference = parseFloat(value) - parseFloat(offValue);
            if (
                !(operator == ">" && difference >= 0) &&
                !(operator == "<" && difference <= 0)
            ) {
                return undefined;
            }
        }
        terms.push({ field, bit: bit ? parseInt(bit) : undefined });
    }
    return terms;
}
