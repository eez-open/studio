import fs from "fs";
import path from "path";
import React from "react";
import { action, makeObservable, observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";

import { Dialog, showDialog } from "eez-studio-ui/dialog";
import { SearchInput } from "eez-studio-ui/search-input";

////////////////////////////////////////////////////////////////////////////////

// The icons of the font "Font Awesome Icons" (Font Awesome 5: solid, regular and
// brands). The same font is used by the buttons in Studio and it is a part of the
// exported standalone applications.

interface FontIcon {
    name: string;
    character: string;
}

const FONT_FILE_PATH = path.join(
    __dirname,
    "../../../eez-studio-ui/_stylesheets/FontAwesome5-Solid+Brands+Regular.woff"
);

let fontIcons: FontIcon[] | undefined;

function getFontIcons() {
    if (!fontIcons) {
        const opentype =
            require("opentype.js") as typeof import("opentype.js");
        const { buffer, byteOffset, byteLength } =
            fs.readFileSync(FONT_FILE_PATH);
        const font = opentype.parse(
            buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer
        );

        fontIcons = [];
        for (let i = 0; i < font.glyphs.length; i++) {
            const { name, unicode } = font.glyphs.get(i);
            // the first glyphs are letters and digits
            if (name && unicode && unicode > 0xff) {
                fontIcons.push({
                    name,
                    character: String.fromCodePoint(unicode)
                });
            }
        }
        fontIcons.sort((a, b) => a.name.localeCompare(b.name));
    }
    return fontIcons;
}

////////////////////////////////////////////////////////////////////////////////

const IconPickerDialog = observer(
    class IconPickerDialog extends React.Component<{
        icon: string | undefined;
        onOk: (icon: string) => void;
        onCancel: () => void;
    }> {
        icon: string | undefined = this.props.icon;
        searchText = "";
        open = true;

        constructor(props: any) {
            super(props);

            makeObservable(this, {
                icon: observable,
                searchText: observable,
                open: observable
            });
        }

        onOk = () => {
            if (this.icon) {
                this.props.onOk(this.icon);
            }
        };

        render() {
            const searchText = this.searchText.trim().toLowerCase();
            const icons = getFontIcons().filter(({ name }) =>
                name.includes(searchText)
            );

            return (
                <Dialog
                    title="Select Icon"
                    open={this.open}
                    size="large"
                    onOk={this.onOk}
                    okEnabled={() => !!this.icon}
                    onCancel={this.props.onCancel}
                >
                    <div className="EezStudio_IconPicker">
                        <SearchInput
                            searchText={this.searchText}
                            placeholder="Search"
                            onChange={action(
                                event => (this.searchText = event.target.value)
                            )}
                            onClear={action(() => (this.searchText = ""))}
                        />
                        <div className="EezStudio_IconPicker_Icons">
                            {icons.map(({ name, character }) => (
                                <button
                                    key={character}
                                    type="button"
                                    className={classNames({
                                        selected: this.icon == character
                                    })}
                                    title={name}
                                    onClick={() =>
                                        runInAction(
                                            () => (this.icon = character)
                                        )
                                    }
                                    onDoubleClick={() => {
                                        runInAction(() => {
                                            this.icon = character;
                                            this.open = false;
                                        });
                                        this.onOk();
                                    }}
                                >
                                    {character}
                                </button>
                            ))}
                        </div>
                    </div>
                </Dialog>
            );
        }
    }
);

export function selectIcon(icon: string | undefined) {
    return new Promise<string>((resolve, reject) => {
        // onCancel is also called when the dialog is closed after OK
        showDialog(
            <IconPickerDialog
                icon={icon}
                onOk={resolve}
                onCancel={() => reject("canceled")}
            />
        );
    });
}
