import React from "react";
import { action, makeObservable, observable } from "mobx";
import { observer } from "mobx-react";

import { Dialog, showDialog } from "eez-studio-ui/dialog";
import * as notification from "eez-studio-ui/notification";

import { EezObject } from "project-editor/core/object";
import { visitObjects } from "project-editor/core/search";
import type { ProjectStore } from "project-editor/store";

import type { ConvertedStyle } from "./css-converter";

////////////////////////////////////////////////////////////////////////////////

// Called when a project is opened in the editor. If it was converted to the style
// properties (see css-converter.ts), it is not the same as in the file. Returns a
// function that closes the message.
export function informAboutConvertedStyles(
    projectStore: ProjectStore
): (() => void) | undefined {
    const convertedStyles = projectStore.project._convertedStyles;
    if (convertedStyles.length == 0) {
        return undefined;
    }

    projectStore.setModified(Symbol());

    const numUnconverted = convertedStyles.filter(
        ({ unconverted }) => unconverted.length > 0
    ).length;

    const toastId = (numUnconverted > 0
        ? notification.warn
        : notification.info)(
        <div>
            <p>
                <strong>{projectStore.title}</strong>
            </p>
            <p>
                Custom CSS is no longer supported. It is converted to the style
                properties in {getNumStyles(convertedStyles.length)}.
                {numUnconverted > 0 &&
                    ` A part of the CSS could not be converted in ${getNumStyles(
                        numUnconverted
                    )}, see Details.`}
            </p>
            <p>
                Save the project to keep the changes. The older versions of
                Studio will not show these styles.
            </p>
            <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() =>
                    showDialog(
                        <ConvertedStylesDialog projectStore={projectStore} />
                    )
                }
            >
                Details
            </button>
        </div>,
        { autoClose: false, closeOnClick: false }
    );

    return () => notification.dismiss(toastId);
}

function getNumStyles(num: number) {
    return num == 1 ? "1 style" : `${num} styles`;
}

////////////////////////////////////////////////////////////////////////////////

const MAX_LINE_LENGTH = 300;

function getShortText(text: string) {
    return text
        .replace(/(data:image\/[a-z+]+)[^]*?(?=['"]?\)|["'`]|$)/g, "$1...")
        .split("\n")
        .map(line =>
            line.length > MAX_LINE_LENGTH
                ? line.substring(0, MAX_LINE_LENGTH) + "..."
                : line
        )
        .join("\n");
}

const ConvertedStylesDialog = observer(
    class ConvertedStylesDialog extends React.Component<{
        projectStore: ProjectStore;
    }> {
        open = true;

        // styles and widgets by objID (not all have it in the older projects)
        objects = new Map<string, EezObject>();

        constructor(props: any) {
            super(props);

            const { project } = this.props.projectStore;
            const objIDs = new Set(
                project._convertedStyles.map(({ objID }) => objID)
            );
            for (const object of visitObjects(project)) {
                if (object instanceof EezObject && objIDs.has(object.objID)) {
                    this.objects.set(object.objID, object);
                }
            }

            makeObservable(this, {
                open: observable,
                show: action
            });
        }

        // in the editor
        show = (object: EezObject) => {
            this.props.projectStore.navigationStore.showObjects(
                [object],
                true,
                true,
                true
            );
            this.open = false;
        };

        renderStyle(convertedStyle: ConvertedStyle, key: number) {
            const { location, objID, before, after, unconverted, dropped } =
                convertedStyle;
            const object = objID && this.objects.get(objID);
            return (
                <div key={key} className="EezStudio_ConvertedStyle">
                    {object ? (
                        <a
                            href="#"
                            onClick={event => {
                                event.preventDefault();
                                this.show(object);
                            }}
                        >
                            {location}
                        </a>
                    ) : (
                        location
                    )}
                    <div className="EezStudio_ConvertedStyle_Changes">
                        <pre>{getShortText(before)}</pre>
                        <pre>{getShortText(after)}</pre>
                    </div>
                    {unconverted.length > 0 && (
                        <div className="EezStudio_ConvertedStyle_Unconverted">
                            Not converted, it is kept in the style:
                            <pre>{getShortText(unconverted.join("\n"))}</pre>
                        </div>
                    )}
                    {dropped.length > 0 && (
                        <div>
                            Removed, because it is not valid or it had no
                            effect:
                            <pre>{getShortText(dropped.join("\n"))}</pre>
                        </div>
                    )}
                </div>
            );
        }

        render() {
            const convertedStyles =
                this.props.projectStore.project._convertedStyles;

            const isIncomplete = ({ unconverted, dropped }: ConvertedStyle) =>
                unconverted.length > 0 || dropped.length > 0;

            const incomplete = convertedStyles.filter(isIncomplete);
            const complete = convertedStyles.filter(
                convertedStyle => !isIncomplete(convertedStyle)
            );

            return (
                <Dialog
                    title="Converted Styles"
                    open={this.open}
                    size="large"
                    cancelButtonText="Close"
                >
                    <div className="EezStudio_ConvertedStyles">
                        {incomplete.length > 0 && (
                            <>
                                <h6>To check ({incomplete.length})</h6>
                                {incomplete.map((convertedStyle, i) =>
                                    this.renderStyle(convertedStyle, i)
                                )}
                            </>
                        )}
                        {complete.length > 0 && (
                            <>
                                <h6>Converted ({complete.length})</h6>
                                {complete.map((convertedStyle, i) =>
                                    this.renderStyle(convertedStyle, i)
                                )}
                            </>
                        )}
                    </div>
                </Dialog>
            );
        }
    }
);
