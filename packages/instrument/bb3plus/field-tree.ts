// The module fields as a tree of their names. A field of a field group has
// a path as its name ("i.funcgen.frequency", "ain[1].value"): each part of
// the path but the last is a group ("i", "i.funcgen"; "ain", "ain[1]"), the
// fields of a group are consecutive (Studio numbers the fields of a group
// one after the other).

export interface FieldTreeGroup {
    // the group as a path: "i.funcgen", "ain[1]"
    path: string;
    // the last part of the path: "funcgen", "[1]"
    label: string;
    depth: number;
    parent: FieldTreeGroup | undefined;
}

export type FieldTreeRow<T> =
    | { kind: "group"; group: FieldTreeGroup }
    | {
          kind: "field";
          field: T;
          // the last part of the name: "frequency", "value", "[0]"
          label: string;
          depth: number;
          parent: FieldTreeGroup | undefined;
      };

// "ain[1].value" -> ["ain", "[1]", "value"]
export function getFieldPathParts(name: string) {
    const parts: string[] = [];
    for (const part of name.split(".")) {
        const matches = part.match(/[^[\]]+|\[[^\]]*\]/g);
        if (matches) {
            parts.push(...matches);
        } else {
            parts.push(part);
        }
    }
    return parts;
}

// ["ain", "[1]"] -> "ain[1]"
export function joinFieldPathParts(parts: string[]) {
    let path = "";
    for (const part of parts) {
        path += path && !part.startsWith("[") ? "." + part : part;
    }
    return path;
}

// The rows in the order of the fields, a group row before the first field
// of the group
export function buildFieldTree<T>(
    fields: T[],
    getName: (field: T) => string
): FieldTreeRow<T>[] {
    const rows: FieldTreeRow<T>[] = [];
    let groups: FieldTreeGroup[] = [];
    for (const field of fields) {
        const parts = getFieldPathParts(getName(field));
        const groupParts = parts.slice(0, -1);

        // the groups of the field before it that this field is in too
        let common = 0;
        while (
            common < groups.length &&
            common < groupParts.length &&
            groups[common].label == groupParts[common]
        ) {
            common++;
        }
        groups = groups.slice(0, common);

        for (let depth = common; depth < groupParts.length; depth++) {
            const group: FieldTreeGroup = {
                path: joinFieldPathParts(groupParts.slice(0, depth + 1)),
                label: groupParts[depth],
                depth,
                parent: groups[depth - 1]
            };
            groups.push(group);
            rows.push({ kind: "group", group });
        }

        rows.push({
            kind: "field",
            field,
            label: parts[parts.length - 1],
            depth: groupParts.length,
            parent: groups[groupParts.length - 1]
        });
    }
    return rows;
}
