import { makeObservable, observable } from "mobx";

import type { ValueType } from "eez-studio-types";

import {
    registerClass,
    makeDerivedClassInfo,
    ProjectType
} from "project-editor/core/object";

import {
    ComponentOutput,
    Widget,
    makeDataPropertyInfo,
    makeStylePropertyInfo
} from "project-editor/flow/component";
import {
    makePartStylePropertyInfo,
    RuntimeWidget
} from "project-editor/flow/components/widgets/dashboard/runtime-widget";
import type { Style } from "project-editor/features/style/style";
import { registerSystemStructure } from "project-editor/features/variable/value-type";
import { TERMINAL_WIDGET_ICON } from "project-editor/ui-components/icons";

////////////////////////////////////////////////////////////////////////////////

export class TerminalWidget extends RuntimeWidget {
    static classInfo = makeDerivedClassInfo(Widget.classInfo, {
        enabledInComponentPalette: (projectType: ProjectType) =>
            projectType === ProjectType.DASHBOARD,

        componentPaletteGroupName: "!1Input",

        defaultValue: {
            left: 0,
            top: 0,
            width: 240,
            height: 240
        },

        properties: [
            makeDataPropertyInfo("data", {}, "string"),
            makeStylePropertyInfo("style", "Default style"),
            makePartStylePropertyInfo("textStyle"),
            makePartStylePropertyInfo("backgroundStyle"),
            makePartStylePropertyInfo("cursorStyle")
        ],

        icon: TERMINAL_WIDGET_ICON
    });

    textStyle?: Style;
    backgroundStyle?: Style;
    cursorStyle?: Style;

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            textStyle: observable,
            backgroundStyle: observable,
            cursorStyle: observable
        });
    }

    getInputs() {
        return [
            {
                name: "clear",
                type: "any" as ValueType,
                isSequenceInput: false,
                isOptionalInput: true
            },
            ...super.getInputs()
        ];
    }

    getOutputs(): ComponentOutput[] {
        return [
            {
                name: "onData",
                type: `struct:${ON_DATA_PARAMS_STRUCT_NAME}`,
                isOptionalOutput: false,
                isSequenceOutput: false
            },
            ...super.getOutputs()
        ];
    }
}

registerClass("TerminalWidget", TerminalWidget);

////////////////////////////////////////////////////////////////////////////////

const ON_DATA_PARAMS_STRUCT_NAME = "$TerminalWidgetOnDataParams";

registerSystemStructure({
    name: ON_DATA_PARAMS_STRUCT_NAME,
    fields: [
        {
            name: "index",
            type: "integer"
        },
        {
            name: "indexes",
            type: "array:integer"
        },
        {
            name: "data",
            type: "string"
        }
    ]
});
