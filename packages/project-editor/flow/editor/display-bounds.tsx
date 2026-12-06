import React from "react";
import { observer } from "mobx-react";

import { settingsController } from "home/settings";

import type { IFlowContext } from "project-editor/flow/flow-interfaces";
import { ProjectEditor } from "project-editor/project-editor-interface";

// The display rectangle (dashed, with its size above it) when the page is not
// at 0, 0 or not as big as the display, as a dialog page: where the page is
// on the display. In the page editor and in the debug view, inside of an Svg
// on the canvas.
export const DisplayBounds = observer(
    ({ flowContext }: { flowContext: IFlowContext }) => {
        const flow = flowContext.document?.flow.object;
        const page = flow ? ProjectEditor.getPage(flow) : undefined;
        if (
            !page ||
            page.isUsedAsUserWidget ||
            !flowContext.projectStore.projectTypeTraits.hasDisplaySizeProperty
        ) {
            return null;
        }

        const general = flowContext.projectStore.project.settings.general;
        const { displayWidth, displayHeight } = general;

        if (
            page.left == 0 &&
            page.top == 0 &&
            page.width == displayWidth &&
            page.height == displayHeight
        ) {
            return null;
        }

        let radius = 0;
        if (flowContext.projectStore.projectTypeTraits.isLVGL) {
            radius = general.circularDisplay
                ? Math.min(displayWidth, displayHeight) / 2
                : general.displayBorderRadius;
        }

        const scale = flowContext.viewState.transform.scale;

        // the faint text of the grey levels (@uiTextFaint), stronger than
        // the page border
        const DISPLAY_BOUNDS_COLOR = settingsController.isDarkTheme
            ? "#6e7681"
            : "#8a919c";

        return (
            <g style={{ pointerEvents: "none" }}>
                <rect
                    x={0}
                    y={0}
                    width={displayWidth}
                    height={displayHeight}
                    rx={radius}
                    style={{
                        fill: "none",
                        stroke: DISPLAY_BOUNDS_COLOR,
                        strokeWidth: 1 / scale,
                        strokeDasharray: `${4 / scale} ${3 / scale}`
                    }}
                />
                <text
                    x={0}
                    y={-6 / scale}
                    style={{
                        fill: "var(--bs-secondary-color)",
                        fontSize: 11 / scale
                    }}
                >
                    {`Display ${displayWidth} × ${displayHeight}`}
                </text>
            </g>
        );
    }
);
