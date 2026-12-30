import type { IFlowContext } from "project-editor/flow/flow-interfaces";
import type {
    Component,
    ComponentInput,
    ComponentOutput,
    Widget
} from "project-editor/flow/component";
import type { Assets, DataBuffer } from "project-editor/build/assets";
import { evalConstantExpression } from "project-editor/flow/expression";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { getProperty } from "project-editor/core/object";

////////////////////////////////////////////////////////////////////////////////

export function evalProperty(
    flowContext: IFlowContext,
    widget: Widget,
    propertyName: string
) {
    if (flowContext.projectStore.projectTypeTraits.isEezFlowLite) {
        return undefined;
    }

    let expr = getProperty(widget, propertyName);
    if (!expr) {
        return undefined;
    }

    if (flowContext.flowState) {
        if (flowContext.projectStore.runtime) {
            return flowContext.projectStore.runtime.evalProperty(
                flowContext,
                widget,
                propertyName
            );
        } else {
            return undefined;
        }
    } else {
        try {
            return evalConstantExpression(
                flowContext.projectStore.project,
                expr
            ).value;
        } catch (err) {
            return undefined;
        }
    }
}

export function evalPropertyWithType(
    flowContext: IFlowContext,
    widget: Widget,
    propertyName: string
) {
    if (flowContext.projectStore.projectTypeTraits.isEezFlowLite) {
        return undefined;
    }

    let expr = getProperty(widget, propertyName);
    if (!expr) {
        return undefined;
    }

    if (flowContext.flowState) {
        if (flowContext.projectStore.runtime) {
            return flowContext.projectStore.runtime.evalPropertyWithType(
                flowContext,
                widget,
                propertyName
            );
        } else {
            return undefined;
        }
    } else {
        try {
            return evalConstantExpression(
                flowContext.projectStore.project,
                expr
            );
        } catch (err) {
            return undefined;
        }
    }
}

export function getBooleanValue(
    flowContext: IFlowContext,
    widget: Widget,
    propertyName: string,
    defaultValue: boolean
) {
    if (flowContext.projectStore.projectTypeTraits.isEezFlowLite) {
        return false;
    }

    let expr = (widget as any)[propertyName];

    if (!expr) {
        return defaultValue;
    }

    let value;
    try {
        value = evalProperty(flowContext, widget, propertyName);
    } catch (err) {
        // console.error(err);
    }

    return !!value;
}

export function getStringValue(
    flowContext: IFlowContext,
    widget: Widget,
    propertyName: string,
    defaultValue: string
) {
    if (flowContext.projectStore.projectTypeTraits.isEezFlowLite) {
        return "";
    }

    let expr = (widget as any)[propertyName];

    if (!expr) {
        return defaultValue;
    }

    let value;
    try {
        value = evalProperty(flowContext, widget, propertyName);
    } catch (err) {
        // console.error(err);
    }

    if (typeof value === "string") {
        return value;
    }

    return defaultValue;
}

export function getAnyValue(
    flowContext: IFlowContext,
    widget: Widget,
    propertyName: string,
    defaultValue: any
) {
    if (flowContext.projectStore.projectTypeTraits.isEezFlowLite) {
        return undefined;
    }

    let expr = (widget as any)[propertyName];
    if (!expr) {
        return defaultValue;
    }

    let value;
    try {
        value = evalProperty(flowContext, widget, propertyName);
    } catch (err) {
        // console.error(err);
    }

    return value != undefined ? value : defaultValue;
}

// Text of a dashboard widget in the editor, where there is no flow: the name of the
// widget, the value of a constant expression or the expression.
export function getEditorText(
    flowContext: IFlowContext,
    widget: Widget,
    propertyName: string,
    name?: string
): { text: string; isExpression: boolean } {
    const expression: string | undefined = (widget as any)[propertyName];

    if (expression && flowContext.projectStore.runtime) {
        return { text: "", isExpression: false };
    }

    if (name) {
        return { text: name, isExpression: false };
    }

    if (!expression) {
        return { text: "<no text>", isExpression: false };
    }

    try {
        const { value } = evalConstantExpression(
            ProjectEditor.getProject(widget),
            expression
        );
        if (typeof value === "string") {
            return { text: value, isExpression: false };
        }
    } catch (err) {}

    return { text: `{${expression}}`, isExpression: true };
}

////////////////////////////////////////////////////////////////////////////////

export function buildWidgetText(
    assets: Assets,
    dataBuffer: DataBuffer,
    text: string | undefined,
    defaultValue?: string
) {
    if (text == undefined) {
        text = defaultValue;
    }

    if (text != undefined) {
        try {
            text = JSON.parse('"' + text + '"');
        } catch (e) {}
    }

    if (text != undefined) {
        const writeText = text;
        dataBuffer.writeStringPtr(writeText);
    } else {
        dataBuffer.writeUint32(0);
    }
}

////////////////////////////////////////////////////////////////////////////////

export function getInputDisplayName(
    component: Component | undefined,
    componentInput: ComponentInput | string,
    appendType: boolean = false
): string {
    if (typeof componentInput == "string") {
        if (componentInput == "@seqin") {
            return "seqin";
        }
        if (component) {
            const input = component.inputs.find(
                input => input.name == componentInput
            );
            if (input) {
                return getInputDisplayName(component, input, appendType);
            }
        }
        return componentInput;
    } else if (componentInput.displayName) {
        if (typeof componentInput.displayName === "string") {
            return (
                componentInput.displayName +
                (appendType ? ` (${componentInput.type})` : "")
            );
        }
        if (component) {
            return (
                componentInput.displayName(component, componentInput) +
                (appendType ? ` (${componentInput.type})` : "")
            );
        }
    }
    if (componentInput.name == "@seqin") {
        return "seqin";
    }
    return (
        componentInput.name + (appendType ? ` (${componentInput.type})` : "")
    );
}

////////////////////////////////////////////////////////////////////////////////

export function getOutputDisplayName(
    component: Component | undefined,
    componentOutput: ComponentOutput | string,
    appendType: boolean = false
): string {
    if (typeof componentOutput == "string") {
        if (componentOutput == "@seqout") {
            return "seqout";
        }
        if (component) {
            const output = component.outputs.find(
                output => output.name == componentOutput
            );
            if (output) {
                return getOutputDisplayName(component, output, appendType);
            }
        }
        return componentOutput;
    } else if (componentOutput.displayName) {
        if (typeof componentOutput.displayName === "string") {
            return (
                componentOutput.displayName +
                (appendType ? ` (${componentOutput.type})` : "")
            );
        }
        if (component) {
            return (
                componentOutput.displayName(component, componentOutput) +
                (appendType ? ` (${componentOutput.type})` : "")
            );
        }
    }
    if (componentOutput.name == "@seqout") {
        return "seqout";
    }
    return (
        componentOutput.name + (appendType ? ` (${componentOutput.type})` : "")
    );
}
