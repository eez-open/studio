import React from "react";
import classNames from "classnames";
import { IconAction } from "./action";

// outlined magnifier, as the icons of the Project Explorer groups
const SEARCH_ICON = (
    <svg
        className="EezStudio_SearchInput_Icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-4-4" />
    </svg>
);

export class SearchInput extends React.Component<{
    searchText: string;
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
    onClear: () => void;
    // shown with the magnifier icon before it, without it only the
    // magnifier is shown as the placeholder
    placeholder?: string;
}> {
    render() {
        const { placeholder } = this.props;

        return (
            <div className="EezStudio_SearchInput_Container">
                {placeholder != undefined && SEARCH_ICON}
                <input
                    type="text"
                    placeholder={placeholder ?? ""}
                    className={classNames("EezStudio_SearchInput", {
                        empty:
                            placeholder == undefined && !this.props.searchText
                    })}
                    value={this.props.searchText}
                    onChange={this.props.onChange}
                    onKeyDown={this.props.onKeyDown}
                />
                {this.props.searchText && (
                    <IconAction
                        icon="material:close"
                        title="Clear Search"
                        className="EezStudio_SearchInput_Clear"
                        onClick={this.props.onClear}
                    ></IconAction>
                )}
            </div>
        );
    }
}
