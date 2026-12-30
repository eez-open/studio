import { registerWidget } from "../registry";
import { DROP_DOWN_LIST_CHANGE_EVENT } from "./events";
import { isEnabled } from "./helpers";

registerWidget({
    type: "DropDownListDashboardWidget",

    create(context) {
        const select = document.createElement("select");
        context.append(select);

        const data = context.watch("data");
        const options = context.watch("options");
        const enabled = context.watch("enabled");

        let shownOptions: string[] = [];

        // not changed without a need, because that closes the open list
        const setOptions = (newOptions: string[]) => {
            if (
                newOptions.length == shownOptions.length &&
                newOptions.every((option, i) => option == shownOptions[i])
            ) {
                return;
            }
            shownOptions = newOptions;
            select.replaceChildren(
                ...newOptions.map(option => new Option(option, option))
            );
        };

        select.addEventListener("change", () => {
            const { selectedIndex } = select;
            if (data.isSet) {
                context.assign("data", selectedIndex);
            }
            context.emit("ON_CHANGE", DROP_DOWN_LIST_CHANGE_EVENT, {
                selectedIndex
            });
            context.requestUpdate();
        });

        return {
            update() {
                const values: any[] = Array.isArray(options.value)
                    ? options.value
                    : [];

                setOptions(values.filter(value => typeof value == "string"));

                const selectedIndex = Math.max(
                    shownOptions.indexOf(values[data.value]),
                    0
                );
                if (select.selectedIndex != selectedIndex) {
                    select.selectedIndex = selectedIndex;
                }

                select.disabled = !isEnabled(enabled);
            }
        };
    }
});
