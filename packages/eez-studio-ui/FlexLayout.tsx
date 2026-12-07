import React from "react";

import * as FlexLayout from "flexlayout-react";

// flexlayout-react >= 0.8 removed the iconFactory and font props from Layout,
// both are emulated here so that all users of FlexLayoutContainer keep the
// old API: iconFactory via onRenderTab (renderValues.leading), font via the
// --flexlayout-font-* CSS variables

export type IconFactory = (node: FlexLayout.TabNode) => React.ReactNode;

export interface IFontValues {
    size?: string;
    family?: string;
}

// the id of the tab button of a tab: the id of the tab, the white space
// replaced with "_" (domId in flexlayout-react)
const TAB_BUTTON_ID_PREFIX = "flexlayout-tabbutton-";

function getTabButtonId(node: FlexLayout.TabNode) {
    return TAB_BUTTON_ID_PREFIX + node.getId().replace(/\s/g, "_");
}

export class FlexLayoutContainer extends React.Component<{
    model: FlexLayout.Model;
    factory: (node: FlexLayout.TabNode) => React.ReactNode;
    onRenderTab?: (
        node: FlexLayout.TabNode,
        renderValues: FlexLayout.ITabRenderValues
    ) => void;
    iconFactory?: IconFactory;
    onAuxMouseClick?: FlexLayout.NodeMouseEvent;
    onContextMenu?: FlexLayout.NodeMouseEvent;
    onModelChange?: (
        model: FlexLayout.Model,
        action: FlexLayout.Action
    ) => void;
    font?: IFontValues;
    // a double click on the tab button, before flexlayout-react handles it
    // (it renames the tab or maximizes the tabset): stopPropagation on the
    // event to prevent that
    onTabDoubleClick?: (
        node: FlexLayout.TabNode,
        event: React.MouseEvent<HTMLElement, MouseEvent>
    ) => void;
}> {
    onRenderTab = (
        node: FlexLayout.TabNode,
        renderValues: FlexLayout.ITabRenderValues
    ) => {
        if (this.props.iconFactory) {
            renderValues.leading = this.props.iconFactory(node);
        }
        if (this.props.onRenderTab) {
            this.props.onRenderTab(node, renderValues);
        }
    };

    onDoubleClickCapture = (
        event: React.MouseEvent<HTMLElement, MouseEvent>
    ) => {
        if (!this.props.onTabDoubleClick) {
            return;
        }

        const tabButton =
            event.target instanceof Element
                ? event.target.closest(`[id^="${TAB_BUTTON_ID_PREFIX}"]`)
                : null;
        if (!tabButton) {
            return;
        }

        // the tab of this layout (not of a layout inside of one of its tabs)
        let tabNode: FlexLayout.TabNode | undefined;
        this.props.model.visitNodes(node => {
            if (
                !tabNode &&
                node instanceof FlexLayout.TabNode &&
                getTabButtonId(node) == tabButton.id
            ) {
                tabNode = node;
            }
        });

        if (tabNode) {
            this.props.onTabDoubleClick(tabNode, event);
        }
    };

    render() {
        const layout = (
            <FlexLayout.Layout
                model={this.props.model}
                factory={this.props.factory}
                realtimeResize={true}
                onRenderTab={this.onRenderTab}
                onAuxMouseClick={this.props.onAuxMouseClick}
                onContextMenu={this.props.onContextMenu}
                onModelChange={this.props.onModelChange}
            />
        );

        const font = this.props.font;
        if (!font && !this.props.onTabDoubleClick) {
            return layout;
        }

        const style: React.CSSProperties = { display: "contents" };
        if (font?.size) {
            (style as any)["--flexlayout-font-size"] = font.size;
        }
        if (font?.family) {
            (style as any)["--flexlayout-font-family"] = font.family;
        }
        return (
            <div
                style={style}
                onDoubleClickCapture={
                    this.props.onTabDoubleClick
                        ? this.onDoubleClickCapture
                        : undefined
                }
            >
                {layout}
            </div>
        );
    }
}
