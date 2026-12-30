import type { DialogDefinition, DialogEnumItem, DialogField } from "../host";

////////////////////////////////////////////////////////////////////////////////

// DashboardServices.showDialog for the standalone application. The form has the
// classes of Bootstrap.
export function showDialog(
    definition: DialogDefinition
): Promise<{ [fieldName: string]: any } | undefined> {
    return new Promise(resolve => new Dialog(definition, resolve).show());
}

class Dialog {
    private dialog = document.createElement("dialog");
    private message = createElement("div", "eez-dialog-message");
    private okButton: HTMLButtonElement;
    private cancelButton = createButton("btn btn-secondary", "Cancel");
    private fields: FieldInput[];

    private isBusy = false;

    constructor(
        private definition: DialogDefinition,
        private resolve: (
            values: { [fieldName: string]: any } | undefined
        ) => void
    ) {
        this.okButton = createButton(
            "btn btn-primary",
            definition.okButtonText
        );
        this.fields = definition.fields.map(
            field => new FieldInput(field, definition.values[field.name])
        );
    }

    async show() {
        const { dialog, definition } = this;

        await Promise.all(this.fields.map(field => field.refresh()));

        const form = createElement("form", "eez-dialog");
        form.append(
            createElement("h5", "", definition.title),
            ...this.fields.map(field => field.element),
            this.message
        );

        const buttons = createElement("div", "eez-dialog-buttons");
        buttons.append(this.cancelButton, this.okButton);
        form.append(buttons);

        form.addEventListener("submit", event => {
            event.preventDefault();
            this.onOk();
        });
        this.okButton.type = "submit";

        this.cancelButton.addEventListener("click", () => this.onCancel());
        // Escape
        dialog.addEventListener("cancel", event => {
            event.preventDefault();
            this.onCancel();
        });
        // the page behind the dialog must not get the keys
        dialog.addEventListener("keydown", event => event.stopPropagation());

        dialog.append(form);
        document.body.append(dialog);
        dialog.showModal();
        this.fields[0]?.focus();
    }

    private close(values: { [fieldName: string]: any } | undefined) {
        this.dialog.close();
        this.dialog.remove();
        this.resolve(values);
    }

    private onCancel() {
        if (!this.isBusy) {
            this.close(undefined);
        }
    }

    private async onOk() {
        if (this.isBusy) {
            return;
        }

        // all of them, so each one shows if it is not valid
        const areValid = this.fields.map(field => field.validate());
        if (areValid.includes(false)) {
            return;
        }

        const values = { ...this.definition.values };
        for (const field of this.fields) {
            values[field.name] = field.value;
        }

        const { onOk, progressText } = this.definition;
        if (onOk) {
            this.setBusy(true);
            this.showMessage(progressText ?? "", false);
            try {
                await onOk(values);
            } catch (err: any) {
                this.setBusy(false);
                this.showMessage(err.toString(), true);
                return;
            }
        }

        this.close(values);
    }

    private setBusy(isBusy: boolean) {
        this.isBusy = isBusy;
        this.okButton.disabled = isBusy;
        this.cancelButton.disabled = isBusy;
    }

    private showMessage(text: string, isError: boolean) {
        this.message.textContent = text;
        this.message.classList.toggle("text-danger", isError);
    }
}

////////////////////////////////////////////////////////////////////////////////

class FieldInput {
    readonly name: string;
    readonly element = createElement("div", "eez-dialog-field");

    private input: HTMLInputElement | HTMLSelectElement;

    // values of the options, they can be numbers
    private enumValues: (string | number)[] = [];

    constructor(private field: DialogField, private initialValue: any) {
        const { type, displayName, name, enumItems } = field;
        this.name = name;

        if (type == "enum") {
            this.input = document.createElement("select");
            this.input.className = "form-select";
        } else {
            this.input = document.createElement("input");
            this.input.className = "form-control";
            this.input.type = type == "password" ? "password" : "text";
            this.input.value = initialValue ?? "";
        }

        const label = createElement(
            "label",
            "",
            displayName ?? getDisplayName(name)
        );
        label.append(this.input);
        this.element.append(label);

        if (typeof enumItems == "function") {
            const button = createButton("btn btn-secondary", "Refresh");
            button.addEventListener("click", () => {
                this.initialValue = this.value;
                this.refresh();
            });
            this.element.append(button);
        }
    }

    // fills in the options
    async refresh() {
        const { enumItems } = this.field;
        if (!enumItems) {
            return;
        }

        const items =
            typeof enumItems == "function" ? await enumItems() : enumItems;

        this.enumValues = items.map(item => getEnumItem(item).id);
        this.input.replaceChildren(
            ...items.map(item => new Option(getEnumItem(item).label))
        );
        (this.input as HTMLSelectElement).selectedIndex = Math.max(
            this.enumValues.indexOf(this.initialValue),
            0
        );
    }

    get value() {
        const { input } = this;
        if (input instanceof HTMLSelectElement) {
            return this.enumValues[input.selectedIndex];
        }

        const { type } = this.field;
        if (type == "integer" || type == "number") {
            return input.value.trim() == "" ? undefined : Number(input.value);
        }

        return input.value;
    }

    validate() {
        const { value } = this;
        const { required, type } = this.field;

        const isValid =
            value == undefined || value === ""
                ? !required
                : type == "integer"
                ? Number.isInteger(value)
                : type == "number"
                ? Number.isFinite(value)
                : true;

        this.input.classList.toggle("is-invalid", !isValid);
        return isValid;
    }

    focus() {
        this.input.focus();
    }
}

////////////////////////////////////////////////////////////////////////////////

function getEnumItem(item: DialogEnumItem) {
    return typeof item == "object" ? item : { id: item, label: `${item}` };
}

// "baudRate" -> "Baud rate"
function getDisplayName(name: string) {
    return (
        name[0].toUpperCase() +
        name.substring(1).replace(/[A-Z]/g, letter => " " + letter.toLowerCase())
    );
}

function createElement<K extends keyof HTMLElementTagNameMap>(
    tagName: K,
    className: string,
    text?: string
) {
    const element = document.createElement(tagName);
    element.className = className;
    element.textContent = text ?? "";
    return element;
}

function createButton(className: string, text: string) {
    const button = createElement("button", className, text);
    button.type = "button";
    return button;
}
