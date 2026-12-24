import React from "react";
import { observable, action, runInAction, autorun, makeObservable } from "mobx";
import { observer } from "mobx-react";
import classNames from "classnames";
import { dialog, getCurrentWindow } from "@electron/remote";
import { shell } from "electron";

import { guid } from "eez-studio-shared/guid";
import { humanize } from "eez-studio-shared/string";
import { filterNumber } from "eez-studio-shared/validation";

import { confirm } from "eez-studio-ui/dialog-electron";

import { Icon } from "eez-studio-ui/icon";

import {
    PropertyType,
    PropertyProps,
    getObjectPropertyDisplayName,
    isPropertyOptional,
    EnumItem
} from "project-editor/core/object";
import { info } from "project-editor/core/util";

import { ConfigurationReferencesPropertyValue } from "project-editor/ui-components/ConfigurationReferencesPropertyValue";

import { ProjectContext } from "project-editor/project/context";
import {
    evalConstantExpression,
    parseIdentifier
} from "project-editor/flow/expression";
import {
    EXPR_MARK_END,
    EXPR_MARK_START
} from "project-editor/flow/expression/ExpressionBuilder";
import { attachExpressionCompletion } from "project-editor/flow/expression/ExpressionCompletion";
import { getExpressionScope } from "project-editor/flow/expression/completion";

import {
    getEnumItems,
    getFormText,
    getObjectPropertyValue,
    getPropertyValue,
    getPropertyValueAsString
} from "./utils";
import { CodeEditorProperty } from "./CodeEditorProperty";
import { ThemedColorInput } from "./ThemedColorInput";
import { ObjectReferenceInput } from "./ObjectReferenceInput";
import { ProjectEditor } from "project-editor/project-editor-interface";
import { Checkbox } from "./Checkbox";
import { ImageProperty } from "./ImageProperty";

import { General } from "project-editor/project/project";
import { UniqueValueInput } from "./UniqueValueInput";
import { IconEnumDropdown } from "./IconEnumDropdown";

////////////////////////////////////////////////////////////////////////////////

export const Property = observer(
    class Property extends React.Component<PropertyProps> {
        static contextType = ProjectContext;
        declare context: React.ContextType<typeof ProjectContext>;

        textarea: HTMLTextAreaElement | undefined;
        input: HTMLInputElement;
        select: HTMLSelectElement;

        _value: any = undefined;

        observedTextArea: HTMLTextAreaElement | undefined;

        // textarea height follows its content, which also wraps differently
        // when the width changes (or when it becomes visible)
        static textAreaWidths = new WeakMap<Element, number>();
        static textAreaResizeObserver = new ResizeObserver(entries => {
            const resized = entries.filter(entry => {
                const width = entry.contentRect.width;
                if (Property.textAreaWidths.get(entry.target) == width) {
                    return false;
                }
                Property.textAreaWidths.set(entry.target, width);
                return true;
            });
            if (resized.length > 0) {
                // resizing inside the callback would cause ResizeObserver loop errors
                requestAnimationFrame(() =>
                    resized.forEach(entry =>
                        Property.resizeTextArea(
                            entry.target as HTMLTextAreaElement
                        )
                    )
                );
            }
        });

        changeDocumentDisposer: any;

        disposeEventHandlers: (() => void) | undefined;

        expressionCompletionElement:
            | HTMLInputElement
            | HTMLTextAreaElement
            | undefined;
        disposeExpressionCompletion: (() => void) | undefined;

        constructor(props: PropertyProps) {
            super(props);

            makeObservable(this, {
                _value: observable,
                componentDidUpdate: action,
                changeValue: action.bound
            });
        }

        static resizeTextArea(textarea: HTMLTextAreaElement) {
            if (textarea.style.height != textarea.scrollHeight + "px") {
                textarea.style.height = "0";
                textarea.style.height = textarea.scrollHeight + "px";
            }
        }

        updateTextArea() {
            if (this.textarea != this.observedTextArea) {
                this.unobserveTextArea();
                if (this.textarea) {
                    Property.textAreaResizeObserver.observe(this.textarea);
                    this.observedTextArea = this.textarea;
                }
            }

            // content could have changed
            if (this.textarea) {
                Property.resizeTextArea(this.textarea);
            }
        }

        unobserveTextArea() {
            if (this.observedTextArea) {
                Property.textAreaResizeObserver.unobserve(
                    this.observedTextArea
                );
                this.observedTextArea = undefined;
            }
        }

        _lastValue: any;

        updateChangeDocumentObserver() {
            if (this.changeDocumentDisposer) {
                this.changeDocumentDisposer();
            }

            this.changeDocumentDisposer = autorun(() => {
                // Force MobX to always track observable object properties
                this.props.objects.forEach(obj => {
                    getObjectPropertyValue(obj, this.props.propertyInfo);
                });

                const lastValue = this._lastValue;
                this._lastValue = this._value;
                if (!this.props.readOnly && this._value != lastValue) {
                    return;
                }

                if (this.context.project) {
                    const getPropertyValueResult = getPropertyValue(
                        this.props.objects,
                        this.props.propertyInfo
                    );

                    const value = getPropertyValueResult
                        ? getPropertyValueResult.value
                        : undefined;

                    if (typeof value == "number") {
                        if (value == filterNumber(this._value)) {
                            return;
                        }
                    }

                    runInAction(() => {
                        this._value = value;
                    });
                }
            });
        }

        onFocus = (event: JQuery.FocusEvent) =>
            this.context.undoManager.setCombineCommands(true);

        onBlur = (event: JQuery.BlurEvent) =>
            this.context.undoManager.setCombineCommands(false);

        onInputKeyDown = (event: JQuery.KeyDownEvent) => {
            if (event.target.readOnly && event.key == "Delete") {
                event.preventDefault();
                event.stopPropagation();
                return;
            }

            if (event.key == "Escape") {
                if (this.context.undoManager.commands.length > 0) {
                    this.context.undoManager.undo();
                }
            }
        };

        addEventHandlers() {
            if (this.disposeEventHandlers) {
                this.disposeEventHandlers();
            }

            const el =
                this.props.propertyInfo.type != PropertyType.Boolean
                    ? this.input || this.textarea || this.select
                    : undefined;
            if (el) {
                $(el).on("focus", this.onFocus);
                $(el).on("blur", this.onBlur);
                $(el).on("keydown", this.onInputKeyDown);

                this.disposeEventHandlers = () => {
                    $(el).off("focus", this.onFocus);
                    $(el).off("blur", this.onBlur);
                    $(el).off("keydown", this.onInputKeyDown);
                };
            }
        }

        updateExpressionCompletion() {
            const element = this.props.propertyInfo.flowProperty
                ? this.input || this.textarea || undefined
                : undefined;

            if (element == this.expressionCompletionElement) {
                return;
            }

            this.disposeExpressionCompletion?.();

            this.expressionCompletionElement = element;
            this.disposeExpressionCompletion =
                element &&
                attachExpressionCompletion(element, () =>
                    getExpressionScope(
                        this.context.project,
                        this.props.objects[0],
                        this.props.propertyInfo
                    )
                );
        }

        componentDidMount() {
            this.updateChangeDocumentObserver();

            this.addEventHandlers();

            this.updateExpressionCompletion();

            this.updateTextArea();
        }

        componentDidUpdate(prevProps: PropertyProps) {
            if (
                !arrayCompareShallow(prevProps.objects, this.props.objects) ||
                prevProps.propertyInfo != this.props.propertyInfo
            ) {
                this.updateChangeDocumentObserver();
            }

            this.addEventHandlers();

            this.updateExpressionCompletion();

            this.updateTextArea();
        }

        componentWillUnmount() {
            this.changeDocumentDisposer();

            this.disposeExpressionCompletion?.();

            if (this.disposeEventHandlers) {
                this.disposeEventHandlers();
            }

            this.unobserveTextArea();
        }

        onSelect = (event: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
            if (this.props.propertyInfo.onSelect) {
                let params;

                if (
                    this.props.propertyInfo.type == PropertyType.String ||
                    this.props.propertyInfo.type ==
                        PropertyType.NumberArrayAsString ||
                    this.props.propertyInfo.type ==
                        PropertyType.MultilineText ||
                    this.props.propertyInfo.type == PropertyType.ObjectReference
                ) {
                    const input = $(event.target)
                        .parent()
                        .parent()
                        .find("input,textarea")[0] as HTMLInputElement;
                    if (input) {
                        params = {
                            textInputSelection: {
                                start: input.selectionStart,
                                end: input.selectionEnd,
                                direction: input.selectionDirection
                            }
                        };
                    }
                }

                this.props.propertyInfo
                    .onSelect(
                        this.props.objects[0],
                        this.props.propertyInfo,
                        params
                    )
                    .then(propertyValues => {
                        this.props.updateObject(propertyValues);
                    })
                    .catch(error => console.error(error));
            }
        };

        changeValue(newValue: any) {
            if (this.props.readOnly) {
                return;
            }

            runInAction(() => {
                this._value = newValue;
            });

            if (this.props.propertyInfo.type === PropertyType.Number) {
                if (
                    newValue.trim() === "" &&
                    isPropertyOptional(
                        this.props.objects[0],
                        this.props.propertyInfo
                    )
                ) {
                    newValue = undefined;
                } else {
                    newValue = filterNumber(newValue);
                    if (isNaN(newValue)) {
                        return;
                    }
                }
            }

            this.props.updateObject({
                [this.props.propertyInfo.name]: newValue
            });
        }

        onChange = (event: any) => {
            const target = event.target;
            if (
                this.props.propertyInfo.type ===
                PropertyType.ConfigurationReference
            ) {
                if (target.value === "all") {
                    this.changeValue(undefined);
                } else {
                    this.changeValue([]);
                }
            } else if (this.props.propertyInfo.type === PropertyType.Enum) {
                const id = target.value.toString();
                const enumItem = getEnumItems(
                    this.props.objects,
                    this.props.propertyInfo
                )!.find(enumItem => enumItem.id.toString() === id);
                this.changeValue(enumItem && enumItem!.id);
            } else {
                this.changeValue(
                    target.type === "checkbox" ? target.checked : target.value
                );
            }
        };

        onSelectionChange = (
            event: React.SyntheticEvent<
                HTMLTextAreaElement | HTMLInputElement,
                Event
            >
        ) => {
            const start = event.currentTarget.selectionStart;
            const end = event.currentTarget.selectionEnd;
            if (!(typeof start == "number") || !(typeof end == "number")) {
                return;
            }

            const value = event.currentTarget.value;

            let expressionStart: number | undefined;
            for (let i = start; i >= 0; i--) {
                if (
                    value[i] == EXPR_MARK_START[0] &&
                    value[i + 1] == EXPR_MARK_START[1]
                ) {
                    expressionStart = i;
                    break;
                }
            }

            if (expressionStart === undefined) {
                return;
            }

            let expressionEnd: number | undefined;
            for (let i = end; i < value.length; i++) {
                if (
                    value[i] == EXPR_MARK_END[1] &&
                    value[i - 1] == EXPR_MARK_END[0]
                ) {
                    expressionEnd = i + 1;
                    break;
                }
            }

            if (expressionEnd === undefined) {
                return;
            }

            const identifier = value.substring(
                expressionStart + 2,
                expressionEnd - 2
            );

            if (identifier.length == 0) {
                return;
            }

            let isIdentifier = false;
            try {
                isIdentifier = parseIdentifier(identifier);
            } catch (err) {
                return;
            }

            if (!isIdentifier) {
                return;
            }

            event.currentTarget.setSelectionRange(
                expressionStart,
                expressionEnd,
                event.currentTarget.selectionDirection ?? undefined
            );
        };

        onGenerateGuid = () => {
            this.changeValue(guid());
        };

        onKeyDown = (event: React.KeyboardEvent) => {
            if (event.keyCode === 13) {
                if (this.props.propertyInfo.type === PropertyType.Number) {
                    try {
                        const newValue = evalConstantExpression(
                            this.context.project,
                            this._value
                        );
                        if (
                            typeof newValue.value == "number" &&
                            !isNaN(newValue.value) &&
                            newValue.value.toString() !== this._value.toString()
                        ) {
                            runInAction(() => {
                                this._value = newValue.value.toString();
                            });
                            this.props.updateObject({
                                [this.props.propertyInfo.name]: newValue.value
                            });
                        }
                    } catch (err) {
                        console.error(err);
                    }
                }
            }
        };

        get displayValue() {
            const { propertyInfo } = this.props;

            if (!propertyInfo.displayValue) {
                return this._value || "";
            }

            let displayValue = propertyInfo.displayValue(this.props.objects[0]);

            for (let i = 1; i < this.props.objects.length; i++) {
                if (
                    displayValue !=
                    propertyInfo.displayValue(this.props.objects[i])
                ) {
                    return "";
                }
            }

            return displayValue;
        }

        render() {
            const { propertyInfo, readOnly } = this.props;

            // if (readOnly && propertyInfo.type != PropertyType.CSS) {
            //     const getPropertyValueAsStringResult = getPropertyValueAsString(
            //         this.props.objects,
            //         propertyInfo
            //     );
            //     let value =
            //         (getPropertyValueAsStringResult !== undefined
            //             ? getPropertyValueAsStringResult.value
            //             : undefined) || "";
            //     return (
            //         <input
            //             type="text"
            //             className="form-control"
            //             value={value}
            //             readOnly
            //         />
            //     );
            // }

            let isOnSelectAvailable;
            if (propertyInfo.onSelect) {
                if (propertyInfo.isOnSelectAvailable) {
                    isOnSelectAvailable = propertyInfo.isOnSelectAvailable(
                        this.props.objects[0]
                    );
                } else {
                    isOnSelectAvailable = true;
                }
            } else {
                isOnSelectAvailable = false;
            }

            if (propertyInfo.propertyGridRowComponent) {
                return (
                    <propertyInfo.propertyGridRowComponent {...this.props} />
                );
            } else if (propertyInfo.propertyGridFullRowComponent) {
                return (
                    <propertyInfo.propertyGridFullRowComponent
                        {...this.props}
                    />
                );
            } else if (propertyInfo.propertyGridColumnComponent) {
                return (
                    <propertyInfo.propertyGridColumnComponent {...this.props} />
                );
            } else if (
                propertyInfo.type === PropertyType.String &&
                (propertyInfo.unique || propertyInfo.uniqueIdentifier)
            ) {
                return (
                    <UniqueValueInput
                        {...this.props}
                        value={this._value}
                        changeValue={this.changeValue}
                    />
                );
            } else if (propertyInfo.type === PropertyType.MultilineText) {
                const formText = getFormText(this.props);
                if (!readOnly && isOnSelectAvailable) {
                    return (
                        <div style={{ width: "100%" }}>
                            <div
                                className="input-group"
                                title={this._value || ""}
                            >
                                <textarea
                                    ref={(ref: any) => (this.textarea = ref)}
                                    className={classNames("form-control", {
                                        pre: propertyInfo.monospaceFont
                                    })}
                                    value={this._value || ""}
                                    onChange={this.onChange}
                                    onSelect={this.onSelectionChange}
                                    style={{
                                        resize: "none",
                                        overflowY: "hidden"
                                    }}
                                    readOnly={propertyInfo.computed}
                                />
                                <button
                                    className="btn btn-secondary"
                                    type="button"
                                    onClick={this.onSelect}
                                    title={
                                        this.props.propertyInfo.onSelectTitle
                                    }
                                >
                                    &hellip;
                                </button>
                            </div>
                            {formText && (
                                <div className="form-text">{formText}</div>
                            )}
                        </div>
                    );
                } else {
                    return (
                        <div style={{ width: "100%" }}>
                            <textarea
                                ref={(ref: any) => (this.textarea = ref)}
                                className={classNames("form-control", {
                                    pre: propertyInfo.monospaceFont
                                })}
                                value={this._value || ""}
                                onChange={this.onChange}
                                style={{ resize: "none", overflowY: "hidden" }}
                                readOnly={readOnly || propertyInfo.computed}
                            />
                            {formText && (
                                    <div className="form-text">{formText}</div>
                                )}
                        </div>
                    );
                }
            } else if (propertyInfo.type === PropertyType.JSON) {
                return (
                    <CodeEditorProperty
                        {...this.props}
                        mode="json"
                        showLabel={false}
                    />
                );
            } else if (propertyInfo.type === PropertyType.JavaScript) {
                return (
                    <CodeEditorProperty
                        {...this.props}
                        mode="javascript"
                        showLabel={false}
                    />
                );
            } else if (propertyInfo.type === PropertyType.CSS) {
                return (
                    <CodeEditorProperty
                        {...this.props}
                        mode="css"
                        showLabel={false}
                        readOnly={readOnly || !!propertyInfo.computed}
                    />
                );
            } else if (propertyInfo.type === PropertyType.Python) {
                return (
                    <CodeEditorProperty
                        {...this.props}
                        mode="python"
                        showLabel={false}
                    />
                );
            } else if (propertyInfo.type === PropertyType.CPP) {
                return (
                    <CodeEditorProperty
                        {...this.props}
                        mode="c_cpp"
                        showLabel={false}
                    />
                );
            } else if (
                propertyInfo.type === PropertyType.Object ||
                (propertyInfo.type === PropertyType.Array &&
                    isOnSelectAvailable)
            ) {
                if (isOnSelectAvailable) {
                    const getPropertyValueAsStringResult =
                        getPropertyValueAsString(
                            this.props.objects,
                            propertyInfo
                        );
                    let value =
                        (getPropertyValueAsStringResult !== undefined
                            ? getPropertyValueAsStringResult.value
                            : undefined) || "";
                    return (
                        <div className="input-group" title={value}>
                            <input
                                ref={(ref: any) => (this.input = ref)}
                                type="text"
                                className="form-control"
                                value={value}
                                readOnly
                            />
                            {!readOnly && (
                                <button
                                    className="btn btn-secondary"
                                    type="button"
                                    title={
                                        this.props.propertyInfo.onSelectTitle
                                    }
                                    onClick={this.onSelect}
                                >
                                    &hellip;
                                </button>
                            )}
                        </div>
                    );
                } else {
                    return (
                        <ProjectEditor.EmbeddedPropertyGrid {...this.props} />
                    );
                }
            } else if (propertyInfo.type === PropertyType.Enum) {
                let enumItems: EnumItem[];

                if (propertyInfo.enumItems) {
                    enumItems = getEnumItems(this.props.objects, propertyInfo);
                } else {
                    enumItems = [];
                }

                if (readOnly) {
                    const enumItem = enumItems.find(
                        enumItem => enumItem.id == this._value
                    );
                    const value = enumItem
                        ? enumItem.label || humanize(enumItem.id.toString())
                        : this._value;

                    return (
                        <input
                            ref={(ref: any) => (this.input = ref)}
                            type="text"
                            className="form-control"
                            value={value || ""}
                            readOnly
                            onClick={this.props.onClick}
                        />
                    );
                } else {
                    let options: JSX.Element[] = [];

                    const addEnumItemsToOptions = (enumItems: EnumItem[], options: JSX.Element[], enumGroupSeparator?: string) => {
                        enumItems.forEach(enumItem => {
                            const id = enumItem.id.toString();
                            let label;
                            
                            if (enumItem.label) {
                                label = enumItem.label;
                                if (enumGroupSeparator) {
                                    const parts = label.split(
                                        propertyInfo.enumGroupSeparator!
                                    );
                                    label = parts[1];
                                }
                            } else {
                                label = humanize(id);
                            }
                            
                            options.push(
                                <option key={id} value={id}>
                                    {label}
                                </option>
                            );
                        });
                    };

                    if (propertyInfo.enumGroupSeparator) {
                        // Group enum items
                        const groups: {
                            label: string;
                            items: EnumItem[];
                        }[] = [];

                        enumItems.forEach(enumItem => {
                            const label = enumItem.label || humanize(enumItem.id);
                            const parts = label.split(
                                propertyInfo.enumGroupSeparator!
                            );

                            let group = groups.find(g => g.label == parts[0]);
                            if (!group) {
                                group = { label: parts[0], items: [] };
                                if (parts[0] !== "") {
                                    groups.push(group);
                                } else {
                                    groups.unshift(group);
                                }
                            }

                            group.items.push(enumItem);
                        });


                        // Add groups to options
                        groups.forEach(group => {
                            if (group.label !== "") {
                                let groupOptions: JSX.Element[] = [];
                                addEnumItemsToOptions(group.items, groupOptions, propertyInfo.enumGroupSeparator)
                                options.push(
                                    <optgroup key={group.label} label={group.label}>
                                        {groupOptions}
                                    </optgroup>
                                );
                            } else {
                                addEnumItemsToOptions(group.items, options);
                            }
                        });
                    } else {
                        addEnumItemsToOptions(enumItems, options);
                    }

                    const value = this._value !== undefined ? this._value : "";

                    if (
                        !propertyInfo.enumDisallowUndefined &&
                        enumItems.map(enumItem => enumItem.id).indexOf(value) ==
                            -1
                    ) {
                        options.unshift(
                            <option key="__not_found" value={value}>
                                {value}
                            </option>
                        );
                    }

                    if (!propertyInfo.enumDisallowUndefined && value !== "") {
                        options.unshift(<option key="__empty" value="" />);
                    }

                    const allHaveIcons =
                        enumItems.length > 0 &&
                        enumItems.every(item => item.icon);

                    if (allHaveIcons) {
                        return (
                            <IconEnumDropdown
                                enumItems={enumItems}
                                value={value}
                                onChange={(newValue: any) => {
                                    this.changeValue(newValue);
                                }}
                            />
                        );
                    }

                    return (
                        <select
                            ref={(ref: any) => (this.select = ref)}
                            className="form-select"
                            value={value}
                            onChange={this.onChange}
                        >
                            {options}
                        </select>
                    );
                }
            } else if (propertyInfo.type === PropertyType.ObjectReference) {
                if (readOnly) {
                    return (
                        <textarea
                            ref={(ref: any) => (this.textarea = ref)}
                            className={classNames("form-control", {
                                pre: propertyInfo.monospaceFont
                            })}
                            value={this._value || ""}
                            onChange={this.onChange}
                            style={{ resize: "none", overflowY: "hidden" }}
                            readOnly={readOnly || propertyInfo.computed}
                            onClick={this.props.onClick}
                        />
                    );
                } else {
                    if (isOnSelectAvailable) {
                        return (
                            <div
                                className="input-group"
                                title={this._value || ""}
                            >
                                <textarea
                                    ref={(ref: any) => (this.textarea = ref)}
                                    className={classNames("form-control", {
                                        pre: propertyInfo.monospaceFont
                                    })}
                                    value={this._value || ""}
                                    onChange={this.onChange}
                                    onSelect={this.onSelectionChange}
                                    style={{
                                        resize: "none",
                                        overflowY: "hidden"
                                    }}
                                    readOnly={propertyInfo.computed}
                                />
                                <button
                                    className="btn btn-secondary"
                                    type="button"
                                    onClick={this.onSelect}
                                    title={
                                        this.props.propertyInfo.onSelectTitle
                                    }
                                >
                                    &hellip;
                                </button>
                            </div>
                        );
                    } else {
                        return (
                            <ObjectReferenceInput
                                objects={this.props.objects}
                                propertyInfo={propertyInfo}
                                value={this._value || ""}
                                onChange={this.changeValue}
                                readOnly={readOnly}
                            />
                        );
                    }
                }
            } else if (propertyInfo.type === PropertyType.Boolean) {
                // a value that isn't set: the default value of the property
                let values = this.props.objects.map(object => {
                    const value = getObjectPropertyValue(
                        object,
                        this.props.propertyInfo
                    );
                    return value === undefined
                        ? this.props.propertyInfo.defaultValue
                        : value;
                });

                let numEnabled = 0;
                let numDisabled = 0;
                values.forEach(value => {
                    if (value) {
                        numEnabled++;
                    } else {
                        numDisabled++;
                    }
                });

                let checkboxState =
                    numEnabled == 0
                        ? false
                        : numDisabled == 0
                        ? true
                        : undefined;

                return (
                    <Checkbox
                        state={checkboxState}
                        onChange={value => {
                            if (
                                propertyInfo.name == "flowSupport" &&
                                this.props.objects[0] instanceof General &&
                                value == false
                            ) {
                                confirm(
                                    "Are you sure?",
                                    "If flow support is turned off then all your flow specific parts will be removed from the project and after saving the project it will irreversibly lost.",
                                    () => {
                                        this.changeValue(value);
                                    }
                                );
                            } else {
                                this.changeValue(value);
                            }
                        }}
                        readOnly={readOnly}
                        switchStyle={propertyInfo.checkboxStyleSwitch}
                        label={
                            !propertyInfo.checkboxStyleSwitch &&
                            !propertyInfo.checkboxHideLabel
                                ? getObjectPropertyDisplayName(
                                      this.props.objects[0],
                                      propertyInfo
                                  )
                                : undefined
                        }
                    />
                );
            } else if (propertyInfo.type === PropertyType.GUID) {
                return (
                    <div className="input-group">
                        <input
                            ref={(ref: any) => (this.input = ref)}
                            type="text"
                            className="form-control"
                            value={this._value || ""}
                            onChange={this.onChange}
                            readOnly={readOnly}
                        />
                        {!readOnly && (
                            <button
                                className="btn btn-secondary"
                                type="button"
                                title="Generate GUID"
                                onClick={this.onGenerateGuid}
                            >
                                +
                            </button>
                        )}
                    </div>
                );
            } else if (
                propertyInfo.type === PropertyType.String ||
                propertyInfo.type == PropertyType.NumberArrayAsString
            ) {
                if (!readOnly && isOnSelectAvailable) {
                    return (
                        <div className="input-group" title={this._value || ""}>
                            <input
                                ref={(ref: any) => (this.input = ref)}
                                type="text"
                                className={classNames("form-control", {
                                    "font-monospace": propertyInfo.monospaceFont
                                })}
                                value={this._value || ""}
                                onChange={this.onChange}
                                onSelect={this.onSelectionChange}
                                onKeyDown={this.onKeyDown}
                                readOnly={propertyInfo.computed}
                            />
                            <button
                                className="btn btn-secondary"
                                type="button"
                                onClick={this.onSelect}
                                title={this.props.propertyInfo.onSelectTitle}
                            >
                                &hellip;
                            </button>
                        </div>
                    );
                } else {
                    const formText = getFormText(this.props);
                    return (
                        <div style={{ width: "100%" }}>
                            <input
                                ref={(ref: any) => (this.input = ref)}
                                type="text"
                                className={classNames("form-control", {
                                    "font-monospace": propertyInfo.monospaceFont
                                })}
                                value={this.displayValue}
                                onChange={this.onChange}
                                onKeyDown={this.onKeyDown}
                                readOnly={readOnly || propertyInfo.computed}
                            />
                            {formText && (
                                <div className="form-text">{formText}</div>
                            )}
                        </div>
                    );
                }
            } else if (propertyInfo.type === PropertyType.Number) {
                const formText = getFormText(this.props);

                return (
                    <div style={{ width: "100%" }}>
                        <input
                            ref={(ref: any) => (this.input = ref)}
                            type="text"
                            className="form-control"
                            value={this._value != undefined ? this._value : ""}
                            onChange={this.onChange}
                            onKeyDown={this.onKeyDown}
                            readOnly={readOnly}
                            onClick={this.props.onClick}
                        />
                        {formText && (
                            <div className="form-text">{formText}</div>
                        )}
                    </div>
                );
            } else if (propertyInfo.type === PropertyType.Color) {
                return (
                    <input
                        ref={(ref: any) => (this.input = ref)}
                        type="color"
                        className="form-control"
                        value={this._value || ""}
                        onChange={this.onChange}
                        readOnly={readOnly}
                    />
                );
            } else if (propertyInfo.type === PropertyType.ThemedColor) {
                return (
                    <ThemedColorInput
                        inputRef={(ref: any) => (this.input = ref)}
                        value={this._value || ""}
                        onChange={this.changeValue}
                        readOnly={readOnly}
                        onClick={this.props.onClick}
                    />
                );
            } else if (propertyInfo.type === PropertyType.Array) {
                return <ProjectEditor.ArrayProperty {...this.props} />;
            } else if (
                propertyInfo.type === PropertyType.ConfigurationReference
            ) {
                return (
                    <ConfigurationReferencesPropertyValue
                        value={this._value || ""}
                        onChange={this.changeValue}
                        readOnly={readOnly}
                    />
                );
            } else if (propertyInfo.type === PropertyType.RelativeFolder) {
                let clearButton: JSX.Element | undefined;

                if (this._value !== undefined && !readOnly) {
                    clearButton = (
                        <button
                            className="btn btn-secondary"
                            type="button"
                            onClick={() => this.changeValue(undefined)}
                        >
                            <Icon icon="material:close" size={14} />
                        </button>
                    );
                }

                return (
                    <div className="input-group">
                        <input
                            type="text"
                            className="form-control"
                            value={this._value || ""}
                            onChange={this.onChange}
                            readOnly={readOnly}
                        />
                        {!readOnly && (
                            <>
                                {clearButton}
                                <button
                                    className="btn btn-secondary"
                                    type="button"
                                    onClick={async () => {
                                        if (this.context.filePath) {
                                            const result =
                                                await dialog.showOpenDialog(
                                                    getCurrentWindow(),
                                                    {
                                                        properties: [
                                                            "openDirectory"
                                                        ],
                                                        defaultPath: this.context.uiStateStore.openDialogDefaultPath || this.context.filePath
                                                    }
                                                );

                                            const filePaths = result.filePaths;
                                            if (filePaths && filePaths[0]) {
                                                this.context.uiStateStore.openDialogDefaultPath = result.filePaths[0];
                                                this.changeValue(
                                                    this.context.getFolderPathRelativeToProjectPath(
                                                        filePaths[0]
                                                    )
                                                );
                                            }
                                        } else {
                                            info(
                                                "Project not saved.",
                                                "To be able to select folder you need to save the project first."
                                            );
                                        }
                                    }}
                                >
                                    &hellip;
                                </button>
                                {this._value && (
                                    <button
                                        className="btn btn-secondary"
                                        type="button"
                                        title="Open in system explorer"
                                        onClick={async () => {
                                            if (
                                                this.context.filePath &&
                                                this._value
                                            ) {
                                                const absolutePath =
                                                    this.context.getAbsoluteFilePath(
                                                        this._value
                                                    );
                                                try {
                                                    await shell.openPath(
                                                        absolutePath
                                                    );
                                                } catch (err) {
                                                    info(
                                                        "Error opening folder",
                                                        `Could not open folder: ${err}`
                                                    );
                                                }
                                            }
                                        }}
                                    >
                                        <Icon
                                            icon="material:folder_open"
                                            size={14}
                                        />
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                );
            } else if (propertyInfo.type === PropertyType.RelativeFile) {
                let clearButton: JSX.Element | undefined;

                if (this._value !== undefined && !readOnly) {
                    clearButton = (
                        <button
                            className="btn btn-secondary"
                            type="button"
                            onClick={() => this.changeValue(undefined)}
                        >
                            <Icon icon="material:close" size={14} />
                        </button>
                    );
                }

                return (
                    <div className="input-group">
                        <input
                            type="text"
                            className="form-control"
                            value={this._value || ""}
                            onChange={this.onChange}
                            readOnly={readOnly}
                        />
                        {!readOnly && (
                            <>
                                {clearButton}
                                <button
                                    className="btn btn-secondary"
                                    type="button"
                                    onClick={async () => {
                                        if (this.context.filePath) {
                                            const result =
                                                await dialog.showOpenDialog(
                                                    getCurrentWindow(),
                                                    {
                                                        properties: [
                                                            "openFile"
                                                        ],
                                                        filters:
                                                            propertyInfo.fileFilters,
                                                        defaultPath: this.context.uiStateStore.openDialogDefaultPath || this.context.filePath
                                                    }
                                                );

                                            const filePaths = result.filePaths;
                                            if (filePaths && filePaths[0]) {
                                                this.context.uiStateStore.openDialogDefaultPath = result.filePaths[0];
                                                this.changeValue(
                                                    this.context.getFolderPathRelativeToProjectPath(
                                                        filePaths[0]
                                                    )
                                                );
                                            }
                                        } else {
                                            info(
                                                "Project not saved.",
                                                "To be able to select file you need to save the project first."
                                            );
                                        }
                                    }}
                                >
                                    &hellip;
                                </button>
                            </>
                        )}
                    </div>
                );
            } else if (propertyInfo.type === PropertyType.Image) {
                return (
                    <ImageProperty
                        {...this.props}
                        value={this._value}
                        changeValue={this.changeValue}
                    />
                );
            }
            return null;
        }
    }
);

function arrayCompareShallow(arr1: any, arr2: any) {
    if (!arr1 && !arr2) {
        return true;
    }

    if ((!arr1 && arr2) || (arr1 && !arr2) || arr1.length != arr2.length) {
        return false;
    }

    for (let i = 0; i < arr1.length; i++) {
        if (arr1[i] != arr2[i]) {
            return false;
        }
    }

    return true;
}
