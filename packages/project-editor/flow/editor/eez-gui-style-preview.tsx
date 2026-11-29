// Previews of EEZ-GUI projects drawn with the framework WASM: a page that isn't
// in the project, built and drawn as the page editor draws a page (see
// eez-gui-editor-page.tsx). The style preview shows a Text widget in the style
// and one in its pressed look, the font preview (vector fonts) sample texts in
// the font.

import React from "react";
import {
    autorun,
    computed,
    IReactionDisposer,
    makeObservable,
    observable,
    runInAction
} from "mobx";
import { observer } from "mobx-react";

import { createObject } from "project-editor/store";
import { setParent } from "project-editor/core/object";
import type { Page } from "project-editor/features/page/page";
import type { Style } from "project-editor/features/style/style";
import type { Font } from "project-editor/features/font/font";
import type { Project } from "project-editor/project/project";
import { ProjectEditor } from "project-editor/project-editor-interface";
import {
    getProjectWithThemes,
    getThemedColor
} from "project-editor/features/style/theme";
import { buildEditorAssets } from "project-editor/build/editor-build";
import { getProjectDisplaySize } from "project-editor/build/assets";
import { EezGuiEditorWasm } from "project-editor/flow/editor/eez-gui-editor-wasm";

// the widgets (as in the project file) of a page of the size
type GetComponents = (width: number, height: number) => any[];

const EezGuiPreview = observer(
    class EezGuiPreview extends React.Component<{
        project: Project;
        width: number;
        height: number;
        getComponents: GetComponents;
        className?: string;
    }> {
        canvasRef = React.createRef<HTMLCanvasElement>();
        editorWasm: EezGuiEditorWasm | undefined;
        wasmGeneration = observable.box(0);
        disposeAutorun: IReactionDisposer | undefined;
        unmounted = false;
        // the assets whose drawing aborted the WASM instance: they aren't
        // drawn again, a new instance for every try runs out of WASM memory
        abortedAssets: Uint8Array | undefined;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                size: computed,
                previewPage: computed
            });
        }

        async createWasm() {
            const editorWasm = await EezGuiEditorWasm.create();
            if (this.unmounted) {
                return;
            }
            this.editorWasm = editorWasm;
            runInAction(() =>
                this.wasmGeneration.set(this.wasmGeneration.get() + 1)
            );
        }

        async componentDidMount() {
            await this.createWasm();
            if (this.unmounted) {
                return;
            }
            this.disposeAutorun = autorun(() => this.draw(), { delay: 30 });
        }

        componentWillUnmount() {
            this.unmounted = true;
            if (this.disposeAutorun) {
                this.disposeAutorun();
                this.disposeAutorun = undefined;
            }
        }

        // the page is drawn on the display
        get size() {
            const display = getProjectDisplaySize(this.props.project);
            return {
                width: Math.min(this.props.width, display.width),
                height: Math.min(this.props.height, display.height)
            };
        }

        get previewPage() {
            const { project } = this.props;
            const { width, height } = this.size;

            const page = createObject<Page>(
                project._store,
                {
                    name: "$preview",
                    left: 0,
                    top: 0,
                    width,
                    height,
                    components: this.props.getComponents(width, height)
                } as any,
                ProjectEditor.PageClass,
                undefined,
                true
            );

            setParent(page, project);

            return page;
        }

        draw() {
            this.wasmGeneration.get();

            const editorWasm = this.editorWasm;
            const canvas = this.canvasRef.current;
            if (!editorWasm || !canvas) {
                return;
            }

            const { project } = this.props;
            const projectStore = project._store;
            const { width: displayWidth, height: displayHeight } =
                getProjectDisplaySize(project);

            const selectedTheme =
                projectStore.navigationStore.selectedThemeObject.get();
            const themes = getProjectWithThemes(projectStore).themes;
            const themeIndex = Math.max(
                0,
                themes.findIndex(theme => theme == selectedTheme)
            );

            let assets: Uint8Array | undefined;
            try {
                // what the widgets don't draw is transparent
                assets = buildEditorAssets(this.previewPage, {
                    pageBackgroundColor: "transparent"
                });
                if (
                    this.abortedAssets &&
                    Buffer.from(assets).equals(this.abortedAssets)
                ) {
                    return;
                }

                editorWasm.load(assets, displayWidth, displayHeight);
                editorWasm.setTheme(themeIndex);

                const { width, height } = this.size;
                canvas
                    .getContext("2d")!
                    .putImageData(editorWasm.renderPage(0, 0, width, height), 0, 0);
            } catch (err) {
                if (err instanceof WebAssembly.RuntimeError) {
                    // only the message: a logged error keeps the aborted
                    // instance (its WASM memory) alive
                    console.error("EEZ-GUI preview drawing: " + err.message);
                    this.abortedAssets = assets;
                    this.editorWasm = undefined;
                    this.createWasm();
                } else {
                    console.error("EEZ-GUI preview drawing:", err);
                }
            }
        }

        render() {
            const { width, height } = this.size;
            return (
                <canvas
                    ref={this.canvasRef}
                    className={this.props.className}
                    width={width}
                    height={height}
                ></canvas>
            );
        }
    }
);

// true for a fully transparent color ("transparent", rgba with alpha 0, #rrggbb00)
function isTransparentColor(color: string | undefined) {
    if (typeof color != "string") {
        return false;
    }
    const value = color.trim().toLowerCase().replace(/\s+/g, "");
    return (
        value == "transparent" ||
        /^rgba\(\d+,\d+,\d+,0(\.0*)?\)$/.test(value) ||
        /^#[0-9a-f]{6}00$/.test(value)
    );
}

function textWidget(
    left: number,
    top: number,
    width: number,
    height: number,
    text: string,
    style: any
) {
    return {
        type: "Text",
        left,
        top,
        width,
        height,
        text,
        style
    };
}

export const EezGuiStylePreview = observer(
    class EezGuiStylePreview extends React.Component<{
        project: Project;
        style: Style;
        width: number;
        height: number;
        text: string;
        // a blinking style is shown and hidden in turns
        inverse: boolean;
    }> {
        // the pressed look: the pressed state style, without one the color and
        // the background swapped (not over a transparent background), as the
        // framework draws a pressed widget
        get pressedStyle() {
            const { project, style } = this.props;
            const pressed = style.stateDeltas?.pressed;
            if (pressed) {
                return { useStyle: style.name, blink: false, ...pressed };
            }
            const backgroundColor = getThemedColor(
                project._store,
                style.backgroundColorProperty
            ).colorValue;
            if (isTransparentColor(backgroundColor)) {
                return { useStyle: style.name, blink: false };
            }
            return {
                useStyle: style.name,
                blink: false,
                color: style.backgroundColorProperty,
                backgroundColor: style.colorProperty
            };
        }

        getComponents = (width: number, height: number) => {
            const { style, text } = this.props;

            const normalStyle = { useStyle: style.name, blink: false };

            // the framework fades a blinking style out and in on its own, the
            // preview shows it and hides it (faded out) in turns
            if (style.blinkProperty) {
                return this.props.inverse
                    ? []
                    : [textWidget(0, 0, width, height, text, normalStyle)];
            }

            // a state style: the look of its base style in the state
            if (style.state) {
                return [textWidget(0, 0, width, height, text, normalStyle)];
            }

            const activeStyle = this.pressedStyle;

            if (width > height) {
                const w = Math.floor(width / 2) - 4;
                return [
                    textWidget(0, 0, w, height, text, normalStyle),
                    textWidget(width - w, 0, w, height, text, activeStyle)
                ];
            }

            const h = Math.floor(height / 2) - 4;
            return [
                textWidget(0, 0, width, h, text, normalStyle),
                textWidget(0, height - h, width, h, text, activeStyle)
            ];
        };

        render() {
            const { project, style, width, height, inverse } = this.props;
            // read here, so a change of the style draws the preview again
            style.blinkProperty;
            inverse;
            return (
                <EezGuiPreview
                    project={project}
                    width={width}
                    height={height}
                    getComponents={this.getComponents}
                    className="EezStudio_StyleEditorImg"
                />
            );
        }
    }
);

const FONT_PREVIEW_LINES = [
    "The quick brown fox jumps over the lazy dog",
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz",
    "0123456789 +-*/=.,:;%()[] 12.345 V 0.500 A",
    "ÀÉÎÕÜ àéîõü ßæø €£µ°±Ω"
];

// The sample texts in a vector font, in the colors of the default style.
export const EezGuiFontPreview = observer(
    class EezGuiFontPreview extends React.Component<{
        project: Project;
        font: Font;
    }> {
        getComponents = (width: number, height: number) => {
            const lineHeight = this.lineHeight;
            return FONT_PREVIEW_LINES.map((text, i) =>
                textWidget(0, i * lineHeight, width, lineHeight, text, {
                    useStyle: "default",
                    font: this.props.font.name,
                    alignHorizontal: "left",
                    alignVertical: "center",
                    padding: "0 8"
                })
            );
        };

        get lineHeight() {
            return Math.max(this.props.font.height || 0, 8) + 8;
        }

        render() {
            const { project, font } = this.props;
            // read here, so a change of the font draws the preview again
            font.name;
            font.source?.filePath;
            font.source?.size;
            font.vectorFeatures;
            font.vectorLetterSpacing;
            return (
                <EezGuiPreview
                    project={project}
                    width={getProjectDisplaySize(project).width}
                    height={FONT_PREVIEW_LINES.length * this.lineHeight}
                    getComponents={this.getComponents}
                />
            );
        }
    }
);
