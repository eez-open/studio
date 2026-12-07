import React from "react";
import { observer } from "mobx-react";
import classNames from "classnames";

import { Loader } from "eez-studio-ui/loader";
import { Icon } from "eez-studio-ui/icon";

import { Menu, MenuItem } from "@electron/remote";

////////////////////////////////////////////////////////////////////////////////

export interface ITab {
    active: boolean;
    permanent: boolean;
    dragDisabled?: boolean;
    id: string | number;
    title: React.ReactNode;
    tooltipTitle?: string;
    icon?: React.ReactNode;
    loading: boolean;
    makeActive(): void;
    openInWindow?(): void;
    close?(): void;
    copyProjectPath?(): void;
}

//////////////////////////////////////////////////////////////////////////////

export const TabView = observer(
    class TabView extends React.Component<{
        tab: ITab;
        index: number;
        moveTab?: (dragIndex: number, hoverIndex: number) => void;
    }> {
        onMouseUp = (e: React.MouseEvent<HTMLElement>) => {
            const { tab } = this.props;
            if (e.button === 1) {
                if (tab.close) {
                    tab.close();
                }
            }
        };

        onMouseDown = (e: React.MouseEvent<HTMLElement>) => {
            // the middle button closes the tab (onMouseUp) without activating
            // it (and rendering its content) first, as the close button
            if (e.button === 1) {
                return;
            }

            const { tab } = this.props;
            tab.makeActive();
        };

        onContextMenu = (event: React.MouseEvent) => {
            const { tab } = this.props;

            event.preventDefault();

            const menu = new Menu();

            if (tab.openInWindow) {
                menu.append(
                    new MenuItem({
                        label: "Open in New Window",
                        click: () => tab.openInWindow!()
                    })
                );
            }

            if (tab.copyProjectPath) {
                menu.append(
                    new MenuItem({
                        label: "Copy Project Path",
                        click: () => tab.copyProjectPath!()
                    })
                );
            }

            if (tab.close) {
                menu.append(
                    new MenuItem({
                        label: "Close",
                        click: () => tab.close!()
                    })
                );
            }

            if (menu.items.length > 0) {
                menu.popup({});
            }
        };

        onClose = (e: any) => {
            const { tab } = this.props;

            e.stopPropagation();
            if (tab.close) {
                tab.close();
            }
        };

        // closing an inactive tab doesn't activate it (and render its content)
        // first
        onCloseMouseDown = (e: React.MouseEvent) => {
            e.stopPropagation();
        };

        render() {
            const { tab } = this.props;

            let className = classNames("EezStudio_Tab", {
                active: tab.active,
                permanent: tab.permanent
            });

            let closeIcon: JSX.Element | undefined;
            if (tab.close) {
                closeIcon = (
                    <i
                        className="close material-icons"
                        onMouseDown={this.onCloseMouseDown}
                        onClick={this.onClose}
                        title="Close tab"
                    >
                        close
                    </i>
                );
            }

            let icon;
            if (tab.icon) {
                icon = (
                    <span className="icon">
                        {typeof tab.icon == "string" ? (
                            <Icon icon={tab.icon} />
                        ) : (
                            tab.icon
                        )}
                    </span>
                );
            }

            // The title is also rendered bold and hidden in the same place, so
            // the tab is always as wide as when it is active (with a bold
            // title) and no tab moves when another one is selected.
            const title = (
                <>
                    {icon}
                    <div
                        className="title"
                        title={
                            typeof tab.title === "string"
                                ? tab.tooltipTitle || tab.title
                                : undefined
                        }
                    >
                        <div className="text">{tab.title}</div>
                        <div className="sizer" aria-hidden="true">
                            {tab.title}
                        </div>
                    </div>
                </>
            );

            const opacity = 1;

            return (
                <div
                    className={className}
                    onMouseDown={this.onMouseDown}
                    onMouseUp={this.onMouseUp}
                    onContextMenu={this.onContextMenu}
                    title={tab.tooltipTitle}
                    style={{ opacity }}
                    draggable={!tab.dragDisabled}
                    onDragStart={ev => {
                        ev.dataTransfer.setData(
                            "application/eez-studio-tab",
                            this.props.index.toString()
                        );
                        ev.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={ev => {
                        ev.preventDefault();
                        ev.stopPropagation();

                        if (
                            ev.dataTransfer.types.indexOf(
                                "application/eez-studio-tab"
                            ) == -1 ||
                            this.props.index == 0
                        ) {
                            ev.dataTransfer.dropEffect = "none";
                            return;
                        }

                        ev.dataTransfer.dropEffect = "move";
                    }}
                    onDrop={ev => {
                        ev.preventDefault();
                        const dragIndex = parseInt(
                            ev.dataTransfer.getData(
                                "application/eez-studio-tab"
                            )
                        );
                        if (this.props.moveTab) {
                            this.props.moveTab(dragIndex, this.props.index);
                        }
                    }}
                >
                    <div>
                        {title}
                        {tab.loading && (
                            <Loader size={20} style={{ marginLeft: 5 }} />
                        )}
                        {closeIcon}
                    </div>
                </div>
            );
        }
    }
);

////////////////////////////////////////////////////////////////////////////////

export const TabsView = observer(
    class TabsView extends React.Component<{
        tabs: ITab[];
        addTabTitle?: string;
        addTabIcon?: string;
        addTabAttention?: boolean;
        moveTab?: (dragIndex: number, hoverIndex: number) => void;
    }> {
        render() {
            return (
                <div className="EezStudio_TabsView">
                    {this.props.tabs.map((tab, index) => (
                        <TabView
                            key={tab.id}
                            tab={tab}
                            index={index}
                            moveTab={this.props.moveTab}
                        />
                    ))}
                </div>
            );
        }
    }
);
