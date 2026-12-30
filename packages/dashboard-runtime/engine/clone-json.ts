// Copy of a value from the flow. It can have functions (the options of the npm
// libraries), so structuredClone can't be used.
export function cloneJSON(value: any): any {
    if (Array.isArray(value)) {
        return value.map(cloneJSON);
    }
    if (ArrayBuffer.isView(value) || value instanceof Date) {
        return structuredClone(value);
    }
    if (value && Object.getPrototypeOf(value) == Object.prototype) {
        return Object.fromEntries(
            Object.entries(value).map(([key, value]) => [key, cloneJSON(value)])
        );
    }
    return value;
}
