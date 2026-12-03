import React from "react";
import { observable, makeObservable } from "mobx";

import {
    IMessage,
    MessageType,
    PropertyType,
    makeDerivedClassInfo
} from "project-editor/core/object";

import { findBitmap, ProjectType } from "project-editor/project/project";

import { specificGroup } from "project-editor/ui-components/PropertyGrid/groups";

import { LVGLWidget } from "./internal";
import { ProjectEditor } from "project-editor/project-editor-interface";
import {
    getChildOfObject,
    Message,
    propertyNotFoundMessage
} from "project-editor/store";
import { getComponentName } from "project-editor/flow/components/components-registry";
import type { LVGLCode } from "project-editor/lvgl/to-lvgl-code";

////////////////////////////////////////////////////////////////////////////////

export class LVGLGifWidget extends LVGLWidget {
    image: string;
    repeatInfinite: boolean;
    repeat: number;

    static classInfo = makeDerivedClassInfo(LVGLWidget.classInfo, {
        enabledInComponentPalette: (projectType: ProjectType) =>
            projectType === ProjectType.LVGL,

        componentPaletteGroupName: "!1Visualiser",

        label: (widget: LVGLGifWidget) => {
            let name = getComponentName(widget.type);

            if (widget.identifier) {
                return `${name} [${widget.identifier}]`;
            }

            if (widget.image) {
                return `${name}: ${widget.image}`;
            }

            return name;
        },

        properties: [
            {
                name: "image",
                type: PropertyType.ObjectReference,
                referencedObjectCollectionPath: "bitmaps",
                propertyGridGroup: specificGroup
            },
            {
                name: "repeatInfinite",
                type: PropertyType.Boolean,
                propertyGridGroup: specificGroup,
                checkboxStyleSwitch: true
            },
            {
                name: "repeat",
                displayName: "Repeat count",
                type: PropertyType.Number,
                propertyGridGroup: specificGroup,
                hideInPropertyGrid: (widget: LVGLGifWidget) =>
                    widget.repeatInfinite
            }
        ],

        defaultValue: {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
            widthUnit: "content",
            heightUnit: "content",
            repeatInfinite: true,
            repeat: 1
        },

        beforeLoadHook: (
            widget: LVGLGifWidget,
            jsWidget: Partial<LVGLGifWidget>
        ) => {
            if (jsWidget.repeatInfinite == undefined) {
                jsWidget.repeatInfinite = true;
            }
            if (jsWidget.repeat == undefined) {
                jsWidget.repeat = 1;
            }
        },

        icon: (
            <svg
                strokeWidth="2"
                stroke="currentColor"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                viewBox="0 0 24 24"
            >
                <path d="M0 0h24v24H0z" stroke="none" />
                <path d="M8 8H6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v-4H7" />
                <path d="M12 8v8" />
                <path d="M16 12h3" />
                <path d="M20 8h-4v8" />
            </svg>
        ),

        check: (widget: LVGLGifWidget, messages: IMessage[]) => {
            if (
                !widget.repeatInfinite &&
                !(Number.isInteger(widget.repeat) && widget.repeat >= 1)
            ) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Repeat count must be an integer, 1 or more`,
                        getChildOfObject(widget, "repeat")
                    )
                );
            }

            if (!widget.image) {
                return;
            }

            const bitmap = findBitmap(
                ProjectEditor.getProject(widget),
                widget.image
            );

            if (!bitmap) {
                messages.push(propertyNotFoundMessage(widget, "image"));
            } else if (!bitmap.isGif) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Bitmap "${bitmap.name}" is not a GIF file`,
                        getChildOfObject(widget, "image")
                    )
                );
            } else if (!bitmap.isLvglRawGif) {
                messages.push(
                    new Message(
                        MessageType.ERROR,
                        `Bitmap "${bitmap.name}" must have the RAW color format to be used in the Gif widget`,
                        getChildOfObject(widget, "image")
                    )
                );
            }
        },

        lvgl: {
            parts: ["MAIN"],
            defaultFlags:
                "ADV_HITTEST|CLICK_FOCUSABLE|GESTURE_BUBBLE|PRESS_LOCK|SCROLLABLE|SCROLL_CHAIN_HOR|SCROLL_CHAIN_VER|SCROLL_ELASTIC|SCROLL_MOMENTUM|SCROLL_WITH_ARROW|SNAPPABLE"
        }
    });

    override makeEditable() {
        super.makeEditable();

        makeObservable(this, {
            image: observable,
            repeatInfinite: observable,
            repeat: observable
        });
    }

    override toLVGLCode(code: LVGLCode) {
        code.createObject("lv_gif_create");

        const gif = code.gif(this.image);
        if (gif) {
            code.callObjectFunction("lv_gif_set_src", gif);

            // the loop count of the GIF file is replaced: 0 is infinite and
            // n plays the GIF n times, in all the LVGL versions
            const loopCount = this.repeatInfinite
                ? 0
                : Math.max(1, Math.floor(this.repeat) || 1);

            if (code.pageRuntime) {
                code.callFreeFunction(
                    "lvglGifSetLoopCount",
                    code.objectAccessor,
                    loopCount
                );
            } else if (code.isV9) {
                code.callObjectFunction("lv_gif_set_loop_count", loopCount);
            } else if (code.lvglBuild) {
                const build = code.lvglBuild;
                build.blockStart("{");
                build.line("// LVGL 8 has no lv_gif_set_loop_count");
                build.line("lv_gif_t *gif = (lv_gif_t *)obj;");
                build.blockStart("if (gif->gif) {");
                build.line(`gif->gif->loop_count = ${loopCount};`);
                build.blockEnd("}");
                build.blockEnd("}");
            }
        }
    }
}
